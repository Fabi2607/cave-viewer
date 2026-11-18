// Shortest along-passage distance from every station to its nearest entrance.
//
// Runs on the shared station graph (stationGraph.js): legs are edges weighted
// by their 3D length, splays are ignored, and surface legs count as paths.
// One multi-source Dijkstra seeded with every entrance node gives the
// nearest-entrance distance for all reachable stations. Stations at the same
// position (equates) share a node and therefore the same distance.

import { buildStationGraph, perStation } from './stationGraph.js';

/**
 * @param {Map<string,{x,y,z,flags}>} stations
 * @param {Array<{fromX,fromY,fromZ,toX,toY,toZ,flags}>} legs
 * @param {object} [graph]  prebuilt buildStationGraph(stations, legs)
 * @returns {Map<string, number>} station name → metres to nearest entrance
 *   (along passages). Stations not connected to any entrance are absent.
 */
export function computeEntranceDistances(stations, legs, graph = buildStationGraph(stations, legs)) {
  const dist = new Array(graph.size);
  const heap = new MinHeap();
  for (let n = 0; n < graph.size; n++) {
    if (graph.entrance[n]) { dist[n] = 0; heap.push(n, 0); }
  }

  // Standard Dijkstra. The heap may hold stale entries (we never decrease-key);
  // we skip any popped node whose recorded distance is already smaller.
  while (heap.size > 0) {
    const { value: u, key: d } = heap.pop();
    if (d > dist[u]) continue;
    for (const { to, w } of graph.edges[u]) {
      const nd = d + w;
      if (!(nd >= dist[to])) {
        dist[to] = nd;
        heap.push(to, nd);
      }
    }
  }

  return perStation(graph, dist);
}

// Minimal binary min-heap keyed by numeric distance.
class MinHeap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }

  push(value, key) {
    const items = this.items;
    items.push({ value, key });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].key <= items[i].key) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop() {
    const items = this.items;
    const top = items[0];
    const last = items.pop();
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      const n = items.length;
      for (;;) {
        const l = 2 * i + 1, r = 2 * i + 2;
        let smallest = i;
        if (l < n && items[l].key < items[smallest].key) smallest = l;
        if (r < n && items[r].key < items[smallest].key) smallest = r;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}
