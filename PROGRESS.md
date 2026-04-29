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

## 2026-04-29 — Phase 2: Survex `.3d` Parser (verification)

Ran `dump3d` (Survex 1.4.20) against both fixture files to get authoritative counts, then added exact-value assertions to the test suite.

| Fixture | Named stations | Survey legs | Splays | Survey length |
|---|---|---|---|---|
| Maulwurfstunnel | 42 | 42 | 213 | 130.41 m |
| Riesending | 4 536 | 4 436 | 1 965 | 27 781.04 m |

Parser output matches `dump3d` to within floating-point rounding. All 14 tests pass.

## 2026-04-29 — Phase 3: Basic Renderer (Centerline + Camera)

Implemented the core rendering pipeline and replaced the spinning-cube smoke test.

- `src/renderer/scene.js`: creates `WebGLRenderer`, `Scene`, ambient + directional lights, resize handler.
- `src/renderer/centerline.js`: builds `THREE.BufferGeometry` from pre-flattened leg coords; survey legs and splays are separate `LineSegments` objects with distinct materials (splays at 40% opacity).
- `src/renderer/stations.js`: renders all stations as a `Points` cloud; entrance-flagged stations get a distinct green `PointsMaterial`.
- `src/controls/camera.js`: `OrbitControls` with damping; `fitToBox()` auto-fits camera to survey bounding box on load; `P` → plan view (camera above, Z-up), `E` → elevation view, `R` → reset to initial fit. `camera.near`/`far` set from bounding box size to avoid clipping on large surveys.
- `src/main.js`: loads `Riesending.3d` via `fetch('/fixtures/Riesending.3d')` for development; info bar shows survey title, station count, and leg count.
- `index.html`: added `<canvas>`, `#info` overlay, and keyboard hint legend.
- `vite.config.js`: conditional `publicDir` — `'public'` in dev (serves fixtures symlink), `false` in build (keeps dist clean).
- `public/fixtures → test/fixtures`: symlink so the dev server exposes fixture files without bundling them.

**Decision:** Legs store absolute world coords (decided in Phase 2), so `buildCenterline` can build `Float32BufferAttribute` directly without any secondary lookup — no intermediate arrays.

Build: 539 kB (unchanged); all 14 parser tests pass.
