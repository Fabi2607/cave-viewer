# Progress Log

## 2026-04-29 — Phase 1: Project Scaffold

Completed all Phase 1 tasks.

- Initialised npm package with `type: module`; installed `three`, `vite`, `vitest`
- `index.html`: full-screen canvas, no scrollbars, black background
- `vite.config.js`: single bundle via `rolldownOptions.output.codeSplitting: false`, assets inlined up to 100 kB, chunk size warning limit raised to 600 kB (Three.js alone is ~510 kB minified — expected)
- `src/main.js`: spinning blue cube smoke test using `MeshStandardMaterial` + `DirectionalLight`; resize handler included
- `.gitignore`: `node_modules/`, `dist/`
- `README.md`: dev/build/test instructions
- `npm run build` → clean, 509 kB bundle
- `npm test` → passes with `--passWithNoTests` (no tests expected until Phase 2)

**Decision:** Used `rolldownOptions` (Vite 8 / Rolldown) rather than legacy `rollupOptions.output.inlineDynamicImports` which was deprecated.

## 2026-04-29 — Phase 2: Survex `.3d` Parser

Implemented `src/parsers/survex3d.js` — full v8 format parser in plain JavaScript.

- Studied format from `https://survex.com/docs/3dformat.htm` and confirmed against hex dump of fixture files.
- Header: magic line → version line → metadata block (title\0coordSys\0separator terminated by \n) → timestamp line → file-flags byte.
- Item loop handles: STYLE/end-of-data sentinel (double 0x00), MOVE (0x0f), DATE variants (0x10–0x13), ERROR (0x1f), XSECT (0x30–0x33), LINE (0x40–0x7f with label-delta compression + REUSE_LABEL flag), LABEL (0x80–0xff).
- Label encoding: delta compression (delete D tail chars, append A new chars); extended form when leading byte is 0x00.
- Coordinate transform applied at parse time: Survex cm left-handed Z-up → Three.js m right-handed Y-up (`threeX=x/100, threeY=z/100, threeZ=-y/100`).
- Returns `{ stations: Map<name,{x,y,z,flags}>, legs: [{fromX…toZ, flags, style}], metadata }`.

Fixture files copied to `test/fixtures/`: `Maulwurfstunnel_Seitengang.3d` (11 kB) and `Riesending.3d` (240 kB).
11 unit tests — all pass. Verified counts against third file (not a fixture):
  - Maulwurfstunnel: 42 stations, 0.13 km, 1 ms
  - Riesending: 4 536 stations, 27.78 km, 8 ms
  - kanin_rombon: 15 019 stations, 105.18 km, 34 ms

**Decision:** `legs[]` stores absolute world coords (fromX/Y/Z, toX/Y/Z) rather than index pairs, so the renderer can build BufferGeometry directly without a second lookup pass.
