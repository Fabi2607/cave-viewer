import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { computeEntranceDistances } from '../../src/graph/entranceDistance.js';
import { parseSurvex3d, STN_ENTRANCE } from '../../src/parsers/survex3d.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtures = join(__dirname, '../fixtures');

const ENT = STN_ENTRANCE;
const leg = (a, b, flags = 0) => ({
  fromX: a.x, fromY: a.y, fromZ: a.z,
  toX: b.x, toY: b.y, toZ: b.z, flags,
});

describe('computeEntranceDistances', () => {
  it('returns 0 for an entrance and the cumulative path length elsewhere', () => {
    const A = { x: 0, y: 0, z: 0, flags: ENT };
    const B = { x: 3, y: 0, z: 0, flags: 0 };       // 3 m from A
    const C = { x: 3, y: 4, z: 0, flags: 0 };       // 4 m from B
    const stations = new Map([['A', A], ['B', B], ['C', C]]);
    const legs = [leg(A, B), leg(B, C)];

    const d = computeEntranceDistances(stations, legs);
    expect(d.get('A')).toBe(0);
    expect(d.get('B')).toBeCloseTo(3);
    expect(d.get('C')).toBeCloseTo(7);
  });

  it('picks the nearest of multiple entrances', () => {
    const A = { x: 0, y: 0, z: 0, flags: ENT };
    const M = { x: 10, y: 0, z: 0, flags: 0 };
    const B = { x: 12, y: 0, z: 0, flags: ENT };     // entrance 2 m past M
    const stations = new Map([['A', A], ['M', M], ['B', B]]);
    const legs = [leg(A, M), leg(M, B)];

    const d = computeEntranceDistances(stations, legs);
    expect(d.get('M')).toBeCloseTo(2); // via B (2 m), not A (10 m)
  });

  it('ignores splay legs and leaves disconnected stations absent', () => {
    const A = { x: 0, y: 0, z: 0, flags: ENT };
    const S = { x: 1, y: 0, z: 0, flags: 0 };        // only reachable via a splay
    const Z = { x: 99, y: 0, z: 0, flags: 0 };        // not connected at all
    const stations = new Map([['A', A], ['S', S], ['Z', Z]]);
    const legs = [leg(A, S, 0x04 /* LEG_SPLAY */)];

    const d = computeEntranceDistances(stations, legs);
    expect(d.get('A')).toBe(0);
    expect(d.has('S')).toBe(false);
    expect(d.has('Z')).toBe(false);
  });

  it('handles a real survey: entrances are 0, every distance >= depth-free lower bound', () => {
    const buf = readFileSync(join(fixtures, 'Maulwurfstunnel_Seitengang.3d'));
    const { stations, legs } = parseSurvex3d(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)
    );
    const d = computeEntranceDistances(stations, legs);

    for (const [name, st] of stations) {
      if (st.flags & ENT) expect(d.get(name)).toBe(0);
    }
    // Path distance can never be shorter than straight-line distance to the
    // nearest entrance.
    const entrances = [...stations].filter(([, s]) => s.flags & ENT).map(([, s]) => s);
    if (entrances.length) {
      for (const [name, st] of stations) {
        const dist = d.get(name);
        if (dist == null) continue;
        const straight = Math.min(...entrances.map(e =>
          Math.hypot(e.x - st.x, e.y - st.y, e.z - st.z)));
        expect(dist).toBeGreaterThanOrEqual(straight - 1e-6);
      }
    }
  });
});

describe('computeEntranceDistances on equated stations', () => {
  it('gives every name at the same point the same distance', () => {
    const E = { x: 0, y: 0, z: 0, flags: ENT };
    const A1 = { x: 5, y: 0, z: 0, flags: 0 };
    const A2 = { x: 5, y: 0, z: 0, flags: 0 };   // equated with A1, no shot between them
    const B = { x: 5, y: 7, z: 0, flags: 0 };
    const stations = new Map([['E', E], ['a.1', A1], ['b.1', A2], ['B', B]]);
    const d = computeEntranceDistances(stations, [leg(E, A1), leg(A2, B)]);
    expect(d.get('a.1')).toBeCloseTo(5);
    expect(d.get('b.1')).toBeCloseTo(5);
    expect(d.get('B')).toBeCloseTo(12);
  });
});
