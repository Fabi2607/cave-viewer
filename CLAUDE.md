# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # dev server at http://localhost:5173
npm run build     # produce self-contained bundle in dist/
npm run preview   # serve dist/ locally
npm test          # vitest unit tests (--passWithNoTests until Phase 2)
```

## Architecture

A self-contained web 3D viewer for Survex `.3d` and Therion `.lox` cave survey files. Designed to be embedded as an iframe in VSCode (WebviewPanel) and Nextcloud (Files viewer plugin). The built `dist/` bundle is fully self-contained — no CDN calls, no code splitting.

**Planned source layout** (per IDEA.md / PLAN.md):
```
src/
  parsers/
    survex3d.js      # .3d binary parser → CaveData
    therionlox.js    # .lox binary parser → CaveData + scraps
  renderer/
    scene.js         # WebGLRenderer, scene, lights, resize
    centerline.js    # LineSegments from leg pairs; depth vertex colors; splay sub-material
    stations.js      # Points/instanced meshes; entrance station highlighted
    scraps.js        # .lox scrap polygons as semi-transparent Mesh
  controls/
    camera.js        # OrbitControls; auto-fit on load; P=plan, E=elevation, R=reset
    ui.js            # Layer toggles (centerline/splays/stations/surface), scale bar
  main.js            # Entrypoint; postMessage API dispatcher
```

**Current state:** Phase 1 scaffold only — `src/main.js` is a spinning-cube smoke test. Parser, renderer, and controls modules do not exist yet.

## Key design decisions

- **Coordinate system**: Survex is left-handed, Z-up. Convert to Three.js right-handed Y-up at parse time inside the parser, not the renderer.
- **Geometry**: Use `THREE.BufferGeometry` everywhere. Surveys can have 100k+ legs — avoid per-frame allocations.
- **Bundle**: Vite 8 with `rolldownOptions.output.codeSplitting: false`. Three.js minified is ~510 kB; the walls web worker is inlined (`?worker&inline`, ~110 kB incl. its own three subset), so the warning limit is 750 kB. Wall computation falls back to the main thread when the host CSP blocks `blob:` workers.
- **Parser data contract**: Parsers return a normalized `CaveData` object: `{ stations: Map, legs: [], metadata }`. Both `.3d` and `.lox` parsers must conform to this schema.
- **postMessage API** (Phase 6 target):
  - Host→Viewer: `load-file { name, data: ArrayBuffer }`, `set-view 'plan'|'elevation'|'reset'`, `highlight-station stationName`
  - Viewer→Host: `ready`, `station-clicked { name, x, y, z, depth }`, `load-error { message }`

## Development workflow (from PLAN.md)

After each meaningful unit of work:
1. Append an entry to `PROGRESS.md` (what was done, decisions, blockers).
2. Run `npm run build` and `npm test`; fix failures before continuing.
3. Tick off completed items in `PLAN.md`; update if scope changed.
4. Commit with message format `phase N: <short description>`; include `PROGRESS.md` and `PLAN.md` in the same commit.

## Testing parsers

Parser unit tests live in `test/` with fixture files in `test/fixtures/`. Validate against real `.3d`/`.lox` files by checking station counts and total surveyed length against Survex's own output.

## Known risks

- **`.lox` format**: Not publicly spec'd. Primary reference is the Therion/Loch C++ source (`loch/lib/`).
- **Large surveys**: Test with 50k+ shots early in Phase 3 to surface performance issues before the polish phase.
- **VSCode webview CSP**: Three.js shader loading may need CSP adjustments; test on Windows.
