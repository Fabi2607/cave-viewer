// Therion .lox binary parser
// Format reference: Therion/Loch source — loch/lxFile.h + lxFile.cxx
//
// Coordinate transform: Loch stores (East, North, Altitude) in metres.
// Convert to Three.js right-handed Y-up:
//   threeX =  c[0]  (East)
//   threeY =  c[2]  (Altitude → Y-up)
//   threeZ = -c[1]  (North → -Z)
//
// CHUNK_SURFACE record layout (68 bytes, verified against Riesending.lox):
//   surveyId(4) + nx(4) + ny(4) + altDataPtr(8)
//   + originX(8) + originY(8)           ← East/North of grid origin
//   + xStepX(8) + yStepX(8)             ← ΔEast per column step, ΔEast per row step
//   + xStepY(8) + yStepY(8)             ← ΔNorth per column step, ΔNorth per row step
// Data section: nx×ny float64 altitudes, row-major; 0.0 = no-data sentinel

// Chunk type IDs
const CHUNK_SURVEY     = 1;
const CHUNK_STATION    = 2;
const CHUNK_SHOT       = 3;
const CHUNK_SCRAP      = 4;
const CHUNK_SURFACE    = 5;
const CHUNK_SURFACEBMP = 6;

// Record size in bytes per chunk type (fixed by the format)
const RECORD_SIZE = {
  [CHUNK_SURVEY]: 24, [CHUNK_STATION]: 52, [CHUNK_SHOT]: 92,
  [CHUNK_SCRAP]: 32, [CHUNK_SURFACE]: 68, [CHUNK_SURFACEBMP]: 64,
};

const NOT_LOX = 'Not a Therion .lox file';
const DAMAGED = 'The .lox file is truncated or damaged';

// Station flags (lxFile.h)
const STN_SURFACE  = 0x01;
const STN_ENTRANCE = 0x02;

// Shot flags (lxFile.h)
const SHOT_SURFACE     = 0x01;
const SHOT_DUPLICATE   = 0x02;
const SHOT_NOT_VISIBLE = 0x04;
const SHOT_SPLAY       = 0x10;

/**
 * Parse a Therion .lox file.
 * @param {ArrayBuffer} arrayBuffer
 * @returns {{ stations: Map<string,{x,y,z,flags,surveyId,comment}>, legs: Array, scraps: Array, surfaces: Array, surveys: Array<{id,name,title,parent}>, metadata: object }}
 */
export function parseLox(arrayBuffer) {
  const buf = new DataView(arrayBuffer);
  const bytes = new Uint8Array(arrayBuffer);
  let pos = 0;
  const len = bytes.length;

  // Primitive readers (all little-endian)
  function u32() { const v = buf.getUint32(pos, true); pos += 4; return v; }
  function f64() { const v = buf.getFloat64(pos, true); pos += 8; return v; }
  function dataPtr() { return { position: u32(), size: u32() }; }
  function str(dataBytes, ptr) {
    if (ptr.size <= 1) return '';
    let end = ptr.position;
    while (end < ptr.position + ptr.size && dataBytes[end] !== 0) end++;
    return new TextDecoder().decode(dataBytes.subarray(ptr.position, end));
  }

  const surveys       = [];  // { id, name, title, parent }
  const stations      = [];  // { id, surveyId, namePtr, commentPtr, flags, c[3] }
  const shots         = [];  // { from, to, fLRUD[4], tLRUD[4], flags, sectionType, surveyId, threshold }
  const scraps        = [];  // { id, surveyId, numPoints, pointsPtr, num3Angles, anglesPtr, dataBytes }
  const surfaces      = [];  // { surveyId, nx, ny, altPtr, originX, originY, xStepX, xStepY, yStepX, yStepY, dataBytes }
  const surfaceBitmaps = []; // { surveyId, bmpPtr, originX, originY, xAxisX, xAxisY, yAxisX, yAxisY, dataBytes }

  // Parse all chunks. A valid file is a sequence of chunks that exactly fills
  // it, and every known chunk type has its fixed record size. Anything else
  // is a different or truncated file, so fail with a clear message instead of
  // reading garbage.
  if (len < 16) throw new Error(`${NOT_LOX} (too short)`);
  if (!RECORD_SIZE[buf.getUint32(0, true)]) throw new Error(NOT_LOX);
  while (pos < len) {
    if (pos + 16 > len) throw new Error(`${DAMAGED} (incomplete chunk header at byte ${pos})`);
    const type     = u32();
    const recSize  = u32();   // total bytes for all records in this chunk
    const recCount = u32();
    const dataSize = u32();

    const recStart  = pos;
    const dataStart = recStart + recSize;
    const chunkEnd  = dataStart + dataSize;

    if (chunkEnd > len) throw new Error(`${DAMAGED} (chunk at byte ${recStart - 16} runs past the end)`);
    if (RECORD_SIZE[type] && recSize !== recCount * RECORD_SIZE[type]) {
      throw new Error(`${DAMAGED} (chunk type ${type} at byte ${recStart - 16} has a bad record size)`);
    }

    const dataBytes = bytes.subarray(dataStart, chunkEnd);

    pos = recStart;

    for (let i = 0; i < recCount; i++) {
      switch (type) {
        case CHUNK_SURVEY: {
          const id       = u32();
          const namePtr  = dataPtr();
          const parent   = u32();
          const titlePtr = dataPtr();
          surveys.push({ id, name: str(dataBytes, namePtr), title: str(dataBytes, titlePtr), parent });
          break;
        }
        case CHUNK_STATION: {
          const id         = u32();
          const surveyId   = u32();
          const namePtr    = dataPtr();
          const commentPtr = dataPtr();
          const rawFlags   = u32();
          const c0 = f64(), c1 = f64(), c2 = f64();
          // Normalize flags to shared schema: entrance 0x02→0x04, surface 0x01→0x01
          let flags = 0;
          if (rawFlags & STN_SURFACE)  flags |= 0x01;
          if (rawFlags & STN_ENTRANCE) flags |= 0x04;
          stations.push({ id, surveyId, name: str(dataBytes, namePtr), comment: str(dataBytes, commentPtr), flags,
            x: c0, y: c2, z: -c1 });
          break;
        }
        case CHUNK_SHOT: {
          const from = u32(), to = u32();
          const fL = f64(), fR = f64(), fU = f64(), fD = f64();
          const tL = f64(), tR = f64(), tU = f64(), tD = f64();
          const rawFlags   = u32();
          const sectionType = u32();
          const surveyId   = u32();
          const threshold  = f64();
          shots.push({ from, to, rawFlags, sectionType, surveyId, fL, fR, fU, fD, tL, tR, tU, tD });
          break;
        }
        case CHUNK_SCRAP: {
          const id         = u32();
          const surveyId   = u32();
          const numPoints  = u32();
          const pointsPtr  = dataPtr();
          const num3Angles = u32();
          const anglesPtr  = dataPtr();
          scraps.push({ id, surveyId, numPoints, pointsPtr, num3Angles, anglesPtr, dataBytes });
          break;
        }
        case CHUNK_SURFACE: {
          const surveyId = u32();
          const nx       = u32();
          const ny       = u32();
          const altPtr   = dataPtr();
          const originX  = f64();
          const originY  = f64();
          const xStepX   = f64();
          const yStepX   = f64();
          const xStepY   = f64();
          const yStepY   = f64();
          surfaces.push({ surveyId, nx, ny, altPtr, originX, originY, xStepX, xStepY, yStepX, yStepY, dataBytes });
          break;
        }
        case CHUNK_SURFACEBMP: {
          // Record layout (64 bytes): surveyId(4) + unk(4) + bmpPtr(8) + 6×float64(48)
          const surveyId = u32();
          u32(); // reserved
          const bmpPtr  = dataPtr();
          const originX = f64();
          const originY = f64();
          const xAxisX  = f64();
          const yAxisX  = f64();
          const xAxisY  = f64();
          const yAxisY  = f64();
          surfaceBitmaps.push({ surveyId, bmpPtr, originX, originY, xAxisX, xAxisY, yAxisX, yAxisY, dataBytes });
          break;
        }
        default:
          break;
      }
      if (!RECORD_SIZE[type]) break;   // unknown chunk type: skipped as a whole below
    }

    pos = chunkEnd;
  }

  // Build survey name map: id → full dotted path (traverse parent chain)
  const surveyById = new Map();
  for (const s of surveys) surveyById.set(s.id, s);

  const surveyName = new Map();
  function buildSurveyPath(id) {
    if (!id) return '';
    if (surveyName.has(id)) return surveyName.get(id);
    const s = surveyById.get(id);
    if (!s) return '';
    const parentPath = buildSurveyPath(s.parent);
    const path = parentPath ? `${parentPath}.${s.name}` : s.name;
    surveyName.set(id, path);
    return path;
  }
  for (const s of surveys) buildSurveyPath(s.id);

  // Build station map: full name → {x, y, z, flags}. Anonymous stations
  // (Therion '-' / '.', stored with an empty or '-' name) are splay ends; like
  // the Survex parser, leave them out of the map, since their names would collide
  // within a survey. Legs still reach them through stationById.
  const stationMap = new Map();
  const stationById = new Map();
  for (const st of stations) {
    const sName = surveyName.get(st.surveyId) ?? '';
    const fullName = sName ? `${sName}.${st.name}` : st.name;
    stationById.set(st.id, { x: st.x, y: st.y, z: st.z, name: fullName });
    if (!isAnonymousName(st.name)) stationMap.set(fullName, { x: st.x, y: st.y, z: st.z, flags: st.flags, surveyId: st.surveyId, comment: st.comment });
  }

  // Build LRUD map: stationName → {l, r, u, d} from shot endpoints
  const lrud = new Map();
  for (const sh of shots) {
    if (sh.rawFlags & SHOT_SPLAY) continue;
    const from = stationById.get(sh.from);
    const to   = stationById.get(sh.to);
    // Shot LRUDs are relative to the from→to direction of the shot
    const dir = from && to ? [to.x - from.x, to.y - from.y, to.z - from.z] : null;
    if (from) accumLRUD(lrud, from.name, sh.fL, sh.fR, sh.fU, sh.fD, dir);
    if (to)   accumLRUD(lrud, to.name,   sh.tL, sh.tR, sh.tU, sh.tD, dir);
  }

  // Build legs from shots (skip NOT_VISIBLE which are internal LRUD arcs)
  const legs = [];
  for (const sh of shots) {
    if (sh.rawFlags & SHOT_NOT_VISIBLE) continue;
    const from = stationById.get(sh.from);
    const to   = stationById.get(sh.to);
    if (!from || !to) continue;

    let flags = 0;
    if (sh.rawFlags & SHOT_SURFACE)   flags |= 0x01;
    if (sh.rawFlags & SHOT_DUPLICATE) flags |= 0x02;
    if (sh.rawFlags & SHOT_SPLAY)     flags |= 0x04;

    legs.push({
      fromX: from.x, fromY: from.y, fromZ: from.z,
      toX:   to.x,   toY:   to.y,   toZ:   to.z,
      flags
    });
  }

  // Build scrap geometry arrays (transform coordinates to Three.js space)
  const scrapMeshes = [];
  for (const sc of scraps) {
    if (sc.numPoints < 3 || sc.num3Angles < 1) continue;

    const pOffset = sc.pointsPtr.position;
    const aOffset = sc.anglesPtr.position;
    const db = sc.dataBytes;

    // Float64 here: recenter() shifts to a local origin before the GPU's Float32
    const positions = new Float64Array(sc.numPoints * 3);
    for (let i = 0; i < sc.numPoints; i++) {
      const base = pOffset + i * 24;   // 3 × float64
      const east = new DataView(db.buffer, db.byteOffset + base,     8).getFloat64(0, true);
      const north= new DataView(db.buffer, db.byteOffset + base + 8, 8).getFloat64(0, true);
      const alt  = new DataView(db.buffer, db.byteOffset + base + 16,8).getFloat64(0, true);
      positions[i * 3]     = east;   // threeX
      positions[i * 3 + 1] = alt;    // threeY
      positions[i * 3 + 2] = -north; // threeZ
    }

    const indices = new Uint32Array(sc.num3Angles * 3);
    for (let i = 0; i < sc.num3Angles; i++) {
      const base = aOffset + i * 12;  // 3 × uint32
      const dv = new DataView(db.buffer, db.byteOffset + base, 12);
      indices[i * 3]     = dv.getUint32(0,  true);
      indices[i * 3 + 1] = dv.getUint32(4,  true);
      indices[i * 3 + 2] = dv.getUint32(8,  true);
    }

    scrapMeshes.push({ positions, indices });
  }

  // Store raw altitude grids so the renderer can re-sample at any quality level.
  const surfaceMeshes = surfaces
    .filter(sf => sf.nx >= 2 && sf.ny >= 2)
    .map(sf => {
      const { surveyId, nx, ny, altPtr, originX, originY, xStepX, xStepY, yStepX, yStepY, dataBytes: db } = sf;
      const dbDV = new DataView(db.buffer, db.byteOffset);
      const altitudes = new Float32Array(nx * ny);
      for (let i = 0; i < nx * ny; i++) {
        altitudes[i] = dbDV.getFloat64(altPtr.position + i * 8, true);
      }
      return { surveyId, nx, ny, altitudes, originX, originY, xStepX, xStepY, yStepX, yStepY };
    });

  // Extract surface bitmap image data (JPEG bytes) and world transform
  const surfaceBitmapData = surfaceBitmaps.map(sb => ({
    surveyId: sb.surveyId,
    imageData: sb.dataBytes.slice(sb.bmpPtr.position, sb.bmpPtr.position + sb.bmpPtr.size),
    originX: sb.originX, originY: sb.originY,
    xAxisX: sb.xAxisX, xAxisY: sb.xAxisY,
    yAxisX: sb.yAxisX, yAxisY: sb.yAxisY,
  }));

  // id=0 is a null sentinel; the real root is the first non-zero survey with parent === 0
  const rootSurvey = surveys.find(s => s.id !== 0 && s.parent === 0);
  const title = rootSurvey ? (rootSurvey.title || rootSurvey.name || 'Cave Survey') : 'Cave Survey';

  return { stations: stationMap, legs, lrud, scraps: scrapMeshes, surfaces: surfaceMeshes, surfaceBitmaps: surfaceBitmapData, surveys, metadata: { title } };
}

function isAnonymousName(name) {
  return name === '' || name === '-' || name === '.';
}

function accumLRUD(map, name, l, r, u, d, dir) {
  if (!(l > 0 || r > 0 || u > 0 || d > 0)) return;
  const ex = map.get(name);
  if (!ex) {
    const e = { l, r, u, d };
    if (dir && dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2] > 1e-6) {
      e.dirX = dir[0]; e.dirY = dir[1]; e.dirZ = dir[2];
    }
    map.set(name, e);
  } else {
    // Shots pointing the opposite way see left and right swapped
    if (dir && ex.dirX !== undefined && dir[0] * ex.dirX + dir[1] * ex.dirY + dir[2] * ex.dirZ < 0) {
      [l, r] = [r, l];
    }
    ex.l = (ex.l + l) / 2; ex.r = (ex.r + r) / 2; ex.u = (ex.u + u) / 2; ex.d = (ex.d + d) / 2;
  }
}
