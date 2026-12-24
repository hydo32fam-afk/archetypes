/**
 * Class Registry: holds built-in Archetypes (Blaster), user-created classes
 * from the Class Forge (persisted in localStorage), and imported .js classes.
 * Supports custom shapes, color overrides, 24+ attack/passive/upgrade mechanics,
 * link/lightning styles, and custom Flipbook animation frames.
 */

const CUSTOM_STORAGE_KEY = 'archetypes_custom_classes_v2';

export const DEFAULT_CLASS_STATS = {
  maxHp: 100,
  moveSpeed: 340,
  accel: 2800,
  decel: 3200,
  radius: 20,
  dashSpeed: 880,
  dashDuration: 0.14,
  dashCooldown: 0.9,

  // Attack archetypes (14 types)
  primaryType: 'projectile',
  secondaryType: 'shotgun',

  primaryDamage: 18,
  primaryCooldown: 0.22,
  primarySpeed: 980,
  primaryRadius: 6,
  primaryLife: 1.1,
  primaryCount: 1,
  primarySpread: 0.06,
  primaryRecoil: 0,
  primaryKnockback: 120,
  primaryPierce: false,

  secondaryDamage: 14,
  secondaryCooldown: 1.15,
  secondarySpeed: 840,
  secondaryRadius: 7,
  secondaryLife: 0.9,
  secondaryCount: 3,
  secondarySpread: 0.22,
  secondaryRecoil: 90,
  secondaryKnockback: 180,
  secondaryPierce: false,

  // 10+ Combo / Passive / Upgrade traits
  traits: {
    combo3Hit: false,        // Every 3rd attack deals 1.8x damage
    passiveRamp: false,      // Consecutive hits stack +8% dmg (max 10)
    passiveHaste: false,     // Hits grant speed & fire-rate boost
    passiveLifesteal: false, // Heal 20% of damage dealt
    passiveExecute: false,   // +50% dmg to targets below 35% HP
    upgradeTier: false,      // Evolve Lv1 -> Lv2 -> Lv3 every 10 hits
    splitOnHit: false,       // Projectiles split into 3 on hit
    gravityPull: false,      // Pull target toward impact point
    tetherDrain: false,      // Link/chain applies extra tether pulse
    critStrike: false,       // 25% chance for 2x damage + heavy hitstop
  },
};

export const DEFAULT_CARD_STYLE = {
  borderStyle: 'solid',
  borderWidth: 1,
  pattern: 'none',
};

export const DEFAULT_VISUALS = {
  playerShape: 'circle',      // 'circle'|'square'|'triangle'|'diamond'|'hexagon'|'star'|'ring'|'cross'|'custom'
  customShapePoints: [],      // Array of [nx, ny] in -1..1
  projShape: 'orb',           // 'orb'|'shard'|'diamond'|'ring'|'arrow'|'square'|'flipbook'
  linkStyle: 'lightning',     // 'straight'|'lightning'|'wave'|'double'|'dotted'
  flipbookFps: 10,
  flipbookFrames: [],         // Array of dataURLs (32x32 PNGs)
  colorOverride: false,       // Unlock non-monochrome colors
  bodyColor: '#ffffff',
  accentColor: '#ffffff',
  primaryColor: '#ffffff',
  secondaryColor: '#ffffff',
};

const BLASTER_SCRIPT = `export default {
  onInit(ctx) {
    ctx.state.shots = 0;
    ctx.state.overclock = 0;
    ctx.spawnProp({ id: 'cannon', x: ctx.me.x, y: ctx.me.y, angle: 0, scale: 0.75, shape: 'diamond', color: '#ffffff', fill: false, lineWidth: 2 });
  },
  onKeyDown(ctx, key) {
    const me = ctx.me;
    if (key === 'MouseLeft' && ctx.isReady('primary')) {
      const oc = ctx.state.overclock > 0;
      ctx.cooldown('primary', oc ? 0.14 : 0.21);
      ctx.state.shots = (ctx.state.shots + 1) % 3;
      const isOvercharge = ctx.state.shots === 0;
      const mx = me.x + Math.cos(me.aimAngle) * 30;
      const my = me.y + Math.sin(me.aimAngle) * 30;

      if (isOvercharge) {
        ctx.spawnProjectile({
          x: mx, y: my, angle: me.aimAngle,
          speed: 1380, damage: oc ? 38 : 30, radius: 9, life: 1.1,
          knockback: 220, pierce: true, color: '#ffffff',
        });
        ctx.beam({
          x1: mx, y1: my,
          x2: mx + Math.cos(me.aimAngle) * 160,
          y2: my + Math.sin(me.aimAngle) * 160,
          style: 'double', color: '#ffffff', width: 3, life: 0.12,
        });
        ctx.ring(mx, my, 32, '#ffffff', 0.18);
        ctx.spark(mx, my, '#ffffff', 8);
        ctx.cameraKick(me.aimAngle + Math.PI, 14);
        ctx.trauma(0.18);
        ctx.playSound({ type: 'laser', freq: 520, duration: 0.16, volume: 0.24 });
      } else {
        ctx.spawnProjectile({
          x: mx, y: my, angle: me.aimAngle,
          speed: 1080, damage: oc ? 22 : 17, radius: 6, life: 1.05,
          knockback: 120, color: '#ffffff',
        });
        ctx.spark(mx, my, '#ffffff', 4);
        ctx.cameraKick(me.aimAngle + Math.PI, 6);
        ctx.playSound({ type: 'laser', freq: 720, duration: 0.09, volume: 0.15 });
      }
    }

    if (key === 'MouseRight' && ctx.isReady('burst')) {
      ctx.cooldown('burst', 1.15);
      const oc = ctx.state.overclock > 0;
      const mx = me.x + Math.cos(me.aimAngle) * 28;
      const my = me.y + Math.sin(me.aimAngle) * 28;
      for (const off of [-0.22, 0, 0.22]) {
        ctx.spawnProjectile({
          x: mx, y: my, angle: me.aimAngle + off,
          speed: 920, damage: oc ? 18 : 14, radius: 7, life: 0.85,
          knockback: 180, color: '#ffffff',
        });
      }
      me.vx -= Math.cos(me.aimAngle) * 180;
      me.vy -= Math.sin(me.aimAngle) * 180;
      ctx.spawnVisual({ shape: 'arc', x: me.x, y: me.y, size: 28, endSize: 64, angle: me.aimAngle, color: '#ffffff', lineWidth: 3, duration: 0.2 });
      ctx.cameraKick(me.aimAngle + Math.PI, 16);
      ctx.trauma(0.2);
      ctx.playSound({ type: 'boom', freq: 340, duration: 0.14, volume: 0.22 });
    }

    if (key === 'KeyQ' && ctx.isReady('overclock')) {
      ctx.cooldown('overclock', 7.0);
      ctx.state.overclock = 4.0;
      ctx.applyStatus(me.id, { type: 'haste', duration: 4.0, value: 1.35 });
      ctx.applyStatus(me.id, { type: 'buff_dmg', duration: 4.0, value: 1.3 });
      ctx.overlay({ type: 'border', color: '#ffffff', alpha: 0.45, duration: 0.6 });
      ctx.cameraZoom(1.08, 0.45);
      ctx.banner({ title: 'OVERCLOCK', subtitle: 'FIRE RATE & MOBILITY BOOST', color: '#ffffff', duration: 1.1 });
      ctx.spawnVisual({ shape: 'diamond', x: me.x, y: me.y, size: 18, endSize: 96, spin: 3.14, color: '#ffffff', lineWidth: 2, duration: 0.45 });
      ctx.playSound({ type: 'heal', freq: 440, duration: 0.28, volume: 0.22 });
    }

    if (key === 'KeyE' && ctx.isReady('pulse')) {
      ctx.cooldown('pulse', 3.5);
      ctx.aoeDamage(me.x, me.y, 175, 22, { knockback: 380, color: '#ffffff' });
      ctx.spawnVisual({ shape: 'circle', x: me.x, y: me.y, size: 20, endSize: 180, color: '#ffffff', lineWidth: 3, duration: 0.28 });
      ctx.trauma(0.26);
      ctx.playSound({ type: 'boom', freq: 240, duration: 0.22, volume: 0.25 });
    }
  },
  onHit(ctx, target, info) {
    if (info.heavy) ctx.hitstop(0.035);
    ctx.playSound({ type: 'hit', freq: info.heavy ? 280 : 480, duration: 0.08, volume: 0.18 });
  },
  onTick(ctx, dt) {
    const me = ctx.me;
    if (ctx.state.overclock > 0) ctx.state.overclock = Math.max(0, ctx.state.overclock - dt);
    const fx = me.x + Math.cos(me.aimAngle) * 28;
    const fy = me.y + Math.sin(me.aimAngle) * 28;
    ctx.updateProp('cannon', { x: fx, y: fy, angle: me.aimAngle, scale: ctx.state.overclock > 0 ? 0.95 : 0.72 });
    ctx.setHudWidget({ id: 'charge', label: 'OVERCHARGE', value: ctx.state.shots, max: 2, text: ctx.state.shots === 2 ? 'READY' : ctx.state.shots + '/2', color: '#ffffff' });
    const ocCd = ctx.getCooldown('overclock');
    ctx.setHudWidget({ id: 'oc', label: 'Q · OVERCLOCK', value: ctx.state.overclock > 0 ? ctx.state.overclock : (7 - ocCd), max: ctx.state.overclock > 0 ? 4 : 7, text: ctx.state.overclock > 0 ? 'ACTIVE' : (ocCd > 0 ? ocCd.toFixed(1) + 's' : 'READY'), color: '#ffffff' });
  },
};`;

export const BUILTIN_CLASSES = [
  {
    id: 'blaster',
    name: '블래스터',
    engName: 'BLASTER',
    roleTag: 'STRIKER',
    builtin: true,
    summary: '3타 오버차지 · 3연발 버스트 · Q 오버클럭 · E 충격파',
    description:
      '표준 원형(Archetype) 화력 클래스입니다.\n• 좌클릭: 고속 에너지 볼트 (매 3타마다 관통 오버차지 레일볼트)\n• 우클릭: 3연발 확산 펄스 + 반동 기동\n• Q: 오버클럭 (4초간 연사·이속 강화)\n• E: 근접 펄스 충격파 (적 밀쳐내기)',
    skillGuide: [
      { key: 'LMB', name: '에너지 볼트 (3타 오버차지)' },
      { key: 'RMB', name: '3연발 확산 펄스' },
      { key: 'Q', name: '오버클럭 (연사·이속↑)' },
      { key: 'E', name: '근접 펄스 충격파' },
      { key: 'SPACE', name: '대시' },
    ],
    scriptCode: BLASTER_SCRIPT,
    cardStyle: { borderStyle: 'corners', borderWidth: 1, pattern: 'grid' },
    visuals: { ...DEFAULT_VISUALS, projShape: 'shard' },
    stats: { ...DEFAULT_CLASS_STATS, traits: { ...DEFAULT_CLASS_STATS.traits } },
  },
];

/**
 * Deterministic, tamper-proof Combat Power & Synergy Evaluator (Blaster = 100).
 * Evaluates stats, burst/DPS, skill deployment diversity, and combo/synergy mechanics
 * strictly from actual stats & scriptCode — AI cannot spoof it!
 */
export function evaluateClassPower(cls) {
  if (!cls) return { score: 100, tags: ['기본'], breakdown: { stats: 38, offense: 62, deployment: 0, synergy: 0 } };
  if (cls.id === 'blaster') {
    return {
      score: 100,
      tags: ['투사체', '광역', '버프', '3타 콤보'],
      breakdown: { stats: 38, offense: 44, deployment: 10, synergy: 8 },
    };
  }

  const s = { ...DEFAULT_CLASS_STATS, ...(cls.stats || {}) };
  let statScore = 0;
  let offenseScore = 0;
  let deployScore = 0;
  let synergyScore = 0;
  const tags = [];

  // 1. Base vitals & mobility (Blaster baseline ~ 38 pts)
  statScore += (s.maxHp / 100) * 18;
  statScore += (s.moveSpeed / 340) * 12;
  statScore += (0.9 / Math.max(0.15, s.dashCooldown || 0.9)) * 8;

  const code = String(cls.scriptCode || '');
  if (code.trim().length > 20) {
    // 2. Offense: DPS, burst, multi-hit loops, projectile modifiers
    const dmgMatches = [...code.matchAll(/damage\s*:\s*(\d+(?:\.\d+)?)/g)].map((m) => parseFloat(m[1]));
    const fnDmgMatches = [...code.matchAll(/ctx\.(?:damage|aoeDamage|detonateProjectiles)\([^;)]*?,\s*(\d+(?:\.\d+)?)/g)].map((m) => parseFloat(m[1]));
    const allDmgs = [...dmgMatches, ...fnDmgMatches].filter((n) => Number.isFinite(n) && n > 0);
    const maxDmg = allDmgs.length ? Math.max(...allDmgs) : 18;
    const avgDmg = allDmgs.length ? allDmgs.reduce((a, b) => a + b, 0) / allDmgs.length : 18;

    const cdMatches = [...code.matchAll(/ctx\.cooldown\([^,]+,\s*(\d+(?:\.\d+)?)\)/g)].map((m) => parseFloat(m[1]));
    const minCd = cdMatches.length ? Math.max(0.05, Math.min(...cdMatches)) : 0.25;
    const avgCd = cdMatches.length ? cdMatches.reduce((a, b) => a + b, 0) / cdMatches.length : 0.8;

    const loopMatches = [...code.matchAll(/for\s*\([^)]*<\s*(\d+)/g)].map((m) => parseInt(m[1], 10));
    const maxLoop = loopMatches.length ? Math.min(30, Math.max(...loopMatches)) : 1;

    // Probabilistic / RNG gating detection (e.g. Math.random() < 0.05 -> heavily discount expected DPS/burst!)
    const randLtMatches = [...code.matchAll(/Math\.random\(\)\s*<=?\s*(0?\.\d+|\d+(?:\.\d+)?)/g)]
      .map((m) => parseFloat(m[1]))
      .filter((p) => Number.isFinite(p) && p > 0 && p < 1);
    const randGtMatches = [...code.matchAll(/Math\.random\(\)\s*>=?\s*(0?\.\d+)/g)]
      .map((m) => 1 - parseFloat(m[1]))
      .filter((p) => Number.isFinite(p) && p > 0 && p < 1);
    const allProbs = [...randLtMatches, ...randGtMatches];
    const minProb = allProbs.length ? Math.min(...allProbs) : 1.0;
    const probFactor = minProb < 0.75 ? Math.max(0.14, Math.pow(minProb, 0.58)) : 1.0;
    if (minProb <= 0.35) tags.push('확률 의존');

    const effectiveBurst = maxDmg * (maxLoop > 2 ? Math.sqrt(maxLoop) : 1) * probFactor;
    const estDps = (avgDmg / Math.max(0.08, minCd)) * (0.35 + 0.65 * probFactor);

    offenseScore += (estDps / 85) * 30;
    offenseScore += (effectiveBurst / 30) * 24;
    if (effectiveBurst >= 100) {
      offenseScore += (effectiveBurst - 80) * 1.35;
      tags.push('초고화력 폭딜');
    }
    // Long-cooldown downtime penalty
    if (avgCd >= 4.5) {
      offenseScore -= Math.min(18, (avgCd - 3.5) * 2.4);
    }

    // Self-damage & self-debuff penalties (trade-offs reduce net combat power!)
    const hasSelfDamage = /ctx\.damage\(\s*me\.id|me\.hp\s*-=|me\.hp\s*=\s*Math\.max\([^)]*me\.hp\s*-/.test(code);
    const hasSelfDebuff = /ctx\.applyStatus\(\s*me\.id\s*,\s*\{[^}]*['"](?:slow|stun|root|silence)['"]/.test(code);
    if (hasSelfDamage) {
      statScore -= 14;
      tags.push('자해 리스크');
    }
    if (hasSelfDebuff) {
      statScore -= 12;
      tags.push('자가 디버프');
    }

    if (/pierce\s*:\s*true/.test(code)) { offenseScore += 8; tags.push('관통'); }
    if (/behavior\s*:\s*['"]homing['"]/.test(code)) { offenseScore += 12; tags.push('유도'); }
    if (/behavior\s*:\s*['"](?:boomerang|orbit|bounce)['"]/.test(code)) { offenseScore += 6; tags.push('특수궤도'); }
    if (/crit\s*:\s*true/.test(code)) { offenseScore += 7 * probFactor; tags.push('치명타'); }

    // 3. Skill Deployment (스킬 전개 다양성 & 액티브 키 수)
    const activeKeys = new Set(
      [...code.matchAll(/['"](MouseLeft|MouseRight|Key[A-Z]|ShiftLeft|ShiftRight|Space|Digit[1-5])['"]/g)].map((m) => m[1])
    );
    if (activeKeys.size >= 4) deployScore += Math.min(12, (activeKeys.size - 2) * 3);

    let deployKinds = 0;
    if (/ctx\.spawnProjectile/.test(code)) { deployKinds++; }
    if (/ctx\.aoeDamage/.test(code)) { deployKinds++; deployScore += 8; tags.push('광역기'); }
    if (/ctx\.spawnZone/.test(code)) { deployKinds++; deployScore += 10; tags.push('장판 전개'); }
    if (/ctx\.beam/.test(code)) { deployKinds++; deployScore += 7; tags.push('빔/레이저'); }
    if (/ctx\.slash/.test(code)) { deployKinds++; deployScore += 5; tags.push('근접 베기'); }
    if (/ctx\.spawnWall/.test(code)) { deployKinds++; deployScore += 9; tags.push('지형 생성'); }
    if (/ctx\.spawnProp/.test(code)) { deployKinds++; deployScore += 5; tags.push('전용 무기/드론'); }
    if (/ctx\.addTether/.test(code)) { deployKinds++; deployScore += 8; tags.push('사슬/테더'); }
    if (/ctx\.detonateProjectiles|ctx\.getMyProjectiles/.test(code)) { deployKinds++; deployScore += 9; tags.push('원격 기폭'); }
    if (/ctx\.setUi|onUiClick/.test(code)) { deployKinds++; deployScore += 6; tags.push('커스텀 UI'); }
    if (deployKinds >= 4) deployScore += 6;

    // 4. Combo & Synergy Depth (연계, 상태이상, 자원/스택, 이동기, 생존기, 흡혈/카이팅)
    const hasMobility = /ctx\.teleport|ctx\.pullSelfTo|ctx\.dash/.test(code);
    const hasEnemyControl = /ctx\.pullTargetTo|ctx\.moveTarget|ctx\.teleportTarget|pull\s*:/.test(code);
    const hasHardCC = /['"](?:stun|root|silence)['"]/.test(code);
    const hasSoftCC = /['"]slow['"]/.test(code);
    const hasBuff = /['"](?:haste|buff_dmg)['"]/.test(code);
    const hasSustain = /ctx\.heal|me\.hp\s*=\s*Math\.min|['"](?:shield|regen|resist)['"]/.test(code);
    const hasLifesteal = /(?:onHit\s*\([\s\S]{0,420}(?:ctx\.heal|me\.hp\s*\+=|me\.hp\s*=\s*Math\.min))|(?:onTick\s*\([\s\S]{0,420}ctx\.heal)/.test(code);
    const hasInvuln = /['"]invuln['"]|invuln\s*:\s*true/.test(code);
    const hasCharge = /ctx\.isKeyDown|onKeyUp/.test(code);
    const hasReactiveHook = /onHit\s*\(|onKill\s*\(|onTakeDamage\s*\(/.test(code);
    const hasStateCombo = (code.match(/ctx\.state\.\w+/g) || []).length >= 3;
    const hasCdReset = /ctx\.cooldown\([^,]+,\s*0\s*\)/.test(code);
    const hasLockOn = /ctx\.setLockTarget|ctx\.findTargets/.test(code);

    if (hasMobility) { synergyScore += 9; tags.push('기동기'); }
    if (hasEnemyControl) { synergyScore += 9; tags.push('강제이동'); }
    if (hasHardCC) { synergyScore += 14; tags.push('하드 CC'); }
    else if (hasSoftCC) { synergyScore += 6; tags.push('둔화'); }
    if (hasBuff) { synergyScore += 8; tags.push('자가버프'); }
    if (hasSustain) { synergyScore += 12; tags.push('생존/회복'); }
    if (hasLifesteal) { synergyScore += 18; tags.push('지속 흡혈/재생'); }
    if (hasInvuln) { synergyScore += 18; tags.push('무적'); }
    if (hasCharge) { synergyScore += 6; tags.push('차징/홀드'); }
    if (hasReactiveHook) { synergyScore += 9; tags.push('적중/처치 연계'); }
    if (hasStateCombo) { synergyScore += 7; tags.push('스택/자원 연계'); }
    if (hasCdReset) { synergyScore += 10; tags.push('쿨초기화'); }
    if (hasLockOn) { synergyScore += 6; tags.push('락온'); }

    // Uncatchable / Attritional Kiter Synergy:
    // Even with low raw damage, extreme mobility + sustain/lifesteal makes a class nearly unbeatable!
    const speedExcess = Math.max(0, (s.moveSpeed - 380) / 35);
    const dashExcess = s.dashCooldown < 0.55 ? (0.55 - s.dashCooldown) * 28 : 0;
    const mobilityDominance = speedExcess * 7 + dashExcess + (hasMobility ? 8 : 0) + (hasInvuln ? 10 : 0);
    if (mobilityDominance >= 14) {
      statScore += Math.min(35, mobilityDominance * 0.75);
      if (s.moveSpeed >= 450 || s.dashCooldown <= 0.35) tags.push('초고기동');
    }
    if ((hasSustain || hasLifesteal) && (mobilityDominance >= 12 || s.moveSpeed >= 400 || hasInvuln)) {
      const kiteBonus = Math.min(48, 16 + mobilityDominance * 0.9 + (hasLifesteal ? 14 : 0));
      synergyScore += kiteBonus;
      tags.push('불사/흡혈 카이팅');
    }
    // Fragile glass-cannon penalty if HP is very low and lacks invuln/sustain
    if (s.maxHp < 70 && !hasInvuln && !hasSustain) {
      statScore -= (70 - s.maxHp) * 0.35;
    }

    // Cross-synergy bonuses (e.g. CC + Burst, Mobility + AOE, Reactive + State)
    if (hasHardCC && (effectiveBurst >= 40 || /ctx\.aoeDamage/.test(code))) {
      synergyScore += 7;
      tags.push('CC+폭딜 연계');
    }
    if (hasMobility && hasEnemyControl) {
      synergyScore += 6;
    }
  } else {
    const pDps = (s.primaryDamage * (s.primaryCount || 1)) / Math.max(0.06, s.primaryCooldown || 0.22);
    const sDps = (s.secondaryDamage * (s.secondaryCount || 1)) / Math.max(0.2, s.secondaryCooldown || 1.15);
    offenseScore += (pDps / 82) * 38 + (sDps / 36) * 24;
    const traits = s.traits || {};
    for (const v of Object.values(traits)) {
      if (v) synergyScore += 8;
    }
  }

  const total = Math.max(20, Math.round(statScore + offenseScore + deployScore + synergyScore));
  return {
    score: total,
    tags: tags.slice(0, 6),
    breakdown: {
      stats: Math.round(statScore),
      offense: Math.round(offenseScore),
      deployment: Math.round(deployScore),
      synergy: Math.round(synergyScore),
    },
  };
}

export function computePowerScore(cls) {
  return evaluateClassPower(cls).score;
}

class ClassRegistry {
  constructor() {
    this.classes = [...BUILTIN_CLASSES];
    this.byId = new Map();
    this.syncedClasses = new Map(); // Remote players' classes (not added to local player's deck!)
    this.listeners = new Set();
    this._loadSaved();
    this._rebuildIndex();
  }

  _rebuildIndex() {
    this.byId.clear();
    for (let i = 0; i < this.classes.length; i++) {
      this.byId.set(this.classes[i].id, this.classes[i]);
    }
  }

  _loadSaved() {
    try {
      const raw = JSON.parse(localStorage.getItem(CUSTOM_STORAGE_KEY) || '[]');
      if (Array.isArray(raw)) {
        for (const item of raw) {
          if (item && item.id && item.name) {
            this.classes.push(this._normalize(item));
          }
        }
      }
    } catch (_) {}
  }

  _saveCustom() {
    try {
      const customOnly = this.classes.filter((c) => !c.builtin);
      localStorage.setItem(CUSTOM_STORAGE_KEY, JSON.stringify(customOnly));
    } catch (_) {}
  }

  _normalize(raw) {
    const normalized = {
      id: raw.id || `custom-${Date.now().toString(36)}`,
      name: String(raw.name || 'UNNAMED').slice(0, 24),
      engName: String(raw.engName || raw.name || 'CUSTOM').toUpperCase().slice(0, 16),
      roleTag: String(raw.roleTag || 'CUSTOM').toUpperCase().slice(0, 14),
      builtin: Boolean(raw.builtin),
      fileName: raw.fileName || null,
      summary: String(raw.summary || '').slice(0, 80),
      description: String(raw.description || '설명이 입력되지 않은 커스텀 클래스입니다.').slice(0, 600),
      skillGuide: Array.isArray(raw.skillGuide) ? raw.skillGuide.slice(0, 8) : [],
      scriptCode: typeof raw.scriptCode === 'string' ? raw.scriptCode : '',
      cardStyle: {
        ...DEFAULT_CARD_STYLE,
        ...(raw.cardStyle || {}),
      },
      visuals: {
        ...DEFAULT_VISUALS,
        ...(raw.visuals || {}),
        customShapePoints: Array.isArray(raw.visuals?.customShapePoints) ? raw.visuals.customShapePoints : [],
        flipbookFrames: Array.isArray(raw.visuals?.flipbookFrames) ? raw.visuals.flipbookFrames : [],
      },
      stats: {
        ...DEFAULT_CLASS_STATS,
        ...(raw.stats || {}),
        traits: {
          ...DEFAULT_CLASS_STATS.traits,
          ...(raw.stats?.traits || {}),
        },
      },
    };
    // Engine-computed tamper-proof power score (ignores any AI-provided value!)
    normalized.powerScore = computePowerScore(normalized);
    return normalized;
  }

  getAll() {
    return this.classes;
  }

  getById(id) {
    return this.byId.get(id) || this.syncedClasses.get(id) || this.classes[0];
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _notify() {
    this._rebuildIndex();
    for (const fn of this.listeners) fn(this.classes);
  }

  registerCustom(config) {
    const def = this._normalize({ ...config, builtin: false });
    const existingIdx = this.classes.findIndex((c) => c.id === def.id && !c.builtin);
    if (existingIdx >= 0) {
      this.classes[existingIdx] = def;
    } else {
      this.classes.push(def);
    }
    this._saveCustom();
    this._notify();
    return def;
  }

  /**
   * Register a class definition received from another player over WebRTC.
   * Stored in syncedClasses so each PC keeps its own independent class collection!
   */
  registerSynced(config) {
    if (!config || !config.id) return;
    if (this.classes.some((c) => c.id === config.id && c.builtin)) return;
    const def = this._normalize({ ...config, builtin: false });
    this.syncedClasses.set(def.id, def);
  }

  removeCustom(id) {
    const idx = this.classes.findIndex((c) => c.id === id && !c.builtin);
    if (idx < 0) return false;
    this.classes.splice(idx, 1);
    this._saveCustom();
    this._notify();
    return true;
  }

  async parseFile(file) {
    const baseName = file.name.replace(/\.js$/i, '');
    const id = `custom-${baseName.toLowerCase().replace(/[^a-z0-9가-힣_-]/g, '-')}-${Date.now().toString(36).slice(-4)}`;
    let text = '';
    let exported = null;
    try {
      text = await file.text();
      const blob = new Blob([text], { type: 'application/javascript' });
      const url = URL.createObjectURL(blob);
      try {
        const mod = await import(/* @vite-ignore */ url);
        exported = mod.default || mod.archetype || mod.classConfig || null;
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (_) {}

    // If the imported .js file itself exports lifecycle hooks (onInit/onTick/onKeyDown/onKeyUp),
    // automatically use the raw file text as scriptCode!
    const isDirectScript = Boolean(
      exported && (
        typeof exported.onInit === 'function' ||
        typeof exported.onTick === 'function' ||
        typeof exported.onKeyDown === 'function' ||
        typeof exported.onKeyUp === 'function' ||
        typeof exported.onHit === 'function'
      )
    );
    const scriptCode = typeof exported?.scriptCode === 'string' && exported.scriptCode.trim()
      ? exported.scriptCode
      : (isDirectScript ? text : '');

    return this._normalize({
      id: exported?.id || id,
      name: exported?.name || baseName,
      engName: exported?.engName || exported?.name || baseName,
      roleTag: exported?.roleTag || (isDirectScript ? 'SCRIPT' : 'CUSTOM'),
      builtin: false,
      fileName: file.name,
      summary: exported?.summary || (isDirectScript ? `커스텀 스크립트 클래스 (${file.name})` : `스크립트 클래스 (${file.name})`),
      description: exported?.description || `${file.name} 파일에서 불러온 커스텀 클래스입니다.`,
      scriptCode,
      cardStyle: exported?.cardStyle || {},
      visuals: exported?.visuals || {},
      stats: exported?.stats || {},
    });
  }

  async registerFromFile(file) {
    const def = await this.parseFile(file);
    return this.registerCustom(def);
  }
}

export const classRegistry = new ClassRegistry();
