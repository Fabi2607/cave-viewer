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
