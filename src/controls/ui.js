import * as THREE from 'three';
import { SURFACE_STEP_DEFAULT, SURFACE_OPACITY } from '../renderer/surfaces.js';

export function createUI({ camera, controls, renderer, getCamera, getStations, onStationClick, toggleOrtho, onOpenFile, onMeasureToggle }) {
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
  createTooltip(camera, controls, renderer, getCamera, getStations, clickRef);

  return {
    update(centerline, stations, scraps, surfaces, tubes) {
      buildToolbar(toolbar, centerline, stations, scraps, surfaces, tubes, projBtn, openBtn, measureBtn);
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

function buildToolbar(toolbar, centerline, stations, scraps, surfaces, tubes, projBtn, openBtn, measureBtn) {
  toolbar.innerHTML = '';

  if (openBtn) toolbar.appendChild(openBtn);

  const simpleLayers = [
    { label: 'Survey',   obj: centerline?.getObjectByName('survey') },
    { label: 'Splays',   obj: centerline?.getObjectByName('splays') },
    { label: 'Surface',  obj: centerline?.getObjectByName('surface') },
    { label: 'Stations', obj: stations },
    { label: 'Scraps',   obj: scraps },
    { label: 'Tubes',    obj: tubes },
  ];
  for (const { label, obj } of simpleLayers) {
    if (obj) toolbar.appendChild(makeToggleRow(label, obj));
  }

  if (scraps || tubes) {
    const row = document.createElement('label');
    row.className = 'sub-ctrl';
    const cb = makeCheckbox(false);
    cb.addEventListener('change', () => setDepthColor(cb.checked, scraps, tubes));
    row.append(cb, ' Depth colour');
    toolbar.appendChild(row);
  }

  if (surfaces) {
    toolbar.appendChild(makeToggleRow('Terrain', surfaces));
    const ctrl = surfaces.userData?.controller;
    if (ctrl) appendTerrainControls(toolbar, ctrl);
  }

  if (measureBtn) toolbar.appendChild(measureBtn);
  if (projBtn) toolbar.appendChild(projBtn);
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
// Station tooltip + click
// ---------------------------------------------------------------------------

function createTooltip(camera, controls, renderer, getCamera, getStations, clickRef) {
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
      const { name, depth } = hits[0].object.userData.stations[hits[0].index];
      el.textContent = `${name}  -${depth.toFixed(0)} m`;
      el.style.display = 'block';
      el.style.left = (e.clientX + 14) + 'px';
      el.style.top  = (e.clientY - 24) + 'px';
    } else {
      el.style.display = 'none';
    }
  });

  renderer.domElement.addEventListener('mouseleave', () => { el.style.display = 'none'; });

  renderer.domElement.addEventListener('click', (e) => {
    const hits = hitTest(e);
    if (hits.length && clickRef.fn) {
      clickRef.fn(hits[0].object.userData.stations[hits[0].index]);
    }
  });
}
