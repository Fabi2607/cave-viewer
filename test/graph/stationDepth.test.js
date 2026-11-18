import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { computeStationDepths } from '../../src/graph/stationDepth.js';
import { parseLox } from '../../src/parsers/therionlox.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtures = join(__dirname, '../fixtures');

const SURFACE = 0x01, SPLAY = 0x04;
const st = (x, y, z = 0) => ({ x, y, z, flags: 0 });
const leg = (a, b, flags = 0) => ({
  fromX: a.x, fromY: a.y, fromZ: a.z,
  toX: b.x, toY: b.y, toZ: b.z, flags,
});

describe('computeStationDepths', () => {
  it('measures each cave system from its own highest station', () => {
    // System 1 tops out at 1800, system 2 at 1500
    const A = st(0, 1800), B = st(10, 1750), C = st(20, 1600);
    const D = st(500, 1500), E = st(510, 1420);
    const stations = new Map(Object.entries({ A, B, C, D, E }));
    const d = computeStationDepths(stations, [leg(A, B), leg(B, C), leg(D, E)]);
    expect(d.get('A')).toBe(0);
    expect(d.get('B')).toBeCloseTo(50);
    expect(d.get('C')).toBeCloseTo(200);
    expect(d.get('D')).toBe(0);
    expect(d.get('E')).toBeCloseTo(80);
  });

  it('uses the highest connected station even when it lies above the entrance', () => {
    const entrance = { ...st(0, 1400), flags: 0x04 };
    const aven = st(5, 1500), low = st(10, 1300);
    const stations = new Map(Object.entries({ entrance, aven, low }));
    const d = computeStationDepths(stations, [leg(entrance, aven), leg(entrance, low)]);
    expect(d.get('aven')).toBe(0);
    expect(d.get('entrance')).toBeCloseTo(100);
    expect(d.get('low')).toBeCloseTo(200);
  });

  it('does not join systems through surface legs', () => {
    const A = st(0, 1800), B = st(0, 1700), C = st(100, 1500), D = st(100, 1450);
    const stations = new Map(Object.entries({ A, B, C, D }));
    const d = computeStationDepths(stations, [leg(A, B), leg(C, D), leg(B, C, SURFACE)]);
    expect(d.get('C')).toBe(0);
    expect(d.get('D')).toBeCloseTo(50);
  });

  it('gives splay ends the depth of their system without raising its reference', () => {
    const A = st(0, 1000), B = st(0, 990);
    const up = st(0, 1020);                       // splay into a high aven
    const stations = new Map(Object.entries({ A, B, up }));
    const d = computeStationDepths(stations, [leg(A, B), leg(A, up, SPLAY)]);
    expect(d.get('A')).toBe(0);
    expect(d.get('B')).toBeCloseTo(10);
    expect(d.get('up')).toBe(0);                  // above the reference → clamped
    const low = st(0, 970);
    stations.set('low', low);
    const d2 = computeStationDepths(stations, [leg(A, B), leg(B, low, SPLAY)]);
    expect(d2.get('low')).toBeCloseTo(30);
  });

  it('treats equated stations at the same point as one node', () => {
    const A = st(0, 100), B1 = st(0, 80), B2 = st(0, 80), C = st(0, 50);
    const stations = new Map(Object.entries({ A, B1, B2, C }));
    const d = computeStationDepths(stations, [leg(A, B1), leg(B2, C)]);
    expect(d.get('B2')).toBeCloseTo(20);
    expect(d.get('C')).toBeCloseTo(50);
  });

  it('gives unconnected stations depth 0', () => {
    const stations = new Map([['lone', st(0, 5)]]);
    expect(computeStationDepths(stations, []).get('lone')).toBe(0);
  });

  it('matches a single reference height for a one-system fixture', () => {
    const buf = readFileSync(join(fixtures, 'Maulwurfstunnel_Seitengang.lox'));
    const data = parseLox(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    let top = -Infinity;
    for (const l of data.legs) if (!(l.flags & (SPLAY | SURFACE))) top = Math.max(top, l.fromY, l.toY);
    const d = computeStationDepths(data.stations, data.legs);
    expect(d.size).toBe(data.stations.size);
    for (const [name, s] of data.stations) expect(d.get(name)).toBeCloseTo(Math.max(0, top - s.y), 6);
  });
});
