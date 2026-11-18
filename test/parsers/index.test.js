import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseCaveFile, recenter } from '../../src/parsers/index.js';
import { parseLox } from '../../src/parsers/therionlox.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtures = join(__dirname, '../fixtures');

function load(name) {
  const buf = readFileSync(join(fixtures, name));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}
const text = (s) => new TextEncoder().encode(s).buffer;

describe('parseCaveFile', () => {
  it('opens .3d and .lox fixtures', () => {
    expect(parseCaveFile('a.3d', load('Maulwurfstunnel_Seitengang.3d')).stations.size).toBeGreaterThan(0);
    expect(parseCaveFile('a.lox', load('Maulwurfstunnel_Seitengang.lox')).stations.size).toBeGreaterThan(0);
  });

  it('recognises a Survex file by its content, whatever the name', () => {
    const d = parseCaveFile('renamed.lox', load('Maulwurfstunnel_Seitengang.3d'));
    expect(d.stations.size).toBeGreaterThan(0);
  });

  it('rejects empty files', () => {
    expect(() => parseCaveFile('x.lox', new ArrayBuffer(0))).toThrow('The file is empty');
  });

  it('reports a non-Survex .3d as such', () => {
    expect(() => parseCaveFile('cave.3d', text('hello world, this is not a cave'))).toThrow('Not a Survex .3d file');
  });

  it('reports unknown file types', () => {
    expect(() => parseCaveFile('notes.txt', text('hello world, this is not a cave'))).toThrow('Unsupported file type');
  });
});

describe('parseLox validation', () => {
  it('rejects files that are not .lox', () => {
    expect(() => parseLox(text('hello world, this is not a cave'))).toThrow('Not a Therion .lox file');
    expect(() => parseLox(new ArrayBuffer(8))).toThrow('too short');
  });

  it('rejects a truncated .lox', () => {
    const full = load('Maulwurfstunnel_Seitengang.lox');
    expect(() => parseLox(full.slice(0, full.byteLength - 100))).toThrow('truncated or damaged');
  });

  it('rejects a chunk with a wrong record size', () => {
    const bad = load('Maulwurfstunnel_Seitengang.lox');
    new DataView(bad).setUint32(4, 23, true);   // survey chunk record bytes: 2 × 24 → 23
    expect(() => parseLox(bad)).toThrow('truncated or damaged');
  });
});

describe('recenter', () => {
  it('shifts horizontal coordinates to a rounded local origin and keeps altitude', () => {
    const st = { x: 425787.3, y: 1843, z: -284512.6, flags: 0 };
    const data = {
      stations: new Map([['a', { ...st }], ['b', { x: 425000, y: 900, z: -284000, flags: 0 }]]),
      legs: [{ fromX: 425787.3, fromY: 1843, fromZ: -284512.6, toX: 425000, toY: 900, toZ: -284000, flags: 0 }],
      scraps: [{ positions: new Float64Array([425787.3, 1843, -284512.6]), indices: new Uint32Array(0) }],
      surfaces: [{ originX: 420000, originY: 280000 }],
      surfaceBitmaps: [{ originX: 420000, originY: 280000 }],
    };
    recenter(data);
    expect(data.origin).toEqual({ e: 425400, n: 284300 });
    const a = data.stations.get('a');
    expect(data.origin.e + a.x).toBeCloseTo(st.x, 9);       // real coordinates recoverable
    expect(data.origin.n - a.z).toBeCloseTo(-st.z, 9);
    expect(a.y).toBe(1843);
    expect(data.legs[0].fromX).toBeCloseTo(a.x, 9);
    expect(data.legs[0].fromZ).toBeCloseTo(a.z, 9);
    const p = data.scraps[0].positions;
    expect(p).toBeInstanceOf(Float32Array);
    expect(p[0]).toBeCloseTo(a.x, 3);                         // mm precision after the shift
    expect(p[2]).toBeCloseTo(a.z, 3);
    expect(data.surfaces[0]).toEqual({ originX: -5400, originY: -4300 });
    expect(data.surfaceBitmaps[0]).toEqual({ originX: -5400, originY: -4300 });
  });
});
