// Station graph shared by the survey analyses (entrance distances, station
// depths).
//
// Nodes are survey points, identified by position: legs carry only
// coordinates, Survex merges equated stations into one point, and in Therion
// files most equated stations (e.g. hauptzug.15 = ursprung.1) are separate
// records at the same position with no shot between them. So all station
// names at one position share a node.
//
// Edges are the non-splay legs, each with its 3D length and a surface flag.
// Splays are kept separately: they attach wall points, not stations.

const LEG_SURFACE  = 0x01;
const LEG_SPLAY    = 0x04;
const STN_ENTRANCE = 0x04;

// mm resolution; leg ends and stations derive from the same source values
function coordKey(x, y, z) {
  return `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
}

/**
 * @param {Map<string,{x,y,z,flags}>} stations
 * @param {Array<{fromX,fromY,fromZ,toX,toY,toZ,flags}>} legs
 */
export function buildStationGraph(stations, legs) {
  const index = new Map();      // coordKey → node
  const x = [], y = [], z = [];  // node → position (y = altitude)
  const entrance = [];          // node → has an entrance station
  const edges = [];             // node → [{ to, w, surface }]
  const nodeOf = new Map();     // station name → node
  const splays = [];            // flat [from, to, …] node pairs

  const node = (px, py, pz) => {
    const k = coordKey(px, py, pz);
    let n = index.get(k);
    if (n === undefined) {
      n = y.length;
      index.set(k, n);
      x.push(px);
      y.push(py);
      z.push(pz);
      entrance.push(false);
      edges.push([]);
    }
    return n;
  };

  for (const [name, st] of stations) {
    const n = node(st.x, st.y, st.z);
    nodeOf.set(name, n);
    if (st.flags & STN_ENTRANCE) entrance[n] = true;
  }

  for (const leg of legs) {
    const a = node(leg.fromX, leg.fromY, leg.fromZ);
    const b = node(leg.toX, leg.toY, leg.toZ);
    if (leg.flags & LEG_SPLAY) { splays.push(a, b); continue; }
    if (a === b) continue;
    const w = Math.hypot(leg.toX - leg.fromX, leg.toY - leg.fromY, leg.toZ - leg.fromZ);
    const surface = (leg.flags & LEG_SURFACE) !== 0;
    edges[a].push({ to: b, w, surface });
    edges[b].push({ to: a, w, surface });
  }

  return { size: y.length, x, y, z, entrance, edges, splays, nodeOf };
}

/** Map a per-node result back to station names (nodes without a value are skipped). */
export function perStation(graph, values) {
  const out = new Map();
  for (const [name, n] of graph.nodeOf) {
    const v = values[n];
    if (v !== undefined) out.set(name, v);
  }
  return out;
}
