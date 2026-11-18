import { describe, it, expect } from 'vitest';
import { buildStationGraph } from '../../src/graph/stationGraph.js';
import { computeSystemTops } from '../../src/graph/stationDepth.js';
import { createSystemDepthField } from '../../src/graph/systemDepthField.js';
import { createDepthScale, createSystemDepthScale, fillDepthColors } from '../../src/renderer/depthColor.js';

const st = (x, y, z = 0) => ({ x, y, z, flags: 0 });
const leg = (a, b, flags = 0) => ({ fromX: a.x, fromY: a.y, fromZ: a.z, toX: b.x, toY: b.y, toZ: b.z, flags });

// Two systems: A (top 1800) at x≈0, B (top 1500) at x≈500
const A1 = st(0, 1800), A2 = st(10, 1600);
const B1 = st(500, 1500), B2 = st(510, 1300);
const stations = new Map(Object.entries({ A1, A2, B1, B2 }));
const legs = [leg(A1, A2), leg(B1, B2)];
const graph = buildStationGraph(stations, legs);
const tops = computeSystemTops(graph);

describe('createSystemDepthField', () => {
  const field = createSystemDepthField(graph, tops);

  it('takes the top of the nearest station\'s system', () => {
    expect(field.topAt(12, 1590, 3)).toBe(1800);      // wall point next to A2
    expect(field.topAt(505, 1350, -2)).toBe(1500);    // wall point next to B2
    expect(field.topAt(260, 1400, 0)).toBe(1500);     // closer to B1/B2 than to A
  });

  it('reports the deepest point over all systems', () => {
    expect(field.maxDepth).toBe(200);                 // both systems are 200 m deep
  });

  it('is null without underground legs', () => {
    const g = buildStationGraph(stations, []);
    expect(createSystemDepthField(g, computeSystemTops(g))).toBeNull();
  });
});

describe('colour scales', () => {
  it('altitude and per-system depth colour the same points differently', () => {
    const altitude = createDepthScale(1800, 1300);
    const depth = createSystemDepthScale(createSystemDepthField(graph, tops));
    // B1 is the top of its own system: red in depth mode, but 60% down the altitude scale
    expect(altitude.fraction(500, 1500, 0)).toBeCloseTo(0.6);
    expect(depth.fraction(500, 1500, 0)).toBe(0);
    expect(depth.fraction(510, 1300, 0)).toBe(1);
    expect(depth.legend).toMatchObject({ title: 'Depth', from: 0, to: 200 });
    expect(altitude.legend).toMatchObject({ title: 'Altitude', from: 1800, to: 1300 });
  });

  it('fills colours with an offset (walls are stored relative to their origin)', () => {
    const scale = createSystemDepthScale(createSystemDepthField(graph, tops));
    const rel = new Float32Array([0, 0, 0]);          // = (500, 1500, 0) with the offset
    const out = fillDepthColors(new Float32Array(3), rel, scale, { offset: [500, 1500, 0] });
    expect(out[0]).toBeCloseTo(1); expect(out[1]).toBeCloseTo(0); expect(out[2]).toBeCloseTo(0);   // red
  });
});
