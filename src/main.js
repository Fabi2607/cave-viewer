import * as THREE from 'three';
import { createScene } from './renderer/scene.js';
import { buildCenterline } from './renderer/centerline.js';
import { buildStations } from './renderer/stations.js';
import { createCamera } from './controls/camera.js';
import { createUI } from './controls/ui.js';
import { parseSurvex3d } from './parsers/survex3d.js';
import { parseLox } from './parsers/therionlox.js';
import { buildScraps } from './renderer/scraps.js';
import { buildSurfaces } from './renderer/surfaces.js';
import { buildTubes } from './renderer/tubes.js';
import { createOrientationGizmo } from './renderer/orientationGizmo.js';
import { createMeasureTool } from './controls/measure.js';
import { createStationInfo } from './controls/stationInfo.js';
import { computeEntranceDistances } from './graph/entranceDistance.js';

const canvas = document.querySelector('canvas');
const { renderer, scene } = createScene(canvas);
const { camera, controls, update: updateControls, setBoundingBox, setView, getActiveCamera, toggleOrtho } = createCamera(renderer, scene);
const orientationGizmo = createOrientationGizmo(renderer, camera, controls);

const measureTool = createMeasureTool(scene, getActiveCamera, renderer);
const stationInfo = createStationInfo(scene, getActiveCamera, renderer);

let stationsRef = null;
const ui = createUI({
  camera, controls, renderer,
  getCamera: getActiveCamera,
  getStations: () => stationsRef,
  onStationClick,
  onEmptyClick: () => stationInfo.clear(),
  onHighlight: highlightStations,
  toggleOrtho,
  onOpenFile: loadData,
  onMeasureToggle() {
    const nowActive = measureTool.toggle();
    if (nowActive) {
      stationInfo.clear();
      ui.setClickHandler(st => measureTool.handleStationPick(st));
    } else {
      ui.setClickHandler(onStationClick);
    }
    return nowActive;
  },
});

let currentCenterline = null;
let currentStations = null;
let currentScraps = null;
let currentSurfaces = null;
let currentTubes = null;
let highlightMarker = null;

function clearScene() {
  if (currentCenterline) {
    scene.remove(currentCenterline);
    currentCenterline.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    currentCenterline = null;
  }
  if (currentStations) {
    scene.remove(currentStations);
    currentStations.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    currentStations = null;
  }
  if (currentScraps) {
    scene.remove(currentScraps);
    currentScraps.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    currentScraps = null;
  }
  if (currentSurfaces) {
    scene.remove(currentSurfaces);
    currentSurfaces.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    currentSurfaces = null;
  }
  if (currentTubes) {
    scene.remove(currentTubes);
    currentTubes.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    currentTubes = null;
  }
  if (highlightMarker) {
    scene.remove(highlightMarker);
    highlightMarker.geometry.dispose();
    highlightMarker = null;
  }
  measureTool.deactivate();
  stationInfo.clear();
  ui.setMeasureActive(false);
  ui.setClickHandler(onStationClick);
  stationsRef = null;
}

function computeEntranceY(stations) {
  let y = -Infinity;
  for (const [, st] of stations) if (st.flags & 0x04) y = Math.max(y, st.y);
  if (y === -Infinity) for (const [, st] of stations) y = Math.max(y, st.y);
  return y;
}

function loadData(name, buffer) {
  try {
    clearScene();

    const isLox = typeof name === 'string' && name.toLowerCase().endsWith('.lox');
    const caveData = isLox ? parseLox(buffer) : parseSurvex3d(buffer);
    const eY = computeEntranceY(caveData.stations);
    let minY = Infinity;
    for (const leg of caveData.legs) minY = Math.min(minY, leg.fromY, leg.toY);
    const depthRange = eY - minY;

    const entranceDist = computeEntranceDistances(caveData.stations, caveData.legs);

    currentCenterline = buildCenterline(caveData.legs, eY);
    currentStations   = buildStations(caveData.stations, eY, entranceDist);
    stationsRef = currentStations;

    scene.add(currentCenterline);
    scene.add(currentStations);

    if (caveData.scraps && caveData.scraps.length > 0) {
      currentScraps = buildScraps(caveData.scraps, eY, depthRange);
      scene.add(currentScraps);
    }

    if (caveData.surfaces && caveData.surfaces.length > 0) {
      currentSurfaces = buildSurfaces(caveData.surfaces, caveData.surfaceBitmaps);
      scene.add(currentSurfaces);
    }

    currentTubes = buildTubes(caveData.legs, caveData.lrud ?? null, caveData.stations, eY, depthRange);
    if (currentTubes) scene.add(currentTubes);

    const box = new THREE.Box3().setFromObject(currentCenterline);
    setBoundingBox(box);
    ui.update(currentCenterline, currentStations, currentScraps, currentSurfaces, currentTubes);

    const info = document.getElementById('info');
    if (info) {
      const surveyLegs = caveData.legs.filter(l => !(l.flags & 0x05)).length;
      const crs = caveData.metadata.coordSys ? ` — CRS ${caveData.metadata.coordSys}` : '';
      info.textContent = `${caveData.metadata.title} — ${caveData.stations.size} stations, ${surveyLegs} legs${crs}`;
    }

    emit({ type: 'ready' });
  } catch (err) {
    emit({ type: 'load-error', message: err.message });
  }
}

function onStationClick(st) {
  stationInfo.show(st);
  const { name, x, y, z, depth, entranceDistance } = st;
  emit({ type: 'station-clicked', name, x, y, z, depth, entranceDistance });
}

function highlightStations(names) {
  if (highlightMarker) {
    scene.remove(highlightMarker);
    highlightMarker.geometry.dispose();
    highlightMarker.material.dispose();
    highlightMarker = null;
  }
  if (!stationsRef || !names || names.length === 0) return;

  const nameSet = names instanceof Set ? names : new Set(names);
  const positions = [];
  stationsRef.traverse(obj => {
    if (!obj.isPoints || !obj.userData.stations) return;
    const pos = obj.geometry.attributes.position;
    obj.userData.stations.forEach((s, i) => {
      if (nameSet.has(s.name)) positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    });
  });
  if (positions.length === 0) return;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  highlightMarker = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xffff00, size: 10, sizeAttenuation: false, depthTest: false,
  }));
  highlightMarker.renderOrder = 998;
  scene.add(highlightMarker);
}

function highlightStation(stationName) {
  highlightStations([stationName]);
}

function emit(msg) {
  if (typeof acquireVsCodeApi === "function") {
    acquireVsCodeApi().postMessage(msg, '*')
  }else {
    window.parent.postMessage(msg, '*');
  }

    
}

window.addEventListener('keydown', (e) => {
  if (e.target !== document.body && e.target.tagName !== 'CANVAS') return;
  if (e.key === 'Escape') {
    if (measureTool.isActive()) {
      measureTool.deactivate();
      ui.setMeasureActive(false);
      ui.setClickHandler(onStationClick);
    } else {
      stationInfo.clear();
    }
    return;
  }
  const key = e.key.toUpperCase();
  if (key === 'O') { ui.setProjLabel(toggleOrtho()); return; }
  if (key === 'M') {
    const nowActive = measureTool.toggle();
    ui.setMeasureActive(nowActive);
    if (nowActive) {
      stationInfo.clear();
      ui.setClickHandler(st => measureTool.handleStationPick(st));
    } else {
      ui.setClickHandler(onStationClick);
    }
  }
});

// Inbound postMessage API
window.addEventListener('message', (e) => {
  const msg = e.data;
  if (!msg || typeof msg.type !== 'string') return;
  switch (msg.type) {
    case 'load-file':         loadData(msg.name, msg.data); break;
    case 'set-view':          setView(msg.view); break;
    case 'highlight-station': highlightStation(msg.name); break;
  }
});
emit({ type: 'webview-ready' });

// Dev: auto-load fixture only when running standalone (not embedded in an iframe)
if (import.meta.env.DEV && window.self === window.top) {
  fetch('/fixtures/Maulwurfstunnel_Seitengang.3d')
    .then(r => r.arrayBuffer())
    .then(buf => loadData('Maulwurfstunnel_Seitengang.3d', buf))
    .catch(console.error);
}

function animate() {
  requestAnimationFrame(animate);
  updateControls();
  renderer.render(scene, getActiveCamera());
  orientationGizmo.render();
  measureTool.update();
  stationInfo.update();
}
animate();
