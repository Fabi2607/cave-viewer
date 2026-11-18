// Survex .3d v3-v8 parser
// Coordinate transform: Survex left-handed Z-up (cm) → Three.js right-handed Y-up (m)
//   threeX = survexX / 100
//   threeY = survexZ / 100
//   threeZ = -survexY / 100

const STYLE_NORMAL = 0x00;
const ITEM_MOVE = 0x0f;

// Station flags (bits of LABEL item code & 0x7f)
export const STN_SURFACE     = 0x01;
export const STN_UNDERGROUND = 0x02;
export const STN_ENTRANCE    = 0x04;
export const STN_EXPORTED    = 0x08;
export const STN_FIXED       = 0x10;
export const STN_ANONYMOUS   = 0x20;
export const STN_WALL        = 0x40;

// Leg flags (bits of LINE item code & 0x3f)
export const LEG_SURFACE     = 0x01;
export const LEG_DUPLICATE   = 0x02;
export const LEG_SPLAY       = 0x04;
const LEG_REUSE_LABEL        = 0x20;

// Survey styles (currentStyle values)
export const STYLE_DIVING    = 0x01;
export const STYLE_CARTESIAN = 0x02;
export const STYLE_CYLPOLAR  = 0x03;
export const STYLE_NOSURVEY  = 0x04;

const decoder = new TextDecoder();

/**
 * Parse a Survex .3d v3–v8 file.
 * @param {ArrayBuffer} arrayBuffer
 * @returns {{ stations: Map<string,{x,y,z,flags}>, legs: Array, lrud: Map, metadata: object }}
 */
export function parseSurvex3d(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let pos = 0;

  function decode(start, end) {
    return decoder.decode(bytes.subarray(start, end));
  }

  function indexOf(byte, from) {
    for (let i = from; i < bytes.length; i++) {
      if (bytes[i] === byte) return i;
    }
    return -1;
  }

  // --- Header ---

  const magicEnd = indexOf(0x0a, 0);
  if (decode(0, magicEnd) !== 'Survex 3D Image File') {
    throw new Error('Not a Survex 3D file');
  }
  pos = magicEnd + 1;

  const verEnd = indexOf(0x0a, pos);
  const versionStr = decode(pos, verEnd);
  const version = parseInt(versionStr.slice(1));
  if (isNaN(version) || version < 3) {
    throw new Error(`Unsupported .3d version: ${versionStr} (need v3+)`);
  }
  pos = verEnd + 1;

  let title = '', coordSys = '', separator = '.', timestamp = null, hasExtendedElevation = false;

  if (version >= 8) {
    // Metadata block: title\0[coordSys\0[separatorChar]]\n  (nul-byte separated, \n terminated)
    const metaEnd = indexOf(0x0a, pos);
    const metaBytes = bytes.subarray(pos, metaEnd);
    const metaParts = splitOnNull(metaBytes);
    title     = metaParts[0] ?? '';
    coordSys  = metaParts[1] ?? '';
    separator = metaParts[2]?.[0] ?? '.';
    pos = metaEnd + 1;

    // Timestamp line: "@<unix_seconds>"
    const tsEnd = indexOf(0x0a, pos);
    const tsLine = decode(pos, tsEnd);
    timestamp = tsLine.startsWith('@') ? parseInt(tsLine.slice(1)) : null;
    pos = tsEnd + 1;

    // File flags byte
    const fileFlags = bytes[pos++];
    hasExtendedElevation = !!(fileFlags & 0x80);
  } else {
    // v3–v7: title is a plain string (no nul fields), human-readable timestamp
    const titleEnd = indexOf(0x0a, pos);
    title = decode(pos, titleEnd);
    pos = titleEnd + 1;

    const tsEnd = indexOf(0x0a, pos);
    pos = tsEnd + 1;
    // No file flags byte for v3–v7
  }

  // --- Item loop ---

  const stations = new Map();
  const legs = [];
  const lrud = new Map();

  function cvt(x, y, z) {
    return { x: x / 100, y: z / 100, z: -y / 100 };
  }

  // XSECT items arrive in passage sequences (the last one carries an END flag).
  // L/R are relative to the direction of travel along that passage, so we keep
  // the sequence and derive a direction vector per entry once coords are known.
  const passages = [];
  let passage = [];
  function addXsect(name, l, r, u, d, isEnd) {
    const entry = { l: l > 0 ? l / 100 : 0, r: r > 0 ? r / 100 : 0, u: u > 0 ? u / 100 : 0, d: d > 0 ? d / 100 : 0, name };
    lrud.set(name, entry);
    passage.push(entry);
    if (isEnd) { passages.push(passage); passage = []; }
  }

  if (version >= 8) {
    parseV8Items(bytes, pos, stations, legs, addXsect, decode, cvt);
  } else {
    parseV3Items(bytes, pos, stations, legs, addXsect, decode, cvt);
  }
  if (passage.length) passages.push(passage);
  assignXsectDirections(passages, stations);
  for (const e of lrud.values()) delete e.name;

  return {
    stations,
    legs,
    lrud,
    metadata: { title, coordSys, separator, timestamp, hasExtendedElevation, version },
  };
}

// Attach a travel-direction vector (dirX/Y/Z, Three.js space) to each XSECT
// entry: previous → next station within its passage sequence.
function assignXsectDirections(passages, stations) {
  for (const seq of passages) {
    for (let i = 0; i < seq.length; i++) {
      const a = stations.get(seq[Math.max(0, i - 1)].name);
      const b = stations.get(seq[Math.min(seq.length - 1, i + 1)].name);
      if (!a || !b) continue;
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      if (dx * dx + dy * dy + dz * dz < 1e-6) continue;
      seq[i].dirX = dx; seq[i].dirY = dy; seq[i].dirZ = dz;
    }
  }
}

// ---------------------------------------------------------------------------
// v8 item loop (original logic)
// ---------------------------------------------------------------------------

function parseV8Items(bytes, pos, stations, legs, addXsect, decode, cvt) {
  let currentStyle = -1;
  let label = '';
  let cx = 0, cy = 0, cz = 0;

  function readInt32() {
    const v = (bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16) | (bytes[pos + 3] << 24));
    pos += 4;
    return v;
  }

  function readUint32() {
    return readInt32() >>> 0;
  }

  function readInt16() {
    const v = bytes[pos] | (bytes[pos + 1] << 8);
    pos += 2;
    return v < 0x8000 ? v : v - 0x10000;
  }

  function readLabelDelta() {
    const b = bytes[pos++];
    let del, add;
    if (b !== 0) {
      del = b >> 4;
      add = b & 0x0f;
    } else {
      let d = bytes[pos++];
      if (d === 255) d = readUint32();
      let a = bytes[pos++];
      if (a === 255) a = readUint32();
      del = d; add = a;
    }
    if (del > 0) label = label.slice(0, -del);
    if (add > 0) { label += decode(pos, pos + add); pos += add; }
  }

  while (pos < bytes.length) {
    const code = bytes[pos++];

    // Style items (0x00–0x04) and end-of-data sentinel
    if (code <= 0x04) {
      if (code === STYLE_NORMAL && currentStyle === STYLE_NORMAL) break;
      currentStyle = code;
      continue;
    }

    if (code === ITEM_MOVE) {
      cx = readInt32(); cy = readInt32(); cz = readInt32();
      continue;
    }

    if (code === 0x10) continue;              // DATE_NONE
    if (code === 0x11) { pos += 2; continue; } // DATE_SINGLE (uint16)
    if (code === 0x12) { pos += 3; continue; } // DATE_RANGE (uint16 + uint8 span)
    if (code === 0x13) { pos += 4; continue; } // DATE_RANGE (uint16 + uint16)
    if (code === 0x1f) { pos += 20; continue;} // ERROR (5 × int32)

    // XSECT (0x30–0x33): label delta + L, R, U, D (int16 cm or int32 cm)
    if (code >= 0x30 && code <= 0x33) {
      readLabelDelta();
      let l, r, u, d;
      if (code <= 0x31) {
        l = readInt16(); r = readInt16(); u = readInt16(); d = readInt16();
      } else {
        l = readInt32(); r = readInt32(); u = readInt32(); d = readInt32();
      }
      addXsect(label, l, r, u, d, (code & 0x01) !== 0);
      continue;
    }

    // LINE (0x40–0x7f): optional label delta + dx,dy,dz
    if (code >= 0x40 && code <= 0x7f) {
      const flags = code & 0x3f;
      if (!(flags & LEG_REUSE_LABEL)) readLabelDelta();
      const tx = readInt32(), ty = readInt32(), tz = readInt32();
      const from = cvt(cx, cy, cz);
      const to   = cvt(tx, ty, tz);
      legs.push({
        fromX: from.x, fromY: from.y, fromZ: from.z,
        toX:   to.x,   toY:   to.y,   toZ:   to.z,
        flags, style: currentStyle,
      });
      cx = tx; cy = ty; cz = tz;
      continue;
    }

    // LABEL (0x80–0xff): label delta + absolute x,y,z
    if (code >= 0x80) {
      const flags = code & 0x7f;
      readLabelDelta();
      const x = readInt32(), y = readInt32(), z = readInt32();
      if (!(flags & STN_ANONYMOUS)) {
        const c = cvt(x, y, z);
        stations.set(label, { x: c.x, y: c.y, z: c.z, flags });
      }
      continue;
    }

    throw new Error(`Unknown item code 0x${code.toString(16).padStart(2, '0')} at byte offset ${pos - 1}`);
  }
}

// ---------------------------------------------------------------------------
// v3–v7 item loop
// ---------------------------------------------------------------------------

function parseV3Items(bytes, pos, stations, legs, addXsect, decode, cvt) {
  // Label buffer: maintained as a sliding prefix + appended suffix
  const labelBuf = new Uint8Array(65536);
  let labelLen = 0;

  function readByte() { return bytes[pos++]; }

  function readInt32() {
    const v = (bytes[pos] | (bytes[pos+1]<<8) | (bytes[pos+2]<<16) | (bytes[pos+3]<<24));
    pos += 4;
    return v;
  }

  function readInt16() {
    const v = bytes[pos] | (bytes[pos+1]<<8);
    pos += 2;
    return v < 0x8000 ? v : v - 0x10000;
  }

  function readV3Label() {
    let len = readByte();
    if (len === 0xfe) {
      len = 0xfe + (bytes[pos] | (bytes[pos+1]<<8));
      pos += 2;
    } else if (len === 0xff) {
      len = (bytes[pos] | (bytes[pos+1]<<8) | (bytes[pos+2]<<16) | (bytes[pos+3]<<24)) >>> 0;
      pos += 4;
    }
    labelBuf.set(bytes.subarray(pos, pos + len), labelLen);
    labelLen += len;
    labelBuf[labelLen] = 0;
    pos += len;
  }

  function getLabel() {
    return decoder.decode(labelBuf.subarray(0, labelLen));
  }

  let cx = 0, cy = 0, cz = 0;

  while (pos < bytes.length) {
    const opt = readByte();
    const top2 = opt >> 6;

    if (top2 === 0) {
      if (opt === 0) {
        if (labelLen === 0) break;  // end of data
        labelLen = 0;
        continue;
      }

      if (opt < 15) {
        // 1–14: trim opt dot-separated levels from the end of the current prefix
        if (labelLen <= 17) throw new Error('Bad v3 format: label too short to trim level');
        let c = labelLen - 17 - 1;
        let n = opt;
        while (labelBuf[c] !== 46 /* '.' */ || --n > 0) {
          if (--c < 0) throw new Error('Bad v3 format: no dot found when trimming level');
        }
        labelLen = c + 1;
        continue;
      }

      if (opt === 15) {  // MOVE: read absolute coords
        cx = readInt32(); cy = readInt32(); cz = readInt32();
        continue;
      }

      if (opt >= 0x10 && opt <= 0x1f) {  // trim (opt-15) chars
        labelLen -= (opt - 15);
        continue;
      }

      if (opt === 0x20) { readInt32(); continue; }               // single date (int32 unix)
      if (opt === 0x21) { readInt32(); readInt32(); continue; }  // date range (2 × int32)
      if (opt === 0x22) { for (let i = 0; i < 5; i++) readInt32(); continue; } // error info
      if (opt === 0x23) { pos += 4; continue; }                 // date range long (2 × uint16)
      if (opt === 0x24) { continue; }                            // no date

      if (opt === 0x30 || opt === 0x31) {  // XSECT (int16 L,R,U,D)
        readV3Label();
        const name = getLabel();
        const l = readInt16(), r = readInt16(), u = readInt16(), d = readInt16();
        addXsect(name, l, r, u, d, opt === 0x31);
        continue;
      }

      if (opt === 0x32 || opt === 0x33) {  // XSECT (int32 L,R,U,D)
        readV3Label();
        const name = getLabel();
        const l = readInt32(), r = readInt32(), u = readInt32(), d = readInt32();
        addXsect(name, l, r, u, d, opt === 0x33);
        continue;
      }

      // 0x25–0x2f, 0x34–0x3f: unallocated, skip silently
      continue;
    }

    if (top2 === 1) {  // LABEL (0x40–0x7f): read label + absolute coords
      readV3Label();
      const name = getLabel();
      const x = readInt32(), y = readInt32(), z = readInt32();
      const flags = opt & 0x3f;
      if (!(flags & STN_ANONYMOUS)) {
        const c = cvt(x, y, z);
        stations.set(name, { x: c.x, y: c.y, z: c.z, flags });
      }
      continue;
    }

    if (top2 === 2) {  // LINE (0x80–0xbf): read label + absolute destination coords
      readV3Label();
      const x = readInt32(), y = readInt32(), z = readInt32();
      const flags = opt & 0x3f;
      const from = cvt(cx, cy, cz);
      const to   = cvt(x, y, z);
      legs.push({
        fromX: from.x, fromY: from.y, fromZ: from.z,
        toX:   to.x,   toY:   to.y,   toZ:   to.z,
        flags, style: STYLE_NORMAL,
      });
      cx = x; cy = y; cz = z;
      continue;
    }

    // top2 === 3 (0xc0–0xff): invalid in v3–v7
    throw new Error(`Invalid v3 item code 0x${opt.toString(16)} at offset ${pos - 1}`);
  }
}

function splitOnNull(bytes) {
  const parts = [];
  let start = 0;
  for (let i = 0; i <= bytes.length; i++) {
    if (i === bytes.length || bytes[i] === 0) {
      parts.push(decoder.decode(bytes.subarray(start, i)));
      start = i + 1;
    }
  }
  return parts;
}
