import * as THREE from 'three';

const SCRAP_COLOR   = 0x88aacc;
const SCRAP_OPACITY = 0.35;

/**
 * Build a THREE.Group containing one Mesh per scrap polygon.
 * @param {Array<{positions: Float32Array, indices: Uint32Array}>} scraps
 * @returns {THREE.Group}
 */
export function buildScraps(scraps) {
  const group = new THREE.Group();
  group.name = 'scraps';

  if (!scraps || scraps.length === 0) return group;

  const material = new THREE.MeshBasicMaterial({
    color: SCRAP_COLOR,
    transparent: true,
    opacity: SCRAP_OPACITY,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  // Merge all scraps into a single geometry for performance
  let totalVerts = 0, totalTris = 0;
  for (const sc of scraps) { totalVerts += sc.positions.length / 3; totalTris += sc.indices.length / 3; }

  const mergedPos = new Float32Array(totalVerts * 3);
  const mergedIdx = new Uint32Array(totalTris * 3);

  let vOff = 0, iOff = 0;
  for (const sc of scraps) {
    mergedPos.set(sc.positions, vOff * 3);
    for (let i = 0; i < sc.indices.length; i++) {
      mergedIdx[iOff + i] = sc.indices[i] + vOff;
    }
    vOff += sc.positions.length / 3;
    iOff += sc.indices.length;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(mergedPos, 3));
  geo.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
  geo.computeVertexNormals();

  group.add(new THREE.Mesh(geo, material));
  return group;
}
