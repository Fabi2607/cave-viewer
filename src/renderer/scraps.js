import * as THREE from 'three';

const SCRAP_COLOR   = 0x88aacc;
const SCRAP_OPACITY = 0.35;

import { depthColorCache } from './depthColor.js';

/** @param {object} scale  createDepthScale() result */
export function buildScraps(scraps, scale) {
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
  const colors = depthColorCache(mergedPos);
  geo.setAttribute('color', colors(scale));
  geo.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
  geo.computeVertexNormals();

  group.userData.material = material;
  group.userData.controller = {
    /** Recolour with another depth colour scale (altitude or per-system depth). */
    setColorScale(s) { geo.setAttribute('color', colors(s)); },
  };
  group.add(new THREE.Mesh(geo, material));
  return group;
}
