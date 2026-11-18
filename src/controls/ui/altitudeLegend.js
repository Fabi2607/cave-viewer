// ---------------------------------------------------------------------------
// Altitude legend — the depth colour scale shared by survey legs, scraps and
// walls: hue runs from red at `top` (highest entrance) to blue at `bottom`.
// ---------------------------------------------------------------------------

import * as THREE from 'three';
import { el } from './dom.js';

const LEGEND_BAR_PX = 150;

export function createAltitudeLegend() {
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
