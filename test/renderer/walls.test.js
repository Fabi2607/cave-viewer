import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseSurvex3d } from '../../src/parsers/survex3d.js';
import { parseLox } from '../../src/parsers/therionlox.js';
import { computeWalls, RING_SEGMENTS, SRC_SCRAP, SRC_SPLAY, SRC_LRUD, SRC_APPROX } from '../../src/renderer/walls.js';
import { cleanScrap } from '../../src/renderer/wallsGeometry.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtures = join(__dirname, '../fixtures');
function loadFixture(name) {
  const buf = readFileSync(join(fixtures, name));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

const leg = (a, b, flags = 0) => ({ fromX: a[0], fromY: a[1], fromZ: a[2], toX: b[0], toY: b[1], toZ: b[2], flags });

// Exact (noise-free) geometry for shape assertions
const exact = data => computeWalls(data, { natural: false });

// Absolute vertex positions (computeWalls returns them relative to `origin`)
function absPositions(w) {
  const p = new Float64Array(w.positions.length);
  for (let i = 0; i < p.length; i++) p[i] = w.positions[i] + w.origin[i % 3];
  return p;
}

// Signed volume enclosed by the mesh (positive when triangles face outward)
function signedVolume(p, idx) {
  let v = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    v += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1])
       - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c])
       + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return v / 6;
}

function radiusAround(w, center, axis = 'x') {
  // Mean distance from the axis line through `center` of all vertices lying in the plane at center
  const p = absPositions(w);
  const ai = { x: 0, y: 1, z: 2 }[axis];
  let sum = 0, n = 0;
  for (let i = 0; i < p.length; i += 3) {
    if (Math.abs(p[i + ai] - center[ai]) > 1e-3) continue;
    const d = [p[i] - center[0], p[i + 1] - center[1], p[i + 2] - center[2]];
    d[ai] = 0;
    sum += Math.hypot(...d); n++;
  }
  return n ? sum / n : NaN;
}

describe('computeWalls', () => {
  it('uses splays for the cross-section where they exist', () => {
    // Straight passage along +X; middle station has 8 splays of 2 m radius
    const legs = [leg([0, 0, 0], [5, 0, 0]), leg([5, 0, 0], [10, 0, 0])];
    for (let k = 0; k < 8; k++) {
      const t = (2 * Math.PI * k) / 8;
      legs.push(leg([5, 0, 0], [5, 2 * Math.sin(t), 2 * Math.cos(t)], 0x04));
    }
    const w = exact({ legs });
    expect(w.legSources).toEqual([SRC_SPLAY, SRC_SPLAY]);
    expect(radiusAround(w, [5, 0, 0])).toBeGreaterThan(1.8);
    expect(radiusAround(w, [5, 0, 0])).toBeLessThanOrEqual(2.0001);
    // End stations have no data: approximated from the splay station
    expect(radiusAround(w, [0, 0, 0])).toBeGreaterThan(1);
    for (const v of w.positions) expect(Number.isFinite(v)).toBe(true);
  });

  it('falls back to LRUD and honours left/right relative to travel direction', () => {
    const stations = new Map([
      ['a', { x: 0, y: 0, z: 0 }], ['b', { x: 0, y: 0, z: -10 }],
    ]);
    // Travelling north (−Z in Three.js space): right is +X (east)
    const lrud = new Map([
      ['a', { l: 1, r: 4, u: 1, d: 1, dirX: 0, dirY: 0, dirZ: -1 }],
      ['b', { l: 1, r: 4, u: 1, d: 1, dirX: 0, dirY: 0, dirZ: -1 }],
    ]);
    // Leg recorded backwards (b → a) must not flip the walls
    const w = exact({ legs: [leg([0, 0, -10], [0, 0, 0])], stations, lrud });
    expect(w.legSources).toEqual([SRC_LRUD]);
    const p = absPositions(w);
    let maxX = -Infinity, minX = Infinity;
    for (let i = 0; i < p.length; i += 3) {
      if (Math.abs(p[i + 2]) > 1e-6) continue; // ring at station a only
      maxX = Math.max(maxX, p[i]); minX = Math.min(minX, p[i]);
    }
    expect(maxX).toBeCloseTo(4, 3);
    expect(minX).toBeCloseTo(-1, 3);
  });

  it('approximates walls when there is no data at all', () => {
    const w = exact({ legs: [leg([0, 0, 0], [5, 0, 0]), leg([5, 0, 0], [5, 0, 5])] });
    expect(w.legSources).toEqual([SRC_APPROX, SRC_APPROX]);
    expect(w.indices.length).toBeGreaterThan(0);
    // two tubes + two end caps
    expect(w.indices.length / 3).toBe(2 * 2 * RING_SEGMENTS + 2 * (2 * 2 * RING_SEGMENTS + RING_SEGMENTS));
  });

  it('closes junctions with a hull', () => {
    const legs = [leg([0, 0, 0], [5, 0, 0]), leg([0, 0, 0], [-5, 0, 0]), leg([0, 0, 0], [0, 0, 5])];
    const w = exact({ legs });
    const tubeAndCapTris = 3 * (2 * RING_SEGMENTS) + 3 * (5 * RING_SEGMENTS);
    expect(w.indices.length / 3).toBeGreaterThan(tubeAndCapTris);
  });

  it('builds walls from the .3d fixture splays', () => {
    const w = computeWalls(parseSurvex3d(loadFixture('Maulwurfstunnel_Seitengang.3d')));
    expect(w.legSources.length).toBe(42);
    expect(w.legSources.every(s => s === SRC_SPLAY)).toBe(true);
    for (const i of w.indices) expect(i).toBeLessThan(w.positions.length / 3);
  });

  it('leaves scrap-enclosed legs to the scraps in the .lox fixture', () => {
    const w = computeWalls(parseLox(loadFixture('Maulwurfstunnel_Seitengang.lox')));
    expect(w.scrapLegs).toBe(42);
    expect(w.legSources.every(s => s === SRC_SCRAP)).toBe(true);
  });

  it('uses LRUD from the .lox when scraps are absent', () => {
    const data = parseLox(loadFixture('Maulwurfstunnel_Seitengang.lox'));
    const w = computeWalls({ ...data, scraps: [] });
    const lrudOrSplay = w.legSources.filter(s => s === SRC_SPLAY || s === SRC_LRUD).length;
    expect(lrudOrSplay).toBe(42);
  });

  it('generated walls face outward', () => {
    const w = exact({ legs: [leg([0, 0, 0], [5, 0, 0]), leg([5, 0, 0], [5, 0, 5])] });
    expect(signedVolume(absPositions(w), w.indices)).toBeGreaterThan(0);
  });

  it('natural mode adds rings and irregularity but stays well-formed', () => {
    const data = { legs: [leg([0, 0, 0], [10, 0, 0]), leg([10, 0, 0], [10, 2, 10])] };
    const plain = exact(data);
    const w = computeWalls(data);
    expect(w.positions.length).toBeGreaterThan(plain.positions.length);
    for (const v of w.positions) expect(Number.isFinite(v)).toBe(true);
    for (let i = 0; i < w.normals.length; i += 3) {
      expect(Math.hypot(w.normals[i], w.normals[i + 1], w.normals[i + 2])).toBeCloseTo(1, 4);
    }
    expect(signedVolume(absPositions(w), w.indices)).toBeGreaterThan(0);
    // Deterministic: same input, same walls
    expect(computeWalls(data).positions).toEqual(w.positions);
  });

  it('keeps positions precise at UTM-sized coordinates', () => {
    const E = 423796, N = -284536;
    const w = exact({ legs: [leg([E, 1400, N], [E + 5, 1400, N])] });
    const p = absPositions(w);
    let minX = Infinity;
    for (let i = 0; i < p.length; i += 3) minX = Math.min(minX, p[i]);
    expect(Math.abs(w.positions[0])).toBeLessThan(100);
    expect(minX).toBeLessThan(E);
  });
});

describe('cleanScrap', () => {
  // Unit cube, 12 triangles, with every other triangle flipped and all vertices duplicated
  const corners = [[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]];
  const faces = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];
  const positions = new Float32Array(faces.length * 9);
  const indices = new Uint32Array(faces.length * 3);
  faces.forEach((f, t) => {
    const tri = t % 2 ? [f[0], f[2], f[1]] : f;
    tri.forEach((c, k) => { positions.set(corners[c], (t * 3 + k) * 3); indices[t * 3 + k] = t * 3 + k; });
  });

  it('welds duplicates and orients all faces outward', () => {
    const r = cleanScrap(positions, indices);
    expect(r.positions.length / 3).toBe(8);
    expect(r.indices.length / 3).toBe(12);
    // Every edge used once in each direction ⇒ consistent winding
    const dir = new Set();
    for (let t = 0; t < r.indices.length; t += 3) {
      for (let e = 0; e < 3; e++) dir.add(`${r.indices[t + e]},${r.indices[t + (e + 1) % 3]}`);
    }
    expect(dir.size).toBe(36);
    expect(signedVolume(r.positions, r.indices)).toBeCloseTo(1, 6);
  });
});

describe('subdivideLongEdges', () => {
  it('splits shared edges consistently (no T-junctions) and keeps winding', async () => {
    const { subdivideLongEdges } = await import('../../src/renderer/wallsGeometry.js');
    // Two triangles sharing a long edge
    const pos = [0, 0, 0, 10, 0, 0, 0, 1, 0, 10, 1, 0];
    const idx = [0, 1, 2, 2, 1, 3];
    const r = subdivideLongEdges(pos, idx, 1);
    const p = r.positions, t = r.indices;
    // every edge ≤ max length
    for (let i = 0; i < t.length; i += 3) for (let e = 0; e < 3; e++) {
      const a = t[i + e] * 3, b = t[i + (e + 1) % 3] * 3;
      expect(Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2])).toBeLessThanOrEqual(1 + 1e-9);
    }
    // closed-boundary check: interior edges appear once in each direction, boundary edges once
    const dirs = new Map();
    for (let i = 0; i < t.length; i += 3) for (let e = 0; e < 3; e++) {
      const k = `${t[i + e]},${t[i + (e + 1) % 3]}`;
      dirs.set(k, (dirs.get(k) ?? 0) + 1);
    }
    for (const [, n] of dirs) expect(n).toBe(1);               // no duplicated directed edge ⇒ consistent winding
    let boundary = 0;
    for (const [k] of dirs) { const [a, b] = k.split(','); if (!dirs.has(`${b},${a}`)) boundary++; }
    let perim = 0;                                             // boundary edges must cover the rectangle perimeter exactly
    for (const [k] of dirs) {
      const [a, b] = k.split(',').map(Number);
      if (dirs.has(`${b},${a}`)) continue;
      perim += Math.hypot(p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1]);
    }
    expect(perim).toBeCloseTo(22, 6);
    // all normals still +Z
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
      const nz = (p[b] - p[a]) * (p[c + 1] - p[a + 1]) - (p[b + 1] - p[a + 1]) * (p[c] - p[a]);
      expect(nz).toBeGreaterThan(0);
    }
    expect(boundary).toBeGreaterThan(4);
  });
});
