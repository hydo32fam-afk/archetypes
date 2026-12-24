/**
 * Tactical Tag-Aware Combat Bot AI Engine
 *
 * Reads the bot's class `skillGuide` (key + tags) to understand every skill's role:
 *   - Forms: projectile, laser, melee, aoe, zone, dash, teleport, wall, tether, summon
 *   - Roles: damage, burst, heal, shield, buff, cc, pull, knockback, escape, mobility, multi, combo
 *
 * Behavior:
 *   - High HP (> 45%): engages at optimal range (kiting if ranged, closing if melee),
 *     opens with buffs/summons, chains CC/burst/damage skills, and strafes smoothly.
 *   - Low HP (<= 45%): switches to survival mode — prioritizes `heal` / `shield` skills,
 *     uses `dash` / `teleport` / `escape` away from threats, and places `wall` cover.
 */

import { classRegistry } from '../classes/registry.js';

function normalizeKeyCode(k) {
  const raw = String(k || '').trim();
  const up = raw.toUpperCase();
  if (up === 'LMB' || up === 'MOUSELEFT' || raw === '좌클릭') return 'MouseLeft';
  if (up === 'RMB' || up === 'MOUSERIGHT' || raw === '우클릭') return 'MouseRight';
  if (up === 'SHIFT' || up === 'SHIFTLEFT') return 'ShiftLeft';
  if (up === 'SPACE') return 'Space';
  if (/^[A-Z]$/.test(up)) return `Key${up}`;
  if (/^KEY[A-Z]$/.test(up)) return `Key${up.slice(3)}`;
  if (/^[1-5]$/.test(up)) return `Digit${up}`;
  return raw;
}

const botSkillsCache = new WeakMap();

function getBotSkills(cls) {
  if (!cls) return [];
  let cached = botSkillsCache.get(cls);
  if (cached) return cached;
  const guide = Array.isArray(cls?.skillGuide) ? cls.skillGuide : [];
  cached = guide.map((g) => ({
    key: normalizeKeyCode(g.key),
    name: g.name || '',
    tags: Array.isArray(g.tags) ? g.tags.map((t) => String(t).toLowerCase()) : [],
  })).filter((s) => s.key);
  botSkillsCache.set(cls, cached);
  return cached;
}

export function computeBotInput(bot, playersMap, dt, arenaW, arenaH, walls = []) {
  if (!bot.aiState) {
    bot.aiState = {
      strafeDir: Math.random() > 0.5 ? 1 : -1,
      strafeTimer: 0.8 + Math.random() * 1.2,
      skillTimers: {},
      thinkTimer: 0,
    };
  }
  const ai = bot.aiState;
  ai.strafeTimer -= dt;
  if (ai.strafeTimer <= 0) {
    ai.strafeDir = -ai.strafeDir;
    ai.strafeTimer = 0.7 + Math.random() * 1.4;
  }
  for (const k of Object.keys(ai.skillTimers)) {
    if (ai.skillTimers[k] > 0) ai.skillTimers[k] = Math.max(0, ai.skillTimers[k] - dt);
  }

  // Find nearest alive enemy (squared distance avoids Math.hypot in inner loop)
  let target = null;
  let bestDistSq = Infinity;
  for (const p of playersMap.values()) {
    if (p.id === bot.id) continue;
    if (p.respawnTimer > 0) continue; // Ignore dead / respawning players!
    if (p.team === bot.team && !p.isDummy) continue;
    if (p.inHideZone) continue; // Respect stealth zones!
    const ddx = p.x - bot.x;
    const ddy = p.y - bot.y;
    const dSq = ddx * ddx + ddy * ddy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      target = p;
    }
  }
  const bestDist = Math.sqrt(bestDistSq);

  if (!target) {
    return {
      up: false, down: false, left: false, right: false,
      dash: false, firePrimary: false, fireSecondary: false,
      heldKeys: [], pressedKeys: [], releasedKeys: [],
      aimAngle: bot.aimAngle || 0,
    };
  }

  const cls = classRegistry.getById(bot.classId);
  const skills = getBotSkills(cls);
  const hpRatio = bot.hp / Math.max(1, bot.maxHp);
  const lowHp = hpRatio <= 0.45;

  const isMeleeHeavy = skills.some((s) => s.tags.includes('melee')) && !skills.some((s) => s.tags.includes('projectile') || s.tags.includes('laser'));
  const desiredDist = lowHp ? 460 : (isMeleeHeavy ? 95 : 290);

  const dx = target.x - bot.x;
  const dy = target.y - bot.y;
  const toTargetAngle = Math.atan2(dy, dx);

  // Smooth aim with slight lead
  const leadX = target.x + (target.vx || 0) * 0.14;
  const leadY = target.y + (target.vy || 0) * 0.14;
  const aimAngle = Math.atan2(leadY - bot.y, leadX - bot.x);

  // Movement vector: approach / retreat + strafe + arena wall avoidance
  let mvX = 0;
  let mvY = 0;
  if (bestDist > desiredDist + 45) {
    mvX += Math.cos(toTargetAngle);
    mvY += Math.sin(toTargetAngle);
  } else if (bestDist < desiredDist - 45) {
    mvX -= Math.cos(toTargetAngle);
    mvY -= Math.sin(toTargetAngle);
  }
  // Strafe perpendicular
  const perpAngle = toTargetAngle + (Math.PI / 2) * ai.strafeDir;
  mvX += Math.cos(perpAngle) * 0.72;
  mvY += Math.sin(perpAngle) * 0.72;

  // Arena border repulsion
  const margin = 110;
  if (bot.x < margin) mvX += 1.4;
  if (bot.x > arenaW - margin) mvX -= 1.4;
  if (bot.y < margin) mvY += 1.4;
  if (bot.y > arenaH - margin) mvY -= 1.4;

  // Decide which skill keys to press based on HP, distance, and skill tags
  const pressedKeys = [];
  let firePrimary = false;
  let fireSecondary = false;
  let wantDash = false;

  const tryPress = (key, cd = 0.6) => {
    if ((ai.skillTimers[key] || 0) > 0) return false;
    ai.skillTimers[key] = cd;
    if (key === 'MouseLeft') firePrimary = true;
    else if (key === 'MouseRight') fireSecondary = true;
    pressedKeys.push(key);
    return true;
  };

  // 1. Low HP Survival Priority: heal / shield / escape / dash / wall
  if (lowHp) {
    for (const s of skills) {
      if (s.tags.includes('heal') || s.tags.includes('shield') || s.tags.includes('defensive')) {
        tryPress(s.key, 1.2);
      }
      if (bestDist < 240 && (s.tags.includes('dash') || s.tags.includes('escape') || s.tags.includes('teleport') || s.tags.includes('wall'))) {
        tryPress(s.key, 1.0);
      }
    }
    if (bestDist < 220 && bot.dashCooldown <= 0) {
      wantDash = true;
    }
  }

  // 2. Combat Skills by Tag
  for (const s of skills) {
    const tags = s.tags;
    if (tags.includes('buff') || tags.includes('summon')) {
      if (bestDist < 520) tryPress(s.key, 2.5);
    } else if (tags.includes('melee') || tags.includes('aoe')) {
      if (bestDist < 185) tryPress(s.key, 0.55);
    } else if (tags.includes('laser') || tags.includes('burst') || tags.includes('cc') || tags.includes('combo') || tags.includes('pull')) {
      if (bestDist < 540) tryPress(s.key, 0.85);
    } else if (tags.includes('projectile') || tags.includes('damage')) {
      if (bestDist < 680) tryPress(s.key, 0.24);
    } else if (!lowHp && (tags.includes('dash') || tags.includes('mobility')) && bestDist > 360) {
      tryPress(s.key, 1.6);
    }
  }

  // Fallback primary/secondary if class has no tags
  if (skills.length === 0) {
    if (bestDist < 650) tryPress('MouseLeft', 0.24);
    if (bestDist < 380) tryPress('MouseRight', 1.2);
  } else if (bestDist < 620 && (ai.skillTimers['MouseLeft'] || 0) <= 0) {
    tryPress('MouseLeft', 0.24);
  }

  return {
    up: mvY < -0.25,
    down: mvY > 0.25,
    left: mvX < -0.25,
    right: mvX > 0.25,
    dash: wantDash,
    firePrimary,
    fireSecondary,
    heldKeys: pressedKeys,
    pressedKeys,
    releasedKeys: [],
    aimAngle,
  };
}
