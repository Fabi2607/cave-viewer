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
// Nodes are keyed by position, like the legs themselves (legs carry only
// coordinates), so equated stations at the same point share one node.

const LEG_SURFACE = 0x01;
const LEG_SPLAY   = 0x04;

function coordKey(x, y, z) {
  return `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
}

/**
 * @param {Map<string,{x,y,z}>} stations
 * @param {Array<{fromX,fromY,fromZ,toX,toY,toZ,flags}>} legs
 * @returns {Map<string, number>} station name → metres below the highest
 *   connected station (≥ 0)
 */
export function computeStationDepths(stations, legs) {
  const index = new Map();          // coordKey → node id
  const parent = [];
  const nodeY = [];
  const anchored = [];              // node has an underground leg
  const node = (x, y, z) => {
    const k = coordKey(x, y, z);
    let i = index.get(k);
    if (i === undefined) {
      i = parent.length;
      index.set(k, i);
      parent.push(i);
      nodeY.push(y);
      anchored.push(false);
    }
    return i;
  };
  const find = (i) => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };

  for (const [, st] of stations) node(st.x, st.y, st.z);

  const splays = [];
  for (const leg of legs) {
    if (leg.flags & LEG_SURFACE) continue;
    const a = node(leg.fromX, leg.fromY, leg.fromZ);
    const b = node(leg.toX, leg.toY, leg.toZ);
    if (leg.flags & LEG_SPLAY) { splays.push(a, b); continue; }
    anchored[a] = anchored[b] = true;
    union(a, b);
  }
  // Attach splay ends to the system of their anchored end (if either is)
  for (let i = 0; i < splays.length; i += 2) {
    const a = splays[i], b = splays[i + 1];
    if (anchored[a] && !anchored[b]) union(b, a);
    else if (anchored[b] && !anchored[a]) union(a, b);
  }

  const top = new Map();            // root → reference height
  for (let i = 0; i < parent.length; i++) {
    if (!anchored[i]) continue;
    const r = find(i);
    if (!(nodeY[i] <= top.get(r))) top.set(r, nodeY[i]);
  }

  const depths = new Map();
  for (const [name, st] of stations) {
    const i = index.get(coordKey(st.x, st.y, st.z));
    const ref = top.get(find(i)) ?? st.y;
    depths.set(name, Math.max(0, ref - st.y));
  }
  return depths;
}
