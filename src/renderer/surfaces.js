import * as THREE from 'three';

const SURFACE_COLOR   = 0x8b7355; // earthy brown
const SURFACE_OPACITY = 0.70;

/**
 * Build a THREE.Group containing one merged terrain Mesh from all surface grids.
 * @param {Array<{positions: Float32Array, indices: Uint32Array}>} surfaces
 * @returns {THREE.Group}
 */
export function buildSurfaces(surfaces) {
  const group = new THREE.Group();
  group.name = 'surfaces';

  if (!surfaces || surfaces.length === 0) return group;

  const material = new THREE.MeshStandardMaterial({
    color: SURFACE_COLOR,
    transparent: true,
    opacity: SURFACE_OPACITY,
    side: THREE.DoubleSide,
    roughness: 0.85,
    metalness: 0,
  });

  let totalVerts = 0, totalTris = 0;
  for (const sf of surfaces) {
    totalVerts += sf.positions.length / 3;
    totalTris  += sf.indices.length  / 3;
  }

  const mergedPos = new Float32Array(totalVerts * 3);
  const mergedIdx = new Uint32Array(totalTris * 3);

  let vOff = 0, iOff = 0;
  for (const sf of surfaces) {
    mergedPos.set(sf.positions, vOff * 3);
    for (let i = 0; i < sf.indices.length; i++) {
      mergedIdx[iOff + i] = sf.indices[i] + vOff;
    }
    vOff += sf.positions.length / 3;
    iOff += sf.indices.length;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(mergedPos, 3));
  geo.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
  geo.computeVertexNormals();

  group.add(new THREE.Mesh(geo, material));
  return group;
}
