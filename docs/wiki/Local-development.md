# Local development

Requires Node 22 or newer.

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev
```

`npm run dev` builds the app and starts the Worker on http://localhost:8787 with `DEV_LOGIN=1`. Open http://localhost:8787/start (`/` is the marketing page), click "Sign in with Google" and you land on `/dev-sign-in`, where any email signs you in locally (a new user is created if needed). No Google setup is needed. It only works on localhost or 127.0.0.1; `DEV_LOGIN` is never set in `wrangler.jsonc`.

`.dev.vars` is git-ignored local config. Keep `APP_URL=http://localhost:8787`. Real Google values are only needed if you want to test real Google sign-in.

## Hot reload

Run `npm run dev:web` next to the Worker. Vite proxies `/api/` and `/auth/` to port 8787.

Rebuilding `dist/` while wrangler is running can hang it. If that happens, restart wrangler.

## Useful scripts

| Script | What it does |
|---|---|
| `npm run dev` | build, then start the Worker (`dev:api`) |
| `npm run dev:api` | Worker only, `DEV_LOGIN=1` |
| `npm run dev:web` | Vite dev server |
| `npm run build` | build the app into `dist/` |
| `npm test` | Vitest suites |
| `npm run typecheck` | `tsc` for the Worker and for `web/` |
| `npm run db:migrate:local` | apply migrations to the local D1 |

See also [Testing](Testing.md) and [Deploying](Deploying.md).
