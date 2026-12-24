/**
 * Archetypes Modding & Scripting Engine (v1)
 *
 * Allows any custom class to attach a JS script (`scriptCode`) with lifecycle hooks:
 *   onInit(ctx)
 *   onTick(ctx, dt)
 *   onKeyDown(ctx, key)   // 'MouseLeft', 'MouseRight', 'ShiftLeft', 'KeyE', 'KeyG', etc.
 *   onKeyUp(ctx, key)
 *   onHit(ctx, target, info)
 *   onDraw(ctx, g)        // Custom Canvas2D drawing synced to all peers!
 *
 * Compiles safely via Function constructor and caches compiled handlers per classId+hash.
 */

import { showToast } from '../ui/toast.js';

const compiledCache = new Map();

// Blocked browser/network/storage escape patterns for untrusted custom scripts
const UNSAFE_SCRIPT_PATTERNS = [
  { re: /\b(?:window|globalThis|self|top|parent)\b/, label: 'window/global 접근' },
  { re: /\bdocument\b/, label: 'DOM(document) 접근' },
  { re: /\b(?:localStorage|sessionStorage|indexedDB|caches)\b/, label: '브라우저 저장소 접근' },
  { re: /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/, label: '외부 네트워크 요청' },
  { re: /\b(?:eval|Function)\s*\(/, label: '동적 코드 실행(eval/Function)' },
  { re: /\bimport\s*\(/, label: '동적 모듈 import' },
  { re: /\b(?:navigator|location|history)\b/, label: '브라우저 정보/이동 접근' },
  { re: /\b__proto__\b|constructor\s*\.\s*constructor/, label: '프로토타입 탈출 시도' },
];

export function auditScriptSafety(scriptCode) {
  if (!scriptCode || typeof scriptCode !== 'string') return null;
  // Strip line & block comments before scanning
  const cleaned = scriptCode
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  for (const rule of UNSAFE_SCRIPT_PATTERNS) {
    if (rule.re.test(cleaned)) {
      return `보안 차단: 허용되지 않은 구문이 감지되었습니다 (${rule.label}).`;
    }
  }
  return null;
}

export function compileClassScript(classId, scriptCode) {
  if (!scriptCode || !scriptCode.trim()) return null;
  const cached = compiledCache.get(classId);
  if (cached && cached.code === scriptCode) return cached.mod;

  const securityErr = auditScriptSafety(scriptCode);
  if (securityErr) {
    console.warn(`[Archetypes Security Guard in ${classId}]`, securityErr);
    showToast(`${classId}: ${securityErr}`, 'error', 4000);
    compiledCache.set(classId, { code: scriptCode, mod: null });
    return null;
  }

  try {
    // Support `export default { ... }`, `export default{...}`, bare `{ ... }`, or `return { ... }`
    let body = scriptCode.trim();
    const stripped = body.replace(/^(\s*\/\/[^\n]*\n|\s*\/\*[\s\S]*?\*\/\s*)*/, '');
    if (/export\s+default/.test(body)) {
      body = body.replace(/export\s+default\s*/, 'return ');
    } else if (stripped.startsWith('{')) {
      body = `return (${stripped});`;
    } else if (!/^\s*return\b/.test(stripped)) {
      body = `return (${body});`;
    }
    const factory = new Function(body);
    const mod = factory();
    if (mod && typeof mod === 'object') {
      compiledCache.set(classId, { code: scriptCode, mod });
      return mod;
    }
  } catch (err) {
    console.warn(`[Archetypes Script Error in ${classId}]`, err);
  }
  return null;
}

class ScriptContext {
  constructor(opts) {
    const player = opts.player;
    if (!player.scriptState) player.scriptState = {};
    if (!player.cooldowns) player.cooldowns = {};
    if (!player.tethers) player.tethers = [];
    if (!player.statuses) player.statuses = [];
    if (!player.props) player.props = [];
    if (!player.hudWidgets) player.hudWidgets = [];

    this.me = player;
    this.state = player.scriptState;
    this.arena = { width: opts.arenaW, height: opts.arenaH };
    this.mouse = {
      x: player.x + Math.cos(player.aimAngle) * 260,
      y: player.y + Math.sin(player.aimAngle) * 260,
    };

    this._input = opts.input;
    this._playersMap = opts.playersMap;
    this._projectiles = opts.projectiles;
    this._walls = opts.walls;
    this._zones = opts.zones;
    this._effectsOut = opts.effectsOut;
    this._hitsOut = opts.hitsOut;
    this._nextProjIdFn = opts.nextProjIdFn;
    this._arenaW = opts.arenaW;
    this._arenaH = opts.arenaH;
    this._applyDamageFn = opts.applyDamageFn;
  }

  _resolveTarget(t) {
    if (!t) return null;
    if (typeof t === 'string') return this._playersMap.get(t) || null;
    if (typeof t === 'object' && t.id) return this._playersMap.get(t.id) || t;
    return null;
  }

  isKeyDown(key) {
    const input = this._input;
    if (key === 'MouseLeft') return Boolean(input?.firePrimary);
    if (key === 'MouseRight') return Boolean(input?.fireSecondary);
    return Array.isArray(input?.heldKeys) && input.heldKeys.includes(key);
  }

  isReady(name) {
    return (this.me.cooldowns[name] || 0) <= 0;
  }

  cooldown(name, seconds) {
    this.me.cooldowns[name] = Math.max(0, seconds);
  }

  getCooldown(name) {
    return Math.max(0, this.me.cooldowns[name] || 0);
  }

  getEnemies(maxRange = 2000) {
    const player = this.me;
    const maxSq = maxRange * maxRange;
    const list = [];
    for (const t of this._playersMap.values()) {
      if (t.id === player.id || t.respawnTimer > 0) continue;
      if (t.team === player.team && !t.isDummy) continue;
      const dx = t.x - player.x;
      const dy = t.y - player.y;
      if (dx * dx + dy * dy <= maxSq) list.push(t);
    }
    return list;
  }

  getAllies(maxRange = 2000) {
    const player = this.me;
    const maxSq = maxRange * maxRange;
    const list = [];
    for (const t of this._playersMap.values()) {
      if (t.id === player.id || t.respawnTimer > 0) continue;
      if (t.team !== player.team || t.isDummy) continue;
      const dx = t.x - player.x;
      const dy = t.y - player.y;
      if (dx * dx + dy * dy <= maxSq) list.push(t);
    }
    return list;
  }

  findTargets({ maxRange = 800, fov = Math.PI * 2, team = 'enemy', sort = 'dist' } = {}) {
    const player = this.me;
    const list = [];
    for (const t of this._playersMap.values()) {
      if (t.id === player.id) continue;
      const isAlly = t.team === player.team && !t.isDummy;
      if (team === 'enemy' && isAlly) continue;
      if (team === 'ally' && !isAlly) continue;
      const dx = t.x - player.x;
      const dy = t.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRange) continue;
      let diff = Math.atan2(dy, dx) - player.aimAngle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      if (Math.abs(diff) > fov / 2) continue;
      list.push({ t, dist, diff: Math.abs(diff), hpRatio: t.hp / Math.max(1, t.maxHp) });
    }
    if (sort === 'lowestHp') list.sort((a, b) => a.hpRatio - b.hpRatio);
    else if (sort === 'aim') list.sort((a, b) => a.diff - b.diff);
    else list.sort((a, b) => a.dist - b.dist);
    return list.map((item) => item.t);
  }

  findNearestTarget(maxRange = 600, nearAim = true) {
    const player = this.me;
    let best = null;
    let bestScore = Infinity;

    for (const t of this._playersMap.values()) {
      if (t.id === player.id) continue;
      if (t.team === player.team && !t.isDummy) continue;
      const dx = t.x - player.x;
      const dy = t.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist > maxRange) continue;

      if (nearAim) {
        const ang = Math.atan2(dy, dx);
        let diff = ang - player.aimAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const score = Math.abs(diff) * 420 + dist * 0.35;
        if (score < bestScore) { bestScore = score; best = t; }
      } else if (dist < bestScore) {
        bestScore = dist;
        best = t;
      }
    }
    return best;
  }

  getTargetById(id) {
    return this._playersMap.get(id) || null;
  }

  setLockTarget(targetOrId) {
    const t = this._resolveTarget(targetOrId);
    this.me.lockTargetId = t ? t.id : null;
  }

  addTether({ id = 'main', x, y, targetId = null, style = 'chain', color = '#ffffff', width = 3 }) {
    const list = this.me.tethers;
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        list[i].x = x; list[i].y = y; list[i].targetId = targetId;
        list[i].style = style; list[i].color = color; list[i].width = width;
        return;
      }
    }
    list.push({ id, x, y, targetId, style, color, width });
  }

  getTether(id = 'main') {
    return this.me.tethers.find((t) => t.id === id) || null;
  }

  removeTether(id = 'main') {
    const list = this.me.tethers;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].id === id) list.splice(i, 1);
    }
  }

  pullSelfTo(x, y, speed = 1100) {
    const player = this.me;
    const dx = x - player.x;
    const dy = y - player.y;
    const d = Math.hypot(dx, dy) || 1;
    player.vx = (dx / d) * speed;
    player.vy = (dy / d) * speed;
  }

  teleport(x, y, color = '#ffffff') {
    const player = this.me;
    const ox = player.x;
    const oy = player.y;
    player.x = Math.max(24, Math.min(this._arenaW - 24, x));
    player.y = Math.max(24, Math.min(this._arenaH - 24, y));
    this._effectsOut.push({ kind: 'beam', x1: ox, y1: oy, x2: player.x, y2: player.y, style: 'dotted', color, width: 3, life: 0.22 });
    this._effectsOut.push({ kind: 'ring', x: player.x, y: player.y, maxRadius: 48, color, life: 0.25 });
  }

  heal(targetId, amount, color = '#44ff99') {
    const t = this._resolveTarget(targetId);
    if (!t) return;
    t.hp = Math.min(t.maxHp, t.hp + Math.max(0, amount));
    this._effectsOut.push({ kind: 'text', x: t.x, y: t.y - 24, text: `+${Math.round(amount)}`, color, life: 0.65 });
  }

  aoeDamage(x, y, radius, amount, opts = {}) {
    const player = this.me;
    if (x && typeof x === 'object') {
      const o = x;
      x = o.x ?? player.x;
      y = o.y ?? player.y;
      radius = o.radius ?? o.size ?? 100;
      amount = o.damage ?? o.amount ?? 20;
      opts = o;
    }
    const { knockback = 180, pull = false, color = '#ffffff', status = null } = opts || {};
    this._effectsOut.push({ kind: 'ring', x, y, maxRadius: radius, color, life: 0.28 });
    const rMax = radius + 20;
    const rMaxSq = rMax * rMax;
    for (const t of this._playersMap.values()) {
      if (t.id === player.id || t.respawnTimer > 0) continue;
      if (t.team === player.team && !t.isDummy) continue;
      const dx = t.x - x;
      const dy = t.y - y;
      const dSq = dx * dx + dy * dy;
      if (dSq <= rMaxSq) {
        const d = Math.sqrt(dSq) || 1;
        const dir = pull ? -1 : 1;
        this._applyDamageFn(player, t, amount, t.x, t.y, (dx / d) * dir, (dy / d) * dir, knockback, this._arenaW, this._arenaH, this._hitsOut, false, color);
        if (status) this.applyStatus(t.id, status);
      }
    }
  }

  ring(x, y, maxRadius = 60, color = '#ffffff', life = 0.28) {
    this._effectsOut.push({ kind: 'ring', x, y, maxRadius, color, life });
  }

  spark(x, y, color = '#ffffff', count = 10) {
    this._effectsOut.push({ kind: 'spark', x, y, color, count, life: 0.05 });
  }

  floatText(x, y, text, color = '#ffffff', life = 0.7) {
    this._effectsOut.push({ kind: 'text', x, y, text: String(text), color, life });
  }

  overlay({ type = 'vignette', color = '#ffffff', alpha = 0.35, duration = 0.5 } = {}) {
    this._effectsOut.push({ kind: 'overlay', type, color, alpha, duration, life: duration });
  }

  cameraZoom(scale = 1.12, duration = 0.45) {
    this._effectsOut.push({ kind: 'cam_zoom', scale, duration, life: 0.05 });
  }

  cameraKick(angle, strength = 18) {
    const a = angle ?? (this.me.aimAngle + Math.PI);
    this._effectsOut.push({ kind: 'cam_kick', dx: Math.cos(a) * strength, dy: Math.sin(a) * strength, life: 0.05 });
  }

  spawnVisual({
    shape = 'diamond',
    points = null,
    x,
    y,
    targetX = null,
    targetY = null,
    size = 18,
    endSize = 64,
    angle = 0,
    spin = 0,
    color = '#ffffff',
    fill = false,
    lineWidth = 2,
    duration = 0.45,
    text = '',
  } = {}) {
    const sx = x ?? this.me.x;
    const sy = y ?? this.me.y;
    this._effectsOut.push({
      kind: 'visual',
      shape,
      points,
      x: sx,
      y: sy,
      targetX: targetX ?? sx,
      targetY: targetY ?? sy,
      size,
      endSize,
      angle,
      spin,
      color,
      fill: Boolean(fill),
      lineWidth,
      duration,
      life: duration,
      text,
    });
  }

  banner({ title = '', subtitle = '', color = '#ffffff', duration = 1.4 } = {}) {
    this._effectsOut.push({ kind: 'banner', title: String(title), subtitle: String(subtitle), color, duration, life: 0.05 });
  }

  setHudWidget({ id = 'main', label = '', value = 0, max = 100, text = '', color = '#ffffff', style = 'bar', segments = 5 } = {}) {
    const list = this.me.hudWidgets;
    const lbl = String(label);
    const txt = String(text);
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        const w = list[i];
        w.label = lbl; w.value = value; w.max = max;
        w.text = txt; w.color = color; w.style = style; w.segments = segments;
        return;
      }
    }
    list.push({ id, label: lbl, value, max, text: txt, color, style, segments });
  }

  removeHudWidget(id = 'main') {
    const list = this.me.hudWidgets;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].id === id) list.splice(i, 1);
    }
  }

  spawnProp({ id = 'prop1', x, y, angle = 0, scale = 1, shape = 'diamond', points = null, edges = null, imageUrl = null, color = '#ffffff', fill = false, lineWidth = 2 } = {}) {
    const list = this.me.props;
    const px = x ?? this.me.x;
    const py = y ?? this.me.y;
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        Object.assign(list[i], { x: px, y: py, angle, scale, shape, points, edges, imageUrl, color, fill: Boolean(fill), lineWidth });
        return;
      }
    }
    list.push({ id, x: px, y: py, angle, scale, shape, points, edges, imageUrl, color, fill: Boolean(fill), lineWidth });
  }

  updateProp(id, patch = {}) {
    const list = this.me.props;
    for (let i = 0; i < list.length; i++) {
      if (list[i].id === id) {
        Object.assign(list[i], patch);
        return;
      }
    }
  }

  removeProp(id) {
    const list = this.me.props;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].id === id) list.splice(i, 1);
    }
  }

  spawnWall({ id = `w-${Date.now()}`, x, y, w = 80, h = 80, color = '#ffffff', duration = 5.0 } = {}) {
    const walls = this._walls;
    if (!Array.isArray(walls)) return;
    const idx = walls.findIndex((wall) => wall.id === id);
    const entry = { id, ownerId: this.me.id, x, y, w, h, color, life: duration };
    if (idx >= 0) walls[idx] = entry;
    else walls.push(entry);
  }

  removeWall(id) {
    const walls = this._walls;
    if (!Array.isArray(walls)) return;
    const idx = walls.findIndex((wall) => wall.id === id);
    if (idx >= 0) walls.splice(idx, 1);
  }

  moveTarget(targetId, vx, vy) {
    const t = this._resolveTarget(targetId);
    if (!t) return;
    t.vx = vx;
    t.vy = vy;
  }

  pullTargetTo(targetId, x, y, speed = 900) {
    const t = this._resolveTarget(targetId);
    if (!t) return;
    const dx = x - t.x;
    const dy = y - t.y;
    const d = Math.hypot(dx, dy) || 1;
    t.vx = (dx / d) * speed;
    t.vy = (dy / d) * speed;
  }

  teleportTarget(targetId, x, y, color = '#ffffff') {
    const t = this._resolveTarget(targetId);
    if (!t) return;
    const ox = t.x;
    const oy = t.y;
    t.x = Math.max(24, Math.min(this._arenaW - 24, x));
    t.y = Math.max(24, Math.min(this._arenaH - 24, y));
    this._effectsOut.push({ kind: 'beam', x1: ox, y1: oy, x2: t.x, y2: t.y, style: 'dotted', color, width: 3, life: 0.22 });
  }

  dash(angle = null, speed = 960, duration = 0.16, { invuln = false } = {}) {
    const player = this.me;
    const a = typeof angle === 'number' && Number.isFinite(angle)
      ? angle
      : (Math.hypot(player.vx || 0, player.vy || 0) > 25 ? Math.atan2(player.vy, player.vx) : player.aimAngle);
    player.dashDirX = Math.cos(a);
    player.dashDirY = Math.sin(a);
    player.dashTimer = duration;
    player.vx = player.dashDirX * speed;
    player.vy = player.dashDirY * speed;
    if (invuln) this.applyStatus(player.id, { type: 'invuln', duration });
    return a;
  }

  clearStatus(targetId = null, type = null) {
    const t = this._playersMap.get(targetId ?? this.me.id);
    if (!t || !Array.isArray(t.statuses)) return;
    if (type) {
      for (let i = t.statuses.length - 1; i >= 0; i--) {
        if (t.statuses[i].type === type) t.statuses.splice(i, 1);
      }
    } else {
      for (let i = t.statuses.length - 1; i >= 0; i--) {
        const tp = t.statuses[i].type;
        if (tp === 'root' || tp === 'slow' || tp === 'stun' || tp === 'silence') t.statuses.splice(i, 1);
      }
    }
  }

  spawnZone({
    id = `z-${Date.now()}`,
    x,
    y,
    radius = 120,
    duration = 4.0,
    tickInterval = 0.35,
    damage = 0,
    heal = 0,
    pull = 0,
    knockback = 0,
    status = null,
    color = '#ffffff',
  } = {}) {
    const zones = this._zones;
    if (!Array.isArray(zones)) return;
    const entry = {
      id, ownerId: this.me.id, team: this.me.team,
      x: x ?? this.me.x, y: y ?? this.me.y, radius, life: duration, maxLife: duration,
      tickInterval: Math.max(0.08, tickInterval), tickTimer: 0,
      damage, heal, pull, knockback, status, color,
    };
    const idx = zones.findIndex((z) => z.id === id);
    if (idx >= 0) zones[idx] = entry;
    else zones.push(entry);
  }

  getMyProjectiles(tag = null) {
    return this._projectiles.filter((p) => p.ownerId === this.me.id && (!tag || p.tag === tag));
  }

  detonateProjectiles(tag = null, radius = 90, damage = 24, color = '#ffffff') {
    const projectiles = this._projectiles;
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      if (p.ownerId === this.me.id && (!tag || p.tag === tag)) {
        this.aoeDamage(p.x, p.y, radius, damage, { color });
        projectiles.splice(i, 1);
      }
    }
  }

  getMoveAngle() {
    const player = this.me;
    if (Math.hypot(player.vx || 0, player.vy || 0) > 25) {
      return Math.atan2(player.vy, player.vx);
    }
    return player.aimAngle;
  }

  setPlayerScale(scale = 1.0) {
    this.me.scaleOverride = Math.max(0.35, Math.min(3.5, Number(scale) || 1.0));
  }

  setTargetScale(targetId, scale = 1.0) {
    const t = this._resolveTarget(targetId);
    if (t) t.scaleOverride = Math.max(0.35, Math.min(3.5, Number(scale) || 1.0));
  }

  setPlayerSpeed(speed = 0) {
    this.me.speedOverride = Math.max(0, Number(speed) || 0);
  }

  setPlayerAppearance({ bodyColor, accentColor, texture } = {}) {
    if (bodyColor !== undefined) this.me.colorOverrideBody = bodyColor || null;
    if (accentColor !== undefined) this.me.colorOverrideAccent = accentColor || null;
    if (texture !== undefined) this.me.textureOverride = texture || null;
  }

  swapPositions(targetId) {
    const t = this._resolveTarget(targetId);
    if (!t) return;
    const tx = t.x, ty = t.y;
    t.x = this.me.x; t.y = this.me.y;
    this.me.x = tx; this.me.y = ty;
  }

  moveWall(id, x, y) {
    if (!Array.isArray(this._walls)) return;
    const w = this._walls.find((item) => item.id === id);
    if (w) { w.x = x; w.y = y; }
  }

  moveZone(id, x, y) {
    if (!Array.isArray(this._zones)) return;
    const z = this._zones.find((item) => item.id === id);
    if (z) { z.x = x; z.y = y; }
  }

  moveProjectiles(tag, fn) {
    if (typeof fn !== 'function') return;
    for (const p of this._projectiles) {
      if (p.ownerId === this.me.id && (!tag || p.tag === tag)) {
        try { fn(p); } catch (_) {}
      }
    }
  }

  debugText(text) {
    this.me.debugText = String(text ?? '');
  }

  playSound({ type = 'hit', soundId = null, freq = 440, freqEnd = null, notes = null, duration = 0.14, volume = 0.2, pitch = 1 } = {}) {
    this._effectsOut.push({ kind: 'sound', type, soundId, freq, freqEnd, notes, duration, volume, pitch, life: 0.05 });
  }

  applyStatus(targetId, { type, duration = 2.0, value = 1.0 }) {
    const t = this._resolveTarget(targetId);
    if (!t) return;
    if (!t.statuses) t.statuses = [];
    for (let i = 0; i < t.statuses.length; i++) {
      if (t.statuses[i].type === type) {
        t.statuses[i].duration = duration;
        t.statuses[i].maxDuration = duration;
        t.statuses[i].value = value;
        return;
      }
    }
    t.statuses.push({ type, duration, maxDuration: duration, value });
  }

  spawnProjectile(opts = {}) {
    if (this._projectiles.length >= 260) return;
    const player = this.me;
    const hasVel = typeof opts.vx === 'number' && typeof opts.vy === 'number';
    const angle = hasVel ? Math.atan2(opts.vy, opts.vx) : (opts.angle ?? player.aimAngle);
    const speed = hasVel ? Math.hypot(opts.vx, opts.vy) : (opts.speed ?? 1000);
    const vx = hasVel ? opts.vx : Math.cos(angle) * speed;
    const vy = hasVel ? opts.vy : Math.sin(angle) * speed;
    const radius = opts.radius ?? 6;
    const life = opts.life ?? 1.2;
    const damage = opts.damage ?? 18;
    this._projectiles.push({
      id: this._nextProjIdFn(),
      ownerId: player.id,
      classId: player.classId,
      team: player.team,
      tag: opts.tag || null,
      behavior: opts.behavior || 'projectile',
      x: opts.x ?? (player.x + Math.cos(angle) * 28),
      y: opts.y ?? (player.y + Math.sin(angle) * 28),
      vx,
      vy,
      baseAngle: angle,
      speed,
      age: 0,
      maxLife: life,
      radius,
      damage,
      knockback: opts.knockback ?? 140,
      pierce: Boolean(opts.pierce),
      texture: opts.texture || null,
      color2: opts.color2 || null,
      trailVfx: opts.trailVfx || null,
      trailSize: opts.trailSize || null,
      points: Array.isArray(opts.points) ? opts.points : null,
      spin: typeof opts.spin === 'number' ? opts.spin : 0,
      bouncesLeft: opts.behavior === 'bounce' ? (opts.bounces ?? 3) : 0,
      color: opts.color || '#ffffff',
      hitIds: [],
      life,
    });
  }

  beam({ x1, y1, x2, y2, style = 'lightning', color = '#ffffff', width = 3, life = 0.22 }) {
    this._effectsOut.push({ kind: 'beam', x1, y1, x2, y2, style, color, width, life });
  }

  slash({ x, y, angle, radius = null, size = null, scale = 1, color = '#ffffff', life = 0.22 }) {
    const r = (Number(radius) || Number(size) || 100) * (Number(scale) || 1);
    this._effectsOut.push({ kind: 'slash', x: x ?? this.me.x, y: y ?? this.me.y, angle: angle ?? this.me.aimAngle, radius: r, color, life });
  }

  spawnFlipbook({ x, y, angle, size = 150, frames = [], duration = 0.28 }) {
    if (!Array.isArray(frames) || frames.length === 0) return;
    this._effectsOut.push({ kind: 'flipbook', x: x ?? this.me.x, y: y ?? this.me.y, angle: angle ?? this.me.aimAngle, size, frames, life: duration });
  }

  spawnVfx({
    preset = 'nova_burst',
    layers = null,
    x,
    y,
    angle,
    size = null,
    radius = null,
    scale = 1.0,
    scaleX = 1.0,
    scaleY = 1.0,
    color = '#00f0ff',
    color2 = '#ffffff',
    duration = 0.48,
    life = null,
    delay = 0,
    intensity = 1.2,
  } = {}) {
    const nSize = Number(size);
    const nRad = Number(radius);
    const nScale = Number(scale);
    const baseSize = (Number.isFinite(nSize) && nSize > 0) ? nSize : ((Number.isFinite(nRad) && nRad > 0) ? nRad : 155);
    const finalSize = baseSize * (Number.isFinite(nScale) && nScale > 0 ? nScale : 1.0);
    const finalLife = Number.isFinite(Number(life)) && Number(life) > 0 ? Number(life) : (Number(duration) || 0.48);
    const cleanLayers = Array.isArray(layers) && layers.length > 0 ? layers.slice(0, 14) : null;
    this._effectsOut.push({
      kind: 'vfx',
      preset: cleanLayers ? 'custom' : preset,
      layers: cleanLayers,
      x: x ?? this.me.x,
      y: y ?? this.me.y,
      angle: angle ?? this.me.aimAngle,
      size: Math.max(16, finalSize),
      scaleX: Number.isFinite(Number(scaleX)) && Number(scaleX) !== 0 ? Number(scaleX) : 1.0,
      scaleY: Number.isFinite(Number(scaleY)) && Number(scaleY) !== 0 ? Number(scaleY) : 1.0,
      color,
      color2,
      life: Math.max(0.05, finalLife),
      delay: Math.max(0, Number(delay) || 0),
      intensity: Number(intensity) || 1.2,
      seed: Math.random() * 1000,
    });
  }

  setUi(elements = []) {
    if (!Array.isArray(elements)) return;
    this.me._customUi = elements.slice(0, 12).map((el, idx) => ({
      id: String(el?.id || `ui_${idx}`).slice(0, 32),
      type: ['button', 'bar', 'badge', 'panel'].includes(el?.type) ? el.type : 'button',
      label: String(el?.label ?? '').slice(0, 36),
      sub: String(el?.sub ?? '').slice(0, 20),
      x: Number.isFinite(Number(el?.x)) ? Math.max(4, Math.min(96, Number(el.x))) : null,
      y: Number.isFinite(Number(el?.y)) ? Math.max(6, Math.min(94, Number(el.y))) : null,
      w: Number.isFinite(Number(el?.w)) ? Math.max(48, Math.min(340, Number(el.w))) : null,
      h: Number.isFinite(Number(el?.h)) ? Math.max(24, Math.min(180, Number(el.h))) : null,
      value: Number.isFinite(Number(el?.value)) ? Number(el.value) : 0,
      max: Number.isFinite(Number(el?.max)) && Number(el.max) > 0 ? Number(el.max) : 100,
      active: Boolean(el?.active),
      disabled: Boolean(el?.disabled),
    }));
  }

  clearUi() {
    this.me._customUi = [];
  }

  trauma(amount = 0.25) {
    this._effectsOut.push({ kind: 'trauma', amount, life: 0.05 });
  }

  hitstop(seconds = 0.04) {
    this._effectsOut.push({ kind: 'hitstop', seconds, life: 0.05 });
  }

  damage(targetId, amount, { knockback = 120, crit = false, color = '#ffffff' } = {}) {
    const t = this._resolveTarget(targetId);
    if (!t) return;
    const dx = t.x - this.me.x;
    const dy = t.y - this.me.y;
    const d = Math.hypot(dx, dy) || 1;
    this._applyDamageFn(this.me, t, amount, t.x, t.y, dx / d, dy / d, knockback, this._arenaW, this._arenaH, this._hitsOut, crit, color);
  }
}

/**
 * Create the runtime `ctx` API passed into script hooks on Host simulation.
 * Uses prototype methods (zero closure allocations per tick!).
 */
export function createScriptContext(opts) {
  return new ScriptContext(opts);
}

/**
 * Ready-to-use showcase script: CHAIN HUNTER (Shift Lock-On + Trauma Shot + Grapple Chain + E Root + G Buff)
 */
export const CHAIN_HUNTER_SCRIPT = `export default {
  onInit(ctx) {
    ctx.state.lockOn = false;
  },
  onKeyDown(ctx, key) {
    // Shift: Lock-on to nearest target near aim
    if (key === 'ShiftLeft' || key === 'ShiftRight') {
      const t = ctx.findNearestTarget(700, true);
      ctx.setLockTarget(t ? t.id : null);
    }
    // Left Click: High-impact shot with camera trauma
    if (key === 'MouseLeft' && ctx.isReady('shot')) {
      ctx.cooldown('shot', 0.22);
      const dmgBuff = (ctx.me.statuses || []).some(s => s.type === 'buff_dmg') ? 1.5 : 1;
      ctx.spawnProjectile({
        speed: 1250,
        damage: 22 * dmgBuff,
        radius: 6,
        knockback: 180,
        color: '#ffffff',
      });
      ctx.trauma(0.22);
    }
    // Right Click: 1st press fires & anchors chain; 2nd press pulls you swiftly!
    if (key === 'MouseRight') {
      const existing = ctx.getTether('grapple');
      if (!existing && ctx.isReady('grapple')) {
        const range = 420;
        const target = ctx.findNearestTarget(range, true);
        const gx = target ? target.x : Math.max(20, Math.min(ctx.arena.width - 20, ctx.me.x + Math.cos(ctx.me.aimAngle) * range));
        const gy = target ? target.y : Math.max(20, Math.min(ctx.arena.height - 20, ctx.me.y + Math.sin(ctx.me.aimAngle) * range));
        ctx.addTether({ id: 'grapple', x: gx, y: gy, targetId: target ? target.id : null, style: 'chain', color: '#ffffff', width: 3 });
        ctx.trauma(0.14);
      } else if (existing) {
        const t = existing.targetId ? ctx.getTargetById(existing.targetId) : null;
        const tx = t ? t.x : existing.x;
        const ty = t ? t.y : existing.y;
        ctx.pullSelfTo(tx, ty, 1180);
        ctx.removeTether('grapple');
        ctx.cooldown('grapple', 1.6);
        ctx.trauma(0.2);
      }
    }
    // E: Root (속박) locked or nearest enemy with lightning tether
    if (key === 'KeyE' && ctx.isReady('root')) {
      const t = (ctx.me.lockTargetId && ctx.getTargetById(ctx.me.lockTargetId)) || ctx.findNearestTarget(520, true);
      if (t) {
        ctx.cooldown('root', 4.0);
        ctx.applyStatus(t.id, { type: 'root', duration: 2.0 });
        ctx.damage(t.id, 15, { knockback: 0 });
        ctx.beam({ x1: ctx.me.x, y1: ctx.me.y, x2: t.x, y2: t.y, style: 'lightning', width: 4, life: 0.35 });
        ctx.hitstop(0.04);
      }
    }
    // G: Overdrive Buff (Haste + 1.5x Damage for 4s)
    if (key === 'KeyG' && ctx.isReady('buff')) {
      ctx.cooldown('buff', 6.0);
      ctx.applyStatus(ctx.me.id, { type: 'haste', duration: 4.0, value: 1.4 });
      ctx.applyStatus(ctx.me.id, { type: 'buff_dmg', duration: 4.0, value: 1.5 });
      ctx.trauma(0.18);
    }
  },
  onKeyUp(ctx, key) {
    if (key === 'ShiftLeft' || key === 'ShiftRight') {
      ctx.setLockTarget(null);
    }
  },
  onTick(ctx, dt) {
    // Auto-aim toward locked target while Shift is held
    if (ctx.me.lockTargetId) {
      const t = ctx.getTargetById(ctx.me.lockTargetId);
      if (t) {
        ctx.me.aimAngle = Math.atan2(t.y - ctx.me.y, t.x - ctx.me.x);
      } else {
        ctx.setLockTarget(null);
      }
    }
  },
};`;

/**
 * Copyable AI Prompt + Full Archetypes SDK Reference for players using AI to create classes.
 */
export const AI_MODDING_GUIDE = `# ARCHETYPES 커스텀 클래스 제작 가이드 (AI용 프롬프트)

아래 규칙에 맞춰 Archetypes 2D 멀티플레이어 게임의 커스텀 클래스 JavaScript 파일을 작성해 주세요.
결과물은 \`export default { ... };\` 형식의 순수 JS 파일로 작성하면 게임에 바로 불러오거나 [클래스 제작 -> 스크립트 스튜디오]에 붙여넣어 즉시 실행됩니다.

## 클래스 메타데이터 (파일에 직접 포함하세요!)
\`\`\`js
export default {
  name: '클래스 한글 이름',
  engName: 'ENGLISH NAME',
  roleTag: 'ASSASSIN', // STRIKER, VANGUARD, SUPPORT 등
  summary: '카드에 표시될 한 줄 요약',
  description: '카드 클릭 시 열리는 상세 설명',
  visuals: {
    playerShape: 'diamond', // circle|square|triangle|diamond|hexagon|star|ring|cross
    colorOverride: true,
    bodyColor: '#111111',
    accentColor: '#22ff88',
    primaryColor: '#22ff88',
    secondaryColor: '#66ffaa',
  },
  // 라이프사이클 훅...
};
\`\`\`

## 사용 가능한 라이프사이클 훅
- \`onInit(ctx)\`: 매치 시작 시 1회 실행 (\`ctx.state\`에 커스텀 변수 저장)
- \`onTick(ctx, dt)\`: 매 60Hz 틱마다 실행
- \`onKeyDown(ctx, key)\` / \`onKeyUp(ctx, key)\`: 모든 키/마우스 지원
  - 예: \`'MouseLeft'\`, \`'MouseRight'\`, \`'ShiftLeft'\`, \`'Space'\`, \`'KeyQ'\`, \`'KeyE'\`, \`'KeyR'\`, \`'KeyF'\`, \`'KeyG'\`, \`'KeyC'\`, \`'KeyX'\`, \`'KeyZ'\`, \`'Digit1'\`~\`'Digit5'\`
- \`onHit(ctx, target, info)\`: 내 공격이 적에게 적중했을 때 자동 호출 (\`info: { damage, crit, x, y }\`)
- \`onTakeDamage(ctx, attacker, info)\`: 내가 피해를 입었을 때 자동 호출 (반격/패링/분노 패시브 구현)
- \`onKill(ctx, victim, info)\`: 적을 처치했을 때 자동 호출 (쿨타임 초기화/처치 버프/폭발 구현)
- \`onDeath(ctx, killer, info)\`: 내가 사망했을 때 자동 호출 (커스텀 사망 이펙트·자폭·유언 연출 구현, 생략 시 기본 사망 이펙트 재생)

## ctx API 전체 레퍼런스
- \`ctx.me\`: 내 플레이어 (\`id, x, y, vx, vy, aimAngle, hp, maxHp, lockTargetId, statuses\`)
- \`ctx.state\`: 클래스 전용 자유 상태 객체 / \`ctx.arena\`: \`{ width, height }\`
- \`ctx.isKeyDown(key)\`: 현재 키를 누르고 있는지 확인 (차징 스킬용)
- \`ctx.isReady(name)\` / \`ctx.cooldown(name, sec)\` / \`ctx.getCooldown(name)\`: 스킬 쿨타임 관리
- \`ctx.findNearestTarget(maxRange, nearAim)\`: 가장 가까운 적 (nearAim=true면 에임 근처 우선)
- \`ctx.getEnemies(maxRange)\` / \`ctx.getAllies(maxRange)\` / \`ctx.getTargetById(id)\`
- \`ctx.setLockTarget(targetId)\`: 대상에게 회전 표적(Lock-On) UI 표시
- \`ctx.addTether({ id, x, y, targetId, style: 'chain'|'wave'|'lightning'|'straight'|'double'|'dotted', color, width })\`
- \`ctx.getTether(id)\` / \`ctx.removeTether(id)\`
- \`ctx.pullSelfTo(x, y, speed)\` / \`ctx.teleport(x, y, color)\`: 그래플 이동 & 순간이동(점멸)
- \`ctx.applyStatus(targetId, { type: 'root'|'slow'|'haste'|'buff_dmg'|'shield', duration, value })\`: 속박·둔화·가속·공격력 버프
- \`ctx.spawnProjectile({ angle, speed, damage, radius, life, knockback, pierce, behavior: 'projectile'|'homing'|'boomerang'|'bounce'|'wave'|'mine'|'orbit', color })\`
- \`ctx.beam({ x1, y1, x2, y2, style: 'lightning'|'straight'|'wave'|'double'|'dotted', color, width, life })\`
- \`ctx.slash({ x, y, angle, radius, color, life })\`: 다중 레이어 테이퍼드 애니메이션 검기 베기
- \`ctx.spawnVfx({ preset, x, y, angle, size, scale, color, color2, duration, delay, intensity })\`: 애니메이션급 작화 파티클/검기 이펙트 14종! (\`preset\`: \`'crescent_slash'\`|\`'flame_slash'\`|\`'water_slash'\`|\`'void_vortex'\`|\`'ink_impact'\`|\`'lightning_strike'\`|\`'spiral_beam'\`|\`'comet_trail'\`|\`'ribbon_wave'\`|\`'flame_eruption'\`|\`'crystal_burst'\`|\`'nova_burst'\`|\`'blackhole_pulse'\`|\`'cross_impact'\`, \`delay\`로 연쇄 타이밍 조절 가능)
- \`ctx.spawnFlipbook({ x, y, angle, size, frames: ['<svg viewBox="0 0 128 128">...</svg>', ...], duration })\`: AI가 직접 그린 SVG 프레임 배열을 플립북 애니메이션 이펙트로 재생!
- \`ctx.aoeDamage(x, y, radius, amount, { knockback, pull, color, status })\`: 광역 폭발/중력장
- \`ctx.damage(targetId, amount, { knockback, crit, color })\` / \`ctx.heal(targetId, amount, color)\`
- \`ctx.ring(x, y, maxRadius, color)\` / \`ctx.spark(x, y, color, count)\` / \`ctx.floatText(x, y, text, color)\`
- \`ctx.trauma(amount)\` / \`ctx.hitstop(seconds)\`: 카메라 흔들림 & 히트스톱 타격감
- \`ctx.cameraZoom(scale, duration)\` / \`ctx.cameraKick(angle, strength)\`: 카메라 줌인/줌아웃 & 방향성 반동 킥
- \`ctx.overlay({ type: 'vignette'|'flash'|'border'|'scanline'|'corners'|'radial_burst'|'glitch_bars', color, alpha, duration })\`: 원하는 디자인의 화면 전체 오버레이 연출
- \`ctx.spawnVisual({ shape: 'circle'|'square'|'diamond'|'cross'|'arc'|'text'|'polygon', points, x, y, targetX, targetY, size, endSize, angle, spin, color, fill, lineWidth, duration, text })\`: 월드 공간에 애니메이션 도형·커스텀 폴리곤·마법진 생성
- \`ctx.banner({ title, subtitle, color, duration })\`: 화면 상단에 키네틱 모션그래픽 스킬 배너 출력
- \`ctx.setHudWidget({ id, label, value, max, text, color, style: 'bar'|'segmented'|'ring', segments })\` / \`ctx.removeHudWidget(id)\`: 막대·분할 칸·원형 링 디자인의 상시 커스텀 게이지 바
- \`ctx.spawnProjectile({ ..., points, spin })\`: 커스텀 도형(\`points\`)을 회전(\`spin\`)시키며 투척·발사 가능!
- \`ctx.spawnProp({ id, x, y, angle, scale, shape: 'circle'|'square'|'diamond'|'axe'|'hammer'|'polygon', points, imageUrl, color, fill, lineWidth })\` / \`ctx.updateProp(id, patch)\` / \`ctx.removeProp(id)\`: 독립된 2D 무기·드론·오브젝트 소환 및 매 틱 위치·회전·크기 제어
- \`ctx.spawnWall({ id, x, y, w, h, color, duration })\` / \`ctx.removeWall(id)\`: 플레이어와 탄환을 실제로 막는 전장 벽·장애물 실시간 생성/파괴
- \`ctx.moveTarget(targetId, vx, vy)\` / \`ctx.pullTargetTo(targetId, x, y, speed)\` / \`ctx.teleportTarget(targetId, x, y, color)\`: 적·아군 강제 이동/끌어오기/순간이동
- \`ctx.playSound({ type: 'hit'|'laser'|'thunder'|'clang'|'dash'|'boom'|'heal'|'tone', freq, duration, volume, pitch })\`: 내장 신스 사운드 재생
- \`ctx.spawnZone({ id, x, y, radius, duration, tickInterval, damage, heal, pull, knockback, status, color })\`: 지속 장판/영역 생성 (독·힐·중력·전기장)
- \`ctx.getMyProjectiles(tag)\` / \`ctx.detonateProjectiles(tag, radius, damage, color)\`: 날아간 내 투사체 조회·조종·원격 폭파
- \`ctx.dash(angle, speed, duration, { invuln })\`: 방향성 대시 (각도 생략 시 현재 이동 방향으로 대시, 무적 옵션 포함)
- \`ctx.getMoveAngle()\`: 현재 플레이어 이동 방향 각도 (정지 시 에임 각도)
- \`ctx.setPlayerScale(scale)\` / \`ctx.setTargetScale(targetId, scale)\`: 인게임 플레이어·적 크기 실시간 확대/축소 (0.35~3.5, 거대화/소형화)
- \`ctx.setPlayerSpeed(speed)\` / \`ctx.setPlayerAppearance({ bodyColor, accentColor, texture })\`: 이동속도·외형·텍스처 실시간 변신
- \`ctx.swapPositions(targetId)\`: 대상과 위치 즉시 교환
- \`ctx.moveWall(id, x, y)\` / \`ctx.moveZone(id, x, y)\` / \`ctx.moveProjectiles(tag, (p) => ...)\`: 벽·장판·투사체 등 전장 요소 실시간 이동·조종
- \`ctx.applyStatus(targetId, { type: 'root'|'slow'|'haste'|'buff_dmg'|'shield'|'stun'|'silence'|'resist'|'regen'|'invuln', duration, value })\` / \`ctx.clearStatus(targetId, type)\`
- \`ctx.findTargets({ maxRange, fov, team: 'enemy'|'ally', sort: 'dist'|'lowestHp'|'aim' })\`: 조건부 멀티 타겟 탐색
- \`ctx.debugText(text)\`: 화면 좌측 하단에 디버그 텍스트 표시

## 내가 만들고 싶은 클래스 컨셉:
(여기에 원하는 컨셉을 적으세요!)
`;
