import { describe, it, expect } from 'vitest';
import { buildStationGraph, perStation } from '../../src/graph/stationGraph.js';

const leg = (a, b, flags = 0) => ({ fromX: a.x, fromY: a.y, fromZ: a.z, toX: b.x, toY: b.y, toZ: b.z, flags });

describe('buildStationGraph', () => {
  it('merges stations at the same point and keeps splays apart', () => {
    const A = { x: 0, y: 0, z: 0, flags: 0x04 }, A2 = { x: 0, y: 0, z: 0, flags: 0 };
    const B = { x: 3, y: 4, z: 0, flags: 0 }, wall = { x: 0, y: 1, z: 0 };
    const g = buildStationGraph(new Map([['A', A], ['A2', A2], ['B', B]]), [leg(A2, B), leg(A, wall, 0x04), leg(B, A, 0x01)]);
    expect(g.nodeOf.get('A')).toBe(g.nodeOf.get('A2'));
    expect(g.entrance[g.nodeOf.get('A')]).toBe(true);
    const a = g.nodeOf.get('A');
    expect(g.edges[a].map(e => [e.w, e.surface])).toEqual([[5, false], [5, true]]);
    expect(g.splays).toHaveLength(2);
    expect(g.size).toBe(3);                         // A/A2, B, splay end
    expect(perStation(g, [1, 2]).get('A2')).toBe(1);
  });
});
