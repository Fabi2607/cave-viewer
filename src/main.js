import * as THREE from 'three';
import { createScene } from './renderer/scene.js';
import { buildCenterline } from './renderer/centerline.js';
import { buildStations } from './renderer/stations.js';
import { createCamera } from './controls/camera.js';
import { createUI } from './controls/ui.js';
import { parseSurvex3d } from './parsers/survex3d.js';

const canvas = document.querySelector('canvas');
const { renderer, scene } = createScene(canvas);
const { camera, controls, update: updateControls, setBoundingBox } = createCamera(renderer, scene);

async function loadFile(url) {
  const resp = await fetch(url);
  const buffer = await resp.arrayBuffer();
  const caveData = parseSurvex3d(buffer);

  // Find the elevation of the highest entrance station (→ depth reference)
  let entranceY = -Infinity;
  for (const [, st] of caveData.stations) {
    if (st.flags & 0x04) entranceY = Math.max(entranceY, st.y);
  }
  if (entranceY === -Infinity) {
    for (const [, st] of caveData.stations) entranceY = Math.max(entranceY, st.y);
  }

  const centerline = buildCenterline(caveData.legs, entranceY);
  const stations   = buildStations(caveData.stations, entranceY);
  scene.add(centerline);
  scene.add(stations);

  const box = new THREE.Box3().setFromObject(centerline);
  setBoundingBox(box);

  createUI({ camera, controls, renderer, centerline, stations });

  const info = document.getElementById('info');
  if (info) {
    const surveyLegs = caveData.legs.filter(l => !(l.flags & 0x05)).length;
    info.textContent = `${caveData.metadata.title} — ${caveData.stations.size} stations, ${surveyLegs} legs`;
  }
}

loadFile('/fixtures/Riesending.3d').catch(console.error);

function animate() {
  requestAnimationFrame(animate);
  updateControls();
  renderer.render(scene, camera);
}
animate();
