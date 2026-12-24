import { CONFIG } from '../config.js';
import { classRegistry } from '../classes/registry.js';
import { compileClassScript, createScriptContext } from './scriptEngine.js';

export function createPlayerState(id, name, team, classId, x, y) {
  const cls = classRegistry.getById(classId);
  return {
    id,
    name,
    team,
    classId: cls.id,
    x,
    y,
    vx: 0,
    vy: 0,
    aimAngle: 0,
    hp: cls.stats.maxHp,
    maxHp: cls.stats.maxHp,
    hitFlash: 0,
    dashTimer: 0,
    dashCooldown: 0,
    dashDirX: 1,
    dashDirY: 0,
    dashBuffered: 0,
    primaryCooldown: 0,
    secondaryCooldown: 0,
    // Combo / Passive / Upgrade runtime counters
    comboCount: 0,
    rampStacks: 0,
    hasteTimer: 0,
    totalHits: 0,
    tier: 1,
    // Scripting / Status / Tether / Lock-on runtime state
    lockTargetId: null,
    tethers: [],
    statuses: [],
    props: [],
    hudWidgets: [],
    cooldowns: {},
    scriptState: {},
    scriptInitialized: false,
    away: false,
    isDummy: false,
    lastInputSeq: 0,
  };
}

export function createDummyState(x, y) {
  return {
    id: 'training-dummy',
    name: 'DUMMY',
    team: 'B',
    classId: 'blaster',
    x,
    y,
    vx: 0,
    vy: 0,
    aimAngle: Math.PI,
    hp: 300,
    maxHp: 300,
    hitFlash: 0,
    regenDelay: 0,
    dashTimer: 0,
    dashCooldown: 0,
    primaryCooldown: 0,
    secondaryCooldown: 0,
    comboCount: 0,
    rampStacks: 0,
    hasteTimer: 0,
    totalHits: 0,
    tier: 1,
    away: false,
    isDummy: true,
    lastInputSeq: 0,
  };
}

export function stepPlayerPhysics(player, input, dt, arenaW = CONFIG.ARENA_WIDTH, arenaH = CONFIG.ARENA_HEIGHT, walls = []) {
  const safeDt = Math.min(Math.max(dt, 0), 0.1);
  const cls = classRegistry.getById(player.classId);
  const st = cls.stats;

  // Tick status effects & named cooldowns
  let statusSpeedMult = 1;
  let isRooted = false;
  if (Array.isArray(player.statuses)) {
    for (let i = player.statuses.length - 1; i >= 0; i--) {
      const s = player.statuses[i];
      s.duration -= safeDt;
      if (s.duration <= 0) {
        player.statuses.splice(i, 1);
        continue;
      }
      if (s.type === 'root' || s.type === 'stun') isRooted = true;
      else if (s.type === 'slow') statusSpeedMult *= (s.value ?? 0.5);
      else if (s.type === 'haste') statusSpeedMult *= (s.value ?? 1.35);
      else if (s.type === 'regen') player.hp = Math.min(player.maxHp, player.hp + (s.value ?? 12) * safeDt);
    }
  }
  if (player.cooldowns) {
    for (const k of Object.keys(player.cooldowns)) {
      if (player.cooldowns[k] > 0) player.cooldowns[k] = Math.max(0, player.cooldowns[k] - safeDt);
    }
  }

  const hasteMult = (player.hasteTimer > 0 ? 1.28 : 1) * statusSpeedMult;
  const baseMoveSpeed = player.speedOverride > 0 ? player.speedOverride : (st.moveSpeed ?? CONFIG.MOVE_SPEED);
  const moveSpeed = isRooted ? 0 : baseMoveSpeed * hasteMult;
  const accel = st.accel ?? CONFIG.ACCEL;
  const decel = st.decel ?? CONFIG.DECEL;
  const dashSpeed = st.dashSpeed ?? CONFIG.DASH_SPEED;
  const dashDuration = st.dashDuration ?? CONFIG.DASH_DURATION;
  const dashCooldown = st.dashCooldown ?? CONFIG.DASH_COOLDOWN;
  const baseRadius = player.isDummy ? CONFIG.PLAYER_RADIUS : (st.radius ?? CONFIG.PLAYER_RADIUS);
  const radius = baseRadius * (player.scaleOverride > 0 ? player.scaleOverride : 1);

  if (player.hitFlash > 0) player.hitFlash = Math.max(0, player.hitFlash - safeDt);
  if (player.hasteTimer > 0) player.hasteTimer = Math.max(0, player.hasteTimer - safeDt);
  if (player.primaryCooldown > 0) player.primaryCooldown = Math.max(0, player.primaryCooldown - safeDt * hasteMult);
  if (player.secondaryCooldown > 0) player.secondaryCooldown = Math.max(0, player.secondaryCooldown - safeDt * hasteMult);

  if (player.isDummy) {
    player.vx *= Math.exp(-10 * safeDt);
    player.vy *= Math.exp(-10 * safeDt);
    player.x += player.vx * safeDt;
    player.y += player.vy * safeDt;
    resolveArenaBounds(player, arenaW, arenaH, radius);

    if (player.regenDelay > 0) {
      player.regenDelay = Math.max(0, player.regenDelay - safeDt);
    } else if (player.hp < player.maxHp) {
      player.hp = Math.min(player.maxHp, player.hp + 70 * safeDt);
    }
    return;
  }

  if (typeof input.aimAngle === 'number' && Number.isFinite(input.aimAngle)) {
    player.aimAngle = input.aimAngle;
  }

  let ix = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  let iy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
  if (input.moveMode === 'aim') {
    const forward = (input.up ? 1 : 0) - (input.down ? 1 : 0);
    const strafe = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const cosA = Math.cos(player.aimAngle);
    const sinA = Math.sin(player.aimAngle);
    ix = forward * cosA - strafe * sinA;
    iy = forward * sinA + strafe * cosA;
  }
  const len = Math.hypot(ix, iy);
  if (len > 0) {
    ix /= len;
    iy /= len;
  }

  if (player.dashCooldown > 0) {
    player.dashCooldown = Math.max(0, player.dashCooldown - safeDt);
  }
  if (input.dash) {
    player.dashBuffered = CONFIG.DASH_BUFFER_TIME;
  } else if (player.dashBuffered > 0) {
    player.dashBuffered = Math.max(0, player.dashBuffered - safeDt);
  }

  if (player.dashBuffered > 0 && player.dashCooldown <= 0 && player.dashTimer <= 0) {
    player.dashBuffered = 0;
    player.dashTimer = dashDuration;
    player.dashCooldown = dashCooldown;
    if (len > 0) {
      player.dashDirX = ix;
      player.dashDirY = iy;
    } else {
      player.dashDirX = Math.cos(player.aimAngle);
      player.dashDirY = Math.sin(player.aimAngle);
    }
  }

  if (player.dashTimer > 0) {
    player.dashTimer = Math.max(0, player.dashTimer - safeDt);
    player.vx = player.dashDirX * dashSpeed;
    player.vy = player.dashDirY * dashSpeed;
  } else {
    const targetVx = ix * moveSpeed;
    const targetVy = iy * moveSpeed;
    const rate = len > 0 ? accel : decel;
    const maxDelta = rate * safeDt;

    const dvx = targetVx - player.vx;
    const dvy = targetVy - player.vy;
    const dLen = Math.hypot(dvx, dvy);
    if (dLen <= maxDelta || dLen === 0) {
      player.vx = targetVx;
      player.vy = targetVy;
    } else {
      player.vx += (dvx / dLen) * maxDelta;
      player.vy += (dvy / dLen) * maxDelta;
    }
  }

  player.x += player.vx * safeDt;
  player.y += player.vy * safeDt;
  if (Array.isArray(walls)) {
    for (let i = 0; i < walls.length; i++) {
      if (walls[i].w > 0 && walls[i].h > 0) resolveCircleRect(player, walls[i], radius);
    }
  }
  resolveArenaBounds(player, arenaW, arenaH, radius);
}

function resolveCircleRect(player, rect, r) {
  const cx = Math.max(rect.x, Math.min(player.x, rect.x + rect.w));
  const cy = Math.max(rect.y, Math.min(player.y, rect.y + rect.h));
  const dx = player.x - cx;
  const dy = player.y - cy;
  const distSq = dx * dx + dy * dy;
  if (distSq >= r * r) return;
  if (distSq > 1e-6) {
    const dist = Math.sqrt(distSq);
    const nx = dx / dist;
    const ny = dy / dist;
    player.x += nx * (r - dist);
    player.y += ny * (r - dist);
  }
}

/**
 * Apply damage + traits (Execute, Crit, Lifesteal, Ramp, Haste, Upgrade Tier).
 */
function applyDamage(attacker, target, baseDamage, hitX, hitY, dirX, dirY, knockback, arenaW, arenaH, hitsOut) {
  // Dead / respawning players cannot take damage or die again!
  if (!target || target.respawnTimer > 0) {
    return;
  }
  // Invulnerability check
  if (Array.isArray(target.statuses) && target.statuses.some((s) => s.type === 'invuln')) {
    return;
  }

  const cls = attacker ? classRegistry.getById(attacker.classId) : null;
  const traits = cls?.stats?.traits || {};
  let dmg = baseDamage;
  let isCrit = false;

  // Resist status reduces incoming damage
  if (Array.isArray(target.statuses)) {
    const res = target.statuses.find((s) => s.type === 'resist');
    if (res) dmg *= Math.max(0.05, Math.min(1, res.value ?? 0.5));
  }

  if (attacker && traits.passiveRamp) {
    dmg *= 1 + Math.min(10, attacker.rampStacks || 0) * 0.08;
    attacker.rampStacks = Math.min(10, (attacker.rampStacks || 0) + 1);
  }
  if (traits.passiveExecute && target.hp / Math.max(1, target.maxHp) <= 0.35) {
    dmg *= 1.5;
  }
  if (traits.critStrike && Math.random() < 0.25) {
    dmg *= 2.0;
    isCrit = true;
  }

  dmg = Math.round(dmg);
  target.hp = Math.max(0, target.hp - dmg);
  target.hitFlash = isCrit ? 0.22 : 0.14;

  const kbSign = traits.gravityPull ? -1 : 1;
  target.vx += dirX * knockback * kbSign;
  target.vy += dirY * knockback * kbSign;

  if (attacker) {
    if (traits.passiveLifesteal) {
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + dmg * 0.2);
    }
    if (traits.passiveHaste) {
      attacker.hasteTimer = 3.0;
    }
    if (traits.upgradeTier) {
      attacker.totalHits = (attacker.totalHits || 0) + 1;
      attacker.tier = Math.min(3, 1 + Math.floor(attacker.totalHits / 10));
    }
  }

  let killed = false;
  if (target.isDummy) {
    target.regenDelay = 2.5;
    if (target.hp <= 0) {
      killed = true;
      target.hp = target.maxHp;
    }
  } else if (target.hp <= 0) {
    killed = true;
    target.hp = 0;
    target.vx = 0;
    target.vy = 0;
    target.respawnTimer = 0.01;
  }

  hitsOut.push({
    x: hitX,
    y: hitY,
    damage: dmg,
    crit: isCrit,
    heavy: isCrit || dmg >= 30 || killed,
    killed,
    attackerId: attacker?.id || null,
    targetId: target.id,
    color: cls?.visuals?.colorOverride ? cls.visuals.primaryColor : '#ffffff',
  });
}

/**
 * Trigger onHit / onTakeDamage script hooks for all hits recorded this tick.
 */
export function dispatchHitHooks(hits, playersMap, projectiles, walls, effectsOut, nextProjIdFn, arenaW, arenaH) {
  if (!hits || hits.length === 0) return;
  const extraHits = [];
  for (const h of hits) {
    const atk = h.attackerId ? playersMap.get(h.attackerId) : null;
    const tgt = h.targetId ? playersMap.get(h.targetId) : null;

    if (atk && !atk.isDummy) {
      const aCls = classRegistry.getById(atk.classId);
      const aMod = aCls?.scriptCode ? compileClassScript(aCls.id, aCls.scriptCode) : null;
      if ((aMod?.onHit || (h.killed && aMod?.onKill)) && tgt) {
        const ctx = createScriptContext({
          player: atk, playersMap, projectiles, walls, effectsOut, hitsOut: extraHits,
          nextProjIdFn, arenaW, arenaH, applyDamageFn: applyDamage,
        });
        if (aMod.onHit) { try { aMod.onHit(ctx, tgt, h); } catch (e) { console.warn(e); } }
        if (h.killed && aMod.onKill) { try { aMod.onKill(ctx, tgt, h); } catch (e) { console.warn(e); } }
      }
    }

    if (tgt && !tgt.isDummy) {
      const tCls = classRegistry.getById(tgt.classId);
      const tMod = tCls?.scriptCode ? compileClassScript(tCls.id, tCls.scriptCode) : null;
      if (tMod?.onTakeDamage || (h.killed && tMod?.onDeath)) {
        const ctx = createScriptContext({
          player: tgt, playersMap, projectiles, walls, effectsOut, hitsOut: extraHits,
          nextProjIdFn, arenaW, arenaH, applyDamageFn: applyDamage,
        });
        if (tMod.onTakeDamage) { try { tMod.onTakeDamage(ctx, atk, h); } catch (e) { console.warn(e); } }
        if (h.killed && tMod.onDeath) { try { tMod.onDeath(ctx, atk, h); } catch (e) { console.warn(e); } }
      }
      // Default death VFX when no custom onDeath hook is defined
      if (h.killed && !tMod?.onDeath) {
        const deathColor = tCls?.visuals?.colorOverride ? (tCls.visuals.accentColor || '#ff4d6d') : '#ff4d6d';
        effectsOut.push({ kind: 'vfx', preset: 'nova_burst', x: tgt.x, y: tgt.y, angle: 0, size: 170, color: deathColor, color2: '#ffffff', life: 0.55, delay: 0, intensity: 1.3, seed: Math.random() * 1000 });
        effectsOut.push({ kind: 'vfx', preset: 'crystal_burst', x: tgt.x, y: tgt.y, angle: 0, size: 145, color: deathColor, color2: '#ffffff', life: 0.5, delay: 0.04, intensity: 1.2, seed: Math.random() * 1000 });
        effectsOut.push({ kind: 'sound', type: 'boom', freq: 180, duration: 0.35, volume: 0.28, life: 0.05 });
        effectsOut.push({ kind: 'trauma', amount: 0.32, life: 0.05 });
        effectsOut.push({ kind: 'floatText', x: tgt.x, y: tgt.y - 24, text: 'KO!', color: deathColor, life: 0.85 });
      }
    }
  }
}

/**
 * Execute custom class script hooks (onInit, onKeyDown, onKeyUp, onTick)
 * OR fallback to standard Primary/Secondary weapons when no script is attached.
 */
export function tryFireWeapons(player, input, playersMap, nextProjIdFn, arenaW, arenaH, dt = 1 / 60, walls = [], zones = []) {
  const result = { projectiles: [], effects: [], hits: [] };
  if (player.isDummy) return result;
  // Stun or Silence blocks weapon/skill activation
  const isSilenced = Array.isArray(player.statuses) && player.statuses.some((s) => s.type === 'stun' || s.type === 'silence');

  const cls = classRegistry.getById(player.classId);
  const mod = cls.scriptCode ? compileClassScript(cls.id, cls.scriptCode) : null;

  if (mod) {
    const ctx = createScriptContext({
      player,
      input,
      playersMap,
      projectiles: result.projectiles,
      walls,
      zones,
      effectsOut: result.effects,
      hitsOut: result.hits,
      nextProjIdFn,
      arenaW,
      arenaH,
      applyDamageFn: (atk, tgt, dmg, hx, hy, dx, dy, kb, aw, ah, hout) =>
        applyDamage(atk, tgt, dmg, hx, hy, dx, dy, kb, aw, ah, hout),
    });

    if (!player.scriptInitialized) {
      player.scriptInitialized = true;
      try { mod.onInit?.(ctx); } catch (e) { console.warn(e); }
    }

    if (!isSilenced && Array.isArray(input.pressedKeys)) {
      for (const k of input.pressedKeys) {
        if (typeof k === 'string' && k.startsWith('UiClick:')) {
          const uiId = k.slice(8);
          try { mod.onUiClick?.(ctx, uiId); } catch (e) { console.warn(e); }
        } else {
          try { mod.onKeyDown?.(ctx, k); } catch (e) { console.warn(e); }
        }
      }
    }
    if (Array.isArray(input.releasedKeys)) {
      for (const k of input.releasedKeys) {
        try { mod.onKeyUp?.(ctx, k); } catch (e) { console.warn(e); }
      }
    }
    try { mod.onTick?.(ctx, dt); } catch (e) { console.warn(e); }
    return result;
  }

  if (isSilenced) return result;

  const s = cls.stats;
  const v = cls.visuals || {};

  if (input.firePrimary && player.primaryCooldown <= 0) {
    player.primaryCooldown = s.primaryCooldown;
    fireSlot(player, cls, s, v, 'primary', playersMap, nextProjIdFn, arenaW, arenaH, result);
  }

  if (input.fireSecondary && player.secondaryCooldown <= 0) {
    player.secondaryCooldown = s.secondaryCooldown;
    fireSlot(player, cls, s, v, 'secondary', playersMap, nextProjIdFn, arenaW, arenaH, result);
  }

  return result;
}

function fireSlot(player, cls, s, v, slot, playersMap, nextProjIdFn, arenaW, arenaH, out) {
  const isPrim = slot === 'primary';
  const type = isPrim ? (s.primaryType || 'projectile') : (s.secondaryType || 'shotgun');
  const traits = s.traits || {};
  const tierBonus = traits.upgradeTier ? (player.tier - 1) : 0;

  player.comboCount = (player.comboCount || 0) + 1;
  const isComboFinisher = traits.combo3Hit && (player.comboCount % 3 === 0);
  const dmgMult = (isComboFinisher ? 1.8 : 1) * (1 + tierBonus * 0.2);

  const damage = (isPrim ? s.primaryDamage : s.secondaryDamage) * dmgMult;
  const speed = isPrim ? s.primarySpeed : s.secondarySpeed;
  const radius = (isPrim ? s.primaryRadius : s.secondaryRadius) * (isComboFinisher ? 1.35 : 1) + tierBonus;
  const life = isPrim ? s.primaryLife : s.secondaryLife;
  const count = Math.max(1, Math.round((isPrim ? s.primaryCount : s.secondaryCount) + tierBonus));
  const spread = isPrim ? s.primarySpread : s.secondarySpread;
  const recoil = isPrim ? s.primaryRecoil : s.secondaryRecoil;
  const knockback = isPrim ? s.primaryKnockback : s.secondaryKnockback;
  const pierce = Boolean(isPrim ? s.primaryPierce : s.secondaryPierce);
  const color = v.colorOverride ? (isPrim ? v.primaryColor : v.secondaryColor) : '#ffffff';
  const r = s.radius ?? CONFIG.PLAYER_RADIUS;

  if (recoil > 0) {
    player.vx -= Math.cos(player.aimAngle) * recoil;
    player.vy -= Math.sin(player.aimAngle) * recoil;
  }

  // 1. BEAM (Instant Hitscan)
  if (type === 'beam') {
    const range = Math.max(260, speed * life * 0.85);
    const dx = Math.cos(player.aimAngle);
    const dy = Math.sin(player.aimAngle);
    const endX = Math.max(0, Math.min(arenaW, player.x + dx * range));
    const endY = Math.max(0, Math.min(arenaH, player.y + dy * range));

    out.effects.push({
      kind: 'beam',
      x1: player.x + dx * r,
      y1: player.y + dy * r,
      x2: endX,
      y2: endY,
      style: v.linkStyle || 'straight',
      color,
      width: Math.max(3, radius * 0.7),
      life: 0.2,
    });

    for (const target of playersMap.values()) {
      if (target.id === player.id) continue;
      if (target.team === player.team && !target.isDummy) continue;
      if (distPointToSegment(target.x, target.y, player.x, player.y, endX, endY) <= CONFIG.PLAYER_RADIUS + radius) {
        applyDamage(player, target, damage, target.x, target.y, dx, dy, knockback, arenaW, arenaH, out.hits);
      }
    }
    return;
  }

  // 2. CHAIN (Chain Lightning / Tether jumping between targets)
  if (type === 'chain') {
    const range = Math.max(320, speed * life * 0.65);
    let currX = player.x;
    let currY = player.y;
    const hitSet = new Set([player.id]);
    const jumps = Math.max(2, count + 2);

    for (let j = 0; j < jumps; j++) {
      let best = null;
      let bestDist = range;
      for (const target of playersMap.values()) {
        if (hitSet.has(target.id)) continue;
        if (target.team === player.team && !target.isDummy) continue;
        const d = Math.hypot(target.x - currX, target.y - currY);
        if (d < bestDist) {
          bestDist = d;
          best = target;
        }
      }
      if (!best) break;
      hitSet.add(best.id);
      out.effects.push({
        kind: 'beam',
        x1: currX,
        y1: currY,
        x2: best.x,
        y2: best.y,
        style: v.linkStyle || 'lightning',
        color,
        width: 3,
        life: traits.tetherDrain ? 0.35 : 0.22,
      });
      const dx = (best.x - currX) / Math.max(1, bestDist);
      const dy = (best.y - currY) / Math.max(1, bestDist);
      applyDamage(player, best, damage * (traits.tetherDrain ? 1.25 : 1), best.x, best.y, dx, dy, knockback * 0.6, arenaW, arenaH, out.hits);
      currX = best.x;
      currY = best.y;
    }
    return;
  }

  // 3. SLASH (Melee Arc) & DASH_STRIKE (Lunge + Slash)
  if (type === 'slash' || type === 'dash_strike') {
    if (type === 'dash_strike') {
      player.vx = Math.cos(player.aimAngle) * (s.dashSpeed || 880);
      player.vy = Math.sin(player.aimAngle) * (s.dashSpeed || 880);
    }
    const slashRange = Math.max(95, radius * 14);
    out.effects.push({
      kind: 'slash',
      x: player.x,
      y: player.y,
      angle: player.aimAngle,
      radius: slashRange,
      color,
      life: 0.18,
    });
    for (const target of playersMap.values()) {
      if (target.id === player.id) continue;
      if (target.team === player.team && !target.isDummy) continue;
      const dx = target.x - player.x;
      const dy = target.y - player.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= slashRange + CONFIG.PLAYER_RADIUS) {
        const angDiff = Math.abs(normalizeAngle(Math.atan2(dy, dx) - player.aimAngle));
        if (angDiff <= 1.1) {
          applyDamage(player, target, damage, target.x, target.y, dx / Math.max(1, dist), dy / Math.max(1, dist), knockback, arenaW, arenaH, out.hits);
        }
      }
    }
    return;
  }

  // 4. NOVA (360° Ring)
  if (type === 'nova') {
    const n = Math.max(8, count * 4);
    for (let i = 0; i < n; i++) {
      const a = player.aimAngle + (Math.PI * 2 * i) / n;
      out.projectiles.push(makeProj(nextProjIdFn(), player, cls, type, a, r, speed, radius, damage, knockback, pierce, life, color));
    }
    return;
  }

  // 5. MINE (Stationary Proximity Trap)
  if (type === 'mine') {
    out.projectiles.push({
      ...makeProj(nextProjIdFn(), player, cls, 'mine', player.aimAngle, r, speed * 0.25, radius * 1.6, damage * 1.4, knockback * 1.4, false, Math.max(3.5, life * 3), color),
      drag: 6,
    });
    return;
  }

  // 6. ORBIT (Orbiting Satellites)
  if (type === 'orbit') {
    const n = Math.max(2, count);
    for (let i = 0; i < n; i++) {
      const a = player.aimAngle + (Math.PI * 2 * i) / n;
      out.projectiles.push({
        ...makeProj(nextProjIdFn(), player, cls, 'orbit', a, r, speed, radius, damage, knockback, true, Math.max(2.5, life * 2), color),
        orbitAngle: a,
        orbitRadius: 68,
      });
    }
    return;
  }

  // 7. Standard / Burst / Shotgun / Homing / Boomerang / Bounce / Wave
  const actualCount = type === 'shotgun' ? Math.max(3, count) : (type === 'burst' ? Math.max(2, count) : count);
  const actualSpread = type === 'shotgun' ? Math.max(0.2, spread) : spread;
  const startAngle = actualCount === 1 ? player.aimAngle : player.aimAngle - (actualSpread * (actualCount - 1)) / 2;

  for (let i = 0; i < actualCount; i++) {
    const a = actualCount === 1
      ? player.aimAngle + (Math.random() - 0.5) * actualSpread
      : startAngle + actualSpread * i;
    const speedMult = type === 'burst' ? (1 - i * 0.12) : 1;
    out.projectiles.push(makeProj(nextProjIdFn(), player, cls, type, a, r, speed * speedMult, radius, damage, knockback, pierce, life, color));
  }
}

function makeProj(id, player, cls, behavior, angle, playerRadius, speed, radius, damage, knockback, pierce, life, color) {
  return {
    id,
    ownerId: player.id,
    classId: cls.id,
    team: player.team,
    behavior,
    x: player.x + Math.cos(angle) * (playerRadius + 8),
    y: player.y + Math.sin(angle) * (playerRadius + 8),
    vx: Math.cos(angle) * speed,
    vy: Math.sin(angle) * speed,
    baseAngle: angle,
    speed,
    age: 0,
    maxLife: life,
    radius,
    damage,
    knockback,
    pierce,
    bouncesLeft: behavior === 'bounce' ? 3 : 0,
    color,
    hitIds: [],
    life,
  };
}

export function stepProjectiles(projectiles, playersMap, dt, arenaW, arenaH, nextProjIdFn) {
  const hits = [];
  const newlySpawned = [];

  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    p.age = (p.age || 0) + dt;
    p.life -= dt;

    if (p.life <= 0) {
      projectiles.splice(i, 1);
      continue;
    }

    // Special behaviors
    if (p.behavior === 'mine' && p.drag) {
      p.vx *= Math.exp(-p.drag * dt);
      p.vy *= Math.exp(-p.drag * dt);
    } else if (p.behavior === 'orbit') {
      const owner = playersMap.get(p.ownerId);
      if (!owner) { projectiles.splice(i, 1); continue; }
      p.orbitAngle = (p.orbitAngle || 0) + dt * 5.2;
      p.x = owner.x + Math.cos(p.orbitAngle) * (p.orbitRadius || 68);
      p.y = owner.y + Math.sin(p.orbitAngle) * (p.orbitRadius || 68);
      p.vx = -Math.sin(p.orbitAngle) * 350;
      p.vy = Math.cos(p.orbitAngle) * 350;
    } else if (p.behavior === 'boomerang') {
      const owner = playersMap.get(p.ownerId);
      if (owner && p.age > (p.maxLife || 1) * 0.42) {
        const dx = owner.x - p.x;
        const dy = owner.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        p.vx += (dx / d) * p.speed * 3.2 * dt;
        p.vy += (dy / d) * p.speed * 3.2 * dt;
        if (d < 22) { projectiles.splice(i, 1); continue; }
      }
    } else if (p.behavior === 'homing') {
      let nearest = null;
      let bestDist = 420;
      for (const target of playersMap.values()) {
        if (target.id === p.ownerId) continue;
        if (target.team === p.team && !target.isDummy) continue;
        const d = Math.hypot(target.x - p.x, target.y - p.y);
        if (d < bestDist) { bestDist = d; nearest = target; }
      }
      if (nearest) {
        const curAng = Math.atan2(p.vy, p.vx);
        const desAng = Math.atan2(nearest.y - p.y, nearest.x - p.x);
        const diff = normalizeAngle(desAng - curAng);
        const newAng = curAng + Math.max(-5.5 * dt, Math.min(5.5 * dt, diff));
        const spd = Math.hypot(p.vx, p.vy) || p.speed;
        p.vx = Math.cos(newAng) * spd;
        p.vy = Math.sin(newAng) * spd;
      }
    } else if (p.behavior === 'wave') {
      const perpAngle = (p.baseAngle || 0) + Math.PI / 2;
      const osc = Math.cos(p.age * 16) * 260;
      p.x += Math.cos(perpAngle) * osc * dt;
      p.y += Math.sin(perpAngle) * osc * dt;
    }

    if (p.behavior !== 'orbit') {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // Arena boundary: bounce or destroy
    if (p.x < 0 || p.x > arenaW) {
      if (p.bouncesLeft > 0) {
        p.bouncesLeft--;
        p.vx *= -1;
        p.x = Math.max(0, Math.min(arenaW, p.x));
      } else {
        projectiles.splice(i, 1);
        continue;
      }
    }
    if (p.y < 0 || p.y > arenaH) {
      if (p.bouncesLeft > 0) {
        p.bouncesLeft--;
        p.vy *= -1;
        p.y = Math.max(0, Math.min(arenaH, p.y));
      } else {
        projectiles.splice(i, 1);
        continue;
      }
    }

    let destroyProj = false;
    const attacker = playersMap.get(p.ownerId);
    const aCls = attacker ? classRegistry.getById(attacker.classId) : null;

    for (const target of playersMap.values()) {
      if (target.id === p.ownerId || target.respawnTimer > 0) continue;
      if (target.team === p.team && !target.isDummy) continue;
      if (p.hitIds && p.hitIds.length > 0 && p.hitIds.includes(target.id)) continue;

      const tCls = classRegistry.getById(target.classId);
      const tRadius = target.isDummy ? CONFIG.PLAYER_RADIUS : (tCls?.stats?.radius ?? CONFIG.PLAYER_RADIUS);
      const rSum = tRadius + p.radius;
      const dx = target.x - p.x;
      const dy = target.y - p.y;
      if (dx * dx + dy * dy <= rSum * rSum) {
        const vLen = Math.hypot(p.vx, p.vy) || 1;
        applyDamage(attacker, target, p.damage, p.x, p.y, p.vx / vLen, p.vy / vLen, p.knockback ?? 140, arenaW, arenaH, hits);

        // Split on hit trait
        if (aCls?.stats?.traits?.splitOnHit && !p.isSplitChild && nextProjIdFn && (projectiles.length + newlySpawned.length) < 260) {
          for (let k = -1; k <= 1; k++) {
            const a = Math.atan2(p.vy, p.vx) + k * 0.5;
            newlySpawned.push({
              ...p,
              id: nextProjIdFn(),
              isSplitChild: true,
              vx: Math.cos(a) * (p.speed * 0.8),
              vy: Math.sin(a) * (p.speed * 0.8),
              damage: Math.max(4, p.damage * 0.45),
              radius: Math.max(3, p.radius * 0.7),
              life: 0.35,
              hitIds: [target.id],
            });
          }
        }

        if (p.pierce) {
          if (!p.hitIds) p.hitIds = [];
          p.hitIds.push(target.id);
        } else {
          destroyProj = true;
          break;
        }
      }
    }

    if (destroyProj) projectiles.splice(i, 1);
  }

  if (newlySpawned.length) projectiles.push(...newlySpawned);
  if (projectiles.length > 260) projectiles.splice(0, projectiles.length - 260);
  return hits;
}

/**
 * Step persistent ground zones (damage, heal, pull, status).
 */
export function stepZones(zones, playersMap, dt, arenaW, arenaH) {
  const hits = [];
  const isInside = (target, z) => {
    if (z.w > 0 && z.h > 0) {
      return target.x >= z.x && target.x <= z.x + z.w && target.y >= z.y && target.y <= z.y + z.h;
    }
    return Math.hypot(target.x - z.x, target.y - z.y) <= (z.radius || 0) + 18;
  };
  for (const p of playersMap.values()) {
    p.inHideZone = false;
  }
  for (let i = zones.length - 1; i >= 0; i--) {
    const z = zones[i];
    if (!z.permanent) {
      z.life -= dt;
      if (z.life <= 0) { zones.splice(i, 1); continue; }
    }

    // Hide / Stealth zone applies continuously every tick
    if (z.kind === 'hide') {
      for (const target of playersMap.values()) {
        if (isInside(target, z)) {
          target.inHideZone = true;
        }
      }
      continue;
    }

    z.tickTimer -= dt;
    if (z.tickTimer > 0) continue;
    z.tickTimer = z.tickInterval;

    const owner = z.ownerId ? playersMap.get(z.ownerId) : null;
    for (const target of playersMap.values()) {
      if (target.respawnTimer > 0) continue;
      if (!isInside(target, z)) continue;
      const dx = target.x - (z.w > 0 ? z.x + z.w / 2 : z.x);
      const dy = target.y - (z.h > 0 ? z.y + z.h / 2 : z.y);
      const d = Math.hypot(dx, dy);

      if (z.isMapZone) {
        if (z.heal > 0) {
          target.hp = Math.min(target.maxHp, target.hp + z.heal);
        }
        if (z.damage > 0) {
          applyDamage(null, target, z.damage, target.x, target.y, dx / Math.max(1, d), dy / Math.max(1, d), 0, arenaW, arenaH, hits);
        }
        continue;
      }

      const isAlly = target.team === z.team && !target.isDummy;
      if (isAlly && z.heal > 0) {
        target.hp = Math.min(target.maxHp, target.hp + z.heal);
      } else if (!isAlly) {
        if (z.damage > 0) {
          applyDamage(owner, target, z.damage, target.x, target.y, dx / Math.max(1, d), dy / Math.max(1, d), z.knockback || 0, arenaW, arenaH, hits);
        }
        if (z.pull > 0) {
          target.vx -= (dx / Math.max(1, d)) * z.pull;
          target.vy -= (dy / Math.max(1, d)) * z.pull;
        }
        if (z.status) {
          if (!target.statuses) target.statuses = [];
          target.statuses = target.statuses.filter((s) => s.type !== z.status.type);
          target.statuses.push({ ...z.status, maxDuration: z.status.duration });
        }
      }
    }
  }
  return hits;
}

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function distPointToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function resolveArenaBounds(player, arenaW, arenaH, r) {
  if (player.x < r) {
    player.x = r;
    if (player.vx < 0) player.vx = 0;
  } else if (player.x > arenaW - r) {
    player.x = arenaW - r;
    if (player.vx > 0) player.vx = 0;
  }
  if (player.y < r) {
    player.y = r;
    if (player.vy < 0) player.vy = 0;
  } else if (player.y > arenaH - r) {
    player.y = arenaH - r;
    if (player.vy > 0) player.vy = 0;
  }
}
