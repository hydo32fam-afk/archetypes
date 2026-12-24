/**
 * Unified Shape Registry (Single Source of Truth for Custom Shapes)
 *
 * Persists shapes in localStorage (`archetypes_global_shapes_v1`) with backward
 * compatibility for legacy shapes (auto-assigns stable `id`, preserves `points`,
 * `edges`, `filledFaces`, `strokeColor`, `fill`).
 *
 * Provides reactive `onChange(fn)` listeners so AI Forge, Shape Box, My Custom,
 * and Arena Builder all stay 100% in sync!
 */

import { extractClosedFaces } from '../game/shapeUtils.js';

const SHAPE_REGISTRY_KEY = 'archetypes_global_shapes_v1';

class ShapeRegistry {
  constructor() {
    this.shapes = [];
    this.listeners = new Set();
    this._load();
  }

  _normalize(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const points = Array.isArray(raw.points) ? raw.points : [];
    if (points.length < 1) return null;
    return {
      id: raw.id || `shp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      name: String(raw.name || '도형').trim().slice(0, 24),
      points: points.map((p) => [Number(p[0]) || 0, Number(p[1]) || 0]),
      edges: Array.isArray(raw.edges) ? raw.edges.map((e) => [Number(e[0]), Number(e[1])]) : [],
      filledFaces: Array.isArray(raw.filledFaces) ? raw.filledFaces : [],
      strokeColor: raw.strokeColor || '#00f0ff',
      fill: Boolean(raw.fill),
      updatedAt: raw.updatedAt || Date.now(),
    };
  }

  _load() {
    try {
      const saved = JSON.parse(localStorage.getItem(SHAPE_REGISTRY_KEY) || '[]');
      if (Array.isArray(saved)) {
        this.shapes = saved.map((s) => this._normalize(s)).filter(Boolean);
      }
    } catch (_) {}
  }

  _save() {
    try {
      localStorage.setItem(SHAPE_REGISTRY_KEY, JSON.stringify(this.shapes));
    } catch (_) {}
    for (const fn of this.listeners) {
      try { fn(this.getAll()); } catch (_) {}
    }
  }

  onChange(fn) {
    this.listeners.add(fn);
  }

  getAll() {
    return this.shapes.slice();
  }

  getById(id) {
    return this.shapes.find((s) => s.id === id) || null;
  }

  getByName(name) {
    return this.shapes.find((s) => s.name === name) || null;
  }

  /**
   * Save a new shape OR update an existing shape (by `id` or `editingName`).
   */
  save(rawShape, editingIdOrName = null) {
    const clean = this._normalize(rawShape);
    if (!clean) return null;

    let idx = -1;
    if (editingIdOrName) {
      idx = this.shapes.findIndex((s) => s.id === editingIdOrName || s.name === editingIdOrName);
    } else if (rawShape.id) {
      idx = this.shapes.findIndex((s) => s.id === rawShape.id);
    }

    if (idx >= 0) {
      clean.id = this.shapes[idx].id;
      clean.updatedAt = Date.now();
      this.shapes[idx] = clean;
    } else {
      let uniqueName = clean.name;
      let n = 2;
      while (this.shapes.some((s) => s.name === uniqueName)) {
        uniqueName = `${clean.name}_${n++}`;
      }
      clean.name = uniqueName;
      clean.updatedAt = Date.now();
      this.shapes.push(clean);
    }

    this._save();
    return clean;
  }

  remove(idOrName) {
    const before = this.shapes.length;
    this.shapes = this.shapes.filter((s) => s.id !== idOrName && s.name !== idOrName);
    if (this.shapes.length !== before) this._save();
  }

  rename(idOrName, newName) {
    const cleanName = String(newName || '').trim().slice(0, 24);
    if (!cleanName) return false;
    const target = this.shapes.find((s) => s.id === idOrName || s.name === idOrName);
    if (!target || target.name === cleanName) return false;
    if (this.shapes.some((s) => s !== target && s.name === cleanName)) return false;
    target.name = cleanName;
    target.updatedAt = Date.now();
    this._save();
    return true;
  }

  makeSvg(shapeObj) {
    const points = Array.isArray(shapeObj) ? shapeObj : shapeObj?.points;
    if (!Array.isArray(points) || points.length < 1) return '';
    const edges = Array.isArray(shapeObj?.edges) ? shapeObj.edges : null;
    const filledFaces = Array.isArray(shapeObj?.filledFaces) ? shapeObj.filledFaces : null;
    const strokeCol = shapeObj?.strokeColor || 'currentColor';
    const fill = shapeObj?.fill ? (shapeObj?.strokeColor || 'rgba(255,255,255,0.85)') : 'none';
    const ptsStr = points.map(([nx, ny]) => `${(12 + nx * 9).toFixed(1)},${(12 + ny * 9).toFixed(1)}`).join(' ');
    let inner = '';
    if (filledFaces && filledFaces.length > 0) {
      for (const ff of filledFaces) {
        if (!Array.isArray(ff.indices) || ff.indices.length < 3) continue;
        const fStr = ff.indices
          .filter((idx) => points[idx])
          .map((idx) => `${(12 + points[idx][0] * 9).toFixed(1)},${(12 + points[idx][1] * 9).toFixed(1)}`)
          .join(' ');
        inner += `<polygon points="${fStr}" fill="${ff.color || '#00f0ff'}" fill-opacity="0.82" stroke="none"/>`;
      }
    } else if (fill !== 'none' && points.length >= 3) {
      if (edges && edges.length > 0) {
        const faces = extractClosedFaces(points, edges);
        for (const face of faces) {
          const fStr = face.map((idx) => `${(12 + points[idx][0] * 9).toFixed(1)},${(12 + points[idx][1] * 9).toFixed(1)}`).join(' ');
          inner += `<polygon points="${fStr}" fill="${fill}" fill-opacity="0.78" stroke="none"/>`;
        }
      } else {
        inner += `<polygon points="${ptsStr}" fill="${fill}" fill-opacity="0.78" stroke="none"/>`;
      }
    }
    if (edges && edges.length > 0) {
      for (const [a, b] of edges) {
        if (!points[a] || !points[b]) continue;
        const x1 = (12 + points[a][0] * 9).toFixed(1);
        const y1 = (12 + points[a][1] * 9).toFixed(1);
        const x2 = (12 + points[b][0] * 9).toFixed(1);
        const y2 = (12 + points[b][1] * 9).toFixed(1);
        inner += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${strokeCol}" stroke-width="1.8" stroke-linecap="round"/>`;
      }
    } else if (points.length >= 2) {
      inner += `<polygon points="${ptsStr}" fill="none" stroke="${strokeCol}" stroke-width="1.8" stroke-linejoin="round"/>`;
    }
    return `<svg viewBox="0 0 24 24">${inner}</svg>`;
  }
}

export const shapeRegistry = new ShapeRegistry();
