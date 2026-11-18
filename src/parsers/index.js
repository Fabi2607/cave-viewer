// Pick the parser for a cave survey file. Survex .3d files are recognised by
// their header text, so a misnamed .3d still opens; everything else is tried
// as Therion .lox, whose parser rejects files that don't have its structure.
//
// The parsed data is then recentred on a local horizontal origin (see
// recenter()) so that the GPU's 32-bit floats keep mm precision at map-grid
// coordinates.

import { parseSurvex3d } from './survex3d.js';
import { parseLox } from './therionlox.js';

const SURVEX_MAGIC = 'Survex 3D Image File';

/**
 * @param {string} name  file name (used for error messages and as a hint)
 * @param {ArrayBuffer} buffer
 * @returns {object} CaveData
 */
export function parseCaveFile(name, buffer) {
  if (!(buffer instanceof ArrayBuffer) || buffer.byteLength === 0) {
    throw new Error('The file is empty');
  }
  const head = new TextDecoder('latin1').decode(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, SURVEX_MAGIC.length)));
  return recenter(parseRaw(name, buffer, head));
}

function parseRaw(name, buffer, head) {
  if (head === SURVEX_MAGIC) return parseSurvex3d(buffer);
  try {
    return parseLox(buffer);
  } catch (err) {
    // A .3d by name that isn't one is more helpfully reported as such
    if (/\.3d$/i.test(name ?? '')) throw new Error('Not a Survex .3d file');
    if (!/\.lox$/i.test(name ?? '') && err.message.startsWith('Not a Therion .lox file')) {
      throw new Error('Unsupported file type (expected a Survex .3d or Therion .lox file)');
    }
    throw err;
  }
}

const ORIGIN_ROUNDING = 100;   // metres; keeps the shifted coordinates readable

/**
 * Shift all horizontal coordinates by a rounded origin near the data's
 * centre (in place) and record it as `caveData.origin = { e, n }` (metres East
 * and North). Real coordinates are `e + x` and `n - z`. Altitude (y) is left
 * as is: it stays small enough for Float32, and depth colours and the
 * altitude legend use it directly. Scrap positions come back as Float32Array.
 */
export function recenter(caveData) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const extend = (x, z) => {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  };
  for (const [, st] of caveData.stations) extend(st.x, st.z);
  if (minX === Infinity) for (const l of caveData.legs) extend(l.fromX, l.fromZ);
  const round = v => (Number.isFinite(v) ? Math.round(v / ORIGIN_ROUNDING) * ORIGIN_ROUNDING : 0);
  const ox = round((minX + maxX) / 2), oz = round((minZ + maxZ) / 2);
  caveData.origin = { e: ox, n: -oz || 0 };

  for (const [, st] of caveData.stations) { st.x -= ox; st.z -= oz; }
  for (const l of caveData.legs) { l.fromX -= ox; l.toX -= ox; l.fromZ -= oz; l.toZ -= oz; }
  for (const sc of caveData.scraps ?? []) {
    const p = new Float32Array(sc.positions.length);
    for (let i = 0; i < p.length; i += 3) {
      p[i] = sc.positions[i] - ox;
      p[i + 1] = sc.positions[i + 1];
      p[i + 2] = sc.positions[i + 2] - oz;
    }
    sc.positions = p;
  }
  // Terrain grids and their bitmaps are in East/North (north = -z)
  const on = -oz;
  for (const sf of caveData.surfaces ?? []) { sf.originX -= ox; sf.originY -= on; }
  for (const bmp of caveData.surfaceBitmaps ?? []) { bmp.originX -= ox; bmp.originY -= on; }
  return caveData;
}
