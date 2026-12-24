/**
 * Anime / Sakuga Procedural 2D VFX Engine (v3)
 *
 * Uses sculpted variable-width filled polygons, 3-tone cel+glow layering
 * (deep contrast base -> vivid mid body -> pure white-hot leading edge),
 * tangential speed streaks, negative-space cutouts, and detached droplets/embers.
 *
 * 14 Customizable Presets (color, color2, size, angle, duration, delay, intensity):
 *   Slashes & Arcs:
 *     - crescent_slash   : Sculpted razor sword arc with turbulent inner tail & tangential sparks
 *     - flame_slash      : Charred dark-rim roaring fire slash with licking flame tongues & embers
 *     - water_slash      : Glossy liquid crescent with hollow wave cutouts & splashing droplets
 *     - void_vortex      : Tilted 3D dark-core plasma vortex ring with blazing specular rim
 *   Impacts & Bursts:
 *     - ink_impact       : High-contrast anime impact-frame burst (dark core + jagged speed spikes)
 *     - lightning_strike : Sculpted variable-width angular lightning bolts + dark ground smoke crater
 *     - flame_eruption   : Stylized billowing swirl-cloud explosion + white core + rising embers
 *     - crystal_burst    : Multi-faceted razor crystal spikes + shockwave + flying splinters
 *     - nova_burst       : Concave anime star-flare + triple shockwaves + radiating speed lines
 *     - blackhole_pulse  : Tilted dark singularity with luminous accretion rings
 *     - cross_impact     : High-speed elongated X-cut flash + contrast halo + sparks
 *   Beams & Projectile Wakes:
 *     - spiral_beam      : Piercing core spear wrapped in 3D variable-width coiling ribbons
 *     - comet_trail      : Sharp arrowhead + cel-shaded elemental swirl plume + sparkles
 *     - ribbon_wave      : Dynamic variable-width flowing energy stream + curling tendrils
 */

function hash01(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function easeOutQuint(t) {
  return 1 - Math.pow(1 - t, 5);
}

function easeInOutQuad(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/**
 * Draws a sculpted, variable-width crescent polygon between startA and endA.
 * Outer rim is crisp and smooth; inner rim tapers to needle tips with optional
 * organic flame/water/energy serrations!
 */
function traceSculptedCrescent(ctx, radius, startA, endA, maxThickness, opts = {}) {
  const segs = opts.segs || 20;
  const serrate = opts.serrate || 0;
  const freq = opts.freq || 7;
  const phase = opts.phase || 0;
  const skew = opts.skew ?? 0.65; // Peak thickness shifted toward leading edge (0..1)
  const outerOffset = opts.outerOffset || 0;

  ctx.beginPath();
  // Outer edge: startA -> endA
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const a = startA + (endA - startA) * t;
    const rOut = radius + outerOffset + (serrate > 0 ? Math.sin(t * Math.PI * freq * 0.5 + phase) * serrate * 0.18 * Math.sin(t * Math.PI) : 0);
    const x = Math.cos(a) * rOut;
    const y = Math.sin(a) * rOut;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  // Inner edge: endA -> startA (tapered envelope + turbulent cutouts)
  for (let i = segs; i >= 0; i--) {
    const t = i / segs;
    const a = startA + (endA - startA) * t;
    // Skewed bell curve peaking near leading edge `skew`
    const env = Math.pow(Math.sin(t * Math.PI), 0.72) * (0.45 + 0.55 * Math.pow(t, skew));
    let thick = maxThickness * env;
    if (serrate > 0) {
      const wave =
        Math.sin(t * Math.PI * freq + phase) * 0.55 +
        Math.sin(t * Math.PI * freq * 1.9 - phase * 1.4) * 0.45;
      thick += serrate * wave * env;
    }
    const rIn = Math.max(radius * 0.12, radius - Math.max(0, thick));
    ctx.lineTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
  }
  ctx.closePath();
}

/**
 * Draws a sculpted variable-width anime lightning ribbon polygon (like Image 5 & 8).
 */
function traceSculptedBolt(ctx, pts, baseWidth) {
  if (pts.length < 2) return;
  const left = [];
  const right = [];
  for (let i = 0; i < pts.length; i++) {
    const t = i / (pts.length - 1);
    const pCurr = pts[i];
    const pPrev = pts[Math.max(0, i - 1)];
    const pNext = pts[Math.min(pts.length - 1, i + 1)];
    const dx = pNext[0] - pPrev[0];
    const dy = pNext[1] - pPrev[1];
    const d = Math.hypot(dx, dy) || 1;
    const nx = -dy / d;
    const ny = dx / d;
    // Thick at base/elbows, razor sharp at tip
    const w = baseWidth * (1 - t * 0.85) * (0.65 + 0.55 * (i % 2));
    left.push([pCurr[0] + nx * w, pCurr[1] + ny * w]);
    right.push([pCurr[0] - nx * w, pCurr[1] - ny * w]);
  }
  ctx.beginPath();
  ctx.moveTo(left[0][0], left[0][1]);
  for (let i = 1; i < left.length; i++) ctx.lineTo(left[i][0], left[i][1]);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
  ctx.closePath();
}

function drawStarSpark(ctx, x, y, r, color, alpha) {
  if (r <= 0.4 || alpha <= 0.02) return;
  const rOut = r * 2.1;
  const rIn = r * 0.28;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - rOut);
  ctx.lineTo(x + rIn, y - rIn);
  ctx.lineTo(x + rOut, y);
  ctx.lineTo(x + rIn, y + rIn);
  ctx.lineTo(x, y + rOut);
  ctx.lineTo(x - rIn, y + rIn);
  ctx.lineTo(x - rOut, y);
  ctx.lineTo(x - rIn, y - rIn);
  ctx.closePath();
  ctx.fill();
}

function drawFlyingSparks(ctx, count, maxDist, p, seed, color, color2, fade) {
  if (count <= 0) return;
  const travel = easeOutCubic(p);
  const lw = Math.max(0.8, 1.8 - p * 1.1);
  const tailFade = 1 - p * 0.6;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const a = hash01(seed + i * 11.3) * Math.PI * 2;
    const speed = 0.35 + hash01(seed + i * 5.7) * 1.05;
    const d = maxDist * speed * travel;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const x = ca * d;
    const y = sa * d;
    const tailLen = maxDist * (0.06 + hash01(seed + i * 9.1) * 0.11) * tailFade;
    ctx.globalAlpha = fade * (0.55 + hash01(seed + i * 2.1) * 0.45);
    ctx.strokeStyle = i % 3 === 0 ? color2 : color;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - ca * tailLen, y - sa * tailLen);
    ctx.stroke();
  }
}

/**
 * Smooth quadratic-Bezier closed polygon fill (eliminates low-poly angular corners!).
 */
function fillSmoothClosed(ctx, pts) {
  const n = pts.length;
  if (n < 3) return;
  ctx.beginPath();
  const mx0 = (pts[n - 1][0] + pts[0][0]) * 0.5;
  const my0 = (pts[n - 1][1] + pts[0][1]) * 0.5;
  ctx.moveTo(mx0, my0);
  for (let i = 0; i < n; i++) {
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    ctx.quadraticCurveTo(p1[0], p1[1], (p1[0] + p2[0]) * 0.5, (p1[1] + p2[1]) * 0.5);
  }
  ctx.closePath();
  ctx.fill();
}

function drawCustomVfxLayers(ctx, fx, p, size, baseColor, baseColor2, intensity, seed) {
  const layers = fx.layers;
  if (!Array.isArray(layers) || layers.length === 0) return;

  for (let idx = 0; idx < layers.length; idx++) {
    const L = layers[idx];
    if (!L || typeof L !== 'object') continue;

    const t0 = Math.max(0, Math.min(0.95, Number(L.t0) || 0));
    const t1 = Math.max(t0 + 0.05, Math.min(1, Number.isFinite(Number(L.t1)) ? Number(L.t1) : 1));
    if (p < t0 || p > t1) continue;
    const lp = (p - t0) / (t1 - t0); // local progress 0..1
    const lFade = Math.pow(1 - lp, Number.isFinite(Number(L.fadePow)) ? Number(L.fadePow) : 1.2);
    const lAlpha = Math.max(0, Math.min(1, (Number.isFinite(Number(L.alpha)) ? Number(L.alpha) : 1) * lFade));
    if (lAlpha <= 0.01) continue;

    const growMode = L.grow || 'burst';
    const g =
      growMode === 'static' ? 1 :
      growMode === 'linear' ? lp :
      growMode === 'shrink' ? (1 - lp * 0.65) :
      growMode === 'sweep' ? easeOutCubic(lp) :
      easeOutQuint(lp);

    const col = typeof L.color === 'string' && L.color ? L.color : baseColor;
    const col2 = typeof L.color2 === 'string' && L.color2 ? L.color2 : baseColor2;
    const shadowCol = typeof L.shadowColor === 'string' && L.shadowColor ? L.shadowColor : '#09090f';
    const lSeed = seed + idx * 37.7;

    ctx.save();
    try {
      const ox = (Number(L.x) || 0) * size;
      const oy = (Number(L.y) || 0) * size;
      if (ox || oy) ctx.translate(ox, oy);
      const rot = (Number(L.angle) || 0) + (Number(L.spin) || 0) * lp;
      if (rot) ctx.rotate(rot);
      const sx = Number.isFinite(Number(L.scaleX)) && Number(L.scaleX) !== 0 ? Number(L.scaleX) : 1;
      const sy = Number.isFinite(Number(L.scaleY)) && Number(L.scaleY) !== 0 ? Number(L.scaleY) : 1;
      if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);

      ctx.globalCompositeOperation = L.blend === 'source-over' ? 'source-over' : 'lighter';
      const type = L.type || 'slash_arc';

      if (type === 'slash_arc') {
        const rad = size * (Number(L.radius) || 0.72) * (0.78 + 0.25 * g);
        const rawStart = Number.isFinite(Number(L.startAngle)) ? Number(L.startAngle) : -1.25;
        const rawEnd = Number.isFinite(Number(L.endAngle)) ? Number(L.endAngle) : 1.25;
        const doSweep = L.sweep !== false;
        const leadT = doSweep ? Math.min(1, easeOutQuint(lp) * 1.15) : 1;
        const tailT = doSweep ? Math.pow(lp, 1.55) * 0.85 : 0;
        const a0 = rawStart + (rawEnd - rawStart) * tailT;
        const a1 = rawStart + (rawEnd - rawStart) * leadT;
        if (Math.abs(a1 - a0) > 0.03) {
          const thick = size * (Number(L.thickness) || 0.16) * (1 - lp * 0.42);
          const serr = size * (Number(L.serrate) || 0.09);
          const freq = Number(L.freq) || 10;
          const skew = Number.isFinite(Number(L.skew)) ? Number(L.skew) : 0.76;

          const sx0 = Math.cos(a0) * rad, sy0 = Math.sin(a0) * rad;
          const sx1 = Math.cos(a1) * rad, sy1 = Math.sin(a1) * rad;

          // Rich 5-stop color-temperature gradient
          const bodyGrad = ctx.createLinearGradient(sx0, sy0, sx1, sy1);
          bodyGrad.addColorStop(0, 'rgba(0,0,0,0)');
          bodyGrad.addColorStop(0.18, shadowCol);
          bodyGrad.addColorStop(0.45, col);
          bodyGrad.addColorStop(0.84, col2);
          bodyGrad.addColorStop(1, '#ffffff');

          const auraGrad = ctx.createLinearGradient(sx0, sy0, sx1, sy1);
          auraGrad.addColorStop(0, 'rgba(0,0,0,0)');
          auraGrad.addColorStop(0.35, col);
          auraGrad.addColorStop(0.9, col2);
          auraGrad.addColorStop(1, 'rgba(255,255,255,0)');

          // Layer 1: Dark contrast / ink shadow silhouette (source-over)
          if (L.inkCore !== false) {
            ctx.save();
            ctx.globalCompositeOperation = 'source-over';
            const inkGrad = ctx.createLinearGradient(sx0, sy0, sx1, sy1);
            inkGrad.addColorStop(0, 'rgba(0,0,0,0)');
            inkGrad.addColorStop(0.22, shadowCol);
            inkGrad.addColorStop(0.92, shadowCol);
            inkGrad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.globalAlpha = lAlpha * (L.inkCore ? 0.85 : 0.45);
            ctx.fillStyle = inkGrad;
            traceSculptedCrescent(ctx, rad * 0.96, a0, a1, thick * 1.32, { segs: 34, serrate: serr * 1.35, freq, phase: lSeed, skew });
            ctx.fill();
            ctx.restore();
          }

          // Layer 2: Wide soft outer luminous bloom
          ctx.globalAlpha = lAlpha * 0.28;
          ctx.fillStyle = auraGrad;
          traceSculptedCrescent(ctx, rad + thick * 0.16, a0, a1, thick * 1.75, { segs: 30, serrate: serr * 0.7, freq, phase: lSeed + 1, skew });
          ctx.fill();

          // Layer 3: Main sculpted painterly brush body
          ctx.globalAlpha = lAlpha * 0.9;
          ctx.fillStyle = bodyGrad;
          traceSculptedCrescent(ctx, rad, a0, a1, thick, { segs: 34, serrate: serr, freq, phase: lSeed, skew });
          ctx.fill();

          // Layer 4-7: 4 staggered internal feathered brush-hair streaks (2-3x detail!)
          for (let f = 0; f < 4; f++) {
            const frac = (f + 1) / 5;
            const fOff = thick * (0.14 + frac * 0.58);
            const subA0 = a0 + (a1 - a0) * (0.05 + f * 0.06);
            const subA1 = a1 - (a1 - a0) * (f % 2 === 0 ? 0 : 0.08);
            ctx.globalAlpha = lAlpha * (0.52 - f * 0.09);
            ctx.fillStyle = f % 2 === 0 ? col2 : col;
            traceSculptedCrescent(ctx, rad - fOff, subA0, subA1, Math.max(1.5, thick * (0.22 - f * 0.03)), {
              segs: 26,
              serrate: serr * (1.2 + f * 0.35),
              freq: freq + 3 + f * 2,
              phase: lSeed + f * 6.7 - lp * (5 + f * 2),
              skew: 0.72 + f * 0.04,
            });
            ctx.fill();
          }

          // Layer 8: Razor pure-white incandescent leading edge
          const rimGrad = ctx.createLinearGradient(sx0, sy0, sx1, sy1);
          rimGrad.addColorStop(0, 'rgba(255,255,255,0)');
          rimGrad.addColorStop(0.28, col2);
          rimGrad.addColorStop(0.85, '#ffffff');
          rimGrad.addColorStop(1, '#ffffff');
          ctx.globalAlpha = Math.min(1, lAlpha * 1.15);
          ctx.fillStyle = rimGrad;
          traceSculptedCrescent(ctx, rad + thick * 0.05, a0 + (a1 - a0) * 0.12, a1, Math.max(2, thick * 0.24), { segs: 28, serrate: serr * 0.12, freq, phase: lSeed + 2, skew: 0.9 });
          ctx.fill();

          // Layer 9: Leading tip soft radial glint
          const tipR = Math.max(6, thick * 0.9);
          const tg = ctx.createRadialGradient(sx1, sy1, 0, sx1, sy1, tipR);
          tg.addColorStop(0, '#ffffff');
          tg.addColorStop(0.3, col2);
          tg.addColorStop(0.65, col);
          tg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = lAlpha * 0.72;
          ctx.fillStyle = tg;
          ctx.beginPath();
          ctx.arc(sx1, sy1, tipR, 0, Math.PI * 2);
          ctx.fill();
        }

      } else if (type === 'taper_ribbon') {
        const len = size * (Number(L.length) || 1.45) * (0.25 + 0.75 * g);
        const w = size * (Number(L.width) || 0.16) * (1 - lp * 0.4);
        const waveAmp = size * (Number(L.waveAmp) || 0.06);
        const waveFreq = Number(L.waveFreq) || 2.8;
        const serr = size * (Number(L.serrate) || 0.055);
        const segs = 36;

        // Build smooth Bezier ribbon contour helper with customizable phase/frequency/width
        const buildSmoothRibbon = (widthMul, ampMul, freqOff, phaseOff, tailClip = 0, yOff = 0) => {
          const left = [];
          const right = [];
          for (let i = 0; i <= segs; i++) {
            const t = tailClip + (1 - tailClip) * (i / segs);
            const px = (t - 0.5) * len;
            const py = yOff + waveAmp * ampMul * Math.sin(t * Math.PI * (waveFreq + freqOff) - lp * 9 + phaseOff) * Math.sin(t * Math.PI);
            const env = Math.pow(Math.sin(t * Math.PI), 0.72) * (0.14 + 0.86 * Math.pow(t, 0.82));
            const noise = serr > 0
              ? (Math.sin(t * Math.PI * (9 + freqOff) + phaseOff - lp * 13) * 0.6 + Math.sin(t * Math.PI * 17 - phaseOff) * 0.4) * serr * env
              : 0;
            const hw = Math.max(0.5, w * widthMul * env + noise * widthMul);
            left.push([px, py - hw]);
            right.push([px, py + hw]);
          }
          const poly = [];
          for (let i = 0; i <= segs; i++) poly.push(left[i]);
          for (let i = segs; i >= 0; i--) poly.push(right[i]);
          return poly;
        };

        // Rich 5-stop multi-temperature gradients
        const outerGrad = ctx.createLinearGradient(-len * 0.5, 0, len * 0.5, 0);
        outerGrad.addColorStop(0, 'rgba(0,0,0,0)');
        outerGrad.addColorStop(0.22, shadowCol);
        outerGrad.addColorStop(0.52, col);
        outerGrad.addColorStop(0.86, col2);
        outerGrad.addColorStop(1, 'rgba(255,255,255,0)');

        const midGrad = ctx.createLinearGradient(-len * 0.5, 0, len * 0.5, 0);
        midGrad.addColorStop(0, 'rgba(0,0,0,0)');
        midGrad.addColorStop(0.28, col);
        midGrad.addColorStop(0.76, col2);
        midGrad.addColorStop(1, '#ffffff');

        const coreGrad = ctx.createLinearGradient(-len * 0.3, 0, len * 0.5, 0);
        coreGrad.addColorStop(0, 'rgba(255,255,255,0)');
        coreGrad.addColorStop(0.4, col2);
        coreGrad.addColorStop(0.82, '#ffffff');
        coreGrad.addColorStop(1, '#ffffff');

        // Layer 1: Dark charred/contrast base silhouette (source-over)
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = lAlpha * (L.inkCore ? 0.72 : 0.42);
        ctx.fillStyle = shadowCol;
        fillSmoothClosed(ctx, buildSmoothRibbon(1.42, 1.15, 0, lSeed));
        ctx.restore();

        // Layer 2: Wide soft outer glow bloom
        ctx.globalAlpha = lAlpha * 0.28;
        ctx.fillStyle = outerGrad;
        fillSmoothClosed(ctx, buildSmoothRibbon(1.75, 0.9, 0, lSeed + 0.6));

        // Layer 3: Saturated outer body
        ctx.globalAlpha = lAlpha * 0.72;
        ctx.fillStyle = outerGrad;
        fillSmoothClosed(ctx, buildSmoothRibbon(1.18, 1.0, 0.5, lSeed + 1.2));

        // Layer 4: Main luminous body
        ctx.globalAlpha = lAlpha * 0.88;
        ctx.fillStyle = midGrad;
        fillSmoothClosed(ctx, buildSmoothRibbon(0.86, 0.85, 0, lSeed));

        // Layer 5-7: 3 staggered internal flowing flame/energy wisps (2-3x painterly depth!)
        for (let k = 0; k < 3; k++) {
          const yShift = (k - 1) * w * 0.28;
          ctx.globalAlpha = lAlpha * (0.55 - k * 0.1);
          ctx.fillStyle = k === 1 ? coreGrad : midGrad;
          fillSmoothClosed(ctx, buildSmoothRibbon(0.32 - k * 0.04, 1.35 + k * 0.25, 1.5 + k * 1.3, lSeed + k * 4.3, 0.08 * k, yShift));
        }

        // Layer 8: Razor white-hot leading filament
        ctx.globalAlpha = Math.min(1, lAlpha * 1.1);
        ctx.fillStyle = coreGrad;
        fillSmoothClosed(ctx, buildSmoothRibbon(0.24, 0.45, 0, lSeed, 0.18));

        // Layer 9: Soft glowing tip bloom
        const tipR = Math.max(8, w * 1.45);
        const tg = ctx.createRadialGradient(len * 0.42, 0, 0, len * 0.42, 0, tipR);
        tg.addColorStop(0, '#ffffff');
        tg.addColorStop(0.28, col2);
        tg.addColorStop(0.65, col);
        tg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = lAlpha * 0.68;
        ctx.fillStyle = tg;
        ctx.beginPath();
        ctx.arc(len * 0.42, 0, tipR, 0, Math.PI * 2);
        ctx.fill();

      } else if (type === 'helix_ribbon') {
        // Sculpted filled variable-width 3D coiling ribbons (ZERO uniform stroke!)
        const len = size * (Number(L.length) || 1.55) * (0.3 + 0.7 * g);
        const rad = size * (Number(L.radius) || 0.24) * (1 - lp * 0.2);
        const turns = Number(L.turns) || 2.5;
        const strands = Math.max(1, Math.min(3, Math.round(Number(L.strands) || 2)));
        const thick = Math.max(2, size * (Number(L.thickness) || 0.055) * (1 - lp * 0.38));
        const taper = Number(L.taper) || 0;
        const flow = (Number(L.flowSpeed) || 9) * lp;
        const segs = 36;
        for (let s = 0; s < strands; s++) {
          const ph = (s / strands) * Math.PI * 2;
          const hGrad = ctx.createLinearGradient(-len * 0.5, 0, len * 0.5, 0);
          hGrad.addColorStop(0, 'rgba(0,0,0,0)');
          hGrad.addColorStop(0.22, col);
          hGrad.addColorStop(0.78, col2);
          hGrad.addColorStop(1, 'rgba(255,255,255,0)');

          for (let pass = 0; pass < 3; pass++) {
            const wMul = pass === 0 ? 2.1 : (pass === 1 ? 1.0 : 0.36);
            const left = [];
            const right = [];
            for (let i = 0; i <= segs; i++) {
              const t = i / segs;
              const px = (t - 0.5) * len;
              const rEnv = Math.sin(t * Math.PI) * (1 - taper * (1 - t));
              const angleH = t * Math.PI * 2 * turns - flow + ph;
              const py = Math.sin(angleH) * rad * rEnv;
              const depth = 0.55 + 0.45 * Math.cos(angleH); // thicker when in front!
              const hw = Math.max(0.6, thick * wMul * Math.sin(t * Math.PI) * depth);
              left.push([px, py - hw]);
              right.push([px, py + hw]);
            }
            const poly = [];
            for (let i = 0; i <= segs; i++) poly.push(left[i]);
            for (let i = segs; i >= 0; i--) poly.push(right[i]);
            ctx.globalAlpha = lAlpha * (pass === 0 ? 0.25 : (pass === 1 ? 0.85 : 0.98));
            ctx.fillStyle = pass === 2 ? '#ffffff' : hGrad;
            fillSmoothClosed(ctx, poly);
          }
        }

      } else if (type === 'lightning_bolt') {
        const len = size * (Number(L.length) || 1.4) * (0.35 + 0.65 * g);
        const segs = Math.max(5, Math.min(18, Math.round(Number(L.segments) || 10)));
        const jag = size * (Number(L.jagged) || 0.22);
        const thick = Math.max(2, size * (Number(L.thickness) || 0.065) * (1 - lp * 0.45));
        const branches = Math.max(0, Math.min(5, Math.round(Number(L.branches) ?? 2)));
        const arcCurve = Number(L.arcCurve) || 0;
        const flickSeed = L.flicker !== false ? lSeed + Math.floor(lp * 10) * 19.3 : lSeed;

        const pts = [];
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          let px = (t - 0.5) * len;
          let py = arcCurve ? Math.sin(t * Math.PI) * size * arcCurve : 0;
          if (i > 0 && i < segs) {
            py += (hash01(flickSeed + i * 7.1) - 0.5) * 2 * jag * Math.sin(t * Math.PI);
            px += (hash01(flickSeed + i * 13.7) - 0.5) * jag * 0.35;
          }
          pts.push([px, py]);
        }
        ctx.globalAlpha = lAlpha * 0.82;
        ctx.fillStyle = col;
        traceSculptedBolt(ctx, pts, thick * 1.45);
        ctx.fill();
        ctx.globalAlpha = Math.min(1, lAlpha * 1.15);
        ctx.fillStyle = col2;
        traceSculptedBolt(ctx, pts, thick * 0.52);
        ctx.fill();

        // Forked secondary branches
        for (let b = 0; b < branches; b++) {
          const anchorIdx = Math.max(1, Math.min(segs - 2, Math.floor((0.22 + (b / Math.max(1, branches)) * 0.56) * segs)));
          const aPt = pts[anchorIdx];
          const bPts = [aPt];
          const dirSign = b % 2 === 0 ? 1 : -1;
          const bLen = len * (0.28 + hash01(flickSeed + b * 5.3) * 0.24);
          for (let k = 1; k <= 4; k++) {
            const kt = k / 4;
            bPts.push([
              aPt[0] + bLen * kt * 0.72,
              aPt[1] + dirSign * bLen * kt * (0.45 + hash01(flickSeed + b * 11 + k * 3.1) * 0.45),
            ]);
          }
          ctx.globalAlpha = lAlpha * 0.75;
          ctx.fillStyle = col;
          traceSculptedBolt(ctx, bPts, thick * 0.7);
          ctx.fill();
          ctx.globalAlpha = lAlpha * 0.95;
          ctx.fillStyle = col2;
          traceSculptedBolt(ctx, bPts, thick * 0.25);
          ctx.fill();
        }

      } else if (type === 'crystal_shards') {
        const count = Math.max(1, Math.min(18, Math.round((Number(L.count) || 7) * intensity)));
        const spread = Number.isFinite(Number(L.spreadAngle)) ? Number(L.spreadAngle) : Math.PI * 2;
        const baseLen = size * (Number(L.length) || 0.72) * g;
        const baseW = size * (Number(L.width) || 0.16);
        const radOff = size * (Number(L.radialOffset) || 0);
        for (let i = 0; i < count; i++) {
          const frac = count === 1 ? 0.5 : i / (count - 1);
          const a = spread >= Math.PI * 1.95
            ? (i / count) * Math.PI * 2 + (hash01(lSeed + i * 3.1) - 0.5) * 0.22
            : -spread * 0.5 + spread * frac + (hash01(lSeed + i * 4.7) - 0.5) * 0.12;
          const len = baseLen * (0.58 + hash01(lSeed + i * 9.3) * 0.65);
          const w = baseW * (0.65 + hash01(lSeed + i * 6.1) * 0.55);
          ctx.save();
          ctx.rotate(a);
          ctx.translate(radOff, 0);
          // Shaded dark facet (left half)
          ctx.globalAlpha = lAlpha * 0.9;
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(len * 0.34, -w);
          ctx.lineTo(len, 0);
          ctx.lineTo(len * 0.34, w);
          ctx.closePath();
          ctx.fill();
          // Bright specular facet (upper plane)
          ctx.globalAlpha = Math.min(1, lAlpha * 1.05);
          ctx.fillStyle = col2;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(len * 0.34, -w * 0.82);
          ctx.lineTo(len, 0);
          ctx.lineTo(len * 0.28, -w * 0.08);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }

      } else if (type === 'tilt_ring') {
        // Sculpted filled variable-thickness vortex arcs (ZERO chunky stroke donuts!)
        const count = Math.max(1, Math.min(4, Math.round(Number(L.count) || 1)));
        const rad = size * (Number(L.radius) || 0.62) * (L.expand !== false ? (0.35 + 0.7 * g) : 1);
        const tilt = Math.max(0.2, Math.min(0.85, Number(L.tilt) || 0.36));
        const thick = Math.max(2, size * (Number(L.thickness) || 0.065) * (1 - lp * 0.5));
        const spacing = size * (Number(L.spacing) || 0.34);
        const spinOff = lp * 3.8;
        for (let i = 0; i < count; i++) {
          const offset = (i - (count - 1) * 0.5) * spacing;
          const rScale = 1 - Math.abs(i - (count - 1) * 0.5) * 0.16;
          const rNow = rad * rScale;
          ctx.save();
          ctx.translate(offset, 0);
          ctx.scale(tilt, 1);

          // 3 staggered sculpted crescent wisps forming an organic broken anime air/energy ring
          for (let arcIdx = 0; arcIdx < 3; arcIdx++) {
            const aStart = spinOff + i * 1.1 + arcIdx * 2.1;
            const aSpan = 1.65 + (arcIdx % 2) * 0.75;
            const aEnd = aStart + aSpan;
            const rArc = rNow * (0.94 + arcIdx * 0.05);
            const tArc = thick * (arcIdx === 0 ? 1.15 : 0.68);
            const g0x = Math.cos(aStart) * rArc, g0y = Math.sin(aStart) * rArc;
            const g1x = Math.cos(aEnd) * rArc, g1y = Math.sin(aEnd) * rArc;
            const arcGrad = ctx.createLinearGradient(g0x, g0y, g1x, g1y);
            arcGrad.addColorStop(0, 'rgba(0,0,0,0)');
            arcGrad.addColorStop(0.35, col);
            arcGrad.addColorStop(0.82, col2);
            arcGrad.addColorStop(1, '#ffffff');

            // Soft outer bloom fill
            ctx.globalAlpha = lAlpha * 0.25;
            ctx.fillStyle = arcGrad;
            traceSculptedCrescent(ctx, rArc + tArc * 0.1, aStart, aEnd, tArc * 1.65, { segs: 22, serrate: tArc * 0.25, freq: 7, phase: lSeed + arcIdx * 3, skew: 0.78 });
            ctx.fill();

            // Main sculpted variable-width fill
            ctx.globalAlpha = lAlpha * (arcIdx === 0 ? 0.88 : 0.62);
            ctx.fillStyle = arcGrad;
            traceSculptedCrescent(ctx, rArc, aStart, aEnd, tArc, { segs: 22, serrate: tArc * 0.2, freq: 7, phase: lSeed + arcIdx * 3, skew: 0.82 });
            ctx.fill();

            // Razor white specular core along leading side
            if (arcIdx < 2) {
              ctx.globalAlpha = Math.min(1, lAlpha * 1.05);
              ctx.fillStyle = '#ffffff';
              traceSculptedCrescent(ctx, rArc + tArc * 0.04, aStart + aSpan * 0.25, aEnd, Math.max(1.2, tArc * 0.26), { segs: 16, skew: 0.9 });
              ctx.fill();
            }
          }
          ctx.restore();
        }

      } else if (type === 'smoke_plume') {
        // Soft radial-gradient organic vapor puffs (ZERO hard circle borders!)
        const count = Math.max(4, Math.min(20, Math.round((Number(L.count) || 10) * intensity)));
        const len = size * (Number(L.length) || 1.15);
        const spread = size * (Number(L.spread) || 0.24);
        const blobR = size * (Number(L.blobSize) || 0.26);
        const curve = size * (Number(L.curve) || 0.22);
        ctx.globalCompositeOperation = L.blend === 'source-over' ? 'source-over' : 'lighter';
        for (let i = 0; i < count; i++) {
          const t = i / Math.max(1, count - 1);
          const px = (t - 0.5) * len * (0.45 + 0.55 * g);
          const py = Math.sin(t * Math.PI * 2.2 + lSeed) * curve + (hash01(lSeed + i * 5.7) - 0.5) * spread;
          const r = Math.max(4, blobR * (0.5 + 0.75 * Math.sin(t * Math.PI + 0.2)) * (0.7 + 0.5 * g));
          const rg = ctx.createRadialGradient(px, py, 0, px, py, r * 1.4);
          rg.addColorStop(0, col2);
          rg.addColorStop(0.38, col);
          rg.addColorStop(0.72, L.blend === 'source-over' ? shadowCol : 'rgba(0,0,0,0)');
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.globalAlpha = lAlpha * 0.52;
          ctx.fillStyle = rg;
          ctx.beginPath();
          ctx.arc(px, py, r * 1.4, 0, Math.PI * 2);
          ctx.fill();
        }

      } else if (type === 'rune_circle') {
        const rad = size * (Number(L.radius) || 0.82) * (0.72 + 0.3 * g);
        const tilt = Math.max(0.25, Math.min(1, Number(L.tilt) || 1));
        const glyphs = Math.max(6, Math.min(28, Math.round(Number(L.glyphCount) || 16)));
        ctx.save();
        ctx.scale(1, tilt);
        ctx.globalAlpha = lAlpha * 0.9;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.5, size * 0.025);
        ctx.beginPath();
        ctx.arc(0, 0, rad, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, rad * 0.78, 0, Math.PI * 2);
        ctx.stroke();
        // Radial rune ticks
        ctx.strokeStyle = col2;
        ctx.lineWidth = Math.max(1.2, size * 0.016);
        for (let i = 0; i < glyphs; i++) {
          const a = (i / glyphs) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * rad * 0.81, Math.sin(a) * rad * 0.81);
          ctx.lineTo(Math.cos(a) * rad * 0.97, Math.sin(a) * rad * 0.97);
          ctx.stroke();
        }
        ctx.restore();

      } else if (type === 'star_flare') {
        // Luminous concave curved lens-flare with radial fade (NEVER a flat hard polygon star!)
        ctx.globalCompositeOperation = 'lighter';
        const pts = Math.max(4, Math.min(8, Math.round(Number(L.points) || 4)));
        const outR = Math.max(8, size * Math.min(0.68, Number(L.outerR) || 0.48) * g);
        const inR = Math.max(2, size * Math.min(0.1, Number(L.innerR) || 0.06) * (1 - lp * 0.45));

        // Soft radial bloom halo
        const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, outR * 0.85);
        halo.addColorStop(0, '#ffffff');
        halo.addColorStop(0.22, col2);
        halo.addColorStop(0.55, col);
        halo.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = lAlpha * 0.75;
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, outR * 0.85, 0, Math.PI * 2);
        ctx.fill();

        // Curved concave flare rays fading smoothly to transparent tips
        const rayGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, outR);
        rayGrad.addColorStop(0, '#ffffff');
        rayGrad.addColorStop(0.32, col2);
        rayGrad.addColorStop(0.7, col);
        rayGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = Math.min(1, lAlpha * 0.95);
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        for (let i = 0; i < pts; i++) {
          const a = (i * Math.PI * 2) / pts;
          const aMid = a + Math.PI / pts;
          const aNext = ((i + 1) * Math.PI * 2) / pts;
          const x1 = Math.cos(a) * outR, y1 = Math.sin(a) * outR;
          const cx = Math.cos(aMid) * inR * 0.45, cy = Math.sin(aMid) * inR * 0.45;
          const x2 = Math.cos(aNext) * outR, y2 = Math.sin(aNext) * outR;
          if (i === 0) ctx.moveTo(x1, y1);
          ctx.quadraticCurveTo(cx, cy, x2, y2);
        }
        ctx.closePath();
        ctx.fill();

      } else if (type === 'sparks') {
        const count = Math.max(2, Math.min(32, Math.round((Number(L.count) || 12) * intensity)));
        const dist = size * (Number(L.dist) || 1.15);
        const spread = Number.isFinite(Number(L.spreadAngle)) ? Number(L.spreadAngle) : Math.PI * 2;
        const sLen = size * (Number(L.length) || 0.16);
        const style = L.style || 'needle';
        const travel = easeOutCubic(lp);
        for (let i = 0; i < count; i++) {
          const a = spread >= Math.PI * 1.95
            ? hash01(lSeed + i * 11.3) * Math.PI * 2
            : (hash01(lSeed + i * 11.3) - 0.5) * spread;
          const d = dist * (0.35 + hash01(lSeed + i * 5.7) * 0.85) * travel;
          const px = Math.cos(a) * d;
          const py = Math.sin(a) * d;
          const c = i % 3 === 0 ? col2 : col;
          if (style === 'star') {
            drawStarSpark(ctx, px, py, Math.max(2, sLen * 0.28 * (1 - lp * 0.5)), c, lAlpha);
          } else if (style === 'ember' || style === 'droplet') {
            // Elongated glowing teardrop ember (ZERO flat round dots!)
            const er = Math.max(2, sLen * (style === 'droplet' ? 0.22 : 0.16) * (1 - lp * 0.55));
            const eg = ctx.createRadialGradient(px, py, 0, px, py, er * 2.2);
            eg.addColorStop(0, '#ffffff');
            eg.addColorStop(0.35, c);
            eg.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.globalAlpha = lAlpha * 0.85;
            ctx.fillStyle = eg;
            ctx.beginPath();
            ctx.arc(px, py, er * 2.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.save();
            ctx.translate(px, py);
            ctx.rotate(a);
            ctx.globalAlpha = lAlpha;
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.moveTo(er * 1.6, 0);
            ctx.quadraticCurveTo(0, -er * 0.55, -er * 1.8, 0);
            ctx.quadraticCurveTo(0, er * 0.55, er * 1.6, 0);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          } else {
            ctx.globalAlpha = lAlpha * 0.9;
            ctx.strokeStyle = c;
            ctx.lineWidth = Math.max(1.2, (Number(L.thickness) || 2.6) * (1 - lp * 0.55));
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(px - Math.cos(a) * sLen * (1 - lp * 0.55), py - Math.sin(a) * sLen * (1 - lp * 0.55));
            ctx.stroke();
          }
        }
      }
    } finally {
      ctx.restore();
    }
  }
}

export function drawVfxPreset(ctx, fx, prog, detailScale = 1.0) {
  if (!fx || !Number.isFinite(fx.x) || !Number.isFinite(fx.y)) return;
  const p = Math.max(0, Math.min(1, Number.isFinite(prog) ? prog : 0));
  const preset = fx.preset || 'nova_burst';
  const size = Math.max(18, (Number.isFinite(fx.size) ? Math.abs(fx.size) : 150) * 1.45);
  const color = typeof fx.color === 'string' && fx.color ? fx.color : '#00f0ff';
  const color2 = typeof fx.color2 === 'string' && fx.color2 ? fx.color2 : '#ffffff';
  const rawIntensity = Math.max(0.5, Math.min(2.2, Number.isFinite(fx.intensity) ? fx.intensity : 1.15));
  const intensity = Math.max(0.35, rawIntensity * Math.max(0.35, Math.min(1, detailScale)));
  const seed = Number.isFinite(fx.seed) ? fx.seed : 1;
  const fade = Math.pow(1 - p, 1.25);

  ctx.save();
  try {
    ctx.translate(fx.x, fx.y);
    if (Number.isFinite(fx.angle) && fx.angle) ctx.rotate(fx.angle);
    const fxSX = Number.isFinite(Number(fx.scaleX)) && Number(fx.scaleX) !== 0 ? Number(fx.scaleX) : 1;
    const fxSY = Number.isFinite(Number(fx.scaleY)) && Number(fx.scaleY) !== 0 ? Number(fx.scaleY) : 1;
    if (fxSX !== 1 || fxSY !== 1) ctx.scale(fxSX, fxSY);

    // =========================================================================
    // 0. FREEFORM COMPOSABLE VFX LAYERS (100% Freedom AI VFX Composer!)
    // =========================================================================
    if (Array.isArray(fx.layers) && fx.layers.length > 0) {
      drawCustomVfxLayers(ctx, fx, p, size, color, color2, intensity, seed);
      return;
    }

    // =========================================================================
    // 1. CRESCENT SLASH — Sculpted Anime Sword Wave (Ref: Image 9)
    // =========================================================================
    if (preset === 'crescent_slash') {
      const sweep = easeOutQuint(Math.min(1, p * 1.55));
      const tailLag = easeInOutQuad(Math.max(0, (p - 0.12) / 0.88));
      const startA = -1.65 + tailLag * 1.85;
      const endA = -1.65 + sweep * 3.15;
      const r = size * (0.86 + p * 0.14);

      // Pass 1: Deep translucent contrast sweep base (gives anime weight)
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = fade * 0.42;
      ctx.fillStyle = '#0a1222';
      traceSculptedCrescent(ctx, r * 0.96, startA, endA, size * 0.42 * (1 - p * 0.35), {
        serrate: size * 0.08, freq: 6, phase: p * 6, skew: 0.7,
      });
      ctx.fill();

      // Pass 2: Additive wide outer aura
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fade * 0.48;
      ctx.fillStyle = color;
      traceSculptedCrescent(ctx, r * 1.03, startA, endA, size * 0.46 * (1 - p * 0.4), {
        serrate: size * 0.09, freq: 5, phase: p * 5 + 1, skew: 0.72,
      });
      ctx.fill();

      // Pass 3: Main vivid energy blade body
      ctx.globalAlpha = fade * 0.9;
      ctx.fillStyle = color;
      traceSculptedCrescent(ctx, r, startA + 0.06, endA, size * 0.28 * (1 - p * 0.45), {
        serrate: size * 0.065, freq: 8, phase: p * 8, skew: 0.78,
      });
      ctx.fill();

      // Pass 4: Pure white-hot razor leading rim
      ctx.globalAlpha = fade;
      ctx.fillStyle = color2;
      traceSculptedCrescent(ctx, r * 1.015, startA + 0.22, endA, size * 0.085 * (1 - p * 0.45), {
        serrate: 0, skew: 0.85,
      });
      ctx.fill();

      // Pass 5: Detached tangential wind/speed streaks + glowing sparks
      const streaks = Math.round(6 * intensity);
      for (let i = 0; i < streaks; i++) {
        const a0 = startA + hash01(seed + i * 3.1) * Math.max(0.2, endA - startA);
        const arcLen = 0.28 + hash01(seed + i * 7.3) * 0.42;
        const rr = r * (0.68 + hash01(seed + i * 5.2) * 0.42);
        ctx.globalAlpha = fade * 0.78;
        ctx.strokeStyle = i % 2 === 0 ? color2 : color;
        ctx.lineWidth = Math.max(1.2, (2.6 - p * 1.5));
        ctx.beginPath();
        ctx.arc(0, 0, rr, a0, Math.min(endA, a0 + arcLen));
        ctx.stroke();
      }
      const spCount = Math.round(12 * intensity);
      for (let i = 0; i < spCount; i++) {
        const a = startA + hash01(seed + i * 13) * Math.max(0.2, endA - startA);
        const rr = r * (0.65 + hash01(seed + i * 17) * 0.42) + p * size * 0.14;
        drawStarSpark(ctx, Math.cos(a) * rr, Math.sin(a) * rr, (2.5 + hash01(seed + i) * 3.5) * fade, i % 2 === 0 ? color2 : color, fade * 0.95);
      }

    // =========================================================================
    // 2. FLAME SLASH — Charred Black-Rim Fire Crescent (Ref: Image 3)
    // =========================================================================
    } else if (preset === 'flame_slash') {
      const sweep = easeOutQuint(Math.min(1, p * 1.45));
      const tailLag = easeInOutQuad(Math.max(0, (p - 0.1) / 0.9));
      const startA = -1.75 + tailLag * 1.7;
      const endA = -1.75 + sweep * 3.35;
      const r = size * (0.88 + p * 0.12);
      const fireMain = color === '#00f0ff' ? '#ff6a00' : color;
      const fireCore = '#fff6cc';

      // Pass 1: Charred dark-smoke/soot outer backing (signature anime flame look!)
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = fade * 0.85;
      ctx.fillStyle = '#1c0703';
      traceSculptedCrescent(ctx, r * 1.03, startA - 0.06, endA + 0.04, size * 0.46 * (1 - p * 0.25), {
        serrate: size * 0.16, freq: 9, phase: p * 10, skew: 0.68,
      });
      ctx.fill();

      // Pass 2: Deep red/orange fire body
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fade * 0.88;
      ctx.fillStyle = fireMain;
      traceSculptedCrescent(ctx, r, startA, endA, size * 0.36 * (1 - p * 0.35), {
        serrate: size * 0.14, freq: 11, phase: p * 12 + 1.2, skew: 0.75,
      });
      ctx.fill();

      // Pass 3: Blazing yellow-white hot core
      ctx.globalAlpha = fade * 0.96;
      ctx.fillStyle = fireCore;
      traceSculptedCrescent(ctx, r * 0.99, startA + 0.18, endA, size * 0.15 * (1 - p * 0.42), {
        serrate: size * 0.05, freq: 8, phase: p * 9, skew: 0.82,
      });
      ctx.fill();

      // Pass 4: Swirling ember arcs & flying sparks
      const embers = Math.round(16 * intensity);
      for (let i = 0; i < embers; i++) {
        const a = startA - 0.35 + hash01(seed + i * 6.7) * (endA - startA + 0.45);
        const rr = r * (0.52 + hash01(seed + i * 4.3) * 0.58) + p * size * 0.16;
        ctx.globalAlpha = fade * 0.9;
        ctx.strokeStyle = i % 3 === 0 ? fireCore : fireMain;
        ctx.lineWidth = Math.max(1.5, 3.2 * fade);
        ctx.beginPath();
        ctx.arc(0, 0, rr, a, a + 0.14 + hash01(seed + i) * 0.16);
        ctx.stroke();
      }

    // =========================================================================
    // 3. WATER SLASH — Glossy Liquid Crescent + Droplets (Ref: Image 4)
    // =========================================================================
    } else if (preset === 'water_slash') {
      const sweep = easeOutCubic(Math.min(1, p * 1.45));
      const tailLag = easeInOutQuad(Math.max(0, (p - 0.15) / 0.85));
      const startA = -1.9 + tailLag * 1.85;
      const endA = -1.9 + sweep * 3.85;
      const r = size * (0.85 + p * 0.12);
      const waterCol = color;

      // Pass 1: Deep ocean shadow outline
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = fade * 0.85;
      ctx.fillStyle = '#08203c';
      traceSculptedCrescent(ctx, r * 1.02, startA, endA, size * 0.34 * (1 - p * 0.32), {
        serrate: size * 0.11, freq: 7, phase: p * 7, skew: 0.65,
      });
      ctx.fill();

      // Pass 2: Vivid cel-shaded water body
      ctx.globalAlpha = fade * 0.92;
      ctx.fillStyle = waterCol;
      traceSculptedCrescent(ctx, r, startA + 0.03, endA, size * 0.25 * (1 - p * 0.38), {
        serrate: size * 0.095, freq: 8, phase: p * 8 + 0.6, skew: 0.72,
      });
      ctx.fill();

      // Pass 3: Glossy bright specular foam highlights
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = fade * 0.95;
      ctx.fillStyle = color2;
      traceSculptedCrescent(ctx, r * 1.01, startA + 0.16, endA, size * 0.075 * (1 - p * 0.42), {
        serrate: size * 0.02, freq: 6, phase: p * 6, skew: 0.8,
      });
      ctx.fill();

      // Pass 4: Detached liquid splash droplets orbiting inward & outward
      const drops = Math.round(14 * intensity);
      for (let i = 0; i < drops; i++) {
        const a = startA + hash01(seed + i * 9.3) * Math.max(0.4, endA - startA + 0.6);
        const rr = r * (0.42 + hash01(seed + i * 3.7) * 0.68) + p * size * 0.12;
        const dr = (3.5 + hash01(seed + i * 5.1) * 6.5) * fade;
        const dx = Math.cos(a) * rr;
        const dy = Math.sin(a) * rr;
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(a + Math.PI * 0.5);
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = fade * 0.9;
        ctx.fillStyle = waterCol;
        ctx.beginPath();
        ctx.ellipse(0, 0, dr * 1.4, dr * 0.72, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = color2;
        ctx.beginPath();
        ctx.ellipse(dr * 0.25, -dr * 0.15, dr * 0.55, dr * 0.25, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

    // =========================================================================
    // 4. VOID VORTEX — Tilted 3D Dark Liquid Plasma Ring (Ref: Image 7)
    // =========================================================================
    } else if (preset === 'void_vortex') {
      const grow = easeOutCubic(Math.min(1, p * 1.5));
      ctx.save();
      ctx.scale(1, 0.58);
      ctx.rotate(p * 2.8);

      // Deep abyssal liquid interior
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = fade * 0.82;
      const gDark = ctx.createRadialGradient(0, 0, size * 0.15, 0, 0, size * 0.92 * grow);
      gDark.addColorStop(0, '#07040e');
      gDark.addColorStop(0.72, '#1a0830');
      gDark.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gDark;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, size * 0.92 * grow), 0, Math.PI * 2);
      ctx.fill();

      // Swirling blazing rim crescents around the ring
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 2; k++) {
        const off = k * Math.PI + p * 3.5;
        ctx.globalAlpha = fade * 0.85;
        ctx.fillStyle = color;
        traceSculptedCrescent(ctx, size * 0.86 * grow, off, off + 2.55, size * 0.24 * (1 - p * 0.3), {
          serrate: size * 0.04, freq: 5, phase: p * 6, skew: 0.72,
        });
        ctx.fill();

        ctx.globalAlpha = fade;
        ctx.fillStyle = color2;
        traceSculptedCrescent(ctx, size * 0.88 * grow, off + 0.35, off + 2.4, size * 0.085 * (1 - p * 0.35), {
          skew: 0.82,
        });
        ctx.fill();
      }
      ctx.restore();

    // =========================================================================
    // 5. INK IMPACT — Directional Anime Energy Shock + Razor Streaks (Zero Flat Sun!)
    // =========================================================================
    } else if (preset === 'ink_impact') {
      const grow = easeOutQuint(Math.min(1, p * 1.55));

      // Soft dark contrast halo
      ctx.globalCompositeOperation = 'source-over';
      const darkR = Math.max(8, size * 0.72 * grow);
      const dg = ctx.createRadialGradient(0, 0, 0, 0, 0, darkR);
      dg.addColorStop(0, 'rgba(8,6,14,0.85)');
      dg.addColorStop(0.55, 'rgba(8,6,14,0.35)');
      dg.addColorStop(1, 'rgba(8,6,14,0)');
      ctx.globalAlpha = fade;
      ctx.fillStyle = dg;
      ctx.beginPath();
      ctx.arc(0, 0, darkR, 0, Math.PI * 2);
      ctx.fill();

      // Razor-thin directional ink/energy speed needles
      ctx.globalCompositeOperation = 'lighter';
      const streaks = Math.round(16 * intensity);
      for (let i = 0; i < streaks; i++) {
        const a = (i / streaks) * Math.PI * 2 + (hash01(seed + i * 3.1) - 0.5) * 0.25;
        const r0 = size * (0.12 + hash01(seed + i * 7.3) * 0.18) * grow;
        const r1 = size * (0.75 + hash01(seed + i * 5.7) * 0.65) * grow;
        const w = Math.max(1.2, size * (0.022 + hash01(seed + i * 9.1) * 0.028) * (1 - p * 0.65));
        ctx.save();
        ctx.rotate(a);
        const sg = ctx.createLinearGradient(r0, 0, r1, 0);
        sg.addColorStop(0, 'rgba(255,255,255,0)');
        sg.addColorStop(0.35, i % 2 === 0 ? color2 : color);
        sg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.globalAlpha = fade * 0.92;
        ctx.fillStyle = sg;
        ctx.beginPath();
        ctx.moveTo(r0, 0);
        ctx.quadraticCurveTo((r0 + r1) * 0.5, -w, r1, 0);
        ctx.quadraticCurveTo((r0 + r1) * 0.5, w, r0, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      drawFlyingSparks(ctx, Math.round(18 * intensity), size * 1.4, p, seed + 22, color, color2, fade);

    // =========================================================================
    // 6. LIGHTNING STRIKE — High-Frequency Flickering Bolts + Thin Micro-Sparks
    // =========================================================================
    } else if (preset === 'lightning_strike') {
      const grow = easeOutCubic(Math.min(1, p * 1.75));

      // Pass 1: Soft radial electric ozone glow (NO solid circles!)
      ctx.globalCompositeOperation = 'lighter';
      const glowR = Math.max(6, size * 0.92);
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.22, color2);
      grad.addColorStop(0.5, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade * (0.7 + 0.25 * Math.sin(p * 48));
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();

      // Pass 2: Fast-flickering multi-branch jagged lightning bolts
      const bolts = Math.round(7 * intensity);
      const flickerSeed = seed + Math.floor(p * 18) * 23.7;
      for (let b = 0; b < bolts; b++) {
        const baseA = (b / bolts) * Math.PI * 2 + hash01(flickerSeed + b * 2.1) * 0.5;
        const maxLen = size * (0.72 + hash01(flickerSeed + b * 5.3) * 0.62) * grow;
        const pts = [[0, 0]];
        for (let s = 1; s <= 7; s++) {
          const t = s / 7;
          const jitter = (hash01(flickerSeed + b * 17 + s * 13) - 0.5) * 0.68;
          const a = baseA + jitter * (1 - t * 0.2);
          pts.push([Math.cos(a) * maxLen * t, Math.sin(a) * maxLen * t]);
        }
        ctx.globalAlpha = fade * 0.78;
        ctx.fillStyle = color;
        traceSculptedBolt(ctx, pts, size * 0.042 * (1 - p * 0.45));
        ctx.fill();
        ctx.globalAlpha = fade;
        ctx.fillStyle = '#ffffff';
        traceSculptedBolt(ctx, pts, size * 0.016 * (1 - p * 0.4));
        ctx.fill();

        // Thin forked sub-arc branching off mid-bolt
        if (b % 2 === 0 && pts.length > 4) {
          const mid = pts[3];
          const fPts = [mid];
          const fa = baseA + (b % 4 === 0 ? 0.55 : -0.55);
          for (let k = 1; k <= 3; k++) {
            const kt = k / 3;
            fPts.push([
              mid[0] + Math.cos(fa + (hash01(flickerSeed + b + k * 7) - 0.5) * 0.5) * maxLen * 0.38 * kt,
              mid[1] + Math.sin(fa + (hash01(flickerSeed + b + k * 7) - 0.5) * 0.5) * maxLen * 0.38 * kt,
            ]);
          }
          ctx.globalAlpha = fade * 0.85;
          ctx.strokeStyle = color2;
          ctx.lineWidth = Math.max(0.9, size * 0.012);
          ctx.beginPath();
          ctx.moveTo(fPts[0][0], fPts[0][1]);
          for (let k = 1; k < fPts.length; k++) ctx.lineTo(fPts[k][0], fPts[k][1]);
          ctx.stroke();
        }
      }
      // Razor-thin crackling micro-sparks
      drawFlyingSparks(ctx, Math.round(22 * intensity), size * 1.25, p, flickerSeed + 12, color, '#ffffff', fade);

    // =========================================================================
    // 7. SPIRAL BEAM — Piercing Core + 3D Coiling Ribbons (Ref: Image 1 & 2)
    // =========================================================================
    } else if (preset === 'spiral_beam') {
      const len = size * 2.4;
      const grow = easeOutCubic(Math.min(1, p * 2.3));
      const curLen = len * grow;

      ctx.globalCompositeOperation = 'lighter';
      // Muzzle burst + shock ring
      drawStarSpark(ctx, 0, 0, size * 0.24 * fade, color2, fade);
      ctx.globalAlpha = fade * 0.75;
      ctx.strokeStyle = color;
      ctx.lineWidth = 3 * fade;
      ctx.beginPath();
      ctx.ellipse(size * 0.08, 0, size * 0.1 * grow, size * 0.34 * grow, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Piercing tapered energy spear core
      const spearG = ctx.createLinearGradient(0, 0, curLen, 0);
      spearG.addColorStop(0, color2);
      spearG.addColorStop(0.55, color);
      spearG.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade * 0.88;
      ctx.fillStyle = spearG;
      ctx.beginPath();
      ctx.moveTo(0, -size * 0.14 * (1 - p * 0.4));
      ctx.lineTo(curLen, 0);
      ctx.lineTo(0, size * 0.14 * (1 - p * 0.4));
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = fade;
      ctx.fillStyle = color2;
      ctx.beginPath();
      ctx.moveTo(0, -size * 0.055 * (1 - p * 0.4));
      ctx.lineTo(curLen * 0.88, 0);
      ctx.lineTo(0, size * 0.055 * (1 - p * 0.4));
      ctx.closePath();
      ctx.fill();

      // 2 Coiling 3D variable-width ribbons wrapping around the beam!
      for (let strand = 0; strand < 2; strand++) {
        const pts = [];
        const steps = 26;
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const x = t * curLen;
          const amp = size * 0.34 * (1 - t * 0.55) * Math.sin(Math.min(1, t * 4) * Math.PI * 0.5);
          const y = Math.sin(t * Math.PI * 5.2 - p * 12 + strand * Math.PI) * amp;
          pts.push([x, y]);
        }
        ctx.globalAlpha = fade * (strand === 0 ? 0.9 : 0.7);
        ctx.fillStyle = strand === 0 ? color : color2;
        traceSculptedBolt(ctx, pts, size * 0.068 * (1 - p * 0.35));
        ctx.fill();
      }

    // =========================================================================
    // 8. COMET TRAIL — Painterly Flowing Energy Wake (Zero Hard Circles/Triangles!)
    // =========================================================================
    } else if (preset === 'comet_trail') {
      const len = size * 2.1;
      const headX = len * easeOutCubic(p) * 0.32;
      ctx.globalCompositeOperation = 'lighter';

      // Soft radial-gradient plasma wake (melts seamlessly, zero circle rims!)
      const puffs = 7;
      for (let i = puffs; i >= 0; i--) {
        const t = i / puffs;
        const px = headX - t * len * 0.8;
        const py = Math.sin(t * Math.PI * 2.4 - p * 9) * size * 0.13 * t;
        const pr = Math.max(6, size * (0.34 * (1 - t * 0.65)) * (1 - p * 0.25));
        const pg = ctx.createRadialGradient(px, py, 0, px, py, pr);
        pg.addColorStop(0, i === 0 ? '#ffffff' : color2);
        pg.addColorStop(0.35, color);
        pg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = fade * (0.55 * (1 - t * 0.55));
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fill();
      }

      // Continuous flowing S-curve luminous ribbon
      const grad = ctx.createLinearGradient(headX - len * 0.92, 0, headX + size * 0.25, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.45, color);
      grad.addColorStop(0.88, color2);
      grad.addColorStop(1, '#ffffff');
      ctx.globalAlpha = fade * 0.92;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(headX + size * 0.28, 0);
      ctx.quadraticCurveTo(headX - len * 0.18, -size * 0.2, headX - len * 0.92, 0);
      ctx.quadraticCurveTo(headX - len * 0.18, size * 0.2, headX + size * 0.28, 0);
      ctx.closePath();
      ctx.fill();

      // White-hot tapered core needle
      ctx.globalAlpha = fade;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(headX + size * 0.26, 0);
      ctx.quadraticCurveTo(headX - len * 0.08, -size * 0.065, headX - len * 0.45, 0);
      ctx.quadraticCurveTo(headX - len * 0.08, size * 0.065, headX + size * 0.26, 0);
      ctx.closePath();
      ctx.fill();

      // Fine needle dust sparks
      drawFlyingSparks(ctx, Math.round(10 * intensity), size * 0.95, p, seed + 17, color, color2, fade * 0.85);

    // =========================================================================
    // 9. RIBBON WAVE — Silky Flowing Multi-Strand Wind/Energy Stream (Zero Blocky Poly!)
    // =========================================================================
    } else if (preset === 'ribbon_wave') {
      const len = size * 2.25;
      const segs = 36;
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      for (let strand = 0; strand < 3; strand++) {
        const phase = strand * 1.7 + seed;
        const ampMul = 0.22 - strand * 0.04;
        const grad = ctx.createLinearGradient(-len * 0.45, 0, len * 0.55, 0);
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(0.25, color);
        grad.addColorStop(0.75, strand === 0 ? color2 : color);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(1.2, size * (strand === 0 ? 0.055 : 0.026) * (1 - p * 0.45));
        ctx.globalAlpha = fade * (strand === 0 ? 0.92 : 0.58);
        ctx.beginPath();
        for (let i = 0; i <= segs; i++) {
          const t = i / segs;
          const rx = -len * 0.45 + t * len;
          const ry = Math.sin(t * Math.PI * (2.6 + strand * 0.5) - p * 12 + phase) * size * ampMul * Math.sin(t * Math.PI);
          if (i === 0) ctx.moveTo(rx, ry);
          else ctx.lineTo(rx, ry);
        }
        ctx.stroke();
      }
      drawFlyingSparks(ctx, Math.round(10 * intensity), size * 0.9, p, seed + 41, color, color2, fade * 0.75);

    // =========================================================================
    // 10. FLAME ERUPTION — Licking Organic Flame Tongues + Heat Glow (Zero Hard Circles!)
    // =========================================================================
    } else if (preset === 'flame_eruption') {
      const grow = easeOutCubic(p);

      // Pass 1: Soft radial-gradient charred heat haze
      ctx.globalCompositeOperation = 'source-over';
      const hazeR = Math.max(10, size * (0.55 + grow * 0.65));
      const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, hazeR);
      sg.addColorStop(0, 'rgba(40,8,4,0.72)');
      sg.addColorStop(0.6, 'rgba(28,6,4,0.28)');
      sg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade;
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, hazeR, 0, Math.PI * 2);
      ctx.fill();

      // Pass 2: Blazing core bloom + radiating sinuous licking flame tongues
      ctx.globalCompositeOperation = 'lighter';
      const glowR = Math.max(8, size * (0.42 + grow * 0.72));
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.22, color2);
      grad.addColorStop(0.55, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade * 0.88;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();

      const tongues = Math.round(11 * intensity);
      for (let i = 0; i < tongues; i++) {
        const a = (i / tongues) * Math.PI * 2 + (hash01(seed + i * 3.1) - 0.5) * 0.35;
        const len = size * (0.55 + hash01(seed + i * 7.3) * 0.62) * grow;
        const w = size * (0.1 + hash01(seed + i * 5.1) * 0.08) * (1 - p * 0.5);
        const curl = (hash01(seed + i * 11.7) - 0.5) * len * 0.45;
        ctx.save();
        ctx.rotate(a);
        const tg = ctx.createLinearGradient(0, 0, len, 0);
        tg.addColorStop(0, color2);
        tg.addColorStop(0.45, color);
        tg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = fade * 0.86;
        ctx.fillStyle = tg;
        ctx.beginPath();
        ctx.moveTo(0, -w * 0.5);
        ctx.quadraticCurveTo(len * 0.48, -w + curl * 0.4, len, curl);
        ctx.quadraticCurveTo(len * 0.48, w + curl * 0.4, 0, w * 0.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      drawFlyingSparks(ctx, Math.round(20 * intensity), size * 1.4, p, seed + 77, color, color2, fade);

    // =========================================================================
    // 11. CRYSTAL BURST — Multi-Faceted Razor Shards
    // =========================================================================
    } else if (preset === 'crystal_burst') {
      const grow = easeOutCubic(Math.min(1, p * 1.45));
      ctx.globalCompositeOperation = 'lighter';
      const glowR = Math.max(2, size * (0.35 + grow * 0.75));
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
      grad.addColorStop(0, color2);
      grad.addColorStop(0.3, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade * 0.85;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();

      const count = Math.round(16 * intensity);
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2 + (hash01(seed + i) - 0.5) * 0.32;
        const len = size * (0.5 + hash01(seed + i * 3) * 0.72) * grow;
        const w = size * (0.055 + hash01(seed + i * 7) * 0.085) * (1 - p * 0.42);
        const dist = len * (0.16 + p * 0.48);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const x0 = dist - len * 0.4;
        const x1 = dist + len * 0.65;
        ctx.globalAlpha = fade * 0.92;
        ctx.fillStyle = i % 3 === 0 ? color2 : color;
        ctx.beginPath();
        ctx.moveTo(x0 * ca, x0 * sa);
        ctx.lineTo(dist * ca + w * sa, dist * sa - w * ca);
        ctx.lineTo(x1 * ca, x1 * sa);
        ctx.lineTo(dist * ca - w * sa, dist * sa + w * ca);
        ctx.closePath();
        ctx.fill();
        const hx0 = dist - len * 0.15;
        const hx1 = dist + len * 0.1;
        const hx2 = dist + len * 0.58;
        const hw = w * 0.38;
        ctx.globalAlpha = fade * 0.85;
        ctx.fillStyle = color2;
        ctx.beginPath();
        ctx.moveTo(hx0 * ca, hx0 * sa);
        ctx.lineTo(hx1 * ca + hw * sa, hx1 * sa - hw * ca);
        ctx.lineTo(hx2 * ca, hx2 * sa);
        ctx.closePath();
        ctx.fill();
      }
      drawFlyingSparks(ctx, Math.round(14 * intensity), size * 1.2, p, seed + 50, color, color2, fade);

    // =========================================================================
    // 12. NOVA BURST — Anime Star-Flare + Triple Shockwave
    // =========================================================================
    } else if (preset === 'nova_burst') {
      const grow = easeOutQuint(p);
      ctx.globalCompositeOperation = 'lighter';
      const glowR = Math.max(2, size * (0.42 + grow * 0.75));
      const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, glowR);
      grad.addColorStop(0, color2);
      grad.addColorStop(0.28, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade * 0.92;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();

      const rays = Math.round(12 * intensity);
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2 + p * 0.2;
        const isMain = i % 3 === 0;
        const len = size * (isMain ? 1.42 : 0.78) * grow;
        const w = size * (isMain ? 0.1 : 0.045) * (1 - p * 0.62);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const tail = -len * 0.18;
        ctx.globalAlpha = fade * (isMain ? 0.96 : 0.72);
        ctx.fillStyle = isMain ? color2 : color;
        ctx.beginPath();
        ctx.moveTo(tail * ca, tail * sa);
        ctx.lineTo(w * sa, -w * ca);
        ctx.lineTo(len * ca, len * sa);
        ctx.lineTo(-w * sa, w * ca);
        ctx.closePath();
        ctx.fill();
      }
      for (let r = 0; r < 3; r++) {
        ctx.globalAlpha = fade * (0.85 - r * 0.2);
        ctx.strokeStyle = r === 1 ? color2 : color;
        ctx.lineWidth = Math.max(1.2, (6 - r * 1.6) * (1 - p * 0.75));
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1, size * grow * (1.05 - r * 0.22)), 0, Math.PI * 2);
        ctx.stroke();
      }
      drawFlyingSparks(ctx, Math.round(16 * intensity), size * 1.25, p, seed + 99, color, color2, fade);

    // =========================================================================
    // 13. BLACKHOLE PULSE — Singularity + Accretion Rings
    // =========================================================================
    } else if (preset === 'blackhole_pulse') {
      const pulse = Math.sin(p * Math.PI);
      const coreR = Math.max(4, size * 0.36 * (0.65 + pulse * 0.45));
      ctx.globalCompositeOperation = 'lighter';
      const glowR = Math.max(coreR + 2, size * 1.15);
      const grad = ctx.createRadialGradient(0, 0, coreR * 0.4, 0, 0, glowR);
      grad.addColorStop(0, color2);
      grad.addColorStop(0.32, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = fade * 0.9;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, glowR, 0, Math.PI * 2);
      ctx.fill();

      for (let r = 0; r < 3; r++) {
        ctx.save();
        ctx.rotate(r * 1.05 + p * 2.8 * (r % 2 === 0 ? 1 : -1));
        ctx.scale(1, 0.34);
        ctx.globalAlpha = fade * 0.92;
        ctx.strokeStyle = r === 0 ? color2 : color;
        ctx.lineWidth = r === 0 ? 4.5 : 3;
        ctx.beginPath();
        ctx.arc(0, 0, size * (0.68 + r * 0.18), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = Math.min(1, fade * 1.5);
      ctx.fillStyle = '#05050a';
      ctx.beginPath();
      ctx.arc(0, 0, coreR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = color2;
      ctx.lineWidth = 2.5;
      ctx.stroke();

    // =========================================================================
    // 14. CROSS IMPACT — High-Speed Elongated X-Cut Flash
    // =========================================================================
    } else if (preset === 'cross_impact') {
      const grow = easeOutQuint(p);
      ctx.globalCompositeOperation = 'lighter';
      for (const rot of [-0.48, 0.48]) {
        ctx.save();
        ctx.rotate(rot);
        const len = size * 1.55 * grow;
        const w = size * 0.14 * (1 - p * 0.65);
        ctx.globalAlpha = fade * 0.88;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(-len, 0);
        ctx.lineTo(0, -w * 2.0);
        ctx.lineTo(len, 0);
        ctx.lineTo(0, w * 2.0);
        ctx.closePath();
        ctx.fill();
        ctx.globalAlpha = fade;
        ctx.fillStyle = color2;
        ctx.beginPath();
        ctx.moveTo(-len * 0.92, 0);
        ctx.lineTo(0, -w * 0.65);
        ctx.lineTo(len * 0.92, 0);
        ctx.lineTo(0, w * 0.65);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = fade * 0.8;
      ctx.strokeStyle = color2;
      ctx.lineWidth = Math.max(1.5, 4.5 * (1 - p));
      ctx.beginPath();
      ctx.arc(0, 0, size * grow * 0.82, 0, Math.PI * 2);
      ctx.stroke();
      drawFlyingSparks(ctx, Math.round(14 * intensity), size * 1.25, p, seed + 33, color, color2, fade);
    }
  } catch (err) {
    console.warn('[VFX Preset Error]', preset, err);
  } finally {
    ctx.restore();
  }
}
