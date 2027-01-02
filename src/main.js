import * as THREE from 'three';
import { createScene } from './renderer/scene.js';
import { buildCenterline } from './renderer/centerline.js';
import { createDepthScale, createSystemDepthScale, entranceTop } from './renderer/depthColor.js';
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
import { computeStationDepths, computeSystemTops } from './graph/stationDepth.js';
import { createSystemDepthField } from './graph/systemDepthField.js';
import { entranceNames, surveyTitles } from './graph/nameLabels.js';
import { createNameLabels } from './renderer/nameLabels.js';
import { buildStationGraph } from './graph/stationGraph.js';
import { disposeObject } from './renderer/dispose.js';

// VS Code allows acquireVsCodeApi() only once per webview; later calls throw
const vscodeApi = typeof acquireVsCodeApi === 'function' ? acquireVsCodeApi() : null;

// Render-on-demand state (see requestRender/frame at the end)
let frameRequested = false;
const renderStats = { frames: 0 };

const canvas = document.querySelector('canvas');
const { renderer, scene } = createScene(canvas);
const { camera, controls, update: updateControls, setBoundingBox, setView, getActiveCamera, toggleOrtho } = createCamera(renderer, scene, requestRender);
const orientationGizmo = createOrientationGizmo(renderer, camera, controls);

const nameLabels = createNameLabels(renderer);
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
  onToggleProjection: toggleProjection,
  onColorScale: setColorScale,
  onNames: setNamesShown,
  setView,
  onOpenFile: loadData,
  onMeasureToggle: toggleMeasure,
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
const COLOR_SCALE_KEY = 'cave-viewer.color-scale';
let colorScales = null;     // { altitude, depth|null } for the loaded file
let colorScaleKind = loadColorScalePref();
const NAMES_KEY = { entrance: 'cave-viewer.entrance-names', survey: 'cave-viewer.survey-titles' };
const namesShown = { entrance: loadNamesPref('entrance'), survey: loadNamesPref('survey') };
for (const kind in namesShown) nameLabels.setShown(kind, namesShown[kind]);

function clearScene() {
  for (const obj of [currentCenterline, currentStations, currentScraps, currentSurfaces, currentWalls]) {
    if (!obj) continue;
    scene.remove(obj);
    disposeObject(obj);
  }
  currentCenterline = currentStations = currentScraps = currentSurfaces = currentWalls = null;
  wallsBuilder = null;
  wallsJob?.cancel();
  wallsJob = null;
  if (highlightMarker) {
    scene.remove(highlightMarker);
    disposeObject(highlightMarker);
    highlightMarker = null;
  }
  setMeasureMode(false);
  stationInfo.clear();
  nameLabels.clear();
  stationsRef = null;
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
    // One station graph (stations at the same point share a node) for the analyses
    const graph = buildStationGraph(caveData.stations, caveData.legs);
    const entranceDist = computeEntranceDistances(caveData.stations, caveData.legs, graph);
    const tops = computeSystemTops(graph);

    // Colour scales: whole-file altitude (highest entrance → lowest survey
    // point) and per-system depth (null if no station has an underground leg)
    let minY = Infinity;
    for (const leg of caveData.legs) minY = Math.min(minY, leg.fromY, leg.toY);
    const field = createSystemDepthField(graph, tops);
    colorScales = {
      altitude: createDepthScale(entranceTop(caveData.stations), minY),
      depth: field ? createSystemDepthScale(field) : null,
    };
    const colorScale = activeColorScale();

    currentCenterline = buildCenterline(caveData.legs, colorScale);
    // Depth below the highest station of each station's own cave system
    const depths = computeStationDepths(caveData.stations, caveData.legs, graph, tops);
    const entrances = entranceNames(caveData.stations, caveData.surveys);
    currentStations   = buildStations(caveData.stations, depths, entranceDist, caveData.origin, entrances);
    stationsRef = currentStations;

    scene.add(currentCenterline);
    scene.add(currentStations);

    const titles = surveyTitles(caveData.stations, caveData.surveys);
    nameLabels.set(
      [...entrances].map(([station, n]) => { const { x, y, z } = caveData.stations.get(station); return { ...n, x, y, z }; }),
      titles,
      currentStations.getObjectByName('entrances'),
    );

    if (caveData.scraps && caveData.scraps.length > 0) {
      currentScraps = buildScraps(caveData.scraps, colorScale);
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
        currentWalls = buildWalls(caveData, activeColorScale(), result);
        scene.add(currentWalls);
        requestRender();
      }
      return currentWalls;
    };
    wallsBuilder = builder;

    const box = new THREE.Box3().setFromObject(currentCenterline);
    setBoundingBox(box);
    ui.update(currentCenterline, currentStations, currentScraps, currentSurfaces, caveData.legs.length ? builder : null, name, { ...namesShown, hasTitles: titles.length > 0 });
    showColorScale();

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
  // Real coordinates in the viewer's axes (x = East, y = altitude, z = -North)
  const { name, y, east, north, depth, entranceDistance } = st;
  emit({ type: 'station-clicked', name, x: east, y, z: -north, depth, entranceDistance });
}

function highlightStations(names) {
  if (highlightMarker) {
    scene.remove(highlightMarker);
    disposeObject(highlightMarker);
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

// Host messaging. Only the embedding page may drive the viewer (in VS Code
// that is its webview host frame; standalone, this window itself). Replies go
// only to that page's origin, learned from its first accepted message, so
// station names and coordinates never go to an unknown page. Before that,
// only the data-free 'webview-ready' handshake is broadcast.
let hostOrigin = null;

// Is this message from the page that embeds us?
// In a VS Code webview, VS Code's injected script sets `window.parent = window`,
// so the host frame that delivers messages can't be compared by reference; it
// shares this document's origin (VS Code posts with targetOrigin = its own
// origin), so accept same-origin messages there. Elsewhere, require the parent.
function isFromHost(e) {
  return vscodeApi ? e.origin === window.origin : e.source === window.parent;
}

function emit(msg) {
  if (vscodeApi) { vscodeApi.postMessage(msg); return; }
  if (window.parent === window) { window.postMessage(msg, '/'); return; }   // standalone: same origin only
  if (hostOrigin) window.parent.postMessage(msg, hostOrigin);
  else if (msg.type === 'webview-ready') window.parent.postMessage(msg, '*');
}

// ---------------------------------------------------------------------------
// Actions: buttons, keyboard shortcuts and host messages all go through these
// (setView comes from camera.js).
// ---------------------------------------------------------------------------

/** Switch measure mode; station clicks then pick measure points instead of pinning a card. */
function setMeasureMode(on) {
  if (on === measureTool.isActive()) return;
  if (on) {
    measureTool.activate();
    stationInfo.clear();
    ui.setClickHandler(st => measureTool.handleStationPick(st));
  } else {
    measureTool.deactivate();
    ui.setClickHandler(onStationClick);
  }
  ui.setMeasureActive(on);
  requestRender();
}

function toggleMeasure() {
  setMeasureMode(!measureTool.isActive());
}

// Colour scale for survey lines, scraps and walls: 'altitude' | 'depth'
function loadColorScalePref() {
  try { return localStorage.getItem(COLOR_SCALE_KEY) === 'depth' ? 'depth' : 'altitude'; } catch { return 'altitude'; }
}

function activeColorScale() {
  return (colorScaleKind === 'depth' && colorScales?.depth) || colorScales?.altitude;
}

function showColorScale() {
  const scale = activeColorScale();
  if (scale) ui.setColorScale(scale.kind, scale.legend, !!colorScales.depth);
}

function setColorScale(kind) {
  colorScaleKind = kind;
  try { localStorage.setItem(COLOR_SCALE_KEY, kind); } catch { /* storage unavailable */ }
  const scale = activeColorScale();
  if (!scale) return;
  for (const obj of [currentCenterline, currentScraps, currentWalls]) obj?.userData.controller?.setColorScale(scale);
  showColorScale();
  requestRender();
}

// Entrance names are shown by default, survey titles are not; the choice is remembered
function loadNamesPref(kind) {
  const byDefault = kind === 'entrance';
  try {
    const saved = localStorage.getItem(NAMES_KEY[kind]);
    return saved ? saved === 'on' : byDefault;
  } catch { return byDefault; }
}

function setNamesShown(kind, on) {
  namesShown[kind] = on;
  try { localStorage.setItem(NAMES_KEY[kind], on ? 'on' : 'off'); } catch { /* storage unavailable */ }
  nameLabels.setShown(kind, on);
  requestRender();
}

function toggleProjection() {
  ui.setProjLabel(toggleOrtho());
}

/** Escape: leave measure mode, otherwise unpin the station card. */
function cancel() {
  if (measureTool.isActive()) setMeasureMode(false);
  else stationInfo.clear();
  requestRender();
}

const SHORTCUTS = {
  P: () => setView('plan'),
  E: () => setView('elevation'),
  R: () => setView('reset'),
  O: toggleProjection,
  M: toggleMeasure,
  ESCAPE: cancel,
};

// Text entry keeps its keys; buttons, switches and the canvas don't, so
// shortcuts keep working after clicking a panel control.
function isTyping(el) {
  if (el?.isContentEditable || el?.tagName === 'TEXTAREA' || el?.tagName === 'SELECT') return true;
  return el?.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'button', 'file'].includes(el.type);
}

window.addEventListener('keydown', (e) => {
  // Leave browser shortcuts (Ctrl/Cmd/Alt) alone
  if (isTyping(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
  SHORTCUTS[e.key.toUpperCase()]?.();
});

// Inbound postMessage API
window.addEventListener('message', (e) => {
  if (!isFromHost(e)) return;   // not from the embedding page
  const msg = e.data;
  if (!msg || typeof msg.type !== 'string') return;
  // An opaque-origin parent (sandboxed) can't be targeted by origin; it's still the parent window
  if (window.parent !== window) hostOrigin = e.origin && e.origin !== 'null' ? e.origin : '*';
  switch (msg.type) {
    case 'load-file':         loadData(msg.name, msg.data); break;
    case 'set-view':          setView(msg.view); break;
    case 'highlight-station': highlightStation(msg.name); break;
  }
  requestRender();
});
emit({ type: 'webview-ready' });

// Dev-only debug handle (used by automated visual checks)
if (import.meta.env.DEV) window.__viewer = { scene, renderer, controls, getActiveCamera, getWalls: () => currentWalls, requestRender, stats: renderStats };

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
  nameLabels.update(getActiveCamera());
  measureTool.update();
  stationInfo.update();
  if (animating) requestRender();
}
requestRender();
