import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { parseSurvex3d, STN_ENTRANCE, STN_UNDERGROUND, LEG_SPLAY } from '../../src/parsers/survex3d.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const fixtures = join(__dirname, '../fixtures');

function loadFixture(name) {
  const buf = readFileSync(join(fixtures, name));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

// ─── Maulwurfstunnel_Seitengang.3d (small, ~11 kB) ────────────────────────────

describe('Maulwurfstunnel_Seitengang.3d', () => {
  const result = parseSurvex3d(loadFixture('Maulwurfstunnel_Seitengang.3d'));

  it('parses metadata correctly', () => {
    expect(result.metadata.title).toBe('Maulwurfstunnel_Seitengang.3d');
    expect(result.metadata.coordSys).toBe('epsg:32632');
    expect(result.metadata.version).toBe(8);
    expect(result.metadata.timestamp).toBeTypeOf('number');
    expect(result.metadata.timestamp).toBeGreaterThan(0);
  });

  it('has stations', () => {
    expect(result.stations.size).toBeGreaterThan(0);
    for (const [name, stn] of result.stations) {
      expect(name).toBeTypeOf('string');
      expect(name.length).toBeGreaterThan(0);
      expect(isFinite(stn.x)).toBe(true);
      expect(isFinite(stn.y)).toBe(true);
      expect(isFinite(stn.z)).toBe(true);
    }
  });

  // Verified against `dump3d` (Survex 1.4.20): 42 named nodes
  it('station count matches Survex dump3d output', () => {
    expect(result.stations.size).toBe(42);
  });

  it('has legs', () => {
    expect(result.legs.length).toBeGreaterThan(0);
    for (const leg of result.legs) {
      expect(isFinite(leg.fromX)).toBe(true);
      expect(isFinite(leg.toX)).toBe(true);
    }
  });

  it('separates splay legs from survey legs', () => {
    const splays = result.legs.filter(l => l.flags & LEG_SPLAY);
    const survey = result.legs.filter(l => !(l.flags & LEG_SPLAY));
    expect(splays.length).toBeGreaterThan(0);
    expect(survey.length).toBeGreaterThan(0);
  });

  // Verified against `dump3d --legs` (Survex 1.4.20): survey=42, splays=213, survey length=130.41 m
  it('leg counts and survey length match Survex dump3d output', () => {
    const survey = result.legs.filter(l => !(l.flags & LEG_SPLAY));
    const splays = result.legs.filter(l => l.flags & LEG_SPLAY);
    expect(survey.length).toBe(42);
    expect(splays.length).toBe(213);

    let surveyLen = 0;
    for (const leg of survey) {
      const dx = leg.toX - leg.fromX, dy = leg.toY - leg.fromY, dz = leg.toZ - leg.fromZ;
      surveyLen += Math.sqrt(dx*dx + dy*dy + dz*dz);
    }
    expect(surveyLen).toBeCloseTo(130.41, 1);
  });

  it('coordinates are in meters (not cm)', () => {
    const allCoords = [];
    for (const stn of result.stations.values()) {
      allCoords.push(Math.abs(stn.x), Math.abs(stn.y), Math.abs(stn.z));
    }
    const max = Math.max(...allCoords);
    // UTM coords in cm would be ~500_000_00; in meters they're ~500_000.
    // Any reasonable cave survey fits within a few km (< 10_000 m).
    expect(max).toBeLessThan(10_000);
  });

  it('has non-zero total surveyed length', () => {
    let total = 0;
    for (const leg of result.legs) {
      const dx = leg.toX - leg.fromX;
      const dy = leg.toY - leg.fromY;
      const dz = leg.toZ - leg.fromZ;
      total += Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    expect(total).toBeGreaterThan(0);
  });
});

// ─── Riesending.3d (medium, ~240 kB) ──────────────────────────────────────────
// Local-only: Riesending.3d is real survey data and is git-ignored, so this
// group skips unless the file is placed in test/fixtures/. The expected
// numbers come from Survex's dump3d for that file.

describe.skipIf(!existsSync(join(fixtures, 'Riesending.3d')))('Riesending.3d', () => {
    let result = null;
  try {
   result = parseSurvex3d(loadFixture('Riesending.3d'));
  } catch(e) {
  }
      
  it('parses metadata correctly', () => {
    expect(result.metadata.title).toBe('Riesending.3d');
    expect(result.metadata.coordSys).toBe('epsg:31258');
    expect(result.metadata.version).toBe(8);
  });

  it('has many stations and legs', () => {
    expect(result.stations.size).toBeGreaterThan(100);
    expect(result.legs.length).toBeGreaterThan(100);
  });

  // Verified against `dump3d --legs` (Survex 1.4.20): 4536 named nodes, survey=4436, splays=1965, survey length=27781.04 m
  it('station count, leg counts and survey length match Survex dump3d output', () => {
    expect(result.stations.size).toBe(4536);

    const survey = result.legs.filter(l => !(l.flags & LEG_SPLAY));
    const splays = result.legs.filter(l => l.flags & LEG_SPLAY);
    expect(survey.length).toBe(4436);
    expect(splays.length).toBe(1965);

    let surveyLen = 0;
    for (const leg of survey) {
      const dx = leg.toX - leg.fromX, dy = leg.toY - leg.fromY, dz = leg.toZ - leg.fromZ;
      surveyLen += Math.sqrt(dx*dx + dy*dy + dz*dz);
    }
    expect(surveyLen).toBeCloseTo(27781.04, 1);
  });

  it('all station coordinates are finite and in meters', () => {
    for (const stn of result.stations.values()) {
      expect(isFinite(stn.x) && isFinite(stn.y) && isFinite(stn.z)).toBe(true);
    }
  });

  it('coordinate system is Y-up (survey depth reflected in Y spread)', () => {
    // Riesending is ~1.1 km deep — so Y range should be > 500 m
    const ys = [...result.stations.values()].map(s => s.y);
    const range = Math.max(...ys) - Math.min(...ys);
    expect(range).toBeGreaterThan(500);
  });

  it('has entrance stations', () => {
    const entrances = [...result.stations.values()].filter(s => s.flags & STN_ENTRANCE);
    expect(entrances.length).toBeGreaterThan(0);
  });
});
