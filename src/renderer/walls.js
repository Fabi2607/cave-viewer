// Cave wall layer — Three.js mesh/material around the geometry computed in
// wallsGeometry.js (see there for how wall data sources are chosen).

import * as THREE from 'three';
import { computeWalls, SOURCE_INFO, WALL_COLOR } from './wallsGeometry.js';

export { computeWalls, RING_SEGMENTS, SOURCE_INFO, SRC_SCRAP, SRC_SPLAY, SRC_LRUD, SRC_APPROX } from './wallsGeometry.js';

/**
 * Build the Walls layer: generated passage walls plus opaque scrap geometry,
 * sharing one lit material. Colour modes: 'plain' | 'depth' | 'source'.
 * Pass `computed` (a computeWalls() result, e.g. from the worker) to skip
 * the expensive step on this thread.
 */
export function buildWalls(caveData, entranceY = 0, depthRange = 0, computed = null) {
  const w = computed ?? computeWalls(caveData);

  // Merge scraps (as walls) and generated tubes into a single geometry
  const scraps = caveData.scraps ?? [];
  let sv = 0, si = 0;
  for (const sc of scraps) { sv += sc.positions.length / 3; si += sc.indices.length; }
  const tv = w.positions.length / 3;
  const totalV = sv + tv;

  const positions = new Float32Array(totalV * 3);
  const indices = new Uint32Array(si + w.indices.length);
  const sources = new Uint8Array(totalV);
  let vOff = 0, iOff = 0;
  for (const sc of scraps) {
    positions.set(sc.positions, vOff * 3);
    for (let i = 0; i < sc.indices.length; i++) indices[iOff + i] = sc.indices[i] + vOff;
    vOff += sc.positions.length / 3;
    iOff += sc.indices.length;
  }
  // sources[0..sv) already SRC_SCRAP (0)
  positions.set(w.positions, vOff * 3);
  sources.set(w.sources, vOff);
  for (let i = 0; i < w.indices.length; i++) indices[iOff + i] = w.indices[i] + vOff;

  const depthCol = new Float32Array(totalV * 3);
  const srcCol = new Float32Array(totalV * 3);
  const c = new THREE.Color();
  const palette = SOURCE_INFO.map(s => new THREE.Color(s.color));
  for (let v = 0; v < totalV; v++) {
    const y = positions[v * 3 + 1];
    const t = depthRange > 0 ? Math.max(0, Math.min(1, (entranceY - y) / depthRange)) : 0;
    c.setHSL(t * 0.667, 0.85, 0.55);
    depthCol[v * 3] = c.r; depthCol[v * 3 + 1] = c.g; depthCol[v * 3 + 2] = c.b;
    const p = palette[sources[v]];
    srcCol[v * 3] = p.r; srcCol[v * 3 + 1] = p.g; srcCol[v * 3 + 2] = p.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const depthAttr = new THREE.BufferAttribute(depthCol, 3);
  const srcAttr = new THREE.BufferAttribute(srcCol, 3);
  geo.setAttribute('color', depthAttr);
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    color: WALL_COLOR,
    roughness: 0.92,
    metalness: 0,
    side: THREE.DoubleSide,
    vertexColors: false,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'walls-mesh';
  const group = new THREE.Group();
  group.name = 'walls';
  group.add(mesh);

  const legCounts = [0, 0, 0, 0];
  for (const s of w.legSources) legCounts[s]++;

  group.userData.controller = {
    legCounts,
    setColorMode(mode) {
      if (mode === 'plain') {
        material.vertexColors = false;
        material.color.set(WALL_COLOR);
      } else {
        material.vertexColors = true;
        material.color.set(0xffffff);
        geo.setAttribute('color', mode === 'source' ? srcAttr : depthAttr);
      }
      material.needsUpdate = true;
    },
  };
  return group;
}

