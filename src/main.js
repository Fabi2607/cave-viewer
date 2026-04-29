import * as THREE from 'three';
import { createScene } from './renderer/scene.js';
import { buildCenterline } from './renderer/centerline.js';
import { buildStations } from './renderer/stations.js';
import { createCamera } from './controls/camera.js';
import { parseSurvex3d } from './parsers/survex3d.js';

const canvas = document.querySelector('canvas');
const { renderer, scene } = createScene(canvas);
const { camera, update: updateControls, setBoundingBox } = createCamera(renderer, scene);

async function loadFile(url) {
  const resp = await fetch(url);
  const buffer = await resp.arrayBuffer();
  const caveData = parseSurvex3d(buffer);

  const centerline = buildCenterline(caveData.legs);
  const stations = buildStations(caveData.stations);
  scene.add(centerline);
  scene.add(stations);

  const box = new THREE.Box3().setFromObject(centerline);
  setBoundingBox(box);

  const info = document.getElementById('info');
  if (info) {
    info.textContent = `${caveData.metadata.title} — ${caveData.stations.size} stations, ${caveData.legs.length} legs`;
  }
}

loadFile('/fixtures/Riesending.3d').catch(console.error);

function animate() {
  requestAnimationFrame(animate);
  updateControls();
  renderer.render(scene, camera);
}
animate();
