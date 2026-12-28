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

Every push to `main` is tested, built and deployed to https://cave-viewer.pages.dev by `.forgejo/workflows/deploy.yml`. Pull requests are tested and built, but not deployed.

The workflow needs two repository secrets (Settings → Actions → Secrets):

- `CLOUDFLARE_API_TOKEN`: an API token with the *Account → Cloudflare Pages → Edit* permission
- `CLOUDFLARE_ACCOUNT_ID`: shown by `npx wrangler whoami`

### Manual deployment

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

## Bugs and changes

Please report bugs [on GitHub](https://github.com/Fabi2607/cave-viewer/issues), and those of the Nextcloud app [in its own repository](https://github.com/Fabi2607/nextcloud-cave-viewer/issues). The repositories there are copies of those on Forgejo, which overwrite them: changes are merged [on Forgejo](https://git.tsaro.io/Riesending/cave-viewer).

## Licence

[MIT](LICENSE)
