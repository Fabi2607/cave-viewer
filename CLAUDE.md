# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # dev server at http://localhost:5173 (auto-loads public/fixtures/Maulwurfstunnel_Seitengang.3d)
npm run build     # self-contained bundle in dist/
npm run preview   # serve dist/ locally
npm test          # vitest unit tests (test/)
npm run deploy    # test, build, upload dist/ to Cloudflare Pages (public; only when asked)
```

## What this is

A self-contained web 3D viewer for Survex `.3d` and Therion `.lox` cave survey files. It runs standalone (published to GitHub Pages), as a PWA, and embedded: in the VS Code extension `therion-vscode-plugin` (webview) and, planned, in Nextcloud. All PLAN.md phases are done except one Phase 4 item. Open cleanup work is tracked in `CLEANUP.md`.

The built `dist/` is fully self-contained (no CDN calls, no code splitting). It's a Vite 8 build with `rolldownOptions.output.codeSplitting: false`. three.js is ~510 kB, and the walls web worker is inlined via `?worker&inline` (~110 kB including its own three subset), so the chunk warning limit is 750 kB.

## Source layout

```
src/
  main.js                 entry: load pipeline, actions + SHORTCUTS table, host messages, render-on-demand loop
  parsers/
    index.js              parseCaveFile(): detects the format by content, then recenter() to a local origin
    survex3d.js           .3d v3–v8 parser
    therionlox.js         .lox parser (validates the chunk structure; scraps, terrain, terrain bitmaps)
  graph/
    stationGraph.js       position-based station graph shared by the analyses below
    entranceDistance.js   along-passage distance to the nearest entrance (Dijkstra)
    stationDepth.js       depth below the highest connected station (per cave system); computeSystemTops
    systemDepthField.js   per-system depth for any point (nearest anchored station, grid lookup)
    nameLabels.js         what the scene labels say: entrance names, survey titles and their places (pure)
  renderer/
    scene.js              renderer, scene, lights
    centerline.js         survey/splay/surface legs as LineSegments, depth-coloured
    stations.js           station Points; records carry depth, distance, real east/north
    scraps.js             .lox scrap meshes
    surfaces.js           terrain grids (+ JPEG texture), opacity/detail controller
    walls.js              walls mesh + rock material (shader noise); colour modes plain/depth/source
    wallsGeometry.js      wall reconstruction (scraps > splays > LRUD > approximation); pure, runs in the worker
    walls.worker.js, wallsClient.js   worker wrapper; falls back to the main thread if blob: workers are blocked
    nameLabels.js         draws those labels on a 2D canvas over the scene; overlapping ones give way by rank
    depthColor.js         THE colour scale: altitude or per-system depth (lines, scraps, walls, legend)
    dispose.js            disposeObject(): frees geometries, materials, textures
    orientationGizmo.js   axis gizmo (bottom right)
  controls/
    camera.js             OrbitControls, perspective/ortho (ortho is the default), setView, fit
    ui.js                 the panel (createUI): header, View section, layer switches
    ui/                   panel widgets: dom helpers, layerControls, colorLegend, scaleBar,
                          stationSearch, stationPicking (hover card + click)
    stationInfo.js        pinned station card; fillStationCard() is shared with the hover card
    measure.js            two-station measurement (orange card)
```

## Key design decisions

- **Coordinates:** parsers convert to three.js right-handed Y-up: x = East, y = altitude, z = −North (Survex is left-handed Z-up, in cm).
  - **Local origin:** `recenter()` then shifts x/z by a local origin rounded to 100 m and stores it as `caveData.origin = { e, n }`. Real coordinates are `e + x` and `n − z`. Altitude is never shifted.
  - **Why:** this keeps Float32 GPU buffers precise at map-grid coordinates.
  - **Where real coordinates appear:** station records carry real `east`/`north`, used by the station card and `station-clicked`.
- **CaveData (parser output):**
  ```
  {
    stations: Map<name, {x, y, z, flags}>,
    legs: [{fromX, fromY, fromZ, toX, toY, toZ, flags}],
    lrud: Map,
    scraps: [{positions, indices}],        // .lox only
    surfaces, surfaceBitmaps,              // .lox only
    metadata: {title, ...},
    origin                                 // added by recenter()
  }
  ```
  - **Station flags:** 0x01 surface, 0x04 entrance.
  - **Leg flags:** 0x01 surface, 0x02 duplicate, 0x04 splay.
  - **Anonymous stations** (splay ends) are not in `stations`.
  - **Legs reference stations only by coordinates.**
- **Station identity is the position:** stations at the same point (equates) share one node in `stationGraph.js`. Therion equates are mostly separate records at the same point with no shot between them, so matching by name or id would split the cave. Build the graph once per load and pass it to the analyses.
- **Depth and colour:**
  - **Station depth** (cards, search, `station-clicked`): measured from the highest station of the station's own cave system (underground legs only).
  - **Colour scale:** the View → Colour switch (remembered in `localStorage`) picks one of two modes in `depthColor.js`:
    - **Altitude:** one scale for the whole file, from the highest entrance to the lowest survey point.
    - **Depth:** the same per-system depth as stations; scrap and wall points take the system of their nearest anchored station via `systemDepthField.js`.
  - **The scale object:** `{ kind, fraction(x, y, z), legend }`. Builders cache one colour attribute per scale (`depthColorCache`) and expose `controller.setColorScale(scale)`. The walls' and scraps' "Scale" options mean "use this colour scale".
- **Render on demand:** there is no continuous loop.
  - **The rule:** after changing anything visible from code that isn't a DOM event handler, call `requestRender()` (e.g. after async work: worker results, texture loads, host messages).
  - **Already covered:** document-level `input`/`change`/`click`/`keydown`/`pointerup` events and camera changes trigger a frame automatically.
  - **Ongoing animation:** frames continue only while `camera.update()` reports animation.
- **Actions:** buttons, keys and host messages call the same functions in `main.js` (`setMeasureMode`, `toggleProjection`, `cancel`, `setView`). Add shortcuts to the `SHORTCUTS` table, not to new key handlers.
- **Resources:** remove scene objects with `disposeObject()`, not just `scene.remove()`.
- **Geometry:** `THREE.BufferGeometry` everywhere. Surveys can have 100k+ legs, so avoid per-frame allocations.

## Host API (postMessage)

- **Host → viewer:**
  - `load-file { name, data: ArrayBuffer }`
  - `set-view { view: 'plan'|'elevation'|'reset' }`
  - `highlight-station { name }`
- **Viewer → host:**
  - `webview-ready` (on startup)
  - `ready` (after each load)
  - `station-clicked { name, x, y, z, depth, entranceDistance }`: real coordinates in viewer axes, z = −North
  - `load-error { message }`
- **In VS Code:** `acquireVsCodeApi()` may be called only **once**. Use the `vscodeApi` instance in `main.js`. Embedded in VS Code, the webview CSP must allow `worker-src blob:` for the walls worker.
- **Who may send:** only the embedding page may drive the viewer (`isFromHost`). Outside VS Code, inbound messages whose `e.source` isn't `window.parent` are ignored. In a VS Code webview, VS Code sets `window.parent = window`, so the host frame can't be compared by reference; there, messages must come from the document's own origin, which VS Code's host frame shares.
- **Where replies go:** to the host origin learned from the first accepted message. Before that, only the data-free `webview-ready` handshake goes to `'*'`. Standalone, messages are posted to the window itself (same origin only).

## Development workflow

After each meaningful unit of work:
1. Run `npm test` and `npm run build`; fix failures before continuing.
2. Append an entry to `PROGRESS.md` (what was done, decisions, measurements).
3. Tick off the item in `PLAN.md` / `CLEANUP.md`, or add newly found problems there.
4. Commit with a conventional message (`feat:`, `fix:`, `refactor:`, `perf:`, `docs:`, `test:`), including the PROGRESS/PLAN/CLEANUP changes.

Visual and interactive changes are checked in headless Chromium: `vite` dev server, a static server for survey files, and the Chrome DevTools Protocol. Dev builds expose `window.__viewer` (scene, renderer, controls, camera, walls, `requestRender`, frame stats) for such scripts.

## Releasing

A release has three steps; do them only when asked:
1. **cave-viewer:** push `main`. This also deploys publicly to Cloudflare Pages (`.forgejo/workflows/deploy.yml`).
2. **GitHub Pages:** copy `dist/` into the `fabi2607.github.io` repo (replace `assets/index-*.js`), commit "Update cave viewer version" and push.
3. **VS Code plugin:** in `therion-vscode-plugin`:
   - `npm install cave-viewer@git+https://git.tsaro.io/Riesending/cave-viewer.git`. npm 12 needs `allow-git=root`, which the plugin's `.npmrc` sets.
   - `npm run package`, then `npm test`.
   - Install the `.vsix` and commit the lockfile as `chore: update cave-viewer to <hash>`.

## Testing

- **Layout:** unit tests live in `test/` (parsers, graph, walls), with fixtures in `test/fixtures/`. The Riesending.3d tests skip unless that git-ignored file is present.
- **Real data:** validate parser and graph changes against real surveys, not just fixtures. Useful files: Untersberg.lox (many separate systems, terrain), RDm_Walhalla.lox and Riesending.lox (in `~/Caving/Projects/Riesending-Therion/output/`).
- **What to compare:** station counts and before/after results, station by station.

## Known risks

- **`.lox` format:** not publicly specified. The reference is the Therion/Loch C++ source (`loch/lxFile.h`, `lxFile.cxx`).
- **Large surveys:** Untersberg.lox (123 MB, 20k stations) is the realistic stress case.
