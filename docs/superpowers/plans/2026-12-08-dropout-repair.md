# Drop-out and Late-join Repair Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Members can leave and join after the draw, and the Santa chain repairs itself ("hand on the giftee"); plus contributor docs and a wiki.

**Architecture:** A new `worker/repair.ts` computes the repair writes for one leaver in one group; the leave route and account deletion both use it. Late join extends `POST /api/join/:code` with a splice into one unopened, message-free pair. The web app gets a Leave control, two giftee-page states, late-join copy and the invite link after the draw.

**Tech Stack:** Cloudflare Workers, Hono, D1 (SQLite), vitest + `@cloudflare/vitest-plugin`; React 19, react-router, shadcn/ui, Tailwind v4.

**Spec:** `docs/superpowers/specs/2026-12-08-dropout-repair-design.md` (parent: `docs/superpowers/specs/2026-12-04-secret-santa-design.md`)

## Global Constraints

- Ponytail: smallest working diff, reuse existing helpers (`fail`, `isOverdue`, `api()`/`createUser()` test helpers, `c.var.deps.now()`/`rng()`), no new dependencies.
- Errors use `fail(c, status, code, message)`; codes used here: `last_admin`, `group_locked`, `group_full`.
- Exact copy (spec §5.1, §5.3, §5.4):
  - last admin: "Make someone else an admin before you leave."
  - no splice-able pair: "Everyone has opened their match, so this group can't take new people."
  - inside the window: "It's too close to the exchange to join."
  - hand-on note: "Your giftee left the group, so you're now giving to {G}."
  - giftee left: "The person you were giving to left the group. You don't need to get a gift."
  - confirm before draw: "You'll leave {group}. Your card and wishlist are deleted."
  - confirm after draw: "You'll leave {group}. Your card and wishlist are deleted, and whoever was giving to you will be given someone else."
  - last admin, disabled button hint: "Make someone else an admin first."
- The 48h window = `isOverdue(reveal_at, null, now)` (already in `worker/gifts.ts`).
- Privacy: no response gains pair data; `handedOn` only on the Santa's own `/giftee` response; the admin board gets nothing new.
- Migration file name: `migrations/0003_handed_on.sql`, body `ALTER TABLE assignments ADD COLUMN handed_on_at TEXT;`.
- Commits authored by the repo's configured git identity. **No Claude attribution of any kind** (no `Co-authored-by: Claude`, no "Generated with", no session links) in commits or PRs.
- `web/index.html`'s inline script must not change (its CSP hash is pinned in `web/public/_headers`).

## Review Focus

1. A leaver whose own Santa row has `santa_id = NULL` (that Santa deleted their account earlier) → fallback rule 3, no crash. Test in Task 1.
2. A 3-person cycle A→B→C→A where B leaves → A→C would be mutual with C→A → fallback. Test in Task 1.
3. Two leavers in a row along one chain (S→X→Y→G: X leaves, then Y) → second hand-on works on the row the first created. Test in Task 1.
4. Before the draw, others' `never_pair` rows naming the leaver → removed, and the draw still runs. Test in Task 1.
5. A late join into a full (100) group → `group_full`, no assignment changed. Test in Task 3.

---

### Task 1: Leave a group, with hand-on repair

**Files:**
- Create: `migrations/0003_handed_on.sql`, `worker/repair.ts`, `test/repair.test.ts`
- Modify: `worker/groups.ts` (new route), `worker/drawRoutes.ts` (`/giftee` response)

**Interfaces:**
- Produces: `repairStatements(DB: D1Database, gid: string, uid: string, now: Date): Promise<D1PreparedStatement[]>` in `worker/repair.ts` — the writes for spec §5.2 when the group is `drawn`/`locked` and `uid` has an assignment as Santa or giftee (including `participants_at_draw - 1`); `[]` otherwise. Does not remove the membership.
- Produces: `DELETE /api/groups/:id/members/me` → `{ ok: true }`.
- Produces: `POST /api/groups/:id/giftee` adds `handedOn: boolean` to the existing body; when the caller didn't sit out but has no Santa row, returns `200 { giftee: null, reason: "giftee_left" }`.

- [ ] **Step 1: Write failing tests in `test/repair.test.ts`** (helpers from `test/helpers.ts`; build drawn groups by inserting `assignments` rows directly so the cycle is known):
  - `leave before draw removes membership, card, wishlist, and others' never-pair rows naming the leaver; draw still runs`
  - `hand-on: S gets G` — after X leaves, S's `/giftee` has `giftee.id === G.id`, `handedOn === true`; G's `/my-gift` etc. unchanged; old S→X and X→G messages gone; `participants_at_draw` down by 1.
  - fallbacks, each asserting X→G row has `santa_id IS NULL`, `backup_needed = 1` (or `= 0` for the settled case) and S's `/giftee` returns `{ giftee: null, reason: "giftee_left" }`: `X already sent` (backup 0), `S already sent to X`, `3-cycle would be mutual`, `S and G never-pair`, `S row has NULL santa`.
  - `two leavers along one chain both hand on`.
  - `leave after reveal keeps assignments` (the leaver's giftee still sees them via `/my-santa`).
  - `last admin gets 409 last_admin`; `sole member leaving deletes the group`.
  - `sat-out member gets 404 from /giftee as before`.
- [ ] **Step 2: Run** `npx vitest run test/repair.test.ts` — expect FAIL (route missing).
- [ ] **Step 3: Add the migration**, apply locally: `npm run db:migrate:local`.
- [ ] **Step 4: Implement `repairStatements`** following spec §5.2 rules 1→2→3 in order. Reads first (S→X row, X→G row, whether G→S exists, never-pair either way), then return guarded writes; the hand-on INSERT uses a fresh `crypto.randomUUID()` and sets `handed_on_at`.
- [ ] **Step 5: Implement the route** in `worker/groups.ts` after `mustBeMember`: last-admin check (`409 last_admin`), sole member → delete group; else one `DB.batch([...await repairStatements(...), DELETE never_pair WHERE group_id=? AND other_id=?, DELETE group_members row])`.
- [ ] **Step 6: Change `/giftee`** in `worker/drawRoutes.ts`: select `a.handed_on_at`, return `handedOn: !!a.handed_on_at`; when no row and the caller's `sat_out = 0`, return the `giftee_left` body instead of 404.
- [ ] **Step 7: Run** `npx vitest run` — all pass (existing 146 + new). `npm run typecheck` clean.
- [ ] **Step 8: Commit** `feat: leave a group, with hand-on repair after the draw`.

### Task 2: Account deletion uses the repair

**Files:**
- Modify: `worker/account.ts`, `test/account.test.ts`

**Interfaces:**
- Consumes: `repairStatements` from Task 1.

- [ ] **Step 1: Write failing tests** in `test/account.test.ts`: `deleting an account hands the giftee on` (S gets G, `handedOn` true); `deleting falls back to backup when S already sent to X`; existing deletion tests still pass (succession, sole-member groups).
- [ ] **Step 2: Run** — expect the hand-on test to FAIL.
- [ ] **Step 3: Implement**: for each group where the user is a member and `draw_state IN ('drawn','locked')`, run `DB.batch(await repairStatements(...))`; then the existing batch minus its blanket `backup_needed` UPDATE (spec §5.5 atomicity note).
- [ ] **Step 4: Run** `npx vitest run` — all pass.
- [ ] **Step 5: Commit** `feat: account deletion hands giftees on`.

### Task 3: Late join after the draw

**Files:**
- Modify: `worker/groups.ts` (`POST /api/join/:code`), `test/groups.test.ts` or new `test/latejoin.test.ts`

**Interfaces:**
- Produces: `POST /api/join/:code` succeeds in `drawn`/`locked` groups per spec §5.3, returning `{ id }` as today.

- [ ] **Step 1: Write failing tests**: `late join splices into an unopened, message-free pair` (A→N and N→B exist, A→B gone, `participants_at_draw` + 1, A's later `/giftee` has `handedOn === false`); `refuses when every Santa has opened` (409 `group_locked`, copy from Global Constraints); `skips pairs with messages`; `refuses inside the 48h window`; `refuses after reveal` (409 `group_locked`); `full group → group_full, assignments unchanged`; `already a member → { id }`.
- [ ] **Step 2: Run** — expect FAIL.
- [ ] **Step 3: Implement**: for `drawn`/`locked`, check window then candidates (`assignments` joined to the Santa's membership: `opened_match_at IS NULL`, not settled, no `messages`), pick one with `c.var.deps.rng()`. One `DB.batch`: guarded membership INSERT (cap), then DELETE A→B guarded by "N is now a member AND A still unopened", then INSERT A→N and N→B guarded by "A→B no longer exists AND N is a member", then `participants_at_draw + 1` under the same guard. If N isn't a member afterwards, map to the existing errors.
- [ ] **Step 4: Run** `npx vitest run` — all pass.
- [ ] **Step 5: Commit** `feat: join after the draw by splicing into an unopened pair`.

### Task 4: Web — leave, giftee states, late-join copy, invite after draw

**Files:**
- Modify: `web/pages/MyCard.tsx`, `web/pages/Giftee.tsx`, `web/pages/Join.tsx`, `web/pages/Admin.tsx`

**Interfaces:**
- Consumes: Task 1 route and `/giftee` fields; Task 3 join behaviour.

- [ ] **Step 1: MyCard** — at the end of the settings section a destructive "Leave group" button opening the existing `AlertDialog` with the state-dependent copy; on confirm `api("DELETE", \`/api/groups/${id}/members/me\`)` then navigate to `/groups`. Last admin (role admin and only one admin in `/members`): disabled button with the hint copy. Show server errors inline.
- [ ] **Step 2: Giftee** — `giftee === null && reason === "giftee_left"`: a Card like the sat-out one, heading "Your giftee left the group", body copy from Global Constraints. `handedOn`: an Alert above the card with the hand-on copy.
- [ ] **Step 3: Join** — when `drawState` is `drawn`/`locked`, show the Join button with the note "Names have been drawn. You'll get someone to give to straight away."; on `group_locked` show the server message. `revealed` keeps today's locked alert.
- [ ] **Step 4: Admin** — show invite code + copy link while `drawState !== "revealed"` and `Date.now() < Date.parse(group.revealAt) - 48 * 36e5`.
- [ ] **Step 5: Verify** `npm run typecheck`, `npx vitest run`, `npx vite build`; screenshot the four changes at 375/768/1280 in light and dark against a local server (`npm run dev`, sign in through `/dev-sign-in`); no horizontal overflow.
- [ ] **Step 6: Commit** `feat(web): leave group, giftee-left and hand-on notes, late join`.

### Task 5: Contributor docs and wiki

**Files:**
- Create: `CONTRIBUTING.md`, `docs/wiki/Home.md`, `docs/wiki/Architecture.md`, `docs/wiki/Local-development.md`, `docs/wiki/Privacy-rules.md`, `docs/wiki/Draw-and-repair.md`, `docs/wiki/Testing.md`, `docs/wiki/Deploying.md`
- Modify: `README.md` (link to CONTRIBUTING and the wiki)

- [ ] **Step 1: Write the pages** from the code and specs, each short and factual: workflow (issue → story → PR, squash merge, no AI attribution lines), local setup incl. `npm run dev` + `/dev-sign-in`, file map of `worker/` and `web/`, privacy table (link spec §8 + repair additions), draw rules and the repair rules, how tests are written (`test/helpers.ts`), deploy and migrations, rate-limit namespaces.
- [ ] **Step 2: Verify** every command and path named in the pages exists (`grep`/`ls`), and relative links resolve.
- [ ] **Step 3: Commit** `docs: contributor guide and wiki`.
