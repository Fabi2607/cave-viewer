import * as THREE from 'three';
import { depthColor } from './depthColor.js';

const _c = new THREE.Color();

/** @param {object} scale  createDepthScale() result */
export function buildCenterline(legs, scale) {
  const surveyPos = [], surveyCol = [];
  const splayPos = [];
  const surfacePos = [], surfaceCol = [];

  for (const leg of legs) {
    const isSplay   = (leg.flags & 0x04) !== 0;
    const isSurface = (leg.flags & 0x01) !== 0;

    if (isSplay) {
      splayPos.push(leg.fromX, leg.fromY, leg.fromZ, leg.toX, leg.toY, leg.toZ);
    } else if (isSurface) {
      surfacePos.push(leg.fromX, leg.fromY, leg.fromZ, leg.toX, leg.toY, leg.toZ);
      let c = depthColor(leg.fromY, scale, _c);
      surfaceCol.push(c.r, c.g, c.b);
      c = depthColor(leg.toY, scale, _c);
      surfaceCol.push(c.r, c.g, c.b);
    } else {
      surveyPos.push(leg.fromX, leg.fromY, leg.fromZ, leg.toX, leg.toY, leg.toZ);
      let c = depthColor(leg.fromY, scale, _c);
      surveyCol.push(c.r, c.g, c.b);
      c = depthColor(leg.toY, scale, _c);
      surveyCol.push(c.r, c.g, c.b);
    }
  }

  const group = new THREE.Group();
  group.name = 'centerline';

  if (surveyPos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(surveyPos, 3));
    geo.setAttribute('color',    new THREE.Float32BufferAttribute(surveyCol, 3));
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
    geo.setAttribute('position', new THREE.Float32BufferAttribute(surfacePos, 3));
    geo.setAttribute('color',    new THREE.Float32BufferAttribute(surfaceCol, 3));
    const seg = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6 }));
    seg.name = 'surface';
    group.add(seg);
  }

  return group;
}
