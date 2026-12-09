# Deploying

Full first-time setup (Cloudflare account, D1, Google OAuth, secrets) is in the [README](../../README.md#self-hosting). Day to day:

```bash
npm run db:migrate:remote   # only when you added a migration
npm run deploy              # builds the app, then wrangler deploy
```

Migrate first, so the new code never runs against an old schema.

## Migrations

Add a new numbered file in `migrations/` (next is `0008_...sql`). Never edit one that has been applied. Test it locally with `npm run db:migrate:local`; tests apply all migrations automatically.

## Rate limits

Set in `wrangler.jsonc`:

| Binding | Namespace id | Limit | Applies to |
|---|---|---|---|
| `JOIN_RL` | 1001 | 10 per minute per user | `/api/join/*` |
| `WRITE_RL` | 1002 | 60 per minute per user | POST, PUT, PATCH, DELETE |

If another Worker on your account already uses `1001` or `1002`, change `namespace_id`.

## Smoke test

`/api/health` returns `{"ok":true}`. The cron runs every 30 minutes (`triggers.crons`).
