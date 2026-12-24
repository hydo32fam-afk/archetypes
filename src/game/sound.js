/**
 * Zero-dependency Web Audio procedural sound synthesizer for custom classes.
 * Supports: 'hit', 'laser', 'thunder', 'clang', 'dash', 'boom', 'heal', 'tone'
 */

export const audioSettings = {
  master: 1.0,
  ui: 1.0,
  sfx: 1.0,
  typing: true,
  opening: true,
};

export function loadAudioSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('archetypes_settings_v1') || 'null');
    if (saved && typeof saved === 'object') {
      if (typeof saved.master === 'number') audioSettings.master = saved.master;
      if (typeof saved.ui === 'number') audioSettings.ui = saved.ui;
      if (typeof saved.sfx === 'number') audioSettings.sfx = saved.sfx;
      if (typeof saved.typing === 'boolean') audioSettings.typing = saved.typing;
      if (typeof saved.opening === 'boolean') audioSettings.opening = saved.opening;
    }
  } catch (_) {}
}
loadAudioSettings();

const CUSTOM_SOUNDS_KEY = 'archetypes_global_sounds_v1';

class SoundLibrary {
  constructor() {
    this.sounds = []; // [{ name, dataUrl }]
    this.remoteSounds = new Map(); // Transient sounds synced from multiplayer peers
    this._load();
  }

  _load() {
    try {
      const saved = JSON.parse(localStorage.getItem(CUSTOM_SOUNDS_KEY) || '[]');
      if (Array.isArray(saved)) this.sounds = saved;
    } catch (_) {}
  }

  _save() {
    try {
      localStorage.setItem(CUSTOM_SOUNDS_KEY, JSON.stringify(this.sounds));
    } catch (_) {}
  }

  getAll() {
    return this.sounds.slice();
  }

  getByName(name) {
    const local = this.sounds.find((s) => s.name === name);
    if (local) return local;
    const remoteUrl = this.remoteSounds.get(name);
    return remoteUrl ? { name, dataUrl: remoteUrl } : null;
  }

  registerRemote(name, dataUrl) {
    if (!name || !dataUrl || typeof dataUrl !== 'string') return;
    if (!this.remoteSounds.has(name)) {
      this.remoteSounds.set(name, dataUrl);
    }
  }

  add(name, dataUrl) {
    let unique = String(name || '사운드').trim().slice(0, 24);
    let n = 2;
    while (this.sounds.some((s) => s.name === unique)) {
      unique = `${name}_${n++}`;
    }
    const item = { name: unique, dataUrl };
    this.sounds.push(item);
    this._save();
    return item;
  }

  remove(name) {
    this.sounds = this.sounds.filter((s) => s.name !== name);
    this._save();
  }

  rename(oldName, newName) {
    const clean = String(newName || '').trim().slice(0, 24);
    if (!clean || clean === oldName || this.sounds.some((s) => s.name === clean)) return false;
    const item = this.sounds.find((s) => s.name === oldName);
    if (!item) return false;
    item.name = clean;
    this._save();
    return true;
  }
}

export const soundLibrary = new SoundLibrary();

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.sfxBus = null;
    this.noiseBuffer = null;
    this._lastPlayByKey = new Map();
    this._activeVoices = 0;
  }

  _ensure() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
        this._initMasterBus();
        this._initNoiseBuffer();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _initNoiseBuffer() {
    const ctx = this.ctx;
    if (!ctx) return;
    // Pre-generate one shared 2-second white noise buffer (zero per-shot allocations!)
    const len = Math.floor(ctx.sampleRate * 2.0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;
  }

  _initMasterBus() {
    const ctx = this.ctx;
    if (!ctx) return;
    // Dry + Stereo Convolver Reverb + Soft-Clip Warmth Bus (eliminates dry 8-bit beep feel!)
    const input = ctx.createGain();
    const dry = ctx.createGain();
    dry.gain.value = 0.82;

    const shaper = ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 1.45);
    }
    shaper.curve = curve;

    // Synthesize short stereo room impulse response (0.38s)
    const irLen = Math.floor(ctx.sampleRate * 0.38);
    const irBuf = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = irBuf.getChannelData(ch);
      for (let i = 0; i < irLen; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 2.8);
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = irBuf;
    const wet = ctx.createGain();
    wet.gain.value = 0.28;

    input.connect(shaper);
    shaper.connect(dry);
    dry.connect(ctx.destination);
    shaper.connect(convolver);
    convolver.connect(wet);
    wet.connect(ctx.destination);

    this.sfxBus = input;
  }

  play({ type = 'hit', soundId = null, freq = 440, freqEnd = null, notes = null, duration = 0.14, volume = 0.2, pitch = 1 } = {}) {
    if (soundId) {
      const entry = soundLibrary.getByName(soundId);
      if (entry?.dataUrl) {
        try {
          const audio = new Audio(entry.dataUrl);
          audio.volume = Math.max(0, Math.min(1, (volume || 0.35) * 1.8 * audioSettings.master * audioSettings.sfx));
          if (pitch && Number.isFinite(pitch) && pitch > 0.25 && pitch <= 4) {
            audio.playbackRate = pitch;
          }
          audio.play().catch(() => {});
          return;
        } catch (_) {}
      }
    }
    const ctx = this._ensure();
    if (!ctx) return;

    // Rate-limit identical rapid-fire SFX & cap max simultaneous voices (prevents multi-bot audio stutter!)
    const nowMs = performance.now();
    const rateKey = soundId || type;
    const lastMs = this._lastPlayByKey.get(rateKey) || 0;
    if (nowMs - lastMs < 28) return;
    if (this._activeVoices >= 14) return;
    this._lastPlayByKey.set(rateKey, nowMs);

    const now = ctx.currentTime;
    const dur = Math.max(0.03, Math.min(1.6, duration));
    const vol = Math.max(0.001, Math.min(0.6, volume * audioSettings.master * audioSettings.sfx));
    if (vol <= 0.002) return;

    this._activeVoices++;
    setTimeout(() => { this._activeVoices = Math.max(0, this._activeVoices - 1); }, Math.ceil(dur * 1000) + 60);

    // Helper: filtered noise layer (reuses pre-generated shared noiseBuffer!)
    const spawnNoise = (fStart, fEnd, fType, d, v, delay = 0) => {
      if (!this.noiseBuffer) this._initNoiseBuffer();
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const maxOffset = Math.max(0, this.noiseBuffer.duration - d - 0.02);
      const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;
      const flt = ctx.createBiquadFilter();
      flt.type = fType;
      flt.frequency.setValueAtTime(Math.max(40, fStart * pitch), now + delay);
      flt.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd * pitch), now + delay + d);
      const g = ctx.createGain();
      g.gain.setValueAtTime(Math.max(0.001, v), now + delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + d);
      src.connect(flt); flt.connect(g); g.connect(this.sfxBus || ctx.destination);
      src.start(now + delay, offset, d);
    };

    // Helper: oscillator tone layer
    const spawnOsc = (wave, f1, f2, d, v, delay = 0) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = wave;
      o.frequency.setValueAtTime(Math.max(25, f1 * pitch), now + delay);
      if (f2 && f2 !== f1) o.frequency.exponentialRampToValueAtTime(Math.max(25, f2 * pitch), now + delay + d);
      g.gain.setValueAtTime(Math.max(0.001, v), now + delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + d);
      o.connect(g); g.connect(this.sfxBus || ctx.destination);
      o.start(now + delay); o.stop(now + delay + d);
    };

    // Custom multi-note chord / arpeggio
    if (Array.isArray(notes) && notes.length > 0) {
      notes.slice(0, 6).forEach((n, idx) => {
        spawnOsc('triangle', Number(n) || 440, (Number(n) || 440) * 1.02, dur * 0.8, vol * 0.55, idx * 0.035);
      });
      return;
    }

    // Detailed Layered Procedural Foley Presets
    if (type === 'slash_whoosh') {
      spawnNoise(2400, 320, 'bandpass', Math.max(0.16, dur), vol * 0.95);
      spawnOsc('sine', 920, 260, Math.max(0.12, dur * 0.7), vol * 0.35);
      return;
    }
    if (type === 'blade_clang') {
      spawnNoise(4200, 1200, 'highpass', 0.07, vol * 0.65);
      spawnOsc('triangle', 1480, 1320, Math.max(0.22, dur), vol * 0.45);
      spawnOsc('square', 2210, 1980, Math.max(0.18, dur * 0.8), vol * 0.22);
      return;
    }
    if (type === 'fire_blast') {
      spawnOsc('sine', 160, 38, Math.max(0.28, dur), vol * 0.9);
      spawnNoise(900, 180, 'lowpass', Math.max(0.32, dur), vol * 0.85);
      spawnNoise(2800, 800, 'bandpass', Math.max(0.22, dur * 0.7), vol * 0.35, 0.04);
      return;
    }
    if (type === 'ice_shatter') {
      spawnNoise(5200, 1800, 'highpass', 0.12, vol * 0.7);
      [1760, 2349, 2793, 3520].forEach((f, i) => spawnOsc('sine', f, f * 0.92, 0.16, vol * 0.28, i * 0.025));
      return;
    }
    if (type === 'electric_zap') {
      spawnNoise(3600, 600, 'bandpass', Math.max(0.14, dur), vol * 0.75);
      spawnOsc('sawtooth', 880, 190, Math.max(0.12, dur), vol * 0.45);
      spawnOsc('square', 1320, 420, Math.max(0.09, dur * 0.7), vol * 0.25, 0.02);
      return;
    }
    if (type === 'plasma_beam') {
      spawnOsc('sawtooth', 260, 520, Math.max(0.26, dur), vol * 0.4);
      spawnOsc('sine', 520, 1040, Math.max(0.26, dur), vol * 0.35);
      spawnNoise(1800, 600, 'bandpass', Math.max(0.24, dur), vol * 0.4);
      return;
    }
    if (type === 'void_warp') {
      spawnOsc('sine', 95, 220, Math.max(0.35, dur), vol * 0.75);
      spawnOsc('triangle', 330, 293, Math.max(0.38, dur), vol * 0.35, 0.04);
      spawnOsc('sine', 495, 440, Math.max(0.38, dur), vol * 0.25, 0.06);
      return;
    }
    if (type === 'magic_chime') {
      [523, 659, 784, 1046].forEach((f, i) => spawnOsc('sine', f, f * 1.01, 0.28, vol * 0.32, i * 0.045));
      return;
    }
    if (type === 'heavy_impact') {
      spawnOsc('sine', 150, 32, Math.max(0.24, dur), vol);
      spawnNoise(650, 90, 'lowpass', Math.max(0.2, dur), vol * 0.8);
      spawnOsc('triangle', 420, 110, 0.1, vol * 0.35);
      return;
    }

    if (type === 'thunder' || type === 'boom' || type === 'dash') {
      // Filtered noise burst (reuses pre-generated shared noiseBuffer!)
      if (!this.noiseBuffer) this._initNoiseBuffer();
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const maxOffset = Math.max(0, this.noiseBuffer.duration - dur - 0.02);
      const offset = maxOffset > 0 ? Math.random() * maxOffset : 0;

      const filter = ctx.createBiquadFilter();
      filter.type = type === 'dash' ? 'bandpass' : 'lowpass';
      filter.frequency.setValueAtTime((type === 'boom' ? 280 : type === 'thunder' ? 1400 : 900) * pitch, now);
      filter.frequency.exponentialRampToValueAtTime(80, now + dur);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      noise.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      noise.start(now, offset, dur);
      return;
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const baseFreq = freq * pitch;

    if (type === 'laser') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(baseFreq * 1.8, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(60, baseFreq * 0.35), now + dur);
    } else if (type === 'clang') {
      osc.type = 'square';
      osc.frequency.setValueAtTime(baseFreq * 2.2, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.9, now + dur);
    } else if (type === 'heal') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq * 0.8, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.6, now + dur);
    } else if (type === 'hit') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq * 0.6, now);
      osc.frequency.exponentialRampToValueAtTime(60, now + dur);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(baseFreq, now);
    }

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur);
  }
}

export const soundEngine = new SoundEngine();

/**
 * Global UI Sound Effects (Hover, Click, Typing) & Random Opening Sound.
 * Uses pre-warmed Audio pools for instant 0ms playback.
 */
const UI_HOVER_SRC = './assets/sfx/ui_hover.mp3';
const UI_CLICK_SRC = './assets/sfx/ui_click.mp3';
const OPENING_SRCS = ['./assets/sfx/opening_1.mp3', './assets/sfx/opening_2.mp3'];
const BGM_LOOP_SRC = './assets/bgm/loop_bgm.mp3';
const BGM_BASE_VOLUME = 0.045; // Ultra-subtle ambient loop (잘 안 들릴 정도로 은은하게)
const UI_SELECTOR = 'button, .k-btn, .split-cell, .class-card, .ai-proj-item, .live-room-card';

let bgmAudio = null;
export function syncBgmVolume() {
  if (!bgmAudio) return;
  bgmAudio.volume = Math.max(0, Math.min(0.18, BGM_BASE_VOLUME * audioSettings.master));
}

export function startLoopBgm() {
  if (!bgmAudio) {
    bgmAudio = new Audio(BGM_LOOP_SRC);
    bgmAudio.loop = true;
    bgmAudio.preload = 'auto';
  }
  syncBgmVolume();
  if (bgmAudio.paused) {
    bgmAudio.play().catch(() => {});
  }
}

function createPool(src, size = 6) {
  const pool = [];
  for (let i = 0; i < size; i++) {
    const a = new Audio(src);
    a.preload = 'auto';
    a.load();
    pool.push(a);
  }
  let idx = 0;
  return (volume = 0.55) => {
    const a = pool[idx];
    idx = (idx + 1) % pool.length;
    try {
      a.currentTime = 0;
      a.volume = volume;
      a.play().catch(() => {});
    } catch (_) {}
  };
}

const playHover = createPool(UI_HOVER_SRC, 8);
const playClick = createPool(UI_CLICK_SRC, 6);

let lastHoverTarget = null;
let lastHoverTime = 0;
let lastTypeTime = 0;

const pageLoadTime = performance.now();
let audioUnlocked = false;

function unlockAllAudio() {
  if (audioUnlocked) {
    startLoopBgm();
    return;
  }
  audioUnlocked = true;
  soundEngine._ensure();
  startLoopBgm();
}

export function playOpeningSound() {
  if (!audioSettings.opening) return;
  const vol = 0.65 * audioSettings.master * audioSettings.ui;
  if (vol <= 0.005) return;
  const src = OPENING_SRCS[Math.floor(Math.random() * OPENING_SRCS.length)];
  const a = new Audio(src);
  a.preload = 'auto';
  a.volume = Math.min(1, vol);
  a.play().catch(() => {
    // Only play if user interacts while the intro is still starting (< 800ms), never late!
    const trySyncPlay = () => {
      if (performance.now() - pageLoadTime < 800) {
        a.currentTime = 0;
        a.play().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', trySyncPlay, { once: true });
    window.addEventListener('keydown', trySyncPlay, { once: true });
  });
}

export function initUiSounds() {
  window.addEventListener('pointerdown', unlockAllAudio, { passive: true });
  window.addEventListener('keydown', unlockAllAudio, { passive: true });
  window.addEventListener('touchstart', unlockAllAudio, { passive: true });

  const isOpeningOrBlocked = () => {
    const gate = document.getElementById('boot-gate');
    const intro = document.getElementById('boot-intro');
    if (gate) return true;
    if (intro && !intro.classList.contains('hidden')) return true;
    return false;
  };

  document.addEventListener('pointerover', (e) => {
    if (isOpeningOrBlocked()) return;
    const target = e.target?.closest?.(UI_SELECTOR);
    if (!target || target === lastHoverTarget || target.disabled) return;
    lastHoverTarget = target;
    const now = performance.now();
    if (now - lastHoverTime < 40) return;
    lastHoverTime = now;
    const vol = 0.5 * audioSettings.master * audioSettings.ui;
    if (vol > 0.005) playHover(Math.min(1, vol));
  });

  document.addEventListener('pointerout', (e) => {
    if (lastHoverTarget && !lastHoverTarget.contains(e.relatedTarget)) {
      lastHoverTarget = null;
    }
  });

  document.addEventListener('pointerdown', (e) => {
    unlockAllAudio();
    const target = e.target?.closest?.(UI_SELECTOR);
    if (!target || target.disabled) return;
    const vol = 0.7 * audioSettings.master * audioSettings.ui;
    if (vol > 0.005) playClick(Math.min(1, vol));
  });

  // Play crisp hover sound on every character typed in inputs/textareas
  document.addEventListener('input', (e) => {
    if (!audioSettings.typing) return;
    const tag = e.target?.tagName;
    if (tag !== 'INPUT' && tag !== 'TEXTAREA') return;
    const now = performance.now();
    if (now - lastTypeTime < 25) return;
    lastTypeTime = now;
    const vol = 0.32 * audioSettings.master * audioSettings.ui;
    if (vol > 0.005) playHover(Math.min(1, vol));
  });
}
