// The depth colour scale shared by survey legs, scraps, walls and the
// legend: hue runs from red (top) to blue (bottom). Two modes:
//   - altitude: one scale for the whole file, from the highest entrance to the
//     lowest survey point; points above the top stay red.
//   - depth: depth below the top of each point's own cave system (as station
//     depth, see graph/stationDepth.js), from 0 m to the deepest point.
// A scale is { kind, fraction(x, y, z) → 0…1, legend }, so the renderers don't
// care which mode is active.

import * as THREE from 'three';

const HUE_BOTTOM = 0.667;   // blue (240°); the top is red (0°)

// Lit surfaces (walls) use a slightly paler variant so the shading stays readable
const TONE = { saturation: 1.0, lightness: 0.5 };
const MUTED_TONE = { saturation: 0.85, lightness: 0.55 };

const clamp01 = v => Math.max(0, Math.min(1, v));

/**
 * Altitude scale for the whole file.
 * @param {number} top     altitude shown red (the highest entrance)
 * @param {number} bottom  altitude shown blue (the lowest survey point)
 */
export function createDepthScale(top, bottom) {
  const range = top - bottom;
  return {
    kind: 'altitude', top, bottom, range,
    fraction: (x, y) => (range > 0 ? clamp01((top - y) / range) : 0),
    legend: {
      title: 'Altitude', from: top, to: bottom,
      hint: `Colour by altitude, from the highest entrance (${fmt(top)}) to the lowest survey point (${fmt(bottom)}). Higher points stay red.`,
    },
  };
}

/**
 * Per-system depth scale.
 * @param {{topAt(x, y, z): number, maxDepth: number}} field  createSystemDepthField() result
 */
export function createSystemDepthScale(field) {
  const { maxDepth } = field;
  return {
    kind: 'depth', maxDepth,
    fraction: (x, y, z) => (maxDepth > 0 ? clamp01((field.topAt(x, y, z) - y) / maxDepth) : 0),
    legend: {
      title: 'Depth', from: 0, to: maxDepth,
      hint: `Colour by depth below the top of each cave system, from 0 m to the deepest point (${fmt(maxDepth)}).`,
    },
  };
}

const fmt = v => `${Math.round(v).toLocaleString()} m`;

/** The highest entrance (or, without entrances, the highest station). */
export function entranceTop(stations) {
  let y = -Infinity;
  for (const [, st] of stations) if (st.flags & 0x04) y = Math.max(y, st.y);
  if (y === -Infinity) for (const [, st] of stations) y = Math.max(y, st.y);
  return y;
}

/**
 * Fill an RGB Float32Array from a positions array (scene coordinates are
 * positions + offset).
 */
export function fillDepthColors(colors, positions, scale, { offset = [0, 0, 0], muted = false } = {}) {
  const c = new THREE.Color();
  for (let i = 0; i < positions.length; i += 3) {
    colorAt(scale.fraction(positions[i] + offset[0], positions[i + 1] + offset[1], positions[i + 2] + offset[2]), c, muted);
    colors[i] = c.r; colors[i + 1] = c.g; colors[i + 2] = c.b;
  }
  return colors;
}

/**
 * Colour attributes for one geometry, computed per scale on first use and
 * cached, so switching scales back and forth is cheap.
 * @returns {(scale) => THREE.BufferAttribute}
 */
export function depthColorCache(positions, { offset, muted } = {}) {
  const cache = new Map();
  return (scale) => {
    let attr = cache.get(scale);
    if (!attr) {
      attr = new THREE.BufferAttribute(fillDepthColors(new Float32Array(positions.length), positions, scale, { offset, muted }), 3);
      cache.set(scale, attr);
    }
    return attr;
  };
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
