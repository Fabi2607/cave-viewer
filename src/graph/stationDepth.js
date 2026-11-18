// Station depth below the highest station of its own connected cave system.
//
// A file can hold several separate systems (e.g. Untersberg.lox), each with
// its own entrances, so a single file-wide reference height would offset the
// depths of every system but the highest. Instead:
//
//   - Underground legs (neither splay nor surface) connect stations into
//     systems. Surface legs are ignored so that surface surveys do not merge
//     separate caves or lift the reference to a point on the mountain.
//   - The reference height of a system is its highest station that has an
//     underground leg.
//   - A splay end inherits the system of the station it was shot from, but
//     never raises the reference (it marks a wall, not a station).
//   - A station with no underground leg is its own reference (depth 0).
//
// Runs on the shared station graph (stationGraph.js), so equated stations at
// the same point share one node.

import { buildStationGraph, perStation } from './stationGraph.js';

/**
 * @param {Map<string,{x,y,z}>} stations
 * @param {Array<{fromX,fromY,fromZ,toX,toY,toZ,flags}>} legs
 * @param {object} [graph]  prebuilt buildStationGraph(stations, legs)
 * @returns {Map<string, number>} station name → metres below the highest
 *   connected station (≥ 0)
 */
export function computeStationDepths(stations, legs, graph = buildStationGraph(stations, legs)) {
  const { size, y, edges, splays } = graph;
  const parent = Array.from({ length: size }, (_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };

  // Underground legs join systems; a node with one is "anchored"
  const anchored = new Array(size).fill(false);
  for (let a = 0; a < size; a++) {
    for (const { to, surface } of edges[a]) {
      if (surface) continue;
      anchored[a] = anchored[to] = true;
      union(a, to);
    }
  }
  // Attach splay ends to the system of their anchored end (if either is)
  for (let i = 0; i < splays.length; i += 2) {
    const a = splays[i], b = splays[i + 1];
    if (anchored[a] && !anchored[b]) union(b, a);
    else if (anchored[b] && !anchored[a]) union(a, b);
  }

  const top = new Map();            // root → reference height
  for (let n = 0; n < size; n++) {
    if (!anchored[n]) continue;
    const r = find(n);
    if (!(y[n] <= top.get(r))) top.set(r, y[n]);
  }

  const depth = new Array(size);
  for (let n = 0; n < size; n++) depth[n] = Math.max(0, (top.get(find(n)) ?? y[n]) - y[n]);
  return perStation(graph, depth);
}
