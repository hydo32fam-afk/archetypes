/**
 * VSync-synced & Background-safe fixed-timestep ticker.
 *
 * - When the tab is visible, `step(now)` is driven directly from requestAnimationFrame
 *   right before rendering, eliminating 0-tick / 2-tick VSync beat-frequency judder and
 *   125Hz Web Worker postMessage overhead!
 * - When the tab is hidden/minimized (rAF paused), an inline Web Worker timer automatically
 *   takes over so Host simulation, network snapshots, and heartbeats never stall.
 */
export class BackgroundTicker {
  constructor(hz, onTick) {
    this.hz = hz;
    this.stepMs = 1000 / hz;
    this.stepSec = 1 / hz;
    this.onTick = onTick;
    this.worker = null;
    this.running = false;
    this.lastTime = 0;
    this.accumulator = 0;
    this.ticksInLastSecond = 0;
    this.measuredHz = 0;
    this._hzWindowStart = 0;
    this._workerActive = false;
    this._onVisibilityChange = () => this._syncWorkerMode();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this._hzWindowStart = this.lastTime;
    this.accumulator = 0;

    const workerCode = `
      let timer = null;
      self.onmessage = (e) => {
        if (e.data.cmd === 'start') {
          if (timer) clearInterval(timer);
          timer = setInterval(() => self.postMessage(1), e.data.intervalMs);
        } else if (e.data.cmd === 'stop') {
          if (timer) clearInterval(timer);
          timer = null;
        }
      };
    `;

    const blob = new Blob([workerCode], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    this.worker = new Worker(url);
    URL.revokeObjectURL(url);

    this.worker.onmessage = () => {
      if (document.hidden) this.step(performance.now());
    };

    document.addEventListener('visibilitychange', this._onVisibilityChange);
    this._syncWorkerMode();
  }

  _syncWorkerMode() {
    if (!this.running || !this.worker) return;
    if (document.hidden && !this._workerActive) {
      this._workerActive = true;
      this.worker.postMessage({ cmd: 'start', intervalMs: Math.max(8, Math.floor(this.stepMs)) });
    } else if (!document.hidden && this._workerActive) {
      this._workerActive = false;
      this.worker.postMessage({ cmd: 'stop' });
    }
  }

  step(now = performance.now()) {
    if (!this.running) return;
    let elapsed = now - this.lastTime;
    if (elapsed < 0) elapsed = 0;
    this.lastTime = now;

    // Cap catch-up to prevent fixed-timestep spiral of death
    if (elapsed > 120) elapsed = 120;

    // Absorb tiny ~1-2ms VSync jitter on 60Hz displays so every frame ticks cleanly once
    if (!document.hidden && this.accumulator < this.stepMs * 0.25 && Math.abs(elapsed - this.stepMs) <= 2.2) {
      elapsed = this.stepMs;
    }

    this.accumulator += elapsed;
    let steps = 0;
    while (this.accumulator >= this.stepMs && steps < 4) {
      this.accumulator -= this.stepMs;
      this.onTick(this.stepSec, now);
      this.ticksInLastSecond++;
      steps++;
    }
    // Discard excess backlog if we hit the per-frame cap so slow frames recover cleanly
    if (this.accumulator > this.stepMs * 2) {
      this.accumulator = 0;
    }

    if (now - this._hzWindowStart >= 1000) {
      this.measuredHz = this.ticksInLastSecond;
      this.ticksInLastSecond = 0;
      this._hzWindowStart = now;
    }
  }

  stop() {
    this.running = false;
    document.removeEventListener('visibilitychange', this._onVisibilityChange);
    this._workerActive = false;
    if (this.worker) {
      this.worker.postMessage({ cmd: 'stop' });
      this.worker.terminate();
      this.worker = null;
    }
  }
}
