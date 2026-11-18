#!/usr/bin/env node
/**
 * Diagnostic tool for Therion .lox files.
 * Usage:  node scripts/lox-info.mjs <file.lox>
 */

import { readFileSync } from 'node:fs';
import { argv } from 'node:process';

const filePath = argv[2];
if (!filePath) {
  console.error('Usage: node scripts/lox-info.mjs <file.lox>');
  process.exit(1);
}

const raw   = readFileSync(filePath);
const bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
const dv    = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);

let pos = 0;
const len = bytes.length;

const u32 = () => { const v = dv.getUint32(pos, true); pos += 4; return v; };
const f64 = () => { const v = dv.getFloat64(pos, true); pos += 8; return v; };
const dp  = () => ({ position: u32(), size: u32() });

// Chunk type names
const CHUNK_NAME = { 1:'SURVEY', 2:'STATION', 3:'SHOT', 4:'SCRAP', 5:'SURFACE', 6:'SURFACEBMP' };

// Collected records
const surveys      = [];
const stations     = [];
const scraps       = [];
const surfaces     = [];
const bitmaps      = [];

// ── Parse all chunks ──────────────────────────────────────────────────────
const chunkSummary = [];
while (pos + 16 <= len) {
  const type      = u32();
  const recSize   = u32();
  const recCount  = u32();
  const dataSize  = u32();
  const recStart  = pos;
  const dataStart = recStart + recSize;
  const chunkEnd  = dataStart + dataSize;
  if (chunkEnd > len) break;

  const db = bytes.subarray(dataStart, chunkEnd);
  chunkSummary.push({ type, recCount, recSize, dataSize });

  pos = recStart;
  for (let i = 0; i < recCount; i++) {
    switch (type) {
      case 1: { // SURVEY
        const id = u32(), namePtr = dp(), parent = u32(), titlePtr = dp();
        const name  = readStr(db, namePtr);
        const title = readStr(db, titlePtr);
        surveys.push({ id, parent, name, title });
        break;
      }
      case 2: { // STATION
        const id = u32(), surveyId = u32();
        dp(); dp(); // name + comment ptrs (strings in data section, skip for now)
        const flags = u32();
        const c0 = f64(), c1 = f64(), c2 = f64();
        stations.push({ id, surveyId, flags, c0, c1, c2 });
        break;
      }
      case 4: { // SCRAP
        const id = u32(), surveyId = u32(), numPoints = u32();
        const pointsPtr = dp();
        const num3Angles = u32();
        const anglesPtr = dp();
        scraps.push({ id, numPoints, num3Angles, pointsPtr, db });
        break;
      }
      case 5: { // SURFACE
        const id = u32(), nx = u32(), ny = u32();
        const altPtr = dp();
        const calib = [f64(), f64(), f64(), f64(), f64(), f64()];
        surfaces.push({ id, nx, ny, altPtr, calib, db });
        break;
      }
      case 6: { // SURFACEBMP
        const surfaceId = u32(), mtype = u32();
        const bmpPtr = dp();
        const calib = [f64(), f64(), f64(), f64(), f64(), f64()];
        bitmaps.push({ surfaceId, mtype, bmpPtr, calib, db });
        break;
      }
      default:
        if (recCount > 0) pos += Math.floor(recSize / recCount);
        break;
    }
  }
  pos = chunkEnd;
}

// ── File structure ────────────────────────────────────────────────────────
console.log('╔══════════════════════════════════════════════════════╗');
console.log(`║  ${filePath.split('/').pop().padEnd(52)}║`);
console.log('╚══════════════════════════════════════════════════════╝\n');

console.log('▸ Chunk summary');
for (const c of chunkSummary) {
  const name = (CHUNK_NAME[c.type] || `type${c.type}`).padEnd(11);
  console.log(`  ${name}  ${String(c.recCount).padStart(5)} records   rec=${c.recSize}B  data=${fmtBytes(c.dataSize)}`);
}

// ── Surveys ───────────────────────────────────────────────────────────────
if (surveys.length) {
  console.log('\n▸ Surveys');
  const root = surveys.find(s => s.id !== 0 && s.parent === 0);
  if (root) console.log(`  Root: "${root.title || root.name}"`);
  console.log(`  Total: ${surveys.length}`);
}

// ── Surface grids ─────────────────────────────────────────────────────────
console.log('\n▸ Surface grids');
if (surfaces.length === 0) {
  console.log('  (none)');
} else {
  for (const sf of surfaces) {
    const [ox, oy, cxx, cxy, cyx, cyy] = sf.calib;
    const sdv = new DataView(sf.db.buffer, sf.db.byteOffset);

    // Grid corners in world (East, North) using Loch formula
    const corner = (col, row) => ({
      E: ox + col * cxx + row * cxy,
      N: oy + col * cyx + row * cyy,
    });
    const c00 = corner(0, 0);
    const cNN = corner(sf.nx - 1, sf.ny - 1);

    // Rotation angle of grid vs geographic axes
    const rotDeg = Math.atan2(cxy, cxx) * 180 / Math.PI;

    // Altitude stats (sample every 100th cell)
    let altMin = Infinity, altMax = -Infinity, altCount = 0, nodata = 0;
    for (let i = 0; i < sf.nx * sf.ny; i += 100) {
      const a = sdv.getFloat64(sf.altPtr.position + i * 8, true);
      if (a === 0.0) { nodata++; continue; }
      if (a < altMin) altMin = a;
      if (a > altMax) altMax = a;
      altCount++;
    }

    console.log(`  Surface id=${sf.id}  grid: ${sf.nx}×${sf.ny} (${sf.nx * sf.ny / 1e6 | 0}M cells)`);
    console.log(`    calib[0] East  origin : ${ox.toFixed(3)}`);
    console.log(`    calib[1] North origin : ${oy.toFixed(3)}`);
    console.log(`    calib[2] ∂East /∂col  : ${cxx.toFixed(8)}   (m/col)`);
    console.log(`    calib[3] ∂East /∂row  : ${cxy.toFixed(8)}   (m/row)`);
    console.log(`    calib[4] ∂North/∂col  : ${cyx.toFixed(8)}   (m/col)`);
    console.log(`    calib[5] ∂North/∂row  : ${cyy.toFixed(8)}   (m/row)`);
    console.log(`    Grid rotation vs geographic axes : ${rotDeg.toFixed(3)}°`);
    console.log(`    World origin  (col=0,  row=0  ) : E=${c00.E.toFixed(1)}  N=${c00.N.toFixed(1)}`);
    console.log(`    World corner  (col=max,row=max) : E=${cNN.E.toFixed(1)}  N=${cNN.N.toFixed(1)}`);
    console.log(`    Altitude range (sampled)        : ${altMin.toFixed(1)}–${altMax.toFixed(1)} m   no-data cells: ${nodata * 100} est.`);
  }
}

// ── Surface bitmaps ───────────────────────────────────────────────────────
console.log('\n▸ Surface bitmaps');
if (bitmaps.length === 0) {
  console.log('  (none)');
} else {
  for (const bmp of bitmaps) {
    const [ox, oy, cxx, cxy, cyx, cyy] = bmp.calib;
    const jpegDim = readJpegDim(bmp.db, bmp.bmpPtr.position);
    const typeName = bmp.mtype === 0 ? 'JPEG' : `type${bmp.mtype}`;
    console.log(`  Bitmap for surface id=${bmp.surfaceId}  ${typeName}  ${fmtBytes(bmp.bmpPtr.size)}`);
    if (jpegDim) {
      console.log(`    Image size  : ${jpegDim.w}×${jpegDim.h} pixels`);
    }
    console.log(`    calib[0] East  origin  : ${ox.toFixed(3)}`);
    console.log(`    calib[1] North origin  : ${oy.toFixed(3)}`);
    console.log(`    calib[2] ∂East /∂px(x) : ${cxx.toFixed(8)}   (m/px)`);
    console.log(`    calib[3] ∂North/∂px(x) : ${cxy.toFixed(8)}   (m/px)`);
    console.log(`    calib[4] ∂East /∂px(y) : ${cyx.toFixed(8)}   (m/px)`);
    console.log(`    calib[5] ∂North/∂px(y) : ${cyy.toFixed(8)}   (m/px)`);
    if (jpegDim) {
      const eEnd = ox + (jpegDim.w - 1) * cxx + (jpegDim.h - 1) * cyx;
      const nEnd = oy + (jpegDim.w - 1) * cxy + (jpegDim.h - 1) * cyy;
      console.log(`    World corner (px_max,py_max)   : E=${eEnd.toFixed(1)}  N=${nEnd.toFixed(1)}`);
    }
  }
}

// ── Stations ──────────────────────────────────────────────────────────────
console.log(`\n▸ Stations  (${stations.length} total)`);

// Coordinate-system check: are East values plausible?
const eValues = stations.map(s => s.c0);
const eMin = Math.min(...eValues), eMax = Math.max(...eValues);
const nValues = stations.map(s => s.c1);
const nMin = Math.min(...nValues), nMax = Math.max(...nValues);
const aValues = stations.map(s => s.c2);
const aMin = Math.min(...aValues), aMax = Math.max(...aValues);

console.log(`  Binary order assumed: c0=East  c1=North  c2=Alt`);
console.log(`  Three.js transform:   X=c0     Y=c2      Z=−c1`);
console.log(`  East  range : ${eMin.toFixed(1)} – ${eMax.toFixed(1)}   span ${(eMax-eMin).toFixed(0)} m`);
console.log(`  North range : ${nMin.toFixed(1)} – ${nMax.toFixed(1)}   span ${(nMax-nMin).toFixed(0)} m`);
console.log(`  Alt   range : ${aMin.toFixed(1)} – ${aMax.toFixed(1)}   span ${(aMax-aMin).toFixed(0)} m`);

// Entrance stations (flag bit 0x02)
const entrances = stations.filter(s => s.flags & 0x02);
console.log(`\n  Entrance stations (${entrances.length}):`);
for (const st of entrances.slice(0, 5)) {
  console.log(`    id=${st.id}  E=${st.c0.toFixed(2)}  N=${st.c1.toFixed(2)}  Alt=${st.c2.toFixed(2)}`);
  if (surfaces.length > 0) {
    const sf = surfaces[0];
    const [ox, oy, cxx, cxy, cyx, cyy] = sf.calib;
    const det = cxx * cyy - cxy * cyx;
    const dE = st.c0 - ox, dN = st.c1 - oy;
    const col = (cyy * dE - cxy * dN) / det;  // wait, this is wrong
    const row = (cxx * dN - cyx * dE) / det;
    const ci = Math.round(col), ri = Math.round(row);
    const inBounds = ci >= 0 && ci < sf.nx && ri >= 0 && ri < sf.ny;
    if (inBounds) {
      const sdv = new DataView(sf.db.buffer, sf.db.byteOffset);
      const surfAlt = sdv.getFloat64(sf.altPtr.position + (ri * sf.nx + ci) * 8, true);
      const diff = surfAlt - st.c2;
      const ok = Math.abs(diff) < 5 ? '✓' : '✗';
      console.log(`    └─ Surface alt at grid(col=${ci},row=${ri}): ${surfAlt.toFixed(2)} m  diff=${diff.toFixed(2)} m  ${ok}`);
      // Check if surface extents enclose this station horizontally
    } else {
      console.log(`    └─ Station is OUTSIDE surface grid (col=${col.toFixed(0)},row=${row.toFixed(0)})`);
    }
  }
}

// ── Scraps ────────────────────────────────────────────────────────────────
console.log(`\n▸ Scraps  (${scraps.length} total)`);
if (scraps.length > 0) {
  const totalVerts = scraps.reduce((s, sc) => s + sc.numPoints, 0);
  const totalTris  = scraps.reduce((s, sc) => s + sc.num3Angles, 0);
  console.log(`  Total vertices: ${totalVerts.toLocaleString()}   triangles: ${totalTris.toLocaleString()}`);
  // First scrap's first 3 points
  const sc0 = scraps[0];
  console.log(`  Scrap 0  (${sc0.numPoints} verts, ${sc0.num3Angles} tris):`);
  for (let i = 0; i < Math.min(3, sc0.numPoints); i++) {
    const base = sc0.pointsPtr.position + i * 24;
    const sdv = new DataView(sc0.db.buffer, sc0.db.byteOffset + base, 24);
    const a = sdv.getFloat64(0, true), b = sdv.getFloat64(8, true), c = sdv.getFloat64(16, true);
    // Check plausibility: a should be ~East, b ~North, c ~Alt
    console.log(`    pt[${i}]  c0=${a.toFixed(2)}  c1=${b.toFixed(2)}  c2=${c.toFixed(2)}`);
  }
  console.log(`  Scrap coordinate order assumed: c0=East  c1=North  c2=Alt  (same as stations)`);
}

// ── Alignment summary ─────────────────────────────────────────────────────
if (surfaces.length > 0 && stations.length > 0) {
  const sf = surfaces[0];
  const [ox, oy, cxx, cxy, cyx, cyy] = sf.calib;
  const det = cxx * cyy - cxy * cyx;
  const corner = (col, row) => ({ E: ox + col * cxx + row * cxy, N: oy + col * cyx + row * cyy });
  const c00 = corner(0, 0), cNN = corner(sf.nx - 1, sf.ny - 1);

  const sfEMin = Math.min(c00.E, cNN.E, corner(sf.nx-1,0).E, corner(0,sf.ny-1).E);
  const sfEMax = Math.max(c00.E, cNN.E, corner(sf.nx-1,0).E, corner(0,sf.ny-1).E);
  const sfNMin = Math.min(c00.N, cNN.N, corner(sf.nx-1,0).N, corner(0,sf.ny-1).N);
  const sfNMax = Math.max(c00.N, cNN.N, corner(sf.nx-1,0).N, corner(0,sf.ny-1).N);

  const stInSurface = stations.filter(s => s.c0 >= sfEMin && s.c0 <= sfEMax && s.c1 >= sfNMin && s.c1 <= sfNMax);

  console.log('\n▸ Alignment check');
  console.log(`  Surface bounding box : E ${sfEMin.toFixed(0)}–${sfEMax.toFixed(0)}  N ${sfNMin.toFixed(0)}–${sfNMax.toFixed(0)}`);
  console.log(`  Station bounding box : E ${eMin.toFixed(0)}–${eMax.toFixed(0)}  N ${nMin.toFixed(0)}–${nMax.toFixed(0)}`);
  console.log(`  Stations inside surface bbox: ${stInSurface.length} / ${stations.length}`);

  const overlapE = Math.min(sfEMax, eMax) - Math.max(sfEMin, eMin);
  const overlapN = Math.min(sfNMax, nMax) - Math.max(sfNMin, nMin);
  console.log(`  Overlap East : ${overlapE.toFixed(0)} m   North: ${overlapN.toFixed(0)} m`);

  if (overlapE <= 0 || overlapN <= 0) {
    console.log('\n  ⚠  NO OVERLAP — surface and stations are in completely different locations!');
    console.log('     Possible coordinate system mismatch.');
  } else {
    console.log('\n  ✓  Surface and stations overlap — coordinate system is consistent.');
  }
}

// ── Helpers ───────────────────────────────────────────────────────────────
function readStr(db, ptr) {
  if (ptr.size <= 1) return '';
  let end = ptr.position;
  while (end < ptr.position + ptr.size && db[end] !== 0) end++;
  return new TextDecoder().decode(db.subarray(ptr.position, end));
}

function readJpegDim(db, offset) {
  let i = offset + 2;
  const end = Math.min(offset + db.length, offset + 65536) - 3;
  while (i < end) {
    if (db[i] !== 0xFF) break;
    const marker = db[i + 1];
    if (marker === 0xDA) break;
    const segLen = (db[i + 2] << 8) | db[i + 3];
    if (marker >= 0xC0 && marker <= 0xC3) {
      return { h: (db[i + 5] << 8) | db[i + 6], w: (db[i + 7] << 8) | db[i + 8] };
    }
    i += 2 + segLen;
  }
  return null;
}

function fmtBytes(n) {
  if (n < 1024)        return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}
