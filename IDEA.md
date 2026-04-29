# Web-based 3D viewer for Cave Data

## Core Technology Stack

**Three.js** is the right foundation. It's battle-tested for WebGL 3D rendering, works in any browser context (critical for your VSCode/Nextcloud embedding needs), and has no framework lock-in.

Build the viewer as a **pure HTML/JS/CSS bundle** — a single self-contained web app. This makes embedding trivial in both targets.

---

## Parsing the Formats

**Survex .3d**
The format is binary but well-documented (Survex publishes the spec). You'll write a custom JavaScript parser:
- Read the file header to get version and metadata
- Parse station records (X/Y/Z coordinates) and leg records (connections between stations)
- Handle flags (surface legs, duplicate legs, splays)
- The format has evolved across versions (v7, v8) so handle both

**Therion .lox**
This is a binary format containing:
- Centerline data (similar to .3d)
- Scrap geometry (2D projected cave outlines)
- Surface mesh data
- It's less publicly documented — you'll need to reverse-engineer from the Therion source or use existing open-source parsers as reference (e.g., the Loch viewer source in the Therion repo is the canonical reference)

---

## Viewer Architecture

```
cave-viewer/
├── index.html              # Shell, embeddable via iframe
├── src/
│   ├── parsers/
│   │   ├── survex3d.js     # .3d binary parser
│   │   └── therionlox.js   # .lox binary parser
│   ├── renderer/
│   │   ├── scene.js        # Three.js scene setup
│   │   ├── centerline.js   # Render survey legs as LineSegments
│   │   ├── stations.js     # Render stations as Points/sprites
│   │   └── scraps.js       # Render .lox scrap geometry
│   ├── controls/
│   │   ├── camera.js       # OrbitControls + plan/elevation presets
│   │   └── ui.js           # Toolbar, layer toggles, scale bar
│   └── main.js             # Entrypoint, file loading, message API
└── dist/                   # Built bundle
```

**Key rendering choices:**
- Survey legs → `THREE.LineSegments` with a `BufferGeometry` (very fast, handles 100k+ legs)
- Stations → `THREE.Points` or instanced meshes
- Scraps → `THREE.Mesh` with `MeshBasicMaterial` or `MeshLambertMaterial`
- Use a bounding box center as the scene origin to avoid floating point precision issues with real-world coordinates

---

## Camera & Navigation

- **OrbitControls** as the base
- Add keyboard shortcuts for plan view (top-down), elevation view, and extended elevation
- Store the cave's LRUD extents to auto-fit on load
- Consider a **minimap** (small 2D plan view overlay) — cavers expect this

---

## Inter-frame Communication API

Since both integrations use iframes, define a clean `postMessage` API:

```js
// Host → Viewer
{ type: 'load-file', payload: { name: 'foo.3d', data: ArrayBuffer } }
{ type: 'set-view', payload: 'plan' | 'elevation' | 'reset' }
{ type: 'highlight-station', payload: 'entrance.1' }

// Viewer → Host  
{ type: 'ready' }
{ type: 'station-clicked', payload: { name, x, y, z, depth } }
{ type: 'load-error', payload: { message } }
```

This API works identically in VSCode and Nextcloud.

---

## VSCode Extension Integration

- Use a **WebviewPanel** — VSCode's built-in sandboxed iframe
- Register a custom editor for `.3d` and `.lox` via `customEditors` contribution point
- Read the file via `vscode.workspace.fs` and pass the `ArrayBuffer` via postMessage
- The viewer lives in the extension's `media/` folder as the built bundle
- Add commands: *Open in Cave Viewer*, *Show Plan View*, etc.

---

## Nextcloud Integration

- Build a **Nextcloud Files plugin** (they call them "viewer handlers")
- Register MIME types `application/x-survex-3d` and `application/x-therion-lox`
- Nextcloud's viewer framework will call your plugin with a file URL — fetch it and pass to the iframe
- Use Nextcloud's `OCA.Viewer` API to register and handle file previews

---

## Recommended Libraries

| Purpose | Library |
|---|---|
| 3D rendering | `three` |
| Camera controls | `three/examples/jsm/controls/OrbitControls` |
| Build tool | `vite` (fast, produces tight bundles) |
| Binary parsing | Native `DataView` (no deps needed) |
| Testing parsers | `vitest` |

---

## Suggested Build Order

1. **Parser first** — write and test the .3d parser against real files, then .lox
2. **Basic renderer** — centerline only, get OrbitControls working
3. **Polish renderer** — stations, depth colorization, scraps
4. **postMessage API** — abstract file loading behind the message interface
5. **VSCode extension** — lowest friction integration to start
6. **Nextcloud plugin** — slightly more involved but same viewer bundle

---

## Things to Watch Out For

- **.3d coordinate systems**: Survex uses a left-handed system with Z up — convert to Three.js (right-handed, Y up) at parse time
- **Large caves**: Sistemas Huautla-scale surveys have 100k+ shots. Use `BufferGeometry` throughout and avoid per-frame allocations
- **Depth coloring**: Cavers love a depth gradient (entrance = warm, deep = cold) — it requires knowing the entrance station, which is flagged in .3d files
- **Splays**: These are short legs used for passage width — render them differently (thinner, more transparent) from survey legs

This architecture gives you one codebase, two integrations, and a viewer that can run standalone in a browser too.