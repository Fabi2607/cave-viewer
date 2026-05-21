import * as THREE from 'three';

const N = 8; // vertices per cross-section ring

const _c = new THREE.Color();
function depthColor(y, entranceY, depthRange) {
  const t = depthRange > 0 ? Math.max(0, Math.min(1, (entranceY - y) / depthRange)) : 0;
  _c.setHSL(t * 0.667, 1.0, 0.5);
  return _c;
}

export function buildTubes(legs, lrud, stations, entranceY = 0, depthRange = 0) {
  // Build position-keyed LRUD lookup combining named map + stations coordinates
  const posLrud = new Map();
  if (lrud && stations) {
    for (const [name, stn] of stations) {
      const d = lrud.get(name);
      if (d && (d.l > 0 || d.r > 0 || d.u > 0 || d.d > 0)) {
        posLrud.set(posKey(stn.x, stn.y, stn.z), d);
      }
    }
  }

  // Group splay endpoints by station position for fallback LRUD estimation
  const splaysByPos = new Map();
  for (const leg of legs) {
    if (!(leg.flags & 0x04)) continue;
    const key = posKey(leg.fromX, leg.fromY, leg.fromZ);
    if (!splaysByPos.has(key)) splaysByPos.set(key, []);
    splaysByPos.get(key).push({
      dx: leg.toX - leg.fromX,
      dy: leg.toY - leg.fromY,
      dz: leg.toZ - leg.fromZ,
    });
  }

  const positions = [];
  const colors = [];
  const indices = [];
  let vCount = 0;

  for (const leg of legs) {
    // Only process underground survey legs (skip surface=0x01 and splay=0x04)
    if (leg.flags & 0x05) continue;

    const dx = leg.toX - leg.fromX;
    const dy = leg.toY - leg.fromY;
    const dz = leg.toZ - leg.fromZ;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (len < 0.01) continue;

    // Horizontal right vector: perpendicular to the leg in the XZ plane
    const fh = Math.sqrt(dx * dx + dz * dz);
    let rx, rz;
    if (fh < 0.01) {
      // Vertical leg: use arbitrary horizontal direction
      rx = 1; rz = 0;
    } else {
      rx = dz / fh; rz = -dx / fh;
    }

    const fromKey = posKey(leg.fromX, leg.fromY, leg.fromZ);
    const toKey   = posKey(leg.toX,   leg.toY,   leg.toZ);

    const fromLRUD = posLrud.get(fromKey) ?? splayLRUD(splaysByPos.get(fromKey), rx, rz);
    const toLRUD   = posLrud.get(toKey)   ?? splayLRUD(splaysByPos.get(toKey),   rx, rz);

    if (!fromLRUD && !toLRUD) continue;
    const lf = fromLRUD ?? toLRUD;
    const lt = toLRUD   ?? fromLRUD;

    const baseFrom = vCount;
    appendRing(positions, leg.fromX, leg.fromY, leg.fromZ, rx, rz, lf);
    appendRingColor(colors, leg.fromY, entranceY, depthRange, N);
    vCount += N;

    const baseTo = vCount;
    appendRing(positions, leg.toX, leg.toY, leg.toZ, rx, rz, lt);
    appendRingColor(colors, leg.toY, entranceY, depthRange, N);
    vCount += N;

    // Stitch the two rings into a tube wall
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      indices.push(baseFrom + i, baseTo + i, baseFrom + j);
      indices.push(baseTo + i, baseTo + j, baseFrom + j);
    }
  }

  if (positions.length === 0) return null;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color',    new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = new THREE.MeshLambertMaterial({
    color: 0x8899bb,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
    vertexColors: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  const group = new THREE.Group();
  group.name = 'tubes';
  group.userData.material = mat;
  group.add(mesh);
  return group;
}

// Stable position key rounded to 1 cm (matches Survex/Therion coordinate precision)
function posKey(x, y, z) {
  return `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`;
}

// Derive effective LRUD from splay legs at a station given a horizontal right vector
function splayLRUD(splays, rx, rz) {
  if (!splays || splays.length < 2) return null;
  let maxR = 0, maxL = 0, maxU = 0, maxD = 0;
  for (const s of splays) {
    const rComp = s.dx * rx + s.dz * rz;
    if (rComp > maxR) maxR = rComp;
    else if (-rComp > maxL) maxL = -rComp;
    const uComp = s.dy;
    if (uComp > maxU) maxU = uComp;
    else if (-uComp > maxD) maxD = -uComp;
  }
  return (maxR + maxL + maxU + maxD > 0.1) ? { l: maxL, r: maxR, u: maxU, d: maxD } : null;
}

function appendRingColor(colors, stationY, entranceY, depthRange, n) {
  const c = depthColor(stationY, entranceY, depthRange);
  for (let i = 0; i < n; i++) colors.push(c.r, c.g, c.b);
}

// Append N ring vertices to the positions array.
// Cross-section is an ellipse fitting through the 4 LRUD wall points.
function appendRing(positions, x, y, z, rx, rz, { l, r, u, d }) {
  const safeL = l > 0 ? l : 0.3;
  const safeR = r > 0 ? r : 0.3;
  const safeU = u > 0 ? u : 0.3;
  const safeD = d > 0 ? d : 0.3;

  // Ellipse centre — offset from station by half the L/R and U/D asymmetry
  const cx = (safeR - safeL) / 2;
  const cy = (safeU - safeD) / 2;
  const hw = (safeR + safeL) / 2; // horizontal semi-axis
  const vw = (safeU + safeD) / 2; // vertical semi-axis

  const ox = x + cx * rx;
  const oy = y + cy;
  const oz = z + cx * rz;

  for (let i = 0; i < N; i++) {
    const theta = (2 * Math.PI * i) / N;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    positions.push(ox + hw * cosT * rx, oy + vw * sinT, oz + hw * cosT * rz);
  }
}
