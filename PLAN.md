# Cave Viewer — Implementation Plan

A self-contained web-based 3D viewer for Survex `.3d` and Therion `.lox` cave survey files, embeddable via iframe in VSCode and Nextcloud.

See [IDEA.md](./IDEA.md) for the full architecture rationale and design decisions.

---

## Development Workflow

After completing any meaningful unit of work, follow these steps in order:

1. **Progress log** — append an entry to `PROGRESS.md` describing what was done, what was learned, and any blockers or decisions made. Use the date as a heading.
2. **Build & test** — run `npm run build` and `npm test` (or the equivalent for the current phase). Fix any failures before continuing.
3. **Update this plan** — tick off completed checklist items; add or adjust items if the work revealed something new.
4. **Commit** — stage all relevant changes and create a focused git commit. Message format: `phase N: <short description>`. Include `PROGRESS.md` and `PLAN.md` in the same commit as the code changes.

---

## Phase 1 — Project Scaffold

**Goal:** Get a working Vite + Three.js dev environment with the folder structure in place.

- [x] `npm init` and install `three`, `vite`, `vitest`
- [x] Create `index.html` shell with a full-screen canvas
- [x] Set up `vite.config.js` to produce a single self-contained bundle (no code-splitting, inline assets)
- [x] Wire up `src/main.js` as entrypoint; confirm Three.js renders a spinning cube (smoke test)
- [x] Add `.gitignore` (node_modules, dist)
- [x] Add `README.md` with build/dev instructions

**Exit criteria:** `npm run dev` shows a Three.js scene; `npm run build` produces a `dist/` bundle.

---

## Phase 2 — Survex `.3d` Parser

**Goal:** Parse real `.3d` files entirely in JavaScript with no native dependencies.

- [x] Study the Survex `.3d` format spec (v7 and v8)
- [x] Implement `src/parsers/survex3d.js`:
  - [x] Header parsing: magic, version, metadata string, coordinate system
  - [x] Item parsing loop: stations (ITEM_LABEL + coords), legs (ITEM_LINE), error items
  - [x] Flag handling: surface, duplicate, splay legs; entrance/fixed/exported station flags
  - [x] Coordinate transform: flip from Survex left-handed (Z-up) to Three.js right-handed (Y-up)
  - [x] Return a normalized `CaveData` object: `{ stations: Map, legs: [], metadata }`
- [x] Write vitest unit tests against 2 real `.3d` sample files (checked into `test/fixtures/`)
- [x] Confirm station counts and total length match Survex's own output

**Exit criteria:** Parser returns correct station/leg data for all fixture files; tests pass.

---

## Phase 3 — Basic Renderer (Centerline Only)

**Goal:** Display a parsed cave centerline in 3D with working camera controls.

- [x] `src/renderer/scene.js`: create renderer, scene, lights; resize handler
- [x] `src/renderer/centerline.js`:
  - [x] Build `THREE.BufferGeometry` from leg endpoint pairs
  - [x] Render as `THREE.LineSegments`; splays get a separate material (thinner, 40% opacity)
- [x] `src/renderer/stations.js`:
  - [x] Render as `THREE.Points` or small instanced spheres
  - [x] Entrance station highlighted with a distinct color
- [x] `src/controls/camera.js`:
  - [x] `OrbitControls` as base
  - [x] Auto-fit camera to bounding box on load
  - [x] Keyboard shortcuts: `P` → plan view (top-down), `E` → elevation view, `R` → reset
- [x] Load a fixture `.3d` file at startup for development

**Exit criteria:** Can orbit, zoom, and pan around a real cave survey; plan/elevation shortcuts work.

---

## Phase 4 — Polish Renderer

**Goal:** Make the viewer visually useful for cavers.

- [x] **Depth colorization** (`src/renderer/centerline.js`):
  - [x] Identify entrance station from `.3d` flags
  - [x] Compute depth per station (Z relative to entrance)
  - [x] Apply vertex colors to `BufferGeometry` using a warm→cold gradient (red at entrance, blue at deepest)
- [x] **Layer toggles** (`src/controls/ui.js`):
  - [x] Toolbar with checkboxes: centerline, splays, stations, surface legs
  - [x] Toggle visibility of corresponding Three.js objects
- [x] **Scale bar**: calculate pixel-per-metre ratio from camera FOV and distance; draw a 2D overlay
- [x] **Station labels**: on hover, show station name + depth in a tooltip (raycasting against a Points object)
- [ ] **Minimap** (optional but recommended): small orthographic top-down view in a corner overlay

**Exit criteria:** A seasoned caver can read the depth structure and navigate the survey.

---

## Phase 5 — Therion `.lox` Parser

**Goal:** Parse Therion's binary `.lox` format and render scrap geometry.

- [ ] Study the `.lox` format by reading the Therion/Loch source (canonical reference)
- [ ] Implement `src/parsers/therionlox.js`:
  - [ ] Parse file header and section table
  - [ ] Centerline section: stations and legs (same `CaveData` schema as `.3d`)
  - [ ] Scrap section: 2D polygon outlines per scrap, with associated survey shot
  - [ ] Surface mesh section (if present)
- [ ] `src/renderer/scraps.js`:
  - [ ] Extrude or display scrap polygons as `THREE.Mesh` with a semi-transparent `MeshBasicMaterial`
  - [ ] Toggle scraps on/off via the layer UI
- [ ] Write vitest tests against `.lox` fixture files

**Exit criteria:** `.lox` files render with both centerline and scrap outlines; parser tests pass.

---

## Phase 6 — postMessage API

**Goal:** Expose a clean host↔viewer communication API so both integrations use identical code.

- [x] Define message types in `src/main.js` (inbound and outbound):
  ```
  load-file    { name, data: ArrayBuffer }
  set-view     'plan' | 'elevation' | 'reset'
  highlight-station  stationName

  ready
  station-clicked  { name, x, y, z, depth }
  load-error   { message }
  ```
- [x] `window.addEventListener('message', ...)` dispatcher routes to parser + renderer
- [x] On station click (raycasting), emit `station-clicked` to parent frame
- [x] On load complete, emit `ready`; on parse error, emit `load-error`
- [x] Write a standalone demo page that exercises the full API in a browser (`public/demo.html`, served at `/demo.html`)

**Exit criteria:** Demo page can load a file and switch views purely via postMessage; no global state leaks.

---

## Phase 7 — VSCode Extension Integration

**Goal:** Open `.3d` and `.lox` files directly in VSCode by integrating the viewer into the existing `therion-vscode-plugin` extension at `/home/fkantere/Caving/Projects/therion-vscode-plugin`.

**No new extension scaffold** — `therion-vscode-plugin` (`therion-th2-editor`) is already a mature TypeScript + esbuild extension. We add a second editor provider to it.

### 7.1 — Build integration

- [ ] In `cave-viewer/package.json`: add `"files": ["dist"]` and `"prepare": "npm run build"` so the bundle is built automatically when installed
- [ ] In `therion-vscode-plugin/package.json`: add `"cave-viewer": "file:../cave-viewer"` to `dependencies`; run `npm install` once to trigger the initial build
- [ ] In `therion-vscode-plugin/package.json`: add a `"prebuild"` script — `cd ../cave-viewer && npm run build` — so the viewer is always up to date before the extension is packaged
- [ ] `CaveViewerEditorProvider` sets `localResourceRoots` to `context.extensionUri + /node_modules/cave-viewer/dist/`

### 7.2 — `CaveViewerEditorProvider.ts`

Create `therion-vscode-plugin/src/CaveViewerEditorProvider.ts`:

- [ ] Implement `vscode.CustomReadonlyEditorProvider` (cave surveys are read-only)
- [ ] `resolveCustomEditor`: create `WebviewPanel`, set `localResourceRoots` to `out/cave-viewer/`
- [ ] Load `out/cave-viewer/index.html` content, rewrite asset paths to `webview.asWebviewUri(...)` before setting `webviewPanel.webview.html`
- [ ] Read file bytes via `vscode.workspace.fs.readFile(document.uri)` → convert to `ArrayBuffer` → postMessage `{ type: 'load-file', name: filename, data: buffer }`
- [ ] Listen for `station-clicked` messages → show `{ name, depth }` in the VSCode status bar

### 7.3 — Extension manifest (`package.json`)

In `therion-vscode-plugin/package.json`, add under `contributes`:

- [ ] `customEditors` entry for `*.3d` (viewType `therion.caveViewer3d`, priority `default`)
- [ ] `customEditors` entry for `*.lox` (viewType `therion.caveViewerLox`, priority `default`)
- [ ] Commands: *Cave Viewer: Plan View*, *Cave Viewer: Elevation View*, *Cave Viewer: Reset View* (each posts the corresponding `set-view` message)

### 7.4 — Wire up in `extension.ts`

- [ ] Import and register `CaveViewerEditorProvider` alongside the existing `Th2EditorProvider` in `activate()`

### 7.5 — CSP & asset loading

- [ ] Verify Three.js shaders load under the webview CSP (may need `'unsafe-eval'` or inline-shader workaround)
- [ ] Test on both Linux and Windows dev Extension Host windows

### 7.6 — Integration test

- [ ] Test with `.vsix` package install in a dev Extension Host window
- [ ] Verify double-clicking a `.3d` file opens the 3D viewer without errors in the dev console

**Exit criteria:** Double-clicking a `.3d` or `.lox` file in the VSCode explorer opens the 3D viewer inside the `therion-th2-editor` extension; status bar shows station info on click.

---

## Phase 8 — Nextcloud Plugin

**Goal:** Preview `.3d` and `.lox` files in the Nextcloud Files app.

- [ ] Scaffold a Nextcloud app in `nextcloud-app/` following the Files Viewer pattern
- [ ] Register MIME types in `info.xml`: `application/x-survex-3d`, `application/x-therion-lox`
- [ ] Implement the viewer handler:
  - [ ] Register with `OCA.Viewer.registerHandler`
  - [ ] On open: create an iframe pointing at the bundled `index.html`
  - [ ] Fetch the file URL provided by Nextcloud → postMessage `load-file` into the iframe
- [ ] Copy `dist/` bundle into the app's static assets
- [ ] Test against a local Nextcloud dev instance (Docker)

**Exit criteria:** Clicking a `.3d` file in Nextcloud opens the 3D viewer in the Files preview panel.

---

## Milestones Summary

| # | Milestone | Deliverable |
|---|---|---|
| 1 | Scaffold | Dev environment, folder structure |
| 2 | `.3d` Parser | Tested parser + fixtures |
| 3 | Basic Renderer | Centerline + orbit controls |
| 4 | Polished Renderer | Depth colors, UI, labels |
| 5 | `.lox` Parser | Scrap rendering |
| 6 | postMessage API | Embedding contract defined |
| 7 | VSCode Extension Integration | `.3d`/`.lox` viewer in `therion-vscode-plugin` |
| 8 | Nextcloud Plugin | Files app preview |

---

## Open Questions / Risks

- **`.lox` documentation gap**: The format is not publicly spec'd. Plan extra time for reverse-engineering from Therion/Loch source code (`loch/lib/`).
- **Large surveys**: Test with a multi-passage system (e.g., 50k+ shots) early in Phase 3 to catch performance issues before the polish phase.
- **Nextcloud version compatibility**: The `OCA.Viewer` API changed between NC 25 and NC 28; pin the target version early.
- **VSCode webview CSP**: The Content Security Policy on webviews may require adjustments to how Three.js loads shaders; test on Windows too.
- **Build coordination**: cave-viewer is a `file:` dependency of `therion-vscode-plugin`. The `prepare` script builds it on `npm install`, and `prebuild` rebuilds it before packaging — but during active viewer development, run `npm run build` in `cave-viewer/` manually; npm won't re-trigger `prepare` on subsequent installs unless forced.
