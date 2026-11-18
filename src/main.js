import * as THREE from 'three';
import { createScene } from './renderer/scene.js';
import { buildCenterline } from './renderer/centerline.js';
import { buildStations } from './renderer/stations.js';
import { createCamera } from './controls/camera.js';
import { createUI } from './controls/ui.js';
import { parseCaveFile } from './parsers/index.js';
import { buildScraps } from './renderer/scraps.js';
import { buildSurfaces } from './renderer/surfaces.js';
import { buildWalls } from './renderer/walls.js';
import { computeWallsAsync } from './renderer/wallsClient.js';
import { createOrientationGizmo } from './renderer/orientationGizmo.js';
import { createMeasureTool } from './controls/measure.js';
import { createStationInfo } from './controls/stationInfo.js';
import { computeEntranceDistances } from './graph/entranceDistance.js';
import { computeStationDepths } from './graph/stationDepth.js';
import { buildStationGraph } from './graph/stationGraph.js';

// VS Code allows acquireVsCodeApi() only once per webview; later calls throw
const vscodeApi = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;

// Render-on-demand state (see requestRender/frame at the end)
let frameRequested = false;
const renderStats = { frames: 0 };

const canvas = document.querySelector('canvas');
const { renderer, scene } = createScene(canvas);
const { camera, controls, update: updateControls, setBoundingBox, setView, getActiveCamera, toggleOrtho } = createCamera(renderer, scene, requestRender);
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
  isPinned: (name) => stationInfo.isShown(name),
  onHighlight: highlightStations,
  toggleOrtho,
  setView,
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
ui.setProjLabel(getActiveCamera().isOrthographicCamera);

let currentCenterline = null;
let currentStations = null;
let currentScraps = null;
let currentSurfaces = null;
let currentWalls = null;
let wallsBuilder = null;
let wallsJob = null;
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
  if (currentWalls) {
    scene.remove(currentWalls);
    currentWalls.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    currentWalls = null;
  }
  wallsBuilder = null;
  wallsJob?.cancel();
  wallsJob = null;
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
  // Parse before clearing, so a bad file leaves the current cave on screen
  let caveData;
  try {
    caveData = parseCaveFile(name, buffer);
  } catch (err) {
    reportLoadError(name, err, !!currentCenterline);
    return;
  }
  try {
    clearScene();
    const eY = computeEntranceY(caveData.stations);
    let minY = Infinity;
    for (const leg of caveData.legs) minY = Math.min(minY, leg.fromY, leg.toY);
    const depthRange = eY - minY;

    // One station graph (stations at the same point share a node) for both analyses
    const graph = buildStationGraph(caveData.stations, caveData.legs);
    const entranceDist = computeEntranceDistances(caveData.stations, caveData.legs, graph);

    currentCenterline = buildCenterline(caveData.legs, eY);
    // Depth below the highest station of each station's own cave system
    const depths = computeStationDepths(caveData.stations, caveData.legs, graph);
    currentStations   = buildStations(caveData.stations, depths, entranceDist);
    stationsRef = currentStations;

    scene.add(currentCenterline);
    scene.add(currentStations);

    if (caveData.scraps && caveData.scraps.length > 0) {
      currentScraps = buildScraps(caveData.scraps, eY, depthRange);
      scene.add(currentScraps);
    }

    if (caveData.surfaces && caveData.surfaces.length > 0) {
      currentSurfaces = buildSurfaces(caveData.surfaces, caveData.surfaceBitmaps, requestRender);
      scene.add(currentSurfaces);
    }

    // Walls are built lazily the first time the layer is switched on
    // and are computed in a web worker. Resolves to null if another file
    // was loaded in the meantime.
    const builder = async () => {
      if (wallsBuilder !== builder) return null;
      if (currentWalls) return currentWalls;
      if (!wallsJob) wallsJob = computeWallsAsync(caveData);
      const job = wallsJob;
      let result;
      try {
        result = await job.promise;
      } catch (err) {
        if (wallsBuilder !== builder) return null; // cancelled by a reload
        throw err;
      } finally {
        if (wallsJob === job) wallsJob = null;
      }
      if (wallsBuilder !== builder) return null;
      if (!currentWalls) {
        currentWalls = buildWalls(caveData, eY, depthRange, result);
        scene.add(currentWalls);
        requestRender();
      }
      return currentWalls;
    };
    wallsBuilder = builder;

    const box = new THREE.Box3().setFromObject(currentCenterline);
    setBoundingBox(box);
    ui.update(currentCenterline, currentStations, currentScraps, currentSurfaces, caveData.legs.length ? builder : null, name);
    ui.setAltitudeRange(eY, minY);

    const info = document.getElementById('info');
    if (info) {
      info.classList.remove('error');
      const surveyLegs = caveData.legs.filter(l => !(l.flags & 0x05)).length;
      const crs = caveData.metadata.coordSys ? ` — CRS ${caveData.metadata.coordSys}` : '';
      info.textContent = `${caveData.metadata.title} — ${caveData.stations.size} stations, ${surveyLegs} legs${crs}`;
    }

    requestRender();
    emit({ type: 'ready' });
  } catch (err) {
    reportLoadError(name, err, false);
  }
}

// Show a failed load in the info bar and the console, and tell the host
function reportLoadError(name, err, keptPrevious) {
  console.error(`cave-viewer: could not open ${name}:`, err);
  const info = document.getElementById('info');
  if (info) {
    const kept = keptPrevious ? ' (still showing the previous file)' : '';
    info.textContent = `Could not open ${name || 'file'}: ${err.message}${kept}`;
    info.classList.add('error');
  }
  emit({ type: 'load-error', message: err.message });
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
  if (vscodeApi) vscodeApi.postMessage(msg);
  else window.parent.postMessage(msg, '*');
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
  requestRender();
});
emit({ type: 'webview-ready' });

// Dev-only debug handle (used by automated visual checks)
if (import.meta.env.DEV) window.__viewer = { scene, controls, getActiveCamera, getWalls: () => currentWalls, requestRender, stats: renderStats };

// Dev: auto-load fixture only when running standalone (not embedded in an iframe)
if (import.meta.env.DEV && window.self === window.top) {
  fetch('/fixtures/Maulwurfstunnel_Seitengang.3d')
    .then(r => r.arrayBuffer())
    .then(buf => loadData('Maulwurfstunnel_Seitengang.3d', buf))
    .catch(console.error);
}

// Camera-mounted light so wall relief stays readable from any angle
const headlight = new THREE.DirectionalLight(0xffffff, 0);
scene.add(headlight, headlight.target);

// Render on demand: a frame is drawn only after something may have changed,
// and frames continue only while the camera or its indicator is animating
// (damping), so an idle viewer uses no CPU/GPU. Panel and keyboard changes
// are caught by the document-level listeners below; asynchronous changes
// (walls built, terrain texture loaded, host messages) call requestRender().
function requestRender() {
  if (frameRequested) return;
  frameRequested = true;
  requestAnimationFrame(frame);
}
for (const type of ['input', 'change', 'click', 'keydown', 'pointerup']) {
  document.addEventListener(type, requestRender, { passive: true });
}
window.addEventListener('resize', requestRender);

function frame() {
  frameRequested = false;
  renderStats.frames++;
  const animating = updateControls();
  if (currentWalls?.visible) {
    headlight.intensity = 0.9;
    headlight.position.copy(getActiveCamera().position);
    headlight.target.position.copy(controls.target);
  } else {
    headlight.intensity = 0;
  }
  renderer.render(scene, getActiveCamera());
  orientationGizmo.render();
  measureTool.update();
  stationInfo.update();
  if (animating) requestRender();
}
requestRender();
