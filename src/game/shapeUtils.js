/**
 * Geometry utilities for custom hand-drawn shapes (points + explicit edges).
 * - extractClosedFaces(points, edges): extracts minimal interior closed polygon loops
 *   from an undirected planar edge graph so Canvas/SVG fills only the true enclosed areas
 *   without bowtie / self-intersection artifacts.
 * - computeShapeMetrics(shape): computes normalized bounds and pixel size at scale=1
 *   so AI can accurately understand the physical size of user-drawn shapes.
 */

export function extractClosedFaces(points, edges) {
  if (!Array.isArray(points) || points.length < 3) return [];
  if (!Array.isArray(edges) || edges.length < 3) return [];

  // Deduplicate valid undirected edges
  const edgeSet = new Set();
  const cleanEdges = [];
  for (const e of edges) {
    if (!Array.isArray(e) || e.length < 2) continue;
    const a = e[0];
    const b = e[1];
    if (a === b || !points[a] || !points[b]) continue;
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (!edgeSet.has(key)) {
      edgeSet.add(key);
      cleanEdges.push([a, b]);
    }
  }

  // Iteratively prune degree-1 vertices (dangling lines/spurs) so they don't break faces
  let activeEdges = cleanEdges;
  let changed = true;
  while (changed) {
    changed = false;
    const deg = new Map();
    for (const [a, b] of activeEdges) {
      deg.set(a, (deg.get(a) || 0) + 1);
      deg.set(b, (deg.get(b) || 0) + 1);
    }
    const next = activeEdges.filter(([a, b]) => deg.get(a) >= 2 && deg.get(b) >= 2);
    if (next.length !== activeEdges.length) {
      activeEdges = next;
      changed = true;
    }
  }

  if (activeEdges.length < 3) return [];

  // Build adjacency list sorted by outgoing angle ascending
  const adj = new Map();
  for (const [a, b] of activeEdges) {
    if (!adj.has(a)) adj.set(a, []);
    if (!adj.has(b)) adj.set(b, []);
    adj.get(a).push(b);
    adj.get(b).push(a);
  }

  for (const [u, neighbors] of adj.entries()) {
    const [ux, uy] = points[u];
    neighbors.sort((v1, v2) => {
      const a1 = Math.atan2(points[v1][1] - uy, points[v1][0] - ux);
      const a2 = Math.atan2(points[v2][1] - uy, points[v2][0] - ux);
      return a1 - a2;
    });
  }

  // Half-edge traversal to extract minimal interior faces
  const visited = new Set();
  const faces = [];
  const maxSteps = activeEdges.length * 2 + 4;

  for (const [u, neighbors] of adj.entries()) {
    for (const v of neighbors) {
      const startKey = `${u}->${v}`;
      if (visited.has(startKey)) continue;

      const loop = [];
      let currU = u;
      let currV = v;
      let steps = 0;
      let closed = false;

      while (steps++ < maxSteps) {
        const key = `${currU}->${currV}`;
        if (visited.has(key)) {
          if (currU === u && currV === v) closed = true;
          break;
        }
        visited.add(key);
        loop.push(currU);

        const nextNeighbors = adj.get(currV);
        if (!nextNeighbors || nextNeighbors.length < 2) break;
        const backIdx = nextNeighbors.indexOf(currU);
        if (backIdx < 0) break;
        // Turn to previous neighbor in angle-sorted order -> minimal interior face (positive shoelace area in y-down)
        const nextW = nextNeighbors[(backIdx - 1 + nextNeighbors.length) % nextNeighbors.length];
        currU = currV;
        currV = nextW;
      }

      if (!closed || loop.length < 3) continue;

      // Shoelace signed area (in y-down screen coords, interior faces have area > 0, outer boundary has area < 0)
      let area2 = 0;
      for (let i = 0; i < loop.length; i++) {
        const [x1, y1] = points[loop[i]];
        const [x2, y2] = points[loop[(i + 1) % loop.length]];
        area2 += x1 * y2 - x2 * y1;
      }

      if (area2 > 1e-4) {
        faces.push(loop);
      }
    }
  }

  return faces;
}

/**
 * Ray-casting point-in-polygon test for clicking inside a closed face (Paint Bucket tool).
 */
export function pointInPolygon(px, py, polygonPts) {
  let inside = false;
  for (let i = 0, j = polygonPts.length - 1; i < polygonPts.length; j = i++) {
    const xi = polygonPts[i][0], yi = polygonPts[i][1];
    const xj = polygonPts[j][0], yj = polygonPts[j][1];
    const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Canonical order-independent key for a closed face (vertex index loop).
 */
export function getFaceKey(faceIndices) {
  return [...faceIndices].sort((a, b) => a - b).join('-');
}

/**
 * Compute bounding box & physical pixel size metrics for a custom shape.
 * In renderer.js, spawnProp scale=1.0 maps normalized 1.0 -> 28px (player diameter = 40px).
 */
export function computeShapeMetrics(shape) {
  const pts = Array.isArray(shape) ? shape : shape?.points;
  if (!Array.isArray(pts) || pts.length === 0) {
    return { widthNorm: 0, heightNorm: 0, widthPxAtScale1: 0, heightPxAtScale1: 0, recommendedPropScale: 1.0 };
  }
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const widthNorm = Math.round((maxX - minX) * 100) / 100;
  const heightNorm = Math.round((maxY - minY) * 100) / 100;
  const widthPxAtScale1 = Math.round(widthNorm * 28);
  const heightPxAtScale1 = Math.round(heightNorm * 28);
  const maxPx = Math.max(widthPxAtScale1, heightPxAtScale1, 1);
  // Recommend a scale that makes the shape ~36-48px (comparable to player diameter 40px)
  const recommendedPropScale = Math.round(Math.max(0.35, Math.min(3.0, 42 / maxPx)) * 100) / 100;

  return {
    minX: Math.round(minX * 100) / 100,
    maxX: Math.round(maxX * 100) / 100,
    minY: Math.round(minY * 100) / 100,
    maxY: Math.round(maxY * 100) / 100,
    widthNorm,
    heightNorm,
    widthPxAtScale1,
    heightPxAtScale1,
    recommendedPropScale,
  };
}
