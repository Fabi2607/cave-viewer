import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseSurvex3d } from '../../src/parsers/survex3d.js';
import { parseLox } from '../../src/parsers/therionlox.js';
import { computeWalls, RING_SEGMENTS, SRC_SCRAP, SRC_SPLAY, SRC_LRUD, SRC_APPROX } from '../../src/renderer/walls.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtures = join(__dirname, '../fixtures');
function loadFixture(name) {
  const buf = readFileSync(join(fixtures, name));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

const leg = (a, b, flags = 0) => ({ fromX: a[0], fromY: a[1], fromZ: a[2], toX: b[0], toY: b[1], toZ: b[2], flags });

function radiusAround(w, center, axis = 'x') {
  // Mean distance from the axis line through `center` of all vertices lying in the plane at center
  const p = w.positions;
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
    const w = computeWalls({ legs });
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
    const w = computeWalls({ legs: [leg([0, 0, -10], [0, 0, 0])], stations, lrud });
    expect(w.legSources).toEqual([SRC_LRUD]);
    let maxX = -Infinity, minX = Infinity;
    for (let i = 0; i < w.positions.length; i += 3) {
      if (Math.abs(w.positions[i + 2]) > 1e-6) continue; // ring at station a only
      maxX = Math.max(maxX, w.positions[i]); minX = Math.min(minX, w.positions[i]);
    }
    expect(maxX).toBeCloseTo(4, 3);
    expect(minX).toBeCloseTo(-1, 3);
  });

  it('approximates walls when there is no data at all', () => {
    const w = computeWalls({ legs: [leg([0, 0, 0], [5, 0, 0]), leg([5, 0, 0], [5, 0, 5])] });
    expect(w.legSources).toEqual([SRC_APPROX, SRC_APPROX]);
    expect(w.indices.length).toBeGreaterThan(0);
    // two tubes + two end caps
    expect(w.indices.length / 3).toBe(2 * 2 * RING_SEGMENTS + 2 * (2 * 2 * RING_SEGMENTS + RING_SEGMENTS));
  });

  it('closes junctions with a hull', () => {
    const legs = [leg([0, 0, 0], [5, 0, 0]), leg([0, 0, 0], [-5, 0, 0]), leg([0, 0, 0], [0, 0, 5])];
    const w = computeWalls({ legs });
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
});
