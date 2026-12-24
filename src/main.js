import { CONFIG, APP_VERSION } from './config.js';
import { classRegistry, computePowerScore } from './classes/registry.js';
import { keybinds, formatKeyCode } from './game/keybinds.js';
import { createPlayerState, createDummyState, stepPlayerPhysics, tryFireWeapons, stepProjectiles, dispatchHitHooks, stepZones } from './sim/physics.js';
import { computeBotInput } from './sim/botAi.js';
import { BackgroundTicker } from './net/ticker.js';
import { NetworkManager } from './net/network.js';
import { DiscoveryClient } from './net/discovery.js';
import { InputManager } from './game/input.js';
import { RemoteInterpolator } from './game/interpolator.js';
import { Renderer } from './game/renderer.js';
import { ScreenRouter } from './ui/transitions.js';
import { initAiForge } from './ui/aiForge.js';
import { arenaRegistry, initArenaEditor, makeArenaThumbnailSvg } from './ui/arenaEditor.js';
import { initUiSounds, playOpeningSound, audioSettings, syncBgmVolume, soundLibrary } from './game/sound.js';

// Local PC & Installed App Admin privilege for managing the online Showcase
const IS_LOCAL_ADMIN =
  Boolean(window.archetypesDesktop?.isApp) ||
  ['localhost', '127.0.0.1', '::1', ''].includes(window.location.hostname) ||
  window.location.protocol === 'file:' ||
  window.matchMedia('(display-mode: standalone)').matches ||
  window.navigator.standalone === true ||
  /Electron/i.test(navigator.userAgent);

function bundleClassForShowcase(cls) {
  if (!cls || typeof cls !== 'object') return cls;
  const code = String(cls.scriptCode || '');
  const matches = [...code.matchAll(/soundId\s*:\s*['"]([^'"]+)['"]/g)];
  const embeddedSounds = { ...(cls.embeddedSounds || {}) };
  for (const m of matches) {
    const sName = m[1];
    const sObj = soundLibrary.getByName(sName);
    if (sObj?.dataUrl) embeddedSounds[sName] = sObj.dataUrl;
  }
  return Object.keys(embeddedSounds).length > 0 ? { ...cls, embeddedSounds } : cls;
}

function restoreEmbeddedSounds(cls) {
  if (!cls?.embeddedSounds || typeof cls.embeddedSounds !== 'object') return;
  for (const [sName, sUrl] of Object.entries(cls.embeddedSounds)) {
    if (!sName || !sUrl) continue;
    soundLibrary.registerRemote(sName, sUrl);
    if (!soundLibrary.sounds.some((x) => x.name === sName)) {
      soundLibrary.sounds.push({ name: sName, dataUrl: sUrl });
      soundLibrary._save();
    }
  }
}
import { showToast } from './ui/toast.js';
import { appConfirm, appPrompt } from './ui/dialog.js';
import { exportFullBackup, importFullBackup, getStorageUsageKB } from './game/storage.js';
import { initFriendsSystem } from './net/friends.js';
import { initTutorial } from './ui/tutorial.js';

initUiSounds();

// DOM Elements
const canvas = document.getElementById('game-canvas');
const hudEl = document.getElementById('hud');
const nameInput = document.getElementById('player-name');
const roomCodeInput = document.getElementById('room-code');
const playStatus = document.getElementById('play-status');
const customFileInput = document.getElementById('custom-class-file');
const customCardsGrid = document.getElementById('custom-cards-grid');

// Room Lobby DOM
const roomModeBadge = document.getElementById('room-mode-badge');
const roomCodeDisplay = document.getElementById('room-code-display');
const btnRoomPrivacy = document.getElementById('btn-room-privacy');
const btnCopyRoom = document.getElementById('btn-copy-room');
const btnStartMatch = document.getElementById('btn-start-match');
const btnRoomLeave = document.getElementById('btn-room-leave');
const teamASlotsEl = document.getElementById('team-a-slots');
const teamBSlotsEl = document.getElementById('team-b-slots');
const roomStatusText = document.getElementById('room-status-text');

// HUD DOM
const hudRole = document.getElementById('hud-role');
const hudRoom = document.getElementById('hud-room');
const hudFps = document.getElementById('hud-fps');
const hudPing = document.getElementById('hud-ping');
const hudTick = document.getElementById('hud-tick');
const hudClass = document.getElementById('hud-class');
const hudFocus = document.getElementById('hud-focus');
const hudMode = document.getElementById('hud-mode');
const hudScoreText = document.getElementById('hud-score-text');
const btnHudLobby = document.getElementById('btn-hud-lobby');
const btnHudLeave = document.getElementById('btn-hud-leave');

// Mode settings DOM
const modeTabs = document.querySelectorAll('#mode-bar .mode-tab');
const optKillsWrap = document.getElementById('opt-kills-wrap');
const optRoundsWrap = document.getElementById('opt-rounds-wrap');
const optTimeWrap = document.getElementById('opt-time-wrap');
const optRespawnWrap = document.getElementById('opt-respawn-wrap');
const optFfWrap = document.getElementById('opt-ff-wrap');
const optTargetKills = document.getElementById('opt-targetKills');
const optTargetRounds = document.getElementById('opt-targetRounds');
const optRoundTime = document.getElementById('opt-roundTime');
const optRespawnTime = document.getElementById('opt-respawnTime');
const optMaxPower = document.getElementById('opt-maxPower');
const optFriendlyFire = document.getElementById('opt-friendlyFire');
const teamAColEl = document.getElementById('team-a-col');
const teamBColEl = document.getElementById('team-b-col');

// Card Detail Modal DOM
const cardModal = document.getElementById('card-modal');
const mRole = document.getElementById('m-role');
const mEng = document.getElementById('m-eng');
const mName = document.getElementById('m-name');
const mDesc = document.getElementById('m-desc');
const mStats = document.getElementById('m-stats');
const mClose = document.getElementById('m-close');
const mShare = document.getElementById('m-share');
const mImport = document.getElementById('m-import');
const mDelete = document.getElementById('m-delete');

// Mobile Touch Controls DOM
const mobileControlsEl = document.getElementById('mobile-controls');
const joyZoneEl = document.getElementById('joy-zone');
const joyKnobEl = document.getElementById('joy-knob');
let isTouchDevice = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
window.addEventListener('touchstart', () => {
  isTouchDevice = true;
  if (inMatch && mobileControlsEl) mobileControlsEl.classList.remove('hidden');
}, { once: true, passive: true });

// Tap-to-expand 3-way Custom button on touch devices
const splitCustomWrap = document.querySelector('.split-custom-wrap');
if (splitCustomWrap) {
  splitCustomWrap.addEventListener('touchstart', (e) => {
    if (!splitCustomWrap.classList.contains('open')) {
      e.preventDefault();
      splitCustomWrap.classList.add('open');
    }
  }, { passive: false });
}

// Virtual Joystick handler
let joyTouchId = null;
if (joyZoneEl && joyKnobEl) {
  const updateJoy = (touch) => {
    const rect = joyZoneEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = 42;
    let dx = touch.clientX - cx;
    let dy = touch.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    joyKnobEl.style.transform = `translate(${dx}px, ${dy}px)`;
    inputMgr?.setTouchMove(dx / maxR, dy / maxR);
  };
  joyZoneEl.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    joyTouchId = t.identifier;
    updateJoy(t);
  }, { passive: false });
  joyZoneEl.addEventListener('touchmove', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) updateJoy(t);
    }
  }, { passive: false });
  const endJoy = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) {
        joyTouchId = null;
        joyKnobEl.style.transform = 'translate(0px, 0px)';
        inputMgr?.setTouchMove(0, 0);
      }
    }
  };
  joyZoneEl.addEventListener('touchend', endJoy);
  joyZoneEl.addEventListener('touchcancel', endJoy);
}

// Mobile Action Buttons (FIRE, SKILL, DASH, Q, E, G, SHIFT)
document.querySelectorAll('.touch-btn').forEach((btn) => {
  const vkey = btn.dataset.vkey;
  btn.addEventListener('touchstart', (e) => {
    e.preventDefault();
    btn.classList.add('active-touch');
    inputMgr?.pressVirtualKey(vkey);
  }, { passive: false });
  const release = (e) => {
    e.preventDefault();
    btn.classList.remove('active-touch');
    inputMgr?.releaseVirtualKey(vkey);
  };
  btn.addEventListener('touchend', release, { passive: false });
  btn.addEventListener('touchcancel', release, { passive: false });
});

// Touch directly on canvas aims toward finger
canvas.addEventListener('touchmove', (e) => {
  if (!inMatch || !inputMgr) return;
  for (const t of e.changedTouches) {
    if (t.identifier !== joyTouchId) {
      const rect = canvas.getBoundingClientRect();
      inputMgr.setTouchAim(t.clientX - rect.left, t.clientY - rect.top);
    }
  }
}, { passive: true });

// Discovery / Live Rooms / My Custom / Showcase DOM
const discoveryStatusEl = document.getElementById('discovery-status');
const liveRoomsListEl = document.getElementById('live-rooms-list');
const liveRoomsCountEl = document.getElementById('live-rooms-count');
const tabMyClasses = document.getElementById('tab-my-classes');
const tabMyArenas = document.getElementById('tab-my-arenas');
const tabMyShapes = document.getElementById('tab-my-shapes');
const customSearchEl = document.getElementById('custom-search');
const customRoleFilterEl = document.getElementById('custom-role-filter');
const customSortEl = document.getElementById('custom-sort');
const customHeaderHint = document.getElementById('custom-header-hint');
const scUploadModal = document.getElementById('showcase-upload-modal');
const scUploadTitle = document.getElementById('sc-upload-title');
const scUploadGrid = document.getElementById('sc-upload-grid');
const scUploadClose = document.getElementById('sc-upload-close');

function updateSlidingTab(containerId) {
  const wrap = document.getElementById(containerId);
  if (!wrap) return;
  const slider = wrap.querySelector('.tab-slider');
  const active = wrap.querySelector('.card-tab.active');
  if (!slider || !active) return;
  slider.style.width = `${active.offsetWidth}px`;
  slider.style.transform = `translateX(${active.offsetLeft - 3}px)`;
}

scUploadClose?.addEventListener('click', () => scUploadModal?.classList.add('hidden'));

function openShowcaseUploadModal(kind) {
  if (!scUploadModal || !scUploadGrid) return;
  scUploadGrid.innerHTML = '';
  const kindLabel = kind === 'arenas' ? '전장' : kind === 'shapes' ? '도형' : '클래스';
  if (scUploadTitle) scUploadTitle.textContent = `내 커스텀 ${kindLabel} 업로드`;

  const items = kind === 'arenas'
    ? arenaRegistry.getAll()
    : kind === 'shapes'
      ? forgeApi.getGlobalShapes()
      : classRegistry.getAll().filter((c) => !c.builtin);

  if (items.length === 0) {
    scUploadGrid.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:#888;padding:36px 0;font-size:12px;">업로드할 내 ${kindLabel}이(가) 없습니다. 먼저 제작해 주세요!</div>`;
  } else {
    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'class-card';
      card.style.cssText = 'padding:10px;cursor:pointer;min-height:110px;display:flex;flex-direction:column;justify-content:space-between;';
      if (kind === 'arenas') {
        card.innerHTML = `<div style="height:66px;margin-bottom:6px;">${makeArenaThumbnailSvg(item)}</div><div style="font-size:12px;font-weight:700;text-align:center;">${item.name}</div>`;
      } else if (kind === 'shapes') {
        card.innerHTML = `<div style="width:56px;height:56px;margin:4px auto;">${forgeApi.makeShapeSvg(item)}</div><div style="font-size:12px;font-weight:700;text-align:center;">${item.name}</div>`;
      } else {
        card.innerHTML = `<div class="card-top"><span class="card-role">${item.roleTag || 'CUSTOM'}</span><span class="card-power">${item.powerScore ?? computePowerScore(item)}</span></div><div class="card-name" style="font-size:14px;">${item.name}</div>`;
      }
      card.addEventListener('click', async () => {
        const okConfirm = await appConfirm(`'${item.name}'을(를) 온라인 쇼케이스에 업로드할까요?`, { okText: '업로드' });
        if (!okConfirm) return;
        let ok = false;
        if (kind === 'arenas') ok = discovery.shareArenaToShowcase(getPlayerName(), item);
        else if (kind === 'shapes') ok = discovery.shareShapeToShowcase(getPlayerName(), item);
        else ok = discovery.shareClassToShowcase(getPlayerName(), bundleClassForShowcase(item));
        showToast(ok ? `'${item.name}' 쇼케이스 업로드 완료!` : '온라인 연결 대기 중입니다.', ok ? 'success' : 'warn');
        scUploadModal.classList.add('hidden');
      });
      scUploadGrid.appendChild(card);
    }
  }
  scUploadModal.classList.remove('hidden');
}

customRoleFilterEl?.addEventListener('change', () => renderCustomCards());
const btnToggleAdvRules = document.getElementById('btn-toggle-adv-rules');
const modeSettingsEl = document.getElementById('mode-settings');

btnToggleAdvRules?.addEventListener('click', () => {
  if (!modeSettingsEl) return;
  const hidden = modeSettingsEl.classList.toggle('hidden');
  btnToggleAdvRules.textContent = hidden ? '⚙ 고급 설정' : '⚙ 고급 설정 닫기';
});
customSearchEl?.addEventListener('input', () => renderCustomCards());
customSortEl?.addEventListener('change', () => renderCustomCards());

const showcaseCardsGrid = document.getElementById('showcase-cards-grid');
const showcaseHeaderHint = document.getElementById('showcase-header-hint');
const tabScClasses = document.getElementById('tab-sc-classes');
const tabScArenas = document.getElementById('tab-sc-arenas');
const tabScShapes = document.getElementById('tab-sc-shapes');
const optArenaSelect = document.getElementById('opt-arena-select');

// Settings Keybinds DOM
const keybindListEl = document.getElementById('keybind-list');
const btnResetKeys = document.getElementById('btn-reset-keys');

const renderer = new Renderer(canvas);
const router = new ScreenRouter();
const interpolator = new RemoteInterpolator();

let menuMouseX = window.innerWidth / 2;
let menuMouseY = window.innerHeight / 2;
window.addEventListener('mousemove', (e) => {
  menuMouseX = e.clientX;
  menuMouseY = e.clientY;
});

// Session & Match state
let net = null;
let ticker = null;
let inputMgr = null;
let inMatch = false;
let isDummyMode = false;
let returnScreenAfterDummy = null;
let selectedArenaId = 'default';
let showcaseArenas = [];
let showcaseTabMode = 'classes'; // 'classes' | 'arenas' | 'shapes'
let isRoomPublic = true;
let currentArenaW = CONFIG.ARENA_WIDTH;
let currentArenaH = CONFIG.ARENA_HEIGHT;

// Game Mode & Match Scoreboard State
let matchConfig = {
  mode: 'normal', // 'normal' (team rounds) | 'ffa' (deathmatch) | 'free' (free arena)
  targetKills: 10,
  targetRounds: 3,
  roundTime: 60,
  respawnTime: 2,
  maxPower: 0, // 0 = unlimited
  friendlyFire: false,
};
let matchScore = {
  teamA: 0,
  teamB: 0,
  round: 1,
  roundTimer: 60,
  killsByPlayer: {},
  winnerText: '',
};

const roomRoster = new Map();
let openClassDropdownFor = null;

// Host authoritative match state
const hostPlayers = new Map();
const hostClientInputs = new Map();
let hostProjectiles = [];
let hostWalls = [];
let hostZones = [];
let hostPendingEffects = [];
let hostPendingHits = [];
let nextProjId = 1;
let hostTickCount = 0;

// Client prediction & synced state
let localPredicted = null;
const clientProjectilesMap = new Map(); // id -> smoothly extrapolated projectile
let clientWalls = [];
let clientZones = [];
let inputSeq = 0;
let pendingInputs = [];
let clientTickCount = 0;
let lastSentInputKey = '';

// ---------- Helpers ----------
function getPlayerName() {
  const raw = (nameInput.value || '').trim();
  return raw || `PLAYER-${Math.floor(100 + Math.random() * 900)}`;
}

function setPlayStatus(msg, isError = false) {
  playStatus.textContent = msg;
  playStatus.classList.toggle('error', isError);
}

function pickTeamForNewPlayer() {
  let countA = 0;
  let countB = 0;
  for (const p of roomRoster.values()) {
    if (p.team === 'A') countA++;
    else countB++;
  }
  if (countA <= countB && countA < 5) return 'A';
  if (countB < 5) return 'B';
  return 'A';
}

function applyCardVisuals(el, cls) {
  const style = cls.cardStyle || { borderStyle: 'solid', borderWidth: 1, pattern: 'none' };
  el.className = `class-card filled border-${style.borderStyle || 'solid'} pattern-${style.pattern || 'none'}`;
  el.style.borderWidth = `${style.borderWidth || 1}px`;
  el.innerHTML = `
    <div>
      <div class="card-top">
        <span class="card-eng">${cls.engName}</span>
        <span class="card-role">${cls.roleTag || 'CLASS'}</span>
      </div>
      <div class="card-name">${cls.name}</div>
    </div>
    <div class="card-desc">${cls.summary || cls.description}</div>
    <div class="card-mini-stats">
      <span>PWR ${cls.powerScore ?? computePowerScore(cls)}</span>
      <span>HP ${cls.stats.maxHp}</span>
      <span>SPD ${cls.stats.moveSpeed}</span>
    </div>
  `;
}

// ---------- Card Detail Modal ----------
let modalClassObj = null;
let modalIsShowcase = false;
function openCardModal(cls, isShowcase = false) {
  modalClassObj = cls;
  modalIsShowcase = isShowcase;
  mRole.textContent = cls.roleTag || 'CLASS';
  mEng.textContent = cls.engName;
  mName.textContent = cls.name;
  mDesc.textContent = cls.description || cls.summary || '';
  const s = cls.stats;
  const pwr = cls.powerScore ?? computePowerScore(cls);
  mStats.innerHTML = `
    <div class="stat-chip"><span>전투력 (블래스터=100)</span><strong>${pwr}</strong></div>
    <div class="stat-chip"><span>최대 체력</span><strong>${s.maxHp}</strong></div>
    <div class="stat-chip"><span>이동 속도</span><strong>${s.moveSpeed}</strong></div>
    <div class="stat-chip"><span>대시 쿨다운</span><strong>${s.dashCooldown}s</strong></div>
    <div class="stat-chip"><span>좌클릭 데미지</span><strong>${s.primaryDamage} × ${s.primaryCount || 1}</strong></div>
    <div class="stat-chip"><span>우클릭 데미지</span><strong>${s.secondaryDamage} × ${s.secondaryCount || 1}</strong></div>
  `;
  mShare.classList.toggle('hidden', isShowcase || Boolean(cls.builtin));
  mImport.classList.toggle('hidden', !isShowcase);
  mDelete.classList.toggle('hidden', isShowcase || Boolean(cls.builtin));
  cardModal.classList.remove('hidden');
}

mClose.addEventListener('click', () => cardModal.classList.add('hidden'));
cardModal.addEventListener('click', (e) => {
  if (e.target === cardModal) cardModal.classList.add('hidden');
});
mDelete.addEventListener('click', () => {
  if (modalClassObj?.id) {
    classRegistry.removeCustom(modalClassObj.id);
    forgeApi.removeProjectByClassId(modalClassObj.id);
    cardModal.classList.add('hidden');
  }
});
mShare.addEventListener('click', () => {
  if (!modalClassObj) return;
  const ok = discovery.shareClassToShowcase(getPlayerName(), bundleClassForShowcase(modalClassObj));
  mShare.textContent = ok ? '공유 완료!' : '연결 대기 중';
  setTimeout(() => { mShare.textContent = '쇼케이스 공유'; }, 1600);
});
mImport.addEventListener('click', () => {
  if (!modalClassObj) return;
  restoreEmbeddedSounds(modalClassObj);
  classRegistry.registerCustom(modalClassObj);
  mImport.textContent = '추가됨!';
  setTimeout(() => {
    mImport.textContent = '내 카드에 추가';
    cardModal.classList.add('hidden');
  }, 900);
});

// ---------- Custom Classes Grid & Online Showcase ----------
let customTabMode = 'mine'; // 'mine' | 'showcase' | 'shapes'
let showcaseItems = [];
let showcaseShapes = [];

function renderCustomCards() {
  customCardsGrid.innerHTML = '';
  requestAnimationFrame(() => updateSlidingTab('my-custom-tabs'));

  if (customTabMode === 'shapes') {
    customHeaderHint.textContent = `온라인 도형 쇼케이스 (${showcaseShapes.length}개) · 클릭해 내 도형 상자에 추가`;
    if (showcaseShapes.length === 0) {
      customCardsGrid.innerHTML = `<div class="rooms-empty" style="grid-column:1/-1;padding:60px 0;">공유된 도형이 아직 없습니다.<br/>AI 클래스 스튜디오 → [+ 도형 그리기]에서 [쇼케이스 공유]를 눌러보세요!</div>`;
      return;
    }
    for (const item of showcaseShapes) {
      const s = item.shape;
      const card = document.createElement('div');
      card.className = 'class-card filled border-corners';
      card.style.alignItems = 'center';
      card.style.justifyContent = 'center';
      card.style.gap = '10px';
      card.innerHTML = `
        <div style="width:76px;height:76px;color:#fff;">${forgeApi.makeShapeSvg(s).replace('<svg ', '<svg style="width:76px;height:76px;" ')}</div>
        <div style="font-size:15px;font-weight:700;">${s.name}</div>
        <div style="font-size:10px;color:#8a8a93;">BY ${item.author} · 클릭해 추가</div>
      `;
      card.addEventListener('click', () => {
        forgeApi.addGlobalShape(s);
        card.querySelector('div:last-child').textContent = '도형 상자에 추가됨!';
      });
      customCardsGrid.appendChild(card);
    }
    return;
  }

  if (customTabMode === 'arenas') {
    if (customRoleFilterEl) customRoleFilterEl.classList.add('hidden');
    customHeaderHint.textContent = '내 커스텀 전장 · 클릭: 편집기로 열기 · 우클릭: 삭제';
    const q = (customSearchEl?.value || '').trim().toLowerCase();
    const arenas = arenaRegistry.getAll().filter((a) => !q || (a.name || '').toLowerCase().includes(q));
    const addCard = document.createElement('div');
    addCard.className = 'class-card empty';
    addCard.innerHTML = `<span class="plus-icon">+</span><span class="empty-label">새 전장 만들기</span>`;
    addCard.addEventListener('click', () => {
      arenaEditorApi.loadArena(null);
      router.go('map-editor');
    });
    customCardsGrid.appendChild(addCard);
    for (const a of arenas) {
      const card = document.createElement('div');
      card.className = 'class-card';
      card.innerHTML = `
        <div style="width:100%;aspect-ratio:16/10;margin-bottom:8px;overflow:hidden;border-radius:2px;">${makeArenaThumbnailSvg(a)}</div>
        <div class="card-name" style="font-size:14px;">${a.name}</div>
        <div class="card-summary">벽 ${a.walls?.length || 0} · 도형 ${a.shapes?.length || 0} · 장판 ${a.zones?.length || 0}</div>
      `;
      card.addEventListener('click', () => {
        arenaEditorApi.loadArena(a);
        router.go('map-editor');
      });
      card.addEventListener('contextmenu', async (e) => {
        e.preventDefault();
        if (await appConfirm(`'${a.name}' 전장을 삭제할까요?`, { okText: '삭제' })) {
          arenaRegistry.removeArena(a.id);
        }
      });
      customCardsGrid.appendChild(card);
    }
    return;
  }

  if (customTabMode === 'shapes') {
    if (customRoleFilterEl) customRoleFilterEl.classList.add('hidden');
    customHeaderHint.textContent = '내 도형 상자 · 클릭: 편집기 열기 · 공유 버튼: 쇼케이스 공유 · 우클릭: 삭제';
    const shapes = forgeApi.getGlobalShapes();
    const addCard = document.createElement('div');
    addCard.className = 'class-card empty';
    addCard.innerHTML = `<span class="plus-icon">+</span><span class="empty-label">새 도형 만들기</span>`;
    addCard.addEventListener('click', () => forgeApi.openNewShapeEditor());
    customCardsGrid.appendChild(addCard);
    for (const s of shapes) {
      const card = document.createElement('div');
      card.className = 'class-card';
      card.innerHTML = `
        <div style="width:72px;height:72px;margin:8px auto 4px;">${forgeApi.makeShapeSvg(s)}</div>
        <div style="font-size:14px;font-weight:700;text-align:center;">${s.name}</div>
        <div style="font-size:10px;color:#8a8a93;text-align:center;margin-top:2px;">꼭짓점 ${s.points?.length || 0} · 선 ${s.edges?.length || 0}</div>
        <div style="display:flex;gap:4px;justify-content:center;margin-top:8px;">
          <button type="button" class="mini-btn sc-share-btn" style="font-size:10px;padding:2px 6px;">쇼케이스 공유</button>
        </div>
      `;
      card.querySelector('.sc-share-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        const ok = discovery.shareShapeToShowcase(getPlayerName(), s);
        e.currentTarget.textContent = ok ? '공유됨!' : '연결 대기';
      });
      card.addEventListener('click', () => forgeApi.openShapeEditor(s));
      card.addEventListener('contextmenu', async (e) => {
        e.preventDefault();
        if (await appConfirm(`'${s.name}' 도형을 삭제할까요?`, { okText: '삭제' })) {
          forgeApi.deleteGlobalShape(s.name);
          renderCustomCards();
        }
      });
      customCardsGrid.appendChild(card);
    }
    return;
  }

  if (customRoleFilterEl) customRoleFilterEl.classList.remove('hidden');
  customHeaderHint.textContent = '카드 클릭: 상세 보기 · 상단 + 카드: .js 불러오기';
  const q = (customSearchEl?.value || '').trim().toLowerCase();
  const roleFilter = customRoleFilterEl?.value || 'ALL';
  const sortMode = customSortEl?.value || 'default';
  let all = classRegistry.getAll().slice();
  if (roleFilter !== 'ALL') {
    all = all.filter((c) => String(c.roleTag || 'CUSTOM').toUpperCase() === roleFilter);
  }
  if (q) {
    all = all.filter((c) => (c.name || '').toLowerCase().includes(q) || (c.engName || '').toLowerCase().includes(q) || (c.roleTag || '').toLowerCase().includes(q));
  }
  if (sortMode === 'name') {
    all.sort((a, b) => (a.name || '').localeCompare(b.name || '', 'ko'));
  } else if (sortMode === 'power') {
    all.sort((a, b) => (b.powerScore ?? computePowerScore(b)) - (a.powerScore ?? computePowerScore(a)));
  }

  const importCard = document.createElement('div');
  importCard.className = 'class-card empty';
  importCard.innerHTML = `<span class="plus-icon">+</span><span class="empty-label">IMPORT .JS</span>`;
  importCard.addEventListener('click', () => {
    customFileInput.value = '';
    customFileInput.click();
  });
  customCardsGrid.appendChild(importCard);

  for (const cls of all) {
    const card = document.createElement('div');
    applyCardVisuals(card, cls);
    card.addEventListener('click', () => openCardModal(cls, false));
    customCardsGrid.appendChild(card);
  }
}

function renderShowcaseCards() {
  if (!showcaseCardsGrid) return;
  showcaseCardsGrid.innerHTML = '';
  requestAnimationFrame(() => updateSlidingTab('showcase-tabs'));

  const addUploadCard = (kind, label) => {
    const upCard = document.createElement('div');
    upCard.className = 'class-card empty';
    upCard.innerHTML = `<span class="plus-icon">+</span><span class="empty-label">${label}</span>`;
    upCard.addEventListener('click', () => openShowcaseUploadModal(kind));
    showcaseCardsGrid.appendChild(upCard);
  };

  const myName = getPlayerName();
  document.getElementById('showcase-admin-badge')?.classList.toggle('hidden', !IS_LOCAL_ADMIN);
  const canDelete = (author) => IS_LOCAL_ADMIN || author === myName;
  const attachDeleteIfMine = (card, kind, id, label) => {
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'mini-btn';
    delBtn.style.cssText = 'margin-top:6px;font-size:10px;padding:2px 6px;align-self:flex-end;';
    delBtn.textContent = IS_LOCAL_ADMIN ? '관리자 삭제' : '삭제';
    delBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (await appConfirm(`쇼케이스에서 '${label}'을(를) 삭제할까요?`, { okText: '삭제' })) {
        discovery.removeShowcaseItem(kind, id);
        showToast(`'${label}'이(가) 쇼케이스에서 삭제되었습니다.`, 'info');
      }
    });
    card.appendChild(delBtn);
  };

  if (showcaseTabMode === 'arenas') {
    showcaseHeaderHint.textContent = `전장 쇼케이스 (${showcaseArenas.length}개) · 클릭: 내 전장에 추가 · + 카드: 내 전장 업로드`;
    addUploadCard('arenas', '내 전장 업로드');
    for (const item of showcaseArenas) {
      if (!item?.arena) continue;
      const a = item.arena;
      const card = document.createElement('div');
      card.className = 'class-card';
      card.innerHTML = `
        <div style="width:100%;aspect-ratio:16/10;margin-bottom:8px;overflow:hidden;border-radius:2px;">${makeArenaThumbnailSvg(a)}</div>
        <div class="card-name" style="font-size:14px;">${a.name}</div>
        <div class="card-summary">BY ${item.author} · 벽 ${a.walls?.length || 0} · 장판 ${a.zones?.length || 0}</div>
      `;
      if (canDelete(item.author)) attachDeleteIfMine(card, 'arenas', item.id || a.id, a.name);
      card.addEventListener('click', () => {
        arenaRegistry.saveArena({ ...a, id: undefined });
        showToast(`'${a.name}' 전장이 내 커스텀에 추가되었습니다!`, 'success');
      });
      showcaseCardsGrid.appendChild(card);
    }
    return;
  }

  if (showcaseTabMode === 'shapes') {
    showcaseHeaderHint.textContent = `도형 쇼케이스 (${showcaseShapes.length}개) · 클릭: 도형 상자에 추가 · + 카드: 내 도형 업로드`;
    addUploadCard('shapes', '내 도형 업로드');
    for (const item of showcaseShapes) {
      if (!item?.shape) continue;
      const s = item.shape;
      const card = document.createElement('div');
      card.className = 'class-card';
      card.innerHTML = `
        <div style="width:72px;height:72px;margin:10px auto 6px;">${forgeApi.makeShapeSvg(s)}</div>
        <div style="font-size:14px;font-weight:700;text-align:center;">${s.name}</div>
        <div style="font-size:10px;color:#8a8a93;text-align:center;margin-top:4px;">BY ${item.author}</div>
      `;
      if (canDelete(item.author)) attachDeleteIfMine(card, 'shapes', item.id, s.name);
      card.addEventListener('click', () => {
        forgeApi.addGlobalShape(s);
        showToast(`'${s.name}' 도형이 도형 상자에 추가되었습니다!`, 'success');
      });
      showcaseCardsGrid.appendChild(card);
    }
    return;
  }

  showcaseHeaderHint.textContent = `클래스 쇼케이스 (${showcaseItems.length}개) · 클릭: 내 카드에 추가 · + 카드: 내 클래스 업로드`;
  addUploadCard('classes', '내 클래스 업로드');
  for (const item of showcaseItems) {
    if (!item?.classDef) continue;
    const card = document.createElement('div');
    applyCardVisuals(card, item.classDef);
    const authorTag = document.createElement('div');
    authorTag.style.cssText = 'font-size:10px;color:#8a8a93;margin-top:4px;';
    authorTag.textContent = `BY ${item.author}`;
    card.appendChild(authorTag);
    if (canDelete(item.author)) attachDeleteIfMine(card, 'classes', item.classDef.id, item.classDef.name);
    card.addEventListener('click', () => openCardModal(item.classDef, true));
    showcaseCardsGrid.appendChild(card);
  }
}

tabMyClasses?.addEventListener('click', () => {
  customTabMode = 'classes';
  tabMyClasses.classList.add('active');
  tabMyArenas?.classList.remove('active');
  tabMyShapes?.classList.remove('active');
  renderCustomCards();
});
tabMyArenas?.addEventListener('click', () => {
  customTabMode = 'arenas';
  tabMyArenas.classList.add('active');
  tabMyClasses?.classList.remove('active');
  tabMyShapes?.classList.remove('active');
  renderCustomCards();
});
tabMyShapes?.addEventListener('click', () => {
  customTabMode = 'shapes';
  tabMyShapes.classList.add('active');
  tabMyClasses?.classList.remove('active');
  tabMyArenas?.classList.remove('active');
  renderCustomCards();
});

tabScClasses?.addEventListener('click', () => {
  showcaseTabMode = 'classes';
  tabScClasses.classList.add('active');
  tabScArenas?.classList.remove('active');
  tabScShapes?.classList.remove('active');
  renderShowcaseCards();
});
tabScArenas?.addEventListener('click', () => {
  showcaseTabMode = 'arenas';
  tabScArenas.classList.add('active');
  tabScClasses?.classList.remove('active');
  tabScShapes?.classList.remove('active');
  renderShowcaseCards();
});
tabScShapes?.addEventListener('click', () => {
  showcaseTabMode = 'shapes';
  tabScShapes.classList.add('active');
  tabScClasses?.classList.remove('active');
  tabScArenas?.classList.remove('active');
  renderShowcaseCards();
});

// ---------- Serverless Discovery (Live Open Rooms + Showcase) ----------
const discovery = new DiscoveryClient({
  onStatus: (st) => {
    if (discoveryStatusEl) discoveryStatusEl.textContent = st;
  },
  onRoomsUpdate: (rooms) => {
    if (!liveRoomsListEl) return;
    liveRoomsCountEl.textContent = `${rooms.length}개 활성`;
    if (rooms.length === 0) {
      liveRoomsListEl.innerHTML = `<div class="rooms-empty">현재 열린 방이 없습니다.<br/>룸을 개설하면 친구들에게 자동 표시됩니다.</div>`;
      return;
    }
    liveRoomsListEl.innerHTML = '';
    for (const r of rooms) {
      const modeName = r.mode === 'ffa' ? '데스매치' : r.mode === 'round' ? '라운드전' : '팀전';
      const card = document.createElement('div');
      card.className = 'live-room-card';
      card.innerHTML = `
        <div class="live-room-info">
          <span class="live-room-title">${r.hostName}의 방 (${r.roomCode})</span>
          <span class="live-room-meta">${modeName} · ${r.count || 1}/10명 · ${r.inMatch ? '전투 중' : '대기실'}</span>
        </div>
        <button class="mini-btn">참가</button>
      `;
      card.querySelector('button').addEventListener('click', () => {
        roomCodeInput.value = r.roomCode;
        startSession('join');
      });
      liveRoomsListEl.appendChild(card);
    }
  },
  onShowcaseUpdate: (items) => {
    showcaseItems = items;
    renderShowcaseCards();
  },
  onShapesUpdate: (items) => {
    showcaseShapes = items;
    renderShowcaseCards();
  },
  onArenasUpdate: (items) => {
    showcaseArenas = items;
    renderShowcaseCards();
  },
});
discovery.connect();

customFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  await classRegistry.registerFromFile(file);
});

classRegistry.onChange(() => {
  renderCustomCards();
  renderRoomRoster();
});

// ---------- AI Class Studio ----------
let testOpponentMode = 'dummy';
const forgeApi = initAiForge(
  applyCardVisuals,
  (shapeObj) => discovery.shareShapeToShowcase(getPlayerName(), shapeObj),
  (savedClass, oppMode = 'dummy') => {
    returnScreenAfterDummy = 'forge';
    testOpponentMode = oppMode === 'bot' ? 'bot' : 'dummy';
    startSession('dummy', savedClass.id, true);
  }
);

// ---------- Arena Builder & Map Selector ----------
const arenaEditorApi = initArenaEditor({
  getGlobalShapes: () => forgeApi.getGlobalShapes(),
  onShareArena: (arenaObj) => discovery.shareArenaToShowcase(getPlayerName(), arenaObj),
});

function refreshArenaSelector() {
  if (!optArenaSelect) return;
  const prev = selectedArenaId;
  optArenaSelect.innerHTML = '<option value="default">기본 전장</option>';
  for (const a of arenaRegistry.getAll()) {
    const opt = document.createElement('option');
    opt.value = a.id;
    opt.textContent = a.name;
    optArenaSelect.appendChild(opt);
  }
  optArenaSelect.value = arenaRegistry.getById(prev) ? prev : 'default';
  selectedArenaId = optArenaSelect.value;
}
optArenaSelect?.addEventListener('change', () => {
  selectedArenaId = optArenaSelect.value || 'default';
});
arenaRegistry.onChange(() => {
  refreshArenaSelector();
  if (customTabMode === 'arenas') renderCustomCards();
});
refreshArenaSelector();

// ---------- Settings: Keybinds ----------
const KEYBIND_LABELS = [
  { action: 'up', label: '위로 이동' },
  { action: 'down', label: '아래로 이동' },
  { action: 'left', label: '왼쪽 이동' },
  { action: 'right', label: '오른쪽 이동' },
  { action: 'dash', label: '대시' },
];
let listeningAction = null;

function renderKeybinds() {
  keybindListEl.innerHTML = '';
  for (const item of KEYBIND_LABELS) {
    const row = document.createElement('div');
    row.className = 'keybind-row';
    const isListening = listeningAction === item.action;
    row.innerHTML = `
      <span>${item.label}</span>
      <button class="keybind-btn ${isListening ? 'listening' : ''}" data-action="${item.action}">
        ${isListening ? '키 입력...' : formatKeyCode(keybinds.get(item.action))}
      </button>
    `;
    row.querySelector('.keybind-btn').addEventListener('click', () => {
      listeningAction = isListening ? null : item.action;
      renderKeybinds();
    });
    keybindListEl.appendChild(row);
  }
}

window.addEventListener('keydown', (e) => {
  if (!listeningAction) return;
  e.preventDefault();
  e.stopPropagation();
  if (e.code !== 'Escape') {
    keybinds.set(listeningAction, e.code);
  }
  listeningAction = null;
  renderKeybinds();
}, true);

btnResetKeys.addEventListener('click', () => {
  listeningAction = null;
  keybinds.reset();
  renderKeybinds();
});

renderKeybinds();

// ---------- Pre-Match 5v5 Dynamic Roster ----------
function renderRoomRoster() {
  const teamA = [];
  const teamB = [];
  for (const p of roomRoster.values()) {
    if (p.team === 'A') teamA.push(p);
    else teamB.push(p);
  }

  renderTeamColumn(teamASlotsEl, teamA, 'circle');
  renderTeamColumn(teamBSlotsEl, teamB, 'square');

  const isHostOrDummy = isDummyMode || net?.role === 'host';
  btnStartMatch.style.display = isHostOrDummy ? 'inline-flex' : 'none';
  syncModeBarUI(isHostOrDummy);
  roomStatusText.textContent = isDummyMode
    ? '더미 테스트 준비 완료'
    : (net?.role === 'host' ? `접속 인원 ${roomRoster.size}명 · 카드를 끌어 팀 변경 가능` : '호스트가 전장을 시작할 때까지 대기 중');
}

function syncModeBarUI(canEdit) {
  const m = matchConfig.mode;
  modeTabs.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.gamemode === m);
    btn.disabled = !canEdit;
  });
  optKillsWrap.classList.toggle('hidden', m !== 'ffa');
  optRoundsWrap.classList.toggle('hidden', m !== 'normal');
  optTimeWrap.classList.toggle('hidden', m !== 'normal');
  optRespawnWrap.classList.toggle('hidden', m === 'normal');
  optFfWrap.classList.toggle('hidden', m === 'ffa');

  optTargetKills.value = matchConfig.targetKills;
  optTargetRounds.value = matchConfig.targetRounds;
  optRoundTime.value = matchConfig.roundTime;
  optRespawnTime.value = matchConfig.respawnTime;
  if (optMaxPower) optMaxPower.value = matchConfig.maxPower || 0;
  optFriendlyFire.checked = matchConfig.friendlyFire;

  [optTargetKills, optTargetRounds, optRoundTime, optRespawnTime, optMaxPower, optFriendlyFire].forEach((el) => {
    if (el) el.disabled = !canEdit;
  });
}

// Drag-and-Drop Team Switching
let draggedPlayerId = null;
function setupDropZone(colEl, targetTeam) {
  colEl.addEventListener('dragover', (e) => {
    e.preventDefault();
    colEl.classList.add('drag-over');
  });
  colEl.addEventListener('dragleave', () => colEl.classList.remove('drag-over'));
  colEl.addEventListener('drop', (e) => {
    e.preventDefault();
    colEl.classList.remove('drag-over');
    if (!draggedPlayerId || !net) return;
    const target = roomRoster.get(draggedPlayerId);
    if (!target || target.isDummy || target.team === targetTeam) return;
    // Host can move anyone; client can move themselves
    if (net.role === 'host' || net.role === 'solo') {
      target.team = targetTeam;
      renderRoomRoster();
      broadcastRoster();
    } else if (net.role === 'client' && draggedPlayerId === net.localId) {
      target.team = targetTeam;
      renderRoomRoster();
      net.sendToHost({ type: 'SET_TEAM', team: targetTeam });
    }
    draggedPlayerId = null;
  });
}
setupDropZone(teamAColEl, 'A');
setupDropZone(teamBColEl, 'B');

function renderTeamColumn(container, members, shape) {
  const spacing = 72;
  const count = members.length;
  const existing = new Map();
  container.querySelectorAll('.player-slot-wrap').forEach((el) => {
    existing.set(el.dataset.id, el);
  });

  const keepIds = new Set(members.map((m) => m.id));
  for (const [id, el] of existing.entries()) {
    if (!keepIds.has(id)) el.remove();
  }

  const allClasses = classRegistry.getAll();

  members.forEach((m, idx) => {
    const offsetY = (idx - (count - 1) / 2) * spacing - 29;
    let wrap = existing.get(m.id);
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'player-slot-wrap';
      wrap.dataset.id = m.id;
      wrap.style.opacity = '0';
      wrap.style.transform = `translateY(${offsetY + 18}px)`;
      container.appendChild(wrap);
      requestAnimationFrame(() => {
        wrap.style.opacity = '1';
        wrap.style.transform = `translateY(${offsetY}px)`;
      });
    } else {
      wrap.style.transform = `translateY(${offsetY}px)`;
    }

    const isLocal = m.id === net?.localId;
    const isHostOrSolo = net?.role === 'host' || net?.role === 'solo';
    const canDrag = !m.isDummy && (isHostOrSolo || isLocal);
    const canEditClass = !m.isDummy && (isLocal || (m.isBot && isHostOrSolo));
    const canKick = !isLocal && !m.isDummy && isHostOrSolo;
    wrap.draggable = canDrag;
    wrap.style.cursor = canDrag ? 'grab' : 'default';
    wrap.ondragstart = () => { draggedPlayerId = m.id; };
    wrap.ondragend = () => { draggedPlayerId = null; };
    const cls = classRegistry.getById(m.classId);
    const isOpen = openClassDropdownFor === m.id;
    wrap.style.zIndex = isOpen ? '500' : '1';

    wrap.innerHTML = `
      <div class="player-slot ${isLocal ? 'is-local' : ''}">
        <div class="slot-identity">
          <span class="slot-shape ${shape}"></span>
          <span class="slot-name">${m.name}</span>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="slot-tag">${m.isDummy ? 'TARGET' : (m.isBot ? 'BOT AI' : (isLocal ? 'YOU' : 'READY'))}</span>
          ${canKick ? `<button class="mini-btn kick-btn" title="${m.isBot ? 'AI 제거' : '추방'}" style="padding:1px 5px;color:#ff5577;border-color:#ff5577;">✕</button>` : ''}
        </div>
      </div>
      <div class="class-drawer-wrap">
        <button class="class-toggle-btn" ${!canEditClass ? 'disabled' : ''}>
          <span>${m.isDummy ? 'DUMMY' : `${cls.name} [${cls.powerScore ?? computePowerScore(cls)}]`}</span>
          <span>${isOpen ? '▲' : '▼'}</span>
        </button>
        ${isOpen ? `
          <div class="class-dropdown">
            ${allClasses.map((c) => {
              const pwr = c.powerScore ?? computePowerScore(c);
              const overCap = matchConfig.maxPower > 0 && pwr > matchConfig.maxPower;
              return `
                <button class="class-option ${c.id === cls.id ? 'active' : ''}" data-class-id="${c.id}" ${overCap ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : ''}>
                  <span>${c.name}</span>
                  <span>${overCap ? `초과 (${pwr})` : `PWR ${pwr}`}</span>
                </button>
              `;
            }).join('')}
          </div>
        ` : ''}
      </div>
    `;

    const kickBtn = wrap.querySelector('.kick-btn');
    if (kickBtn && canKick) {
      kickBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (m.isBot) {
          roomRoster.delete(m.id);
          renderRoomRoster();
          if (net?.role === 'host') broadcastRoster();
        } else if (net?.role === 'host') {
          net.sendTo?.(m.id, { type: 'KICK' });
          const clientEntry = net.clients?.get(m.id);
          if (clientEntry?.conn) {
            setTimeout(() => { try { clientEntry.conn.close(); } catch (_) {} }, 80);
          }
          roomRoster.delete(m.id);
          renderRoomRoster();
          broadcastRoster();
        }
      });
    }

    const toggleBtn = wrap.querySelector('.class-toggle-btn');
    if (toggleBtn && canEditClass) {
      toggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        openClassDropdownFor = isOpen ? null : m.id;
        renderRoomRoster();
      });
    }

    wrap.querySelectorAll('.class-option').forEach((optBtn) => {
      optBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const chosenId = optBtn.dataset.classId;
        openClassDropdownFor = null;
        if (m.isBot && isHostOrSolo) {
          m.classId = chosenId;
          renderRoomRoster();
          if (net?.role === 'host') broadcastRoster();
        } else {
          selectLocalClass(chosenId);
        }
      });
    });
  });
}

window.addEventListener('click', () => {
  if (openClassDropdownFor) {
    openClassDropdownFor = null;
    renderRoomRoster();
  }
});

function compactClassDef(cls) {
  if (!cls) return null;
  const copy = {
    ...cls,
    visuals: { ...(cls.visuals || {}) },
  };
  // Never send bulky flipbook PNGs unless flipbook mode is actually selected!
  if (copy.visuals.projShape !== 'flipbook') {
    copy.visuals.flipbookFrames = [];
  }
  return copy;
}

function selectLocalClass(classId) {
  if (!net) return;
  const me = roomRoster.get(net.localId);
  if (me) me.classId = classId;
  renderRoomRoster();

  const classDef = compactClassDef(classRegistry.getById(classId));
  if (net.role === 'host') {
    broadcastRoster();
  } else if (net.role === 'client') {
    net.sendToHost({ type: 'SET_CLASS', classId, classDef });
  }
}

function collectRoomClassDefs() {
  const defs = {};
  for (const r of roomRoster.values()) {
    const cls = classRegistry.getById(r.classId);
    if (cls && !cls.builtin) {
      defs[cls.id] = compactClassDef(cls);
    }
  }
  return defs;
}

function broadcastRoster() {
  if (net?.role !== 'host') return;
  net.broadcast({
    type: 'ROSTER',
    players: Array.from(roomRoster.values()),
    classDefs: collectRoomClassDefs(),
    matchConfig,
  });
}

// ---------- Session Lifecycle ----------
function leaveEverything(statusMsg = '', isError = false) {
  if (net?.role === 'host' && net?.roomCode) {
    discovery.stopAdvertisingRoom(net.roomCode);
  }
  stopMatchLoop();
  if (net) { net.destroy(); net = null; }
  roomRoster.clear();
  isDummyMode = false;
  openClassDropdownFor = null;
  setPlayStatus(statusMsg, isError);
  if (returnScreenAfterDummy) {
    const targetScreen = returnScreenAfterDummy;
    returnScreenAfterDummy = null;
    router.isTransitioning = false;
    document.querySelectorAll('.screen').forEach((s) => {
      s.classList.toggle('hidden', s.dataset.screen !== targetScreen);
    });
    router.current = targetScreen;
  } else {
    router.go('play');
  }
}

function startSession(mode, initialClassId = 'blaster', autoEnterArena = false) {
  const playerName = getPlayerName();
  localStorage.setItem('archetypes_name', playerName);
  isDummyMode = (mode === 'dummy');

  if (net) net.destroy();
  roomRoster.clear();

  net = new NetworkManager({
    onStatus: (msg) => setPlayStatus(msg, false),
    onError: (msg) => leaveEverything(msg, true),
    onOpen: ({ role, roomCode, localId }) => {
      const isSoloAi = mode === 'solo_ai';
      roomModeBadge.textContent = isDummyMode ? 'TRAINING' : (isSoloAi ? 'SOLO AI' : role.toUpperCase());
      roomCodeDisplay.textContent = isSoloAi ? 'OFFLINE' : roomCode;
      btnCopyRoom.style.display = (isDummyMode || isSoloAi) ? 'none' : 'inline-block';
      if (btnRoomPrivacy) {
        btnRoomPrivacy.style.display = (role === 'host') ? 'inline-block' : 'none';
        isRoomPublic = role === 'host';
        btnRoomPrivacy.textContent = '공개방';
      }

      if (role === 'solo' || role === 'host') {
        roomRoster.set(localId, {
          id: localId,
          name: playerName,
          team: 'A',
          classId: initialClassId || 'blaster',
          isDummy: false,
        });
        if (isDummyMode) {
          const isBotOpp = testOpponentMode === 'bot';
          roomRoster.set(isBotOpp ? 'test-bot-1' : 'training-dummy', {
            id: isBotOpp ? 'test-bot-1' : 'training-dummy',
            name: isBotOpp ? 'TEST BOT' : 'DUMMY',
            team: 'B',
            classId: 'blaster',
            isDummy: !isBotOpp,
            isBot: isBotOpp,
          });
          testOpponentMode = 'dummy';
        }
      }
      if (role === 'host' && isRoomPublic) {
        discovery.startAdvertisingRoom(() => ({
          roomCode,
          hostName: playerName,
          mode: matchConfig.mode,
          count: roomRoster.size,
          inMatch,
        }));
      }
      renderRoomRoster();
      if (autoEnterArena && isDummyMode) {
        enterArena(CONFIG.DUMMY_ARENA_WIDTH, CONFIG.DUMMY_ARENA_HEIGHT);
      } else {
        router.go('room');
      }
    },
    onPeerJoin: (peerId, meta) => {
      const name = (meta && meta.name) ? String(meta.name).slice(0, 16) : 'GUEST';
      const team = pickTeamForNewPlayer();
      roomRoster.set(peerId, {
        id: peerId,
        name,
        team,
        classId: 'blaster',
        isDummy: false,
      });
      renderRoomRoster();
      broadcastRoster();

      if (inMatch) {
        const entry = roomRoster.get(peerId);
        const sx = entry.team === 'A' ? 280 : currentArenaW - 280;
        const sy = currentArenaH / 2 + (Math.random() - 0.5) * 200;
        hostPlayers.set(peerId, createPlayerState(peerId, entry.name, entry.team, entry.classId, sx, sy));
        net.sendToClient(peerId, { type: 'START_MATCH', arenaW: currentArenaW, arenaH: currentArenaH });
      }
    },
    onPeerLeave: (peerId) => {
      roomRoster.delete(peerId);
      hostPlayers.delete(peerId);
      hostClientInputs.delete(peerId);
      renderRoomRoster();
      broadcastRoster();
    },
    onMessage: (fromId, msg) => {
      if (!msg || !msg.type) return;

      if (net.role === 'host') {
        if (msg.type === 'HELLO') {
          const r = roomRoster.get(fromId);
          if (r && msg.name) r.name = String(msg.name).slice(0, 16);
          renderRoomRoster();
          broadcastRoster();
        } else if (msg.type === 'SET_CLASS') {
          if (msg.classDef) classRegistry.registerSynced(msg.classDef);
          const r = roomRoster.get(fromId);
          if (r && msg.classId) r.classId = msg.classId;
          renderRoomRoster();
          broadcastRoster();
        } else if (msg.type === 'SET_TEAM') {
          const r = roomRoster.get(fromId);
          if (r && (msg.team === 'A' || msg.team === 'B')) r.team = msg.team;
          renderRoomRoster();
          broadcastRoster();
        } else if (msg.type === 'INPUT' && inMatch) {
          const prev = hostClientInputs.get(fromId);
          const mergedDash = Boolean(msg.input?.dash) || Boolean(prev?.input?.dash);
          const mergedPressed = [...(prev?.input?.pressedKeys || []), ...(msg.input?.pressedKeys || [])];
          const mergedReleased = [...(prev?.input?.releasedKeys || []), ...(msg.input?.releasedKeys || [])];
          hostClientInputs.set(fromId, {
            seq: msg.seq || 0,
            input: { ...msg.input, dash: mergedDash, pressedKeys: mergedPressed, releasedKeys: mergedReleased },
          });
        } else if (msg.type === 'AWAY') {
          const p = hostPlayers.get(fromId);
          if (p) p.away = Boolean(msg.away);
        } else if (msg.type === 'SYNC_REQ' && inMatch) {
          net.sendToClient(fromId, {
            type: 'STATE',
            t: performance.now(),
            players: serializePlayers(),
            projectiles: hostProjectiles,
          });
        }
      } else if (net.role === 'client') {
        if (msg.type === 'ROSTER' && Array.isArray(msg.players)) {
          if (msg.classDefs) {
            for (const def of Object.values(msg.classDefs)) {
              classRegistry.registerSynced(def);
            }
          }
          if (msg.matchConfig) matchConfig = { ...matchConfig, ...msg.matchConfig };
          roomRoster.clear();
          for (const p of msg.players) roomRoster.set(p.id, p);
          renderRoomRoster();
        } else if (msg.type === 'START_MATCH') {
          if (msg.classDefs) {
            for (const def of Object.values(msg.classDefs)) {
              classRegistry.registerSynced(def);
            }
          }
          if (msg.matchConfig) matchConfig = { ...matchConfig, ...msg.matchConfig };
          enterArena(msg.arenaW, msg.arenaH);
        } else if (msg.type === 'RETURN_LOBBY') {
          returnToRoomLobby();
        } else if (msg.type === 'STATE') {
          // Auto-recover if client missed START_MATCH packet!
          if (!inMatch && msg.arenaW && msg.arenaH) {
            if (msg.matchConfig) matchConfig = { ...matchConfig, ...msg.matchConfig };
            enterArena(msg.arenaW, msg.arenaH);
          }
          if (inMatch) {
            if (msg.matchScore) matchScore = msg.matchScore;
            if (msg.customSounds && typeof msg.customSounds === 'object') {
              for (const [sName, sUrl] of Object.entries(msg.customSounds)) {
                soundLibrary.registerRemote(sName, sUrl);
              }
            }
            handleClientStateSnapshot(msg.players, msg.projectiles || [], msg.hits || [], msg.effects || [], msg.walls || [], msg.zones || []);
          }
        }
      }
    },
  });

  if (mode === 'dummy' || mode === 'solo_ai') {
    net.startSolo();
  } else if (mode === 'host') {
    net.hostRoom();
  } else if (mode === 'join') {
    const code = roomCodeInput.value.trim();
    if (!code) {
      setPlayStatus('참가할 방 코드를 입력하세요.', true);
      return;
    }
    net.joinRoom(code, playerName);
  }
}

// ---------- Match / Arena Loop ----------
function enterArena(arenaW, arenaH) {
  window._syncedSoundsSent?.clear?.();
  currentArenaW = arenaW;
  currentArenaH = arenaH;
  inMatch = true;

  document.querySelectorAll('.screen').forEach((s) => s.classList.add('hidden'));
  hudEl.classList.remove('hidden');
  if (isTouchDevice && mobileControlsEl) mobileControlsEl.classList.remove('hidden');
  canvas.classList.add('in-game');

  const localMeta = roomRoster.get(net.localId);
  const localCls = classRegistry.getById(localMeta?.classId || 'blaster');
  hudRole.textContent = isDummyMode ? 'TRAINING' : net.role.toUpperCase();
  hudRoom.textContent = net.roomCode;
  hudClass.textContent = localCls.name;
  btnHudLobby.style.display = (isDummyMode || net.role === 'host') ? 'inline-block' : 'none';

  hostPlayers.clear();
  hostClientInputs.clear();
  hostProjectiles = [];
  hostWalls = [];
  hostZones = [];
  hostPendingEffects = [];
  hostPendingHits = [];
  clientProjectilesMap.clear();
  clientWalls = [];
  clientZones = [];
  interpolator.clear();
  localPredicted = null;
  pendingInputs = [];
  inputSeq = 0;

  // Reset scoreboard on match start
  matchScore = {
    teamA: 0,
    teamB: 0,
    round: 1,
    roundTimer: matchConfig.roundTime || 60,
    killsByPlayer: {},
    winnerText: '',
  };
  const modeLabel = matchConfig.mode === 'ffa' ? '데스매치' : matchConfig.mode === 'free' ? '자유전장' : '일반 (라운드)';
  hudMode.textContent = isDummyMode ? '더미 테스트' : modeLabel;

  if (net.role === 'host' || net.role === 'solo') {
    // Load selected custom arena walls, shapes, and special zones (heal / hide / damage)
    const customArena = (!isDummyMode && selectedArenaId !== 'default') ? arenaRegistry.getById(selectedArenaId) : null;
    if (customArena) {
      for (const w of customArena.walls || []) {
        hostWalls.push({ ...w, life: 999999 });
      }
      for (const sh of customArena.shapes || []) {
        hostWalls.push({
          id: `map-shape-${Math.random().toString(36).slice(2, 6)}`,
          x: sh.x,
          y: sh.y,
          w: 0,
          h: 0,
          scale: sh.scale || 2.0,
          shape: 'polygon',
          points: sh.points || [],
          edges: sh.edges || [],
          fill: Boolean(sh.fill),
          color: sh.color || '#00f0ff',
          life: 999999,
        });
      }
      for (const z of customArena.zones || []) {
        const isHeal = z.kind === 'heal';
        const isHide = z.kind === 'hide';
        const isDmg = z.kind === 'damage';
        // Convert any legacy circle zone to a square cell so all map zones are rectangular!
        const hasRect = z.w > 0 && z.h > 0;
        const rFallback = z.radius || 100;
        hostZones.push({
          id: `map-zone-${Math.random().toString(36).slice(2, 6)}`,
          kind: z.kind,
          isMapZone: true,
          permanent: true,
          x: hasRect ? z.x : z.x - rFallback,
          y: hasRect ? z.y : z.y - rFallback,
          w: hasRect ? z.w : rFallback * 2,
          h: hasRect ? z.h : rFallback * 2,
          radius: rFallback,
          tickInterval: 0.5,
          tickTimer: 0,
          heal: isHeal ? 8 : 0,
          damage: isDmg ? 10 : 0,
          color: isHeal ? '#22ff88' : isHide ? '#88aaff' : '#ff4d6d',
          life: 999999,
        });
      }
    }

    let idxA = 0;
    let idxB = 0;
    const customSpawnsA = customArena?.spawns?.A || [];
    const customSpawnsB = customArena?.spawns?.B || [];
    for (const r of roomRoster.values()) {
      if (r.isDummy) {
        hostPlayers.set(r.id, createDummyState(arenaW * 0.68, arenaH * 0.5));
      } else {
        const isA = r.team === 'A';
        // In FFA Deathmatch, every player gets a unique team ID so everyone can damage everyone!
        const effectiveTeam = (matchConfig.mode === 'ffa' && !isDummyMode) ? `ffa-${r.id}` : r.team;
        const spList = isA ? customSpawnsA : customSpawnsB;
        const spIdx = isA ? idxA++ : idxB++;
        let sx = isDummyMode ? arenaW * 0.32 : (isA ? 260 : arenaW - 260);
        let sy = isDummyMode ? arenaH * 0.5 : arenaH / 2 + (spIdx - 1) * 90;
        if (!isDummyMode && spList.length > 0) {
          const sp = spList[spIdx % spList.length];
          sx = sp.x;
          sy = sp.y;
        }
        const ps = createPlayerState(r.id, r.name, effectiveTeam, r.classId, sx, sy);
        ps.isBot = Boolean(r.isBot);
        hostPlayers.set(r.id, ps);
      }
    }
  }

  inputMgr = new InputManager(canvas, handleFocusChange);
  hudFocus.textContent = inputMgr.isFocused ? 'ACTIVE' : 'BACKGROUND';

  ticker = new BackgroundTicker(CONFIG.SIM_TICK_RATE, (dt) => {
    if (!inMatch) return;
    if (net.role === 'host' || net.role === 'solo') {
      tickHost(dt);
    } else if (net.role === 'client') {
      tickClient(dt);
    }
  });
  ticker.start();
}

function stopMatchLoop() {
  inMatch = false;
  if (ticker) { ticker.stop(); ticker = null; }
  if (inputMgr) { inputMgr.destroy(); inputMgr = null; }
  hudEl.classList.add('hidden');
  if (mobileControlsEl) mobileControlsEl.classList.add('hidden');
  canvas.classList.remove('in-game');
}

function returnToRoomLobby() {
  if (returnScreenAfterDummy) {
    leaveEverything('');
    return;
  }
  stopMatchLoop();
  // Force-show room screen cleanly even if a transition was active
  router.isTransitioning = false;
  document.querySelectorAll('.screen').forEach((s) => {
    s.classList.toggle('hidden', s.dataset.screen !== 'room');
  });
  router.current = 'room';
  renderRoomRoster();
}

function handleFocusChange(focused) {
  hudFocus.textContent = focused ? 'ACTIVE' : 'BACKGROUND';
  if (!net || !inMatch) return;

  if (net.role === 'host' || net.role === 'solo') {
    const me = hostPlayers.get(net.localId);
    if (me) me.away = !focused;
  } else if (net.role === 'client') {
    net.sendToHost({ type: 'AWAY', away: !focused });
    if (!focused) {
      inputSeq++;
      net.sendToHost({
        type: 'INPUT',
        seq: inputSeq,
        input: { up: false, down: false, left: false, right: false, dash: false, firePrimary: false, fireSecondary: false, aimAngle: localPredicted?.aimAngle || 0 },
      });
    } else {
      interpolator.snapToLatest();
      net.sendToHost({ type: 'SYNC_REQ' });
    }
  }
}

function serializePlayers() {
  const list = [];
  for (const p of hostPlayers.values()) {
    list.push({
      id: p.id,
      name: p.name,
      team: p.team,
      classId: p.classId,
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
      vx: Math.round(p.vx * 100) / 100,
      vy: Math.round(p.vy * 100) / 100,
      aimAngle: Math.round(p.aimAngle * 1000) / 1000,
      hp: Math.round(p.hp),
      maxHp: p.maxHp,
      tier: p.tier || 1,
      lockTargetId: p.lockTargetId || null,
      tethers: p.tethers || [],
      statuses: p.statuses || [],
      props: p.props || [],
      hudWidgets: p.hudWidgets || [],
      hitFlash: Math.round(p.hitFlash * 1000) / 1000,
      dashTimer: Math.round(p.dashTimer * 1000) / 1000,
      dashCooldown: Math.round(p.dashCooldown * 1000) / 1000,
      away: p.away,
      isDummy: p.isDummy,
      isBot: Boolean(p.isBot),
      respawnTimer: Math.round((p.respawnTimer || 0) * 10) / 10,
      inHideZone: Boolean(p.inHideZone),
      scaleOverride: p.scaleOverride || 0,
      colorOverrideBody: p.colorOverrideBody || null,
      colorOverrideAccent: p.colorOverrideAccent || null,
      textureOverride: p.textureOverride || null,
      lastInputSeq: p.lastInputSeq,
    });
  }
  return list;
}

function tickHost(dt) {
  // Tick dynamic walls lifetime
  for (let i = hostWalls.length - 1; i >= 0; i--) {
    hostWalls[i].life -= dt;
    if (hostWalls[i].life <= 0) hostWalls.splice(i, 1);
  }

  const tickHits = [];

  // Tick respawn timers for dead players & respawn when timer reaches 0
  for (const p of hostPlayers.values()) {
    if (p.respawnTimer > 0) {
      p.respawnTimer = Math.max(0, p.respawnTimer - dt);
      if (p.respawnTimer <= 0) {
        p.hp = p.maxHp;
        const customArena = (!isDummyMode && selectedArenaId !== 'default') ? arenaRegistry.getById(selectedArenaId) : null;
        const spList = p.team === 'A' ? (customArena?.spawns?.A || []) : (customArena?.spawns?.B || []);
        if (spList.length > 0) {
          const sp = spList[Math.floor(Math.random() * spList.length)];
          p.x = sp.x;
          p.y = sp.y;
        } else {
          p.x = currentArenaW / 2 + (Math.random() - 0.5) * 320;
          p.y = currentArenaH / 2 + (Math.random() - 0.5) * 200;
        }
        const spFx = [{ kind: 'vfx', preset: 'nova_burst', x: p.x, y: p.y, angle: 0, size: 120, color: '#00f0ff', color2: '#ffffff', life: 0.4, delay: 0, intensity: 1.0, seed: Math.random() * 1000 }];
        renderer.addEffects(spFx);
        if (net.role === 'host') hostPendingEffects.push(...spFx);
      }
    }
  }

  const me = hostPlayers.get(net.localId);
  if (me && !(me.respawnTimer > 0)) {
    const localInput = inputMgr.isFocused
      ? inputMgr.sample(me.x, me.y, renderer.camera)
      : { up: false, down: false, left: false, right: false, dash: false, firePrimary: false, fireSecondary: false, aimAngle: me.aimAngle };
    stepPlayerPhysics(me, localInput, dt, currentArenaW, currentArenaH, hostWalls);
    const fireRes = tryFireWeapons(me, localInput, hostPlayers, () => nextProjId++, currentArenaW, currentArenaH, dt, hostWalls, hostZones);
    if (fireRes.projectiles.length) {
      hostProjectiles.push(...fireRes.projectiles);
      renderer.addTrauma(0.08);
    }
    if (fireRes.effects.length) {
      renderer.addEffects(fireRes.effects);
      if (net.role === 'host') hostPendingEffects.push(...fireRes.effects);
    }
    if (fireRes.hits.length) tickHits.push(...fireRes.hits);
  }

  for (const [peerId, player] of hostPlayers.entries()) {
    if (peerId === net.localId) continue;
    if (player.respawnTimer > 0) continue;
    if (player.isDummy) {
      stepPlayerPhysics(player, {}, dt, currentArenaW, currentArenaH, hostWalls);
      continue;
    }
    if (player.isBot) {
      const botInput = computeBotInput(player, hostPlayers, dt, currentArenaW, currentArenaH, hostWalls);
      stepPlayerPhysics(player, botInput, dt, currentArenaW, currentArenaH, hostWalls);
      const fireRes = tryFireWeapons(player, botInput, hostPlayers, () => nextProjId++, currentArenaW, currentArenaH, dt, hostWalls, hostZones);
      if (fireRes.projectiles.length) hostProjectiles.push(...fireRes.projectiles);
      if (fireRes.effects.length) {
        renderer.addEffects(fireRes.effects);
        if (net.role === 'host') hostPendingEffects.push(...fireRes.effects);
      }
      if (fireRes.hits.length) tickHits.push(...fireRes.hits);
      continue;
    }
    const entry = hostClientInputs.get(peerId);
    if (entry) {
      stepPlayerPhysics(player, entry.input, dt, currentArenaW, currentArenaH, hostWalls);
      const fireRes = tryFireWeapons(player, entry.input, hostPlayers, () => nextProjId++, currentArenaW, currentArenaH, dt, hostWalls, hostZones);
      if (fireRes.projectiles.length) hostProjectiles.push(...fireRes.projectiles);
      if (fireRes.effects.length) {
        renderer.addEffects(fireRes.effects);
        if (net.role === 'host') hostPendingEffects.push(...fireRes.effects);
      }
      if (fireRes.hits.length) tickHits.push(...fireRes.hits);
      player.lastInputSeq = entry.seq;
      entry.input.dash = false;
      entry.input.pressedKeys = [];
      entry.input.releasedKeys = [];
    } else {
      stepPlayerPhysics(player, { up: false, down: false, left: false, right: false, dash: false, aimAngle: player.aimAngle }, dt, currentArenaW, currentArenaH, hostWalls);
    }
  }

  const projHits = stepProjectiles(hostProjectiles, hostPlayers, dt, currentArenaW, currentArenaH, () => nextProjId++);
  if (projHits.length) tickHits.push(...projHits);

  const zoneHits = stepZones(hostZones, hostPlayers, dt, currentArenaW, currentArenaH);
  if (zoneHits.length) tickHits.push(...zoneHits);

  if (tickHits.length) {
    renderer.addHitPopups(tickHits, net.localId);
    if (net.role === 'host') hostPendingHits.push(...tickHits);
    // Update match scoreboard on kills
    for (const h of tickHits) {
      if (h.killed && h.targetId) {
        const deadTarget = hostPlayers.get(h.targetId);
        if (deadTarget && !deadTarget.isDummy) {
          // Normal (team round mode): stay eliminated until next round (9999s)
          // Deathmatch & Free Arena: respawn after configured respawnTime
          deadTarget.respawnTimer = (matchConfig.mode === 'normal' && !isDummyMode)
            ? 9999
            : Math.max(0.01, Number(matchConfig.respawnTime ?? 2));
        }
      }
      if (h.killed && h.attackerId && !isDummyMode) {
        const atk = hostPlayers.get(h.attackerId);
        if (atk) {
          const newKills = (matchScore.killsByPlayer[atk.name] || 0) + 1;
          matchScore.killsByPlayer[atk.name] = newKills;
          // Deathmatch (FFA): first player to reach targetKills wins!
          if (matchConfig.mode === 'ffa' && !matchScore.winnerText && newKills >= (matchConfig.targetKills || 10)) {
            matchScore.winnerText = `${atk.name} 승리! (${newKills}킬 달성)`;
            const winBanner = [{ kind: 'banner', title: 'MATCH VICTORY', subtitle: matchScore.winnerText, color: '#00f0ff', duration: 3.4 }];
            renderer.addEffects(winBanner);
            if (net.role === 'host') hostPendingEffects.push(...winBanner);
            setTimeout(() => {
              if (!inMatch) return;
              if (net?.role === 'host') {
                net.broadcast({ type: 'RETURN_LOBBY' });
                setTimeout(() => broadcastRoster(), 120);
              }
              returnToRoomLobby();
            }, 3500);
          }
        }
      }
    }
    const hookEffects = [];
    dispatchHitHooks(tickHits, hostPlayers, hostProjectiles, hostWalls, hookEffects, () => nextProjId++, currentArenaW, currentArenaH);
    if (hookEffects.length) {
      renderer.addEffects(hookEffects);
      if (net.role === 'host') hostPendingEffects.push(...hookEffects);
    }
  }

  // Normal (Team Round Mode): check elimination or round timer!
  if (matchConfig.mode === 'normal' && !isDummyMode && !matchScore.winnerText) {
    matchScore.roundTimer = Math.max(0, matchScore.roundTimer - dt);
    const teamAAll = [];
    const teamBAll = [];
    for (const p of hostPlayers.values()) {
      if (p.isDummy) continue;
      if (p.team === 'A') teamAAll.push(p);
      else if (p.team === 'B') teamBAll.push(p);
    }
    const aliveA = teamAAll.filter((p) => !(p.respawnTimer > 0));
    const aliveB = teamBAll.filter((p) => !(p.respawnTimer > 0));
    const bothTeamsExist = teamAAll.length > 0 && teamBAll.length > 0;

    let roundWinner = null;
    if (bothTeamsExist && aliveA.length === 0) roundWinner = 'B';
    else if (bothTeamsExist && aliveB.length === 0) roundWinner = 'A';
    else if (matchScore.roundTimer <= 0) {
      if (aliveA.length > aliveB.length) roundWinner = 'A';
      else if (aliveB.length > aliveA.length) roundWinner = 'B';
      else {
        const hpA = aliveA.reduce((s, p) => s + p.hp, 0);
        const hpB = aliveB.reduce((s, p) => s + p.hp, 0);
        roundWinner = hpA >= hpB ? 'A' : 'B';
      }
    }

    if (roundWinner) {
      if (roundWinner === 'A') matchScore.teamA++;
      else matchScore.teamB++;
      const targetR = matchConfig.targetRounds || 3;

      if (matchScore.teamA >= targetR || matchScore.teamB >= targetR) {
        // Grant immediate invulnerability to all players once match ends!
        for (const p of hostPlayers.values()) {
          if (!Array.isArray(p.statuses)) p.statuses = [];
          p.statuses.push({ type: 'invuln', timer: 5.0 });
        }
        hostProjectiles = [];
        const winTeam = matchScore.teamA >= targetR ? 'A' : 'B';
        const myTeam = hostPlayers.get(net.localId)?.team || 'A';
        const isLocalWin = winTeam === myTeam;
        const winLabel = winTeam === 'A' ? 'TEAM ○ 최종 승리' : 'TEAM □ 최종 승리';
        matchScore.winnerText = `${winLabel} (${matchScore.teamA} : ${matchScore.teamB})`;
        const winBanner = [{
          kind: 'banner',
          title: isLocalWin ? 'VICTORY' : 'DEFEAT',
          subtitle: `${winLabel} · ${matchScore.teamA} : ${matchScore.teamB}`,
          color: '#ffffff',
          duration: 3.4,
        }];
        renderer.addEffects(winBanner);
        if (net.role === 'host') hostPendingEffects.push(...winBanner);
        setTimeout(() => {
          if (!inMatch) return;
          if (net?.role === 'host') {
            net.broadcast({ type: 'RETURN_LOBBY' });
            setTimeout(() => broadcastRoster(), 120);
          }
          returnToRoomLobby();
        }, 3500);
      } else {
        // Start next round with brief spawn invulnerability & clear round win/lose banner!
        const myTeam = hostPlayers.get(net.localId)?.team || 'A';
        const roundWonByMe = roundWinner === myTeam;
        const roundWinLabel = roundWinner === 'A' ? 'TEAM ○ 라운드 승' : 'TEAM □ 라운드 승';
        matchScore.round++;
        matchScore.roundTimer = matchConfig.roundTime || 60;
        hostProjectiles = [];
        const customArena = selectedArenaId !== 'default' ? arenaRegistry.getById(selectedArenaId) : null;
        const spA = customArena?.spawns?.A || [];
        const spB = customArena?.spawns?.B || [];
        let iA = 0, iB = 0;
        for (const p of hostPlayers.values()) {
          if (p.isDummy) continue;
          p.hp = p.maxHp;
          p.respawnTimer = 0;
          p.vx = 0;
          p.vy = 0;
          p.statuses = [{ type: 'invuln', timer: 2.0 }];
          const isA = p.team === 'A';
          const list = isA ? spA : spB;
          const idx = isA ? iA++ : iB++;
          if (list.length > 0) {
            p.x = list[idx % list.length].x;
            p.y = list[idx % list.length].y;
          } else {
            p.x = isA ? 260 : currentArenaW - 260;
            p.y = currentArenaH / 2 + (idx - 1) * 90;
          }
        }
        const rBanner = [{
          kind: 'banner',
          title: roundWonByMe ? `ROUND WIN · R${matchScore.round}` : `ROUND LOSE · R${matchScore.round}`,
          subtitle: `${roundWinLabel} · ○ ${matchScore.teamA} : ${matchScore.teamB} □`,
          color: '#ffffff',
          duration: 2.0,
        }];
        renderer.addEffects(rBanner);
        if (net.role === 'host') hostPendingEffects.push(...rBanner);
      }
    }
  }

  hostTickCount++;
  const sendEvery = Math.max(1, Math.round(CONFIG.SIM_TICK_RATE / CONFIG.NET_SEND_RATE));
  if (net.role === 'host' && hostTickCount % sendEvery === 0) {
    // Lazily bundle any custom sound dataUrls referenced by pending effects (once per sound per match)
    let customSoundsPayload = null;
    if (!window._syncedSoundsSent) window._syncedSoundsSent = new Set();
    for (const fx of hostPendingEffects) {
      if (fx && fx.kind === 'sound' && fx.soundId && !window._syncedSoundsSent.has(fx.soundId)) {
        const sObj = soundLibrary.getByName(fx.soundId);
        if (sObj?.dataUrl) {
          if (!customSoundsPayload) customSoundsPayload = {};
          customSoundsPayload[fx.soundId] = sObj.dataUrl;
          window._syncedSoundsSent.add(fx.soundId);
        }
      }
    }
    net.broadcast({
      type: 'STATE',
      t: performance.now(),
      arenaW: currentArenaW,
      arenaH: currentArenaH,
      matchConfig,
      matchScore,
      customSounds: customSoundsPayload,
      players: serializePlayers(),
      projectiles: hostProjectiles.map((p) => ({
        id: p.id,
        ownerId: p.ownerId,
        classId: p.classId,
        behavior: p.behavior,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        vx: Math.round(p.vx * 10) / 10,
        vy: Math.round(p.vy * 10) / 10,
        radius: p.radius,
        color: p.color,
        color2: p.color2 || null,
        texture: p.texture || null,
        trailVfx: p.trailVfx || null,
        trailSize: p.trailSize || null,
        points: p.points || null,
        edges: p.edges || null,
        filledFaces: p.filledFaces || null,
        fill: p.fill || false,
        strokeColor: p.strokeColor || null,
        spin: p.spin || 0,
      })),
      walls: hostWalls,
      zones: hostZones,
      hits: hostPendingHits,
      effects: hostPendingEffects,
    });
    hostPendingHits = [];
    hostPendingEffects = [];
  }
}

function tickClient(dt) {
  if (!localPredicted) return;

  const input = inputMgr.isFocused
    ? inputMgr.sample(localPredicted.x, localPredicted.y, renderer.camera)
    : { up: false, down: false, left: false, right: false, dash: false, firePrimary: false, fireSecondary: false, aimAngle: localPredicted.aimAngle };

  inputSeq++;
  pendingInputs.push({ seq: inputSeq, input, dt });
  if (pendingInputs.length > 120) pendingInputs.shift();

  stepPlayerPhysics(localPredicted, input, dt, currentArenaW, currentArenaH);

  clientTickCount++;
  const key = `${input.up ? 1 : 0}${input.down ? 1 : 0}${input.left ? 1 : 0}${input.right ? 1 : 0}${input.firePrimary ? 1 : 0}${input.fireSecondary ? 1 : 0}`;
  const sendEvery = Math.max(1, Math.round(CONFIG.SIM_TICK_RATE / CONFIG.INPUT_SEND_RATE));

  const hasEdgeKey = (input.pressedKeys && input.pressedKeys.length > 0) || (input.releasedKeys && input.releasedKeys.length > 0);
  if (input.dash || hasEdgeKey || key !== lastSentInputKey || clientTickCount % sendEvery === 0) {
    lastSentInputKey = key;
    net.sendToHost({ type: 'INPUT', seq: inputSeq, input });
  }
}

function handleClientStateSnapshot(players, projectiles, hits, effects, walls = [], zones = []) {
  const now = performance.now();
  const remoteOnly = [];
  clientWalls = walls;
  clientZones = zones;

  // Smoothly reconcile projectiles by ID (prevents 20Hz stuttering on clients!)
  const activeProjIds = new Set();
  for (const sp of projectiles) {
    activeProjIds.add(sp.id);
    const existing = clientProjectilesMap.get(sp.id);
    if (!existing) {
      clientProjectilesMap.set(sp.id, { ...sp });
    } else {
      // Smoothly blend position error instead of snapping, update velocity immediately
      const errDist = Math.hypot(sp.x - existing.x, sp.y - existing.y);
      if (errDist > 120) {
        existing.x = sp.x;
        existing.y = sp.y;
      } else {
        existing.x += (sp.x - existing.x) * 0.45;
        existing.y += (sp.y - existing.y) * 0.45;
      }
      existing.vx = sp.vx;
      existing.vy = sp.vy;
      existing.radius = sp.radius;
      existing.color = sp.color;
      existing.color2 = sp.color2;
      existing.texture = sp.texture;
      existing.trailVfx = sp.trailVfx;
      existing.trailSize = sp.trailSize;
      existing.points = sp.points;
      existing.edges = sp.edges;
      existing.filledFaces = sp.filledFaces;
      existing.fill = sp.fill;
      existing.strokeColor = sp.strokeColor;
    }
  }
  for (const id of clientProjectilesMap.keys()) {
    if (!activeProjIds.has(id)) clientProjectilesMap.delete(id);
  }

  if (hits && hits.length) renderer.addHitPopups(hits, net.localId);
  if (effects && effects.length) renderer.addEffects(effects);

  for (const p of players) {
    if (p.id === net.localId) {
      if (!localPredicted) {
        localPredicted = { ...p, dashDirX: 1, dashDirY: 0, dashBuffered: 0, primaryCooldown: 0, secondaryCooldown: 0 };
      } else {
        pendingInputs = pendingInputs.filter((item) => item.seq > p.lastInputSeq);
        const reconciled = {
          ...p,
          dashDirX: localPredicted.dashDirX,
          dashDirY: localPredicted.dashDirY,
          dashBuffered: localPredicted.dashBuffered,
          primaryCooldown: 0,
          secondaryCooldown: 0,
        };
        for (const item of pendingInputs) {
          stepPlayerPhysics(reconciled, item.input, item.dt, currentArenaW, currentArenaH);
        }
        const errX = reconciled.x - localPredicted.x;
        const errY = reconciled.y - localPredicted.y;
        const errDist = Math.hypot(errX, errY);

        if (errDist > CONFIG.RECONCILE_SNAP_DIST) {
          localPredicted.x = reconciled.x;
          localPredicted.y = reconciled.y;
          localPredicted.vx = reconciled.vx;
          localPredicted.vy = reconciled.vy;
        } else if (errDist > 0.5) {
          const blend = 1 - Math.exp(-CONFIG.RECONCILE_SMOOTH_RATE * (1 / CONFIG.NET_SEND_RATE));
          localPredicted.x += errX * blend;
          localPredicted.y += errY * blend;
        }
        localPredicted.hp = p.hp;
        localPredicted.maxHp = p.maxHp;
        localPredicted.hitFlash = p.hitFlash;
        localPredicted.tier = p.tier || 1;
        localPredicted.lockTargetId = p.lockTargetId || null;
        localPredicted.tethers = p.tethers || [];
        localPredicted.statuses = p.statuses || [];
        localPredicted.props = p.props || [];
        localPredicted.hudWidgets = p.hudWidgets || [];
        localPredicted.dashCooldown = reconciled.dashCooldown;
        localPredicted.dashTimer = reconciled.dashTimer;
        localPredicted.away = p.away;
      }
    } else {
      remoteOnly.push(p);
    }
  }
  interpolator.pushSnapshot(remoteOnly, now);
}

// ---------- Continuous Master Render Loop ----------
let lastFrameTime = performance.now();
let fpsFrames = 0;
let fpsWindowStart = lastFrameTime;
let currentFps = 60;
let lastHudSyncTime = 0;
let lastHudFpsTxt = '';
let lastHudPingTxt = '';
let lastHudTickTxt = '';
let lastHudScoreTxt = '';

function frameLoop(now) {
  requestAnimationFrame(frameLoop);
  const dt = Math.min((now - lastFrameTime) / 1000, 0.1);
  lastFrameTime = now;

  fpsFrames++;
  if (now - fpsWindowStart >= 500) {
    currentFps = Math.round((fpsFrames * 1000) / (now - fpsWindowStart));
    fpsFrames = 0;
    fpsWindowStart = now;
  }

  try {
  if (!inMatch) {
    if (!document.hidden) {
      renderer.renderMenuBackground(dt, menuMouseX, menuMouseY);
    }
  } else {
    // Advance fixed-timestep simulation in exact VSync lockstep before rendering!
    if (ticker) ticker.step(now);

    const renderList = [];
    let localPlayer = null;
    let projectiles = hostProjectiles;

    if (net.role === 'host' || net.role === 'solo') {
      for (const p of hostPlayers.values()) {
        renderList.push(p);
        if (p.id === net.localId) localPlayer = p;
      }
    } else if (net.role === 'client') {
      // Advance client projectiles smoothly at full monitor FPS (60~144Hz)!
      projectiles = [];
      for (const proj of clientProjectilesMap.values()) {
        proj.x += (proj.vx || 0) * dt;
        proj.y += (proj.vy || 0) * dt;
        projectiles.push(proj);
      }
      if (localPredicted) {
        localPlayer = localPredicted;
        renderList.push(localPredicted);
      }
      for (const id of interpolator.buffers.keys()) {
        const interp = interpolator.getInterpolatedState(id, now);
        if (interp) renderList.push(interp);
      }
    }

    const activeWalls = (net.role === 'host' || net.role === 'solo') ? hostWalls : clientWalls;
    const activeZones = (net.role === 'host' || net.role === 'solo') ? hostZones : clientZones;
    renderer.updateCamera(localPlayer, inputMgr.mouseScreenX, inputMgr.mouseScreenY, dt, currentArenaW, currentArenaH);
    renderer.renderArena(renderList, projectiles, net.localId, inputMgr.mouseScreenX, inputMgr.mouseScreenY, dt, currentArenaW, currentArenaH, now, activeWalls, activeZones);

    // Throttle HUD DOM updates to ~5Hz and skip unchanged text writes
    if (now - lastHudSyncTime >= 200) {
      lastHudSyncTime = now;
      const fpsTxt = `${currentFps}`;
      if (hudFps && fpsTxt !== lastHudFpsTxt) {
        lastHudFpsTxt = fpsTxt;
        hudFps.textContent = fpsTxt;
      }
      const pingTxt = net.role === 'client' ? `${net.rtt}ms` : '0ms';
      if (pingTxt !== lastHudPingTxt) {
        lastHudPingTxt = pingTxt;
        hudPing.textContent = pingTxt;
      }
      const tickTxt = `${ticker ? ticker.measuredHz : 0}Hz`;
      if (tickTxt !== lastHudTickTxt) {
        lastHudTickTxt = tickTxt;
        hudTick.textContent = tickTxt;
      }
      let scoreTxt;
      if (isDummyMode) {
        scoreTxt = 'TRAINING ARENA';
      } else if (matchScore.winnerText) {
        scoreTxt = matchScore.winnerText;
      } else if (matchConfig.mode === 'ffa') {
        const top = Object.entries(matchScore.killsByPlayer || {}).sort((a, b) => b[1] - a[1])[0];
        scoreTxt = top ? `1위 ${top[0]} (${top[1]}/${matchConfig.targetKills}킬)` : `목표 ${matchConfig.targetKills}킬`;
      } else if (matchConfig.mode === 'free') {
        scoreTxt = `자유전장 (무제한)`;
      } else {
        scoreTxt = `R${matchScore.round} · ○ ${matchScore.teamA} : ${matchScore.teamB} □ (${matchConfig.targetRounds}선승 · ${Math.ceil(matchScore.roundTimer)}s)`;
      }
      if (scoreTxt !== lastHudScoreTxt) {
        lastHudScoreTxt = scoreTxt;
        hudScoreText.textContent = scoreTxt;
      }

      // Render class custom interactive in-game UI widgets (ctx.setUi / onUiClick)
      renderClassCustomUi(me);
    } else {
      renderClassCustomUi(null);
    }
  }
  } catch (err) {
    console.warn('[FrameLoop Error]', err);
  }
}
requestAnimationFrame(frameLoop);

// ---------- Class Custom In-Game Interactive UI Renderer ----------
const classCustomUiLayer = document.getElementById('class-custom-ui-layer');
let lastCustomUiSig = '';
function renderClassCustomUi(me) {
  if (!classCustomUiLayer) return;
  const list = Array.isArray(me?._customUi) ? me._customUi : [];
  if (!inMatch || list.length === 0) {
    if (lastCustomUiSig !== '') {
      lastCustomUiSig = '';
      classCustomUiLayer.innerHTML = '';
      classCustomUiLayer.classList.add('hidden');
    }
    return;
  }
  const sig = JSON.stringify(list);
  if (sig === lastCustomUiSig) return;
  lastCustomUiSig = sig;
  classCustomUiLayer.classList.remove('hidden');
  classCustomUiLayer.innerHTML = '';
  list.forEach((item, idx) => {
    const el = document.createElement(item.type === 'button' ? 'button' : 'div');
    el.className = `class-ui-widget type-${item.type}${item.active ? ' active' : ''}`;
    if (item.type === 'button') {
      el.type = 'button';
      if (item.disabled) el.disabled = true;
    }
    const leftPct = item.x != null ? item.x : (50 + (idx - (list.length - 1) / 2) * 14);
    const topPct = item.y != null ? item.y : 82;
    el.style.left = `${leftPct}%`;
    el.style.top = `${topPct}%`;
    if (item.w) el.style.width = `${item.w}px`;
    if (item.h) el.style.height = `${item.h}px`;

    if (item.type === 'bar') {
      const pct = Math.max(0, Math.min(100, (item.value / Math.max(1, item.max)) * 100));
      el.innerHTML = `
        <div class="cui-bar-head"><span>${item.label}</span><span>${Math.round(item.value)}/${Math.round(item.max)}</span></div>
        <div class="cui-bar-track"><div class="cui-bar-fill" style="width:${pct}%"></div></div>
      `;
    } else {
      el.innerHTML = `<span>${item.label}</span>${item.sub ? `<small>${item.sub}</small>` : ''}`;
    }

    if (item.type === 'button') {
      el.addEventListener('pointerdown', (e) => e.stopPropagation());
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        e.preventDefault();
        input.queueUiClick(item.id);
      });
    }
    classCustomUiLayer.appendChild(el);
  });
}

// ---------- Wire UI Events ----------
document.getElementById('nav-play').addEventListener('click', () => {
  router.go('play');
  requestAnimationFrame(() => updateSlidingTab('play-mode-tabs'));
});
// Play Single vs Multiplayer tabs
const tabPlayMulti = document.getElementById('tab-play-multi');
const tabPlaySingle = document.getElementById('tab-play-single');
const playMultiView = document.getElementById('play-multi-view');
const playSingleView = document.getElementById('play-single-view');
tabPlayMulti?.addEventListener('click', () => {
  tabPlayMulti.classList.add('active');
  tabPlaySingle?.classList.remove('active');
  playMultiView?.classList.remove('hidden');
  playSingleView?.classList.add('hidden');
  updateSlidingTab('play-mode-tabs');
});
tabPlaySingle?.addEventListener('click', () => {
  tabPlaySingle.classList.add('active');
  tabPlayMulti?.classList.remove('active');
  playSingleView?.classList.remove('hidden');
  playMultiView?.classList.add('hidden');
  updateSlidingTab('play-mode-tabs');
});
document.getElementById('btn-solo-ai')?.addEventListener('click', () => {
  startSession('solo_ai');
});

// Main Menu Right-Dock Circular Arc 3D Hover Effect
const mainMenuItems = Array.from(document.querySelectorAll('section[data-screen="main"] .btn-column > *'));
mainMenuItems.forEach((item, idx) => {
  item.addEventListener('pointerenter', () => {
    mainMenuItems.forEach((el, j) => {
      el.classList.toggle('arc-focus', j === idx);
      el.classList.toggle('arc-near', Math.abs(j - idx) === 1);
    });
  });
});
document.querySelector('section[data-screen="main"] .btn-column')?.addEventListener('pointerleave', () => {
  mainMenuItems.forEach((el) => el.classList.remove('arc-focus', 'arc-near'));
});

// My Custom Vertical Infinite-Loop Scroll Rail (only loops when 7+ cards exist!)
let customLoopLock = false;
customCardsGrid?.addEventListener('scroll', () => {
  if (customLoopLock) return;
  if (customCardsGrid.children.length < 7) return;
  const maxScroll = customCardsGrid.scrollHeight - customCardsGrid.clientHeight;
  if (maxScroll < 80) return;
  if (customCardsGrid.scrollTop >= maxScroll - 2) {
    customLoopLock = true;
    customCardsGrid.scrollTop = 6;
    setTimeout(() => { customLoopLock = false; }, 120);
  } else if (customCardsGrid.scrollTop <= 1) {
    customLoopLock = true;
    customCardsGrid.scrollTop = maxScroll - 8;
    setTimeout(() => { customLoopLock = false; }, 120);
  }
}, { passive: true });

// Room Game Mode Sliding Tabs
document.querySelectorAll('#room-mode-tabs .mode-tab').forEach((btn) => {
  btn.addEventListener('click', () => requestAnimationFrame(() => updateSlidingTab('room-mode-tabs')));
});
document.getElementById('nav-custom-cards').addEventListener('click', () => {
  customTabMode = 'classes';
  tabMyClasses?.classList.add('active');
  tabMyArenas?.classList.remove('active');
  tabMyShapes?.classList.remove('active');
  renderCustomCards();
  router.go('custom');
});
document.getElementById('nav-showcase')?.addEventListener('click', () => {
  showcaseTabMode = 'classes';
  tabScClasses?.classList.add('active');
  tabScArenas?.classList.remove('active');
  tabScShapes?.classList.remove('active');
  renderShowcaseCards();
  router.go('showcase');
});
document.getElementById('nav-custom-forge').addEventListener('click', () => {
  forgeApi.refresh();
  router.go('forge');
});
document.getElementById('nav-custom-map').addEventListener('click', () => {
  arenaEditorApi.refreshShapes();
  router.go('map-editor');
});
document.getElementById('nav-settings').addEventListener('click', () => {
  renderKeybinds();
  router.go('settings');
});

document.querySelectorAll('[data-back]').forEach((btn) => {
  btn.addEventListener('click', () => router.go(btn.dataset.back));
});

document.getElementById('btn-host').addEventListener('click', () => startSession('host'));
document.getElementById('btn-join').addEventListener('click', () => startSession('join'));
document.getElementById('btn-dummy').addEventListener('click', () => startSession('dummy'));

btnRoomLeave.addEventListener('click', () => leaveEverything(''));

// Copy ONLY the room code (e.g. VW3B9)
btnCopyRoom.addEventListener('click', async () => {
  if (!net?.roomCode) return;
  try {
    await navigator.clipboard.writeText(net.roomCode);
    btnCopyRoom.textContent = '복사됨';
    setTimeout(() => { btnCopyRoom.textContent = '코드 복사'; }, 1400);
  } catch (_) {
    prompt('방 코드:', net.roomCode);
  }
});

// Mode settings listeners (Host only)
function onModeConfigChange() {
  matchConfig.targetKills = Math.max(3, Math.min(50, parseInt(optTargetKills.value, 10) || 10));
  matchConfig.targetRounds = Math.max(1, Math.min(15, parseInt(optTargetRounds.value, 10) || 3));
  matchConfig.roundTime = Math.max(20, Math.min(180, parseInt(optRoundTime.value, 10) || 60));
  matchConfig.respawnTime = Math.max(0, Math.min(8, parseInt(optRespawnTime.value, 10) || 2));
  matchConfig.maxPower = Math.max(0, Math.min(9999, parseInt(optMaxPower?.value, 10) || 0));
  matchConfig.friendlyFire = optFriendlyFire.checked;
  // Reset any player whose selected class now exceeds maxPower back to Blaster
  if (matchConfig.maxPower > 0) {
    for (const r of roomRoster.values()) {
      if (r.isDummy) continue;
      const cls = classRegistry.getById(r.classId);
      const pwr = cls?.powerScore ?? computePowerScore(cls);
      if (pwr > matchConfig.maxPower) r.classId = 'blaster';
    }
  }
  renderRoomRoster();
  broadcastRoster();
}
modeTabs.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (net?.role !== 'host' && !isDummyMode) return;
    matchConfig.mode = btn.dataset.gamemode;
    syncModeBarUI(true);
    broadcastRoster();
  });
});
[optTargetKills, optTargetRounds, optRoundTime, optRespawnTime, optMaxPower, optFriendlyFire].forEach((el) => {
  el?.addEventListener('change', onModeConfigChange);
});

// Host: Add Combat Bot AI (up to 10 bots)
const btnAddBot = document.getElementById('btn-add-bot');
btnAddBot?.addEventListener('click', () => {
  if (!net || (net.role !== 'host' && net.role !== 'solo') || isDummyMode) return;
  const botCount = Array.from(roomRoster.values()).filter((r) => r.isBot).length;
  if (botCount >= 10) {
    roomStatusText.textContent = 'AI는 최대 10마리까지 소환할 수 있습니다.';
    return;
  }
  const countA = Array.from(roomRoster.values()).filter((r) => r.team === 'A').length;
  const countB = Array.from(roomRoster.values()).filter((r) => r.team === 'B').length;
  const team = countB <= countA ? 'B' : 'A';
  const id = `bot-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 4)}`;
  roomRoster.set(id, {
    id,
    name: `AI BOT ${botCount + 1}`,
    team,
    classId: 'blaster',
    isDummy: false,
    isBot: true,
  });
  renderRoomRoster();
  if (net.role === 'host') broadcastRoster();
});

btnStartMatch.addEventListener('click', () => {
  const customArena = (!isDummyMode && selectedArenaId !== 'default') ? arenaRegistry.getById(selectedArenaId) : null;
  const arenaW = isDummyMode ? CONFIG.DUMMY_ARENA_WIDTH : (customArena?.width || CONFIG.ARENA_WIDTH);
  const arenaH = isDummyMode ? CONFIG.DUMMY_ARENA_HEIGHT : (customArena?.height || CONFIG.ARENA_HEIGHT);
  if (net?.role === 'host') {
    net.broadcast({ type: 'START_MATCH', arenaW, arenaH, matchConfig, classDefs: collectRoomClassDefs() });
  }
  enterArena(arenaW, arenaH);
});

btnHudLobby.addEventListener('click', () => {
  if (net?.role === 'host') {
    net.broadcast({ type: 'RETURN_LOBBY' });
    setTimeout(() => broadcastRoster(), 120);
  }
  returnToRoomLobby();
});

btnHudLeave.addEventListener('click', () => leaveEverything(''));

// Settings: Backup & Restore + Storage Usage
const storageUsageText = document.getElementById('storage-usage-text');
const btnBackupExport = document.getElementById('btn-backup-export');
const btnBackupImport = document.getElementById('btn-backup-import');
const backupFileInput = document.getElementById('backup-file-input');

function refreshStorageUsage() {
  if (storageUsageText) {
    storageUsageText.textContent = `${getStorageUsageKB().toLocaleString()} KB / ~5,000 KB`;
  }
}
btnBackupExport?.addEventListener('click', () => exportFullBackup());
btnBackupImport?.addEventListener('click', () => {
  if (backupFileInput) {
    backupFileInput.value = '';
    backupFileInput.click();
  }
});
backupFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (file) await importFullBackup(file);
});
document.getElementById('nav-settings')?.addEventListener('click', refreshStorageUsage);
refreshStorageUsage();

// Friends, Invites & Floating Popup Chat
initFriendsSystem({
  getPlayerName,
  getCurrentRoomCode: () => net?.roomCode || null,
  onAcceptInvite: (code) => {
    roomCodeInput.value = code;
    startSession('join');
  },
});

// Interactive Spotlight Tutorial (First visit + Settings replay)
const tutorialApi = initTutorial();
document.getElementById('btn-replay-tutorial')?.addEventListener('click', async () => {
  await router.go('main');
  setTimeout(() => tutorialApi.start(), 380);
});

// Settings: Move mode selector (standard vs aim-relative)
const moveModeBtns = document.querySelectorAll('#move-mode-selector .seg-btn');
function syncMoveModeButtons() {
  const cur = localStorage.getItem('archetypes_move_mode') || 'standard';
  moveModeBtns.forEach((b) => b.classList.toggle('active', b.dataset.movemode === cur));
}
moveModeBtns.forEach((b) => {
  b.addEventListener('click', () => {
    localStorage.setItem('archetypes_move_mode', b.dataset.movemode);
    syncMoveModeButtons();
  });
});
syncMoveModeButtons();

// Settings: Transition mode selector
const segBtns = document.querySelectorAll('#transition-selector .seg-btn');
function syncTransitionButtons() {
  segBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === router.transitionMode));
}
segBtns.forEach((b) => {
  b.addEventListener('click', () => {
    router.setTransitionMode(b.dataset.mode);
    syncTransitionButtons();
  });
});
syncTransitionButtons();
renderCustomCards();

// PWA Service Worker, Version Badge & Automatic Update Checker
const versionBadgeEl = document.getElementById('app-version-badge');
if (versionBadgeEl) versionBadgeEl.textContent = `v${APP_VERSION}`;

async function checkForAppUpdate() {
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (data && data.version && data.version !== APP_VERSION) {
      if (versionBadgeEl) versionBadgeEl.textContent = `업데이트 중 (v${data.version})...`;
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
      window.location.reload();
    }
  } catch (_) {}
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then((reg) => reg.update()).catch(() => {});
}
checkForAppUpdate();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) checkForAppUpdate();
});
let deferredInstallPrompt = null;
const btnInstallPwa = document.getElementById('btn-install-pwa');
const isRunningStandalone =
  Boolean(window.archetypesDesktop?.isApp) ||
  window.matchMedia('(display-mode: standalone)').matches ||
  window.navigator.standalone === true;

if (btnInstallPwa && isRunningStandalone) {
  btnInstallPwa.classList.remove('hidden');
  btnInstallPwa.querySelector('.k-btn-text').textContent = '게임 종료';
  btnInstallPwa.querySelector('.k-btn-tag').textContent = 'EXIT';
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (btnInstallPwa && !isRunningStandalone) {
    btnInstallPwa.querySelector('.k-btn-text').textContent = '바탕화면 앱 설치';
    btnInstallPwa.querySelector('.k-btn-tag').textContent = 'INSTALL';
    btnInstallPwa.classList.remove('hidden');
  }
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  if (btnInstallPwa) {
    btnInstallPwa.querySelector('.k-btn-text').textContent = '게임 종료';
    btnInstallPwa.querySelector('.k-btn-tag').textContent = 'EXIT';
    btnInstallPwa.classList.remove('hidden');
  }
});

if (btnInstallPwa) {
  btnInstallPwa.addEventListener('click', async () => {
    if (window.archetypesDesktop?.quit) {
      window.archetypesDesktop.quit();
      return;
    }
    if (deferredInstallPrompt && !isRunningStandalone) {
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
    } else {
      window.close();
      showToast('창을 닫아 게임을 종료할 수 있습니다.', 'info');
    }
  });
}

// Room Public / Private toggle (Host only)
if (btnRoomPrivacy) {
  btnRoomPrivacy.addEventListener('click', () => {
    if (net?.role !== 'host') return;
    isRoomPublic = !isRoomPublic;
    btnRoomPrivacy.textContent = isRoomPublic ? '공개방' : '비공개방';
    if (isRoomPublic) {
      discovery.startAdvertisingRoom(() => ({
        roomCode: net.roomCode,
        hostName: getPlayerName(),
        mode: matchConfig.mode,
        count: roomRoster.size,
        inMatch,
      }));
    } else {
      discovery.stopAdvertisingRoom(net.roomCode);
    }
  });
}

// Extended Game Settings (Fullscreen, Opening, Shake, Quality, Audio Volumes, Typing SFX)
const btnFullscreen = document.getElementById('btn-fullscreen');
const setOpeningEl = document.getElementById('set-opening');
const setShakeEl = document.getElementById('set-shake');
const setMasterEl = document.getElementById('set-master');
const setUiVolEl = document.getElementById('set-uiVol');
const setSfxVolEl = document.getElementById('set-sfxVol');
const setTypingEl = document.getElementById('set-typingSfx');
const qualityBtns = document.querySelectorAll('#quality-selector .seg-btn');
let currentQuality = 'medium';

function applyQualityMode(mode) {
  currentQuality = (mode === 'high' || mode === 'low') ? mode : 'medium';
  renderer.setQuality(currentQuality);
  document.body.classList.toggle('perf-reduce-blur', currentQuality !== 'high');
  qualityBtns.forEach((b) => b.classList.toggle('active', b.dataset.quality === currentQuality));
}

function saveGameSettings() {
  const data = {
    opening: setOpeningEl.checked,
    shake: parseInt(setShakeEl.value, 10) / 100,
    quality: currentQuality,
    master: parseInt(setMasterEl.value, 10) / 100,
    ui: parseInt(setUiVolEl.value, 10) / 100,
    sfx: parseInt(setSfxVolEl.value, 10) / 100,
    typing: setTypingEl.checked,
  };
  audioSettings.opening = data.opening;
  audioSettings.master = data.master;
  audioSettings.ui = data.ui;
  audioSettings.sfx = data.sfx;
  audioSettings.typing = data.typing;
  renderer.shakeScale = data.shake;

  document.getElementById('v-set-shake').textContent = `${Math.round(data.shake * 100)}%`;
  document.getElementById('v-set-master').textContent = `${Math.round(data.master * 100)}%`;
  syncBgmVolume();
  document.getElementById('v-set-uiVol').textContent = `${Math.round(data.ui * 100)}%`;
  document.getElementById('v-set-sfxVol').textContent = `${Math.round(data.sfx * 100)}%`;
  try { localStorage.setItem('archetypes_settings_v1', JSON.stringify(data)); } catch (_) {}
}

// Load saved settings into UI
try {
  const saved = JSON.parse(localStorage.getItem('archetypes_settings_v1') || 'null');
  if (saved) {
    if (typeof saved.opening === 'boolean') setOpeningEl.checked = saved.opening;
    if (typeof saved.shake === 'number') setShakeEl.value = Math.round(saved.shake * 100);
    if (typeof saved.quality === 'string') currentQuality = saved.quality;
    if (typeof saved.master === 'number') setMasterEl.value = Math.round(saved.master * 100);
    if (typeof saved.ui === 'number') setUiVolEl.value = Math.round(saved.ui * 100);
    if (typeof saved.sfx === 'number') setSfxVolEl.value = Math.round(saved.sfx * 100);
    if (typeof saved.typing === 'boolean') setTypingEl.checked = saved.typing;
  }
} catch (_) {}
applyQualityMode(currentQuality);
saveGameSettings();

qualityBtns.forEach((b) => {
  b.addEventListener('click', () => {
    applyQualityMode(b.dataset.quality);
    saveGameSettings();
  });
});

[setOpeningEl, setShakeEl, setMasterEl, setUiVolEl, setSfxVolEl, setTypingEl].forEach((el) => {
  el?.addEventListener('input', saveGameSettings);
  el?.addEventListener('change', saveGameSettings);
});

if (btnFullscreen) {
  btnFullscreen.addEventListener('click', () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });
  document.addEventListener('fullscreenchange', () => {
    btnFullscreen.textContent = document.fullscreenElement ? '전체화면 끄기' : '전체화면 켜기';
  });
}

if (window.archetypesDesktop?.onUpdateStatus) {
  window.archetypesDesktop.onUpdateStatus(async (info) => {
    if (info?.state === 'downloading') {
      showToast(`새 버전 v${info.version}을 백그라운드에서 다운로드 중...`, 'info', 4000);
    } else if (info?.state === 'ready') {
      const ok = await appConfirm(`새 버전 v${info.version} 업데이트가 준비되었습니다. 지금 재시작해 적용할까요?`, {
        title: 'AUTO UPDATE',
        okText: '지금 재시작',
        cancelText: '종료 시 자동 적용',
      });
      if (ok) window.archetypesDesktop.installUpdate?.();
    }
  });
}

// 1-Click Boot Gate -> 100% synced Audio + 2.5s TV Power-On Intro
const bootGate = document.getElementById('boot-gate');
const bootIntro = document.getElementById('boot-intro');
if (!audioSettings.opening) {
  bootGate?.remove();
  bootIntro?.remove();
} else {
  let bootAudioPlayed = false;
  const onBootTriggered = () => {
    if (bootAudioPlayed) return;
    bootAudioPlayed = true;
    playOpeningSound();
  };
  const onIntroDone = () => {
    tutorialApi.startIfFirstVisit();
  };
  if (window.__bootRequested) {
    onBootTriggered();
  } else {
    window.addEventListener('archetypes:boot-trigger', onBootTriggered, { once: true });
  }
  if (window.__bootIntroDone) {
    onIntroDone();
  } else {
    window.addEventListener('archetypes:boot-intro-done', onIntroDone, { once: true });
  }
}

// Cross-Origin / App / Link / Version Cloud Sync for My Custom
const cloudSyncKeyEl = document.getElementById('cloud-sync-key');
const btnCloudSave = document.getElementById('btn-cloud-save');
const btnCloudLoad = document.getElementById('btn-cloud-load');
if (cloudSyncKeyEl) {
  cloudSyncKeyEl.value = localStorage.getItem('archetypes_cloud_sync_key') || localStorage.getItem('archetypes_friend_code') || '';
}
btnCloudSave?.addEventListener('click', () => {
  const key = (cloudSyncKeyEl?.value || '').trim();
  if (!key) { showToast('동기화 코드를 먼저 입력하세요.', 'error'); return; }
  localStorage.setItem('archetypes_cloud_sync_key', key);
  const payload = {
    classes: classRegistry.getCustomAll(),
    arenas: arenaRegistry.getAll(),
    shapes: forgeApi.getGlobalShapes(),
  };
  const ok = discovery.saveCloudSync(key, payload);
  showToast(ok ? `코드 [${key}]로 클라우드 동기화 저장 완료!` : '온라인 연결 후 다시 시도해 주세요.', ok ? 'success' : 'error');
});
btnCloudLoad?.addEventListener('click', () => {
  const key = (cloudSyncKeyEl?.value || '').trim();
  if (!key) { showToast('동기화 코드를 먼저 입력하세요.', 'error'); return; }
  localStorage.setItem('archetypes_cloud_sync_key', key);
  showToast('클라우드에서 내 커스텀을 불러오는 중...', 'info');
  discovery.loadCloudSync(key, (data) => {
    if (!data) { showToast('해당 코드로 저장된 데이터가 없습니다.', 'error'); return; }
    let added = 0;
    if (Array.isArray(data.classes)) {
      for (const c of data.classes) { restoreEmbeddedSounds(c); classRegistry.registerCustom(c); added++; }
    }
    if (Array.isArray(data.arenas)) {
      for (const a of data.arenas) { arenaRegistry.saveArena(a); added++; }
    }
    if (Array.isArray(data.shapes)) {
      for (const s of data.shapes) { forgeApi.addGlobalShape(s); added++; }
    }
    renderCustomCards();
    showToast(`클라우드 동기화 완료! (${added}개 항목 반영)`, 'success');
  });
});

// Restore saved name & auto-fill ?room=CODE
const savedName = localStorage.getItem('archetypes_name');
if (savedName) nameInput.value = savedName;

const params = new URLSearchParams(window.location.search);
const roomParam = params.get('room');
if (roomParam) {
  roomCodeInput.value = roomParam.toUpperCase();
  setPlayStatus(`초대 코드(${roomParam.toUpperCase()}) 입력됨 — '코드 참여'를 누르세요.`);
  router.go('play');
}
