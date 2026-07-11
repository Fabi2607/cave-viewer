import * as THREE from 'three';

export function createStationInfo(scene, getCamera, renderer) {
  let anchor = null;
  let markerGroup = null;
  let labelEl = null;

  function clear() {
    if (markerGroup) {
      scene.remove(markerGroup);
      markerGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      markerGroup = null;
    }
    if (labelEl) labelEl.style.display = 'none';
    anchor = null;
  }

  function ensureLabel() {
    if (!labelEl) {
      labelEl = document.createElement('div');
      labelEl.id = 'station-info';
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
    labelEl.style.top  = (sy - 34) + 'px';
  }

  function show(st) {
    clear();
    anchor = new THREE.Vector3(st.x, st.y, st.z);
    addMarker(st);
    const el = ensureLabel();
    // Survey convention: East = +x, North = -z, Elevation = +y
    const east  = st.x;
    const north = -st.z;
    const elev  = st.y;
    el.innerHTML =
      `<span class="station-info-name">${st.name}</span>` +
      `<span class="station-info-sub">E ${east.toFixed(1)}  N ${north.toFixed(1)}  Z ${elev.toFixed(1)} m</span>` +
      `<span class="station-info-sub">Depth ${st.depth.toFixed(1)} m</span>`;
    el.style.display = 'block';
    updateLabelPosition();
  }

  return {
    show,
    clear,
    update: updateLabelPosition,
    dispose() {
      clear();
      if (labelEl) { labelEl.remove(); labelEl = null; }
    },
  };
}
