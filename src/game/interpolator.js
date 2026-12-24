import { CONFIG } from '../config.js';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

/**
 * Buffers timestamped snapshots for remote players and interpolates them
 * smoothly at (now - INTERP_DELAY_MS).
 *
 * Includes `snapToLatest()` for instant recovery after returning from a
 * background tab so remote players never freeze or fast-forward.
 */
export class RemoteInterpolator {
  constructor() {
    // playerId -> Array<{ t: localReceiveTime, state: {...} }>
    this.buffers = new Map();
  }

  pushSnapshot(playersMap, receiveTime = performance.now()) {
    const activeIds = new Set();
    for (const p of playersMap) {
      activeIds.add(p.id);
      let buf = this.buffers.get(p.id);
      if (!buf) {
        buf = [];
        this.buffers.set(p.id, buf);
      }
      buf.push({ t: receiveTime, state: { ...p } });
      // Keep buffer bounded (~1 second of snapshots)
      if (buf.length > 30) buf.shift();
    }

    // Remove buffers for disconnected players
    for (const id of this.buffers.keys()) {
      if (!activeIds.has(id)) {
        this.buffers.delete(id);
      }
    }
  }

  /**
   * Drop old buffered frames and keep only the latest snapshot per entity.
   * Called when the tab becomes visible again.
   */
  snapToLatest() {
    for (const [id, buf] of this.buffers.entries()) {
      if (buf.length > 1) {
        const latest = buf[buf.length - 1];
        latest.t = performance.now();
        this.buffers.set(id, [latest]);
      }
    }
  }

  getInterpolatedState(playerId, now = performance.now()) {
    const buf = this.buffers.get(playerId);
    if (!buf || buf.length === 0) return null;
    if (buf.length === 1) return buf[0].state;

    const renderTime = now - CONFIG.INTERP_DELAY_MS;

    // If renderTime is older than oldest sample, return oldest
    if (renderTime <= buf[0].t) {
      return buf[0].state;
    }

    // If renderTime is newer than newest sample, extrapolate slightly (capped at 60ms)
    const last = buf[buf.length - 1];
    if (renderTime >= last.t) {
      const extraSec = Math.min((renderTime - last.t) / 1000, 0.06);
      return {
        ...last.state,
        x: last.state.x + (last.state.vx || 0) * extraSec,
        y: last.state.y + (last.state.vy || 0) * extraSec,
      };
    }

    // Find bracketing snapshots
    for (let i = 0; i < buf.length - 1; i++) {
      const a = buf[i];
      const b = buf[i + 1];
      if (renderTime >= a.t && renderTime <= b.t) {
        const span = b.t - a.t;
        const alpha = span > 0 ? (renderTime - a.t) / span : 1;
        return {
          ...b.state,
          x: lerp(a.state.x, b.state.x, alpha),
          y: lerp(a.state.y, b.state.y, alpha),
          aimAngle: lerpAngle(a.state.aimAngle, b.state.aimAngle, alpha),
        };
      }
    }

    return last.state;
  }

  clear() {
    this.buffers.clear();
  }
}
