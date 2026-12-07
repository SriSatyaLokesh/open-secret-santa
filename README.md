# Open Secret Santa

An ad-free gift-exchange web app for office teams, built India first. MIT licensed.

Repository: https://github.com/SriSatyaLokesh/open-secret-santa

## Why it is different

- **Hint & Guess.** Your Santa drops hints, you guess who it is from the member list, and the server tells you if you are right.
- **Matched with people you have worked with.** Members list their projects, and the draw pairs project-mates whenever it can, so a Santa knows something about their giftee.
- **Nobody left out.** Gift status is tracked on both sides, and a missing gift is flagged to the admin without unmasking anyone.
- **No ads, no affiliate links, no promo messages. Ever.**
- **The organizer cannot see who drew whom.** This is enforced by the server, and you can verify it because the code is open.

## Status

In active development, built in phases. See the [implementation plan](docs/superpowers/plans/2026-12-04-secret-santa.md). The public launch target is December 14, 2026.

Working today:

- Project scaffold (Cloudflare Worker, Hono, Vitest, TypeScript)
- D1 database schema and migration
- The draw engine, with a CPU benchmark (`scripts/bench-draw.ts`)
- Helpers for the guess cap, message validation and reveal time

In progress: Google sign-in, groups and joining, the draw API, gift status, the Hint & Guess thread, account deletion, the hourly cron job, and the web app. None of these should be treated as working yet.

## How it works for users

1. Create a group.
2. Share the invite link or join code.
3. Members fill in their card (projects, wishlist, about me, address).
4. The admin runs the draw.
5. Each Santa sees their giftee and drops hints.
6. The giftee guesses who their Santa is.
7. Both sides update the gift status.
8. Everyone is revealed at the end.

## Privacy model

Every API response is built per viewer. The server never sends a field and relies on the UI to hide it. The full table is in section 8 of the [design spec](docs/superpowers/specs/2026-12-04-secret-santa-design.md). In short:

- Nobody sees who drew whom before the reveal, except a Santa, who sees their own giftee, and a giftee who guessed correctly, who sees their own Santa. This includes the admin.
- Wishlist, about me and address are visible only to the member and their Santa.
- Wishlist claims are visible only to the Santa who claimed, never the wishlist owner.
- Thread messages are visible only to the two people in the pair. The admin sees the text of a reported message, never its author.
- Never-pair lists and sit-out choices are visible only to the member.
- The admin sees counts and who has not joined, plus a missing-gift flag only if the giftee opted in, naming the giftee only.

## Tech stack and architecture

- One Cloudflare Worker serves both the API (Hono) and the React single-page app (static assets).
- Cloudflare D1 (SQLite) for storage.
- Google OAuth with PKCE, handled inside the Worker.
- An hourly Cron Trigger for scheduled jobs.
- Vite, React, React Router and Tailwind for the web app; Vitest for tests.

Repository layout (`*` means it exists today; the rest is planned):

```
migrations/0001_init.sql   *  full schema
worker/
  index.ts, env.ts, http.ts *  app setup, types, helpers
  draw.ts, game.ts, time.ts *  pure draw engine and helpers
  auth.ts, groups.ts, drawRoutes.ts, gifts.ts,
  thread.ts, account.ts, cron.ts   planned
test/                      *  Vitest suites for the above
scripts/bench-draw.ts      *  draw CPU benchmark
web/prototype/             *  static UI reference (not built)
web/ (index.html, pages/, components/)   planned
```

## Local development

Requires Node 22 or newer.

```bash
npm install
cp .dev.vars.example .dev.vars   # then fill in your Google OAuth values
npm run db:migrate:local
npm run dev:api
npm test
npm run typecheck
```

The web dev server (`npm run dev:web`) is wired up in `package.json` but the web app does not exist yet. For local sign-in, create a Google OAuth client as described below and use `http://localhost:8787/auth/google/callback` as a redirect URI.

## Self-hosting

Fork the repo, set secrets, deploy. You need a Cloudflare account and a Google Cloud project. Note that sign-in is still in progress, so a deployed copy is not yet usable end to end.

1. Log in to Cloudflare:
   ```bash
   npx wrangler login
   ```
2. Create the database, choosing the location nearest your users:
   ```bash
   npx wrangler d1 create secret-santa --location apac
   ```
   Put the printed id into `database_id` in `wrangler.jsonc`. If Wrangler offers to edit the config for you, answer **no**. It adds a duplicate binding, and the code expects the binding to be named `DB`.
3. In Google Cloud Console, create an OAuth client of type **Web application**.
   - Authorized redirect URIs: `https://<worker>.<your-subdomain>.workers.dev/auth/google/callback` and `http://localhost:8787/auth/google/callback`
   - Scopes: `openid`, `email`, `profile`
   - Publish the consent screen to **In production**. In testing mode the number of users is capped and sign-ins expire after 7 days.
4. Store the credentials as secrets:
   ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```
   Then set `APP_URL` under `vars` in `wrangler.jsonc` to your Worker URL.
5. Migrate the remote database and deploy:
   ```bash
   npm run db:migrate:remote && npm run deploy
   ```
6. Nothing to set up for rate limiting. The Worker limits `/api/join/*` itself through the `JOIN_RL` [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) in `wrangler.jsonc`: 10 tries per minute per signed-in user, so 6-character join codes can't be brute-forced. No dashboard rule is needed (those need a zone, and `workers.dev` has none). If another Worker on your account already uses rate limiting namespace `1001`, change `namespace_id` to an unused integer.

CPU limit: Workers Free allows 10 ms of CPU per request. The draw benchmarks at about 4.4 ms p95 for 100 members. If your dashboard shows more, switch to Workers Paid.

## Docs

- [Design spec](docs/superpowers/specs/2026-12-04-secret-santa-design.md)
- [Implementation plan](docs/superpowers/plans/2026-12-04-secret-santa.md)
- [Product research](docs/research/)
- [UI prototype](web/prototype/index.html)

## Contributing

Issues and pull requests are welcome. Before opening a PR, run `npm test` and `npm run typecheck`. Please do not propose ads, affiliate links or anything that lets an organizer see pairs.

## License

[MIT](LICENSE)
