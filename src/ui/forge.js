import { classRegistry } from '../classes/registry.js';
import { AI_MODDING_GUIDE, CHAIN_HUNTER_SCRIPT } from '../sim/scriptEngine.js';

const FORGE_SLIDER_IDS = [
  'maxHp', 'moveSpeed', 'accel', 'decel', 'radius', 'dashSpeed', 'dashDuration', 'dashCooldown',
  'primaryDamage', 'primaryCooldown', 'primarySpeed', 'primaryRadius', 'primaryLife', 'primaryCount', 'primarySpread', 'primaryRecoil', 'primaryKnockback',
  'secondaryDamage', 'secondaryCooldown', 'secondarySpeed', 'secondaryRadius', 'secondaryLife', 'secondaryCount', 'secondarySpread', 'secondaryRecoil', 'secondaryKnockback',
];

const TRAIT_KEYS = [
  'combo3Hit', 'passiveRamp', 'passiveHaste', 'passiveLifesteal', 'passiveExecute',
  'upgradeTier', 'splitOnHit', 'gravityPull', 'tetherDrain', 'critStrike',
];

export function initClassForge(applyCardVisualsFn) {
  const controlsEl = document.getElementById('forge-controls');
  const previewEl = document.getElementById('forge-card-preview');
  const statusEl = document.getElementById('forge-status');
  const loadSelect = document.getElementById('forge-load-select');
  const btnLoadIngame = document.getElementById('btn-forge-load-ingame');
  const btnLoadJs = document.getElementById('btn-forge-load-js');
  const jsFileInput = document.getElementById('forge-js-file');
  const btnSave = document.getElementById('btn-forge-save');
  const btnSaveNew = document.getElementById('btn-forge-save-new');
  const btnExport = document.getElementById('btn-forge-export');

  // Color override controls
  const colorToggle = document.getElementById('f-colorOverride');
  const colorPickersWrap = document.getElementById('f-color-pickers');

  // Custom Shape Editor Canvas
  const shapeCanvas = document.getElementById('shape-canvas');
  const shapeCtx = shapeCanvas.getContext('2d');
  const btnShapeUndo = document.getElementById('btn-shape-undo');
  const btnShapeClear = document.getElementById('btn-shape-clear');

  // Flipbook Editor Canvas
  const fbCanvas = document.getElementById('flipbook-canvas');
  const fbCtx = fbCanvas.getContext('2d');
  const fbPreviewCanvas = document.getElementById('flipbook-preview');
  const fbPreviewCtx = fbPreviewCanvas.getContext('2d');
  const fbFramesBar = document.getElementById('flipbook-frames-bar');
  const btnFbAdd = document.getElementById('btn-fb-add');
  const btnFbClear = document.getElementById('btn-fb-clear');
  const fbFpsInput = document.getElementById('f-flipbookFps');
  const fbFpsVal = document.getElementById('v-flipbookFps');

  let editingId = null;
  let customShapePoints = [
    [0.9, 0], [-0.5, -0.75], [-0.2, 0], [-0.5, 0.75],
  ];
  let flipbookFrames = []; // Array of dataURLs
  let activeFrameIdx = 0;
  let fbDrawing = false;
  let fbPreviewIdx = 0;
  let fbLastTick = performance.now();

  // Initialize 3 blank flipbook frames
  function createBlankFrame() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    return c.toDataURL('image/png');
  }
  flipbookFrames = [createBlankFrame(), createBlankFrame(), createBlankFrame()];

  // ---------- Load Dropdown ----------
  function refreshLoadDropdown() {
    const all = classRegistry.getAll();
    loadSelect.innerHTML = all.map((c) => `<option value="${c.id}">${c.name} (${c.builtin ? '기본' : '커스텀'})</option>`).join('');
  }
  refreshLoadDropdown();
  classRegistry.onChange(refreshLoadDropdown);

  // ---------- Custom Shape Canvas ----------
  function renderShapeCanvas() {
    const w = shapeCanvas.width;
    const h = shapeCanvas.height;
    shapeCtx.fillStyle = '#070709';
    shapeCtx.fillRect(0, 0, w, h);

    // Grid
    shapeCtx.strokeStyle = 'rgba(255,255,255,0.12)';
    shapeCtx.lineWidth = 1;
    for (let i = 0; i <= w; i += 16) {
      shapeCtx.beginPath(); shapeCtx.moveTo(i, 0); shapeCtx.lineTo(i, h); shapeCtx.stroke();
      shapeCtx.beginPath(); shapeCtx.moveTo(0, i); shapeCtx.lineTo(w, i); shapeCtx.stroke();
    }
    // Center crosshair
    shapeCtx.strokeStyle = 'rgba(255,255,255,0.35)';
    shapeCtx.beginPath();
    shapeCtx.moveTo(w / 2, 0); shapeCtx.lineTo(w / 2, h);
    shapeCtx.moveTo(0, h / 2); shapeCtx.lineTo(w, h / 2);
    shapeCtx.stroke();

    if (customShapePoints.length > 0) {
      const color = colorToggle.checked ? document.getElementById('f-bodyColor').value : '#ffffff';
      shapeCtx.strokeStyle = color;
      shapeCtx.fillStyle = 'rgba(255,255,255,0.16)';
      shapeCtx.lineWidth = 2;
      shapeCtx.beginPath();
      customShapePoints.forEach(([nx, ny], i) => {
        const px = w / 2 + nx * (w * 0.42);
        const py = h / 2 + ny * (h * 0.42);
        if (i === 0) shapeCtx.moveTo(px, py);
        else shapeCtx.lineTo(px, py);
      });
      if (customShapePoints.length >= 3) {
        shapeCtx.closePath();
        shapeCtx.fill();
      }
      shapeCtx.stroke();

      for (const [nx, ny] of customShapePoints) {
        const px = w / 2 + nx * (w * 0.42);
        const py = h / 2 + ny * (h * 0.42);
        shapeCtx.fillStyle = '#ffffff';
        shapeCtx.fillRect(px - 3, py - 3, 6, 6);
      }
    }
  }

  shapeCanvas.addEventListener('click', (e) => {
    const rect = shapeCanvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * shapeCanvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * shapeCanvas.height;
    const nx = Math.max(-1, Math.min(1, (x - shapeCanvas.width / 2) / (shapeCanvas.width * 0.42)));
    const ny = Math.max(-1, Math.min(1, (y - shapeCanvas.height / 2) / (shapeCanvas.height * 0.42)));
    customShapePoints.push([Math.round(nx * 100) / 100, Math.round(ny * 100) / 100]);
    document.getElementById('f-playerShape').value = 'custom';
    renderShapeCanvas();
    updatePreview();
  });

  btnShapeUndo.addEventListener('click', () => {
    customShapePoints.pop();
    renderShapeCanvas();
    updatePreview();
  });

  btnShapeClear.addEventListener('click', () => {
    customShapePoints = [];
    renderShapeCanvas();
    updatePreview();
  });

  // ---------- Flipbook Studio ----------
  function loadActiveFrameToCanvas() {
    fbCtx.clearRect(0, 0, fbCanvas.width, fbCanvas.height);
    const dataUrl = flipbookFrames[activeFrameIdx];
    if (!dataUrl) return;
    const img = new Image();
    img.onload = () => {
      fbCtx.clearRect(0, 0, fbCanvas.width, fbCanvas.height);
      fbCtx.drawImage(img, 0, 0, fbCanvas.width, fbCanvas.height);
    };
    img.src = dataUrl;
  }

  function saveCanvasToActiveFrame() {
    // Downsample to 48x48 so WebRTC sync stays tiny and never exceeds DataChannel limits
    const small = document.createElement('canvas');
    small.width = 48;
    small.height = 48;
    small.getContext('2d').drawImage(fbCanvas, 0, 0, 48, 48);
    flipbookFrames[activeFrameIdx] = small.toDataURL('image/png');
    renderFlipbookBar();
  }

  function renderFlipbookBar() {
    fbFramesBar.innerHTML = '';
    flipbookFrames.forEach((_, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mini-btn ${idx === activeFrameIdx ? 'active-frame' : ''}`;
      btn.textContent = `F${idx + 1}`;
      btn.addEventListener('click', () => {
        activeFrameIdx = idx;
        loadActiveFrameToCanvas();
        renderFlipbookBar();
      });
      fbFramesBar.appendChild(btn);
    });
  }

  function drawFbDot(e) {
    const rect = fbCanvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * fbCanvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * fbCanvas.height;
    const color = colorToggle.checked ? document.getElementById('f-primaryColor').value : '#ffffff';
    fbCtx.fillStyle = color;
    fbCtx.beginPath();
    fbCtx.arc(x, y, 6, 0, Math.PI * 2);
    fbCtx.fill();
  }

  fbCanvas.addEventListener('mousedown', (e) => {
    fbDrawing = true;
    drawFbDot(e);
  });
  window.addEventListener('mousemove', (e) => {
    if (!fbDrawing) return;
    drawFbDot(e);
  });
  window.addEventListener('mouseup', () => {
    if (!fbDrawing) return;
    fbDrawing = false;
    saveCanvasToActiveFrame();
    document.getElementById('f-projShape').value = 'flipbook';
  });

  btnFbAdd.addEventListener('click', () => {
    if (flipbookFrames.length >= 6) return;
    flipbookFrames.push(createBlankFrame());
    activeFrameIdx = flipbookFrames.length - 1;
    loadActiveFrameToCanvas();
    renderFlipbookBar();
  });

  btnFbClear.addEventListener('click', () => {
    fbCtx.clearRect(0, 0, fbCanvas.width, fbCanvas.height);
    saveCanvasToActiveFrame();
  });

  // Live Flipbook Preview Animation Loop
  function tickFlipbookPreview(now) {
    const fps = Math.max(1, parseInt(fbFpsInput.value, 10) || 10);
    if (now - fbLastTick >= 1000 / fps && flipbookFrames.length > 0) {
      fbLastTick = now;
      fbPreviewIdx = (fbPreviewIdx + 1) % flipbookFrames.length;
      const img = new Image();
      img.onload = () => {
        fbPreviewCtx.fillStyle = '#070709';
        fbPreviewCtx.fillRect(0, 0, fbPreviewCanvas.width, fbPreviewCanvas.height);
        fbPreviewCtx.drawImage(img, 0, 0, fbPreviewCanvas.width, fbPreviewCanvas.height);
      };
      img.src = flipbookFrames[fbPreviewIdx];
    }
    requestAnimationFrame(tickFlipbookPreview);
  }
  requestAnimationFrame(tickFlipbookPreview);

  // ---------- Read / Populate Form ----------
  function readConfig(forceNewId = false) {
    const stats = {
      primaryType: document.getElementById('f-primaryType').value,
      secondaryType: document.getElementById('f-secondaryType').value,
      traits: {},
    };
    for (const key of FORGE_SLIDER_IDS) {
      const el = document.getElementById(`f-${key}`);
      stats[key] = el ? parseFloat(el.value) : 0;
    }
    stats.primaryPierce = document.getElementById('f-primaryPierce').checked;
    stats.secondaryPierce = document.getElementById('f-secondaryPierce').checked;
    for (const tk of TRAIT_KEYS) {
      const el = document.getElementById(`f-trait-${tk}`);
      stats.traits[tk] = el ? el.checked : false;
    }

    const name = (document.getElementById('f-name').value || '커스텀').trim();
    const engName = (document.getElementById('f-eng').value || name).trim().toUpperCase();
    const roleTag = (document.getElementById('f-role').value || 'CUSTOM').trim().toUpperCase();
    const summary = (document.getElementById('f-summary').value || '').trim();
    const description = (document.getElementById('f-desc').value || '').trim();

    const cardStyle = {
      borderStyle: document.getElementById('f-border-style').value,
      borderWidth: parseInt(document.getElementById('f-border-width').value, 10) || 1,
      pattern: document.getElementById('f-pattern').value,
    };

    const visuals = {
      playerShape: document.getElementById('f-playerShape').value,
      customShapePoints: customShapePoints.slice(),
      projShape: document.getElementById('f-projShape').value,
      linkStyle: document.getElementById('f-linkStyle').value,
      flipbookFps: parseInt(fbFpsInput.value, 10) || 10,
      flipbookFrames: flipbookFrames.slice(),
      colorOverride: colorToggle.checked,
      bodyColor: document.getElementById('f-bodyColor').value,
      accentColor: document.getElementById('f-accentColor').value,
      primaryColor: document.getElementById('f-primaryColor').value,
      secondaryColor: document.getElementById('f-secondaryColor').value,
    };

    const scriptCode = (document.getElementById('f-scriptCode').value || '').trim();

    return {
      id: (!forceNewId && editingId) ? editingId : undefined,
      name, engName, roleTag, summary, description, scriptCode, cardStyle, visuals, stats,
    };
  }

  function populateForm(cls) {
    editingId = cls.builtin ? null : cls.id;
    document.getElementById('f-name').value = cls.name || '';
    document.getElementById('f-eng').value = cls.engName || '';
    document.getElementById('f-role').value = cls.roleTag || 'CUSTOM';
    document.getElementById('f-summary').value = cls.summary || '';
    document.getElementById('f-desc').value = cls.description || '';
    document.getElementById('f-scriptCode').value = cls.scriptCode || '';

    document.getElementById('f-border-style').value = cls.cardStyle?.borderStyle || 'corners';
    document.getElementById('f-border-width').value = cls.cardStyle?.borderWidth || 1;
    document.getElementById('f-pattern').value = cls.cardStyle?.pattern || 'none';

    const v = cls.visuals || {};
    document.getElementById('f-playerShape').value = v.playerShape || 'circle';
    customShapePoints = Array.isArray(v.customShapePoints) && v.customShapePoints.length
      ? v.customShapePoints.map((p) => [...p])
      : [[0.9, 0], [-0.5, -0.75], [-0.2, 0], [-0.5, 0.75]];
    document.getElementById('f-projShape').value = v.projShape || 'orb';
    document.getElementById('f-linkStyle').value = v.linkStyle || 'lightning';
    fbFpsInput.value = v.flipbookFps || 10;
    flipbookFrames = Array.isArray(v.flipbookFrames) && v.flipbookFrames.length
      ? v.flipbookFrames.slice()
      : [createBlankFrame(), createBlankFrame(), createBlankFrame()];
    activeFrameIdx = 0;

    colorToggle.checked = Boolean(v.colorOverride);
    document.getElementById('f-bodyColor').value = v.bodyColor || '#ffffff';
    document.getElementById('f-accentColor').value = v.accentColor || '#ffffff';
    document.getElementById('f-primaryColor').value = v.primaryColor || '#ffffff';
    document.getElementById('f-secondaryColor').value = v.secondaryColor || '#ffffff';

    const s = cls.stats || {};
    document.getElementById('f-primaryType').value = s.primaryType || 'projectile';
    document.getElementById('f-secondaryType').value = s.secondaryType || 'shotgun';
    for (const key of FORGE_SLIDER_IDS) {
      const el = document.getElementById(`f-${key}`);
      if (el && s[key] !== undefined) el.value = s[key];
    }
    document.getElementById('f-primaryPierce').checked = Boolean(s.primaryPierce);
    document.getElementById('f-secondaryPierce').checked = Boolean(s.secondaryPierce);
    for (const tk of TRAIT_KEYS) {
      const el = document.getElementById(`f-trait-${tk}`);
      if (el) el.checked = Boolean(s.traits?.[tk]);
    }

    loadActiveFrameToCanvas();
    renderFlipbookBar();
    renderShapeCanvas();
    updatePreview();
  }

  function updatePreview() {
    document.getElementById('v-border-width').textContent = document.getElementById('f-border-width').value;
    fbFpsVal.textContent = fbFpsInput.value;
    colorPickersWrap.classList.toggle('hidden', !colorToggle.checked);

    for (const key of FORGE_SLIDER_IDS) {
      const input = document.getElementById(`f-${key}`);
      const out = document.getElementById(`v-${key}`);
      if (input && out) out.textContent = input.value;
    }

    const cfg = readConfig();
    applyCardVisualsFn(previewEl, cfg);
    previewEl.classList.add('preview-card');
    renderShapeCanvas();
  }

  controlsEl.addEventListener('input', updatePreview);
  controlsEl.addEventListener('change', updatePreview);

  btnLoadIngame.addEventListener('click', () => {
    const id = loadSelect.value;
    const cls = classRegistry.getById(id);
    if (!cls) return;
    populateForm(cls);
    statusEl.textContent = `'${cls.name}' 클래스를 불러왔습니다.`;
  });

  btnLoadJs.addEventListener('click', () => {
    jsFileInput.value = '';
    jsFileInput.click();
  });

  jsFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const parsed = await classRegistry.parseFile(file);
    populateForm(parsed);
    statusEl.textContent = `'${file.name}' 파일을 불러왔습니다. 수정 후 저장하세요.`;
  });

  btnSave.addEventListener('click', () => {
    const cfg = readConfig(false);
    const saved = classRegistry.registerCustom(cfg);
    editingId = saved.id;
    statusEl.textContent = `'${saved.name}' 클래스가 인게임에 저장되었습니다!`;
    setTimeout(() => { statusEl.textContent = ''; }, 2600);
  });

  btnSaveNew.addEventListener('click', () => {
    const cfg = readConfig(true);
    const saved = classRegistry.registerCustom(cfg);
    editingId = saved.id;
    statusEl.textContent = `새 클래스 '${saved.name}'로 추가되었습니다!`;
    setTimeout(() => { statusEl.textContent = ''; }, 2600);
  });

  btnExport.addEventListener('click', () => {
    const cfg = readConfig(false);
    const jsText = `// Archetypes Custom Class Export\nexport default ${JSON.stringify(cfg, null, 2)};\n`;
    const blob = new Blob([jsText], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(cfg.engName || 'custom').toLowerCase()}.js`;
    a.click();
    URL.revokeObjectURL(url);
  });

  loadActiveFrameToCanvas();
  renderFlipbookBar();
  renderShapeCanvas();
  updatePreview();

  document.getElementById('btn-copy-ai-guide').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(AI_MODDING_GUIDE);
      statusEl.textContent = 'AI용 제작 가이드 & API 레퍼런스가 복사되었습니다! ChatGPT/Gemini 등에 붙여넣어 보세요.';
    } catch (_) {
      statusEl.textContent = '클립보드 복사 실패 (권한 확인)';
    }
    setTimeout(() => { statusEl.textContent = ''; }, 3500);
  });

  document.getElementById('btn-load-chain-example').addEventListener('click', () => {
    document.getElementById('f-name').value = '체인 헌터';
    document.getElementById('f-eng').value = 'CHAIN HUNTER';
    document.getElementById('f-role').value = 'ASSASSIN';
    document.getElementById('f-summary').value = 'Shift 락온 · 우클릭 사슬 고정/끌려가기 · E 속박 · G 버프';
    document.getElementById('f-desc').value = 'Shift로 에임 근처 적을 락온하고 좌클릭으로 사격, 우클릭으로 사슬을 고정한 뒤 재사용해 끌려가는 기동 암살자. E로 속박, G로 오버드라이브 버프를 발동합니다.';
    document.getElementById('f-scriptCode').value = CHAIN_HUNTER_SCRIPT;
    updatePreview();
    statusEl.textContent = '체인 헌터 예제를 불러왔습니다! [인게임 저장/수정]을 눌러 바로 테스트해 보세요.';
  });

  return { updatePreview, refreshLoadDropdown };
}
