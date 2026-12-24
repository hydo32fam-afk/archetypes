import { CONFIG } from '../config.js';
import { classRegistry } from '../classes/registry.js';
import { soundEngine } from './sound.js';
import { extractClosedFaces } from './shapeUtils.js';
import { drawVfxPreset } from './vfxPresets.js';
import { fillWithTexture } from './textures.js';

/**
 * Monochrome-first Kinetic Canvas Renderer with:
 * - Seam-free menu grid + reactive touched line highlights
 * - Hitstop, Camera Trauma (shake), Hit Flash, Impact Sparks, Shockwave Rings
 * - Custom Player Shapes, Color Overrides, Flipbook Projectiles, Custom Link/Lightning Beams
 */
const QUALITY_PRESETS = {
  high: {
    maxDpr: 2,
    vfxDetail: 1.0,
    maxEffects: 90,
    maxSparks: 140,
    maxShockwaves: 48,
    maxPopups: 48,
    enableTextures: true,
    enableTrailVfx: true,
  },
  medium: {
    maxDpr: 1.0,
    vfxDetail: 0.75,
    maxEffects: 55,
    maxSparks: 80,
    maxShockwaves: 30,
    maxPopups: 32,
    enableTextures: true,
    enableTrailVfx: true,
  },
  low: {
    maxDpr: 0.85,
    vfxDetail: 0.45,
    maxEffects: 28,
    maxSparks: 40,
    maxShockwaves: 16,
    maxPopups: 20,
    enableTextures: false,
    enableTrailVfx: false,
  },
};

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false }) || canvas.getContext('2d');
    this.camera = { x: 0, y: 0 };
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.qualityMode = 'medium';
    this.quality = QUALITY_PRESETS.medium;

    // Menu grid state
    this.gridSize = 64;
    this.scrollX = 0;
    this.scrollY = 0;
    this.activeColIndex = null;
    this.activeRowIndex = null;
    this.colHighlightAlpha = 0;
    this.rowHighlightAlpha = 0;

    // Game Feel / Juice & Cinematic Overlays
    this.trauma = 0;
    this.shakeScale = 1.0;
    this.hitstopTimer = 0;
    this.camZoom = 1;
    this.camTargetZoom = 1;
    this.camZoomTimer = 0;
    this.camKickX = 0;
    this.camKickY = 0;
    this.damagePopups = [];
    this.sparks = [];
    this.shockwaves = [];
    this.effects = []; // beams, chain lightning, slash arcs, custom animated visuals
    this.overlays = []; // screen-space overlays (vignette, flash, border, scanline)
    this.banners = [];  // screen-space kinetic banners

    // Reusable caches (zero per-frame allocations)
    this.imageCache = new Map();
    this._playersById = new Map();
    this._facesCache = new WeakMap();

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  setQuality(mode) {
    const key = QUALITY_PRESETS[mode] ? mode : 'medium';
    this.qualityMode = key;
    this.quality = QUALITY_PRESETS[key];
    this.resize();
  }

  resize() {
    const nativeDpr = window.devicePixelRatio || 1;
    const maxDpr = this.quality?.maxDpr ?? 1.0;
    const dpr = maxDpr < 1 ? maxDpr : Math.min(nativeDpr, maxDpr);
    this.dpr = dpr;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.max(1, Math.floor(this.width * dpr));
    this.canvas.height = Math.max(1, Math.floor(this.height * dpr));
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  addTrauma(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  addHitstop(seconds) {
    this.hitstopTimer = Math.max(this.hitstopTimer, seconds);
  }

  addEffects(list) {
    if (!Array.isArray(list)) return;
    const q = this.quality;
    for (const fx of list) {
      if (fx.kind === 'trauma') {
        this.addTrauma(fx.amount || 0.2);
      } else if (fx.kind === 'hitstop') {
        this.addHitstop(fx.seconds || 0.04);
      } else if (fx.kind === 'ring') {
        if (this.shockwaves.length >= q.maxShockwaves) this.shockwaves.shift();
        this.shockwaves.push({
          x: fx.x,
          y: fx.y,
          r: 8,
          maxR: fx.maxRadius || 60,
          color: fx.color || '#ffffff',
          life: fx.life || 0.28,
          maxLife: fx.life || 0.28,
        });
      } else if (fx.kind === 'spark') {
        const avail = q.maxSparks - this.sparks.length;
        if (avail <= 0) continue;
        const count = Math.min(avail, Math.max(1, Math.round((fx.count || 10) * q.vfxDetail)));
        for (let i = 0; i < count; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 120 + Math.random() * 260;
          this.sparks.push({
            x: fx.x,
            y: fx.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            color: fx.color || '#ffffff',
            life: 0.2 + Math.random() * 0.16,
          });
        }
      } else if (fx.kind === 'text') {
        if (this.damagePopups.length >= q.maxPopups) this.damagePopups.shift();
        this.damagePopups.push({
          x: fx.x,
          y: fx.y,
          text: fx.text || '',
          crit: false,
          color: fx.color || '#ffffff',
          life: fx.life || 0.65,
        });
      } else if (fx.kind === 'overlay') {
        if (this.overlays.length >= 6) this.overlays.shift();
        this.overlays.push({ ...fx, maxLife: fx.duration || 0.5, life: fx.duration || 0.5 });
      } else if (fx.kind === 'cam_zoom') {
        const sc = Number(fx.scale);
        this.camTargetZoom = Number.isFinite(sc) ? Math.max(0.7, Math.min(1.5, sc)) : 1.0;
        const dur = Number(fx.duration);
        this.camZoomTimer = Number.isFinite(dur) ? Math.max(0.05, Math.min(3, dur)) : 0.45;
      } else if (fx.kind === 'cam_kick') {
        const kx = Number(fx.dx) || 0;
        const ky = Number(fx.dy) || 0;
        if (Number.isFinite(kx)) this.camKickX = Math.max(-45, Math.min(45, this.camKickX + kx));
        if (Number.isFinite(ky)) this.camKickY = Math.max(-45, Math.min(45, this.camKickY + ky));
      } else if (fx.kind === 'banner') {
        if (this.banners.length >= 4) this.banners.shift();
        this.banners.push({ ...fx, maxLife: fx.duration || 1.4, life: fx.duration || 1.4 });
      } else if (fx.kind === 'sound') {
        soundEngine.play(fx);
      } else {
        if (this.effects.length >= q.maxEffects) this.effects.shift();
        this.effects.push({ ...fx, maxLife: fx.life || 0.2 });
      }
    }
  }

  addHitPopups(hits, localId = null) {
    if (!Array.isArray(hits) || hits.length === 0) return;
    const q = this.quality;
    for (const h of hits) {
      const color = h.color || '#ffffff';
      const involvesLocal = !localId || h.attackerId === localId || h.targetId === localId;

      if (this.damagePopups.length >= q.maxPopups) this.damagePopups.shift();
      this.damagePopups.push({
        x: h.x + (Math.random() - 0.5) * 16,
        y: h.y - 10,
        text: h.crit ? `${h.damage}!` : `-${h.damage}`,
        crit: Boolean(h.crit),
        color,
        life: h.crit ? 0.72 : 0.55,
      });

      // Shockwave ring
      if (this.shockwaves.length < q.maxShockwaves) {
        this.shockwaves.push({
          x: h.x,
          y: h.y,
          r: 6,
          maxR: h.heavy ? 44 : 26,
          color,
          life: 0.22,
          maxLife: 0.22,
        });
      }

      // Impact sparks (capped to prevent multi-bot particle storms)
      const availSparks = q.maxSparks - this.sparks.length;
      if (availSparks > 0) {
        const rawCount = h.heavy ? 12 : 6;
        const sparkCount = Math.min(availSparks, Math.max(1, Math.round(rawCount * q.vfxDetail * (involvesLocal ? 1 : 0.5))));
        for (let i = 0; i < sparkCount; i++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 120 + Math.random() * (h.heavy ? 320 : 200);
          this.sparks.push({
            x: h.x,
            y: h.y,
            vx: Math.cos(a) * spd,
            vy: Math.sin(a) * spd,
            color,
            life: 0.18 + Math.random() * 0.16,
          });
        }
      }

      // Camera trauma & Hitstop: ONLY trigger hitstop/full trauma for hits involving the local player!
      // (Prevents bot-vs-bot fights from causing continuous visual slow-mo / stutter!)
      if (involvesLocal) {
        this.addTrauma(h.heavy ? 0.36 : 0.18);
        this.addHitstop(h.heavy ? 0.045 : 0.018);
      } else if (h.heavy) {
        this.addTrauma(0.05);
      }
    }
  }

  _getCachedImage(dataUrl) {
    let img = this.imageCache.get(dataUrl);
    if (!img) {
      img = new Image();
      img.src = dataUrl;
      this.imageCache.set(dataUrl, img);
    }
    return img;
  }

  renderMenuBackground(dt, mouseX, mouseY) {
    const ctx = this.ctx;
    const grid = this.gridSize;

    this.scrollX += dt * 14;
    this.scrollY += dt * 7;

    const parallaxX = ((mouseX - this.width / 2) / Math.max(this.width, 1)) * -18;
    const parallaxY = ((mouseY - this.height / 2) / Math.max(this.height, 1)) * -18;

    const totalOffsetX = this.scrollX + parallaxX;
    const totalOffsetY = this.scrollY + parallaxY;

    const touchThreshold = 9;
    const nearestCol = Math.round((mouseX - totalOffsetX) / grid);
    const nearestColScreenX = nearestCol * grid + totalOffsetX;
    if (Math.abs(mouseX - nearestColScreenX) <= touchThreshold) {
      if (this.activeColIndex !== nearestCol) {
        this.activeColIndex = nearestCol;
        this.colHighlightAlpha = 0.25;
      }
    }

    const nearestRow = Math.round((mouseY - totalOffsetY) / grid);
    const nearestRowScreenY = nearestRow * grid + totalOffsetY;
    if (Math.abs(mouseY - nearestRowScreenY) <= touchThreshold) {
      if (this.activeRowIndex !== nearestRow) {
        this.activeRowIndex = nearestRow;
        this.rowHighlightAlpha = 0.25;
      }
    }

    const ease = 1 - Math.exp(-14 * dt);
    if (this.activeColIndex !== null) this.colHighlightAlpha += (1 - this.colHighlightAlpha) * ease;
    if (this.activeRowIndex !== null) this.rowHighlightAlpha += (1 - this.rowHighlightAlpha) * ease;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#070709';
    ctx.fillRect(0, 0, this.width, this.height);

    const startCol = Math.floor(-totalOffsetX / grid) - 1;
    const endCol = Math.ceil((this.width - totalOffsetX) / grid) + 1;
    const startRow = Math.floor(-totalOffsetY / grid) - 1;
    const endRow = Math.ceil((this.height - totalOffsetY) / grid) + 1;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = startCol; c <= endCol; c++) {
      const x = c * grid + totalOffsetX;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, this.height);
    }
    for (let r = startRow; r <= endRow; r++) {
      const y = r * grid + totalOffsetY;
      ctx.moveTo(0, y);
      ctx.lineTo(this.width, y);
    }
    ctx.stroke();

    if (this.activeColIndex !== null) {
      const hx = this.activeColIndex * grid + totalOffsetX;
      if (hx >= -4 && hx <= this.width + 4) {
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.14 + 0.44 * this.colHighlightAlpha})`;
        ctx.lineWidth = 1 + 1.8 * this.colHighlightAlpha;
        ctx.beginPath();
        ctx.moveTo(hx, 0);
        ctx.lineTo(hx, this.height);
        ctx.stroke();
      }
    }

    if (this.activeRowIndex !== null) {
      const hy = this.activeRowIndex * grid + totalOffsetY;
      if (hy >= -4 && hy <= this.height + 4) {
        ctx.strokeStyle = `rgba(255, 255, 255, ${0.14 + 0.44 * this.rowHighlightAlpha})`;
        ctx.lineWidth = 1 + 1.8 * this.rowHighlightAlpha;
        ctx.beginPath();
        ctx.moveTo(0, hy);
        ctx.lineTo(this.width, hy);
        ctx.stroke();
      }
    }

    const grad = ctx.createRadialGradient(mouseX, mouseY, 0, mouseX, mouseY, 220);
    grad.addColorStop(0, 'rgba(255, 255, 255, 0.07)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(mouseX - 220, mouseY - 220, 440, 440);
  }

  updateCamera(targetPlayer, mouseScreenX, mouseScreenY, dt, arenaW, arenaH) {
    if (!targetPlayer) return;
    const lookX = ((mouseScreenX - this.width / 2) / (this.width / 2)) * 50;
    const lookY = ((mouseScreenY - this.height / 2) / (this.height / 2)) * 50;

    let desiredX = targetPlayer.x + lookX - this.width / 2;
    let desiredY = targetPlayer.y + lookY - this.height / 2;

    if (arenaW < this.width) {
      desiredX = (arenaW - this.width) / 2;
    } else {
      const margin = 100;
      desiredX = Math.max(-margin, Math.min(arenaW - this.width + margin, desiredX));
    }

    if (arenaH < this.height) {
      desiredY = (arenaH - this.height) / 2;
    } else {
      const margin = 100;
      desiredY = Math.max(-margin, Math.min(arenaH - this.height + margin, desiredY));
    }

    const smooth = 1 - Math.exp(-12 * Math.min(dt, 0.1));
    this.camera.x += (desiredX - this.camera.x) * smooth;
    this.camera.y += (desiredY - this.camera.y) * smooth;
  }

  renderArena(players, projectiles, localId, mouseScreenX, mouseScreenY, dt, arenaW, arenaH, nowMs = performance.now(), walls = [], zones = []) {
    this._nowMs = nowMs;
    // Hitstop visual freeze
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      dt = dt * 0.08;
    }

    // Decay camera trauma, zoom & directional kick
    this.trauma = Math.max(0, this.trauma - dt * 2.4);
    const shakeAmt = this.trauma * this.trauma * 16 * (this.shakeScale ?? 1);
    const shakeX = (Math.random() * 2 - 1) * shakeAmt;
    const shakeY = (Math.random() * 2 - 1) * shakeAmt;

    if (this.camZoomTimer > 0) {
      this.camZoomTimer = Math.max(0, this.camZoomTimer - dt);
    } else {
      this.camTargetZoom = 1;
    }
    if (!Number.isFinite(this.camZoom)) this.camZoom = 1;
    if (!Number.isFinite(this.camKickX)) this.camKickX = 0;
    if (!Number.isFinite(this.camKickY)) this.camKickY = 0;
    if (!Number.isFinite(this.trauma)) this.trauma = 0;
    this.camZoom += (this.camTargetZoom - this.camZoom) * (1 - Math.exp(-10 * dt));
    this.camKickX *= Math.exp(-14 * dt);
    this.camKickY *= Math.exp(-14 * dt);

    const ctx = this.ctx;
    const dpr = this.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#070709';
    ctx.fillRect(0, 0, this.width, this.height);

    // Visible world-space bounds for viewport frustum culling
    const invZoom = 1 / Math.max(0.5, this.camZoom);
    const halfViewW = (this.width * 0.5) * invZoom;
    const halfViewH = (this.height * 0.5) * invZoom;
    const camCenterX = this.camera.x + this.width * 0.5;
    const camCenterY = this.camera.y + this.height * 0.5;
    const viewMinX = camCenterX - halfViewW;
    const viewMaxX = camCenterX + halfViewW;
    const viewMinY = camCenterY - halfViewH;
    const viewMaxY = camCenterY + halfViewH;

    // Dynamic VFX LOD when many effects are active simultaneously
    const loadFactor = this.effects.length > 24 ? 0.55 : (this.effects.length > 12 ? 0.78 : 1.0);
    this._vfxDetail = this.quality.vfxDetail * loadFactor;

    ctx.save();
    if (Math.abs(this.camZoom - 1) > 0.002) {
      ctx.translate(this.width / 2, this.height / 2);
      ctx.scale(this.camZoom, this.camZoom);
      ctx.translate(-this.width / 2, -this.height / 2);
    }
    ctx.translate(-Math.round(this.camera.x) + shakeX + this.camKickX, -Math.round(this.camera.y) + shakeY + this.camKickY);

    // White grid on black arena (culled strictly to visible viewport)
    const grid = 80;
    const gxStart = Math.max(0, Math.floor(viewMinX / grid) * grid);
    const gxEnd = Math.min(arenaW, Math.ceil(viewMaxX / grid) * grid);
    const gyStart = Math.max(0, Math.floor(viewMinY / grid) * grid);
    const gyEnd = Math.min(arenaH, Math.ceil(viewMaxY / grid) * grid);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = gxStart; x <= gxEnd; x += grid) {
      ctx.moveTo(x, gyStart);
      ctx.lineTo(x, gyEnd);
    }
    for (let y = gyStart; y <= gyEnd; y += grid) {
      ctx.moveTo(gxStart, y);
      ctx.lineTo(gxEnd, y);
    }
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, arenaW, arenaH);

    // Persistent ground zones (poison, heal, hide, damage, gravity well, electric field)
    if (Array.isArray(zones)) {
      for (const z of zones) {
        if (z.w > 0 && z.h > 0) {
          if (z.x + z.w < viewMinX - 40 || z.x > viewMaxX + 40 || z.y + z.h < viewMinY - 40 || z.y > viewMaxY + 40) continue;
        } else {
          const zr = (z.radius || 0) + 40;
          if (z.x + zr < viewMinX || z.x - zr > viewMaxX || z.y + zr < viewMinY || z.y - zr > viewMaxY) continue;
        }
        ctx.save();
        if (z.w > 0 && z.h > 0) {
          ctx.globalAlpha = 0.2;
          ctx.fillStyle = z.color || '#ffffff';
          ctx.fillRect(z.x, z.y, z.w, z.h);
          ctx.globalAlpha = 0.72;
          ctx.strokeStyle = z.color || '#ffffff';
          ctx.lineWidth = 2;
          ctx.setLineDash([8, 6]);
          ctx.strokeRect(z.x, z.y, z.w, z.h);
          if (z.isMapZone) {
            ctx.setLineDash([]);
            ctx.fillStyle = z.color || '#ffffff';
            ctx.globalAlpha = 0.55;
            ctx.font = 'bold 12px monospace';
            ctx.textAlign = 'center';
            const lbl = z.kind === 'heal' ? 'HEAL' : z.kind === 'hide' ? 'HIDE' : 'DMG';
            ctx.fillText(lbl, z.x + z.w / 2, z.y + z.h / 2 + 4);
          }
        } else {
          const pulse = 0.88 + Math.sin(nowMs * 0.008) * 0.08;
          ctx.globalAlpha = 0.14;
          ctx.fillStyle = z.color || '#ffffff';
          ctx.beginPath();
          ctx.arc(z.x, z.y, z.radius, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 0.65;
          ctx.strokeStyle = z.color || '#ffffff';
          ctx.lineWidth = 2;
          ctx.setLineDash([8, 6]);
          ctx.beginPath();
          ctx.arc(z.x, z.y, z.radius * pulse, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Dynamic script-spawned walls & map shapes
    if (Array.isArray(walls)) {
      for (const w of walls) {
        if (w.shape === 'polygon' && Array.isArray(w.points) && w.points.length >= 2) {
          const pad = Math.max(80, (w.scale || 1) * 40);
          if (w.x + pad < viewMinX || w.x - pad > viewMaxX || w.y + pad < viewMinY || w.y - pad > viewMaxY) continue;
          this._drawProp(ctx, w);
        } else {
          if (w.x + w.w < viewMinX - 20 || w.x > viewMaxX + 20 || w.y + w.h < viewMinY - 20 || w.y > viewMaxY + 20) continue;
          ctx.fillStyle = 'rgba(20, 20, 26, 0.9)';
          ctx.fillRect(w.x, w.y, w.w, w.h);
          ctx.strokeStyle = w.color || '#ffffff';
          ctx.lineWidth = 2;
          ctx.strokeRect(w.x, w.y, w.w, w.h);
        }
      }
    }

    // Beam / Chain Lightning / Slash / Procedural VFX effects
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      if (fx.delay && fx.delay > 0) {
        fx.delay -= dt;
        continue;
      }
      fx.life -= dt;
      if (fx.life <= 0) {
        this.effects.splice(i, 1);
        continue;
      }
      // Frustum cull point-based effects outside camera view
      if (fx.kind !== 'beam') {
        const fxPad = Math.max(160, (fx.size || fx.radius || 140) * 2.4);
        if (fx.x + fxPad < viewMinX || fx.x - fxPad > viewMaxX || fx.y + fxPad < viewMinY || fx.y - fxPad > viewMaxY) continue;
      }
      const alpha = Math.max(0, fx.life / (fx.maxLife || 0.2));
      try {
        this._drawEffect(ctx, fx, alpha);
      } catch (err) {
        console.warn('[Effect Draw Error]', fx.kind, err);
        this.effects.splice(i, 1);
      }
    }

    // Shockwave rings (no per-ring save/restore)
    if (this.shockwaves.length > 0) {
      ctx.lineWidth = 2;
      for (let i = this.shockwaves.length - 1; i >= 0; i--) {
        const sw = this.shockwaves[i];
        sw.life -= dt;
        if (sw.life <= 0) { this.shockwaves.splice(i, 1); continue; }
        const prog = 1 - sw.life / sw.maxLife;
        const r = sw.r + (sw.maxR - sw.r) * prog;
        if (sw.x + r < viewMinX || sw.x - r > viewMaxX || sw.y + r < viewMinY || sw.y - r > viewMaxY) continue;
        ctx.globalAlpha = 1 - prog;
        ctx.strokeStyle = sw.color || '#ffffff';
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Projectiles (with frustum culling, custom shapes & Flipbook animation)
    for (let i = 0; i < projectiles.length; i++) {
      const proj = projectiles[i];
      const pad = proj.trailVfx ? 220 : 60;
      if (proj.x + pad < viewMinX || proj.x - pad > viewMaxX || proj.y + pad < viewMinY || proj.y - pad > viewMaxY) continue;
      this._drawProjectile(ctx, proj, nowMs);
    }

    // Players & Dummy (reuse Map to avoid per-frame allocations)
    const playersById = this._playersById;
    playersById.clear();
    for (let i = 0; i < players.length; i++) {
      playersById.set(players[i].id, players[i]);
    }
    // Draw active tethers / grapple chains first
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      if (Array.isArray(p.tethers) && p.tethers.length > 0) {
        for (const t of p.tethers) {
          const target = t.targetId ? playersById.get(t.targetId) : null;
          const tx = target ? target.x : t.x;
          const ty = target ? target.y : t.y;
          this._drawTether(ctx, p.x, p.y, tx, ty, t);
        }
      }
    }

    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      const inView = !(p.x + 120 < viewMinX || p.x - 120 > viewMaxX || p.y + 120 < viewMinY || p.y - 120 > viewMaxY);
      if (inView) {
        this._drawEntity(ctx, p, p.id === localId);
      }
      // Independent controllable 2D props / floating weapons
      if (Array.isArray(p.props) && p.props.length > 0) {
        for (const prop of p.props) {
          if (prop.x + 160 < viewMinX || prop.x - 160 > viewMaxX || prop.y + 160 < viewMinY || prop.y - 160 > viewMaxY) continue;
          this._drawProp(ctx, prop);
        }
      }
      // Draw Lock-On Reticle on locked target
      if (p.id === localId && p.lockTargetId) {
        const locked = playersById.get(p.lockTargetId);
        if (locked) this._drawLockReticle(ctx, locked.x, locked.y, nowMs);
      }
    }

    // Impact sparks (zero per-spark save/restore!)
    if (this.sparks.length > 0) {
      const drag = Math.exp(-8 * dt);
      ctx.lineWidth = 2;
      for (let i = this.sparks.length - 1; i >= 0; i--) {
        const sp = this.sparks[i];
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vx *= drag;
        sp.vy *= drag;
        sp.life -= dt;
        if (sp.life <= 0) { this.sparks.splice(i, 1); continue; }
        if (sp.x + 30 < viewMinX || sp.x - 30 > viewMaxX || sp.y + 30 < viewMinY || sp.y - 30 > viewMaxY) continue;
        ctx.globalAlpha = sp.life > 0.25 ? 1 : sp.life * 4;
        ctx.strokeStyle = sp.color || '#ffffff';
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y);
        ctx.lineTo(sp.x - sp.vx * 0.03, sp.y - sp.vy * 0.03);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Floating damage popups (zero per-popup save/restore!)
    if (this.damagePopups.length > 0) {
      ctx.textAlign = 'center';
      let lastFont = '';
      for (let i = this.damagePopups.length - 1; i >= 0; i--) {
        const pop = this.damagePopups[i];
        pop.y -= 42 * dt;
        pop.life -= dt;
        if (pop.life <= 0) {
          this.damagePopups.splice(i, 1);
          continue;
        }
        if (pop.x + 80 < viewMinX || pop.x - 80 > viewMaxX || pop.y + 40 < viewMinY || pop.y - 40 > viewMaxY) continue;
        ctx.globalAlpha = pop.life > 0.45 ? 1 : pop.life * 2.2;
        const nextFont = pop.crit ? '800 17px system-ui, sans-serif' : '700 13px system-ui, sans-serif';
        if (nextFont !== lastFont) {
          ctx.font = nextFont;
          lastFont = nextFont;
        }
        ctx.fillStyle = pop.color || '#ffffff';
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.globalAlpha = 1;
    }

    ctx.restore();

    // Screen-space Overlays & Kinetic Banners & Custom HUD Widgets
    this._renderOverlaysAndBanners(ctx, dt);
    const localP = playersById.get(localId);
    if (localP) {
      const localCls = classRegistry.getById(localP.classId);
      if (localCls && Array.isArray(localCls.skillGuide) && localCls.skillGuide.length > 0) {
        this._renderSkillGuide(ctx, localCls.name, localCls.skillGuide);
      }
    }
    if (localP && Array.isArray(localP.hudWidgets) && localP.hudWidgets.length > 0) {
      this._renderHudWidgets(ctx, localP.hudWidgets);
    }
    if (localP && localP.debugText) {
      ctx.save();
      ctx.font = '12px Consolas, monospace';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.textAlign = 'left';
      ctx.fillText(`[DEBUG] ${localP.debugText}`, 16, this.height - 16);
      ctx.restore();
    }

    if (localP && localP.respawnTimer > 0) {
      ctx.save();
      ctx.fillStyle = 'rgba(7, 7, 11, 0.55)';
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff4d6d';
      ctx.font = '900 28px system-ui, sans-serif';
      ctx.fillText('ELIMINATED', this.width / 2, this.height / 2 - 14);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 18px Consolas, monospace';
      const msg = localP.respawnTimer > 100
        ? '다음 라운드 대기 중...'
        : `RESPAWN IN ${localP.respawnTimer.toFixed(1)}s`;
      ctx.fillText(msg, this.width / 2, this.height / 2 + 20);
      ctx.restore();
    }

    this._drawReticle(ctx, mouseScreenX, mouseScreenY);
  }

  _drawEffect(ctx, fx, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = fx.color || '#ffffff';
    ctx.lineCap = 'round';

    if (fx.kind === 'visual') {
      const prog = 1 - alpha;
      const easeOut = 1 - Math.pow(1 - prog, 3);
      const cx = fx.x + ((fx.targetX ?? fx.x) - fx.x) * easeOut;
      const cy = fx.y + ((fx.targetY ?? fx.y) - fx.y) * easeOut;
      const size = (fx.size || 18) + ((fx.endSize ?? fx.size ?? 18) - (fx.size || 18)) * easeOut;
      const rot = (fx.angle || 0) + (fx.spin || 0) * prog;

      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.fillStyle = fx.color || '#ffffff';
      ctx.strokeStyle = fx.color || '#ffffff';
      ctx.lineWidth = fx.lineWidth || 2;

      if (fx.shape === 'polygon' && Array.isArray(fx.points) && fx.points.length >= 3) {
        ctx.beginPath();
        fx.points.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px * size, py * size) : ctx.lineTo(px * size, py * size)));
        ctx.closePath();
        fx.fill ? ctx.fill() : ctx.stroke();
      } else if (fx.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1, size), 0, Math.PI * 2);
        fx.fill ? ctx.fill() : ctx.stroke();
      } else if (fx.shape === 'square') {
        fx.fill ? ctx.fillRect(-size, -size, size * 2, size * 2) : ctx.strokeRect(-size, -size, size * 2, size * 2);
      } else if (fx.shape === 'diamond') {
        ctx.beginPath();
        ctx.moveTo(0, -size); ctx.lineTo(size, 0); ctx.lineTo(0, size); ctx.lineTo(-size, 0);
        ctx.closePath();
        fx.fill ? ctx.fill() : ctx.stroke();
      } else if (fx.shape === 'cross') {
        ctx.beginPath();
        ctx.moveTo(-size, 0); ctx.lineTo(size, 0);
        ctx.moveTo(0, -size); ctx.lineTo(0, size);
        ctx.stroke();
      } else if (fx.shape === 'arc') {
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1, size), -1.1, 1.1);
        ctx.stroke();
      } else if (fx.shape === 'text' && fx.text) {
        ctx.font = `700 ${Math.max(12, Math.round(size))}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText(fx.text, 0, 0);
      }
      ctx.restore();
      return;
    }

    if (fx.kind === 'vfx') {
      const prog = 1 - Math.max(0, fx.life / (fx.maxLife || 0.42));
      drawVfxPreset(ctx, fx, prog, this._vfxDetail ?? 1.0);
      ctx.restore();
      return;
    }

    if (fx.kind === 'flipbook' && Array.isArray(fx.frames) && fx.frames.length > 0) {
      const prog = 1 - alpha;
      const idx = Math.min(fx.frames.length - 1, Math.floor(prog * fx.frames.length));
      const frame = fx.frames[idx];
      const src = frame.startsWith('<svg')
        ? `data:image/svg+xml;utf8,${encodeURIComponent(frame)}`
        : frame;
      const img = this._getCachedImage(src);
      if (img.complete && img.naturalWidth > 0) {
        const size = fx.size || 140;
        ctx.translate(fx.x, fx.y);
        ctx.rotate(fx.angle || 0);
        ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(img, -size / 2, -size / 2, size, size);
      }
      ctx.restore();
      return;
    }

    if (fx.kind === 'slash') {
      drawVfxPreset(ctx, {
        preset: fx.preset || 'crescent_slash',
        x: fx.x,
        y: fx.y,
        angle: fx.angle || 0,
        size: (fx.radius || 100) * 0.85,
        color: fx.color || '#00f0ff',
        color2: fx.color2 || '#ffffff',
        intensity: 1.15,
        seed: fx.seed || 7,
      }, 1 - alpha, this._vfxDetail ?? 1.0);
      ctx.restore();
      return;
    } else if (fx.kind === 'beam') {
      const style = fx.style || 'straight';
      const dx = fx.x2 - fx.x1;
      const dy = fx.y2 - fx.y1;
      const dist = Math.hypot(dx, dy) || 1;
      const nx = -dy / dist;
      const ny = dx / dist;
      const w = Math.max(2, (fx.width || 4) * alpha);
      const tAnim = (1 - alpha) * 18;
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';

      if (style === 'lightning') {
        const segs = Math.max(8, Math.min(36, Math.floor(dist / 26)));
        for (let pass = 0; pass < 2; pass++) {
          ctx.strokeStyle = pass === 0 ? color : '#ffffff';
          ctx.lineWidth = pass === 0 ? w * 2.1 : Math.max(1, w * 0.55);
          ctx.globalAlpha = alpha * (pass === 0 ? 0.55 : 0.98);
          ctx.beginPath();
          ctx.moveTo(fx.x1, fx.y1);
          for (let s = 1; s < segs; s++) {
            const t = s / segs;
            const jitter = (Math.random() - 0.5) * (pass === 0 ? 28 : 18);
            ctx.lineTo(fx.x1 + dx * t + nx * jitter, fx.y1 + dy * t + ny * jitter);
          }
          ctx.lineTo(fx.x2, fx.y2);
          ctx.stroke();
        }
      } else if (style === 'dotted') {
        ctx.setLineDash([8, 8]);
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        // Living multi-layer energy beam: soft bloom + animated flowing plasma ripples + white-hot core + edge sparks
        const segs = Math.max(14, Math.min(44, Math.floor(dist / 22)));

        // 1. Soft outer energy aura
        ctx.strokeStyle = color;
        ctx.lineWidth = w * 2.6;
        ctx.globalAlpha = alpha * 0.22;
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();

        // 2. Flowing animated energy wave strands wrapping the beam
        for (let strand = 0; strand < 2; strand++) {
          const sign = strand === 0 ? 1 : -1;
          ctx.strokeStyle = strand === 0 ? color : '#ffffff';
          ctx.lineWidth = Math.max(1.2, w * (strand === 0 ? 0.72 : 0.32));
          ctx.globalAlpha = alpha * (strand === 0 ? 0.75 : 0.6);
          ctx.beginPath();
          for (let s = 0; s <= segs; s++) {
            const t = s / segs;
            const env = Math.sin(t * Math.PI);
            const amp = Math.sin(t * Math.PI * (style === 'wave' ? 9 : 5) - tAnim + strand * 2.1) * (style === 'wave' ? 12 : Math.max(4, w * 0.85)) * env * sign;
            const px = fx.x1 + dx * t + nx * amp;
            const py = fx.y1 + dy * t + ny * amp;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
        }

        // 3. White-hot pulsing central core
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = Math.max(1.2, w * 0.45);
        ctx.globalAlpha = alpha * 0.96;
        ctx.beginPath();
        ctx.moveTo(fx.x1, fx.y1);
        ctx.lineTo(fx.x2, fx.y2);
        ctx.stroke();

        // 4. Glowing muzzle & impact bloom flares
        for (const [ex, ey, radMul] of [[fx.x1, fx.y1, 2.2], [fx.x2, fx.y2, 2.8]]) {
          const r = Math.max(8, w * radMul);
          const mg = ctx.createRadialGradient(ex, ey, 0, ex, ey, r);
          mg.addColorStop(0, '#ffffff');
          mg.addColorStop(0.38, color);
          mg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = alpha * 0.82;
          ctx.fillStyle = mg;
          ctx.beginPath();
          ctx.arc(ex, ey, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();
  }

  _drawProjectile(ctx, proj, nowMs) {
    const cls = classRegistry.getById(proj.classId);
    const v = cls?.visuals || {};
    const shape = v.projShape || 'orb';
    const color = proj.color || (v.colorOverride ? v.primaryColor : '#ffffff');
    const tex = proj.texture || v.projTexture || null;
    const r = proj.radius || 6;
    const angle = Math.atan2(proj.vy || 0, proj.vx || 1);

    // Live trailing VFX attached directly to projectile (skipped in low-quality mode)
    if (proj.trailVfx && this.quality.enableTrailVfx) {
      const loopProg = ((nowMs * 0.0022) + ((proj.id || 0) * 0.17)) % 1;
      drawVfxPreset(ctx, {
        preset: proj.trailVfx,
        x: proj.x,
        y: proj.y,
        angle,
        size: proj.trailSize || Math.max(36, r * 5.2),
        color,
        color2: proj.color2 || v.secondaryColor || '#ffffff',
        intensity: 0.85,
        seed: (proj.id || 1) * 7,
      }, loopProg * 0.65, (this._vfxDetail ?? 1.0) * 0.75);
    }

    ctx.save();
    ctx.translate(proj.x, proj.y);

    // Textured projectile orb/shard skin
    if (tex && this.quality.enableTextures && (!Array.isArray(proj.points) || proj.points.length < 3)) {
      ctx.rotate(angle);
      ctx.beginPath();
      if (shape === 'shard' || shape === 'arrow') {
        ctx.moveTo(r * 1.9, 0);
        ctx.lineTo(-r * 1.2, -r * 0.9);
        ctx.lineTo(-r * 0.6, 0);
        ctx.lineTo(-r * 1.2, r * 0.9);
        ctx.closePath();
      } else {
        ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2);
      }
      ctx.save();
      ctx.clip();
      fillWithTexture(ctx, tex, r * 1.5, color, proj.color2 || v.secondaryColor || '#ffffff', nowMs);
      ctx.restore();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Custom hand-drawn polygon projectile (throwable spinning weapons!)
    if (Array.isArray(proj.points) && proj.points.length >= 3) {
      const spinRot = proj.spin ? (nowMs / 1000) * proj.spin : 0;
      ctx.rotate(angle + spinRot);
      const s = Math.max(12, r * 2.2);
      ctx.fillStyle = color;
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      proj.points.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px * s, py * s) : ctx.lineTo(px * s, py * s)));
      ctx.closePath();
      ctx.globalAlpha = 0.35;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
      ctx.restore();
      return;
    }

    // Flipbook animated projectile
    if (shape === 'flipbook' && v.flipbookFrames && v.flipbookFrames.length > 0) {
      const fps = Math.max(1, v.flipbookFps || 10);
      const frameIdx = Math.floor((nowMs / 1000) * fps) % v.flipbookFrames.length;
      const img = this._getCachedImage(v.flipbookFrames[frameIdx]);
      if (img.complete && img.naturalWidth > 0) {
        ctx.rotate(angle);
        const size = Math.max(20, r * 3.8);
        ctx.drawImage(img, -size / 2, -size / 2, size, size);
        ctx.restore();
        return;
      }
    }

    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    ctx.rotate(angle);

    if (shape === 'shard') {
      ctx.beginPath();
      ctx.moveTo(r * 1.8, 0);
      ctx.lineTo(-r, -r * 0.7);
      ctx.lineTo(-r * 0.4, 0);
      ctx.lineTo(-r, r * 0.7);
      ctx.closePath();
      ctx.fill();
    } else if (shape === 'diamond') {
      ctx.beginPath();
      ctx.moveTo(r * 1.3, 0);
      ctx.lineTo(0, -r);
      ctx.lineTo(-r * 1.3, 0);
      ctx.lineTo(0, r);
      ctx.closePath();
      ctx.fill();
    } else if (shape === 'ring') {
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.stroke();
    } else if (shape === 'arrow') {
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-r * 1.4, 0);
      ctx.lineTo(r * 1.4, 0);
      ctx.lineTo(r * 0.4, -r * 0.9);
      ctx.moveTo(r * 1.4, 0);
      ctx.lineTo(r * 0.4, r * 0.9);
      ctx.stroke();
    } else if (shape === 'square') {
      ctx.fillRect(-r, -r, r * 2, r * 2);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Motion tail
    if (proj.behavior !== 'mine') {
      ctx.beginPath();
      ctx.moveTo(proj.x, proj.y);
      ctx.lineTo(proj.x - proj.vx * 0.022, proj.y - proj.vy * 0.022);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.4;
      ctx.lineWidth = Math.max(1.5, r * 0.35);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  _drawEntity(ctx, p, isLocal) {
    if (p.respawnTimer > 0) return;
    if (p.inHideZone && !isLocal) return;
    const cls = classRegistry.getById(p.classId);
    const v = cls?.visuals || {};
    const baseR = p.isDummy ? CONFIG.PLAYER_RADIUS : (cls?.stats?.radius ?? CONFIG.PLAYER_RADIUS);
    const r = baseR * (p.scaleOverride > 0 ? p.scaleOverride : 1);
    const dashCdMax = cls?.stats?.dashCooldown ?? CONFIG.DASH_COOLDOWN;

    const bodyColor = p.colorOverrideBody || (v.colorOverride ? v.bodyColor : (isLocal ? '#ffffff' : '#121216'));
    const accentColor = p.colorOverrideAccent || (v.colorOverride ? v.accentColor : '#ffffff');
    const activeTex = p.textureOverride || v.texture;

    if (p.dashTimer > 0) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 10, 0, Math.PI * 2);
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    ctx.save();
    if (p.inHideZone && isLocal) ctx.globalAlpha = 0.38;
    ctx.translate(p.x, p.y);
    if (p.isDummy) {
      ctx.fillStyle = p.hitFlash > 0 ? '#ffffff' : '#0b0b0e';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.strokeRect(-r, -r, r * 2, r * 2);
      ctx.beginPath();
      ctx.moveTo(-8, 0); ctx.lineTo(8, 0);
      ctx.moveTo(0, -8); ctx.lineTo(0, 8);
      ctx.strokeStyle = p.hitFlash > 0 ? '#070709' : 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      const shape = v.playerShape || (p.team === 'B' ? 'square' : 'circle');
      ctx.fillStyle = p.hitFlash > 0 ? '#ffffff' : bodyColor;
      ctx.strokeStyle = p.away ? '#666' : accentColor;
      ctx.lineWidth = isLocal ? 2.5 : 2;
      this._tracePlayerShape(ctx, shape, r, p.aimAngle, v.customShapePoints);
      if (shape !== 'ring') {
        if (activeTex && this.quality.enableTextures && p.hitFlash <= 0) {
          ctx.save();
          ctx.clip();
          fillWithTexture(ctx, activeTex, r, accentColor, v.secondaryColor || v.primaryColor || '#ff4d6d', this._nowMs);
          ctx.restore();
        } else {
          ctx.fill();
        }
      }
      ctx.stroke();
    }
    ctx.restore();

    if (!p.isDummy) {
      const dirX = Math.cos(p.aimAngle);
      const dirY = Math.sin(p.aimAngle);
      ctx.beginPath();
      ctx.moveTo(p.x + dirX * (r + 2), p.y + dirY * (r + 2));
      ctx.lineTo(p.x + dirX * (r + 14), p.y + dirY * (r + 14));
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    if (isLocal && p.dashCooldown > 0) {
      const ratio = p.dashCooldown / Math.max(0.05, dashCdMax);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - ratio));
      ctx.strokeStyle = accentColor;
      ctx.globalAlpha = 0.7;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // HP Bar
    const barW = 42;
    const barH = 4;
    const hpRatio = Math.max(0, Math.min(1, (p.hp ?? 100) / (p.maxHp ?? 100)));
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.fillRect(p.x - barW / 2, p.y - r - 14, barW, barH);
    ctx.fillStyle = p.isDummy ? '#ffffff' : accentColor;
    ctx.fillRect(p.x - barW / 2, p.y - r - 14, barW * hpRatio, barH);

    // Name + Tier badge
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = p.away ? '#888' : '#ffffff';
    const tierTxt = (!p.isDummy && p.tier > 1) ? ` [Lv.${p.tier}]` : '';
    const label = p.away ? `${p.name} (AWAY)` : `${p.name}${tierTxt}`;
    ctx.fillText(label, p.x, p.y - r - 20);
  }

  _tracePlayerShape(ctx, shape, r, aimAngle, customPts) {
    ctx.beginPath();
    if (shape === 'custom' && Array.isArray(customPts) && customPts.length >= 3) {
      ctx.rotate(aimAngle);
      customPts.forEach(([nx, ny], idx) => {
        if (idx === 0) ctx.moveTo(nx * r, ny * r);
        else ctx.lineTo(nx * r, ny * r);
      });
      ctx.closePath();
      return;
    }
    if (shape === 'square') {
      ctx.rect(-r, -r, r * 2, r * 2);
    } else if (shape === 'triangle') {
      ctx.rotate(aimAngle);
      ctx.moveTo(r * 1.2, 0);
      ctx.lineTo(-r * 0.9, -r * 0.95);
      ctx.lineTo(-r * 0.9, r * 0.95);
      ctx.closePath();
    } else if (shape === 'diamond') {
      ctx.moveTo(0, -r * 1.15);
      ctx.lineTo(r * 1.15, 0);
      ctx.lineTo(0, r * 1.15);
      ctx.lineTo(-r * 1.15, 0);
      ctx.closePath();
    } else if (shape === 'hexagon') {
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i;
        const x = Math.cos(a) * r;
        const y = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (shape === 'star') {
      for (let i = 0; i < 10; i++) {
        const a = (Math.PI / 5) * i - Math.PI / 2;
        const rad = i % 2 === 0 ? r * 1.15 : r * 0.5;
        const x = Math.cos(a) * rad;
        const y = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    } else if (shape === 'cross') {
      const t = r * 0.38;
      ctx.moveTo(-t, -r); ctx.lineTo(t, -r); ctx.lineTo(t, -t);
      ctx.lineTo(r, -t); ctx.lineTo(r, t); ctx.lineTo(t, t);
      ctx.lineTo(t, r); ctx.lineTo(-t, r); ctx.lineTo(-t, t);
      ctx.lineTo(-r, t); ctx.lineTo(-r, -t); ctx.lineTo(-t, -t);
      ctx.closePath();
    } else {
      ctx.arc(0, 0, r, 0, Math.PI * 2);
    }
  }

  _drawTether(ctx, x1, y1, x2, y2, tether) {
    ctx.save();
    ctx.strokeStyle = tether.color || '#ffffff';
    ctx.lineWidth = tether.width || 2.5;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = -dy / dist;
    const ny = dx / dist;

    if (tether.style === 'chain') {
      const links = Math.max(4, Math.floor(dist / 16));
      const ang = Math.atan2(dy, dx);
      for (let i = 0; i < links; i++) {
        const t = (i + 0.5) / links;
        const lx = x1 + dx * t;
        const ly = y1 + dy * t;
        ctx.save();
        ctx.translate(lx, ly);
        ctx.rotate(ang);
        ctx.strokeRect(-6, -3.5, 12, 7);
        ctx.restore();
      }
      ctx.fillStyle = tether.color || '#ffffff';
      ctx.beginPath();
      ctx.arc(x2, y2, 5, 0, Math.PI * 2);
      ctx.fill();
    } else if (tether.style === 'wave') {
      const segs = Math.max(14, Math.floor(dist / 12));
      const phase = performance.now() * 0.012;
      ctx.beginPath();
      for (let s = 0; s <= segs; s++) {
        const t = s / segs;
        const amp = Math.sin(t * Math.PI * 7 - phase) * 9 * Math.sin(t * Math.PI);
        const px = x1 + dx * t + nx * amp;
        const py = y1 + dy * t + ny * amp;
        if (s === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    } else if (tether.style === 'lightning') {
      const segs = Math.max(6, Math.floor(dist / 24));
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      for (let s = 1; s < segs; s++) {
        const t = s / segs;
        const jitter = (Math.random() - 0.5) * 18;
        ctx.lineTo(x1 + dx * t + nx * jitter, y1 + dy * t + ny * jitter);
      }
      ctx.lineTo(x2, y2);
      ctx.stroke();
    } else if (tether.style === 'double') {
      for (const off of [-4, 4]) {
        ctx.beginPath();
        ctx.moveTo(x1 + nx * off, y1 + ny * off);
        ctx.lineTo(x2 + nx * off, y2 + ny * off);
        ctx.stroke();
      }
    } else if (tether.style === 'dotted') {
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawLockReticle(ctx, x, y, nowMs) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((nowMs / 1000) * 1.8);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    const s = 32 + Math.sin(nowMs / 120) * 3;
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(s - 10, -s);
      ctx.lineTo(s, -s);
      ctx.lineTo(s, -s + 10);
      ctx.stroke();
    }
    ctx.restore();
  }

  _renderOverlaysAndBanners(ctx, dt) {
    // Overlays
    for (let i = this.overlays.length - 1; i >= 0; i--) {
      const ov = this.overlays[i];
      ov.life -= dt;
      if (ov.life <= 0) { this.overlays.splice(i, 1); continue; }
      const ratio = Math.max(0, ov.life / ov.maxLife);
      const a = (ov.alpha ?? 0.35) * ratio;

      ctx.save();
      if (ov.type === 'flash') {
        ctx.globalAlpha = a;
        ctx.fillStyle = ov.color || '#ffffff';
        ctx.fillRect(0, 0, this.width, this.height);
      } else if (ov.type === 'border') {
        ctx.globalAlpha = Math.min(1, a * 2);
        ctx.strokeStyle = ov.color || '#ffffff';
        ctx.lineWidth = 10 * ratio;
        ctx.strokeRect(5, 5, this.width - 10, this.height - 10);
      } else if (ov.type === 'scanline') {
        ctx.globalAlpha = a;
        ctx.fillStyle = ov.color || '#ffffff';
        for (let y = 0; y < this.height; y += 6) {
          ctx.fillRect(0, y, this.width, 1);
        }
      } else if (ov.type === 'corners') {
        ctx.globalAlpha = Math.min(1, a * 2.2);
        ctx.strokeStyle = ov.color || '#ffffff';
        ctx.lineWidth = 3;
        const pad = 22 + (1 - ratio) * 18;
        const len = 44;
        const w = this.width;
        const h = this.height;
        ctx.beginPath();
        ctx.moveTo(pad, pad + len); ctx.lineTo(pad, pad); ctx.lineTo(pad + len, pad);
        ctx.moveTo(w - pad - len, pad); ctx.lineTo(w - pad, pad); ctx.lineTo(w - pad, pad + len);
        ctx.moveTo(pad, h - pad - len); ctx.lineTo(pad, h - pad); ctx.lineTo(pad + len, h - pad);
        ctx.moveTo(w - pad - len, h - pad); ctx.lineTo(w - pad, h - pad); ctx.lineTo(w - pad, h - pad - len);
        ctx.stroke();
      } else if (ov.type === 'radial_burst') {
        ctx.globalAlpha = a * 1.4;
        ctx.strokeStyle = ov.color || '#ffffff';
        ctx.lineWidth = 2;
        const cx = this.width / 2;
        const cy = this.height / 2;
        const maxR = Math.hypot(cx, cy);
        for (let k = 0; k < 24; k++) {
          const ang = (Math.PI * 2 * k) / 24;
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(ang) * (maxR * 0.62), cy + Math.sin(ang) * (maxR * 0.62));
          ctx.lineTo(cx + Math.cos(ang) * maxR, cy + Math.sin(ang) * maxR);
          ctx.stroke();
        }
      } else if (ov.type === 'glitch_bars') {
        ctx.globalAlpha = a * 1.6;
        ctx.fillStyle = ov.color || '#ffffff';
        for (let k = 0; k < 7; k++) {
          const gy = Math.random() * this.height;
          const gh = 2 + Math.random() * 10;
          ctx.fillRect(0, gy, this.width, gh);
        }
      } else {
        // Vignette
        const grad = ctx.createRadialGradient(
          this.width / 2, this.height / 2, Math.min(this.width, this.height) * 0.25,
          this.width / 2, this.height / 2, Math.max(this.width, this.height) * 0.72
        );
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, ov.color || '#ffffff');
        ctx.globalAlpha = a;
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, this.width, this.height);
      }
      ctx.restore();
    }

    // Kinetic Banners
    for (let i = this.banners.length - 1; i >= 0; i--) {
      const b = this.banners[i];
      b.life -= dt;
      if (b.life <= 0) { this.banners.splice(i, 1); continue; }
      const prog = 1 - b.life / b.maxLife;
      const fadeIn = Math.min(1, prog * 6);
      const fadeOut = Math.min(1, (1 - prog) * 5);
      const alpha = fadeIn * fadeOut;
      const slideX = (1 - fadeIn) * -40 + (1 - fadeOut) * 40;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(this.width / 2 + slideX, 92 + i * 54);
      ctx.textAlign = 'center';
      ctx.fillStyle = b.color || '#ffffff';
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.fillText(b.title || '', 0, 0);
      if (b.subtitle) {
        ctx.font = '600 11px system-ui, sans-serif';
        ctx.globalAlpha = alpha * 0.75;
        ctx.fillText(b.subtitle, 0, 18);
      }
      ctx.restore();
    }
  }

  _drawProp(ctx, prop) {
    ctx.save();
    ctx.translate(prop.x, prop.y);
    ctx.rotate(prop.angle || 0);
    const s = (prop.scale || 1) * 20;
    if (prop.vfx && this.quality.enableTrailVfx) {
      const loopProg = ((this._nowMs || 0) * 0.0018) % 1;
      drawVfxPreset(ctx, {
        preset: prop.vfx,
        x: 0,
        y: 0,
        angle: 0,
        size: prop.vfxSize || s * 2.2,
        color: prop.color || '#00f0ff',
        color2: prop.color2 || '#ffffff',
        intensity: 0.75,
        seed: 13,
      }, loopProg * 0.7, (this._vfxDetail ?? 1.0) * 0.75);
    }
    ctx.strokeStyle = prop.color || '#ffffff';
    ctx.fillStyle = prop.color || '#ffffff';
    ctx.lineWidth = prop.lineWidth || 2;
    const fillShape = () => {
      if (prop.texture && this.quality.enableTextures) {
        ctx.save();
        ctx.clip();
        fillWithTexture(ctx, prop.texture, s * 1.45, prop.color || '#00f0ff', prop.color2 || '#ff4d6d', this._nowMs);
        ctx.restore();
      } else {
        ctx.fill();
      }
    };

    if (prop.imageUrl) {
      const img = this._getCachedImage(prop.imageUrl);
      if (img.complete && img.naturalWidth > 0) {
        ctx.drawImage(img, -s, -s, s * 2, s * 2);
        ctx.restore();
        return;
      }
    }

    if (prop.shape === 'polygon' && Array.isArray(prop.points) && prop.points.length >= 2) {
      const hasEdges = Array.isArray(prop.edges) && prop.edges.length > 0;
      const hasFilledFaces = Array.isArray(prop.filledFaces) && prop.filledFaces.length > 0;
      if (hasFilledFaces) {
        for (const ff of prop.filledFaces) {
          if (!Array.isArray(ff.indices) || ff.indices.length < 3) continue;
          ctx.save();
          ctx.fillStyle = ff.color || prop.color || '#00f0ff';
          ctx.beginPath();
          ff.indices.forEach((idx, i) => {
            if (!prop.points[idx]) return;
            const [px, py] = prop.points[idx];
            if (i === 0) ctx.moveTo(px * s, py * s);
            else ctx.lineTo(px * s, py * s);
          });
          ctx.closePath();
          fillShape();
          ctx.restore();
        }
      } else if (prop.fill && prop.points.length >= 3) {
        if (hasEdges) {
          let cached = this._facesCache.get(prop.edges);
          if (!cached || cached.points !== prop.points) {
            cached = { points: prop.points, faces: extractClosedFaces(prop.points, prop.edges) };
            this._facesCache.set(prop.edges, cached);
          }
          const faces = cached.faces;
          for (const face of faces) {
            ctx.beginPath();
            face.forEach((idx, i) => {
              const [px, py] = prop.points[idx];
              if (i === 0) ctx.moveTo(px * s, py * s);
              else ctx.lineTo(px * s, py * s);
            });
            ctx.closePath();
            fillShape();
          }
        } else {
          ctx.beginPath();
          prop.points.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px * s, py * s) : ctx.lineTo(px * s, py * s)));
          ctx.closePath();
          fillShape();
        }
      }
      if (prop.strokeColor) ctx.strokeStyle = prop.strokeColor;
      if (hasEdges) {
        ctx.beginPath();
        for (const [a, b] of prop.edges) {
          if (!prop.points[a] || !prop.points[b]) continue;
          ctx.moveTo(prop.points[a][0] * s, prop.points[a][1] * s);
          ctx.lineTo(prop.points[b][0] * s, prop.points[b][1] * s);
        }
        ctx.stroke();
      } else if (prop.points.length >= 3) {
        ctx.beginPath();
        prop.points.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px * s, py * s) : ctx.lineTo(px * s, py * s)));
        ctx.closePath();
        ctx.stroke();
      }
    } else if (prop.shape === 'sawblade' || prop.shape === 'chainsaw') {
      // Detailed serrated sawblade sword: hilt + crossguard + long blade with sharp teeth
      ctx.beginPath();
      ctx.moveTo(-s * 1.1, 0); ctx.lineTo(-s * 0.45, 0);
      ctx.lineWidth = Math.max(3, s * 0.14);
      ctx.stroke();
      ctx.lineWidth = prop.lineWidth || 2;
      ctx.fillRect(-s * 0.5, -s * 0.38, s * 0.14, s * 0.76);
      ctx.beginPath();
      ctx.moveTo(-s * 0.36, -s * 0.16);
      const teeth = 6;
      for (let i = 0; i < teeth; i++) {
        const x0 = -s * 0.36 + (i / teeth) * (s * 1.45);
        const x1 = -s * 0.36 + ((i + 0.5) / teeth) * (s * 1.45);
        const x2 = -s * 0.36 + ((i + 1) / teeth) * (s * 1.45);
        ctx.lineTo(x1, -s * 0.34);
        ctx.lineTo(x2, -s * 0.16);
      }
      ctx.lineTo(s * 1.32, 0);
      ctx.lineTo(s * 1.09, s * 0.16);
      ctx.lineTo(-s * 0.36, s * 0.16);
      ctx.closePath();
      prop.fill !== false ? ctx.fill() : ctx.stroke();
    } else if (prop.shape === 'sword' || prop.shape === 'greatsword' || prop.shape === 'katana' || prop.shape === 'dagger') {
      const len = prop.shape === 'greatsword' ? 1.45 : prop.shape === 'dagger' ? 0.85 : 1.25;
      const bw = prop.shape === 'greatsword' ? 0.2 : prop.shape === 'katana' ? 0.08 : 0.13;
      ctx.beginPath();
      ctx.moveTo(-s * 0.95, 0); ctx.lineTo(-s * 0.4, 0);
      ctx.lineWidth = Math.max(2.5, s * 0.12);
      ctx.stroke();
      ctx.lineWidth = prop.lineWidth || 2;
      ctx.fillRect(-s * 0.44, -s * (bw * 2.4), s * 0.11, s * (bw * 4.8));
      ctx.beginPath();
      ctx.moveTo(-s * 0.33, -s * bw);
      ctx.lineTo(s * (len - 0.25), -s * bw);
      ctx.lineTo(s * len, 0);
      ctx.lineTo(s * (len - 0.25), s * bw);
      ctx.lineTo(-s * 0.33, s * bw);
      ctx.closePath();
      prop.fill !== false ? ctx.fill() : ctx.stroke();
    } else if (prop.shape === 'scythe') {
      ctx.beginPath();
      ctx.moveTo(-s * 1.15, s * 0.08); ctx.lineTo(s * 0.7, -s * 0.05);
      ctx.lineWidth = Math.max(2.5, s * 0.11);
      ctx.stroke();
      ctx.lineWidth = prop.lineWidth || 2;
      ctx.beginPath();
      ctx.moveTo(s * 0.65, -s * 0.06);
      ctx.quadraticCurveTo(s * 1.05, -s * 0.85, -s * 0.15, -s * 0.95);
      ctx.quadraticCurveTo(s * 0.52, -s * 0.62, s * 0.42, -s * 0.04);
      ctx.closePath();
      prop.fill !== false ? ctx.fill() : ctx.stroke();
    } else if (prop.shape === 'spear') {
      ctx.beginPath();
      ctx.moveTo(-s * 1.2, 0); ctx.lineTo(s * 0.8, 0);
      ctx.lineWidth = Math.max(2, s * 0.09);
      ctx.stroke();
      ctx.lineWidth = prop.lineWidth || 2;
      ctx.beginPath();
      ctx.moveTo(s * 0.68, -s * 0.18);
      ctx.lineTo(s * 1.38, 0);
      ctx.lineTo(s * 0.68, s * 0.18);
      ctx.lineTo(s * 0.82, 0);
      ctx.closePath();
      prop.fill !== false ? ctx.fill() : ctx.stroke();
    } else if (prop.shape === 'bow') {
      ctx.beginPath();
      ctx.arc(-s * 0.25, 0, s * 0.9, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.lineWidth = Math.max(2.5, s * 0.12);
      ctx.stroke();
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-s * 0.25 + Math.cos(-Math.PI * 0.42) * s * 0.9, Math.sin(-Math.PI * 0.42) * s * 0.9);
      ctx.lineTo(-s * 0.25 + Math.cos(Math.PI * 0.42) * s * 0.9, Math.sin(Math.PI * 0.42) * s * 0.9);
      ctx.stroke();
    } else if (prop.shape === 'staff') {
      ctx.beginPath();
      ctx.moveTo(-s * 1.1, 0); ctx.lineTo(s * 0.85, 0);
      ctx.lineWidth = Math.max(2.5, s * 0.1);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s * 0.95, 0, s * 0.24, 0, Math.PI * 2);
      prop.fill !== false ? ctx.fill() : ctx.stroke();
    } else if (prop.shape === 'gun') {
      ctx.fillRect(-s * 0.6, -s * 0.14, s * 1.5, s * 0.26);
      ctx.fillRect(-s * 0.45, s * 0.12, s * 0.24, s * 0.34);
      ctx.fillRect(s * 0.9, -s * 0.08, s * 0.35, s * 0.14);
    } else if (prop.shape === 'shield') {
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.78, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.lineWidth = Math.max(4, s * 0.22);
      ctx.stroke();
    } else if (prop.shape === 'shuriken') {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rad = i % 2 === 0 ? s * 0.85 : s * 0.24;
        const a = (i * Math.PI) / 4;
        i === 0 ? ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad) : ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      prop.fill !== false ? ctx.fill() : ctx.stroke();
    } else if (prop.shape === 'hammer') {
      ctx.beginPath();
      ctx.moveTo(-s, 0); ctx.lineTo(s * 0.6, 0);
      ctx.stroke();
      ctx.fillRect(s * 0.4, -s * 0.65, s * 0.55, s * 1.3);
    } else if (prop.shape === 'axe') {
      ctx.beginPath();
      ctx.moveTo(-s, 0); ctx.lineTo(s * 0.7, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 0.3, 0);
      ctx.quadraticCurveTo(s * 0.9, -s * 0.9, s * 0.1, -s * 0.8);
      ctx.closePath();
      ctx.fill();
    } else if (prop.shape === 'square') {
      prop.fill ? ctx.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4) : ctx.strokeRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
    } else if (prop.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.7, 0, Math.PI * 2);
      prop.fill ? ctx.fill() : ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -s); ctx.lineTo(s * 0.7, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.7, 0);
      ctx.closePath();
      prop.fill ? ctx.fill() : ctx.stroke();
    }
    ctx.restore();
  }

  _renderSkillGuide(ctx, className, guide) {
    const panelW = 205;
    const rowH = 22;
    const panelH = 28 + guide.length * rowH + 8;
    const x = this.width - panelW - 14;
    const y = 14;

    ctx.save();
    ctx.fillStyle = 'rgba(7, 7, 9, 0.82)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = 1;
    ctx.fillRect(x, y, panelW, panelH);
    ctx.strokeRect(x, y, panelW, panelH);

    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.fillText(`${className} · CONTROLS`, x + 10, y + 18);

    guide.forEach((item, i) => {
      const ry = y + 38 + i * rowH;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fillRect(x + 10, ry - 12, 46, 16);
      ctx.font = '700 10px Consolas, monospace';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.fillText(String(item.key || '').slice(0, 6), x + 33, ry);

      ctx.font = '500 11px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.textAlign = 'left';
      ctx.fillText(String(item.name || '').slice(0, 18), x + 64, ry);
    });
    ctx.restore();
  }

  _renderHudWidgets(ctx, widgets) {
    const startY = this.height - 34;
    const totalW = widgets.length * 168;
    let x = (this.width - totalW) / 2;

    for (const w of widgets) {
      ctx.save();
      ctx.fillStyle = 'rgba(7, 7, 9, 0.84)';
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.fillRect(x, startY - 26, 156, 36);
      ctx.strokeRect(x, startY - 26, 156, 36);

      ctx.font = '700 10px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.fillText(w.label || w.id, x + 8, startY - 12);

      if (w.text) {
        ctx.textAlign = 'right';
        ctx.fillStyle = w.color || '#ffffff';
        ctx.fillText(w.text, x + 148, startY - 12);
      }

      const ratio = w.max > 0 ? Math.max(0, Math.min(1, w.value / w.max)) : 0;
      if (w.style === 'ring') {
        ctx.beginPath();
        ctx.arc(x + 136, startY - 8, 10, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + 136, startY - 8, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
        ctx.strokeStyle = w.color || '#ffffff';
        ctx.lineWidth = 3;
        ctx.stroke();
      } else if (w.style === 'segmented') {
        const segs = Math.max(2, Math.min(10, w.segments || 5));
        const gap = 3;
        const segW = (140 - gap * (segs - 1)) / segs;
        const filled = Math.round(ratio * segs);
        for (let s = 0; s < segs; s++) {
          ctx.fillStyle = s < filled ? (w.color || '#ffffff') : 'rgba(255, 255, 255, 0.16)';
          ctx.fillRect(x + 8 + s * (segW + gap), startY - 4, segW, 6);
        }
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
        ctx.fillRect(x + 8, startY - 4, 140, 6);
        ctx.fillStyle = w.color || '#ffffff';
        ctx.fillRect(x + 8, startY - 4, 140 * ratio, 6);
      }
      ctx.restore();
      x += 168;
    }
  }

  _drawReticle(ctx, x, y) {
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.moveTo(x - 13, y); ctx.lineTo(x - 4, y);
    ctx.moveTo(x + 4, y); ctx.lineTo(x + 13, y);
    ctx.moveTo(x, y - 13); ctx.lineTo(x, y - 4);
    ctx.moveTo(x, y + 4); ctx.lineTo(x, y + 13);
    ctx.stroke();
    ctx.restore();
  }
}
