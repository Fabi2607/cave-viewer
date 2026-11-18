#!/usr/bin/env node
/**
 * Extract stations matching a regex from a Survex .3d file and write a new .3d file.
 *
 * Usage:
 *   node scripts/3d-extract.mjs <input.3d> <regex> [-o <output.3d>] [options]
 *
 * Options:
 *   -o, --output <file>   Output path (default: <input>.extract.3d)
 *   -i, --ignore-case     Case-insensitive regex match
 *       --no-legs         Emit only stations, drop connecting legs
 *   -v, --verbose         Print which stations matched
 *   -h, --help            Show this help
 *
 * The regex is matched against each station's full label (e.g. "cave.passage.12").
 * Legs are kept when BOTH of their endpoints coincide with a matched station, so the
 * extracted fragment stays internally connected. The output is always a v8 .3d file.
 *
 * Note: per-leg survey labels and cross-section (LRUD) data are not carried over;
 * station labels, flags, coordinates and leg geometry are preserved.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { argv, exit } from 'node:process';
import { parseSurvex3d } from '../src/parsers/survex3d.js';

// ── CLI parsing ─────────────────────────────────────────────────────────────

function parseArgs(args) {
  const opts = { ignoreCase: false, legs: true, verbose: false, output: null };
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    switch (a) {
      case '-h': case '--help': return { help: true };
      case '-i': case '--ignore-case': opts.ignoreCase = true; break;
      case '--no-legs': opts.legs = false; break;
      case '-v': case '--verbose': opts.verbose = true; break;
      case '-o': case '--output': opts.output = args[++i]; break;
      default:
        if (a.startsWith('-')) { console.error(`Unknown option: ${a}`); exit(2); }
        positional.push(a);
    }
  }
  opts.input = positional[0];
  opts.pattern = positional[1];
  return opts;
}

const HELP = `Extract stations matching a regex from a Survex .3d file into a new .3d file.

Usage:
  node scripts/3d-extract.mjs <input.3d> <regex> [-o <output.3d>] [options]

Options:
  -o, --output <file>   Output path (default: <input>.extract.3d)
  -i, --ignore-case     Case-insensitive regex match
      --no-legs         Emit only stations, drop connecting legs
  -v, --verbose         List matched station labels
  -h, --help            Show this help

Example:
  node scripts/3d-extract.mjs cave.3d '^maulwurf\\.seitengang' -o seitengang.3d`;

const opts = parseArgs(argv.slice(2));
if (opts.help || !opts.input || opts.pattern === undefined) {
  console.log(HELP);
  exit(opts.help ? 0 : 2);
}

let regex;
try {
  regex = new RegExp(opts.pattern, opts.ignoreCase ? 'i' : '');
} catch (e) {
  console.error(`Invalid regex: ${e.message}`);
  exit(2);
}

// ── Parse input ───────────────────────────────────────────────────────────────

const raw = readFileSync(opts.input);
const arrayBuffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);

let parsed;
try {
  parsed = parseSurvex3d(arrayBuffer);
} catch (e) {
  console.error(`Failed to parse ${opts.input}: ${e.message}`);
  exit(1);
}

const { stations, legs, metadata } = parsed;

// Three.js coords (m) → original Survex coords (integer cm).
//   threeX = survexX/100, threeY = survexZ/100, threeZ = -survexY/100
const toSurvex = (s) => ({
  x: Math.round(s.x * 100),
  y: Math.round(-s.z * 100),
  z: Math.round(s.y * 100),
});

// ── Filter ──────────────────────────────────────────────────────────────────

const kept = [];                 // { label, x, y, z, flags } in Survex cm
const keptCoords = new Set();    // "x,y,z" of kept stations, for leg endpoint matching
for (const [label, s] of stations) {
  if (!regex.test(label)) continue;
  const sv = toSurvex(s);
  kept.push({ label, ...sv, flags: s.flags });
  keptCoords.add(`${sv.x},${sv.y},${sv.z}`);
  if (opts.verbose) console.error(`  match: ${label}`);
}

if (kept.length === 0) {
  console.error(`No stations matched /${opts.pattern}/${opts.ignoreCase ? 'i' : ''}.`);
  exit(1);
}

const keptLegs = [];
if (opts.legs) {
  for (const leg of legs) {
    const from = toSurvex({ x: leg.fromX, y: leg.fromY, z: leg.fromZ });
    const to   = toSurvex({ x: leg.toX,   y: leg.toY,   z: leg.toZ });
    if (keptCoords.has(`${from.x},${from.y},${from.z}`) &&
        keptCoords.has(`${to.x},${to.y},${to.z}`)) {
      keptLegs.push({ from, to, flags: leg.flags & 0x07 });
    }
  }
}

// ── Encode a v8 .3d file ──────────────────────────────────────────────────────

const ITEM_MOVE = 0x0f;
const STYLE_NORMAL = 0x00;
const LEG_REUSE_LABEL = 0x20;

const out = [];
const pushByte = (b) => out.push(b & 0xff);
const pushStr = (str) => { for (const b of Buffer.from(str, 'utf8')) out.push(b); };
const pushInt32 = (n) => {
  out.push(n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >> 24) & 0xff);
};
const pushUint32 = (n) => {
  out.push(n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff);
};

// Header
pushStr('Survex 3D Image File\n');
pushStr('v8\n');
pushStr(metadata.title || '');
pushByte(0);
pushStr(metadata.coordSys || '');
pushByte(0);
pushStr((metadata.separator || '.')[0]);
pushByte(0x0a);
pushStr(`@${metadata.timestamp ?? Math.floor(Date.now() / 1000)}\n`);
pushByte(metadata.hasExtendedElevation ? 0x80 : 0x00);   // file flags

// Label delta encoding (matches survex3d.js readLabelDelta).
let prevLabel = '';
function pushLabelDelta(label) {
  let common = 0;
  const max = Math.min(prevLabel.length, label.length);
  while (common < max && prevLabel[common] === label[common]) common++;
  const del = prevLabel.length - common;
  const add = label.length - common;
  if (del < 16 && add < 16 && ((del << 4) | add) !== 0) {
    pushByte((del << 4) | add);
  } else {
    pushByte(0);
    if (del < 255) pushByte(del); else { pushByte(255); pushUint32(del); }
    if (add < 255) pushByte(add); else { pushByte(255); pushUint32(add); }
  }
  pushStr(label.slice(common));
  prevLabel = label;
}

// Item stream: start in NORMAL style.
pushByte(STYLE_NORMAL);

// LABEL items.
for (const st of kept) {
  pushByte(0x80 | (st.flags & 0x7f));
  pushLabelDelta(st.label);
  pushInt32(st.x); pushInt32(st.y); pushInt32(st.z);
}

// LINE items (MOVE to the start, then a label-reusing LINE to the end).
for (const leg of keptLegs) {
  pushByte(ITEM_MOVE);
  pushInt32(leg.from.x); pushInt32(leg.from.y); pushInt32(leg.from.z);
  pushByte(0x40 | LEG_REUSE_LABEL | (leg.flags & 0x3f));
  pushInt32(leg.to.x); pushInt32(leg.to.y); pushInt32(leg.to.z);
}

// Terminator: a second NORMAL-style byte ends the data stream.
pushByte(STYLE_NORMAL);

// ── Write ─────────────────────────────────────────────────────────────────────

const outPath = opts.output || opts.input.replace(/\.3d$/i, '') + '.extract.3d';
writeFileSync(outPath, Buffer.from(out));

console.error(
  `Wrote ${outPath}: ${kept.length} station(s)` +
  (opts.legs ? `, ${keptLegs.length} leg(s)` : ', legs omitted') +
  ` (from ${stations.size} stations, ${legs.length} legs).`
);
