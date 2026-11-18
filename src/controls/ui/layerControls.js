// Sub-controls of individual layers in the panel: walls (lazy build, colour
// mode, data-source legend), terrain (texture, opacity, detail) and the
// scrap depth-colour switch.

import { SURFACE_STEP_DEFAULT, SURFACE_OPACITY } from '../../renderer/surfaces.js';
import { SOURCE_INFO } from '../../renderer/walls.js';
import { el, makeSwitchRow, makeSegmented, makeCtrlRow, makeRange, makeValSpan } from './dom.js';

// Walls are off by default and only computed when first switched on
export function appendWallsControls(parent, buildWalls) {
  const row = makeSwitchRow('Walls', false, () => onToggle());
  const cb = row.querySelector('input');
  const status = el('span', { className: 'row-status' });
  row.firstChild.after(status);

  const sub = el('div', { className: 'sub-ctrls' });
  sub.hidden = true;
  const colour = makeSegmented([['plain', 'Plain'], ['scale', 'Scale'], ['source', 'Source']], 'plain', () => {
    group?.userData.controller.setColorMode(colour.value());
    showState();
  });
  colour.el.title = 'Wall colour: plain rock, the colour scale (altitude or depth, see View), or the data each wall was built from';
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

export function appendTerrainControls(parent, ctrl) {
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

export function setDepthColor(enabled, ...groups) {
  for (const group of groups) {
    if (!group) continue;
    group.traverse(obj => {
      if (!obj.isMesh) return;
      obj.material.vertexColors = enabled;
      obj.material.needsUpdate = true;
    });
  }
}
