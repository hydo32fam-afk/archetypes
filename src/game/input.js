import { keybinds } from './keybinds.js';

/**
 * Handles keyboard & mouse input using configurable keybinds,
 * with safe focus/visibility recovery to prevent stuck keys.
 */
export class InputManager {
  constructor(canvas, onFocusChange) {
    this.canvas = canvas;
    this.onFocusChange = onFocusChange;
    this.keys = new Set();
    this.mouseScreenX = window.innerWidth / 2;
    this.mouseScreenY = window.innerHeight / 2;
    this.mouseLeft = false;
    this.mouseRight = false;
    this.dashQueued = false;
    this.pressedQueue = new Set();
    this.releasedQueue = new Set();
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.touchAimAngle = null;
    this.isFocused = !document.hidden && document.hasFocus();

    this.queueUiClick = (uiId) => {
      if (uiId) this.pressedQueue.add(`UiClick:${String(uiId)}`);
    };

    this._onKeyDown = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
      const code = e.code;
      if (keybinds.isBoundCode(code) || ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (!this.keys.has(code)) {
        this.pressedQueue.add(code);
        if (code === keybinds.get('dash')) {
          this.dashQueued = true;
        }
      }
      this.keys.add(code);
    };

    this._onKeyUp = (e) => {
      if (this.keys.has(e.code)) {
        this.releasedQueue.add(e.code);
      }
      this.keys.delete(e.code);
    };

    this._onMouseMove = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseScreenX = e.clientX - rect.left;
      this.mouseScreenY = e.clientY - rect.top;
    };

    this._onMouseDown = (e) => {
      if (e.target !== this.canvas) return;
      if (e.button === 0) {
        if (!this.mouseLeft) this.pressedQueue.add('MouseLeft');
        this.mouseLeft = true;
      }
      if (e.button === 2) {
        if (!this.mouseRight) this.pressedQueue.add('MouseRight');
        this.mouseRight = true;
      }
    };

    this._onMouseUp = (e) => {
      if (e.button === 0) {
        if (this.mouseLeft) this.releasedQueue.add('MouseLeft');
        this.mouseLeft = false;
      }
      if (e.button === 2) {
        if (this.mouseRight) this.releasedQueue.add('MouseRight');
        this.mouseRight = false;
      }
    };

    this._onContextMenu = (e) => {
      if (e.target === this.canvas) e.preventDefault();
    };

    this._onBlur = () => {
      this.clearAll();
      if (this.isFocused) {
        this.isFocused = false;
        this.onFocusChange?.(false);
      }
    };

    this._onFocus = () => {
      if (!document.hidden && !this.isFocused) {
        this.isFocused = true;
        this.onFocusChange?.(true);
      }
    };

    this._onVisibilityChange = () => {
      if (document.hidden) {
        this.clearAll();
        if (this.isFocused) {
          this.isFocused = false;
          this.onFocusChange?.(false);
        }
      } else if (!this.isFocused) {
        this.isFocused = true;
        this.onFocusChange?.(true);
      }
    };

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown);
    window.addEventListener('mouseup', this._onMouseUp);
    window.addEventListener('contextmenu', this._onContextMenu);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('focus', this._onFocus);
    document.addEventListener('visibilitychange', this._onVisibilityChange);
  }

  clearAll() {
    this.keys.clear();
    this.mouseLeft = false;
    this.mouseRight = false;
    this.dashQueued = false;
    this.pressedQueue.clear();
    this.releasedQueue.clear();
  }

  setTouchMove(nx, ny) {
    this.touchMoveX = nx;
    this.touchMoveY = ny;
    if (Math.hypot(nx, ny) > 0.25) {
      this.touchAimAngle = Math.atan2(ny, nx);
    }
  }

  setTouchAim(screenX, screenY) {
    this.mouseScreenX = screenX;
    this.mouseScreenY = screenY;
    this.touchAimAngle = null;
  }

  pressVirtualKey(code) {
    if (code === 'MouseLeft') {
      if (!this.mouseLeft) this.pressedQueue.add('MouseLeft');
      this.mouseLeft = true;
      return;
    }
    if (code === 'MouseRight') {
      if (!this.mouseRight) this.pressedQueue.add('MouseRight');
      this.mouseRight = true;
      return;
    }
    if (!this.keys.has(code)) {
      this.pressedQueue.add(code);
      if (code === keybinds.get('dash') || code === 'Space') this.dashQueued = true;
    }
    this.keys.add(code);
  }

  releaseVirtualKey(code) {
    if (code === 'MouseLeft') {
      if (this.mouseLeft) this.releasedQueue.add('MouseLeft');
      this.mouseLeft = false;
      return;
    }
    if (code === 'MouseRight') {
      if (this.mouseRight) this.releasedQueue.add('MouseRight');
      this.mouseRight = false;
      return;
    }
    if (this.keys.has(code)) this.releasedQueue.add(code);
    this.keys.delete(code);
  }

  sample(playerWorldX, playerWorldY, camera) {
    const worldMouseX = this.mouseScreenX + camera.x;
    const worldMouseY = this.mouseScreenY + camera.y;
    const aimAngle = this.touchAimAngle !== null
      ? this.touchAimAngle
      : Math.atan2(worldMouseY - playerWorldY, worldMouseX - playerWorldX);

    const dash = this.dashQueued;
    this.dashQueued = false;
    const pressedKeys = Array.from(this.pressedQueue);
    const releasedKeys = Array.from(this.releasedQueue);
    this.pressedQueue.clear();
    this.releasedQueue.clear();

    return {
      up: this.keys.has(keybinds.get('up')) || this.touchMoveY < -0.25,
      down: this.keys.has(keybinds.get('down')) || this.touchMoveY > 0.25,
      left: this.keys.has(keybinds.get('left')) || this.touchMoveX < -0.25,
      right: this.keys.has(keybinds.get('right')) || this.touchMoveX > 0.25,
      dash,
      firePrimary: this.mouseLeft,
      fireSecondary: this.mouseRight,
      heldKeys: Array.from(this.keys),
      pressedKeys,
      releasedKeys,
      aimAngle,
      moveMode: localStorage.getItem('archetypes_move_mode') || 'standard',
    };
  }

  destroy() {
    window.removeEventListener('keydown', this._onKeyDown);
    window.removeEventListener('keyup', this._onKeyUp);
    window.removeEventListener('mousemove', this._onMouseMove);
    window.removeEventListener('mousedown', this._onMouseDown);
    window.removeEventListener('mouseup', this._onMouseUp);
    window.removeEventListener('contextmenu', this._onContextMenu);
    window.removeEventListener('blur', this._onBlur);
    window.removeEventListener('focus', this._onFocus);
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
  }
}
