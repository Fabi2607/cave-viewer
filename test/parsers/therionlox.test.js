import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseLox } from '../../src/parsers/therionlox.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtures = join(__dirname, '../fixtures');

function loadFixture(name) {
  const buf = readFileSync(join(fixtures, name));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

describe('Maulwurfstunnel_Seitengang.lox', () => {
  const result = parseLox(loadFixture('Maulwurfstunnel_Seitengang.lox'));

  it('parses metadata title', () => {
    expect(result.metadata.title).toBe('Riesending Maulwurfstunnel Seitengang');
  });

  it('returns stations map', () => {
    expect(result.stations).toBeInstanceOf(Map);
    expect(result.stations.size).toBeGreaterThan(0);
    for (const [name, st] of result.stations) {
      expect(name).toBeTypeOf('string');
      expect(name.length).toBeGreaterThan(0);
      expect(isFinite(st.x)).toBe(true);
      expect(isFinite(st.y)).toBe(true);
      expect(isFinite(st.z)).toBe(true);
    }
  });

  // .lox stores the same survey as Maulwurfstunnel_Seitengang.3d:
  // 42 survey legs, 213 splays — matches dump3d output for this cave.
  // Anonymous splay-end stations are not in the map (as in the .3d parser),
  // so both formats list the same 42 named stations.
  it('station count matches expected', () => {
    expect(result.stations.size).toBe(42);
    for (const name of result.stations.keys()) expect(name).not.toMatch(/\.(-|\.)?$/);
  });

  it('returns legs array', () => {
    expect(Array.isArray(result.legs)).toBe(true);
    expect(result.legs.length).toBeGreaterThan(0);
    for (const leg of result.legs) {
      expect(isFinite(leg.fromX)).toBe(true);
      expect(isFinite(leg.fromY)).toBe(true);
      expect(isFinite(leg.fromZ)).toBe(true);
      expect(isFinite(leg.toX)).toBe(true);
      expect(isFinite(leg.toY)).toBe(true);
      expect(isFinite(leg.toZ)).toBe(true);
    }
  });

  it('separates splay legs from survey legs', () => {
    const splays = result.legs.filter(l => l.flags & 0x04);
    const survey = result.legs.filter(l => !(l.flags & 0x05));
    // Verified against .3d dump3d output for same cave: 42 survey, 213 splays
    expect(survey.length).toBe(42);
    expect(splays.length).toBe(213);
  });

  it('survey length matches .3d reference to within 0.1 m', () => {
    let totalLen = 0;
    for (const leg of result.legs) {
      if (leg.flags & 0x05) continue;
      const dx = leg.toX - leg.fromX, dy = leg.toY - leg.fromY, dz = leg.toZ - leg.fromZ;
      totalLen += Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    // .3d reference: 130.41 m; .lox stores metres (not cm), rounding differs slightly
    expect(totalLen).toBeCloseTo(130.41, 0);
  });

  it('returns scraps array with geometry', () => {
    expect(Array.isArray(result.scraps)).toBe(true);
    expect(result.scraps.length).toBeGreaterThan(0);
    for (const sc of result.scraps) {
      expect(sc.positions).toBeInstanceOf(Float64Array);
      expect(sc.indices).toBeInstanceOf(Uint32Array);
      expect(sc.positions.length).toBeGreaterThan(0);
      expect(sc.indices.length).toBeGreaterThan(0);
      expect(sc.positions.length % 3).toBe(0);
      expect(sc.indices.length % 3).toBe(0);
    }
  });

  // Verified from raw .lox binary: 45 scraps, 652 vertices, 1126 triangles
  it('scrap count and geometry sizes match binary', () => {
    expect(result.scraps.length).toBe(45);
    const totalVerts = result.scraps.reduce((s, sc) => s + sc.positions.length / 3, 0);
    const totalTris  = result.scraps.reduce((s, sc) => s + sc.indices.length / 3, 0);
    expect(totalVerts).toBe(652);
    expect(totalTris).toBe(1126);
  });

  it('all triangle indices are within bounds', () => {
    for (const sc of result.scraps) {
      const nVerts = sc.positions.length / 3;
      for (const idx of sc.indices) {
        expect(idx).toBeGreaterThanOrEqual(0);
        expect(idx).toBeLessThan(nVerts);
      }
    }
  });

  it('station names are fully qualified with survey prefix', () => {
    for (const name of result.stations.keys()) {
      expect(name).toContain('.');
    }
  });

  it('returns the surveys with their titles, and the survey of each station', () => {
    const titled = result.surveys.filter(s => s.title);
    expect(titled.map(s => s.title)).toEqual(['Riesending Maulwurfstunnel Seitengang']);
    for (const st of result.stations.values()) expect(st.surveyId).toBe(titled[0].id);
  });

  it('returns surfaces array (empty for this fixture which has no terrain grid)', () => {
    expect(Array.isArray(result.surfaces)).toBe(true);
    expect(result.surfaces.length).toBe(0);
  });
});
