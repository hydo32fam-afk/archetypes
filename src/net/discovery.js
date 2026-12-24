/**
 * Serverless Real-Time Room Discovery & Custom Class Showcase via Public WSS MQTT.
 * - Zero backend setup, zero accounts, works anywhere (local or GitHub Pages).
 * - Host broadcasts room heartbeat every 3s -> friends see open rooms & join in 1 click.
 * - Showcase uses retained sub-topics so shared classes stay visible to friends!
 */

const BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
const TOPIC_ROOMS = 'archetypes-game-v1/rooms/+';
const TOPIC_SHOWCASE = 'archetypes-game-v1/showcase/+';
const TOPIC_SHAPES = 'archetypes-game-v1/shapes/+';
const TOPIC_ARENAS = 'archetypes-game-v1/arenas/+';

export class DiscoveryClient {
  constructor({ onRoomsUpdate, onShowcaseUpdate, onShapesUpdate, onArenasUpdate, onStatus }) {
    this.onRoomsUpdate = onRoomsUpdate;
    this.onShowcaseUpdate = onShowcaseUpdate;
    this.onShapesUpdate = onShapesUpdate;
    this.onArenasUpdate = onArenasUpdate;
    this.onStatus = onStatus;

    this.client = null;
    this.connected = false;
    this.rooms = new Map();     // roomCode -> { roomCode, hostName, mode, count, inMatch, lastSeen }
    this.showcase = new Map();  // classId -> { author, classDef, sharedAt }
    this.shapes = new Map();    // shapeId -> { id, author, shape, sharedAt }
    this.arenas = new Map();    // arenaId -> { id, author, arena, sharedAt }
    this._pruneTimer = null;
    this._advertiseTimer = null;
    this._advertisedRoomFn = null;
  }

  connect() {
    if (typeof window.mqtt === 'undefined') {
      this.onStatus?.('DISCOVERY OFFLINE');
      return;
    }
    if (this.client) return;

    this.onStatus?.('CONNECTING...');
    this.client = window.mqtt.connect(BROKER_URL, {
      clientId: `arch-${Math.random().toString(36).slice(2, 10)}`,
      clean: true,
      reconnectPeriod: 4000,
    });

    this.client.on('connect', () => {
      this.connected = true;
      this.onStatus?.('ONLINE');
      this.client.subscribe(TOPIC_ROOMS);
      this.client.subscribe(TOPIC_SHOWCASE);
      this.client.subscribe(TOPIC_SHAPES);
      this.client.subscribe(TOPIC_ARENAS);
    });

    this.client.on('offline', () => {
      this.connected = false;
      this.onStatus?.('OFFLINE');
    });

    this.client.on('message', (topic, payload) => {
      try {
        const str = payload.toString();
        if (!str) {
          // Empty retained payload = deletion
          if (topic.startsWith('archetypes-game-v1/rooms/')) {
            const code = topic.split('/').pop();
            this.rooms.delete(code);
            this._emitRooms();
          }
          return;
        }
        const data = JSON.parse(str);
        if (topic.startsWith('archetypes-game-v1/rooms/')) {
          if (data.closed) {
            this.rooms.delete(data.roomCode);
          } else if (data.roomCode) {
            this.rooms.set(data.roomCode, { ...data, lastSeen: Date.now() });
          }
          this._emitRooms();
        } else if (topic.startsWith('archetypes-game-v1/showcase/')) {
          if (data && data.classDef && data.classDef.id) {
            this.showcase.set(data.classDef.id, data);
            this._emitShowcase();
          }
        } else if (topic.startsWith('archetypes-game-v1/shapes/')) {
          if (data && data.id && data.shape) {
            this.shapes.set(data.id, data);
            this._emitShapes();
          }
        } else if (topic.startsWith('archetypes-game-v1/arenas/')) {
          if (data && data.id && data.arena) {
            this.arenas.set(data.id, data);
            this._emitArenas();
          }
        }
      } catch (_) {}
    });

    // Prune stale rooms every 3s
    this._pruneTimer = setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const [code, r] of this.rooms.entries()) {
        if (now - r.lastSeen > 9000) {
          this.rooms.delete(code);
          changed = true;
        }
      }
      if (changed) this._emitRooms();
    }, 3000);
  }

  _emitRooms() {
    const list = Array.from(this.rooms.values()).sort((a, b) => b.lastSeen - a.lastSeen);
    this.onRoomsUpdate?.(list);
  }

  _emitShowcase() {
    const list = Array.from(this.showcase.values()).sort((a, b) => (b.sharedAt || 0) - (a.sharedAt || 0));
    this.onShowcaseUpdate?.(list);
  }

  _emitShapes() {
    const list = Array.from(this.shapes.values()).sort((a, b) => (b.sharedAt || 0) - (a.sharedAt || 0));
    this.onShapesUpdate?.(list);
  }

  _emitArenas() {
    const list = Array.from(this.arenas.values()).sort((a, b) => (b.sharedAt || 0) - (a.sharedAt || 0));
    this.onArenasUpdate?.(list);
  }

  shareArenaToShowcase(author, arenaObj) {
    if (!this.connected || !this.client || !arenaObj?.id) return false;
    const payload = { id: arenaObj.id, author: author || 'PLAYER', arena: arenaObj, sharedAt: Date.now() };
    this.client.publish(`archetypes-game-v1/arenas/${arenaObj.id}`, JSON.stringify(payload), { qos: 0, retain: true });
    return true;
  }

  removeShowcaseItem(kind, id) {
    if (!this.connected || !this.client || !id) return false;
    if (kind === 'arenas') {
      this.arenas.delete(id);
      this.client.publish(`archetypes-game-v1/arenas/${id}`, '', { qos: 0, retain: true });
      this._emitArenas();
      return true;
    }
    if (kind === 'shapes') {
      this.shapes.delete(id);
      this.client.publish(`archetypes-game-v1/shapes/${id}`, '', { qos: 0, retain: true });
      this._emitShapes();
      return true;
    }
    this.showcase.delete(id);
    this.client.publish(`archetypes-game-v1/showcase/${id}`, '', { qos: 0, retain: true });
    this._emitShowcase();
    return true;
  }

  shareShapeToShowcase(author, shapeObj) {
    if (!this.connected || !this.client || !shapeObj?.name) return false;
    const id = `shp-${shapeObj.name.replace(/[^a-zA-Z0-9가-힣_-]/g, '')}-${Date.now().toString(36).slice(-4)}`;
    const payload = { id, author: author || 'PLAYER', shape: shapeObj, sharedAt: Date.now() };
    this.client.publish(`archetypes-game-v1/shapes/${id}`, JSON.stringify(payload), { qos: 0, retain: true });
    return true;
  }

  /**
   * Start advertising an open Host room every 3s.
   */
  startAdvertisingRoom(getInfoFn) {
    this.stopAdvertisingRoom();
    this._advertisedRoomFn = getInfoFn;
    const send = () => {
      if (!this.connected || !this.client || !this._advertisedRoomFn) return;
      const info = this._advertisedRoomFn();
      if (!info || !info.roomCode) return;
      this.client.publish(
        `archetypes-game-v1/rooms/${info.roomCode}`,
        JSON.stringify(info),
        { qos: 0, retain: false }
      );
    };
    send();
    this._advertiseTimer = setInterval(send, 3000);
  }

  stopAdvertisingRoom(roomCode = null) {
    if (this._advertiseTimer) {
      clearInterval(this._advertiseTimer);
      this._advertiseTimer = null;
    }
    if (roomCode && this.connected && this.client) {
      this.client.publish(
        `archetypes-game-v1/rooms/${roomCode}`,
        JSON.stringify({ roomCode, closed: true }),
        { qos: 0, retain: false }
      );
    }
    this._advertisedRoomFn = null;
  }

  /**
   * Publish a custom class to the shared Showcase (retained on broker!).
   */
  shareClassToShowcase(author, classDef) {
    if (!this.connected || !this.client || !classDef?.id) return false;
    const compact = {
      ...classDef,
      visuals: { ...(classDef.visuals || {}), flipbookFrames: [] },
    };
    const payload = {
      author: author || 'PLAYER',
      classDef: compact,
      sharedAt: Date.now(),
    };
    this.client.publish(
      `archetypes-game-v1/showcase/${compact.id}`,
      JSON.stringify(payload),
      { qos: 0, retain: true }
    );
    return true;
  }

  saveCloudSync(syncKey, payloadObj) {
    if (!this.client || !this.connected || !syncKey) return false;
    const cleanKey = encodeURIComponent(String(syncKey).trim().toUpperCase().slice(0, 24));
    const topic = `archetypes-game-v1/usersync/${cleanKey}`;
    try {
      const json = JSON.stringify({ ...payloadObj, updatedAt: Date.now() });
      this.client.publish(topic, json, { qos: 0, retain: true });
      return true;
    } catch (_) {
      return false;
    }
  }

  loadCloudSync(syncKey, onLoaded) {
    if (!this.client || !this.connected || !syncKey) return false;
    const cleanKey = encodeURIComponent(String(syncKey).trim().toUpperCase().slice(0, 24));
    const topic = `archetypes-game-v1/usersync/${cleanKey}`;
    const handler = (t, msg) => {
      if (t !== topic) return;
      this.client.off('message', handler);
      this.client.unsubscribe(topic);
      try {
        const data = JSON.parse(msg.toString());
        onLoaded?.(data);
      } catch (_) {
        onLoaded?.(null);
      }
    };
    this.client.on('message', handler);
    this.client.subscribe(topic);
    setTimeout(() => {
      this.client?.off?.('message', handler);
      this.client?.unsubscribe?.(topic);
    }, 6000);
    return true;
  }
}
