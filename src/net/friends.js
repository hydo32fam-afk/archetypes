/**
 * Serverless Friends, Room Invites & Floating 1:1 Popup Chat (MQTT WSS)
 *
 * - Persistent Friend Code (`ARCH-XXXX`) per user
 * - Add / Remove friends, live online presence heartbeat
 * - Floating Monochrome Kinetic Friend Drawer + 1:1 Popup Chat with hover-expand actions
 * - 1-Click Room Invite with instant Join button!
 */

import { showToast } from '../ui/toast.js';

const BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
const MY_CODE_KEY = 'archetypes_my_friend_code_v1';
const FRIENDS_LIST_KEY = 'archetypes_friends_v1';

function getOrCreateMyCode() {
  let code = localStorage.getItem(MY_CODE_KEY);
  if (!code) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 4; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
    code = `ARCH-${suffix}`;
    localStorage.setItem(MY_CODE_KEY, code);
  }
  return code;
}

export function initFriendsSystem({ getPlayerName, getCurrentRoomCode, onAcceptInvite }) {
  const myCode = getOrCreateMyCode();
  let friends = []; // [{ code, name, online, unread }]
  let chatHistory = new Map(); // code -> [{ from, text, time }]
  let activeChatCode = null;
  let client = null;

  try {
    const saved = JSON.parse(localStorage.getItem(FRIENDS_LIST_KEY) || '[]');
    if (Array.isArray(saved)) friends = saved.map((f) => ({ ...f, online: false, unread: 0 }));
  } catch (_) {}

  function saveFriends() {
    try {
      localStorage.setItem(FRIENDS_LIST_KEY, JSON.stringify(friends.map(({ code, name }) => ({ code, name }))));
    } catch (_) {}
  }

  // Build floating UI (matches ARCHETYPES monochrome kinetic theme)
  const dock = document.createElement('div');
  dock.id = 'friends-dock';
  dock.className = 'friends-dock';
  dock.innerHTML = `
    <button id="btn-friends-toggle" type="button" class="mini-btn friends-fab">
      <span>FRIENDS</span>
      <span id="friends-badge" class="friends-badge hidden">0</span>
    </button>
    <div id="friends-panel" class="friends-panel hidden">
      <div class="friends-head">
        <div>
          <div style="font-size:11px;color:#8a8a93;">내 친구 코드</div>
          <div style="display:flex;align-items:center;gap:6px;margin-top:2px;">
            <strong id="my-friend-code" style="font-family:var(--font-tech,monospace);color:#ffffff;font-size:13px;letter-spacing:1.2px;">${myCode}</strong>
            <button id="btn-copy-my-code" type="button" class="mini-btn" style="padding:1px 6px;font-size:10px;">복사</button>
          </div>
        </div>
        <button id="btn-friends-close" type="button" class="mini-btn" style="padding:2px 6px;">✕</button>
      </div>
      <div class="friends-add-row">
        <input id="friend-add-input" type="text" maxlength="12" placeholder="친구 코드 (예: ARCH-7K2M)" />
        <button id="btn-friend-add" type="button" class="mini-btn">추가</button>
      </div>
      <div id="friends-list" class="friends-list"></div>
    </div>
    <div id="friend-chat-popup" class="friend-chat-popup hidden">
      <div class="friends-head">
        <strong id="friend-chat-title" style="font-size:13px;">CHAT</strong>
        <div class="hover-expand-group" style="flex-direction:row;align-items:center;">
          <button type="button" class="mini-btn" style="padding:2px 6px;font-size:10px;">메뉴 ▾</button>
          <div class="hover-expand-tray" style="flex-direction:row;">
            <button id="btn-chat-invite" type="button" class="mini-btn" style="padding:2px 6px;font-size:10px;color:#ffffff;">방 초대</button>
          </div>
          <button id="btn-chat-close" type="button" class="mini-btn" style="padding:2px 6px;">✕</button>
        </div>
      </div>
      <div id="friend-chat-body" class="friend-chat-body"></div>
      <div class="friends-add-row">
        <input id="friend-chat-input" type="text" maxlength="200" placeholder="메시지 입력 (Enter)..." />
        <button id="btn-chat-send" type="button" class="mini-btn">전송</button>
      </div>
    </div>
  `;
  document.body.appendChild(dock);

  const btnToggle = dock.querySelector('#btn-friends-toggle');
  const badgeEl = dock.querySelector('#friends-badge');
  const panelEl = dock.querySelector('#friends-panel');
  const btnClose = dock.querySelector('#btn-friends-close');
  const btnCopyCode = dock.querySelector('#btn-copy-my-code');
  const addInput = dock.querySelector('#friend-add-input');
  const btnAdd = dock.querySelector('#btn-friend-add');
  const listEl = dock.querySelector('#friends-list');

  const chatPopup = dock.querySelector('#friend-chat-popup');
  const chatTitle = dock.querySelector('#friend-chat-title');
  const chatBody = dock.querySelector('#friend-chat-body');
  const chatInput = dock.querySelector('#friend-chat-input');
  const btnChatSend = dock.querySelector('#btn-chat-send');
  const btnChatInvite = dock.querySelector('#btn-chat-invite');
  const btnChatClose = dock.querySelector('#btn-chat-close');

  function updateBadge() {
    const totalUnread = friends.reduce((s, f) => s + (f.unread || 0), 0);
    badgeEl.textContent = String(totalUnread);
    badgeEl.classList.toggle('hidden', totalUnread === 0);
  }

  function renderList() {
    listEl.innerHTML = '';
    if (friends.length === 0) {
      listEl.innerHTML = `<div style="text-align:center;color:#777;padding:24px 0;font-size:11px;">추가된 친구가 없습니다.<br/>친구 코드를 입력해 추가해 보세요.</div>`;
      updateBadge();
      return;
    }
    for (const f of friends) {
      const row = document.createElement('div');
      row.className = 'friend-row';
      row.innerHTML = `
        <div style="display:flex;align-items:center;gap:6px;min-width:0;">
          <span style="width:7px;height:7px;border-radius:0;background:${f.online ? '#ffffff' : '#44444c'};box-shadow:${f.online ? '0 0 6px rgba(255,255,255,0.6)' : 'none'};flex-shrink:0;"></span>
          <span style="font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${f.name || f.code}</span>
          ${f.unread ? `<span class="friends-badge">${f.unread}</span>` : ''}
        </div>
        <div style="display:flex;gap:4px;">
          <button type="button" class="mini-btn f-chat" style="padding:2px 6px;font-size:10px;">채팅</button>
          <button type="button" class="mini-btn f-inv" style="padding:2px 6px;font-size:10px;color:#ffffff;">초대</button>
          <button type="button" class="mini-btn f-del" style="padding:2px 5px;font-size:10px;color:#a0a0ab;">✕</button>
        </div>
      `;
      row.querySelector('.f-chat').addEventListener('click', () => openChat(f.code));
      row.querySelector('.f-inv').addEventListener('click', () => sendInvite(f.code));
      row.querySelector('.f-del').addEventListener('click', () => {
        friends = friends.filter((x) => x.code !== f.code);
        saveFriends();
        renderList();
      });
      listEl.appendChild(row);
    }
    updateBadge();
  }

  function renderChat() {
    if (!activeChatCode) return;
    const f = friends.find((x) => x.code === activeChatCode);
    chatTitle.textContent = `${f?.name || activeChatCode}`;
    const msgs = chatHistory.get(activeChatCode) || [];
    chatBody.innerHTML = '';
    for (const m of msgs) {
      const div = document.createElement('div');
      div.className = `friend-msg ${m.from === myCode ? 'mine' : 'theirs'}`;
      if (m.inviteRoom) {
        div.innerHTML = `<div>방 초대: <strong>${m.inviteRoom}</strong></div><button type="button" class="mini-btn" style="margin-top:4px;color:#ffffff;border-color:rgba(255,255,255,0.45);">방 참가</button>`;
        div.querySelector('button').addEventListener('click', () => {
          onAcceptInvite?.(m.inviteRoom);
          chatPopup.classList.add('hidden');
        });
      } else {
        div.textContent = m.text;
      }
      chatBody.appendChild(div);
    }
    chatBody.scrollTop = chatBody.scrollHeight;
  }

  function openChat(code) {
    activeChatCode = code;
    const f = friends.find((x) => x.code === code);
    if (f) f.unread = 0;
    renderList();
    renderChat();
    chatPopup.classList.remove('hidden');
    chatInput.focus();
  }

  function sendChat(text) {
    if (!activeChatCode || !text.trim()) return;
    const payload = { type: 'CHAT', from: myCode, fromName: getPlayerName(), text: text.trim(), t: Date.now() };
    if (client?.connected) {
      client.publish(`archetypes-game-v1/dm/${activeChatCode}`, JSON.stringify(payload));
    }
    if (!chatHistory.has(activeChatCode)) chatHistory.set(activeChatCode, []);
    chatHistory.get(activeChatCode).push({ from: myCode, text: text.trim() });
    renderChat();
  }

  function sendInvite(targetCode) {
    const roomCode = getCurrentRoomCode?.();
    if (!roomCode || roomCode === 'SOLO') {
      showToast('먼저 온라인 방을 개설한 뒤 친구를 초대해 주세요.', 'warn');
      return;
    }
    const payload = { type: 'INVITE', from: myCode, fromName: getPlayerName(), roomCode, t: Date.now() };
    if (client?.connected) {
      client.publish(`archetypes-game-v1/dm/${targetCode}`, JSON.stringify(payload));
      showToast(`${targetCode}에게 방(${roomCode}) 초대를 보냈습니다!`, 'success');
    } else {
      showToast('온라인 연결 대기 중입니다.', 'warn');
    }
  }

  btnToggle.addEventListener('click', () => {
    panelEl.classList.toggle('hidden');
    renderList();
  });
  btnClose.addEventListener('click', () => panelEl.classList.add('hidden'));
  btnCopyCode.addEventListener('click', () => {
    navigator.clipboard?.writeText(myCode).catch(() => {});
    showToast(`내 친구 코드(${myCode})가 복사되었습니다!`, 'success');
  });
  btnAdd.addEventListener('click', () => {
    const raw = addInput.value.trim().toUpperCase();
    if (!raw || raw === myCode) {
      showToast('올바른 친구 코드를 입력하세요.', 'warn');
      return;
    }
    if (friends.some((f) => f.code === raw)) {
      showToast('이미 추가된 친구입니다.', 'info');
      return;
    }
    friends.push({ code: raw, name: raw, online: false, unread: 0 });
    saveFriends();
    if (client?.connected) client.subscribe(`archetypes-game-v1/presence/${raw}`);
    addInput.value = '';
    renderList();
    showToast(`친구 '${raw}'이(가) 추가되었습니다!`, 'success');
  });
  btnChatSend.addEventListener('click', () => { sendChat(chatInput.value); chatInput.value = ''; });
  chatInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { sendChat(chatInput.value); chatInput.value = ''; }
  });
  btnChatInvite.addEventListener('click', () => { if (activeChatCode) sendInvite(activeChatCode); });
  btnChatClose.addEventListener('click', () => { activeChatCode = null; chatPopup.classList.add('hidden'); });

  // Connect MQTT for DM + Presence
  if (typeof window.mqtt !== 'undefined') {
    client = window.mqtt.connect(BROKER_URL, {
      clientId: `arch-fr-${Math.random().toString(36).slice(2, 9)}`,
      clean: true,
      reconnectPeriod: 5000,
    });
    client.on('connect', () => {
      client.subscribe(`archetypes-game-v1/dm/${myCode}`);
      for (const f of friends) client.subscribe(`archetypes-game-v1/presence/${f.code}`);
      const beat = () => {
        if (!client?.connected) return;
        client.publish(`archetypes-game-v1/presence/${myCode}`, JSON.stringify({ code: myCode, name: getPlayerName(), t: Date.now() }));
      };
      beat();
      setInterval(beat, 6000);
    });
    client.on('message', (topic, payload) => {
      try {
        const data = JSON.parse(payload.toString());
        if (topic.startsWith('archetypes-game-v1/presence/')) {
          const f = friends.find((x) => x.code === data.code);
          if (f) {
            f.online = true;
            if (data.name) f.name = data.name;
            f.lastSeen = Date.now();
            renderList();
          }
        } else if (topic === `archetypes-game-v1/dm/${myCode}`) {
          let f = friends.find((x) => x.code === data.from);
          if (!f) {
            f = { code: data.from, name: data.fromName || data.from, online: true, unread: 0 };
            friends.push(f);
            saveFriends();
          }
          if (!chatHistory.has(data.from)) chatHistory.set(data.from, []);
          if (data.type === 'INVITE') {
            chatHistory.get(data.from).push({ from: data.from, inviteRoom: data.roomCode });
            showToast(`${f.name}님이 방(${data.roomCode})으로 초대했습니다!`, 'info', 4500);
            openChat(data.from);
          } else if (data.type === 'CHAT') {
            chatHistory.get(data.from).push({ from: data.from, text: data.text });
            if (activeChatCode === data.from && !chatPopup.classList.contains('hidden')) {
              renderChat();
            } else {
              f.unread = (f.unread || 0) + 1;
              renderList();
              showToast(`${f.name}: ${data.text.slice(0, 32)}`, 'info', 2600);
            }
          }
        }
      } catch (_) {}
    });
    setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const f of friends) {
        if (f.online && now - (f.lastSeen || 0) > 15000) { f.online = false; changed = true; }
      }
      if (changed) renderList();
    }, 5000);
  }

  renderList();
  return { myCode };
}
