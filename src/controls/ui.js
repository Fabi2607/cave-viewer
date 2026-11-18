import * as THREE from 'three';
import { SURFACE_STEP_DEFAULT, SURFACE_OPACITY } from '../renderer/surfaces.js';
import { SOURCE_INFO } from '../renderer/walls.js';

export function createUI({ camera, controls, renderer, getCamera, getStations, onStationClick, onEmptyClick, onHighlight, toggleOrtho, onOpenFile, onMeasureToggle }) {
  const toolbar = document.createElement('div');
  toolbar.id = 'toolbar';
  document.body.appendChild(toolbar);

  const projBtn = document.createElement('button');
  projBtn.id = 'proj-btn';
  projBtn.textContent = 'Persp';
  projBtn.addEventListener('click', () => {
    const nowOrtho = toggleOrtho();
    projBtn.textContent = nowOrtho ? 'Ortho' : 'Persp';
  });

  const measureBtn = document.createElement('button');
  measureBtn.id = 'proj-btn';
  measureBtn.textContent = 'Measure';
  measureBtn.addEventListener('click', () => {
    if (onMeasureToggle) {
      const nowActive = onMeasureToggle();
      measureBtn.classList.toggle('active', nowActive);
    }
  });

  let openBtn = null;
  if (onOpenFile && typeof acquireVsCodeApi === 'undefined') {
    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = '.3d,.lox';
    fileInput.style.display = 'none';
    document.body.appendChild(fileInput);
    fileInput.addEventListener('change', () => {
      const file = fileInput.files[0];
      if (!file) return;
      file.arrayBuffer().then(buf => onOpenFile(file.name, buf));
      fileInput.value = '';
    });

    openBtn = document.createElement('button');
    openBtn.id = 'proj-btn';
    openBtn.textContent = 'Open…';
    openBtn.addEventListener('click', () => fileInput.click());
  }

  if (openBtn) toolbar.appendChild(openBtn);

  createScaleBar(camera, controls);

  const clickRef = { fn: onStationClick };
  createTooltip(camera, controls, renderer, getCamera, getStations, clickRef, onEmptyClick);

  const search = createSearchBox(getStations, clickRef, onHighlight);

  return {
    // buildWalls: lazy async () => THREE.Group (null if superseded), or null when there is nothing to build
    update(centerline, stations, scraps, surfaces, buildWalls) {
      search.reset();
      buildToolbar(toolbar, centerline, stations, scraps, surfaces, buildWalls, projBtn, openBtn, measureBtn, search.el);
    },
    setProjLabel(isOrtho) {
      projBtn.textContent = isOrtho ? 'Ortho' : 'Persp';
    },
    setMeasureActive(active) {
      measureBtn.classList.toggle('active', active);
    },
    setClickHandler(fn) {
      clickRef.fn = fn;
    },
  };
}

function buildToolbar(toolbar, centerline, stations, scraps, surfaces, buildWalls, projBtn, openBtn, measureBtn, searchEl) {
  toolbar.innerHTML = '';

  if (openBtn) toolbar.appendChild(openBtn);
  if (searchEl && stations) toolbar.appendChild(searchEl);

  const simpleLayers = [
    { label: 'Survey',    obj: centerline?.getObjectByName('survey') },
    { label: 'Splays',    obj: centerline?.getObjectByName('splays') },
    { label: 'Surface',   obj: centerline?.getObjectByName('surface') },
    { label: 'Stations',  obj: stations?.getObjectByName('regular') },
    { label: 'Entrances', obj: stations?.getObjectByName('entrances') },
    { label: 'Scraps',    obj: scraps },
  ];
  for (const { label, obj } of simpleLayers) {
    if (obj) toolbar.appendChild(makeToggleRow(label, obj));
  }

  if (scraps) {
    const row = document.createElement('label');
    row.className = 'sub-ctrl';
    const cb = makeCheckbox(false);
    cb.addEventListener('change', () => setDepthColor(cb.checked, scraps));
    row.append(cb, ' Depth colour');
    toolbar.appendChild(row);
  }

  if (buildWalls) appendWallsControls(toolbar, buildWalls);

  if (surfaces) {
    toolbar.appendChild(makeToggleRow('Terrain', surfaces));
    const ctrl = surfaces.userData?.controller;
    if (ctrl) appendTerrainControls(toolbar, ctrl);
  }

  if (measureBtn) toolbar.appendChild(measureBtn);
  if (projBtn) toolbar.appendChild(projBtn);
}

// Walls are off by default and only computed when first switched on
function appendWallsControls(toolbar, buildWalls) {
  const row = document.createElement('label');
  const cb = makeCheckbox(false);
  row.append(cb, ' Walls');
  toolbar.appendChild(row);

  const sub = makeSubRow();
  sub.style.display = 'none';
  const select = document.createElement('select');
  for (const [value, text] of [['plain', 'Plain'], ['depth', 'Depth'], ['source', 'Data source']]) {
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = text;
    select.appendChild(opt);
  }
  sub.append('Colour ', select);
  toolbar.appendChild(sub);

  const legend = makeSubRow();
  legend.className = 'sub-ctrl walls-legend';
  legend.style.display = 'none';
  toolbar.appendChild(legend);

  let group = null;
  let building = false;
  const showState = () => {
    if (group) group.visible = cb.checked;
    sub.style.display = cb.checked && group ? '' : 'none';
    legend.style.display = cb.checked && group && select.value === 'source' ? '' : 'none';
  };

  cb.addEventListener('change', async () => {
    if (cb.checked && !group && !building) {
      // Computed in a worker; the toggle stays usable meanwhile
      building = true;
      row.lastChild.textContent = ' Walls (building…)';
      try {
        group = await buildWalls();
      } catch (err) {
        console.error('Wall build failed:', err);
      } finally {
        building = false;
        row.lastChild.textContent = ' Walls';
      }
      if (!group) { cb.checked = false; showState(); return; }
      const counts = group.userData.controller.legCounts;
      legend.innerHTML = '';
      SOURCE_INFO.forEach((s, i) => {
        const item = document.createElement('span');
        item.className = 'legend-item';
        item.title = `${counts[i]} legs`;
        const sw = document.createElement('span');
        sw.className = 'legend-swatch';
        sw.style.background = '#' + s.color.toString(16).padStart(6, '0');
        item.append(sw, ` ${s.label} ${counts[i]}`);
        legend.appendChild(item);
      });
      group.userData.controller.setColorMode(select.value);
      showState();
      return;
    }
    showState();
  });
  select.addEventListener('change', () => {
    if (!group) return;
    group.userData.controller.setColorMode(select.value);
    showState();
  });
}

function appendTerrainControls(toolbar, ctrl) {
  if (ctrl.hasBitmaps) {
    const row = makeSubRow();
    const cb  = makeCheckbox(true);
    cb.addEventListener('change', () => ctrl.setTextured(cb.checked));
    row.append(cb, ' Texture');
    toolbar.appendChild(row);
  }

  // Opacity slider
  {
    const row    = makeSubRow();
    const slider = makeRange(0.1, 1.0, 0.05, SURFACE_OPACITY);
    const val    = makeValSpan(Math.round(SURFACE_OPACITY * 100) + '%');
    slider.addEventListener('input', () => {
      ctrl.setOpacity(+slider.value);
      val.textContent = Math.round(+slider.value * 100) + '%';
    });
    row.append('Opacity ', slider, ' ', val);
    toolbar.appendChild(row);
  }

  // Downsample slider: 1x = full resolution, 8x = 1/8 resolution
  {
    const row    = makeSubRow();
    const slider = makeRange(1, 8, 1, SURFACE_STEP_DEFAULT);
    const val    = makeValSpan(SURFACE_STEP_DEFAULT + 'x');
    slider.addEventListener('input',  () => { val.textContent = slider.value + 'x'; });
    slider.addEventListener('change', () => ctrl.setStep(+slider.value));
    row.append('Downsample ', slider, ' ', val);
    toolbar.appendChild(row);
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

function makeToggleRow(label, obj) {
  const row = document.createElement('label');
  const cb  = makeCheckbox(true);
  cb.addEventListener('change', () => { obj.visible = cb.checked; });
  row.append(cb, ' ', label);
  return row;
}

function makeSubRow() {
  const div = document.createElement('div');
  div.className = 'sub-ctrl';
  return div;
}

function makeCheckbox(checked) {
  const cb = document.createElement('input');
  cb.type = 'checkbox';
  cb.checked = checked;
  return cb;
}

function makeRange(min, max, step, value) {
  const r = document.createElement('input');
  r.type  = 'range';
  r.min   = min;
  r.max   = max;
  r.step  = step;
  r.value = value;
  return r;
}

function makeValSpan(text) {
  const s = document.createElement('span');
  s.className = 'ctrl-val';
  s.textContent = text;
  return s;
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
      item.textContent = `${st.name}  -${st.depth.toFixed(0)} m`;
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

function createTooltip(camera, controls, renderer, getCamera, getStations, clickRef, onEmptyClick) {
  const el = document.createElement('div');
  el.id = 'tooltip';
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
    if (hits.length) {
      const { name, depth, entranceDistance } = hits[0].object.userData.stations[hits[0].index];
      const distLabel = entranceDistance != null ? `  ${entranceDistance.toFixed(0)} m to entrance` : '';
      el.textContent = `${name}  -${depth.toFixed(0)} m${distLabel}`;
      el.style.display = 'block';
      el.style.left = (e.clientX + 14) + 'px';
      el.style.top  = (e.clientY - 24) + 'px';
    } else {
      el.style.display = 'none';
    }
  });

  renderer.domElement.addEventListener('mouseleave', () => { el.style.display = 'none'; });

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
