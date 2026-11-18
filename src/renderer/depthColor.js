// The depth colour scale shared by survey legs, scraps, walls and the
// altitude legend: hue runs from red at the top of the scale (the highest
// entrance) to blue at the bottom (the lowest survey point); points above the
// top stay red. It is an altitude scale for the whole file, not the
// per-system station depth (see graph/stationDepth.js).

import * as THREE from 'three';

const HUE_BOTTOM = 0.667;   // blue (240°); the top is red (0°)

// Lit surfaces (walls) use a slightly paler variant so the shading stays readable
const TONE = { saturation: 1.0, lightness: 0.5 };
const MUTED_TONE = { saturation: 0.85, lightness: 0.55 };

/**
 * @param {number} top     altitude shown red (the highest entrance)
 * @param {number} bottom  altitude shown blue (the lowest survey point)
 */
export function createDepthScale(top, bottom) {
  return { top, bottom, range: top - bottom };
}

/** The highest entrance (or, without entrances, the highest station). */
export function entranceTop(stations) {
  let y = -Infinity;
  for (const [, st] of stations) if (st.flags & 0x04) y = Math.max(y, st.y);
  if (y === -Infinity) for (const [, st] of stations) y = Math.max(y, st.y);
  return y;
}

/** Position on the scale: 0 at the top, 1 at the bottom, clamped. */
export function depthFraction(y, scale) {
  return scale.range > 0 ? Math.max(0, Math.min(1, (scale.top - y) / scale.range)) : 0;
}

/**
 * Colour for altitude `y`, written into `target`.
 * @param {{muted?: boolean}} [opts]  muted: the paler variant used for walls
 */
export function depthColor(y, scale, target = new THREE.Color(), { muted = false } = {}) {
  return colorAt(depthFraction(y, scale), target, muted);
}

/** CSS gradient stops (top → bottom) of the same scale, for the legend. */
export function depthGradientCss(steps = 12) {
  const c = new THREE.Color();
  const stops = [];
  for (let i = 0; i <= steps; i++) {
    stops.push(`#${colorAt(i / steps, c, false).getHexString()} ${((i / steps) * 100).toFixed(1)}%`);
  }
  return `linear-gradient(to bottom, ${stops.join(', ')})`;
}

function colorAt(t, target, muted) {
  const tone = muted ? MUTED_TONE : TONE;
  return target.setHSL(t * HUE_BOTTOM, tone.saturation, tone.lightness);
}
