// Pick the parser for a cave survey file. Survex .3d files are recognised by
// their header text, so a misnamed .3d still opens; everything else is tried
// as Therion .lox, whose parser rejects files that don't have its structure.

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
