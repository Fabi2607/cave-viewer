import * as THREE from 'three';

export function createUI({ camera, controls, renderer, getCamera, getStations, onStationClick, toggleOrtho }) {
  const toolbar = document.createElement('div');
  toolbar.id = 'toolbar';
  document.body.appendChild(toolbar);

  // Projection toggle button — created once, re-appended on each layer rebuild
  const projBtn = document.createElement('button');
  projBtn.id = 'proj-btn';
  projBtn.textContent = 'Persp';
  projBtn.addEventListener('click', () => {
    const nowOrtho = toggleOrtho();
    projBtn.textContent = nowOrtho ? 'Ortho' : 'Persp';
  });

  createScaleBar(camera, controls);
  createTooltip(camera, controls, renderer, getCamera, getStations, onStationClick);

  return {
    update(centerline, stations, scraps, surfaces) {
      updateLayerToggles(toolbar, centerline, stations, scraps, surfaces, projBtn);
    },
    setProjLabel(isOrtho) {
      projBtn.textContent = isOrtho ? 'Ortho' : 'Persp';
    },
  };
}

function updateLayerToggles(toolbar, centerline, stations, scraps, surfaces, projBtn) {
  toolbar.innerHTML = '';
  const defs = [
    { label: 'Survey',   obj: centerline?.getObjectByName('survey') },
    { label: 'Splays',   obj: centerline?.getObjectByName('splays') },
    { label: 'Surface',  obj: centerline?.getObjectByName('surface') },
    { label: 'Stations', obj: stations },
    { label: 'Scraps',   obj: scraps },
    { label: 'Terrain',  obj: surfaces },
  ];
  for (const { label, obj } of defs) {
    if (!obj) continue;
    const row = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = true;
    cb.addEventListener('change', () => { obj.visible = cb.checked; });
    row.append(cb, ' ', label);
    toolbar.appendChild(row);
  }
  if (projBtn) toolbar.appendChild(projBtn);
}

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
    const mag = Math.pow(10, Math.floor(Math.log10(rawUnits)));
    const n = rawUnits / mag;
    const nice = n >= 5 ? 5 * mag : n >= 2 ? 2 * mag : mag;

    const barPx = Math.round(nice / unitsPerPx);
    line.style.width = barPx + 'px';
    label.textContent = nice >= 1000 ? `${nice / 1000} km` : `${nice} m`;
  }

  controls.addEventListener('change', update);
  window.addEventListener('resize', update);
  update();
}

function createTooltip(camera, controls, renderer, getCamera, getStations, onStationClick) {
  const el = document.createElement('div');
  el.id = 'tooltip';
  document.body.appendChild(el);

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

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
      el.textContent = `${name}  −${depth.toFixed(0)} m`;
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
    if (hits.length && onStationClick) {
      onStationClick(hits[0].object.userData.stations[hits[0].index]);
    }
  });
}
