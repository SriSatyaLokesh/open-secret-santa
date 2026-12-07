# Secret Santa Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the Secret Santa web app (draw with project matching, Hint & Guess, two-sided gift status, blind organizer) publicly on Dec 14, 2026, for the owner's team draw on Dec 15.

**Architecture:** One Cloudflare Worker serves the React SPA from static assets and a Hono JSON API under `/api/*` and `/auth/*`. Data lives in Cloudflare D1 (SQLite) with plain SQL migrations. Google OAuth with PKCE is written directly with `fetch`; sessions are rows in D1. An hourly Cron Trigger handles the reveal and data cleanup. Every API response is shaped for the viewer on the server.

**Tech Stack:** TypeScript (strict), Cloudflare Workers + D1 + Cron Triggers, Wrangler, Hono, React + Vite + Tailwind + React Router, Vitest with `@cloudflare/vitest-pool-workers`.

**Spec:** `docs/superpowers/specs/2026-12-04-secret-santa-design.md` (read it first). Decisions log: `docs/research/decisions.md`.

## Global Constraints

- Feature freeze Dec 13, public launch Dec 14, owner's team draw Dec 15, 2026.
- Group size: 4–100 participants for a draw; join refused at 100 members.
- Hint & Guess only when the group has **6+ participants** and `game_on = 1`.
- Messages per thread: **10 per side** (Santa, giftee). Guess cap: `max(1, min(10, floor(c / 2)))`, where `c` = giftee's project-mates among participants, or all other participants if they have none. Guesses count inside the giftee's 10.
- Project matching counts only projects with **5+ participants**.
- Never return who-drew-whom to anyone except: a Santa gets their own giftee; a giftee gets their own Santa after a correct guess or after reveal. No endpoint ever returns the full pair list. Never unmask a message author to an admin.
- Reveal at **09:00 local** on `exchange_date` in the group's `timezone` (default `Asia/Kolkata`), or earlier by admin.
- Addresses purged 30 days after reveal; groups deleted 60 days after reveal.
- Hint and message bodies: text only, max **280** characters, reject any body containing `http://`, `https://` or `www.`.
- Sign-in: Google only. Hosted app is 18+; every `/api/*` route except `/api/me` and `/api/me/accept-terms` returns 403 `terms_required` until terms are accepted.
- No ads, no affiliate tags, no analytics scripts, no outbound email.
- Error body shape everywhere: `{ "error": { "code": string, "message": string } }`.
- **UI:** layouts per spec §6a; `web/prototype/screens/*.html` (on this branch) is the reference for structure, copy and states, and `web/prototype/tokens.css` + `shared.css` for tokens and the `.gift-tag`. Phone (375 px) and desktop (from 900 px, content max 1120 px) are both first-class. One pear primary button per view.
- **Commits:** author is the repo's configured git identity. **Never add `Co-authored-by: Claude`, "Generated with Claude Code" or any Claude attribution** to commit messages. Pass this rule to every subagent.

## Review Focus

1. **Two tabs send at the same moment** — with 9 Santa messages stored, three simultaneous sends must store exactly one and reject two with `limit_reached`. Same for guesses at the cap. Test in Task 7.
2. **An admin who is also a participant** probes every endpoint before reveal — must never receive any pair other than their own giftee. Test in Task 9.
3. **Draw can't be satisfied** (everyone sat out, 4 people with tight never-pair lists) — clear `draw_impossible`/`too_few`, nothing written, group still `open`. Test in Task 5.
4. **Joining at the wrong time** (after the draw, group already at 100, unknown code) — `group_locked`, `group_full`, `not_found`, no row written. Test in Task 4.
5. **Gift flow out of order** — giftee taps "I got it" before Santa marks sent; Santa deletes their account mid-exchange. State stays consistent and the giftee is flagged for a backup gift. Tests in Tasks 6 and 8.

---

## Phases

Re-dated 2026-12-07: no app code exists yet, so spec §10's Dec 4–6 slot has slipped. Freeze, launch and draw dates don't move. Each phase ends at a gate; don't start the next phase's server work until the gate passes. The web track (Phase 4) may start once Phase 2's gate passes, in parallel with Phase 3.

| Phase | Dates | Tasks | Gate (all must hold) |
|---|---|---|---|
| **1. Foundation** | Dec 7 | 0, 1, 2 + owner setup (Task 13 Steps 1–2) | `npm test` and `npm run typecheck` pass; draw bench p95 recorded and the Free-vs-Paid call made; Google OAuth client exists and is published to production; D1 database created |
| **2. Sign-in, groups, draw** | Dec 8 | 3, 4, 5 | Through the API alone: sign in, accept terms, create a group, join by code, run a draw, each Santa fetches only their own giftee |
| **3. Exchange and game** | Dec 9–10 | 6, 7, 8, 9 | Full server test suite green, including both concurrency tests (Task 7) and the privacy sweep (Task 9) |
| **4. Web app** | Dec 9–12 | 10 (from Dec 9), 11, 12 | Manual runs in Tasks 10–12 pass at 375 px and 1280 px; `npm run typecheck && npm run build && npm test` pass |
| **5. Ship** | Dec 12–15 | 13 (Steps 3–8) | Deployed to `workers.dev`; phone smoke test passes; draw CPU < 10 ms in the dashboard; Dec 13 colleague test done; launch Dec 14; owner's draw Dec 15 |

Owner setup moves to Phase 1 because it's outside the code path and is the only step that can block deploy for reasons the builder can't fix (Google console, Cloudflare account).

**If a phase gate slips by a day,** apply the cut order at the end of this plan before squeezing Phase 5. Phase 5 never shrinks below: deploy, phone smoke test, Dec 13 colleague test.

---

## File Structure

```
package.json, tsconfig.json, wrangler.jsonc, vite.config.ts, vitest.config.mts, .dev.vars.example, .gitignore
migrations/0001_init.sql          full schema
worker/
  index.ts        makeApp(deps) + default export {fetch, scheduled}
  env.ts          Env, AppDeps, Hono context types
  http.ts         fail(), json helpers, validators
  auth.ts         Google PKCE, sessions, requireUser, requireTerms
  draw.ts         pure draw engine + projectMates()
  game.ts         pure guessCap(), bodyAllowed()
  time.ts         pure revealAtUtc()
  groups.ts       group/membership/profile/wishlist routes
  drawRoutes.ts   run draw, certificate, giftee view, claims
  gifts.ts        sent/received/backup, admin board, reveal, my-santa, leaderboard
  thread.ts       messages, guesses, reports, admin moderation
  account.ts      me, accept terms, delete account
  cron.ts         runCron(env, now)
test/
  setup.ts        applies migrations
  helpers.ts      seed + session helpers
  *.test.ts       one per worker module
scripts/bench-draw.ts
web/
  index.html, main.tsx, api.ts, styles.css   (styles.css ports Hum tokens + .gift-tag from web/prototype)
  public/fonts/   chillax-500.woff2, chillax-600.woff2 (copied from web/prototype/fonts)
  components/     GiftTag.tsx, Countdown.tsx
  pages/: Landing, Privacy, Groups, NewGroup, Join, Group (tabs), MyCard, Giftee, Thread, Admin, Reveal
  prototype/      UI reference only (not imported, not built)
```

---

### Task 0: Scaffold, schema and test harness

**Files:**
- Create: `package.json`, `tsconfig.json`, `wrangler.jsonc`, `vitest.config.mts`, `.gitignore`, `.dev.vars.example`, `migrations/0001_init.sql`, `worker/env.ts`, `worker/http.ts`, `worker/index.ts`, `test/setup.ts`, `test/helpers.ts`, `test/health.test.ts`

**Interfaces:**
- Produces:
  - `type Env = { DB: D1Database; GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string; APP_URL: string }`
  - `type AppDeps = { googleFetch: typeof fetch; now: () => Date; rng: () => number }`
  - `type AppEnv = { Bindings: Env; Variables: { user: User; deps: AppDeps } }`, `type User = { id: string; email: string; name: string; acceptedTermsAt: string | null }`
  - `makeApp(deps?: Partial<AppDeps>): Hono<AppEnv>`; default export `{ fetch: makeApp().fetch, scheduled }`
  - `fail(c, status: number, code: string, message: string): Response`
  - `cryptoRng(): number` (in `env.ts`) — uniform [0,1) from `crypto.getRandomValues`
  - test helpers: `createUser(name: string): Promise<User & { cookie: string }>`, `api(user | null, method, path, body?, deps?): Promise<{ status: number; body: any }>` calling `makeApp(deps).request(path, init, env)`

- [x] **Step 1: Commit the existing docs** (done in `aa68186`)

- [ ] **Step 2: Create project files**

`package.json` scripts: `"dev:api": "wrangler dev"`, `"dev:web": "vite"`, `"build": "vite build"`, `"test": "vitest run"`, `"typecheck": "tsc --noEmit"`, `"deploy": "vite build && wrangler deploy"`, `"db:migrate:local": "wrangler d1 migrations apply secret-santa --local"`, `"db:migrate:remote": "wrangler d1 migrations apply secret-santa --remote"`. Install current versions of: `hono`; dev: `wrangler`, `typescript`, `vitest`, `@cloudflare/vitest-pool-workers`, `@cloudflare/workers-types`, `vite`, `@vitejs/plugin-react`, `react`, `react-dom`, `react-router-dom`, `tailwindcss`, `@tailwindcss/vite`, `@types/react`, `@types/react-dom`.

`wrangler.jsonc`:

```jsonc
{
  "name": "secret-santa",
  "main": "worker/index.ts",
  "compatibility_date": "2026-11-15",
  "assets": { "directory": "./dist", "not_found_handling": "single-page-application", "run_worker_first": ["/api/*", "/auth/*"] },
  "d1_databases": [{ "binding": "DB", "database_name": "secret-santa", "database_id": "REPLACE_AFTER_d1_create", "migrations_dir": "migrations" }],
  "triggers": { "crons": ["0 * * * *"] },
  "vars": { "APP_URL": "http://localhost:8787" }
}
```

`.dev.vars.example`: `GOOGLE_CLIENT_ID=` and `GOOGLE_CLIENT_SECRET=`. `.gitignore`: `node_modules`, `dist`, `.wrangler`, `.dev.vars`.

`vitest.config.mts`: copy the shape of `fixtures/vitest-plugin-examples/d1/vitest.config.mts` from the `cloudflare/workers-sdk` repo at the installed plugin version. Point it at `wrangler.jsonc`, add binding `TEST_MIGRATIONS = await readD1Migrations("migrations")`, `setupFiles: ["test/setup.ts"]`. Note: since plugin 0.13, `env` comes from `cloudflare:workers`, not `cloudflare:test`.

`test/setup.ts`:

```ts
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
await applyD1Migrations(env.DB, env.TEST_MIGRATIONS);
```

- [ ] **Step 3: Write `migrations/0001_init.sql`**

```sql
CREATE TABLE users (id TEXT PRIMARY KEY, google_sub TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT NOT NULL,
  accepted_terms_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE,
  budget_min INTEGER NOT NULL, budget_max INTEGER NOT NULL, house_rules TEXT NOT NULL DEFAULT '',
  exchange_date TEXT NOT NULL, timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata', reveal_at TEXT NOT NULL,
  game_on INTEGER NOT NULL DEFAULT 1,
  draw_state TEXT NOT NULL DEFAULT 'open' CHECK (draw_state IN ('open','drawn','locked','revealed')),
  participants_at_draw INTEGER, revealed_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE group_members (group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin','member')), sat_out INTEGER NOT NULL DEFAULT 0,
  game_opt_out INTEGER NOT NULL DEFAULT 0, leaderboard_opt_in INTEGER NOT NULL DEFAULT 0,
  opened_match_at TEXT, joined_at TEXT NOT NULL, PRIMARY KEY (group_id, user_id));
CREATE TABLE projects (id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE, name TEXT NOT NULL);
CREATE UNIQUE INDEX projects_group_name ON projects (group_id, lower(name));
CREATE TABLE member_projects (group_id TEXT NOT NULL, user_id TEXT NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id, project_id), FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE);
CREATE TABLE member_cards (group_id TEXT NOT NULL, user_id TEXT NOT NULL, about TEXT NOT NULL DEFAULT '',
  allergies TEXT NOT NULL DEFAULT '', please_no TEXT NOT NULL DEFAULT '', address TEXT,
  PRIMARY KEY (group_id, user_id), FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE);
CREATE TABLE wishlist_items (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, user_id TEXT NOT NULL, title TEXT NOT NULL,
  link TEXT, price INTEGER, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
  FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE);
CREATE TABLE claims (item_id TEXT PRIMARY KEY REFERENCES wishlist_items(id) ON DELETE CASCADE,
  santa_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL);
CREATE TABLE never_pair (group_id TEXT NOT NULL, user_id TEXT NOT NULL, other_id TEXT NOT NULL,
  PRIMARY KEY (group_id, user_id, other_id), FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE);
CREATE TABLE assignments (id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  santa_id TEXT REFERENCES users(id) ON DELETE SET NULL, giftee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sent_at TEXT, hint_on_send TEXT, received_at TEXT, received_note TEXT,
  guessed_correct_at TEXT, backup_needed INTEGER NOT NULL DEFAULT 0, thread_closed INTEGER NOT NULL DEFAULT 0,
  UNIQUE (group_id, giftee_id), UNIQUE (group_id, santa_id));
CREATE TABLE messages (id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('santa','giftee')),
  kind TEXT NOT NULL CHECK (kind IN ('hint','question','answer','guess')),
  body TEXT NOT NULL DEFAULT '', guess_member_id TEXT, guess_correct INTEGER,
  hidden INTEGER NOT NULL DEFAULT 0, reported INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX messages_assignment ON messages (assignment_id, sender_role);
```

Gift state is derived, not stored: `confirmed` = `sent_at` and `received_at` set; `received` = only `received_at`; `sent` = only `sent_at`; `not_sent` = neither; `overdue` = no `received_at` and `now >= reveal_at − 48h`.

- [ ] **Step 4: Write failing `test/health.test.ts`**

```ts
it("health", async () => {
  const r = await api(null, "GET", "/api/health");
  expect(r.status).toBe(200);
  expect(r.body).toEqual({ ok: true });
});
```

- [ ] **Step 5: Run `npm test` — expect FAIL (no app)**

- [ ] **Step 6: Implement `env.ts`, `http.ts`, `index.ts` (with `GET /api/health`), `test/helpers.ts`.** `createUser` inserts a user with `accepted_terms_at` set, inserts a session row (`id` = SHA-256 hex of a random token) and returns `cookie: "ss_session=<token>"`. `index.ts` sets `c.set("deps", {...defaults, ...deps})` in a first middleware; defaults are `{ googleFetch: fetch, now: () => new Date(), rng: cryptoRng }`.

- [ ] **Step 7: Run `npm test` and `npm run typecheck` — expect PASS**

- [ ] **Step 8: Commit** `git commit -m "chore: scaffold worker, D1 schema and test harness"`

---

### Task 1: Draw engine (pure) and CPU benchmark

**Files:**
- Create: `worker/draw.ts`, `test/draw.test.ts`, `scripts/bench-draw.ts`

**Interfaces:**
- Produces:

```ts
export type Rng = () => number;
export interface DrawInput { participants: string[]; projects: Record<string, string[]>; neverPair: Array<[string, string]> }
export type DrawResult =
  | { ok: true; pairs: Array<{ santa: string; giftee: string }>; projectPairs: number }
  | { ok: false; reason: "too_few" | "impossible" };
export function countedProjects(input: DrawInput): string[][];          // member lists of projects with >= 5 participants
export function projectMates(userId: string, input: DrawInput): Set<string>;
export function draw(input: DrawInput, rng: Rng, budget?: { attempts: number; maxSteps: number }): DrawResult;
```

Default budget `{ attempts: 30, maxSteps: 20_000 }`.

- [ ] **Step 1: Write failing tests** in `test/draw.test.ts`. Use a seeded `mulberry32(seed)` RNG defined in the test file. Generate 200 random inputs (n from 4 to 100, 0–12 projects of size 2–15, 0–n/4 never-pair pairs), then assert for every `ok` result:
  - every participant appears exactly once as santa and once as giftee
  - no `santa === giftee`
  - no pair is in `neverPair` in either direction
  - no mutual pair (A→B and B→A)
  - `projectPairs` equals the count of pairs where giftee ∈ `projectMates(santa)`

  Plus named cases:
  - `draw({participants: ["a","b","c"], ...})` → `{ ok: false, reason: "too_few" }`
  - 4 people where `a` never-pairs with `b`, `c` and `d` → `{ ok: false, reason: "impossible" }`
  - one project of 10 among 10 participants, no never-pair → `projectPairs === 10`
  - one project of 3 among 8 → `countedProjects` is empty and `projectMates("a")` is empty
  - same input and same seed → identical result

- [ ] **Step 2: Run `npx vitest run test/draw.test.ts` — expect FAIL**

- [ ] **Step 3: Implement `worker/draw.ts`.** Algorithm (not determined by the tests):

```
if participants < 4 → too_few
allowed(s, g) = s != g && !neverPair(s,g) && !neverPair(g,s)
best = null
repeat attempts times (stop early if total steps > maxSteps):
  order = shuffle(participants, rng)
  DFS over order: for santa at index i, candidates = untaken giftees g with allowed(santa,g)
     and not (assigned[g] == santa)                // no mutual pair
     ordered: shuffled project-mates first, then shuffled others
  on full assignment: score = pairs where giftee ∈ projectMates(santa); keep if > best.score
  if best.score == participants → stop
return best ? ok : impossible
```

- [ ] **Step 4: Run tests — expect PASS**

- [ ] **Step 5: Write `scripts/bench-draw.ts`.** It runs `draw` 200 times on 100 participants with 10 projects of size 10 and `cryptoRng`, then prints median and p95 milliseconds. Run `npx -y tsx scripts/bench-draw.ts`. **Pass:** p95 < 5 ms on a laptop, which leaves headroom for the 10 ms Workers CPU limit. If it fails, lower `attempts` to 10. If it still fails, switch the account to Workers Paid (owner approved). Record the numbers in the commit message.

- [ ] **Step 6: Commit** `git commit -m "feat: draw engine with project matching (bench p95 = Xms)"`

---

### Task 2: Pure helpers — guess cap, message body, reveal time

**Files:**
- Create: `worker/game.ts`, `worker/time.ts`, `test/game.test.ts`, `test/time.test.ts`

**Interfaces:**
- Produces:
  - `guessCap(c: number): number` → `max(1, min(10, floor(c / 2)))`
  - `bodyAllowed(body: string): boolean` → trimmed length 1–280, no `http://`, `https://` or `www.` (case-insensitive)
  - `revealAtUtc(exchangeDate: string /* YYYY-MM-DD */, timeZone: string): string` → ISO UTC of 09:00 local

- [ ] **Step 1: Write failing tests**
  - `guessCap`: `[0→1, 1→1, 4→2, 8→4, 19→9, 20→10, 99→10]`
  - `bodyAllowed`: `"I drink chai"` → true, `""` → false, 281 × `"a"` → false, `"see https://x.com"` → false, `"WWW.foo"` → false
  - `revealAtUtc("2026-12-24","Asia/Kolkata") === "2026-12-24T03:30:00.000Z"`, `revealAtUtc("2026-12-24","America/New_York") === "2026-12-24T14:00:00.000Z"`, `revealAtUtc("2026-12-24","UTC") === "2026-12-24T09:00:00.000Z"`
- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement.** For `revealAtUtc`, guess `Date.UTC(y, m-1, d, 9)`, read that instant's wall-clock in `timeZone` with `Intl.DateTimeFormat(...).formatToParts`, then correct by the difference (one correction pass is enough for whole-hour and half-hour zones).
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** `git commit -m "feat: guess cap, message validation and reveal time helpers"`

---

### Task 3: Google sign-in, sessions, terms gate

**Files:**
- Create: `worker/auth.ts`, `worker/account.ts` (only `GET /api/me` and `POST /api/me/accept-terms` in this task), `test/auth.test.ts`
- Modify: `worker/index.ts` (mount routes and middleware)

**Interfaces:**
- Consumes: `AppEnv`, `AppDeps.googleFetch`, `fail`
- Produces:
  - `GET /auth/google/start` → 302 to `https://accounts.google.com/o/oauth2/v2/auth` with `response_type=code`, `client_id`, `redirect_uri=${APP_URL}/auth/google/callback`, `scope=openid email profile`, `state`, `code_challenge` (S256), `code_challenge_method=S256`. Sets cookie `ss_oauth=<state>.<verifier>; Path=/auth; HttpOnly; Secure; SameSite=Lax; Max-Age=600`. Optional `?next=/join/ABC123` stored in the cookie as a third segment; only paths starting with `/` and not `//` are kept.
  - `GET /auth/google/callback?code&state` → POST to `https://oauth2.googleapis.com/token` (grant_type, code, redirect_uri, code_verifier, client_id, client_secret) using `deps.googleFetch`. Decode the `id_token` payload (base64url JSON); require `aud === GOOGLE_CLIENT_ID`, `iss` ∈ {`https://accounts.google.com`, `accounts.google.com`} and `email_verified === true`. Upsert the user by `google_sub`, create a session (30 days), set `ss_session=<token>; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`, then 302 to `next` or `/groups`.
  - `POST /auth/logout` → deletes the session and clears the cookie.
  - `requireUser` middleware → 401 `unauthenticated`; sets `c.var.user`.
  - `requireTerms` middleware → 403 `terms_required` when `acceptedTermsAt` is null.
  - `GET /api/me` → `{ id, email, name, acceptedTermsAt }`; `POST /api/me/accept-terms` → `{ ok: true }`.

- [ ] **Step 1: Write failing tests**
  - start: 302, the Location host is `accounts.google.com`, `code_challenge_method=S256`, and the `ss_oauth` cookie is set.
  - callback with a fake `googleFetch` returning `{ id_token: <unsigned JWT with aud/iss/email_verified/sub/email/name> }`: 302, `ss_session` cookie set, users row exists. A second callback with the same `sub` creates no new user.
  - callback with a mismatched `state` → 400 `invalid_state`; with `aud` wrong → 401 `invalid_token`; with `email_verified: false` → 401 `invalid_token`.
  - `next=//evil.com` → redirect to `/groups`.
  - `GET /api/me` without a cookie → 401; with an expired session → 401.
  - a user without terms calling `GET /api/groups` → 403 `terms_required`; after accept-terms → 200.
- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement** following the PKCE reference flow: 32 random bytes hex as the verifier, SHA-256 base64url as the challenge. Store `sessions.id` as the SHA-256 hex of the cookie token. The ID token isn't signature-checked because it comes straight from Google's token endpoint over TLS.
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** `git commit -m "feat: Google sign-in with PKCE, sessions and terms gate"`

---

### Task 4: Groups, joining, projects, card, wishlist

**Files:**
- Create: `worker/groups.ts`, `test/groups.test.ts`
- Modify: `worker/index.ts`

**Interfaces:**
- Consumes: `requireUser`, `requireTerms`, `revealAtUtc`
- Produces (all under `requireUser` + `requireTerms`; non-members get 404 `not_found`):
  - `POST /api/groups` `{ name, budgetMin, budgetMax, houseRules?, exchangeDate, timezone?, gameOn? }` → `{ id, code }`. The creator becomes `admin`. `code` is 6 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, retried on collision. Validation: name 1–60 chars, `0 < budgetMin <= budgetMax`, `exchangeDate` is a valid future date.
  - `GET /api/groups` → `[{ id, name, role, drawState, exchangeDate }]`
  - `GET /api/groups/:id` → `{ id, name, code, budgetMin, budgetMax, houseRules, exchangeDate, timezone, revealAt, gameOn, drawState, role, memberCount, certificate: null | { participants: number } }`
  - `GET /api/join/:code` (no terms gate, auth required) → `{ name, budgetMin, budgetMax, exchangeDate, memberCount }`
  - `POST /api/join/:code` → `{ id }`. Errors: unknown code → 404 `not_found`; `drawState != 'open'` → 409 `group_locked`; 100 members → 409 `group_full`; already a member → 200 with the same `id`.
  - `GET /api/groups/:id/members` → `[{ id, name }]` (names only, used by the never-pair and guess pickers)
  - `GET /api/groups/:id/projects` → `[{ id, name }]`; `POST /api/groups/:id/projects { name }` → `{ id, name }`. Returns the existing project on a case-insensitive name match.
  - `GET /api/groups/:id/me` → `{ projects: string[], card: { about, allergies, pleaseNo, address }, wishlist: [{ id, title, link, price, notes }], neverPair: string[], sitOut, gameOptOut, leaderboardOptIn }`
  - `PUT /api/groups/:id/me` with any subset of `{ projects, card, neverPair, sitOut, gameOptOut, leaderboardOptIn }`. `projects`, `neverPair` and `sitOut` return 409 `group_locked` once `drawState != 'open'`.
  - `POST /api/groups/:id/wishlist { title, link?, price?, notes? }` → item; `DELETE /api/groups/:id/wishlist/:itemId` (owner only). `link` must start with `https://` or is dropped.
  - `PATCH /api/groups/:id { name?, budgetMin?, budgetMax?, houseRules?, exchangeDate?, gameOn? }` (admin only; recomputes `reveal_at`)

- [ ] **Step 1: Write failing tests**
  - create, then list shows `role: "admin"`
  - join with the code → member; a second join → idempotent
  - joining after `draw_state = 'drawn'` → 409 `group_locked`
  - joining at 100 members → 409 `group_full` (seed 100 members directly)
  - unknown code → 404
  - non-member `GET /api/groups/:id` → 404
  - projects: `"Payments"` then `"payments"` → same id
  - `PUT me` with `sitOut` after the draw → 409
  - wishlist `link: "javascript:alert(1)"` → stored as null
  - `revealAt` for exchange date 2026-12-24 → `"2026-12-24T03:30:00.000Z"`
- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** `git commit -m "feat: groups, joining, projects, cards and wishlists"`

---

### Task 5: Draw API, certificate, giftee view, claims

**Files:**
- Create: `worker/drawRoutes.ts`, `test/drawRoutes.test.ts`
- Modify: `worker/index.ts`

**Interfaces:**
- Consumes: `draw`, `projectMates`, `deps.rng`
- Produces:
  - `POST /api/groups/:id/draw` (admin) → `{ participants: number }`. Builds `DrawInput` from members with `sat_out = 0`, their projects and never-pair rows. If `drawState == 'drawn'`, deletes the old assignments first. On failure: 422 `too_few` or `draw_impossible`, nothing written. `locked`/`revealed` → 409 `group_locked`. Writes all assignments plus `draw_state='drawn'` and `participants_at_draw` in **one `DB.batch()`**.
  - `GET /api/groups/:id/giftee` (Santa) → `{ giftee: { id, name, card, wishlist: [{ id, title, link, price, notes, buyingByMe: boolean }] }, gift: { state, sentAt, hintOnSend, receivedAt, receivedNote, overdue } }`. The first call sets `opened_match_at`; if `draw_state='drawn'` it becomes `locked`. Never say whether the match came from a shared project. Not drawn → 409 `not_ready`; a participant who sat out → 404.
  - `POST /api/groups/:id/claims { itemId }` → 201, idempotent (a repeat returns 200). Marks "I'm buying this" as the Santa's private note; each giftee has exactly one Santa, so there is no collision case. The item must belong to the caller's giftee, else 404. `DELETE /api/groups/:id/claims/:itemId` → 204.

- [ ] **Step 1: Write failing tests**
  - 5 members, run draw → `{ participants: 5 }`; group shows `certificate: { participants: 5 }`.
  - 3 members → 422 `too_few`, `drawState` still `open`, 0 assignment rows.
  - 4 members with never-pairs making it impossible → 422 `draw_impossible`, 0 rows.
  - re-run before anyone opens → new pairs, still 5 rows. After one member calls `/giftee` → re-run returns 409 `group_locked`.
  - a non-admin calling draw → 403 `forbidden`.
  - giftee response contains the address of the giftee only; the response JSON has no `santa`/`santa_id` keys anywhere (deep key scan).
  - the wishlist owner's own `GET /me` wishlist has no `buyingByMe` or claim field.
  - claiming the same item twice → 201 then 200, one row; claiming an item that is not the caller's giftee's → 404.
- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** `git commit -m "feat: draw endpoint, certificate, giftee view and claims"`

---

### Task 6: Gift status, backup flag, admin board, reveal, leaderboard

**Files:**
- Create: `worker/gifts.ts`, `test/gifts.test.ts`
- Modify: `worker/index.ts`

**Interfaces:**
- Consumes: `bodyAllowed`, `deps.now`
- Produces:
  - `POST /api/groups/:id/sent { hint? }` (Santa) → sets `sent_at` (and `hint_on_send` if `bodyAllowed`; otherwise 400 `invalid_body`). Second call → 409 `already_sent`.
  - `POST /api/groups/:id/received { note? }` (giftee; works before `sent`) → sets `received_at`, `received_note` (`bodyAllowed` if present).
  - `GET /api/groups/:id/my-gift` (giftee) → `{ state, hintOnSend, receivedAt, overdue, canRequestBackup }`. No Santa identity before reveal or a correct guess.
  - `POST /api/groups/:id/backup-request` (giftee) → allowed only when `overdue`; sets `backup_needed=1`. Otherwise 409 `not_overdue`.
  - `GET /api/groups/:id/board` (admin) → `{ joined, sittingOut, opened, sent, received, confirmed, overdue, notOpened: [{ id, name }], needsBackup: [{ id, name }] }`. Counts come from aggregate queries; `needsBackup` names **giftees** only.
  - `POST /api/groups/:id/reveal` (admin) → `draw_state='revealed'`, `revealed_at=now`.
  - `GET /api/groups/:id/my-santa` → before reveal and no correct guess: 409 `not_revealed`; after: `{ santa: { id, name } | null }` (null if the Santa deleted their account).
  - `GET /api/groups/:id/leaderboard` → before reveal 409 `not_revealed`; after: `{ detectives: [{ name, guesses }], hidden: [{ name }] }`. `detectives` = opted-in giftees with `guessed_correct_at`, ordered by guesses used ascending. `hidden` = opted-in Santas never guessed.

- [ ] **Step 1: Write failing tests**
  - received before sent → state `received`; then sent → `confirmed`.
  - hint with a URL → 400 `invalid_body`.
  - `now` = reveal_at − 47h with nothing received → `overdue: true`; backup-request → board `needsBackup` lists the giftee's name. At reveal_at − 49h → `overdue: false`, and backup-request → 409.
  - board as a non-admin → 403; board JSON has no key containing `santa`.
  - my-santa before reveal → 409; after the admin reveals → returns the Santa.
  - leaderboard before reveal → 409.
- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement** (inject `now` via `deps.now` in tests)
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** `git commit -m "feat: two-sided gift status, backup flag, admin board, reveal"`

---

### Task 7: Hint & Guess thread and moderation

**Files:**
- Create: `worker/thread.ts`, `test/thread.test.ts`
- Modify: `worker/index.ts`

**Interfaces:**
- Consumes: `guessCap`, `projectMates`, `bodyAllowed`
- Produces:
  - `GET /api/groups/:id/thread?as=santa|giftee` → `{ messages: [{ id, from: "me"|"them", kind, body, guess?: { memberId, correct } }], left: { mine: number, guesses: number | null }, gameOn: boolean, closed: boolean }`. Hidden messages are returned as `{ id, from, kind, body: "", hidden: true }`. `guesses` is null when the game is off for this pair.
  - `POST /api/groups/:id/thread { as, kind, body?, guessMemberId? }` →
    - Santa may send `hint` | `answer`; giftee may send `question` | `guess`.
    - `guess` requires a game-on pair: `game_on=1`, `participants_at_draw >= 6`, and giftee `game_opt_out=0`. Otherwise 409 `game_off`. It also requires `guessMemberId` to be another participant who isn't the guesser; else 400.
    - The insert is **one SQL statement**: `INSERT INTO messages (...) SELECT ... WHERE (SELECT count(*) FROM messages WHERE assignment_id=? AND sender_role=?) < 10` and, for guesses, `AND (SELECT count(*) ... kind='guess') < :cap AND (SELECT guessed_correct_at FROM assignments WHERE id=?) IS NULL`. Zero rows changed → 409 `limit_reached`.
    - Guess result: `guess_correct = (guessMemberId == santa_id)`. If correct, set `assignments.guessed_correct_at` in the same `DB.batch()`. Response `{ id, correct?: boolean }`; on correct also `{ santa: { id, name } }`.
    - `thread_closed=1` → 409 `thread_closed`. Not drawn → 409 `not_ready`.
  - Cap `c` = `projectMates(giftee, input)` size where input is rebuilt from the group's participants and projects; if 0, `participants_at_draw − 1`.
  - `POST /api/messages/:messageId/report` (the recipient only) → `reported=1`.
  - `GET /api/groups/:id/admin/reports` (admin) → `[{ messageId, body, createdAt }]`. **No author, no assignment id.**
  - `POST /api/groups/:id/admin/messages/:messageId/hide` and `.../close-thread` (admin) → set `hidden=1` / `assignments.thread_closed=1`.
  - Spec §7.5 lists "mute". It's dropped: the server sends no notifications, so there is nothing to mute. Report, hide and close cover moderation.

- [ ] **Step 1: Write failing tests** (group of 6 participants, game on)
  - Santa sends 10 hints → 11th is 409 `limit_reached`.
  - **Concurrency:** with 9 stored, `Promise.all` of 3 sends → exactly 1 succeeds, 2 return 409, and the DB count is 10.
  - giftee with 1 project-mate in an 8-person counted project (c = 7) → cap 3; the 4th guess → 409.
  - **Concurrency at the guess cap:** at cap−1, 2 parallel guesses → 1 succeeds.
  - a correct guess returns the Santa's name; any guess afterwards → 409 `limit_reached`.
  - a group of 5 → `guess` returns 409 `game_off`; questions still work.
  - a giftee who opted out → `game_off`.
  - Santa can't send `guess`/`question` (400); giftee can't send `hint` (400).
  - the admin reports list has no `author`/`sender`/`assignment` keys; after hiding, the thread shows `hidden: true` with an empty body.
  - a non-recipient reporting → 403.
- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** `git commit -m "feat: Hint & Guess thread with atomic caps and moderation"`

---

### Task 8: Account deletion and cron

**Files:**
- Create: `worker/cron.ts`, `test/cron.test.ts`, `test/account.test.ts`
- Modify: `worker/account.ts`, `worker/index.ts` (export `scheduled`)

**Interfaces:**
- Produces:
  - `DELETE /api/me` → before deleting the user, in one `DB.batch()`:
    1. Set `backup_needed=1` on assignments where `santa_id = me` and the group isn't revealed.
    2. For each group where I'm admin, promote the earliest-joined other member to admin. If there's none, delete the group.
    3. Delete the user (cascades handle the rest).

    Clears the session cookie and returns `{ ok: true }`.
  - `runCron(env: Env, now: Date): Promise<{ revealed: number; addressesPurged: number; groupsDeleted: number; sessionsDeleted: number }>`:
    - reveal groups with `reveal_at <= now` and `draw_state IN ('drawn','locked')`
    - null out `member_cards.address` for groups with `revealed_at <= now − 30d`
    - delete groups with `revealed_at <= now − 60d`
    - delete sessions with `expires_at <= now`
  - `scheduled(event, env, ctx)` calls `ctx.waitUntil(runCron(env, new Date(event.scheduledTime)))`.

- [ ] **Step 1: Write failing tests**
  - a Santa deletes their account mid-exchange → the giftee's board entry appears in `needsBackup`; my-santa after reveal → `{ santa: null }`.
  - the sole admin deletes → the next member becomes admin; an admin alone → the group is gone.
  - cron at `reveal_at − 1m` → nothing revealed; at `reveal_at` → `revealed: 1`.
  - addresses: still present at revealed_at + 29d, null at + 30d. Group deleted at + 60d.
- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** `git commit -m "feat: account deletion with backup flag, hourly cron"`

---

### Task 9: Privacy test sweep

**Files:**
- Create: `test/privacy.test.ts`

**Interfaces:**
- Consumes: every route above

- [ ] **Step 1: Write the sweep.** Seed a 7-person drawn group where the **admin is also a participant**. Each member has a card, an address, wishlist items with claims, never-pairs and projects. Then, as each of {admin, member, outsider}, call every GET route from Tasks 4–7 and collect all JSON. Assert, one test per row of spec §8:
  - Who drew whom: across all of a user's responses, the only pair ids present are (me → my giftee). No response contains another member's Santa or giftee id next to a pair-like key. Check by asserting no key matching `/santa/i` holds any id other than one the caller is allowed to see.
  - Addresses: the string `ADDR-<userId>` appears only in responses to that user and to that user's Santa.
  - Claims: the wishlist owner never sees whether an item is being bought.
  - Never-pair and sit-out: only in the owner's `/me`.
  - Projects: visible to all members (expected).
  - Thread: an outsider and the admin (when not in the pair) get 404 on someone else's thread.
  - Board: aggregate numbers only, plus `notOpened` and `needsBackup` names.
  - Outsider: every group route → 404.
- [ ] **Step 2: Run `npm test`** — any failure is a real privacy bug: fix it in the owning route file, never in the test.
- [ ] **Step 3: Commit** `git commit -m "test: server-side privacy sweep across roles"`

---

### Task 10: Web app — shell, sign-in, groups, joining

**Files:**
- Create: `vite.config.ts`, `web/index.html`, `web/main.tsx`, `web/api.ts`, `web/styles.css`, `web/components/GiftTag.tsx`, `web/components/Countdown.tsx`, `web/public/fonts/*`, `web/pages/Landing.tsx`, `web/pages/Privacy.tsx`, `web/pages/Groups.tsx`, `web/pages/NewGroup.tsx`, `web/pages/Join.tsx`

**Interfaces:**
- Consumes: routes from Tasks 3–4
- Produces: `api<T>(method: string, path: string, body?: unknown): Promise<T>`, which throws `ApiError { status, code, message }`. A 401 redirects to `/?next=<current path>`; a 403 `terms_required` shows the terms screen.

`vite.config.ts`: `root: "web"`, `build.outDir: "../dist"`, `emptyOutDir: true`, React and Tailwind plugins, dev proxy `/api` and `/auth` → `http://localhost:8787`.

Routes: `/` Landing, `/privacy`, `/groups`, `/groups/new`, `/join/:code`, `/g/:id` (Task 11).

Shared UI first: `web/styles.css` ports `tokens.css`, `base.css` and the shared pieces of `shared.css` (card-stock `.btn`, `.card`, `.pill`, `.field`, `.gift-tag` with `--still`/`--coral`, the `prefers-reduced-motion` block), and the Tailwind theme maps to those tokens. `GiftTag.tsx`: `<GiftTag variant?: "swing" | "still" | "coral">` wraps its children in the tag. Only a hero tag's first render swings; re-renders use `still`.

Screens (reference file in brackets):
- **Landing** [`landing.html`]: the sign-in card is a hero gift tag ("Sign in with Google" → `/auth/google/start?next=...`). The terms screen is the same tag flipped. Desktop: "How it works" (3 steps) on the left, the tag on the right.
- **Groups** [`groups.html`, two doors]: a "Start a group" door (→ `/groups/new`) and a "Have a code?" door (6-character input → `/join/:code`). "Your groups" below as still tags (name, role, draw state, swap date). Desktop: doors in a 360 px left column, tags in a 2-column grid. Empty state: doors only.
- **NewGroup**: the form, then the invite as a hero gift tag.
- **Join** [`join.html`, one question per screen]: a step bar, then one tag at a time: (1) invite preview (group, budget, date, who's in) and "Join", (2) your projects, (3) one first wish or "about me", (4) done, a coral tag → `/g/:id`. Steps 2 and 3 can be skipped. Centred 560 px column on desktop.

Copy: the app name is **Secret Santa**. Landing tagline: "Draw names, drop hints, guess your Santa. No ads, and even the host can't peek." The terms screen states 18+, what data is stored, the 30/60-day deletion and the "no ads, no affiliate links" promise, with an "I agree" button.

New group form: name, budget min and max in ₹, house rules, exchange date (`<input type="date">`), game on/off. On success, show the invite link `${location.origin}/join/${code}`, the code, a "Share on WhatsApp" link `https://wa.me/?text=` + an encoded message, and a copy button.

Join errors are shown in plain words ("This group has already drawn names. Ask the organizer to add you next time.").

- [ ] **Step 1:** Build the shared styles and `GiftTag`, then the pages above, matching each reference file's structure and every state it shows (full, empty, loading skeleton, error). Build them for phone and desktop (test at 375, 900 and 1280 px width; desktop gets its own column layout from 900 px), with visible focus states and labelled inputs.
- [ ] **Step 2:** Run `npm run typecheck && npm run build` — expect success.
- [ ] **Step 3:** Run `npm run dev:api` and `npm run dev:web`, then check manually at 375 px and 1280 px: sign in with a test Google account, accept terms, create a group, open the invite link in a second browser profile, join. Record any bug, fix it, re-check.
- [ ] **Step 4: Commit** `git commit -m "feat(web): landing, sign-in, groups and joining"`

---

### Task 11: Web app — group page (card, giftee, admin)

**Files:**
- Create: `web/pages/Group.tsx`, `web/pages/MyCard.tsx`, `web/pages/Giftee.tsx`, `web/pages/Admin.tsx`

**Interfaces:**
- Consumes: routes from Tasks 4, 5, 6

`/g/:id` tabs: **My card** | **My giftee** (after the draw) | **Hint & Guess** (after the draw; Task 12) | **Admin** (admin only).

- **My card** [`card.html`, checklist]: a progress meter and one accordion section per part, each labelled with who sees it. A live "What my Santa sees" still gift tag (wishlist, about, allergies, please-no; never the address) updates as you type. Desktop: progress rail on the left, accordion in the centre, preview tag in a sticky right column from 1100 px. One pear button: "Save my card". Parts:
  - project multi-select from `GET projects`, with "+ Add project"
  - About me, allergies, "please no", address (labelled "Only your Santa sees this")
  - wishlist editor
  - never-pair picker from `GET members`
  - "Sit this one out" toggle, game opt-out, leaderboard opt-in

  Locked fields are disabled after the draw, with a reason.
- **My giftee** [`giftee.html`, tabs with countdown]: a hero gift tag "To: <name>", then tabs **Read first** (allergies and "please no" in a red callout, about, budget band and house rules, address) | **Wishlist** (an "I'm buying this" toggle per item) | **Send it**. Desktop: a sticky still tag on the right with the days-left countdown and the single "Mark as sent"; on phone "Mark as sent" lives in the Send it tab.
  - "Mark as sent" opens a sheet with the shipping-anonymity checklist ("Remove your name from the gift note", "Turn off your name in the Amazon/Flipkart gift message", "Use the group code instead of your return address") and an optional hint (280 chars)
  - status line plus the "Don't open until <date>" countdown
- **Received** (on My card after the draw): "I got it" with optional note; "Request a backup gift" shown only when `canRequestBackup`.
- **Admin** [`admin.html`, status board]: the certificate is the hero coral gift tag (before the draw, the "Run the draw" panel is the hero tag), then 7 count tiles (joined, sitting out, opened, sent, received, confirmed, overdue) and a confirmed-gifts bar, then the lists in two columns on desktop. Parts:
  - group settings, "Run draw" with a confirmation step on the page
  - the certificate ("12 people, 12 Santas, verified") after the draw
  - board counts
  - "Not opened yet" list, each with a WhatsApp nudge link (text never names a giftee)
  - "Needs a backup gift" list
  - reported messages with Hide and Close thread
  - "Reveal now"

- [ ] **Step 1:** Build the tabs.
- [ ] **Step 2:** `npm run typecheck && npm run build` — success.
- [ ] **Step 3:** Manual run with 5 browser profiles (or seeded users): fill cards, run the draw, check that each Santa sees only their giftee, mark an item as being bought, mark sent, mark received, check the board counts.
- [ ] **Step 4: Commit** `git commit -m "feat(web): card, giftee view and admin board"`

---

### Task 12: Web app — Hint & Guess and reveal

**Files:**
- Create: `web/pages/Thread.tsx`, `web/pages/Reveal.tsx`

**Interfaces:**
- Consumes: routes from Tasks 6–7

- **Thread** [`thread.html`, chat bubbles]: history first, composer last. The counter is a still gift tag (top on phone, sticky right column on desktop). A correct guess shows its result on a coral gift tag. "Report" sits under the bubble it reports. Parts:
  - two views: "My giftee" (as Santa) and "My Santa" (as giftee)
  - bubbles labelled by kind (Hint, Question, Answer, Guess, plus a "Yes!" / "Not them" verdict chip)
  - counter: "7 of 10 messages left · 2 of 4 guesses left"
  - the composer offers only the kinds allowed for the role
  - Guess opens a member picker listing the **whole group** (minus self)
  - report button on each message from the other person
  - refetch on focus and every 30 s while visible; no websockets
- **Reveal** [`reveal.html`, sealed envelope]:
  - before `revealAt`: the sealed envelope with "N days, H hours to go"
  - after: tap the envelope to open it; "Your Santa was <name>" comes out on a coral gift tag (under reduced motion it simply appears), then the thank-you note and the leaderboard cards

- [ ] **Step 1:** Build it.
- [ ] **Step 2:** `npm run typecheck && npm run build && npm test` — all pass.
- [ ] **Step 3:** Manual run in a 6-person group: send hints, a wrong guess shows "Not them", a correct guess shows the name, then the cap is reached. Admin hides a reported message. Admin reveals, and each person sees only their own Santa.
- [ ] **Step 4: Commit** `git commit -m "feat(web): Hint & Guess thread and reveal"`

---

### Task 13: Deploy and launch checks

**Files:**
- Modify: `wrangler.jsonc` (`database_id`, `APP_URL`), `README.md` (create: what it is, self-host steps)

Steps 1–2 run in Phase 1 (Dec 7), not here.

- [ ] **Step 1 (owner):** `npx wrangler login`. Choose the account's `workers.dev` subdomain. `npx wrangler d1 create secret-santa`, then paste the `database_id` into `wrangler.jsonc`. Set `APP_URL` to `https://secret-santa.<account>.workers.dev`.
- [ ] **Step 2 (owner):** In Google Cloud Console, create the OAuth client (Web application) with redirect URI `https://secret-santa.<account>.workers.dev/auth/google/callback` and also `http://localhost:8787/auth/google/callback`. Publish the consent screen to **In production**; test mode caps users and expires sign-ins after 7 days. Then `npx wrangler secret put GOOGLE_CLIENT_ID` and `npx wrangler secret put GOOGLE_CLIENT_SECRET`.
- [ ] **Step 3:** `npm run db:migrate:remote && npm run deploy`.
- [ ] **Step 4:** Nothing to do in the dashboard: dashboard rate-limit rules need a zone and `workers.dev` has none. The Worker rate-limits `GET` and `POST /api/join/:code` itself with the `JOIN_RL` rate limiting binding in `wrangler.jsonc` (10 per 60 s per signed-in user; over the limit is 429 `rate_limited`). Check `namespace_id` `1001` is not already used by another Worker on the account.
- [ ] **Step 5:** Smoke test on a real phone over mobile data: sign in, create a group, join from a second phone via a WhatsApp-shared link, run a 4-person draw with seeded test accounts, then delete the test group. In the Workers dashboard, check the draw request's CPU time is under 10 ms; if not, switch to Workers Paid.
- [ ] **Step 6:** Write the `README.md` self-host steps (Steps 1–4 above, written for an outsider).
- [ ] **Step 7: Commit** `git commit -m "chore: production config and README"`
- [ ] **Step 8:** **Dec 13:** feature freeze and a test with 3–5 colleagues. **Dec 14:** launch. **Dec 15:** the owner's team draw.

---

## Cut order if time runs short

Cut in this order (spec §10), each as a whole UI piece:
1. Shipping-anonymity checklist (Task 11)
2. Draw certificate display (Task 11; keep the API field)
3. Leaderboard (Tasks 6 and 12)
