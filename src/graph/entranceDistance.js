// Shortest along-passage distance from every station to its nearest entrance.
//
// The survey forms a weighted graph: stations are nodes, legs are edges whose
// weight is the leg's 3D length. Running a single multi-source Dijkstra seeded
// with every entrance station yields, in one pass, the nearest-entrance
// distance for all reachable stations.

const LEG_SPLAY    = 0x04; // wall rays — not part of the connected network
const STN_ENTRANCE = 0x04;

// Quantise coordinates to mm so a leg's endpoint matches its station. Both
// derive from the same integer-cm source via the same transform, so this is
// effectively exact and only guards against float drift.
function coordKey(x, y, z) {
  return `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
}

/**
 * @param {Map<string,{x,y,z,flags}>} stations
 * @param {Array<{fromX,fromY,fromZ,toX,toY,toZ,flags}>} legs
 * @returns {Map<string, number>} station name → metres to nearest entrance
 *   (along passages). Stations not connected to any entrance are absent.
 */
export function computeEntranceDistances(stations, legs) {
  const dist = new Map();
  if (!stations || stations.size === 0) return dist;

  // Map each coordinate back to a station name so legs (which carry only
  // coordinates) can be resolved to graph nodes.
  const coordToName = new Map();
  for (const [name, st] of stations) {
    coordToName.set(coordKey(st.x, st.y, st.z), name);
  }

  // Build undirected adjacency list keyed by station name.
  const adj = new Map();
  const addEdge = (a, b, w) => {
    let list = adj.get(a);
    if (!list) adj.set(a, (list = []));
    list.push({ to: b, w });
  };
  for (const leg of legs) {
    if (leg.flags & LEG_SPLAY) continue;
    const a = coordToName.get(coordKey(leg.fromX, leg.fromY, leg.fromZ));
    const b = coordToName.get(coordKey(leg.toX, leg.toY, leg.toZ));
    if (a === undefined || b === undefined || a === b) continue;
    const dx = leg.toX - leg.fromX, dy = leg.toY - leg.fromY, dz = leg.toZ - leg.fromZ;
    const w = Math.hypot(dx, dy, dz);
    addEdge(a, b, w);
    addEdge(b, a, w);
  }

  // Seed the heap with every entrance station at distance 0.
  const heap = new MinHeap();
  for (const [name, st] of stations) {
    if (st.flags & STN_ENTRANCE) {
      dist.set(name, 0);
      heap.push(name, 0);
    }
  }

  // Standard Dijkstra. The heap may hold stale entries (we never decrease-key);
  // we skip any popped node whose recorded distance is already smaller.
  while (heap.size > 0) {
    const { value: u, key: d } = heap.pop();
    if (d > (dist.get(u) ?? Infinity)) continue;
    const neighbours = adj.get(u);
    if (!neighbours) continue;
    for (const { to, w } of neighbours) {
      const nd = d + w;
      if (nd < (dist.get(to) ?? Infinity)) {
        dist.set(to, nd);
        heap.push(to, nd);
      }
    }
  }

  return dist;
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
