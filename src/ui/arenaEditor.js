/**
 * Custom Arena (Map) Registry & Interactive Canvas Editor
 * Supports:
 * - Grid toggle, grid size, snap-to-grid
 * - Wall placement (drag rectangle)
 * - Custom Shape placement (from Shape Box) as obstacle/decoration
 * - Special Zones: Heal Zone (힐링 장판), Hide/Stealth Zone (숨기 장판), Damage Zone (데미지 장판)
 * - Erase tool, Save / Load / Delete / Share to Showcase
 */

import { extractClosedFaces } from '../game/shapeUtils.js';

const ARENAS_STORAGE_KEY = 'archetypes_custom_arenas_v1';

export class ArenaRegistry {
  constructor() {
    this.arenas = [];
    this.listeners = new Set();
    this._load();
  }

  _load() {
    try {
      const saved = JSON.parse(localStorage.getItem(ARENAS_STORAGE_KEY) || '[]');
      if (Array.isArray(saved)) this.arenas = saved;
    } catch (_) {}
  }

  _save() {
    try {
      localStorage.setItem(ARENAS_STORAGE_KEY, JSON.stringify(this.arenas));
    } catch (_) {}
    for (const fn of this.listeners) fn(this.arenas);
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  getAll() {
    return this.arenas.slice();
  }

  getById(id) {
    return this.arenas.find((a) => a.id === id) || null;
  }

  saveArena(arena) {
    const clean = {
      id: arena.id || `arena-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: String(arena.name || '커스텀 전장').trim().slice(0, 24),
      width: arena.width || 1600,
      height: arena.height || 1000,
      walls: Array.isArray(arena.walls) ? arena.walls : [],
      shapes: Array.isArray(arena.shapes) ? arena.shapes : [],
      zones: Array.isArray(arena.zones) ? arena.zones : [],
      spawns: {
        A: Array.isArray(arena.spawns?.A) ? arena.spawns.A : [],
        B: Array.isArray(arena.spawns?.B) ? arena.spawns.B : [],
      },
      updatedAt: Date.now(),
    };
    const idx = this.arenas.findIndex((a) => a.id === clean.id);
    if (idx >= 0) this.arenas[idx] = clean;
    else this.arenas.unshift(clean);
    this._save();
    return clean;
  }

  removeArena(id) {
    this.arenas = this.arenas.filter((a) => a.id !== id);
    this._save();
  }
}

export const arenaRegistry = new ArenaRegistry();

/**
 * Generates a crisp 16:10 vector SVG minimap thumbnail for any custom arena.
 */
export function makeArenaThumbnailSvg(arena) {
  if (!arena) return '';
  const W = arena.width || 1600;
  const H = arena.height || 1000;
  const vw = 160, vh = 100;
  const sx = (x) => ((x / W) * vw).toFixed(1);
  const sy = (y) => ((y / H) * vh).toFixed(1);
  let inner = `<rect x="0" y="0" width="${vw}" height="${vh}" fill="#08080c" stroke="#262632" stroke-width="1.5"/>`;

  // Subtle grid lines
  for (let gx = 20; gx < vw; gx += 20) {
    inner += `<line x1="${gx}" y1="0" x2="${gx}" y2="${vh}" stroke="rgba(255,255,255,0.05)" stroke-width="0.6"/>`;
  }
  for (let gy = 20; gy < vh; gy += 20) {
    inner += `<line x1="0" y1="${gy}" x2="${vw}" y2="${gy}" stroke="rgba(255,255,255,0.05)" stroke-width="0.6"/>`;
  }

  // Zones
  for (const z of arena.zones || []) {
    const col = z.kind === 'heal' ? '#22ff88' : z.kind === 'hide' ? '#88aaff' : '#ff4d6d';
    if (z.w > 0 && z.h > 0) {
      inner += `<rect x="${sx(z.x)}" y="${sy(z.y)}" width="${sx(z.w)}" height="${sy(z.h)}" fill="${col}" fill-opacity="0.28" stroke="${col}" stroke-width="1"/>`;
    } else {
      inner += `<circle cx="${sx(z.x)}" cy="${sy(z.y)}" r="${sx(z.radius || 90)}" fill="${col}" fill-opacity="0.28" stroke="${col}" stroke-width="1"/>`;
    }
  }

  // Walls
  for (const w of arena.walls || []) {
    inner += `<rect x="${sx(w.x)}" y="${sy(w.y)}" width="${sx(w.w)}" height="${sy(w.h)}" fill="rgba(255,255,255,0.22)" stroke="#ffffff" stroke-width="1.2"/>`;
  }

  // Placed Shapes
  for (const sh of arena.shapes || []) {
    const pts = sh.points || [];
    if (pts.length >= 2) {
      const sc = ((sh.scale || 2.0) * 28 / W) * vw;
      const cx = (sh.x / W) * vw;
      const cy = (sh.y / H) * vh;
      const pStr = pts.map(([px, py]) => `${(cx + px * sc).toFixed(1)},${(cy + py * sc).toFixed(1)}`).join(' ');
      inner += `<polygon points="${pStr}" fill="${sh.strokeColor || sh.color || '#00f0ff'}" fill-opacity="0.35" stroke="${sh.strokeColor || sh.color || '#00f0ff'}" stroke-width="1"/>`;
    }
  }

  // Spawns
  for (const sp of arena.spawns?.A || []) {
    inner += `<circle cx="${sx(sp.x)}" cy="${sy(sp.y)}" r="2.8" fill="#00f0ff"/>`;
  }
  for (const sp of arena.spawns?.B || []) {
    inner += `<circle cx="${sx(sp.x)}" cy="${sy(sp.y)}" r="2.8" fill="#ffbb33"/>`;
  }

  return `<svg viewBox="0 0 ${vw} ${vh}" style="width:100%;height:100%;display:block;">${inner}</svg>`;
}

export function initArenaEditor({ getGlobalShapes, onShareArena }) {
  const canvas = document.getElementById('arena-editor-canvas');
  const ctx = canvas?.getContext('2d');
  const nameInput = document.getElementById('arena-name');
  const toolBtns = document.querySelectorAll('.arena-tool');
  const showGridEl = document.getElementById('arena-show-grid');
  const gridSnapEl = document.getElementById('arena-grid-snap');
  const mirrorEl = document.getElementById('arena-mirror');
  const gridSizeEl = document.getElementById('arena-grid-size');
  const shapeSelectEl = document.getElementById('arena-shape-select');
  const zoneRadiusEl = document.getElementById('arena-zone-radius');
  const btnUndo = document.getElementById('arena-undo');
  const btnRedo = document.getElementById('arena-redo');
  const btnClear = document.getElementById('arena-clear');
  const btnSave = document.getElementById('arena-save');
  const btnShare = document.getElementById('arena-share');
  const statusEl = document.getElementById('arena-status');

  if (!canvas || !ctx) return { refreshShapes: () => {}, loadArena: () => {} };

  const WORLD_W = 1600;
  const WORLD_H = 1000;

  let activeTool = 'wall'; // 'wall' | 'shape' | 'heal' | 'hide' | 'damage' | 'spawnA' | 'spawnB' | 'erase'
  let currentId = null;
  let walls = [];   // { x, y, w, h, color }
  let shapes = [];  // { x, y, scale, points, edges, fill, color, name }
  let zones = [];   // { kind: 'heal'|'hide'|'damage', x, y, w, h }
  let spawns = { A: [], B: [] };

  let dragStart = null;
  let dragCurr = null;

  // Undo / Redo History Stack
  let history = [];
  let historyIdx = -1;

  function cloneState() {
    return {
      walls: walls.map((w) => ({ ...w })),
      shapes: shapes.map((s) => ({ ...s })),
      zones: zones.map((z) => ({ ...z })),
      spawns: {
        A: spawns.A.map((p) => ({ ...p })),
        B: spawns.B.map((p) => ({ ...p })),
      },
    };
  }

  function pushHistory() {
    history = history.slice(0, historyIdx + 1);
    history.push(cloneState());
    if (history.length > 40) history.shift();
    historyIdx = history.length - 1;
    syncHistoryBtns();
  }

  function restoreHistory(idx) {
    if (idx < 0 || idx >= history.length) return;
    historyIdx = idx;
    const snap = history[historyIdx];
    walls = snap.walls.map((w) => ({ ...w }));
    shapes = snap.shapes.map((s) => ({ ...s }));
    zones = snap.zones.map((z) => ({ ...z }));
    spawns = {
      A: snap.spawns.A.map((p) => ({ ...p })),
      B: snap.spawns.B.map((p) => ({ ...p })),
    };
    syncHistoryBtns();
    draw();
  }

  function syncHistoryBtns() {
    if (btnUndo) btnUndo.disabled = historyIdx <= 0;
    if (btnRedo) btnRedo.disabled = historyIdx < 0 || historyIdx >= history.length - 1;
  }

  btnUndo?.addEventListener('click', () => restoreHistory(historyIdx - 1));
  btnRedo?.addEventListener('click', () => restoreHistory(historyIdx + 1));

  window.addEventListener('keydown', (e) => {
    const screen = document.querySelector('[data-screen="map-editor"]');
    if (!screen || screen.classList.contains('hidden')) return;
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) restoreHistory(historyIdx + 1);
      else restoreHistory(historyIdx - 1);
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      restoreHistory(historyIdx + 1);
    }
  });

  function refreshShapes() {
    if (!shapeSelectEl) return;
    const list = getGlobalShapes?.() || [];
    shapeSelectEl.innerHTML = '';
    if (list.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '(도형 상자 비어있음)';
      shapeSelectEl.appendChild(opt);
      return;
    }
    for (const s of list) {
      const opt = document.createElement('option');
      opt.value = s.name;
      opt.textContent = s.name;
      shapeSelectEl.appendChild(opt);
    }
  }

  function loadArena(arena) {
    if (!arena) {
      currentId = null;
      walls = [];
      shapes = [];
      zones = [];
      spawns = { A: [], B: [] };
      if (nameInput) nameInput.value = '';
    } else {
      currentId = arena.id;
      walls = (arena.walls || []).map((w) => ({ ...w }));
      shapes = (arena.shapes || []).map((s) => ({ ...s }));
      zones = (arena.zones || []).map((z) => ({ ...z }));
      spawns = {
        A: Array.isArray(arena.spawns?.A) ? arena.spawns.A.map((p) => ({ ...p })) : [],
        B: Array.isArray(arena.spawns?.B) ? arena.spawns.B.map((p) => ({ ...p })) : [],
      };
      if (nameInput) nameInput.value = arena.name || '';
    }
    refreshShapes();
    history = [];
    historyIdx = -1;
    pushHistory();
    draw();
  }

  toolBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTool = btn.dataset.tool;
      toolBtns.forEach((b) => b.classList.toggle('active', b === btn));
      if (activeTool === 'shape') refreshShapes();
    });
  });

  function getGridStep() {
    const divs = Math.max(4, parseInt(gridSizeEl?.value || '16', 10) || 16);
    return WORLD_W / divs;
  }

  function toWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    let wx = ((clientX - rect.left) / rect.width) * WORLD_W;
    let wy = ((clientY - rect.top) / rect.height) * WORLD_H;
    wx = Math.max(0, Math.min(WORLD_W, wx));
    wy = Math.max(0, Math.min(WORLD_H, wy));
    if (gridSnapEl?.checked) {
      const step = getGridStep();
      wx = Math.round(wx / step) * step;
      wy = Math.round(wy / step) * step;
    }
    return { x: Math.round(wx), y: Math.round(wy) };
  }

  function sx(wx) { return (wx / WORLD_W) * canvas.width; }
  function sy(wy) { return (wy / WORLD_H) * canvas.height; }

  function draw() {
    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#070709';
    ctx.fillRect(0, 0, w, h);

    // Grid
    if (!showGridEl || showGridEl.checked) {
      const step = getGridStep();
      ctx.strokeStyle = 'rgba(255,255,255,0.1)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= WORLD_W; x += step) {
        ctx.beginPath(); ctx.moveTo(sx(x), 0); ctx.lineTo(sx(x), h); ctx.stroke();
      }
      for (let y = 0; y <= WORLD_H; y += step) {
        ctx.beginPath(); ctx.moveTo(0, sy(y)); ctx.lineTo(w, sy(y)); ctx.stroke();
      }
    }

    // Spawn markers preview (custom or default)
    if (spawns.A.length === 0 && spawns.B.length === 0) {
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.font = '10px monospace';
      ctx.fillText('TEAM A (기본)', sx(180), sy(WORLD_H / 2));
      ctx.fillText('TEAM B (기본)', sx(WORLD_W - 260), sy(WORLD_H / 2));
    }
    const drawSpawnList = (list, labelPrefix, color) => {
      list.forEach((sp, i) => {
        const cx = sx(sp.x), cy = sy(sp.y);
        ctx.save();
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.25;
        ctx.beginPath();
        ctx.arc(cx, cy, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = color;
        ctx.font = 'bold 10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${labelPrefix}${i + 1}`, cx, cy + 3);
        ctx.restore();
      });
    };
    drawSpawnList(spawns.A, 'A', '#00f0ff');
    drawSpawnList(spawns.B, 'B', '#ffbb33');

    // Zones (rect or legacy circle)
    for (const z of zones) {
      const color = z.kind === 'heal' ? '#22ff88' : z.kind === 'hide' ? '#88aaff' : '#ff4d6d';
      const label = z.kind === 'heal' ? 'HEAL' : z.kind === 'hide' ? 'HIDE' : 'DMG';
      ctx.save();
      if (z.w > 0 && z.h > 0) {
        const rx = sx(z.x), ry = sy(z.y), rw = sx(z.w), rh = sy(z.h);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.22;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.setLineDash(z.kind === 'hide' ? [5, 4] : []);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(label, rx + rw / 2, ry + rh / 2 + 3);
      } else {
        const cx = sx(z.x);
        const cy = sy(z.y);
        const r = sx(z.radius || 90);
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.22;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.setLineDash(z.kind === 'hide' ? [5, 4] : []);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = color;
        ctx.font = '10px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(label, cx, cy + 3);
      }
      ctx.restore();
    }

    // Walls
    for (const wall of walls) {
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.fillRect(sx(wall.x), sy(wall.y), sx(wall.w), sy(wall.h));
      ctx.strokeRect(sx(wall.x), sy(wall.y), sx(wall.w), sy(wall.h));
    }

    // Placed Custom Shapes
    for (const sh of shapes) {
      const cx = sx(sh.x);
      const cy = sy(sh.y);
      const scalePx = sx((sh.scale || 1.8) * 28);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.strokeStyle = sh.color || '#00f0ff';
      ctx.fillStyle = 'rgba(0, 240, 255, 0.22)';
      ctx.lineWidth = 2;
      const pts = sh.points || [];
      const edges = sh.edges || [];
      if (sh.fill && pts.length >= 3) {
        const faces = edges.length > 0 ? extractClosedFaces(pts, edges) : [pts.map((_, i) => i)];
        for (const face of faces) {
          ctx.beginPath();
          face.forEach((idx, i) => {
            const [px, py] = pts[idx];
            if (i === 0) ctx.moveTo(px * scalePx, py * scalePx);
            else ctx.lineTo(px * scalePx, py * scalePx);
          });
          ctx.closePath();
          ctx.fill();
        }
      }
      if (edges.length > 0) {
        ctx.beginPath();
        for (const [a, b] of edges) {
          if (!pts[a] || !pts[b]) continue;
          ctx.moveTo(pts[a][0] * scalePx, pts[a][1] * scalePx);
          ctx.lineTo(pts[b][0] * scalePx, pts[b][1] * scalePx);
        }
        ctx.stroke();
      } else if (pts.length >= 3) {
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px * scalePx, py * scalePx) : ctx.lineTo(px * scalePx, py * scalePx)));
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Drag preview for Wall & Zones (Heal / Hide / Damage)
    if ((activeTool === 'wall' || activeTool === 'heal' || activeTool === 'hide' || activeTool === 'damage') && dragStart && dragCurr) {
      const x = Math.min(dragStart.x, dragCurr.x);
      const y = Math.min(dragStart.y, dragCurr.y);
      const rw = Math.abs(dragCurr.x - dragStart.x);
      const rh = Math.abs(dragCurr.y - dragStart.y);
      ctx.strokeStyle = activeTool === 'heal' ? '#22ff88' : activeTool === 'hide' ? '#88aaff' : activeTool === 'damage' ? '#ff4d6d' : '#00f0ff';
      ctx.setLineDash([4, 4]);
      ctx.strokeRect(sx(x), sy(y), sx(rw), sy(rh));
      ctx.setLineDash([]);
    }
  }

  canvas.addEventListener('mousedown', (e) => {
    const pt = toWorld(e.clientX, e.clientY);
    if (activeTool === 'wall' || activeTool === 'heal' || activeTool === 'hide' || activeTool === 'damage') {
      dragStart = pt;
      dragCurr = pt;
      draw();
      return;
    }
    if (activeTool === 'shape') {
      const list = getGlobalShapes?.() || [];
      const chosen = list.find((s) => s.name === shapeSelectEl?.value) || list[0];
      if (!chosen) {
        if (statusEl) statusEl.textContent = '도형 상자에 저장된 도형이 없습니다. 먼저 도형을 만들어 주세요.';
        return;
      }
      const baseShape = {
        name: chosen.name,
        x: pt.x,
        y: pt.y,
        scale: 2.0,
        points: chosen.points,
        edges: chosen.edges || [],
        filledFaces: chosen.filledFaces || [],
        strokeColor: chosen.strokeColor || '#00f0ff',
        fill: Boolean(chosen.fill),
        color: chosen.strokeColor || '#00f0ff',
      };
      shapes.push(baseShape);
      if (mirrorEl?.checked && Math.abs(pt.x - WORLD_W / 2) > 20) {
        shapes.push({ ...baseShape, x: WORLD_W - pt.x });
      }
      pushHistory();
      draw();
      return;
    }
    if (activeTool === 'spawnA' || activeTool === 'spawnB') {
      const team = activeTool === 'spawnA' ? 'A' : 'B';
      spawns[team].push({ x: pt.x, y: pt.y });
      if (mirrorEl?.checked) {
        const other = team === 'A' ? 'B' : 'A';
        spawns[other].push({ x: WORLD_W - pt.x, y: pt.y });
      }
      pushHistory();
      draw();
      return;
    }
    if (activeTool === 'erase') {
      const aIdx = spawns.A.findIndex((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= 45);
      if (aIdx >= 0) { spawns.A.splice(aIdx, 1); pushHistory(); draw(); return; }
      const bIdx = spawns.B.findIndex((p) => Math.hypot(p.x - pt.x, p.y - pt.y) <= 45);
      if (bIdx >= 0) { spawns.B.splice(bIdx, 1); pushHistory(); draw(); return; }
      const zIdx = zones.findIndex((z) =>
        (z.w > 0 && z.h > 0)
          ? (pt.x >= z.x && pt.x <= z.x + z.w && pt.y >= z.y && pt.y <= z.y + z.h)
          : (Math.hypot(z.x - pt.x, z.y - pt.y) <= (z.radius || 90))
      );
      if (zIdx >= 0) { zones.splice(zIdx, 1); pushHistory(); draw(); return; }
      const sIdx = shapes.findIndex((s) => Math.hypot(s.x - pt.x, s.y - pt.y) <= 65);
      if (sIdx >= 0) { shapes.splice(sIdx, 1); pushHistory(); draw(); return; }
      const wIdx = walls.findIndex((w) => pt.x >= w.x && pt.x <= w.x + w.w && pt.y >= w.y && pt.y <= w.y + w.h);
      if (wIdx >= 0) { walls.splice(wIdx, 1); pushHistory(); draw(); return; }
    }
  });

  canvas.addEventListener('mousemove', (e) => {
    if (!dragStart) return;
    dragCurr = toWorld(e.clientX, e.clientY);
    draw();
  });

  window.addEventListener('mouseup', () => {
    if (dragStart && dragCurr) {
      const x = Math.min(dragStart.x, dragCurr.x);
      const y = Math.min(dragStart.y, dragCurr.y);
      const rw = Math.abs(dragCurr.x - dragStart.x);
      const rh = Math.abs(dragCurr.y - dragStart.y);
      if (rw >= 20 && rh >= 20) {
        const mirX = WORLD_W - x - rw;
        if (activeTool === 'wall') {
          walls.push({ x, y, w: rw, h: rh, color: '#ffffff' });
          if (mirrorEl?.checked && Math.abs(mirX - x) > 10) {
            walls.push({ x: mirX, y, w: rw, h: rh, color: '#ffffff' });
          }
          pushHistory();
        } else if (activeTool === 'heal' || activeTool === 'hide' || activeTool === 'damage') {
          zones.push({ kind: activeTool, x, y, w: rw, h: rh });
          if (mirrorEl?.checked && Math.abs(mirX - x) > 10) {
            zones.push({ kind: activeTool, x: mirX, y, w: rw, h: rh });
          }
          pushHistory();
        }
      }
    }
    dragStart = null;
    dragCurr = null;
    draw();
  });

  [showGridEl, gridSizeEl].forEach((el) => el?.addEventListener('change', draw));
  btnClear?.addEventListener('click', () => {
    walls = [];
    shapes = [];
    zones = [];
    spawns = { A: [], B: [] };
    pushHistory();
    draw();
  });

  btnSave?.addEventListener('click', () => {
    const saved = arenaRegistry.saveArena({
      id: currentId,
      name: (nameInput?.value || '').trim() || `커스텀 전장 ${arenaRegistry.getAll().length + 1}`,
      width: WORLD_W,
      height: WORLD_H,
      walls,
      shapes,
      zones,
      spawns,
    });
    currentId = saved.id;
    if (statusEl) statusEl.textContent = `'${saved.name}' 전장이 저장되었습니다! (대기실 맵 선택에서 바로 사용 가능)`;
  });

  btnShare?.addEventListener('click', () => {
    const saved = arenaRegistry.saveArena({
      id: currentId,
      name: (nameInput?.value || '').trim() || `커스텀 전장 ${arenaRegistry.getAll().length + 1}`,
      width: WORLD_W,
      height: WORLD_H,
      walls,
      shapes,
      zones,
      spawns,
    });
    currentId = saved.id;
    const ok = onShareArena?.(saved);
    if (statusEl) statusEl.textContent = ok ? `'${saved.name}' 전장을 온라인 쇼케이스에 공유했습니다!` : '온라인 연결 대기 중';
  });

  refreshShapes();
  draw();
  return { refreshShapes, loadArena };
}
