import * as THREE from 'three';

/** @param {Map<string, number>} depths  station name → depth in metres (computeStationDepths) */
export function buildStations(stations, depths, entranceDist = null) {
  const regPos = [], regData = [];
  const entPos = [], entData = [];

  for (const [name, st] of stations) {
    const isEntrance = (st.flags & 0x04) !== 0;
    const depth = depths.get(name) ?? 0;
    const entranceDistance = entranceDist?.get(name) ?? null;
    const record = { name, depth, x: st.x, y: st.y, z: st.z, entranceDistance };
    if (isEntrance) {
      entPos.push(st.x, st.y, st.z);
      entData.push(record);
    } else {
      regPos.push(st.x, st.y, st.z);
      regData.push(record);
    }
  }

  const group = new THREE.Group();
  group.name = 'stations';

  if (regPos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(regPos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x888888, size: 3, sizeAttenuation: false }));
    pts.name = 'regular';
    pts.userData.stations = regData;
    group.add(pts);
  }

  if (entPos.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(entPos, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x00ff88, size: 6, sizeAttenuation: false }));
    pts.name = 'entrances';
    pts.userData.stations = entData;
    group.add(pts);
  }

  return group;
}
