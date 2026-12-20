# Cave Viewer

A self-contained web-based 3D viewer for Survex `.3d` and Therion `.lox` cave survey files, embeddable via iframe in VSCode and Nextcloud.

## Development

```bash
npm install
npm run dev       # start dev server at http://localhost:5173
```

## Build

```bash
npm run build     # produces self-contained bundle in dist/
npm run preview   # serve the dist/ bundle locally
```

## Tests

```bash
npm test          # run vitest unit tests
```

## Deployment (Cloudflare Pages)

The site is uploaded directly with Wrangler (Cloudflare Pages' Git integration does not support Forgejo). Configuration is in `wrangler.jsonc`.

```bash
# Once per machine:
npx wrangler login
# Once per account (already done; --force keeps it on Pages instead of Workers):
npx wrangler pages project create cave-viewer --production-branch main --force
# Every deploy: test, build, upload dist/
npm run deploy
```

Running `npm run deploy` on `main` updates production; on any other branch it creates a preview deployment.

## Usage

Open a `.3d` or `.lox` file via the postMessage API (see `PLAN.md` Phase 6) or drop it directly once file-drop support is added.
