// ---------------------------------------------------------------------------
// Station hover card and click picking on the canvas
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { fillStationCard } from '../stationInfo.js';

export function createTooltip(camera, controls, renderer, getCamera, getStations, clickRef, onEmptyClick, isPinned) {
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
