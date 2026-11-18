import * as THREE from 'three';
import { depthColorCache } from './depthColor.js';

/** @param {object} scale  createDepthScale() result */
export function buildCenterline(legs, scale) {
  const surveyPos = [];
  const splayPos = [];
  const surfacePos = [];

  for (const leg of legs) {
    const isSplay   = (leg.flags & 0x04) !== 0;
    const isSurface = (leg.flags & 0x01) !== 0;

    if (isSplay) {
      splayPos.push(leg.fromX, leg.fromY, leg.fromZ, leg.toX, leg.toY, leg.toZ);
    } else if (isSurface) {
      surfacePos.push(leg.fromX, leg.fromY, leg.fromZ, leg.toX, leg.toY, leg.toZ);
    } else {
      surveyPos.push(leg.fromX, leg.fromY, leg.fromZ, leg.toX, leg.toY, leg.toZ);
    }
  }

  const group = new THREE.Group();
  group.name = 'centerline';
  const recolor = [];   // per depth-coloured geometry: scale → colour attribute

  if (surveyPos.length) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(surveyPos);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    recolor.push([geo, depthColorCache(pos)]);
    const seg = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true }));
    seg.name = 'survey';
    group.add(seg);
  }

  if (splayPos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(splayPos, 3));
    const seg = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x888888, transparent: true, opacity: 0.4 }));
    seg.name = 'splays';
    group.add(seg);
  }

  if (surfacePos.length) {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(surfacePos);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    recolor.push([geo, depthColorCache(pos)]);
    const seg = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6 }));
    seg.name = 'surface';
    group.add(seg);
  }

  group.userData.controller = {
    /** Recolour with another depth colour scale (altitude or per-system depth). */
    setColorScale(s) {
      for (const [geo, colors] of recolor) geo.setAttribute('color', colors(s));
    },
  };
  group.userData.controller.setColorScale(scale);
  return group;
}
