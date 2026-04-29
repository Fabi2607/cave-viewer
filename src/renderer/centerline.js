import * as THREE from 'three';

const SURVEY_MAT = new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 1 });
const SPLAY_MAT = new THREE.LineBasicMaterial({ color: 0xffffff, linewidth: 1, transparent: true, opacity: 0.4 });

export function buildCenterline(legs) {
  const surveyVerts = [];
  const splayVerts = [];

  for (const leg of legs) {
    const isSplay = (leg.flags & 0x04) !== 0;
    const target = isSplay ? splayVerts : surveyVerts;
    target.push(leg.fromX, leg.fromY, leg.fromZ, leg.toX, leg.toY, leg.toZ);
  }

  const group = new THREE.Group();

  if (surveyVerts.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(surveyVerts, 3));
    group.add(new THREE.LineSegments(geo, SURVEY_MAT));
  }

  if (splayVerts.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(splayVerts, 3));
    const splays = new THREE.LineSegments(geo, SPLAY_MAT);
    splays.name = 'splays';
    group.add(splays);
  }

  group.name = 'centerline';
  return group;
}
