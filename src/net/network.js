import { CONFIG } from '../config.js';

/**
 * Generate a short, easy-to-type room code (avoids ambiguous chars like O/0, I/1).
 */
export function generateRoomCode(length = 5) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < length; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

const PEER_ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
    {
      urls: 'turn:openrelay.metered.ca:80',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
    {
      urls: 'turn:openrelay.metered.ca:443?transport=tcp',
      username: 'openrelayproject',
      credential: 'openrelayproject',
    },
  ],
  iceCandidatePoolSize: 4,
};

/**
 * Host-Authoritative WebRTC P2P Network Manager using PeerJS (loaded via CDN).
 *
 * Host creates a Peer with ID = CONFIG.ROOM_PREFIX + roomCode.
 * Clients connect to that Peer ID.
 */
export class NetworkManager {
  constructor(handlers) {
    this.handlers = handlers; // { onStatus, onPeerJoin, onPeerLeave, onMessage, onOpen, onError }
    this.role = null;         // 'host' | 'client' | 'solo'
    this.peer = null;
    this.roomCode = null;
    this.localId = null;
    this._destroyed = false;
    this._hostRetries = 0;

    // Host: map of peerId -> { conn, lastSeen, rtt }
    this.clients = new Map();
    // Client: single connection to host
    this.hostConn = null;
    this.rtt = 0;
    this.lastHostSeen = 0;
    this._pingTimer = null;
  }

  /**
   * Start a solo local session (no WebRTC needed, still runs full Host sim).
   */
  startSolo() {
    this.destroy();
    this._destroyed = false;
    this.role = 'solo';
    this.roomCode = 'SOLO';
    this.localId = 'host-local';
    this.handlers.onStatus?.('솔로 테스트 모드');
    this.handlers.onOpen?.({ role: 'solo', roomCode: 'SOLO', localId: this.localId });
  }

  /**
   * Host a new multiplayer room (with automatic retry & STUN/TURN NAT traversal).
   */
  hostRoom(customCode = null, retryCount = 0) {
    this.destroy();
    this._destroyed = false;
    this._hostRetries = retryCount;
    if (typeof window.Peer === 'undefined') {
      this.handlers.onError?.('PeerJS 라이브러리를 불러오지 못했습니다. 인터넷 연결을 확인하세요.');
      return;
    }

    this.role = 'host';
    this.roomCode = (customCode || generateRoomCode()).toUpperCase().trim();
    const peerId = CONFIG.ROOM_PREFIX + this.roomCode;

    this.handlers.onStatus?.(retryCount > 0 ? `방 재연결 시도 중 (${this.roomCode})...` : `방 생성 중 (${this.roomCode})...`);

    this.peer = new window.Peer(peerId, {
      debug: 1,
      secure: true,
      pingInterval: 5000,
      config: PEER_ICE_CONFIG,
    });

    let opened = false;

    this.peer.on('open', (id) => {
      opened = true;
      this.localId = id;
      this.handlers.onStatus?.(`호스트 활성 — 방 코드: ${this.roomCode}`);
      this.handlers.onOpen?.({ role: 'host', roomCode: this.roomCode, localId: id });
      this._startHostHeartbeat();
    });

    this.peer.on('connection', (conn) => {
      this._attachClientConn(conn);
    });

    this.peer.on('disconnected', () => {
      if (!this._destroyed && this.peer && !this.peer.destroyed) {
        try { this.peer.reconnect(); } catch (_) {}
      }
    });

    this.peer.on('error', (err) => {
      const t = err?.type || '';
      // Auto-retry with a fresh code if ID collided or signaling briefly hiccuped before opening
      if (!opened && this._hostRetries < 2 && (t === 'unavailable-id' || t === 'network' || t === 'server-error' || t === 'socket-error')) {
        setTimeout(() => {
          if (!this._destroyed) this.hostRoom(null, this._hostRetries + 1);
        }, 700);
        return;
      }
      // If already open and signaling briefly dropped, silently reconnect instead of kicking players!
      if (opened && (t === 'network' || t === 'disconnected' || t === 'socket-error')) {
        try { this.peer?.reconnect?.(); } catch (_) {}
        return;
      }
      let msg = `네트워크 오류: ${t || err.message}`;
      if (t === 'unavailable-id') {
        msg = `방 코드(${this.roomCode})가 이미 사용 중입니다. 다시 시도하세요.`;
      }
      this.handlers.onError?.(msg);
    });
  }

  /**
   * Join an existing room by code (with STUN/TURN NAT traversal & timeout guard).
   */
  joinRoom(roomCode, playerName) {
    this.destroy();
    this._destroyed = false;
    if (typeof window.Peer === 'undefined') {
      this.handlers.onError?.('PeerJS 라이브러리를 불러오지 못했습니다.');
      return;
    }

    this.role = 'client';
    this.roomCode = roomCode.toUpperCase().trim();
    const targetPeerId = CONFIG.ROOM_PREFIX + this.roomCode;

    this.handlers.onStatus?.(`방(${this.roomCode})에 연결 중...`);

    this.peer = new window.Peer(undefined, {
      debug: 1,
      secure: true,
      pingInterval: 5000,
      config: PEER_ICE_CONFIG,
    });

    let joined = false;
    const joinTimeout = setTimeout(() => {
      if (!joined && !this._destroyed) {
        this.handlers.onError?.(`방(${this.roomCode}) 응답 시간 초과 — 방 코드나 방화벽을 확인해 주세요.`);
      }
    }, 12000);

    this.peer.on('open', (id) => {
      this.localId = id;
      const conn = this.peer.connect(targetPeerId, {
        reliable: true,
        serialization: 'json',
        metadata: { name: playerName },
      });

      this.hostConn = conn;

      conn.on('open', () => {
        joined = true;
        clearTimeout(joinTimeout);
        this.lastHostSeen = performance.now();
        this.handlers.onStatus?.(`연결됨 — 방 코드: ${this.roomCode}`);
        this.handlers.onOpen?.({ role: 'client', roomCode: this.roomCode, localId: id });
        this.sendToHost({ type: 'HELLO', name: playerName });
        this._startClientHeartbeat();
      });

      conn.on('data', (data) => {
        this.lastHostSeen = performance.now();
        if (data && data.type === 'PONG') {
          this.rtt = Math.round(performance.now() - data.t);
          return;
        }
        this.handlers.onMessage?.(targetPeerId, data);
      });

      conn.on('close', () => {
        clearTimeout(joinTimeout);
        this.handlers.onError?.('호스트와의 연결이 종료되었습니다.');
      });

      conn.on('error', (err) => {
        clearTimeout(joinTimeout);
        this.handlers.onError?.(`연결 오류: ${err.message || err}`);
      });
    });

    this.peer.on('disconnected', () => {
      if (!this._destroyed && this.peer && !this.peer.destroyed) {
        try { this.peer.reconnect(); } catch (_) {}
      }
    });

    this.peer.on('error', (err) => {
      clearTimeout(joinTimeout);
      const t = err?.type || '';
      if (joined && (t === 'network' || t === 'disconnected' || t === 'socket-error')) {
        try { this.peer?.reconnect?.(); } catch (_) {}
        return;
      }
      let msg = `연결 실패: ${t || err.message}`;
      if (t === 'peer-unavailable') {
        msg = `방 코드(${this.roomCode})를 찾을 수 없습니다.`;
      }
      this.handlers.onError?.(msg);
    });
  }

  _attachClientConn(conn) {
    conn.on('open', () => {
      const peerId = conn.peer;
      this.clients.set(peerId, {
        conn,
        lastSeen: performance.now(),
        rtt: 0,
      });
      this.handlers.onPeerJoin?.(peerId, conn.metadata || {});
    });

    conn.on('data', (data) => {
      const entry = this.clients.get(conn.peer);
      if (entry) entry.lastSeen = performance.now();

      if (data && data.type === 'PING') {
        if (conn.open) conn.send({ type: 'PONG', t: data.t });
        if (entry && typeof data.rtt === 'number') entry.rtt = data.rtt;
        return;
      }
      this.handlers.onMessage?.(conn.peer, data);
    });

    conn.on('close', () => {
      this._removeClient(conn.peer);
    });

    conn.on('error', () => {
      this._removeClient(conn.peer);
    });
  }

  _removeClient(peerId) {
    if (!this.clients.has(peerId)) return;
    this.clients.delete(peerId);
    this.handlers.onPeerLeave?.(peerId);
  }

  _startHostHeartbeat() {
    if (this._pingTimer) clearInterval(this._pingTimer);
    this._pingTimer = setInterval(() => {
      const now = performance.now();
      for (const [peerId, entry] of this.clients.entries()) {
        if (now - entry.lastSeen > CONFIG.PEER_TIMEOUT_MS) {
          try { entry.conn.close(); } catch (_) {}
          this._removeClient(peerId);
        }
      }
    }, CONFIG.PING_INTERVAL_MS);
  }

  _startClientHeartbeat() {
    if (this._pingTimer) clearInterval(this._pingTimer);
    this._pingTimer = setInterval(() => {
      if (this.hostConn && this.hostConn.open) {
        this.hostConn.send({ type: 'PING', t: performance.now(), rtt: this.rtt });
      }
    }, CONFIG.PING_INTERVAL_MS);
  }

  /**
   * Host -> all connected clients.
   */
  broadcast(msg) {
    if (this.role !== 'host') return;
    for (const entry of this.clients.values()) {
      if (entry.conn.open) {
        try { entry.conn.send(msg); } catch (e) { console.warn('Broadcast send error:', e); }
      }
    }
  }

  /**
   * Host -> specific client.
   */
  sendToClient(peerId, msg) {
    const entry = this.clients.get(peerId);
    if (entry && entry.conn.open) {
      try { entry.conn.send(msg); } catch (e) { console.warn('SendToClient error:', e); }
    }
  }

  /**
   * Client -> Host.
   */
  sendToHost(msg) {
    if (this.role !== 'client') return;
    if (this.hostConn && this.hostConn.open) {
      try { this.hostConn.send(msg); } catch (e) { console.warn('SendToHost error:', e); }
    }
  }

  getPeerRtt(peerId) {
    if (this.role === 'host') {
      return this.clients.get(peerId)?.rtt ?? 0;
    }
    return this.rtt;
  }

  destroy() {
    this._destroyed = true;
    if (this._pingTimer) {
      clearInterval(this._pingTimer);
      this._pingTimer = null;
    }
    for (const entry of this.clients.values()) {
      try { entry.conn.close(); } catch (_) {}
    }
    this.clients.clear();
    if (this.hostConn) {
      try { this.hostConn.close(); } catch (_) {}
      this.hostConn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch (_) {}
      this.peer = null;
    }
    this.role = null;
    this.roomCode = null;
    this.localId = null;
    this.rtt = 0;
  }
}
