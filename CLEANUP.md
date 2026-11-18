# Cleanup and improvement backlog

Code review of 2026-11-18, at cave-viewer `18532a6`. Items are ordered by priority. Tick them off as they are done.

Data references: Untersberg.lox (`~/Caving/Projects/Riesending-Therion/output/`) and RDm_Walhalla.lox.

## Priority 1: bugs users hit today

- [x] **1. The VS Code plugin only gets the viewer's first message.** *Fixed 2026-11-18: acquired once at startup.*
  - **Problem:** `emit()` (`src/main.js`) calls `acquireVsCodeApi()` on every message. VS Code allows one call per webview; later calls throw "An instance of the VS Code API has already been acquired" (VS Code `webview/browser/pre/index.html`).
  - **Effect:**
    - `webview-ready` works.
    - After every file load, `ready` throws. The error handler then tries to send `load-error`, which throws again, uncaught.
    - `station-clicked` never reaches VS Code, so the plugin's status bar (clicked station and its depth) has never worked.
  - **Fix:** call `acquireVsCodeApi()` once at startup and reuse the result.

- [x] **2. Failed loads are silent in the browser.** *Fixed 2026-11-18: errors shown and logged, parse before clearing, `.lox` structure validated.*
  - **Problem:** `loadData()` clears the scene before parsing. On an error it only posts `load-error` to the host page; it doesn't log it or show it.
  - **Effect:** standalone and on GitHub Pages, the user sees an empty view, and the bottom bar still describes the previous file.
  - **Fix:**
    - Show the error in `#info` and log it with `console.error`.
    - Consider parsing before clearing, so a bad file leaves the old cave in place.
    - Make `parseLox` check that the file really is a `.lox`. Today any bytes are accepted, which produces garbage or an obscure crash.

- [x] **3. The `.lox` parser drops stations whose names collide.** *Fixed 2026-11-18: anonymous stations are left out of the station map, as in the Survex parser. Correction: all 2,701 lost records were anonymous splay ends and no named station was lost. The visible effect was 10 junk stations such as `motorway.-`, which were counted, searchable and hoverable.*
  - **Problem:** `stationMap` is keyed by full name. All unnamed stations in a survey (splay ends named `-` or `.`) overwrite each other.
  - **Measured:** Untersberg.lox has 23,442 station records and keeps 20,741. RDm_Walhalla.lox has 6,553 and keeps 4,595.
  - **Effect:** the "N stations" count is off, and the stations that survive are an arbitrary pick.
  - **Fix:** key stations by id. Mark anonymous stations so they don't appear in the count or the search. See item 5.

- [x] **4. Some stations have no distance to entrance.** *Fixed 2026-11-18: missing distances among same-point stations went from 329 to 0 (Untersberg) and from 202 to 0 (Walhalla).*
  - **Problem:** `src/graph/entranceDistance.js` maps each position back to a single station name, so only one of several stations at the same point (equates) gets a distance.
  - **Measured:** 329 stations in Untersberg and 202 in Walhalla show no "To entrance" row, although a station at the same point has one.
  - **Fix:** see item 5. Short term: key the graph by position, as `stationDepth.js` does.

## Priority 2: architecture and performance

- [x] **5. Legs don't record which stations they connect.** *Done 2026-11-18, differently than suggested: `src/graph/stationGraph.js` builds one position-based graph that the entrance distances and the station depths share (built once in `main.js`). Position is the right identity: in Untersberg, 401 points hold several equated stations and only 62 of those are joined by a shot, and `.3d` legs carry no names. The walls code still builds its own graph in the worker.*
  - **Problem:** legs carry only coordinates. The walls code (`wallsGeometry.js`), `entranceDistance.js` and `stationDepth.js` each rebuild the connections by matching positions, in three different ways. Items 3 and 4 both stem from this.
  - **Fix:** have both parsers give each leg `from` and `to` station references, and give stations an anonymous flag. Build the station graph once and share it.

- [x] **6. The viewer redraws every frame, even when nothing changes.** *Fixed 2026-11-18: render on demand; 0 frames while idle.*
  - **Problem:** `animate()` renders continuously.
  - **Effect:** constant CPU, GPU and battery use, all the more in VS Code, where the plugin keeps hidden tabs alive (`retainContextWhenHidden`).
  - **Fix:** draw only when the camera, a layer, the walls or the window size change. The camera's smooth slow-down needs frames after each move until it settles.

- [x] **7. Coordinates lose precision at real map scale.** *Fixed 2026-11-18: `recenter()` in `src/parsers/index.js` shifts horizontal coordinates to a rounded local origin right after parsing.*
  - **Problem:** survey lines, stations, scraps and markers use absolute coordinates in 32-bit floats.
  - **Effect:** a 3 cm step at Untersberg and Walhalla coordinates (about 425 km), and about 0.5 m at UTM northings (about 5,300 km). That is enough for visible jitter and gaps.
  - **Fix:** the walls already work relative to a local origin. Apply one origin offset to the whole scene at load. Station records keep the real coordinates for display.

- [x] **8. Loading another file leaks GPU memory.** *Fixed 2026-11-18: `disposeObject()`; texture count stays level across reloads (before: +1 per reload).*
  - **Problem:** `clearScene()` frees geometry, but not the materials of the survey lines, stations and scraps, and not the terrain textures (`CanvasTexture` in `surfaces.js`).
  - **Effect:** each reload of a file with terrain keeps the decoded images in GPU memory.
  - **Fix:** dispose materials and their textures as well.

- [x] **6b. The orientation gizmo's background disc doesn't face the camera.** *Fixed 2026-11-18.* *Found 2026-11-18 while testing item 6.*
  - **Problem:** the disc in `orientationGizmo.js` is fixed at z = −2 in the gizmo scene, but the gizmo camera follows the main camera's direction.
  - **Effect:** after rotating the view, the disc is seen at an angle and shrinks to a sliver. This already happened before item 6.
  - **Fix:** turn the disc toward the gizmo camera on every render.

## Priority 3: maintainability

- [x] **9. Actions and shortcuts are scattered.** *Fixed 2026-11-18: actions and one `SHORTCUTS` table in `main.js`.*
  - **Problem:** the measure on/off logic exists three times in `main.js` (button handler, M key, Escape). Keyboard shortcuts are split between `camera.js` (P, E, R) and `main.js` (O, M, Esc).
  - **Fix:** define each action once and have the buttons and keys call it.

- [x] **10. Split `src/controls/ui.js`.** *Done 2026-11-18: `ui.js` (151 lines) keeps the panel; the widgets moved to `src/controls/ui/`.*
  - **Problem:** at 591 lines it holds the panel, station search, hover card, scale bar and altitude legend.
  - **Fix:** give each of these its own module.

- [x] **11. Share the depth colour formula.** *Done 2026-11-18: `src/renderer/depthColor.js`; colours verified identical.*
  - **Problem:** `depthColor` is copied in `centerline.js`, `scraps.js`, `walls.js` (with slightly different colours) and the altitude legend.
  - **Fix:** use one shared function in all four places.

- [x] **12. Update `CLAUDE.md`.** *Done 2026-11-18: rewritten to match the current code.*
  - **Problem:** it still says "Phase 1 scaffold only — src/main.js is a spinning-cube smoke test", and its file layout is outdated.
  - **Effect:** coding agents read this file first, so it misleads them.

- [x] **13. Repo housekeeping.** *Done 2026-11-18: stray files deleted, `scripts/` committed, the Riesending.3d tests documented as local-only. CI deferred (see 13b).*
  - **Stray files:** `-l.txt` and `test_output.txt` in the repo root contain unrelated cave register text and look like accidental output. Delete them.
  - **`scripts/`:** `3d-extract.mjs` and `lox-info.mjs` are untracked; commit them or ignore them.
  - **CI:** there is none. Add a Forgejo workflow that runs `npm test` and `npm run build`; the plugin already has Forgejo CI.
  - **Skipped tests:** the 6 Riesending.3d tests always skip because that file is git-ignored. Replace them with a small committed fixture.

- [ ] **13b. Add CI (deferred 2026-11-18).**
  - **What:** a `.forgejo/workflows/` file that runs `npm ci`, `npm test` and `npm run build` on pushes to `main`, like the plugin's workflow.
  - **Node version:** use Node 22; Vite 8 needs 20.19+.
  - **Prerequisite:** a Forgejo runner enabled for this repo.

- [x] **14. Restrict messages to and from the host.** *Fixed 2026-11-18: sender check plus replies to the host origin only.* *Follow-up 2026-11-18: in VS Code the sender check compares origins instead of `window.parent`, which VS Code overrides.*
  - **Problem:** the viewer sends to `'*'` and accepts messages without checking their origin.
  - **Effect:** fine in VS Code. If the viewer is embedded elsewhere (the Nextcloud plan), it should check the parent page's origin.

- [x] **15. Depth versus colour.** *Done 2026-11-18 (option c): View → Colour switches between Altitude and per-system Depth.*
  - **Problem:** station depth is measured per cave system (`stationDepth.js`), but colours use one altitude scale for the whole file.
  - **Effect:** the "Altitude" legend makes this clear, so it's a known gap rather than a bug.
  - **Fix:** colouring by per-system depth would need scraps and walls to know which system they belong to.

## Suggested order

1. Items 1 and 2: small and user-visible.
2. Items 3, 4 and 5 together: station references on legs fix all three.
3. Item 6, then items 7 and 8.
4. Priority 3 items whenever those files are touched anyway.
