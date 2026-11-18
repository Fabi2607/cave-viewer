import * as THREE from 'three';
import { SURFACE_STEP_DEFAULT, SURFACE_OPACITY } from '../renderer/surfaces.js';
import { SOURCE_INFO } from '../renderer/walls.js';
import { fillStationCard } from './stationInfo.js';

const COLLAPSED_KEY = 'cave-viewer.panel-collapsed';

export function createUI({ camera, controls, renderer, getCamera, getStations, onStationClick, onEmptyClick, onHighlight, toggleOrtho, setView, onOpenFile, onMeasureToggle, isPinned }) {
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
  const projSeg = makeSegmented([['persp', 'Persp'], ['ortho', 'Ortho']], 'persp', (value) => {
    const nowOrtho = toggleOrtho();
    if ((value === 'ortho') !== nowOrtho) projSeg.set(nowOrtho ? 'ortho' : 'persp');
  });
  projSeg.el.title = 'Projection (O)';

  const measureBtn = makeButton('Measure', 'M', 'Measure distance between two stations (M)');
  measureBtn.classList.add('wide');
  measureBtn.addEventListener('click', () => {
    if (onMeasureToggle) measureBtn.classList.toggle('active', onMeasureToggle());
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
  const altitudeLegend = createAltitudeLegend();

  const clickRef = { fn: onStationClick };
  createTooltip(camera, controls, renderer, getCamera, getStations, clickRef, onEmptyClick, isPinned);

  const search = createSearchBox(getStations, clickRef, onHighlight);

  return {
    // buildWalls: lazy async () => THREE.Group (null if superseded), or null when there is nothing to build
    update(centerline, stations, scraps, surfaces, buildWalls, name) {
      search.reset();
      if (name) { title.textContent = name; title.title = name; }
      buildPanel(body, { centerline, stations, scraps, surfaces, buildWalls, fileRow, searchEl: stations ? search.el : null, viewBtns, projSeg, measureBtn });
    },
    /** Altitude colour scale: `top` (red) to `bottom` (blue), in metres; null hides it */
    setAltitudeRange(top, bottom) {
      altitudeLegend.set(top, bottom);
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

function buildPanel(body, { centerline, stations, scraps, surfaces, buildWalls, fileRow, searchEl, viewBtns, projSeg, measureBtn }) {
  body.innerHTML = '';

  if (fileRow) body.append(fileRow);
  if (searchEl) body.append(searchEl);

  // View
  const view = makeSection('View');
  const viewRow = el('div', { className: 'btn-row' });
  viewRow.append(...viewBtns);
  const toolRow = el('div', { className: 'btn-row' });
  toolRow.append(projSeg.el, measureBtn);
  view.append(viewRow, toolRow);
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
    if (obj) layers.append(makeLayerToggle(label, obj).row);
  }
  if (scraps) {
    const { row, sub } = makeLayerToggle('Scraps', scraps);
    sub.append(makeSwitchRow('Depth colour', false, on => setDepthColor(on, scraps)));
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

// Walls are off by default and only computed when first switched on
function appendWallsControls(parent, buildWalls) {
  const row = makeSwitchRow('Walls', false, () => onToggle());
  const cb = row.querySelector('input');
  const status = el('span', { className: 'row-status' });
  row.firstChild.after(status);

  const sub = el('div', { className: 'sub-ctrls' });
  sub.hidden = true;
  const colour = makeSegmented([['plain', 'Plain'], ['depth', 'Depth'], ['source', 'Source']], 'plain', () => {
    group?.userData.controller.setColorMode(colour.value());
    showState();
  });
  colour.el.title = 'Wall colour: plain rock, depth, or the data each wall was built from';
  const colourRow = el('div', { className: 'ctrl-row' });
  colourRow.append(el('span', { className: 'ctrl-label', textContent: 'Colour' }), colour.el);
  const legend = el('div', { className: 'walls-legend' });
  sub.append(colourRow, legend);
  parent.append(row, sub);

  let group = null;
  let building = false;
  const showState = () => {
    if (group) group.visible = cb.checked;
    sub.hidden = !(cb.checked && group);
    legend.hidden = colour.value() !== 'source';
  };

  async function onToggle() {
    if (!(cb.checked && !group && !building)) { showState(); return; }
    // Computed in a worker; the toggle stays usable meanwhile
    building = true;
    status.textContent = 'building…';
    row.classList.add('busy');
    try {
      group = await buildWalls();
    } catch (err) {
      console.error('Wall build failed:', err);
    } finally {
      building = false;
      status.textContent = '';
      row.classList.remove('busy');
    }
    if (!group) { cb.checked = false; showState(); return; }
    const counts = group.userData.controller.legCounts;
    legend.innerHTML = '';
    SOURCE_INFO.forEach((s, i) => {
      const item = el('div', { className: 'legend-item', title: `${counts[i]} legs built from ${s.label.toLowerCase()} data` });
      const sw = el('span', { className: 'legend-swatch' });
      sw.style.background = '#' + s.color.toString(16).padStart(6, '0');
      item.append(sw, el('span', { textContent: s.label }), el('span', { className: 'legend-count', textContent: counts[i].toLocaleString() }));
      legend.append(item);
    });
    group.userData.controller.setColorMode(colour.value());
    showState();
  }
}

function appendTerrainControls(parent, ctrl) {
  if (ctrl.hasBitmaps) parent.append(makeSwitchRow('Texture', true, on => ctrl.setTextured(on)));

  {
    const slider = makeRange(0.1, 1.0, 0.05, SURFACE_OPACITY);
    const val    = makeValSpan(Math.round(SURFACE_OPACITY * 100) + '%');
    slider.addEventListener('input', () => {
      ctrl.setOpacity(+slider.value);
      val.textContent = Math.round(+slider.value * 100) + '%';
    });
    parent.append(makeCtrlRow('Opacity', slider, val));
  }

  // Downsample slider: 1x = full resolution, 8x = 1/8 resolution
  {
    const slider = makeRange(1, 8, 1, SURFACE_STEP_DEFAULT);
    const val    = makeValSpan(SURFACE_STEP_DEFAULT + 'x');
    slider.addEventListener('input',  () => { val.textContent = slider.value + 'x'; });
    slider.addEventListener('change', () => ctrl.setStep(+slider.value));
    parent.append(makeCtrlRow('Detail', slider, val));
    slider.title = 'Downsample terrain: 1x = full resolution';
  }
}

function setDepthColor(enabled, ...groups) {
  for (const group of groups) {
    if (!group) continue;
    group.traverse(obj => {
      if (!obj.isMesh) return;
      obj.material.vertexColors = enabled;
      obj.material.needsUpdate = true;
    });
  }
}

// ---------------------------------------------------------------------------
// DOM helpers
// ---------------------------------------------------------------------------

function el(tag, props = {}) {
  return Object.assign(document.createElement(tag), props);
}

function makeSection(title) {
  const s = el('section', { className: 'panel-section' });
  s.append(el('h3', { textContent: title }));
  return s;
}

function makeButton(label, key, title) {
  const b = el('button', { className: 'btn', title: title ?? '' });
  b.append(el('span', { textContent: label }));
  if (key) b.append(el('kbd', { textContent: key }));
  return b;
}

/** Label + switch row; the label text is the row's first child. */
function makeSwitchRow(label, checked, onChange) {
  const row = el('label', { className: 'switch-row' });
  const cb = el('input', { type: 'checkbox', className: 'switch', checked });
  cb.addEventListener('change', () => onChange(cb.checked));
  row.append(el('span', { className: 'row-label', textContent: label }), cb);
  return row;
}

/** Visibility switch for a scene object, plus a container for its sub-controls (hidden while off). */
function makeLayerToggle(label, obj) {
  const sub = el('div', { className: 'sub-ctrls' });
  const row = makeSwitchRow(label, obj.visible !== false, on => {
    obj.visible = on;
    sub.hidden = !on;
  });
  sub.hidden = obj.visible === false;
  return { row, sub };
}

function makeSegmented(options, initial, onChange) {
  const wrap = el('div', { className: 'segmented', role: 'group' });
  let current = initial;
  const buttons = options.map(([value, text]) => {
    const b = el('button', { textContent: text });
    b.addEventListener('click', () => {
      if (value === current) return;
      set(value);
      onChange(value);
    });
    wrap.append(b);
    return [value, b];
  });
  function set(value) {
    current = value;
    for (const [v, b] of buttons) {
      b.classList.toggle('active', v === value);
      b.setAttribute('aria-pressed', String(v === value));
    }
  }
  set(initial);
  return { el: wrap, set, value: () => current };
}

function makeCtrlRow(label, ...controls) {
  const row = el('div', { className: 'ctrl-row' });
  row.append(el('span', { className: 'ctrl-label', textContent: label }), ...controls);
  return row;
}

function makeRange(min, max, step, value) {
  return el('input', { type: 'range', min, max, step, value });
}

function makeValSpan(text) {
  return el('span', { className: 'ctrl-val', textContent: text });
}

// ---------------------------------------------------------------------------
// Altitude legend — the depth colour scale shared by survey legs, scraps and
// walls: hue runs from red at `top` (highest entrance) to blue at `bottom`.
// ---------------------------------------------------------------------------

const LEGEND_BAR_PX = 150;

function createAltitudeLegend() {
  const root = el('div', { id: 'altitude-legend' });
  root.hidden = true;
  const title = el('div', { className: 'legend-title', textContent: 'Altitude' });
  const scale = el('div', { className: 'legend-scale' });
  const bar = el('div', { className: 'legend-bar' });
  const ticks = el('div', { className: 'legend-ticks' });
  scale.append(bar, ticks);
  root.append(title, scale);
  document.body.appendChild(root);

  // Same mapping as depthColor() in the renderers, sampled into CSS stops
  const c = new THREE.Color();
  const stops = [];
  for (let i = 0; i <= 12; i++) {
    c.setHSL((i / 12) * 0.667, 1.0, 0.5);
    stops.push(`#${c.getHexString()} ${((i / 12) * 100).toFixed(1)}%`);
  }
  bar.style.background = `linear-gradient(to bottom, ${stops.join(', ')})`;
  bar.style.height = scale.style.height = LEGEND_BAR_PX + 'px';

  function addTick(y, label, cls = '') {
    const t = el('div', { className: 'legend-tick ' + cls, textContent: label });
    t.style.top = y + 'px';
    ticks.append(t);
  }

  return {
    set(top, bottom) {
      const range = top - bottom;
      root.hidden = !(range > 0 && Number.isFinite(range));
      if (root.hidden) return;
      ticks.innerHTML = '';
      const fmt = v => `${Math.round(v).toLocaleString()} m`;
      const px = v => ((top - v) / range) * LEGEND_BAR_PX;
      addTick(0, fmt(top), 'end');
      addTick(LEGEND_BAR_PX, fmt(bottom), 'end');
      // Round altitudes in between, kept clear of the end labels
      const raw = range / 4;
      const mag = 10 ** Math.floor(Math.log10(raw));
      const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw) ?? 10 * mag;
      for (let v = Math.ceil(bottom / step) * step; v < top; v += step) {
        const y = px(v);
        if (y > 14 && y < LEGEND_BAR_PX - 14) addTick(y, fmt(v));
      }
      root.title = `Colour scale from the highest entrance (${fmt(top)}) to the lowest survey point (${fmt(bottom)}). Higher points stay red.`;
    },
  };
}

// ---------------------------------------------------------------------------
// Scale bar
// ---------------------------------------------------------------------------

function createScaleBar(camera, controls) {
  const el = document.createElement('div');
  el.id = 'scalebar';
  const label = document.createElement('span');
  label.id = 'scalebar-label';
  const line = document.createElement('div');
  line.id = 'scalebar-line';
  el.append(label, line);
  document.body.appendChild(el);

  function update() {
    const dist = camera.position.distanceTo(controls.target);
    const fovRad = camera.fov * (Math.PI / 180);
    const unitsPerPx = (2 * dist * Math.tan(fovRad / 2)) / window.innerHeight;
    const rawUnits = 100 * unitsPerPx;
    const mag  = Math.pow(10, Math.floor(Math.log10(rawUnits)));
    const n    = rawUnits / mag;
    const nice = n >= 5 ? 5 * mag : n >= 2 ? 2 * mag : mag;
    line.style.width = Math.round(nice / unitsPerPx) + 'px';
    label.textContent = nice >= 1000 ? `${nice / 1000} km` : `${nice} m`;
  }

  controls.addEventListener('change', update);
  window.addEventListener('resize', update);
  update();
}

// ---------------------------------------------------------------------------
// Station search
// ---------------------------------------------------------------------------

const SEARCH_MAX_RESULTS = 20;

function createSearchBox(getStations, clickRef, onHighlight) {
  const el = document.createElement('div');
  el.id = 'search-box';

  const input = document.createElement('input');
  input.id = 'search-input';
  input.type = 'text';
  input.placeholder = 'Search stations…';
  input.autocomplete = 'off';
  input.spellcheck = false;

  const list = document.createElement('div');
  list.id = 'search-results';

  el.append(input, list);

  let matches = [];

  function collectStations() {
    const group = getStations();
    if (!group) return [];
    const all = [];
    group.traverse(obj => {
      if (obj.isPoints && obj.userData.stations) all.push(...obj.userData.stations);
    });
    return all;
  }

  function render() {
    list.innerHTML = '';
    if (matches.length === 0) {
      list.style.display = 'none';
      return;
    }
    const shown = matches.slice(0, SEARCH_MAX_RESULTS);
    for (const st of shown) {
      const item = document.createElement('div');
      item.className = 'search-item';
      item.title = st.name;
      const nameEl = document.createElement('span');
      nameEl.className = 'search-name';
      nameEl.textContent = '\u200e' + st.name + '\u200e'; // LRM keeps punctuation in place under rtl (which ellipsizes the prefix)
      const depthEl = document.createElement('span');
      depthEl.className = 'search-depth';
      depthEl.textContent = `−${st.depth.toFixed(0)} m`;
      item.append(nameEl, depthEl);
      item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        select(st);
      });
      list.appendChild(item);
    }
    if (matches.length > SEARCH_MAX_RESULTS) {
      const more = document.createElement('div');
      more.className = 'search-more';
      more.textContent = `…and ${matches.length - SEARCH_MAX_RESULTS} more`;
      list.appendChild(more);
    }
    list.style.display = 'block';
  }

  function runQuery() {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      matches = [];
      render();
      if (onHighlight) onHighlight([]);
      return;
    }
    const all = collectStations();
    matches = all.filter(s => s.name.toLowerCase().includes(q));
    render();
    if (onHighlight) onHighlight(matches.map(s => s.name));
  }

  function select(st) {
    if (clickRef.fn) clickRef.fn(st);
    if (onHighlight) onHighlight([]);
    matches = [];
    list.style.display = 'none';
    input.value = st.name;
    input.blur();
  }

  input.addEventListener('input', runQuery);
  input.addEventListener('focus', () => {
    if (matches.length) list.style.display = 'block';
  });
  input.addEventListener('blur', () => {
    setTimeout(() => { list.style.display = 'none'; }, 150);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      if (matches.length > 0) select(matches[0]);
    } else if (e.key === 'Escape') {
      input.value = '';
      matches = [];
      render();
      if (onHighlight) onHighlight([]);
      input.blur();
    }
  });

  return {
    el,
    reset() {
      input.value = '';
      matches = [];
      list.innerHTML = '';
      list.style.display = 'none';
    },
  };
}

// ---------------------------------------------------------------------------
// Station tooltip + click
// ---------------------------------------------------------------------------

function createTooltip(camera, controls, renderer, getCamera, getStations, clickRef, onEmptyClick, isPinned) {
  const el = document.createElement('div');
  el.id = 'tooltip';
  el.className = 'station-card';
  document.body.appendChild(el);

  const raycaster = new THREE.Raycaster();
  const pointer   = new THREE.Vector2();

  function getPointsObjs() {
    const group = getStations();
    if (!group) return [];
    const objs = [];
    group.traverse(obj => { if (obj.isPoints && obj.userData.stations) objs.push(obj); });
    return objs;
  }

  function hitTest(e) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x =  ((e.clientX - rect.left) / rect.width)  * 2 - 1;
    pointer.y = -((e.clientY - rect.top)  / rect.height) * 2 + 1;
    const dist = camera.position.distanceTo(controls.target);
    const fovRad = camera.fov * (Math.PI / 180);
    const unitsPerPx = (2 * dist * Math.tan(fovRad / 2)) / window.innerHeight;
    raycaster.params.Points = { threshold: unitsPerPx * 6 };
    raycaster.setFromCamera(pointer, getCamera());
    return raycaster.intersectObjects(getPointsObjs(), false);
  }

  renderer.domElement.addEventListener('mousemove', (e) => {
    const hits = hitTest(e);
    const st = hits.length ? hits[0].object.userData.stations[hits[0].index] : null;
    // The pinned card already shows this station
    if (!st || isPinned?.(st.name)) { el.style.display = 'none'; el.dataset.name = ''; return; }
    if (el.dataset.name !== st.name) { fillStationCard(el, st); el.dataset.name = st.name; }
    el.style.display = 'block';
    // Beside the cursor, flipped to the other side near the window edges
    const w = el.offsetWidth, h = el.offsetHeight;
    const x = e.clientX + 14 + w > window.innerWidth ? e.clientX - 14 - w : e.clientX + 14;
    const y = Math.min(Math.max(4, e.clientY - h / 2), window.innerHeight - h - 4);
    el.style.left = x + 'px';
    el.style.top  = y + 'px';
  });

  renderer.domElement.addEventListener('mouseleave', () => { el.style.display = 'none'; el.dataset.name = ''; });

  let downX = 0, downY = 0;
  renderer.domElement.addEventListener('pointerdown', (e) => {
    downX = e.clientX; downY = e.clientY;
  });
  renderer.domElement.addEventListener('click', (e) => {
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > 4) return;
    const hits = hitTest(e);
    if (hits.length) {
      if (clickRef.fn) clickRef.fn(hits[0].object.userData.stations[hits[0].index]);
    } else if (onEmptyClick) {
      onEmptyClick();
    }
  });
}
