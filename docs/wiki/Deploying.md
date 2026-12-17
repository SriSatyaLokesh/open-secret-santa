# Deploying

Full first-time setup (Cloudflare account, D1, Google OAuth, secrets) is in the [README](../../README.md#self-hosting). Day to day:

```bash
npm run db:migrate:remote   # only when you added a migration
npm run deploy              # runs typecheck, tests and build, then wrangler deploy
```

Migrate first, so the new code never runs against an old schema.

## Migrations

Add a new numbered file in `migrations/` (next is `0014_...sql`). Never edit one that has been applied. Test it locally with `npm run db:migrate:local`; tests apply all migrations automatically.

## Rate limits

Set in `wrangler.jsonc`:

| Binding | Namespace id | Limit | Applies to |
|---|---|---|---|
| `JOIN_RL` | 1001 | 10 per minute per user | `/api/join/*` |
| `WRITE_RL` | 1002 | 60 per minute per user | POST, PUT, PATCH, DELETE under `/api/*` (except `/api/join/*`) |
| `READ_RL` | 1003 | 300 per minute per user | GET, HEAD under `/api/*` |
| `DRAW_RL` | 1004 | 5 per minute per user | `POST /api/groups/:id/draw` |
| `AUTH_RL` | 1005 | 300 per minute per `CF-Connecting-IP` | `/auth/google/*` |

If another Worker on your account already uses `1001` to `1005`, change `namespace_id`.

## Preview URLs

`wrangler.jsonc` sets `"workers_dev": true` and `"preview_urls": false`, so preview deployments do not expose separate preview URLs.

## Smoke test

`/api/health` returns `{"ok":true}`. The cron runs every 30 minutes (`triggers.crons`).
