// Viewer panel: header (file name, collapse), View section, layer switches
// with their sub-controls, and the floating widgets (scale bar, altitude
// legend, station search, hover card). Each widget lives in ./ui/.

import { createColorLegend } from './ui/colorLegend.js';
import { createScaleBar } from './ui/scaleBar.js';
import { createSearchBox } from './ui/stationSearch.js';
import { createTooltip } from './ui/stationPicking.js';
import { appendWallsControls, appendTerrainControls, setDepthColor } from './ui/layerControls.js';
import { el, makeSection, makeButton, makeSwitchRow, makeLayerToggle, makeSegmented } from './ui/dom.js';

const COLLAPSED_KEY = 'cave-viewer.panel-collapsed';

export function createUI({ camera, controls, renderer, getCamera, getStations, onStationClick, onEmptyClick, onHighlight, onToggleProjection, onColorScale, onNames, setView, onOpenFile, onMeasureToggle, isPinned }) {
  // Panel: header (title + collapse) and a body rebuilt on every file load
  const panel = el('div', { id: 'toolbar' });
  const header = el('div', { className: 'panel-header' });
  const title = el('span', { className: 'panel-title', textContent: 'Cave Viewer' });
  const collapseBtn = el('button', { className: 'icon-btn', title: 'Collapse menu' });
  collapseBtn.setAttribute('aria-label', 'Collapse menu');
  header.append(title, collapseBtn);
  const body = el('div', { className: 'panel-body' });
  panel.append(header, body);
  document.body.appendChild(panel);

  const setCollapsed = (collapsed) => {
    panel.classList.toggle('collapsed', collapsed);
    collapseBtn.textContent = collapsed ? '▸' : '▾';
    collapseBtn.title = collapsed ? 'Expand menu' : 'Collapse menu';
    collapseBtn.setAttribute('aria-expanded', String(!collapsed));
    try { localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : ''); } catch { /* storage unavailable */ }
  };
  let initialCollapsed = false;
  try { initialCollapsed = localStorage.getItem(COLLAPSED_KEY) === '1'; } catch { /* storage unavailable */ }
  setCollapsed(initialCollapsed);
  header.addEventListener('click', () => setCollapsed(!panel.classList.contains('collapsed')));

  // Projection: segmented Persp | Ortho
  // State is set back via setProjLabel() by the action
  const projSeg = makeSegmented([['persp', 'Persp'], ['ortho', 'Ortho']], 'persp', () => onToggleProjection?.());
  projSeg.el.title = 'Projection (O)';

  // Colour scale for survey lines, scraps and walls: whole-file altitude or per-system depth
  const colorSeg = makeSegmented([['altitude', 'Altitude'], ['depth', 'Depth']], 'altitude', (v) => onColorScale?.(v));
  colorSeg.el.title = 'Colour scale: altitude for the whole file, or depth below the top of each cave system';

  const measureBtn = makeButton('Measure', 'M', 'Measure distance between two stations (M)');
  measureBtn.classList.add('wide');
  measureBtn.addEventListener('click', () => {
    onMeasureToggle?.();   // the action updates the button via setMeasureActive()
  });

  const viewBtns = [['plan', 'Plan', 'P'], ['elevation', 'Elevation', 'E'], ['reset', 'Fit', 'R']].map(([view, label, key]) => {
    const b = makeButton(label, key, `${label === 'Fit' ? 'Fit cave to view' : label + ' view'} (${key})`);
    b.addEventListener('click', () => setView?.(view));
    return b;
  });

  let fileRow = null;
  if (onOpenFile && typeof acquireVsCodeApi === 'undefined') {
    const fileInput = el('input', { type: 'file', accept: '.3d,.lox' });
    fileInput.style.display = 'none';
    document.body.appendChild(fileInput);
    fileInput.addEventListener('change', () => {
      const file = fileInput.files[0];
      if (!file) return;
      file.arrayBuffer().then(buf => onOpenFile(file.name, buf));
      fileInput.value = '';
    });
    const openBtn = makeButton('Open file…', null, 'Open a .3d or .lox file');
    openBtn.classList.add('wide', 'primary');
    openBtn.addEventListener('click', () => fileInput.click());
    fileRow = el('div', { className: 'btn-row' });
    fileRow.append(openBtn);
  }

  // Before a file is loaded the body holds just the open button
  if (fileRow) body.append(fileRow);

  createScaleBar(camera, controls);
  const colorLegend = createColorLegend();

  const clickRef = { fn: onStationClick };
  createTooltip(camera, controls, renderer, getCamera, getStations, clickRef, onEmptyClick, isPinned);

  const search = createSearchBox(getStations, clickRef, onHighlight);

  return {
    // buildWalls: lazy async () => THREE.Group (null if superseded), or null when there is nothing to build
    // names: { entrance, survey, hasTitles }: which names are shown, and whether the file has survey titles
    update(centerline, stations, scraps, surfaces, buildWalls, name, names) {
      search.reset();
      if (name) { title.textContent = name; title.title = name; }
      buildPanel(body, { centerline, stations, scraps, surfaces, buildWalls, fileRow, searchEl: stations ? search.el : null, viewBtns, projSeg, measureBtn, colorSeg, names, onNames });
    },
    /** Altitude colour scale: `top` (red) to `bottom` (blue), in metres; null hides it */
    /** Show the active colour scale: its kind on the switch, its spec in the legend. */
    setColorScale(kind, legendSpec, depthAvailable = true) {
      colorSeg.set(kind);
      colorSeg.el.querySelector('button:last-child').disabled = !depthAvailable;
      colorLegend.set(legendSpec);
    },
    setProjLabel(isOrtho) {
      projSeg.set(isOrtho ? 'ortho' : 'persp');
    },
    setMeasureActive(active) {
      measureBtn.classList.toggle('active', active);
    },
    setClickHandler(fn) {
      clickRef.fn = fn;
    },
  };
}

function buildPanel(body, { centerline, stations, scraps, surfaces, buildWalls, fileRow, searchEl, viewBtns, projSeg, measureBtn, colorSeg, names, onNames }) {
  body.innerHTML = '';

  if (fileRow) body.append(fileRow);
  if (searchEl) body.append(searchEl);

  // View
  const view = makeSection('View');
  const viewRow = el('div', { className: 'btn-row' });
  viewRow.append(...viewBtns);
  const toolRow = el('div', { className: 'btn-row' });
  toolRow.append(projSeg.el, measureBtn);
  const colorRow = el('div', { className: 'ctrl-row' });
  colorRow.append(el('span', { className: 'ctrl-label', textContent: 'Colour' }), colorSeg.el);
  view.append(viewRow, toolRow, colorRow);
  body.append(view);

  // Layers
  const layers = makeSection('Layers');
  const simpleLayers = [
    ['Survey',    centerline?.getObjectByName('survey')],
    ['Splays',    centerline?.getObjectByName('splays')],
    ['Surface',   centerline?.getObjectByName('surface')],
    ['Stations',  stations?.getObjectByName('regular')],
    ['Entrances', stations?.getObjectByName('entrances')],
  ];
  for (const [label, obj] of simpleLayers) {
    if (!obj) continue;
    const { row, sub } = makeLayerToggle(label, obj);
    if (label === 'Entrances') sub.append(makeSwitchRow('Names', names.entrance, on => onNames('entrance', on)));
    layers.append(row, sub);
  }
  if (names.hasTitles) layers.append(makeSwitchRow('Survey titles', names.survey, on => onNames('survey', on)));
  if (scraps) {
    const { row, sub } = makeLayerToggle('Scraps', scraps);
    sub.append(makeSwitchRow('Colour scale', false, on => setDepthColor(on, scraps)));
    layers.append(row, sub);
  }
  if (buildWalls) appendWallsControls(layers, buildWalls);
  body.append(layers);

  if (surfaces) {
    const terrain = makeSection('Terrain');
    const { row, sub } = makeLayerToggle('Terrain', surfaces);
    const ctrl = surfaces.userData?.controller;
    if (ctrl) appendTerrainControls(sub, ctrl);
    terrain.append(row, sub);
    body.append(terrain);
  }
}

