import * as THREE from 'three';

/**
 * @param {Map<string, number>} depths  station name → depth in metres (computeStationDepths)
 * @param {{e:number,n:number}} origin  local origin (caveData.origin); records keep
 *   scene coordinates in x/y/z and real map coordinates in east/north
 * @param {Map<string,{text,named}>} names  entrance station → its name (entranceNames)
 */
export function buildStations(stations, depths, entranceDist = null, origin = { e: 0, n: 0 }, names = null) {
  const regPos = [], regData = [];
  const entPos = [], entData = [];

  for (const [name, st] of stations) {
    const isEntrance = (st.flags & 0x04) !== 0;
    const depth = depths.get(name) ?? 0;
    const entranceDistance = entranceDist?.get(name) ?? null;
    const record = { name, depth, x: st.x, y: st.y, z: st.z, east: origin.e + st.x, north: origin.n - st.z, entranceDistance };
    if (isEntrance) {
      entPos.push(st.x, st.y, st.z);
      const name = names?.get(record.name);
      if (name?.named) record.title = name.text;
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
