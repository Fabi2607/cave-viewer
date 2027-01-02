import * as THREE from 'three';
import { disposeObject } from '../renderer/dispose.js';

/**
 * Fill a station card (shared by the hover tooltip and the pinned click label):
 * name, an entrance's own name, depth, distance to the nearest entrance and coordinates.
 */
export function fillStationCard(el, st) {
  el.replaceChildren();
  const name = document.createElement('div');
  name.className = 'card-name';
  name.textContent = st.name;
  const sub = document.createElement('div');
  sub.className = 'card-sub';
  sub.textContent = st.title ?? '';
  const grid = document.createElement('dl');
  const row = (label, value) => {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = value;
    grid.append(dt, dd);
  };
  row('Depth', `${st.depth.toFixed(1)} m`);
  if (st.entranceDistance != null) row('To entrance', `${Math.round(st.entranceDistance).toLocaleString()} m`);
  // Real map coordinates (scene x/z are relative to the local origin)
  row('E / N', `${(st.east ?? st.x).toFixed(1)} / ${(st.north ?? -st.z).toFixed(1)}`);
  row('Altitude', `${st.y.toFixed(1)} m`);
  el.append(name, ...(st.title ? [sub] : []), grid);
}

export function createStationInfo(scene, getCamera, renderer) {
  let anchor = null;
  let markerGroup = null;
  let labelEl = null;
  let shownName = null;

  function clear() {
    if (markerGroup) {
      scene.remove(markerGroup);
      disposeObject(markerGroup);
      markerGroup = null;
    }
    if (labelEl) labelEl.style.display = 'none';
    anchor = null;
    shownName = null;
  }

  function ensureLabel() {
    if (!labelEl) {
      labelEl = document.createElement('div');
      labelEl.id = 'station-info';
      labelEl.className = 'station-card pinned';
      document.body.appendChild(labelEl);
    }
    return labelEl;
  }

  function addMarker(st) {
    markerGroup = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([st.x, st.y, st.z], 3));
    markerGroup.add(new THREE.Points(geo, new THREE.PointsMaterial({
      color: 0x44aaff, size: 12, sizeAttenuation: false, depthTest: false,
    })));
    scene.add(markerGroup);
  }

  function updateLabelPosition() {
    if (!labelEl || !anchor) return;
    const v = anchor.clone().project(getCamera());
    const rect = renderer.domElement.getBoundingClientRect();
    const sx = (v.x * 0.5 + 0.5) * rect.width  + rect.left;
    const sy = (-v.y * 0.5 + 0.5) * rect.height + rect.top;
    labelEl.style.left = sx + 'px';
    labelEl.style.top  = sy + 'px';
  }

  function show(st) {
    clear();
    anchor = new THREE.Vector3(st.x, st.y, st.z);
    addMarker(st);
    const el = ensureLabel();
    fillStationCard(el, st);
    shownName = st.name;
    el.style.display = 'block';
    updateLabelPosition();
  }

  return {
    show,
    clear,
    isShown: (name) => shownName === name,
    update: updateLabelPosition,
    dispose() {
      clear();
      if (labelEl) { labelEl.remove(); labelEl = null; }
    },
  };
}
