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

v1 is live at https://secret-santa.srisatyalokesh2-12.workers.dev. Sign-in, groups and joining, the draw, gift status, Hint & Guess, the reveal, account deletion and the scheduled jobs all work. Work is tracked in [GitHub issues](https://github.com/SriSatyaLokesh/open-secret-santa/issues); the build history is in the [implementation plan](docs/superpowers/plans/2026-12-04-secret-santa.md).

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
- Wishlist, about me and address are visible to the member and their Santa, and to project mates or the whole group only if the member chooses to share.
- Wishlist claims are visible only to the Santa who claimed, never the wishlist owner.
- Thread messages are visible only to the two people in the pair. The admin sees the text of a reported message, never its author.
- Never-pair lists and sit-out choices are visible only to the member.
- The admin sees counts, plus a missing-gift flag only if the giftee opted in, naming the giftee only.

## Tech stack and architecture

- One Cloudflare Worker serves both the API (Hono) and the React single-page app (static assets).
- Cloudflare D1 (SQLite) for storage.
- Google OAuth with PKCE, handled inside the Worker.
- A Cron Trigger every 30 minutes for the reveal and data purges.
- Vite, React, React Router and Tailwind for the web app; Vitest for tests.

Repository layout:

```
migrations/0001_init.sql   full schema
worker/                    API: auth, groups, draw, gifts, thread, account, cron
test/                      Vitest suites, including a privacy sweep
scripts/bench-draw.ts      draw CPU benchmark
web/                       React app (pages/, components/)
web/prototype/             static UI reference (not built)
```

## Local development

Requires Node 22 or newer.

```bash
npm install
cp .dev.vars.example .dev.vars   # fill in your Google OAuth values; keep APP_URL=http://localhost:8787
npm run db:migrate:local
npm run build                    # the Worker serves the built app from dist/
npm run dev:api                  # http://localhost:8787
npm test
npm run typecheck
```

**Skip Google locally:** `npm run dev` (build + Worker) and `npm run dev:api` both start the Worker with `DEV_LOGIN=1`. "Sign in with Google" then opens a local sign-in page (`/dev-sign-in`, styled like the rest of the app): enter any email to sign in as that user (an existing one, or a new one is created). It only works on a localhost / 127.0.0.1 address, and `DEV_LOGIN` is never set in `wrangler.jsonc`, so production always uses Google.

For hot reload of the web app, run `npm run dev:web` alongside `npm run dev:api`; Vite proxies `/api/` and `/auth/` to the Worker. For local sign-in, add `http://localhost:8787/auth/google/callback` as a redirect URI on your Google OAuth client.

## Self-hosting

Fork the repo, set secrets, deploy. You need a Cloudflare account and a Google Cloud project.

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
   Then set `APP_URL` under `vars` in `wrangler.jsonc` to your Worker URL. (`.dev.vars` overrides it to localhost for local development.)
5. Migrate the remote database and deploy:
   ```bash
   npm run db:migrate:remote && npm run deploy
   ```
   Smoke test: `/api/health` returns `{"ok":true}`, and signing in, creating a group and deleting your account work. To confirm a deletion, `npx wrangler d1 execute secret-santa --remote --command "SELECT count(*) FROM users"`.
6. Nothing to set up for rate limiting. The Worker limits `/api/join/*` itself through the `JOIN_RL` [rate limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) in `wrangler.jsonc`: 10 tries per minute per signed-in user, so 6-character join codes can't be brute-forced. No dashboard rule is needed (those need a zone, and `workers.dev` has none). Writes (POST/PUT/PATCH/DELETE) go through a second binding, `WRITE_RL`: 60 per minute per signed-in user. If another Worker on your account already uses rate limiting namespace `1001` or `1002`, change that binding's `namespace_id` to an unused integer.

CPU limit: Workers Free allows 10 ms of CPU per request. The draw benchmarks at about 4.4 ms p95 for 100 members. If your dashboard shows more, switch to Workers Paid.

## Docs

- [Contributor wiki](docs/wiki/Home.md)
- [Design spec](docs/superpowers/specs/2026-12-04-secret-santa-design.md)
- [Implementation plan](docs/superpowers/plans/2026-12-04-secret-santa.md)
- [Product research](docs/research/)
- [UI prototype](web/prototype/index.html)

## Contributing

Issues and pull requests are welcome; see [CONTRIBUTING](CONTRIBUTING.md). Before opening a PR, run `npm test` and `npm run typecheck`. Please do not propose ads, affiliate links or anything that lets an organizer see pairs.

## License

[MIT](LICENSE)
