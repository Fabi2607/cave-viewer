// Cave wall reconstruction — geometry (pure; also runs inside walls.worker.js).
//
// Builds a closed-looking passage surface around the survey centreline, using
// the best information available at each place in the cave:
//
//   1. Scraps  — Therion's drawn 3D walls (.lox). Legs enclosed by scrap
//                geometry get no generated tube; the scrap mesh is the wall.
//   2. Splays  — wall shots from a station, projected into the cross-section
//                plane and interpolated around the ring.
//   3. LRUD    — left/right/up/down passage dimensions, as an ellipse through
//                the four measured wall points.
//   4. Approx  — stations without any of the above inherit a size from the
//                nearest stations that have data (along the passage graph),
//                fading to the cave-wide median far away from any data.
//
// Within a single cross-section the sources are mixed per angle: where splays
// leave an angular gap, the gap is filled with the LRUD/approximate shape,
// scaled to meet the splays at both edges of the gap.

import { Vector3 } from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';

export const RING_SEGMENTS = 16;
const K = RING_SEGMENTS;

export const SRC_SCRAP  = 0;
export const SRC_SPLAY  = 1;
export const SRC_LRUD   = 2;
export const SRC_APPROX = 3;

export const SOURCE_INFO = [
  { label: 'Scrap',  color: 0x4fc76a },
  { label: 'Splay',  color: 0x3b9cff },
  { label: 'LRUD',   color: 0xffb02e },
  { label: 'Approx', color: 0xe8455a },
];

export const WALL_COLOR = 0xb9ab98;

const MIN_R           = 0.1;                    // never collapse a wall onto the centreline
const MAX_SPLAY_GAP   = (135 * Math.PI) / 180;  // larger angular gaps between splays are filled from LRUD/approx
const MAX_SPLAY_TILT  = 1.5;                    // ignore splays more axial than ~56° from the section plane
const RATIO_CLAMP     = [0.25, 4];
const APPROX_DECAY    = 50;                     // m — approximations fade to the cave median over this distance
const DEFAULT_SIZE    = { w: 1.0, u: 1.0, d: 0.6 };

const FLAG_SURFACE = 0x01;
const FLAG_SPLAY   = 0x04;

/**
 * Compute the wall mesh for a parsed survey.
 * Pure geometry — no Three.js scene objects — so it can be unit-tested.
 *
 * @param {{ legs: Array, stations?: Map, lrud?: Map, scraps?: Array }} caveData
 * With `natural` (default), tubes get extra rings along each leg and every
 * wall vertex is displaced by smooth 3D noise scaled to the passage size.
 *
 * Positions are relative to `origin` (keeps Float32 precise at UTM-sized
 * coordinates). Scraps are included (welded, consistently oriented).
 *
 * @returns {{ origin: number[], positions: Float32Array, normals: Float32Array,
 *             indices: Uint32Array, sources: Uint8Array, legSources: number[], scrapLegs: number }}
 */
export function computeWalls({ legs, stations, lrud, scraps }, { natural = true } = {}) {
  // ------------------------------------------------------------------
  // Station graph (survey legs only), keyed by position so equated
  // stations and anonymous splay origins line up.
  // ------------------------------------------------------------------
  const nodeIndex = new Map();
  const px = [], py = [], pz = [];
  function nodeAt(x, y, z, create) {
    const key = posKey(x, y, z);
    let i = nodeIndex.get(key);
    if (i === undefined && create) {
      i = px.length;
      nodeIndex.set(key, i);
      px.push(x); py.push(y); pz.push(z);
    }
    return i;
  }

  const edges = [];
  const seen = new Set();
  for (const leg of legs) {
    if (leg.flags & (FLAG_SURFACE | FLAG_SPLAY)) continue;
    const a = nodeAt(leg.fromX, leg.fromY, leg.fromZ, true);
    const b = nodeAt(leg.toX, leg.toY, leg.toZ, true);
    if (a === b) continue;
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    if (seen.has(k)) continue;
    seen.add(k);
    edges.push({ a, b, len: Math.hypot(px[b] - px[a], py[b] - py[a], pz[b] - pz[a]) });
  }

  const n = px.length;
  const adj = Array.from({ length: n }, () => []);
  edges.forEach((e, i) => { adj[e.a].push(i); adj[e.b].push(i); });
  const other = (e, i) => (edges[e].a === i ? edges[e].b : edges[e].a);

  // Splay vectors grouped by station
  const splays = Array.from({ length: n }, () => []);
  for (const leg of legs) {
    if (!(leg.flags & FLAG_SPLAY)) continue;
    let i = nodeAt(leg.fromX, leg.fromY, leg.fromZ, false);
    if (i !== undefined) {
      splays[i].push(leg.toX - leg.fromX, leg.toY - leg.fromY, leg.toZ - leg.fromZ);
    } else if ((i = nodeAt(leg.toX, leg.toY, leg.toZ, false)) !== undefined) {
      splays[i].push(leg.fromX - leg.toX, leg.fromY - leg.toY, leg.fromZ - leg.toZ);
    }
  }

  // LRUD per station
  const nodeLrud = new Array(n).fill(null);
  if (lrud && stations) {
    for (const [name, e] of lrud) {
      if (!(e.l > 0 || e.r > 0 || e.u > 0 || e.d > 0)) continue;
      const st = stations.get(name);
      if (!st) continue;
      const i = nodeAt(st.x, st.y, st.z, false);
      if (i !== undefined && !nodeLrud[i]) nodeLrud[i] = e;
    }
  }

  // ------------------------------------------------------------------
  // Frames. A degree-2 station shares one ring between its two legs,
  // oriented along the bisector so bends stay closed. Ends and
  // junctions get one ring per leg, perpendicular to that leg.
  // ------------------------------------------------------------------
  function dirTo(i, j) {
    const dx = px[j] - px[i], dy = py[j] - py[i], dz = pz[j] - pz[i];
    const l = Math.hypot(dx, dy, dz) || 1;
    return [dx / l, dy / l, dz / l];
  }
  function primaryDir(i) {
    const a = adj[i];
    if (a.length === 0) return [1, 0, 0];
    if (a.length === 2) {
      const v1 = dirTo(other(a[0], i), i);
      const v2 = dirTo(i, other(a[1], i));
      const s = [v1[0] + v2[0], v1[1] + v2[1], v1[2] + v2[2]];
      const l = Math.hypot(s[0], s[1], s[2]);
      if (l > 0.1) return [s[0] / l, s[1] / l, s[2] / l];
      return v1;
    }
    return dirTo(i, other(a[0], i));
  }

  // ------------------------------------------------------------------
  // Per-station base shapes: LRUD where measured, otherwise an
  // approximate ellipse propagated from stations that have data.
  // ------------------------------------------------------------------
  const approx = new Array(n).fill(null);
  const isSource = new Uint8Array(n);
  const summaries = [];
  for (let i = 0; i < n; i++) {
    if (adj[i].length === 0) continue;
    const f = makeFrame(primaryDir(i));
    const prof = profile(i, f, DEFAULT_SIZE);
    if (nodeLrud[i] || prof.splayCount >= 3) {
      isSource[i] = 1;
      approx[i] = {
        w: (prof.radii[0] + prof.radii[K / 2]) / 2,
        u: prof.radii[K / 4],
        d: prof.radii[(3 * K) / 4],
      };
      summaries.push(approx[i]);
    }
  }
  const median = summaries.length
    ? { w: medianOf(summaries.map(s => s.w)), u: medianOf(summaries.map(s => s.u)), d: medianOf(summaries.map(s => s.d)) }
    : DEFAULT_SIZE;
  propagateApprox(n, edges, adj, isSource, approx, median);

  function baseShape(i, f) {
    const e = nodeLrud[i];
    if (e) {
      let l = e.l, r = e.r;
      if (e.dirX !== undefined && e.dirX * f.d[0] + e.dirY * f.d[1] + e.dirZ * f.d[2] < 0) [l, r] = [r, l];
      // U/D are vertical distances. On steep legs the section's "up" axis is
      // nearly horizontal, so U/D (often the full shaft height) don't apply;
      // fade towards the horizontal width instead.
      const steep = smoothstep(0.5, 0.9, Math.abs(f.d[1]));
      const w = (l + r) / 2;
      const u = e.u + (w - e.u) * steep, d = e.d + (w - e.d) * steep;
      return { l: Math.max(l, MIN_R), r: Math.max(r, MIN_R), u: Math.max(u, MIN_R), d: Math.max(d, MIN_R), src: SRC_LRUD };
    }
    const a = approx[i] ?? median;
    return { l: a.w, r: a.w, u: a.u, d: a.d, src: SRC_APPROX };
  }

  // Radial profile of station i in frame f. `fallback` overrides the base
  // shape for stations without LRUD (used before approximations exist).
  function profile(i, f, fallback) {
    const radii = new Float32Array(K);
    const src = new Uint8Array(K);
    const base = fallback && !nodeLrud[i]
      ? { l: fallback.w, r: fallback.w, u: fallback.u, d: fallback.d, src: SRC_APPROX }
      : baseShape(i, f);

    const pts = [];
    const sv = splays[i];
    for (let s = 0; s < sv.length; s += 3) {
      const vx = sv[s], vy = sv[s + 1], vz = sv[s + 2];
      const a = vx * f.d[0] + vy * f.d[1] + vz * f.d[2];
      const x = vx * f.r[0] + vy * f.r[1] + vz * f.r[2];
      const y = vx * f.u[0] + vy * f.u[1] + vz * f.u[2];
      const rho = Math.hypot(x, y);
      if (rho < 0.05 || Math.abs(a) > MAX_SPLAY_TILT * rho) continue;
      let phi = Math.atan2(y, x);
      if (phi < 0) phi += 2 * Math.PI;
      pts.push({ phi, rho });
    }
    pts.sort((p, q) => p.phi - q.phi);
    const m = pts.length;

    for (let k = 0; k < K; k++) {
      const theta = (2 * Math.PI * k) / K;
      if (m === 0) {
        radii[k] = ellipseR(base, theta);
        src[k] = base.src;
        continue;
      }
      let j = -1;
      while (j + 1 < m && pts[j + 1].phi <= theta) j++;
      let phiPrev, prev;
      if (j < 0) { prev = pts[m - 1]; phiPrev = prev.phi - 2 * Math.PI; }
      else       { prev = pts[j];     phiPrev = prev.phi; }
      const next = pts[(j + 1 + m) % m];
      let phiNext = next.phi;
      if (phiNext <= phiPrev) phiNext += 2 * Math.PI;
      const gap = phiNext - phiPrev;
      const t = (theta - phiPrev) / gap;

      let r;
      if (m >= 2 && gap <= MAX_SPLAY_GAP) {
        r = prev.rho + (next.rho - prev.rho) * t;
        src[k] = SRC_SPLAY;
      } else {
        // Fill the gap with the base shape, scaled to meet the splays at both sides
        const ka = clamp(prev.rho / ellipseR(base, prev.phi), RATIO_CLAMP[0], RATIO_CLAMP[1]);
        const kb = clamp(next.rho / ellipseR(base, next.phi), RATIO_CLAMP[0], RATIO_CLAMP[1]);
        r = ellipseR(base, theta) * (ka + (kb - ka) * t);
        // Bounded by splays on both sides of a < 180° gap → still splay-derived
        src[k] = m >= 3 && gap < Math.PI ? SRC_SPLAY : base.src;
      }
      radii[k] = Math.max(r, MIN_R);
    }
    return { radii, src, splayCount: m };
  }

  // ------------------------------------------------------------------
  // Scrap coverage: legs fully enclosed by drawn walls are left to the scraps.
  // ------------------------------------------------------------------
  const voxels = buildScrapVoxels(scraps);
  const covered = new Uint8Array(edges.length);
  const nodeCovered = new Uint8Array(n);
  if (voxels) {
    for (let i = 0; i < n; i++) nodeCovered[i] = voxels.enclosed(px[i], py[i], pz[i]) ? 1 : 0;
    edges.forEach((e, ei) => {
      let all = true;
      for (const t of [0.15, 0.5, 0.85]) {
        if (!voxels.enclosed(
          px[e.a] + (px[e.b] - px[e.a]) * t,
          py[e.a] + (py[e.b] - py[e.a]) * t,
          pz[e.a] + (pz[e.b] - pz[e.a]) * t)) { all = false; break; }
      }
      covered[ei] = all ? 1 : 0;
    });
  }

  // ------------------------------------------------------------------
  // Mesh emission
  // ------------------------------------------------------------------
  const pos = [];
  const vsrc = [];
  const vscale = [];   // local passage size per vertex (drives noise amplitude)
  const idx = [];

  const sharedRing = new Map();   // node → ring (degree-2 stations)
  const legRing = new Map();      // "node:edge" → ring
  function ringFor(i, ei) {
    if (adj[i].length === 2) {
      let r = sharedRing.get(i);
      if (!r) { r = makeRing(i, makeFrame(primaryDir(i))); sharedRing.set(i, r); }
      return r;
    }
    const key = `${i}:${ei}`;
    let r = legRing.get(key);
    if (!r) { r = makeRing(i, makeFrame(dirTo(i, other(ei, i)))); legRing.set(key, r); }
    return r;
  }
  function makeRing(i, f) {
    const { radii, src } = profile(i, f, null);
    const base = pos.length / 3;
    for (let k = 0; k < K; k++) {
      const th = (2 * Math.PI * k) / K;
      const c = Math.cos(th) * radii[k], s = Math.sin(th) * radii[k];
      pos.push(
        px[i] + c * f.r[0] + s * f.u[0],
        py[i] + c * f.r[1] + s * f.u[1],
        pz[i] + c * f.r[2] + s * f.u[2]);
      vsrc.push(src[k]);
      vscale.push(radii[k]);
    }
    return { node: i, f, base, radii, src };
  }

  // Physical vertex index of logical angle index k, when the tube runs
  // along D. Rings whose frame points against D are mirrored (θ → π − θ).
  function mapper(ring, D) {
    const mirrored = ring.f.d[0] * D[0] + ring.f.d[1] * D[1] + ring.f.d[2] * D[2] < 0;
    return k => ring.base + (mirrored ? ((K / 2 - k) % K + K) % K : k % K);
  }

  function stitch(ringA, ringB, D) {
    const ma = mapper(ringA, D), mb = mapper(ringB, D);
    // Pick the rotation that minimises twist (matters for shafts)
    let bestO = 0, best = Infinity;
    for (let o = 0; o < K; o++) {
      let s = 0;
      for (let k = 0; k < K; k++) {
        const va = ma(k) * 3, vb = mb(k + o) * 3;
        const dx = pos[va] - pos[vb], dy = pos[va + 1] - pos[vb + 1], dz = pos[va + 2] - pos[vb + 2];
        s += dx * dx + dy * dy + dz * dz;
      }
      if (s < best - 1e-9) { best = s; bestO = o; }
    }
    const first = [], last = [];
    let meanR = 0;
    for (let k = 0; k < K; k++) {
      first.push(ma(k)); last.push(mb(k + bestO));
      meanR += vscale[first[k]] + vscale[last[k]];
    }
    meanR /= 2 * K;
    // Intermediate rings so the walls can bend between stations
    const len = Math.hypot(D[0], D[1], D[2]);
    const segs = natural ? Math.max(1, Math.round(len / clamp(meanR, 1, 4))) : 1;
    let prev = first;
    for (let sgm = 1; sgm <= segs; sgm++) {
      let cur = last;
      if (sgm < segs) {
        const t = sgm / segs;
        cur = [];
        for (let k = 0; k < K; k++) {
          const a = first[k] * 3, b = last[k] * 3;
          cur.push(pos.length / 3);
          pos.push(pos[a] + (pos[b] - pos[a]) * t, pos[a + 1] + (pos[b + 1] - pos[a + 1]) * t, pos[a + 2] + (pos[b + 2] - pos[a + 2]) * t);
          vsrc.push(vsrc[t < 0.5 ? first[k] : last[k]]);
          vscale.push(vscale[first[k]] + (vscale[last[k]] - vscale[first[k]]) * t);
        }
      }
      for (let k = 0; k < K; k++) {
        const j = (k + 1) % K;
        idx.push(prev[k], cur[k], prev[j], cur[k], cur[j], prev[j]);
      }
      prev = cur;
    }
  }

  const liveDeg = new Uint16Array(n);
  const legSources = new Array(edges.length);
  let scrapLegs = 0;

  edges.forEach((e, ei) => {
    if (covered[ei]) { legSources[ei] = SRC_SCRAP; scrapLegs++; return; }
    liveDeg[e.a]++; liveDeg[e.b]++;
    const ra = ringFor(e.a, ei), rb = ringFor(e.b, ei);
    stitch(ra, rb, [px[e.b] - px[e.a], py[e.b] - py[e.a], pz[e.b] - pz[e.a]]);
    legSources[ei] = bestSource(ra.src, rb.src);
  });

  // Dead ends: rounded caps. Junctions: convex hull of the incoming rings.
  for (let i = 0; i < n; i++) {
    if (nodeCovered[i] || liveDeg[i] === 0) continue;
    const live = adj[i].filter(ei => !covered[ei]);
    if (live.length === 1) {
      addCap(i, live[0]);
    } else if (live.length >= 3) {
      addJunctionHull(live.map(ei => ringFor(i, ei)));
    }
  }

  function addCap(i, ei) {
    const ring = ringFor(i, ei);
    const toward = dirTo(i, other(ei, i));
    const out = [-toward[0], -toward[1], -toward[2]];
    let meanR = 0;
    for (let k = 0; k < K; k++) meanR += ring.radii[k];
    meanR /= K;
    // Use the farthest splay pointing beyond the end, if any
    let ext = 0;
    const sv = splays[i];
    for (let s = 0; s < sv.length; s += 3) {
      ext = Math.max(ext, sv[s] * out[0] + sv[s + 1] * out[1] + sv[s + 2] * out[2]);
    }
    ext = ext > 0 ? clamp(ext, 0.3 * meanR, 3 * meanR) : 0.6 * meanR;

    let prev = ring;
    for (const phiDeg of [35, 65]) {
      const phi = (phiDeg * Math.PI) / 180;
      const ox = out[0] * ext * Math.sin(phi), oy = out[1] * ext * Math.sin(phi), oz = out[2] * ext * Math.sin(phi);
      const sc = Math.cos(phi);
      const base = pos.length / 3;
      for (let k = 0; k < K; k++) {
        const v = (ring.base + k) * 3;
        pos.push(
          px[i] + ox + (pos[v] - px[i]) * sc,
          py[i] + oy + (pos[v + 1] - py[i]) * sc,
          pz[i] + oz + (pos[v + 2] - pz[i]) * sc);
        vsrc.push(ring.src[k]);
        vscale.push(ring.radii[k]);
      }
      const dome = { node: i, f: ring.f, base, radii: ring.radii, src: ring.src };
      stitchAligned(prev, dome, out);
      prev = dome;
    }
    const apex = pos.length / 3;
    pos.push(px[i] + out[0] * ext, py[i] + out[1] * ext, pz[i] + out[2] * ext);
    vsrc.push(ring.src[0]);
    vscale.push(meanR);
    const mp = mapper(prev, out);
    for (let k = 0; k < K; k++) idx.push(mp(k), apex, mp(k + 1));
  }

  // Like stitch(), but for rings known to be vertex-aligned (cap domes)
  function stitchAligned(ringA, ringB, D) {
    const ma = mapper(ringA, D), mb = mapper(ringB, D);
    for (let k = 0; k < K; k++) idx.push(ma(k), mb(k), ma(k + 1), mb(k), mb(k + 1), ma(k + 1));
  }

  function addJunctionHull(rings) {
    const pts = [];
    for (const r of rings) {
      for (let k = 0; k < K; k++) {
        const v = (r.base + k) * 3;
        const p = new Vector3(pos[v], pos[v + 1], pos[v + 2]);
        p.vid = r.base + k;
        pts.push(p);
      }
    }
    let hull;
    try { hull = new ConvexHull().setFromPoints(pts); } catch { return; }
    // Hull faces reuse the ring vertices, so the junction stays welded to its tubes
    for (const face of hull.faces) {
      const loop = [];
      let edge = face.edge;
      do { loop.push(edge.head().point.vid); edge = edge.next; } while (edge !== face.edge);
      for (let t = 1; t + 1 < loop.length; t++) idx.push(loop[0], loop[t], loop[t + 1]);
    }
  }

  // ------------------------------------------------------------------
  // Scraps: weld, make winding consistent and outward, so smooth normals
  // don't cancel out (the cause of dark triangular patches).
  // ------------------------------------------------------------------
  const nodeGrid = buildPointGrid(px, py, pz, 8);
  // Scrap triangles are long and thin; split them so the noise has vertices
  // to move. Edge target from a triangle budget (~500k for scraps; bisection
  // yields roughly 10·area/edge² triangles).
  let scrapArea = 0;
  for (const sc of scraps ?? []) {
    for (let t = 0; t < sc.indices.length; t += 3) scrapArea += triArea(sc.positions, sc.indices[t], sc.indices[t + 1], sc.indices[t + 2]);
  }
  const scrapEdge = Math.max(0.8, Math.sqrt(scrapArea / 50000));
  for (const sc of scraps ?? []) {
    let { positions: sp, indices: si } = cleanScrap(sc.positions, sc.indices);
    // Local passage size ≈ distance to the nearest station; interpolated for new vertices
    let sscale = [];
    for (let v = 0; v < sp.length; v += 3) sscale.push(clamp(nodeGrid.nearestDist(sp[v], sp[v + 1], sp[v + 2], 2), 0.5, 10));
    if (natural) ({ positions: sp, indices: si, attr: sscale } = subdivideLongEdges(sp, si, scrapEdge, sscale));
    const base = pos.length / 3;
    for (let v = 0; v < sp.length; v += 3) {
      pos.push(sp[v], sp[v + 1], sp[v + 2]);
      vsrc.push(SRC_SCRAP);
      vscale.push(sscale[v / 3]);
    }
    for (let t = 0; t < si.length; t++) idx.push(si[t] + base);
  }

  // ------------------------------------------------------------------
  // Natural irregularity: displace along the normal by fractal noise
  // ------------------------------------------------------------------
  const nv = pos.length / 3;
  let normals = vertexNormals(pos, idx);
  if (natural) {
    for (let v = 0; v < nv; v++) {
      const sc = vscale[v];
      const amp = clamp(0.12 * sc, 0.03, 0.8);
      const wl = clamp(1.5 * sc, 1.2, 8);     // noise wavelength grows with passage size
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      const d = amp * fbm3(x / wl, y / wl, z / wl);
      pos[v * 3] += normals[v * 3] * d;
      pos[v * 3 + 1] += normals[v * 3 + 1] * d;
      pos[v * 3 + 2] += normals[v * 3 + 2] * d;
    }
    normals = vertexNormals(pos, idx);
  }

  // Relative to the bounding-box centre for Float32 precision
  const origin = [0, 0, 0];
  if (nv) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let v = 0; v < nv; v++) {
      for (let c = 0; c < 3; c++) {
        const val = pos[v * 3 + c];
        if (val < lo[c]) lo[c] = val;
        if (val > hi[c]) hi[c] = val;
      }
    }
    for (let c = 0; c < 3; c++) origin[c] = Math.round((lo[c] + hi[c]) / 2);
  }
  const positions = new Float32Array(nv * 3);
  for (let v = 0; v < nv; v++) {
    positions[v * 3] = pos[v * 3] - origin[0];
    positions[v * 3 + 1] = pos[v * 3 + 1] - origin[1];
    positions[v * 3 + 2] = pos[v * 3 + 2] - origin[2];
  }

  return {
    origin,
    positions,
    normals,
    indices: new Uint32Array(idx),
    sources: new Uint8Array(vsrc),
    legSources,
    scrapLegs,
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Stable position key rounded to 1 cm (matches Survex/Therion coordinate precision)
function posKey(x, y, z) {
  return `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
}

// Orthonormal cross-section frame: d along the passage, r horizontal to the
// right of travel, u = r × d (vertical-ish for level passages).
function makeFrame(d) {
  let r;
  const h = Math.hypot(d[0], d[2]);
  if (h < 1e-3) r = [1, 0, 0];
  else r = [-d[2] / h, 0, d[0] / h];
  const u = [
    r[1] * d[2] - r[2] * d[1],
    r[2] * d[0] - r[0] * d[2],
    r[0] * d[1] - r[1] * d[0],
  ];
  const ul = Math.hypot(u[0], u[1], u[2]) || 1;
  return { d, r, u: [u[0] / ul, u[1] / ul, u[2] / ul] };
}

// Radius at angle θ of the four-quadrant ellipse through the L/R/U/D points
function ellipseR(s, theta) {
  const c = Math.cos(theta), sn = Math.sin(theta);
  const a = c >= 0 ? s.r : s.l;
  const b = sn >= 0 ? s.u : s.d;
  return (a * b) / Math.sqrt((b * c) ** 2 + (a * sn) ** 2);
}

function smoothstep(a, b, x) {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

function medianOf(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

// Best kind of information that went into a leg's two cross-sections
function bestSource(a, b) {
  let best = SRC_APPROX;
  for (let k = 0; k < a.length; k++) best = Math.min(best, a[k], b[k]);
  return best;
}

// Area-weighted smooth vertex normals (Float32Array)
function vertexNormals(pos, idx) {
  const nrm = new Float64Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) { nrm[i] += nx; nrm[i + 1] += ny; nrm[i + 2] += nz; }
  }
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const l = Math.hypot(nrm[i], nrm[i + 1], nrm[i + 2]);
    if (l > 0) { out[i] = nrm[i] / l; out[i + 1] = nrm[i + 1] / l; out[i + 2] = nrm[i + 2] / l; }
  }
  return out;
}

// Conforming refinement: repeatedly bisect edges longer than maxEdge. Each
// marked edge is split in both adjacent triangles (via a shared midpoint),
// so no T-junctions or cracks appear when vertices are displaced later.
// Winding is preserved.
export function subdivideLongEdges(positions, indices, maxEdge, attr = null, maxPasses = 8) {
  const pos = Array.from(positions);
  const att = attr ? Array.from(attr) : null;   // per-vertex scalar, averaged at midpoints
  let tris = Array.from(indices);
  const ek = (a, b) => (a < b ? a * 4294967296 + b : b * 4294967296 + a);
  const len2 = (a, b) => {
    const dx = pos[a * 3] - pos[b * 3], dy = pos[a * 3 + 1] - pos[b * 3 + 1], dz = pos[a * 3 + 2] - pos[b * 3 + 2];
    return dx * dx + dy * dy + dz * dz;
  };
  const lim2 = maxEdge * maxEdge;
  for (let pass = 0; pass < maxPasses; pass++) {
    const marked = new Set();
    for (let t = 0; t < tris.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = tris[t + e], b = tris[t + (e + 1) % 3];
        if (len2(a, b) > lim2) marked.add(ek(a, b));
      }
    }
    if (marked.size === 0) break;
    // Closure: a triangle with any marked edge also gets its longest edge
    // marked (keeps bisection well-shaped)
    let changed = true;
    while (changed) {
      changed = false;
      for (let t = 0; t < tris.length; t += 3) {
        const a = tris[t], b = tris[t + 1], c = tris[t + 2];
        const kab = ek(a, b), kbc = ek(b, c), kca = ek(c, a);
        if (!marked.has(kab) && !marked.has(kbc) && !marked.has(kca)) continue;
        const lab = len2(a, b), lbc = len2(b, c), lca = len2(c, a);
        const kl = lab >= lbc && lab >= lca ? kab : lbc >= lca ? kbc : kca;
        if (!marked.has(kl)) { marked.add(kl); changed = true; }
      }
    }
    const mid = new Map();
    const midpoint = (a, b) => {
      const k = ek(a, b);
      let m = mid.get(k);
      if (m === undefined) {
        m = pos.length / 3;
        pos.push((pos[a * 3] + pos[b * 3]) / 2, (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2, (pos[a * 3 + 2] + pos[b * 3 + 2]) / 2);
        if (att) att.push((att[a] + att[b]) / 2);
        mid.set(k, m);
      }
      return m;
    };
    const out = [];
    const refine = (a, b, c) => {
      // Rotate so the edge to split is (a, b): longest if marked, else any marked
      const edges = [[a, b, c], [b, c, a], [c, a, b]];
      let pick = null, pickLen = -1;
      for (const [x, y, z] of edges) {
        if (!marked.has(ek(x, y))) continue;
        const l = len2(x, y);
        if (l > pickLen) { pick = [x, y, z]; pickLen = l; }
      }
      if (!pick) { out.push(a, b, c); return; }
      const [x, y, z] = pick;
      const m = midpoint(x, y);
      refine(x, m, z);
      refine(m, y, z);
    };
    for (let t = 0; t < tris.length; t += 3) refine(tris[t], tris[t + 1], tris[t + 2]);
    tris = out;
  }
  return { positions: pos, indices: tris, attr: att };
}

// Weld duplicate vertices, drop degenerate triangles, orient every connected
// component consistently and outward (positive signed volume).
export function cleanScrap(positions, indices) {
  const remap = new Int32Array(positions.length / 3);
  const keyToId = new Map();
  const out = [];
  for (let v = 0; v < remap.length; v++) {
    const x = positions[v * 3], y = positions[v * 3 + 1], z = positions[v * 3 + 2];
    const key = `${Math.round(x * 200)},${Math.round(y * 200)},${Math.round(z * 200)}`;
    let id = keyToId.get(key);
    if (id === undefined) { id = out.length / 3; keyToId.set(key, id); out.push(x, y, z); }
    remap[v] = id;
  }
  const tris = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = remap[indices[t]], b = remap[indices[t + 1]], c = remap[indices[t + 2]];
    if (a === b || b === c || a === c) continue;
    if (triArea(out, a, b, c) < 1e-6) continue;
    tris.push([a, b, c]);
  }

  // Undirected edge → triangles using it
  const edgeTris = new Map();
  const ek = (a, b) => (a < b ? `${a},${b}` : `${b},${a}`);
  tris.forEach((tr, i) => {
    for (let e = 0; e < 3; e++) {
      const k = ek(tr[e], tr[(e + 1) % 3]);
      let l = edgeTris.get(k);
      if (!l) edgeTris.set(k, (l = []));
      l.push(i);
    }
  });
  const hasDirected = (tr, a, b) => (tr[0] === a && tr[1] === b) || (tr[1] === a && tr[2] === b) || (tr[2] === a && tr[0] === b);

  const comp = new Int32Array(tris.length).fill(-1);
  const components = [];
  for (let seed = 0; seed < tris.length; seed++) {
    if (comp[seed] >= 0) continue;
    const members = [seed];
    comp[seed] = components.length;
    for (let q = 0; q < members.length; q++) {
      const tr = tris[members[q]];
      for (let e = 0; e < 3; e++) {
        const a = tr[e], b = tr[(e + 1) % 3];
        for (const j of edgeTris.get(ek(a, b))) {
          if (comp[j] >= 0) continue;
          // A consistently wound neighbour traverses the shared edge as b → a
          if (hasDirected(tris[j], a, b)) { const t2 = tris[j]; [t2[1], t2[2]] = [t2[2], t2[1]]; }
          comp[j] = components.length;
          members.push(j);
        }
      }
    }
    components.push(members);
  }
  for (const members of components) {
    let cx = 0, cy = 0, cz = 0;
    for (const i of members) for (const v of tris[i]) { cx += out[v * 3]; cy += out[v * 3 + 1]; cz += out[v * 3 + 2]; }
    const nC = members.length * 3;
    cx /= nC; cy /= nC; cz /= nC;
    let vol = 0;
    for (const i of members) {
      const [a, b, c] = tris[i].map(v => [out[v * 3] - cx, out[v * 3 + 1] - cy, out[v * 3 + 2] - cz]);
      vol += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
    if (vol < 0) for (const i of members) { const t2 = tris[i]; [t2[1], t2[2]] = [t2[2], t2[1]]; }
  }
  const idx = new Uint32Array(tris.length * 3);
  tris.forEach((tr, i) => { idx[i * 3] = tr[0]; idx[i * 3 + 1] = tr[1]; idx[i * 3 + 2] = tr[2]; });
  return { positions: out, indices: idx };
}

// Uniform hash grid over points for approximate nearest-distance queries
function buildPointGrid(px, py, pz, cell) {
  const grid = new Map();
  const key = (ix, iy, iz) => `${ix},${iy},${iz}`;
  for (let i = 0; i < px.length; i++) {
    const k = key(Math.floor(px[i] / cell), Math.floor(py[i] / cell), Math.floor(pz[i] / cell));
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(i);
  }
  return {
    nearestDist(x, y, z, fallback) {
      const ix = Math.floor(x / cell), iy = Math.floor(y / cell), iz = Math.floor(z / cell);
      let best = Infinity;
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) {
        const l = grid.get(key(ix + a, iy + b, iz + c));
        if (!l) continue;
        for (const i of l) best = Math.min(best, Math.hypot(px[i] - x, py[i] - y, pz[i] - z));
      }
      return best === Infinity ? fallback : best;
    },
  };
}

// --- 3D gradient noise (Perlin "improved noise", public-domain reference) ---
const PERM = (() => {
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  let seed = 1337;
  for (let i = 255; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  return perm;
})();
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a, b, t) => a + (b - a) * t;
function grad(h, x, y, z) {
  const hh = h & 15;
  const u = hh < 8 ? x : y;
  const v = hh < 4 ? y : hh === 12 || hh === 14 ? x : z;
  return ((hh & 1) ? -u : u) + ((hh & 2) ? -v : v);
}
function noise3(x, y, z) {
  const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
  const X = fx & 255, Y = fy & 255, Z = fz & 255;
  x -= fx; y -= fy; z -= fz;
  const u = fade(x), v = fade(y), w = fade(z);
  const P = PERM;
  const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
  return lerp(
    lerp(lerp(grad(P[AA], x, y, z), grad(P[BA], x - 1, y, z), u),
         lerp(grad(P[AB], x, y - 1, z), grad(P[BB], x - 1, y - 1, z), u), v),
    lerp(lerp(grad(P[AA + 1], x, y, z - 1), grad(P[BA + 1], x - 1, y, z - 1), u),
         lerp(grad(P[AB + 1], x, y - 1, z - 1), grad(P[BB + 1], x - 1, y - 1, z - 1), u), v),
    w);
}
// Fractal noise in roughly [-1, 1]
export function fbm3(x, y, z) {
  return noise3(x, y, z) * 0.65 + noise3(x * 2.03 + 17.1, y * 2.03 - 5.3, z * 2.03 + 9.7) * 0.25
       + noise3(x * 4.11 - 3.9, y * 4.11 + 12.2, z * 4.11 - 7.7) * 0.1;
}

// Give every non-source station an approximate size: inverse-distance blend
// of its two nearest data stations along the survey graph, fading towards the
// cave-wide median with distance.
function propagateApprox(n, edges, adj, isSource, approx, median) {
  const labels = Array.from({ length: n }, () => []);
  const heap = new MinHeap();
  for (let i = 0; i < n; i++) if (isSource[i]) heap.push(0, i, i);
  while (heap.size) {
    const { d, node, src } = heap.pop();
    const L = labels[node];
    if (L.length >= 2 || L.some(l => l.src === src)) continue;
    L.push({ src, d });
    for (const ei of adj[node]) {
      const e = edges[ei];
      const o = e.a === node ? e.b : e.a;
      if (labels[o].length < 2) heap.push(d + e.len, o, src);
    }
  }
  for (let i = 0; i < n; i++) {
    if (isSource[i]) continue;
    const L = labels[i];
    if (L.length === 0) { approx[i] = median; continue; }
    let sw = 0, w = 0, u = 0, dd = 0;
    for (const l of L) {
      const wt = 1 / (l.d + 1);
      const s = approx[l.src];
      sw += wt; w += wt * s.w; u += wt * s.u; dd += wt * s.d;
    }
    const f = Math.exp(-L[0].d / APPROX_DECAY);
    approx[i] = {
      w: f * (w / sw) + (1 - f) * median.w,
      u: f * (u / sw) + (1 - f) * median.u,
      d: f * (dd / sw) + (1 - f) * median.d,
    };
  }
}

class MinHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(d, node, src) {
    const a = this.a;
    a.push({ d, node, src });
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].d <= a[i].d) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].d < a[m].d) m = l;
        if (r < a.length && a[r].d < a[m].d) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

// Sparse voxelisation of all scrap triangles. A point counts as enclosed by
// scraps when axis-aligned rays hit scrap walls in at least 5 of 6 directions.
function buildScrapVoxels(scraps) {
  if (!scraps || scraps.length === 0) return null;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  let area = 0;
  for (const sc of scraps) {
    const p = sc.positions;
    for (let i = 0; i < p.length; i += 3) {
      if (p[i] < minX) minX = p[i]; if (p[i] > maxX) maxX = p[i];
      if (p[i + 1] < minY) minY = p[i + 1]; if (p[i + 1] > maxY) maxY = p[i + 1];
      if (p[i + 2] < minZ) minZ = p[i + 2]; if (p[i + 2] > maxZ) maxZ = p[i + 2];
    }
    const t = sc.indices;
    for (let i = 0; i < t.length; i += 3) area += triArea(p, t[i], t[i + 1], t[i + 2]);
  }
  if (!isFinite(minX)) return null;

  // Keep the voxel count bounded for very large caves
  const cell = Math.max(0.4, Math.sqrt(area / 1e6));
  const pad = 2;
  const ox = minX - pad * cell, oy = minY - pad * cell, oz = minZ - pad * cell;
  const nx = Math.ceil((maxX - ox) / cell) + pad + 1;
  const ny = Math.ceil((maxY - oy) / cell) + pad + 1;
  const nz = Math.ceil((maxZ - oz) / cell) + pad + 1;
  const inv = 1 / cell;
  const key = (ix, iy, iz) => (ix * ny + iy) * nz + iz;
  const set = new Set();

  for (const sc of scraps) {
    const p = sc.positions, t = sc.indices;
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
      const maxEdge = Math.max(
        Math.hypot(p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]),
        Math.hypot(p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]),
        Math.hypot(p[c] - p[b], p[c + 1] - p[b + 1], p[c + 2] - p[b + 2]));
      const steps = Math.max(1, Math.ceil(maxEdge / (cell * 0.7)));
      // Grid coordinates (in cells) of the triangle corners; all positive
      const ax = (p[a] - ox) * inv, ay = (p[a + 1] - oy) * inv, az = (p[a + 2] - oz) * inv;
      const ux = ((p[b] - ox) * inv - ax) / steps, uy = ((p[b + 1] - oy) * inv - ay) / steps, uz = ((p[b + 2] - oz) * inv - az) / steps;
      const vx = ((p[c] - ox) * inv - ax) / steps, vy = ((p[c + 1] - oy) * inv - ay) / steps, vz = ((p[c + 2] - oz) * inv - az) / steps;
      let last = -1;
      for (let s = 0; s <= steps; s++) {
        for (let q = 0; q <= steps - s; q++) {
          const k = key((ax + s * ux + q * vx) | 0, (ay + s * uy + q * vy) | 0, (az + s * uz + q * vz) | 0);
          if (k !== last) { set.add(k); last = k; }
        }
      }
    }
  }

  const maxSteps = Math.ceil(100 / cell);
  const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  return {
    enclosed(x, y, z) {
      const ix = Math.floor((x - ox) / cell), iy = Math.floor((y - oy) / cell), iz = Math.floor((z - oz) / cell);
      if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return false;
      let hits = 0, misses = 0;
      for (const [dx, dy, dz] of DIRS) {
        let jx = ix, jy = iy, jz = iz, hit = false;
        for (let s = 0; s < maxSteps; s++) {
          if (jx < 0 || jy < 0 || jz < 0 || jx >= nx || jy >= ny || jz >= nz) break;
          if (set.has(key(jx, jy, jz))) { hit = true; break; }
          jx += dx; jy += dy; jz += dz;
        }
        if (hit) hits++; else if (++misses > 1) return false;
      }
      return hits >= 5;
    },
  };
}

function triArea(p, i, j, k) {
  const a = i * 3, b = j * 3, c = k * 3;
  const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
  const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
  return 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
}
