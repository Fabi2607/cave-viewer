import * as THREE from 'three';

const STATION_MAT = new THREE.PointsMaterial({ color: 0x888888, size: 3, sizeAttenuation: false });
const ENTRANCE_MAT = new THREE.PointsMaterial({ color: 0x00ff88, size: 6, sizeAttenuation: false });

export function buildStations(stations) {
  const positions = [];
  const entrancePositions = [];

  for (const [, st] of stations) {
    const isEntrance = (st.flags & 0x01) !== 0;
    const target = isEntrance ? entrancePositions : positions;
    target.push(st.x, st.y, st.z);
  }

  const group = new THREE.Group();

  if (positions.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    group.add(new THREE.Points(geo, STATION_MAT));
  }

  if (entrancePositions.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(entrancePositions, 3));
    group.add(new THREE.Points(geo, ENTRANCE_MAT));
  }

  group.name = 'stations';
  return group;
}
