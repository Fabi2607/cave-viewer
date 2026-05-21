import * as THREE from 'three';

const SCRAP_COLOR   = 0x88aacc;
const SCRAP_OPACITY = 0.35;

const _c = new THREE.Color();
function depthColor(y, entranceY, depthRange) {
  const t = depthRange > 0 ? Math.max(0, Math.min(1, (entranceY - y) / depthRange)) : 0;
  _c.setHSL(t * 0.667, 1.0, 0.5);
  return _c;
}

export function buildScraps(scraps, entranceY = 0, depthRange = 0) {
  const group = new THREE.Group();
  group.name = 'scraps';

  if (!scraps || scraps.length === 0) return group;

  const material = new THREE.MeshBasicMaterial({
    color: SCRAP_COLOR,
    transparent: true,
    opacity: SCRAP_OPACITY,
    side: THREE.DoubleSide,
    depthWrite: false,
    vertexColors: false,
  });

  // Merge all scraps into a single geometry for performance
  let totalVerts = 0, totalTris = 0;
  for (const sc of scraps) { totalVerts += sc.positions.length / 3; totalTris += sc.indices.length / 3; }

  const mergedPos = new Float32Array(totalVerts * 3);
  const mergedIdx = new Uint32Array(totalTris * 3);
  const mergedCol = new Float32Array(totalVerts * 3);

  let vOff = 0, iOff = 0;
  for (const sc of scraps) {
    mergedPos.set(sc.positions, vOff * 3);
    for (let i = 0; i < sc.indices.length; i++) {
      mergedIdx[iOff + i] = sc.indices[i] + vOff;
    }
    const n = sc.positions.length / 3;
    for (let i = 0; i < n; i++) {
      const y = sc.positions[i * 3 + 1];
      const c = depthColor(y, entranceY, depthRange);
      mergedCol[(vOff + i) * 3    ] = c.r;
      mergedCol[(vOff + i) * 3 + 1] = c.g;
      mergedCol[(vOff + i) * 3 + 2] = c.b;
    }
    vOff += n;
    iOff += sc.indices.length;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(mergedPos, 3));
  geo.setAttribute('color',    new THREE.Float32BufferAttribute(mergedCol, 3));
  geo.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
  geo.computeVertexNormals();

  group.userData.material = material;
  group.add(new THREE.Mesh(geo, material));
  return group;
}
