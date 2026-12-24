/**
 * Configurable movement & action keybinds persisted in localStorage.
 */

export const DEFAULT_KEYBINDS = {
  up: 'KeyW',
  down: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  dash: 'Space',
};

const STORAGE_KEY = 'archetypes_keybinds';

export function formatKeyCode(code) {
  if (!code) return '-';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Space') return 'SPACE';
  if (code === 'ShiftLeft') return 'L-SHIFT';
  if (code === 'ShiftRight') return 'R-SHIFT';
  if (code === 'ControlLeft') return 'L-CTRL';
  if (code === 'ArrowUp') return '↑';
  if (code === 'ArrowDown') return '↓';
  if (code === 'ArrowLeft') return '←';
  if (code === 'ArrowRight') return '→';
  return code.toUpperCase();
}

class KeybindManager {
  constructor() {
    this.binds = { ...DEFAULT_KEYBINDS };
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved && typeof saved === 'object') {
        this.binds = { ...DEFAULT_KEYBINDS, ...saved };
      }
    } catch (_) {}
  }

  get(action) {
    return this.binds[action] || DEFAULT_KEYBINDS[action];
  }

  getAll() {
    return { ...this.binds };
  }

  set(action, code) {
    if (!(action in DEFAULT_KEYBINDS)) return;
    this.binds[action] = code;
    this._save();
  }

  reset() {
    this.binds = { ...DEFAULT_KEYBINDS };
    this._save();
  }

  isBoundCode(code) {
    return Object.values(this.binds).includes(code);
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.binds));
    } catch (_) {}
  }
}

export const keybinds = new KeybindManager();
