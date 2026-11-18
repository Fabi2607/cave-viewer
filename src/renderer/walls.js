// Cave wall layer — Three.js mesh/material around the geometry computed in
// wallsGeometry.js (see there for how wall data sources are chosen).

import * as THREE from 'three';
import { computeWalls, SOURCE_INFO, WALL_COLOR } from './wallsGeometry.js';
import { depthColorCache } from './depthColor.js';

export { computeWalls, RING_SEGMENTS, SOURCE_INFO, SRC_SCRAP, SRC_SPLAY, SRC_LRUD, SRC_APPROX } from './wallsGeometry.js';

/**
 * Build the Walls layer: generated passage walls plus opaque scrap geometry,
 * sharing one lit material. Colour modes: 'plain' | 'scale' | 'source'.
 * `scale` is the shared depth colour scale (createDepthScale). Pass `computed`
 * (a computeWalls() result, e.g. from the worker) to skip
 * the expensive step on this thread.
 */
export function buildWalls(caveData, scale, computed = null) {
  const w = computed ?? computeWalls(caveData);
  const { positions, normals, indices, sources, origin } = w;
  const totalV = positions.length / 3;

  // Depth colours on demand per scale (paler: lit surface); source colours fixed
  const depthColors = depthColorCache(positions, { offset: origin, muted: true });
  const srcCol = new Float32Array(totalV * 3);
  const palette = SOURCE_INFO.map(s => new THREE.Color(s.color));
  for (let v = 0; v < totalV; v++) {
    const p = palette[sources[v]];
    srcCol[v * 3] = p.r; srcCol[v * 3 + 1] = p.g; srcCol[v * 3 + 2] = p.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  const srcAttr = new THREE.BufferAttribute(srcCol, 3);
  let colorScale = scale;
  let colorMode = 'plain';
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();

  const material = createRockMaterial();

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'walls-mesh';
  mesh.position.set(origin[0], origin[1], origin[2]);
  const group = new THREE.Group();
  group.name = 'walls';
  group.add(mesh);

  const legCounts = [0, 0, 0, 0];
  for (const s of w.legSources) legCounts[s]++;

  const controller = {
    legCounts,
    /** 'plain' | 'scale' (the depth colour scale) | 'source' */
    setColorMode(mode) {
      colorMode = mode;
      if (mode === 'plain') {
        material.vertexColors = false;
        material.color.set(WALL_COLOR);
      } else {
        material.vertexColors = true;
        material.color.set(0xffffff);
        geo.setAttribute('color', mode === 'source' ? srcAttr : depthColors(colorScale));
      }
      material.needsUpdate = true;
    },
    /** Switch the depth colour scale; colours are computed when first shown. */
    setColorScale(s) {
      colorScale = s;
      if (colorMode === 'scale') controller.setColorMode('scale');
    },
  };
  group.userData.controller = controller;
  return group;
}


// ---------------------------------------------------------------------------
// Rock material: MeshStandardMaterial plus procedural detail in object space
// (positions are origin-relative, so float precision holds at UTM coords).
//   - bump: fractal value noise perturbs the shading normal
//   - tone: low-frequency brightness variation
// Octaves fade out once they get smaller than a pixel to avoid shimmering.
// ---------------------------------------------------------------------------

const ROCK_GLSL = /* glsl */ `
varying vec3 vCavePos;
uniform float uCaveBump;
float cvHash(vec3 p3) {             // Dave Hoskins, "Hash without Sine" (MIT)
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float cvNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(cvHash(i), cvHash(i + vec3(1, 0, 0)), u.x),
                 mix(cvHash(i + vec3(0, 1, 0)), cvHash(i + vec3(1, 1, 0)), u.x), u.y),
             mix(mix(cvHash(i + vec3(0, 0, 1)), cvHash(i + vec3(1, 0, 1)), u.x),
                 mix(cvHash(i + vec3(0, 1, 1)), cvHash(i + vec3(1, 1, 1)), u.x), u.y), u.z);
}
float cvFbm(vec3 p, float fw) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * (1.0 - smoothstep(0.25, 0.7, fw)) * (cvNoise(p) - 0.5);
    p = p * 2.07 + vec3(3.1, 1.7, 5.3);
    fw *= 2.07;
    a *= 0.5;
  }
  return s;
}
`;

function createRockMaterial() {
  const material = new THREE.MeshStandardMaterial({
    color: WALL_COLOR,
    roughness: 0.95,
    metalness: 0,
    side: THREE.DoubleSide,
    vertexColors: false,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCaveBump = { value: 0.12 };   // bump height in metres
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCavePos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCavePos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + ROCK_GLSL)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 cvP = vCavePos * 1.7;
        float cvH = cvFbm(cvP, length(fwidth(cvP)));
        vec3 cvQ = vCavePos * 0.22 + 11.0;
        float cvTone = cvFbm(cvQ, length(fwidth(cvQ)));
        diffuseColor.rgb *= clamp(1.0 + 0.45 * cvTone + 0.3 * cvH, 0.5, 1.5);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // Bump from a procedural height (cf. three.js perturbNormalArb)
          vec3 cvSp = -vViewPosition;
          vec3 cvSx = dFdx(cvSp), cvSy = dFdy(cvSp);
          vec3 cvR1 = cross(cvSy, normal), cvR2 = cross(normal, cvSx);
          float cvDet = dot(cvSx, cvR1) * faceDirection;
          vec2 cvDH = vec2(dFdx(cvH), dFdy(cvH)) * uCaveBump;
          vec3 cvGrad = sign(cvDet) * (cvDH.x * cvR1 + cvDH.y * cvR2);
          normal = normalize(abs(cvDet) * normal - cvGrad);
        }`);
  };
  material.customProgramCacheKey = () => 'cave-rock';
  return material;
}
