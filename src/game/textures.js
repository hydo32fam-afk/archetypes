/**
 * Procedural Animated Texture / Skin System for Canvas 2D
 *
 * Works with ANY clipped path (player body, custom polygon, weapon prop, projectile):
 *   ctx.save();
 *   // trace path...
 *   ctx.clip();
 *   fillWithTexture(ctx, textureName, radius, color, color2, nowMs);
 *   ctx.restore();
 *
 * Available textures:
 *   - 'cosmic'  : Deep space nebula + drifting galaxy glow + twinkling stars
 *   - 'plasma'  : Pulsing neon energy core + concentric plasma waves
 *   - 'magma'   : Obsidian crust + glowing lava veins pulsing with heat
 *   - 'crystal' : Faceted ice/prism sheen + diagonal specular glints
 *   - 'cyber'   : Dark tech surface + scrolling neon scanlines & grid
 *   - 'void'    : Abyssal dark core + swirling event-horizon rim
 *   - 'aurora'  : Flowing multi-hue ethereal aurora waves
 *   - 'gold'    : Metallic luxury gold gradient + sweeping specular shimmer
 */

export function fillWithTexture(ctx, textureName, radius, color = '#00f0ff', color2 = '#ff4d6d', nowMs = 0) {
  const r = Math.max(8, Number.isFinite(radius) ? radius : 24);
  const t = (nowMs || 0) * 0.001;

  if (textureName === 'cosmic') {
    const g = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.05, 0, 0, r * 1.25);
    g.addColorStop(0, color);
    g.addColorStop(0.45, color2);
    g.addColorStop(1, '#070414');
    ctx.fillStyle = g;
    ctx.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3);

    // Drifting nebula band
    ctx.save();
    ctx.rotate(0.55 + Math.sin(t * 0.5) * 0.15);
    const neb = ctx.createLinearGradient(-r, -r * 0.3, r, r * 0.3);
    neb.addColorStop(0, 'rgba(0,0,0,0)');
    neb.addColorStop(0.5, color);
    neb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.38;
    ctx.fillStyle = neb;
    ctx.fillRect(-r * 1.4, -r * 0.35, r * 2.8, r * 0.7);
    ctx.restore();

    // Twinkling stars
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 12; i++) {
      const a = i * 2.39996;
      const d = ((i * 0.37) % 0.88) * r;
      const sx = Math.cos(a + t * 0.08) * d;
      const sy = Math.sin(a + t * 0.08) * d;
      const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 3.2 + i * 1.7));
      ctx.globalAlpha = tw;
      ctx.fillStyle = i % 3 === 0 ? color : '#ffffff';
      ctx.beginPath();
      ctx.arc(sx, sy, 0.8 + (i % 3) * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    return true;
  }

  if (textureName === 'plasma') {
    const pulse = 0.85 + Math.sin(t * 5) * 0.15;
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r * 1.2);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, color);
    g.addColorStop(0.8, color2);
    g.addColorStop(1, '#080810');
    ctx.fillStyle = g;
    ctx.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3);

    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      const rr = ((t * 0.7 + i * 0.33) % 1) * r * 1.15 * pulse;
      ctx.globalAlpha = 0.65 * (1 - rr / (r * 1.2));
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(1, rr), 0, Math.PI * 2);
      ctx.stroke();
    }
    return true;
  }

  if (textureName === 'magma') {
    const g = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 1.2);
    g.addColorStop(0, '#3a0d06');
    g.addColorStop(1, '#120505');
    ctx.fillStyle = g;
    ctx.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3);

    ctx.globalCompositeOperation = 'lighter';
    const heat = 0.65 + 0.35 * Math.sin(t * 4);
    ctx.strokeStyle = color || '#ff5500';
    ctx.lineWidth = Math.max(1.6, r * 0.09);
    ctx.globalAlpha = heat;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55);
      ctx.lineTo(Math.cos(a + 0.35) * r * 1.2, Math.sin(a + 0.35) * r * 1.2);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffdd66';
    ctx.globalAlpha = heat * 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.25, 0, Math.PI * 2);
    ctx.fill();
    return true;
  }

  if (textureName === 'crystal') {
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, color);
    g.addColorStop(0.75, color2);
    g.addColorStop(1, '#0c1828');
    ctx.fillStyle = g;
    ctx.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3);

    // Specular facet triangles
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.22 + 0.14 * Math.sin(t * 3);
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.6);
    ctx.lineTo(r * 0.4, -r);
    ctx.lineTo(-r * 0.2, r * 0.3);
    ctx.closePath();
    ctx.fill();

    // Sweeping glint
    const sweep = ((t * 0.8) % 2 - 1) * r * 1.6;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(sweep - r * 0.15, -r * 1.5, r * 0.3, r * 3);
    return true;
  }

  if (textureName === 'cyber') {
    ctx.fillStyle = '#090b12';
    ctx.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3);

    ctx.strokeStyle = color;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.45;
    const step = Math.max(5, r * 0.32);
    const off = (t * 18) % step;
    const lim = r * 1.5;
    ctx.beginPath();
    for (let x = -lim; x <= lim; x += step) {
      ctx.moveTo(x, -lim);
      ctx.lineTo(x, lim);
    }
    for (let y = -lim + off; y <= lim; y += step) {
      ctx.moveTo(-lim, y);
      ctx.lineTo(lim, y);
    }
    ctx.stroke();
    return true;
  }

  if (textureName === 'void') {
    const g = ctx.createRadialGradient(0, 0, r * 0.15, 0, 0, r * 1.2);
    g.addColorStop(0, '#020205');
    g.addColorStop(0.55, '#120624');
    g.addColorStop(0.85, color);
    g.addColorStop(1, color2);
    ctx.fillStyle = g;
    ctx.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3);

    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.65;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, t * 2.5, t * 2.5 + Math.PI * 1.3);
    ctx.stroke();
    return true;
  }

  if (textureName === 'aurora') {
    const shift = Math.sin(t * 1.8) * r * 0.5;
    const g = ctx.createLinearGradient(-r + shift, -r, r + shift, r);
    g.addColorStop(0, '#0b1024');
    g.addColorStop(0.3, color);
    g.addColorStop(0.65, color2);
    g.addColorStop(1, '#102838');
    ctx.fillStyle = g;
    ctx.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3);
    return true;
  }

  if (textureName === 'gold') {
    const shimmer = Math.sin(t * 2.6) * 0.25;
    const g = ctx.createLinearGradient(-r, -r, r, r);
    g.addColorStop(0, '#5a3a08');
    g.addColorStop(Math.max(0.1, 0.35 + shimmer), '#ffd866');
    g.addColorStop(Math.min(0.9, 0.55 + shimmer), '#fff7cc');
    g.addColorStop(1, '#8c5a10');
    ctx.fillStyle = g;
    ctx.fillRect(-r * 1.5, -r * 1.5, r * 3, r * 3);
    return true;
  }

  return false;
}
