# Security Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix every finding from the 2026-12-08 source security audit (epic #28, stories #29–#32).

**Architecture:** Each task is one story, one branch from fresh `main`, one PR. Server fixes live in `worker/*.ts` with vitest tests in `test/`; header and page changes touch `web/` and the Worker entry.

**Tech Stack:** Cloudflare Workers, Hono, D1, `@cloudflare/vitest-plugin`, React 19 SPA served from `./dist` as static assets.

**Spec:** `docs/superpowers/specs/2026-12-04-secret-santa-design.md` (§7.6 status board, §7.8 account and data, §8 privacy rules). Audit report: `C:\Users\SatyaK\security-audit-skill\secret-santa\run-1\` (`REPORT.md`, `FINDINGS-DETAIL.md`, `NEEDS-VALIDATION.md`).

## Global Constraints

- Spec §8 wins over convenience: anything the spec makes member-only must not be inferable by the admin or other members.
- Every fix gets a vitest test that fails before the fix.
- Errors use the existing `fail(c, status, code, message)` / `bad(c, message)` helpers and the existing plain, short copy style.
- No new dependencies. Hono's built-in middleware (`hono/secure-headers`) counts as existing.
- `npx vitest run` and `npm run build` pass at the end of every task.
- Commits use the repo's git identity, conventional messages, and no Claude attribution of any kind.
- Never read or print `.dev.vars`.

## Review Focus

- Admin with a group where everyone but sitters has opened: must not be able to list the sitters.
- A member hitting the rate limit on one write type must still be able to read.
- Existing groups already over a new count cap must keep working (cap blocks new inserts only).
- The CSP must not break the inline theme script in `web/index.html`, the Google sign-in redirect, or the self-hosted fonts.
- Switching the giftee open to POST must not break the Giftee page's first load or its "Try again".

---

### Task 1: Board must not reveal who sits out (#29)

**Files:**
- Modify: `worker/gifts.ts` (board route, ~line 66–80)
- Modify: `web/pages/Admin.tsx` (copy for the not-opened list, if it claims everyone listed is a participant)
- Test: `test/gifts.test.ts` (or the file that already tests the board)

- [ ] **Step 1: Failing tests.** `board: notOpened never singles out sitters` — group with 6 participants plus 2 sat-out members; (a) when nobody has opened, `notOpened` names include the sat-out members too (the list is all members who haven't opened, sitters included), so its set is not "participants minus openers"; (b) when every participant has opened, `notOpened` is `[]` even though the sitters never opened.
- [ ] **Step 2:** Run, see FAIL.
- [ ] **Step 3:** Drop `AND m.sat_out = 0` from the notOpened query; return `notOpened: []` when `joined - sittingOut - opened === 0` (as well as inside the existing 48h window). Counts are unchanged. If the Admin page's copy says these are all people in the draw, change it to "Haven't opened their match yet" style copy that doesn't claim that.
- [ ] **Step 4:** Run tests, PASS; run full suite.
- [ ] **Step 5:** Commit `fix(worker): stop the status board revealing who sits out`.

### Task 2: Cap and rate-limit member writes (#30)

**Files:**
- Modify: `wrangler.jsonc` (new ratelimit binding)
- Modify: `worker/env.ts` (binding type), `worker/index.ts` (middleware), `worker/groups.ts` (caps, exchange date bound)
- Test: `test/groups.test.ts` (or a new `test/limits.test.ts`)

**Interfaces:**
- New binding `WRITE_RL`: `{ "name": "WRITE_RL", "namespace_id": "1002", "simple": { "limit": 60, "period": 60 } }`.

- [ ] **Step 1: Failing tests.**
  - `61st write in a minute is 429 rate_limited, GETs still 200` (POST/PUT/PATCH/DELETE under `/api/*`, keyed by user id; the join route keeps its own `JOIN_RL`).
  - `a user can be admin of at most 20 groups` → 21st `POST /api/groups` is 409 `limit_reached`.
  - `a group holds at most 50 projects` → 51st new project 409 `limit_reached`; re-adding an existing name still returns it.
  - `a member holds at most 50 wishlist items per group` → 51st 409 `limit_reached`.
  - `exchangeDate more than 366 days ahead is rejected` with the existing `bad()` message style.
- [ ] **Step 2:** Run, see FAIL.
- [ ] **Step 3:** Add the binding and middleware (after `requireUser`, skip GET/HEAD, skip `/api/join/*`). Add count checks before the three INSERTs (a count query, or `INSERT ... SELECT ... WHERE (SELECT count(*) ...) < N` and check `meta.changes`). Add the upper bound in `parseGroup`.
- [ ] **Step 4:** Run tests, PASS; full suite.
- [ ] **Step 5:** Commit `fix(worker): cap and rate-limit member writes`.

### Task 3: Verify and fix the unverified privacy leads (#31)

**Files:** whichever of `worker/groups.ts` (PATCH), `worker/drawRoutes.ts` (draw), `worker/gifts.ts` (sent hint, thank-you), `worker/cron.ts` / address route each lead lives in. Tests next to the existing ones.

For each lead, first write a test that asserts the safe behavior. If it passes on current code, the lead is disproven: keep the test, note "disproven" in the commit body. If it fails, fix with the smallest change.

- [ ] **Lead 1:** After the draw, `PATCH /api/groups/:id` must not change `exchangeDate`/`revealAt` (409 `group_locked`, matching how other post-draw edits are refused), or if spec §7 allows the date to move, the board's 48h guard must use a value the admin can't move back. Check spec first; prefer refusing the date change after the draw.
- [ ] **Lead 2:** The draw's `impossible` response, as seen by the admin, must not name members or never-pair choices that belong to someone else — only a generic reason. Test the response body for other members' names/ids.
- [ ] **Lead 3:** Sent-hint and thank-you notes: apply the same link filter as thread messages. Whether they must also respect thread close / game opt-out: follow spec §7.4 (the hint on "sent" is part of gift status, not Hint & Guess); only change what the spec says.
- [ ] **Lead 4:** An address saved for a group revealed more than 30 days ago must not persist: either the address write is refused for such groups, or the next cron run clears it. Test the cron path (`runCron`) since it runs every 30 minutes; if cron already clears it, the lead is disproven.
- [ ] Run the full suite; commit `fix(worker): close privacy leads from the security audit` (body lists each lead: fixed or disproven).

### Task 4: Security headers and no state-changing GETs (#32)

**Files:**
- Create: `web/public/_headers` (static asset headers; Workers static assets honour `_headers`)
- Modify: `worker/index.ts` (`secureHeaders()` from `hono/secure-headers` on `/api/*` and `/auth/*`)
- Modify: `worker/drawRoutes.ts` (giftee open → POST), `web/pages/Giftee.tsx` (call POST)
- Modify: `worker/thread.ts` (bare-domain link check)
- Test: `test/*.test.ts` for the API header, POST giftee, and link filter

- [ ] **Step 1: Failing tests.** API responses carry `x-content-type-options: nosniff`, `x-frame-options: DENY` (or CSP `frame-ancestors 'none'`); `GET /api/groups/:id/giftee` is 404/405 and `POST` returns the giftee as GET did; a thread message `see amazon.in/xyz` or `bit.ly/abc` is rejected with the existing link error, while `I like Mr. Bean` and `3.5 stars` are accepted.
- [ ] **Step 2:** Run, see FAIL.
- [ ] **Step 3:** Implement. `_headers` for `/*`: `Content-Security-Policy: default-src 'self'; script-src 'self' 'sha256-<hash of the inline theme script>'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`, plus `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. Compute the hash from the exact script text in `web/index.html`. Bare-domain check: a word ending in a dot plus 2–24 letters TLD followed by `/` or end-of-word, from a short TLD list (com, in, net, org, io, co, me, ly, gl, app, dev, xyz, shop) — keep it one regex.
- [ ] **Step 4:** Tests PASS; `npm run build`; confirm `dist/_headers` exists and the hash matches the built `dist/index.html` inline script.
- [ ] **Step 5:** Commit `fix: add security headers, make opening the giftee a POST, catch bare-domain links`.
