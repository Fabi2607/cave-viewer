// Per-system depth for arbitrary points (survey-line ends, scrap and wall
// vertices): a point belongs to the cave system of its nearest anchored
// station (one with an underground leg), and its depth is that system's top
// minus its altitude. Lookups use a uniform 3D grid over the anchored nodes.

const CELL = 25;    // metres; walls and scraps lie within a few metres of stations

/**
 * @param {object} graph  buildStationGraph() result
 * @param {{top: Float64Array, anchored: Uint8Array}} tops  computeSystemTops() result
 * @returns {{ topAt(x, y, z): number, maxDepth: number } | null}  null without anchored stations
 */
export function createSystemDepthField(graph, tops) {
  const { size, x, y, z } = graph;
  const cells = new Map();
  // Numeric cell keys (local scene coordinates stay within ±100 km)
  const OFF = 4096, K = 8192;
  const key = (i, j, k) => ((i + OFF) * K + (j + OFF)) * K + (k + OFF);
  let maxDepth = 0, count = 0;
  for (let n = 0; n < size; n++) {
    if (!tops.anchored[n]) continue;
    count++;
    maxDepth = Math.max(maxDepth, tops.top[n] - y[n]);
    const k = key(Math.floor(x[n] / CELL), Math.floor(y[n] / CELL), Math.floor(z[n] / CELL));
    let list = cells.get(k);
    if (!list) cells.set(k, (list = []));
    list.push(n);
  }
  if (count === 0) return null;

  // Shortcut per cell: any point in a cell is within 2·√3·CELL < 4·CELL of a
  // node in the surrounding 3×3×3 block (if there is one), so its nearest
  // node lies in the 9×9×9 block. If all nodes there share one system top,
  // that is the answer for the whole cell. Otherwise (null) search exactly.
  const cellTop = new Map();
  function uniformTop(ci, cj, ck) {
    const k0 = key(ci, cj, ck);
    if (cellTop.has(k0)) return cellTop.get(k0);
    let near = false, t = NaN, uniform = true;
    for (let i = -4; i <= 4 && uniform; i++) {
      for (let j = -4; j <= 4 && uniform; j++) {
        for (let k = -4; k <= 4; k++) {
          const list = cells.get(key(ci + i, cj + j, ck + k));
          if (!list) continue;
          if (Math.abs(i) <= 1 && Math.abs(j) <= 1 && Math.abs(k) <= 1) near = true;
          for (const n of list) {
            if (Number.isNaN(t)) t = tops.top[n];
            else if (tops.top[n] !== t) { uniform = false; break; }
          }
          if (!uniform) break;
        }
      }
    }
    const result = near && uniform ? t : null;
    cellTop.set(k0, result);
    return result;
  }

  /** Reference height (system top) at a point, from its nearest anchored node. */
  function topAt(px, py, pz) {
    const ci = Math.floor(px / CELL), cj = Math.floor(py / CELL), ck = Math.floor(pz / CELL);
    const fast = uniformTop(ci, cj, ck);
    if (fast !== null) return fast;
    let best = -1, bestD2 = Infinity;
    // Grow the searched cube shell by shell until no closer node can exist
    for (let r = 0; r < 1e4; r++) {
      for (let i = ci - r; i <= ci + r; i++) {
        for (let j = cj - r; j <= cj + r; j++) {
          for (let k = ck - r; k <= ck + r; k++) {
            // Only the shell at distance r (the inside was searched before)
            if (r && i > ci - r && i < ci + r && j > cj - r && j < cj + r && k !== ck - r) k = ck + r;
            const list = cells.get(key(i, j, k));
            if (!list) continue;
            for (const n of list) {
              const dx = x[n] - px, dy = y[n] - py, dz = z[n] - pz;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 < bestD2) { bestD2 = d2; best = n; }
            }
          }
        }
      }
      // Every unsearched node is at least r·CELL away
      if (best >= 0 && bestD2 <= (r * CELL) ** 2) break;
      if (r * CELL > 1e5) break;
    }
    return best >= 0 ? tops.top[best] : py;
  }

  return { topAt, maxDepth };
}
