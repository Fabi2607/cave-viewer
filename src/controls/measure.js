import * as THREE from 'three';

export function createMeasureTool(scene, getCamera, renderer) {
  let active = false;
  let picks = [];
  let markerGroup = null;
  let measureLine = null;
  let labelEl = null;
  let midpoint = null;

  function clearVisuals() {
    if (markerGroup) {
      scene.remove(markerGroup);
      markerGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      markerGroup = null;
    }
    if (measureLine) {
      scene.remove(measureLine);
      measureLine.geometry.dispose();
      measureLine = null;
    }
    if (labelEl) {
      labelEl.style.display = 'none';
    }
    midpoint = null;
  }

  function ensureMarkerGroup() {
    if (!markerGroup) { markerGroup = new THREE.Group(); scene.add(markerGroup); }
  }

  function addMarker(st) {
    ensureMarkerGroup();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([st.x, st.y, st.z], 3));
    markerGroup.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xff8800, size: 12, sizeAttenuation: false, depthTest: false })));
  }

  function drawLine(a, b) {
    if (measureLine) { scene.remove(measureLine); measureLine.geometry.dispose(); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([a.x, a.y, a.z, b.x, b.y, b.z], 3));
    measureLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xff8800, depthTest: false }));
    scene.add(measureLine);
  }

  function ensureLabel() {
    if (!labelEl) {
      labelEl = document.createElement('div');
      labelEl.id = 'measure-label';
      document.body.appendChild(labelEl);
    }
    return labelEl;
  }

  function updateLabelPosition() {
    if (!labelEl || !midpoint) return;
    const v = midpoint.clone().project(getCamera());
    const rect = renderer.domElement.getBoundingClientRect();
    const sx = (v.x * 0.5 + 0.5) * rect.width  + rect.left;
    const sy = (-v.y * 0.5 + 0.5) * rect.height + rect.top;
    labelEl.style.left = sx + 'px';
    labelEl.style.top  = (sy - 28) + 'px';
  }

  function showResult(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    midpoint = new THREE.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    const el = ensureLabel();
    const hDist = Math.sqrt(dx * dx + dz * dz);
    const vDiff = Math.abs(dy);
    el.innerHTML =
      `<span class="measure-dist">${dist.toFixed(1)} m</span>` +
      `<span class="measure-sub">H ${hDist.toFixed(1)} m  V ${vDiff.toFixed(1)} m</span>`;
    el.style.display = 'block';
    updateLabelPosition();
  }

  return {
    isActive() { return active; },

    activate() {
      active = true;
      picks = [];
      clearVisuals();
    },

    deactivate() {
      active = false;
      picks = [];
      clearVisuals();
    },

    toggle() {
      if (active) { this.deactivate(); return false; }
      this.activate(); return true;
    },

    handleStationPick(st) {
      if (!active) return false;
      if (picks.length >= 2) {
        // start a fresh measurement from this station
        picks = [];
        clearVisuals();
      }
      picks.push(st);
      addMarker(st);
      if (picks.length === 2) {
        drawLine(picks[0], picks[1]);
        showResult(picks[0], picks[1]);
      }
      return true;
    },

    update() {
      updateLabelPosition();
    },

    dispose() {
      this.deactivate();
      if (labelEl) { labelEl.remove(); labelEl = null; }
    },
  };
}
