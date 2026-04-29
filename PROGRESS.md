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

## 2026-04-29 — Phase 4: Polish Renderer

Implemented depth colorization, layer toggles, scale bar, and station hover labels.

**Depth colorization** (`centerline.js`):
- `buildCenterline(legs, entranceY)` now accepts the entrance elevation (computed in `main.js` from entrance-flagged stations, falling back to max Y).
- Computes `t = (entranceY − y) / depthRange` per vertex; maps to HSL hue `t × 240°` — red at entrance (t=0), blue at deepest (t=1), matching PLAN.md spec.
- Surface legs are split into their own `LineSegments` named `'surface'` (60% opacity, vertex-colored); splays keep their grey 40%-opacity material; survey legs get `vertexColors: true`.

**Layer toggles** (`controls/ui.js` — new file):
- DOM toolbar (top-left) with one checkbox per layer: Survey, Splays, Surface, Stations.
- Each toggle drives `object.visible` on the named Three.js child; missing layers (e.g. no surface legs in Maulwurfstunnel) are silently skipped.

**Scale bar** (`controls/ui.js`):
- Computes `unitsPerPixel = 2 × dist × tan(fov/2) / windowHeight` where `dist` = camera-to-target distance.
- Picks a nice round bar width (powers of 10 × 1/2/5) that fits within ~100 px; updates on `controls.change` and `resize`.
- Positioned bottom-left to avoid conflict with the info bar at bottom-center.

**Station hover tooltip** (`controls/ui.js`):
- `THREE.Raycaster` against all `Points` objects that carry `userData.stations` (array of `{name, depth}`).
- Raycasting threshold is dynamic: `6 × unitsPerPixel` so the hit area stays ~6 screen pixels regardless of zoom.
- Tooltip shows station name and depth below entrance in metres.

**`stations.js`**: `buildStations(stations, entranceY)` now stores `userData.stations = [{name, depth}]` per-index on each Points object for raycasting lookup.

**`main.js`**: computes `entranceY`; passes to both builders; calls `createUI` after `setBoundingBox` so scale bar initialises with the correct camera distance.

Build: 544 kB; all 14 parser tests pass.

## 2026-04-29 — Phase 6: postMessage API

Implemented the full host↔viewer communication contract (skipping Phase 5 to get a usable prototype faster).

**Inbound messages** (host → viewer):
- `load-file { name, data: ArrayBuffer }` — parses + renders a `.3d` file; replaces any currently loaded survey
- `set-view 'plan' | 'elevation' | 'reset'` — camera shortcuts exposed programmatically
- `highlight-station name` — places a 12 px yellow dot at the named station

**Outbound messages** (viewer → host):
- `ready` — emitted after a file loads successfully
- `load-error { message }` — emitted on parse failure
- `station-clicked { name, x, y, z, depth }` — emitted when the user clicks on a station

**Key implementation decisions:**
- `ui.js` refactored from a one-shot call to `createUI()` returning `{ update(centerline, stations) }`. Tooltip and scale bar use a `getStations()` closure so they always reference the current objects without being re-created on reload. Only layer toggles are rebuilt (via `toolbar.innerHTML = ''`) since they hold hard references to Three.js objects.
- `stations.js` now stores `{ name, depth, x, y, z }` per station in `userData.stations` so click handler can include world coords in the outbound message without a second lookup.
- `camera.js` gained `setView(name)` that operates on the stored bounding box — same logic as the keyboard handler but callable from code.
- Dev auto-load (Riesending.3d) is gated on `import.meta.env.DEV && window.self === window.top` so the iframe in the demo page waits for `load-file` instead of auto-loading.
- `clearScene()` disposes geometry and removes objects from the scene on each reload to avoid leaks on repeated loads.

**Demo page** (`public/demo.html`): served by both Vite dev server (`/demo.html`) and `npm run preview`. Has a file picker, fixture quick-load, view buttons, station highlight input, and a colour-coded event log (→ sent / ← received).

Build: 545 kB; all 14 parser tests pass.
