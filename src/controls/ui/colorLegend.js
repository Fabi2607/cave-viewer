// ---------------------------------------------------------------------------
// Colour legend for the depth colour scale shared by survey legs, scraps and
// walls (renderer/depthColor.js): red at the top of the bar, blue at the
// bottom, labelled with altitudes or per-system depths.
// ---------------------------------------------------------------------------

import { depthGradientCss } from '../../renderer/depthColor.js';
import { el } from './dom.js';

const LEGEND_BAR_PX = 150;

export function createColorLegend() {
  const root = el('div', { id: 'color-legend' });
  root.hidden = true;
  const title = el('div', { className: 'legend-title', textContent: 'Altitude' });
  const scale = el('div', { className: 'legend-scale' });
  const bar = el('div', { className: 'legend-bar' });
  const ticks = el('div', { className: 'legend-ticks' });
  scale.append(bar, ticks);
  root.append(title, scale);
  document.body.appendChild(root);

  bar.style.background = depthGradientCss();   // the renderers' scale
  bar.style.height = scale.style.height = LEGEND_BAR_PX + 'px';

  function addTick(y, label, cls = '') {
    const t = el('div', { className: 'legend-tick ' + cls, textContent: label });
    t.style.top = y + 'px';
    ticks.append(t);
  }

  return {
    /** @param {{title, from, to, hint}|null} spec  `from` labels the red top, `to` the blue bottom */
    set(spec) {
      const range = spec ? spec.to - spec.from : 0;
      root.hidden = !(range !== 0 && Number.isFinite(range));
      if (root.hidden) return;
      const { from, to } = spec;
      title.textContent = spec.title;
      root.title = spec.hint;
      ticks.innerHTML = '';
      const fmt = v => `${Math.round(v).toLocaleString()} m`;
      const px = v => ((v - from) / range) * LEGEND_BAR_PX;
      addTick(0, fmt(from), 'end');
      addTick(LEGEND_BAR_PX, fmt(to), 'end');
      // Round values in between, kept clear of the end labels
      const lo = Math.min(from, to), hi = Math.max(from, to);
      const raw = (hi - lo) / 4;
      const mag = 10 ** Math.floor(Math.log10(raw));
      const step = [1, 2, 5, 10].map(m => m * mag).find(s => s >= raw) ?? 10 * mag;
      for (let v = Math.ceil(lo / step) * step; v < hi; v += step) {
        const y = px(v);
        if (y > 14 && y < LEGEND_BAR_PX - 14) addTick(y, fmt(v));
      }
    },
  };
}
