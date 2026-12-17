# RBAC, Group Access Governance, and Security Hardening — Design Spec

**Date:** 2026-12-10  
**Audit Baseline:** `secret-santa-run-2` (`6cbacc9619e7d336212e86fc2fd09c052ebe8f5d`)  
**Related Specs:** [2026-12-04-secret-santa-design.md](2026-12-04-secret-santa-design.md), [2026-12-08-dropout-repair-design.md](2026-12-08-dropout-repair-design.md), [2026-12-09-card-sharing-design.md](2026-12-09-card-sharing-design.md)

---

## 1. Intent & Why

This deployment hosts groups for multiple independent companies/teams on shared Cloudflare Workers + D1 infrastructure. Every group must behave as a strict tenant vault:

1. **Zero trust at the front door:** Knowing or guessing a 6-character join code must never admit an outsider into a group automatically. An admin must explicitly approve incoming join requests so only trusted people enter.
2. **Structured, clean-code RBAC:** Replace ad-hoc, route-by-route `c.var.role === "admin"` checks and scattered SQL ownership predicates with a centralized, declarative RBAC policy module (`worker/rbac.ts`).
3. **Full member access lifecycle:** Group admins need explicit controls to **approve/reject** pending joiners, **restrict** an existing member (blocking all group reads and actions immediately), **remove** a member (with safe mid-draw repair and zero pairing leakage), and **rotate** a leaked join code.
4. **Data-theft & attack prevention:** Remediate every finding, TOCTOU race lead, and defense-in-depth hardening gap identified in the `secret-santa-run-2` security audit.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Separate unapproved join applicants (`join_requests`) from admitted members (`group_members`) so pending strangers never leak into draws, board counts, shared cards, or late-join splices.
- Enforce centralized RBAC policies across every API route, including routes outside `/api/groups/:id/*` (`POST /api/messages/:messageId/report`), with uniform `404` anti-enumeration for non-members and `403` for restricted members or insufficient roles.
- Support admin controls to approve/decline join requests, restrict/unrestrict members, remove members safely (including mid-draw pair repair via `repairStatements`), and rotate join codes.
- Close all confirmed and `needs_validation` security gaps from `secret-santa-run-2` (`claims` draw-lock oracle, non-atomic `DELETE /members/me`, `PUT /me` TOCTOU, `lateJoin` non-member splice race, `DELETE /api/me` partial repair race, `neverPair` draw-probe oracle) and apply the defense-in-depth HTTP/client hardening items.

### Non-Goals
- No global `companies` / `organizations` table or cross-group super-admin role; the group remains the isolated tenant boundary.
- No Google Workspace domain restriction on sign-in (`auth.ts` continues allowing any verified Google account so multiple companies can sign in).
- No relaxation of blind-organizer rules (`docs/wiki/Privacy-rules.md`): admins still never see who drew whom, sit-out identities, never-pair lists, poll voter identities, or report authors.

### Anti-Goals
- An admin must never be able to use restrict, remove, approve, or draw retries to infer who drew whom or who excluded whom. **Amended 2026-12-17:** one exception is accepted for Remove. The leaver's Santa usually takes over their giftee, so people matched with them can see that change in their own match. The confirmation says so, and after the draw approvals stop once 2 people have left since it, or when fewer than 2 people other than the approving admin still have to open their match. See [Draw and repair](../../wiki/Draw-and-repair.md#joining-after-the-draw).
- A restricted member must never be able to read or mutate any group resource (including shared cards, wishlists, threads, polls, or reveal walls).
- A pending joiner must never see group members, projects, cards, polls, or group IDs, and must never trigger `lateJoin` pair splicing before admin approval.

---

## 3. Constraints

- **Stack:** Cloudflare Workers, Hono, D1 (SQLite), React 19 SPA, Tailwind CSS, Vitest (`@cloudflare/vitest-plugin`). No new runtime dependencies.
- **Database:** Additive D1 migration (`migrations/0008_rbac_join_requests.sql`). Never modify applied migrations `0001`–`0007`.
- **Error Contract:** Use existing `fail(c, status, code, message)` and `bad(c, message)` helpers (`worker/http.ts`, `worker/groups.ts`).
- **CSP:** Any client changes must preserve the inline theme script hash in `web/public/_headers` (or update `_headers` if `web/index.html` changes — preferred: do not alter the inline script).

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Choice |
|---|---|---|---|
| **Option 1 (Picked)** | Central `worker/rbac.ts` policy layer + separate `join_requests` table + `group_members.restricted` column + full `run-2` security fixes | Clean single source of truth for RBAC; pending outsiders never touch ~20 existing `group_members` queries; requires 1 migration and UI flows in `Admin.tsx` & `Join.tsx`. | **Selected** |
| **Option 2** | Central `worker/rbac.ts` + unified `status` column (`pending \| active \| restricted`) on `group_members` | One fewer table, but every existing `group_members` query (`draw`, `board`, `lateJoin`, `repair`, `account.delete`, `shared-cards`) must filter `status = 'active'`—high risk of accidental data leak. | Rejected |
| **Option 3** | Patch `mustBeMember` and route handlers inline with a minimal checklist | Fast upfront, but keeps authorization scattered and leaves structural RBAC and audit findings unaddressed. | Rejected |

---

## 5. Architecture & Detailed Design

### 5.1 Data Model (`migrations/0008_rbac_join_requests.sql`)
1. **`join_requests` table:**
   ```sql
   CREATE TABLE join_requests (
     group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
     user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
     requested_at TEXT NOT NULL,
     PRIMARY KEY (group_id, user_id)
   );
   ```
   - Deleted automatically when the user or group is deleted (`ON DELETE CASCADE`), and deleted when approved, declined, or when the user cancels.
   - Rotating the group's join code (`POST /api/groups/:id/code/rotate`) optionally clears pending `join_requests` or keeps them? **Call I made:** Keep existing `join_requests` intact when rotating the code (so legitimate pending colleagues aren't dropped while a leaked code stops new strangers from requesting); admins can decline unwanted requests individually.
2. **`group_members.restricted` column:**
   ```sql
   ALTER TABLE group_members ADD COLUMN restricted INTEGER NOT NULL DEFAULT 0;
   ```
   - `0` = active member (`admin` or `member`); `1` = restricted (all group reads and actions blocked).

---

### 5.2 Centralized RBAC Policy Layer (`worker/rbac.ts`)

Create `worker/rbac.ts` as the single authorization boundary for all group- and pair-scoped routes.

#### Core Types & Context Variables
- Extend `AppEnv` / `G` context variables with typed `access`:
  ```ts
  export type GroupRole = "admin" | "member";
  export type PairRole = "santa" | "giftee";
  export type Permission =
    | "group:read"
    | "group:update"
    | "group:leave"
    | "group:manage_admins"
    | "group:manage_members"   // approve/decline join_requests, restrict/unrestrict, remove, rotate code
    | "project:create"
    | "member:update_self"
    | "wishlist:manage"
    | "draw:run"
    | "board:read"
    | "reveal:run"
    | "poll:read"
    | "poll:vote"
    | "poll:manage"
    | "moderation:read"
    | "moderation:act"
    | "santa:act"
    | "giftee:act"
    | "reveal:read";
  ```
- Declarative role-permission matrix (`ROLE_PERMISSIONS: Record<GroupRole, ReadonlySet<Permission>>`):
  - `member`: `group:read`, `group:leave`, `project:create`, `member:update_self`, `wishlist:manage`, `poll:read`, `poll:vote`, `santa:act`, `giftee:act`, `reveal:read`.
  - `admin`: all `member` permissions plus `group:update`, `group:manage_admins`, `group:manage_members`, `draw:run`, `board:read`, `reveal:run`, `poll:manage`, `moderation:read`, `moderation:act`.

#### Middlewares & Policy Guards in `worker/rbac.ts`
1. **`requireGroupAccess()`** (replaces `mustBeMember` on `/api/groups/:id` and `/api/groups/:id/*`):
   - Queries `SELECT role, restricted FROM group_members WHERE group_id = ? AND user_id = ?`.
   - If no row exists -> `404 not_found` ("Not found") — prevents cross-group/company existence probing.
   - If `restricted === 1` -> `403 restricted` ("Your access to this group has been restricted by an admin.") on **every** `/api/groups/:id` and `/api/groups/:id/*` route (blocking all reads and all actions, as requested: *"actions should be blocked he cant do anything"*).
   - **Call I made (correctable):**
     - `GET /api/groups` (list of user's groups) continues to list the group with `{ id, name, role, drawState, exchangeDate, restricted: !!m.restricted }` (no sensitive details) so the user understands why clicking into it shows a restricted notice rather than vanishing mysteriously; pending requests can also be returned or shown on `/join/:code`.
     - Global `DELETE /api/me` remains accessible so any user can still delete their account at any time.
     - Restricted members cannot leave via `DELETE /api/groups/:id/members/me` while restricted (they can't perform any group action; the admin removes them if desired).
   - Sets `c.set("role", m.role)` and `c.set("restricted", !!m.restricted)`.
2. **`requirePermission(permission: Permission)`**:
   - Checks `ROLE_PERMISSIONS[c.var.role]?.has(permission)`. Returns `403 forbidden` if absent.
   - Applied declaratively at route mount/definition in `worker/groups.ts`, `worker/drawRoutes.ts`, `worker/gifts.ts`, `worker/thread.ts`, and `worker/poll.ts` instead of inline `if (c.var.role !== "admin")`.
3. **`requirePairAssignment(c, pairRole: PairRole)`**:
   - Centralizes pair-scoped resolution (`assignments WHERE group_id = ? AND ${pairRole}_id = ?`) and verifies the caller's membership is active (`restricted = 0`, already enforced by `requireGroupAccess`).
4. **`requireReportRecipient(c, messageId: string)`** (for `POST /api/messages/:messageId/report` in `worker/thread.ts`):
   - Previously mounted outside `/api/groups/:id/*` (bypassing `mustBeMember` and allowing a departed/restricted member to report).
   - Now resolves the message's `group_id`, verifies active unrestricted `group_members` membership (`restricted = 0`) AND recipient match (`(sender_role = 'santa' AND a.giftee_id = ?) OR (sender_role = 'giftee' AND a.santa_id = ?)`) AND `kind <> 'guess'` inside `rbac.ts`/SQL, returning uniform `404 not_found` otherwise.

---

### 5.3 Join Approval & Admin Member Management Flows

#### A. Front Door (`GET /api/join/:code`, `POST /api/join/:code`, `DELETE /api/join/:code`)
- **`GET /api/join/:code` (Preview):**
  - Rate-limited by `JOIN_RL` keyed by `${c.var.user.id}` (unified 10 probes/min budget across `GET` and `POST`, closing the split-budget 20/min probe gap).
  - Returns `{ name, budgetMin, budgetMax, exchangeDate, memberCount, drawState, revealMode, member, pending, ...(member && !restricted && { id }) }`.
  - If `restricted === 1` in that group, returns `member: true, restricted: true` **without** `id` (or `403 restricted`? Returning `member: true, restricted: true` without `id` lets `Join.tsx` show a clear "Access restricted" message without leaking any data).
  - Never returns `id`, member names, projects, or cards to non-members or pending users.
- **`POST /api/join/:code` (Request to Join):**
  - If already an active member -> `{ id: g.id, status: "member" }`.
  - If already a restricted member -> `403 restricted`.
  - If `drawState === "revealed"` -> `409 group_locked`.
  - If `drawState === "open"`: checks cap (`< 100`), inserts into `join_requests (group_id, user_id, requested_at)` (`ON CONFLICT DO NOTHING`), returns `202` (or `200`) `{ pending: true, name: g.name }`.
  - If `drawState IN ('drawn', 'locked')`: verifies `!isOverdue(revealAt)` and at least one spliceable pair exists (without leaking which pair!), then inserts into `join_requests` and returns `{ pending: true, name: g.name }`. **Critically, `lateJoin` does NOT run until an admin approves!**
- **`DELETE /api/join/:code` (Withdraw Request):**
  - Allows a user to cancel their own pending `join_requests` row.

#### B. Admin Member Governance Endpoints (all gated by `requireGroupAccess()` + `requirePermission("group:manage_members")`)
1. **`GET /api/groups/:id/members`:**
   - Returns active + restricted members for admins (`{ id, name, role, restricted }`); for regular members, returns `{ id, name, role }` (or omits restricted / includes `restricted`? **Call I made:** Show `{ id, name, role, restricted }` to admins only, and `{ id, name, role }` to regular members—never exposing `restricted` status or `join_requests` to non-admins).
   - **Call I made for draw & shared views:** Restricted members are excluded from `GET /shared-cards` (both as viewers—blocked at RBAC gate—and as sharers, so a restricted user's card isn't surfaced while restricted).
2. **`GET /api/groups/:id/join-requests`** (admin-only):
   - Returns pending requests: `[{ userId, name, email, requestedAt }]` ordered by `requested_at`.
   - **Why include `email` here?** In a multi-company deployment, two strangers might have the same display name ("Rahul"); showing the Google-verified `email` exclusively to the approving group admin lets the admin confirm they actually trust/work with the requester before admitting them into the group. (Email is never exposed to regular members via `/members`!)
3. **`POST /api/groups/:id/join-requests/:userId/approve`** (admin-only):
   - Atomically verifies the `join_requests` row exists, deletes it, and admits `userId`:
     - If `draw_state === 'open'`: `INSERT OR IGNORE INTO group_members ...` guarded by `draw_state = 'open'` and `memberCount < 100` (inside one `DB.batch()` with `DELETE FROM join_requests` conditioned on membership insert).
     - If `draw_state IN ('drawn', 'locked')`: executes the hardened `lateJoin` splice batch (requiring `!isOverdue` and active membership for spliced `p.s` and `p.g`) and deletes the `join_requests` row only if admission succeeded; if no spliceable pair remains or group is full/overdue, leaves request or returns `409 group_locked` / `409 group_full` clearly.
     - Note: Does NOT return any pair data (`Privacy-rules.md` line 18).
4. **`POST /api/groups/:id/join-requests/:userId/decline`** (admin-only):
   - Deletes the row from `join_requests`; returns `{ ok: true }` (or `404` if absent).
5. **`POST /api/groups/:id/members/:userId/restrict`** & **`POST /api/groups/:id/members/:userId/unrestrict`** (admin-only):
   - Target cannot be self (`400` / `409`) and an admin cannot restrict another admin unless that admin steps down first (`409` "Admins cannot be restricted")—preventing co-admin lockout wars.
   - `restrict` sets `restricted = 1` on `group_members`.
   - **`POST /api/groups/:id/admins` & `DELETE /api/me` succession `(My call)`:** `POST /admins` rejects promoting a `restricted = 1` member (`409 restricted_member`, `"Unrestrict this member before making them an admin"`). `DELETE /api/me` admin succession skips `restricted = 1` members (`WHERE o.restricted = 0`); if only restricted members remain when the sole admin deletes their account, the group is deleted (since no active user remains to run the group and restricted users cannot act).
   - **Pre-draw vs. post-draw interaction with `board`, `draw`, `giftee`, `thread`, and `reveal` `(My call)`:**
     - While `draw_state === 'open'`: `POST /draw` and `GET /board` (`joined`, `sittingOut`, `notOpened`) exclude `restricted = 1` members so `playing = joined - sittingOut` stays accurate (`>= 4` check matches draw eligibility).
     - After the draw (`draw_state IN ('drawn', 'locked', 'revealed')`): restricting a member suspends *all* their own API reads and writes (`403 restricted` via `requireGroupAccess()`) and excludes them from `/shared-cards` (viewer and sharer), **without** altering `assignments` or post-draw `board` counts (`joined`, `sittingOut`, `opened`, `notOpened` still include draw participants so `confirmed <= playing` and `tooFew` anti-inference math stay consistent). Their partner can still view existing pair/reveal/thread history and report messages, while `POST /thread` rejects new messages when either party is restricted (`409 thread_closed` / paused). If an admin wants to remove an untrusted user from the gift exchange entirely, they use **Remove** (`DELETE /members/:userId`), which triggers `repairStatements`.
   - **Amended after the security audit (2026-12-10):** restriction must not change anything another person can observe about the draw, or restrict/unrestrict becomes a free, reversible probe (anti-goal 1). So restricted members stay in `POST /draw` participants and in `GET /board` counts, late-join splicing ignores restriction, a restricted partner does not close or pause a thread, and `POST /api/join/:code` no longer pre-checks for a spliceable pair (only the public 48h window refuses; approval reports the rest). The audit confirmed three oracles in the bullets above (own Santa via the thread `closed` flag; pair edges via restrict plus a second account's join request; never-pair choices via restrict plus draw). Restriction still blocks every action by the restricted member and hides their shared card. To take someone out of the draw, an admin uses Remove.
6. **`DELETE /api/groups/:id/members/:userId`** (admin removes a member):
   - Target cannot be self (self-leave uses `DELETE /members/me`), and target cannot be an `admin` (must step down first, preventing co-admin removal wars; `409`).
   - Runs the exact same clean-up and atomic `repairStatements` logic as `DELETE /members/me` (clearing `never_pair` naming `userId`, deleting `claims` by `userId` in this group, repairing active draw pairs via `repairStatements` without returning any pair data to the admin, deleting `group_members`).
7. **`POST /api/groups/:id/code/rotate`** (admin-only):
   - Generates a fresh 6-character code from `ALPHABET` via `cryptoRng` (retrying up to 5 times on `UNIQUE`) and updates `groups.code`, returning `{ code }`.

---

### 5.4 Remediation of All `secret-santa-run-2` Findings & Hardening

1. **`secret-santa/claims-oracle-bypasses-draw-lock` (Confirmed Medium -> Fix):**
   - Update `myGiftee` (`worker/drawRoutes.ts:70-72`) to require `m.opened_match_at IS NOT NULL AND g.draw_state IN ('locked', 'revealed')`.
   - **Same root cause on `POST /sent` and `POST /thread`:** Also gate `POST /api/groups/:id/sent` (`worker/gifts.ts:29`) and `POST /api/groups/:id/thread` (`worker/thread.ts:81`) on the Santa (when acting as Santa) having `opened_match_at IS NOT NULL` and `draw_state IN ('locked', 'revealed')` (for `thread` `as=santa`: require Santa's `opened_match_at IS NOT NULL`; for `as=giftee`, giftee doesn't need to open Santa match to ask a question, though `draw_state = 'locked'` or `'drawn'` is fine since giftee doesn't know Santa!). Checking `m.opened_match_at IS NOT NULL` for `POST /claims`, `POST /sent`, and `POST /thread` (`as=santa`) closes all pre-lock Santa-side actions cleanly.
2. **`secret-santa/delete-member-last-admin-race` (`needs_validation` -> Fix):**
   - In `DELETE /api/groups/:id/members/me` (`worker/groups.ts:220-241`), guard sole-member group deletion with `WHERE id = ?1 AND (SELECT count(*) FROM group_members WHERE group_id = ?1) = 1`, and guard `DELETE FROM group_members` with `WHERE group_id = ?1 AND user_id = ?2 AND (role <> 'admin' OR (SELECT count(*) FROM group_members WHERE group_id = ?1 AND role = 'admin') > 1)`, checking `meta.changes` (plus aborting batch via `NOT EXISTS` check if needed so `repairStatements` doesn't commit when the last-admin guard rejects!).
3. **`secret-santa/put-me-draw-state-toctou` (`needs_validation` -> Fix):**
   - In `PUT /api/groups/:id/me` (`worker/groups.ts:281-320`), enforce `draw_state = 'open'` inside the SQL statements themselves whenever `projects`, `neverPair`, or `sitOut` are modified, and `draw_state <> 'revealed'` whenever `keepSecret` is modified. Use a batch integrity guard (like `repairStatements` / `OPEN`) so if `draw_state` changed between pre-check and `DB.batch()`, the entire batch rolls back (`409 group_locked`).
   - Also reject `card.address` writes (`409` or ignore/400) when `revealed_at <= now - 30 days` (`cron` purge window) so purged addresses cannot re-enter for up to 30 minutes.
4. **`secret-santa/late-join-nonmember-splice-race` (`needs_validation` -> Fix):**
   - In `lateJoin` (moved into the admin-approval path, `approve` handler), mirror `repairStatements`: verify inside both splice `INSERT` statements that `(SELECT count(*) FROM group_members WHERE group_id = ?2 AND user_id IN (?4, ?6) AND restricted = 0 AND sat_out = 0) = 2` (both `p.s` and `p.g` are still active, unrestricted, non-sitting-out members).
5. **`secret-santa/account-delete-partial-repair-strands-giftee` (`needs_validation` -> Fix):**
   - In `POST /api/groups/:id/draw` (`worker/drawRoutes.ts:28`), verify inside the `INSERT INTO assignments` `WHERE` clause that both `santa_id` and `giftee_id` still exist in `group_members` with `sat_out = 0 AND restricted = 0`.
   - In `repairStatements` Rule 2 (`worker/repair.ts:20-30`), add `AND NOT EXISTS (SELECT 1 FROM assignments WHERE group_id = ?2 AND id NOT IN (?5, ?6) AND (santa_id = ?8 OR giftee_id = ?8))` (checking `uid` has no other assignment rows created by a concurrent adjacent repair).
   - In `DELETE /api/me` (`worker/account.ts:17-44`):
     - Also clean `DELETE FROM never_pair WHERE other_id = ?` (`me`) so stale UUIDs aren't left in other members' `neverPair` lists.
     - Before deleting `users`, include a `UPDATE assignments SET santa_id = NULL, backup_needed = CASE WHEN sent_at IS NULL AND received_at IS NULL THEN 1 ELSE backup_needed END WHERE santa_id = ?` statement inside the final `DB.batch()` **and** guard `DELETE FROM users` / `DELETE FROM group_members` so any open-group draw race or concurrent repair cannot silently clear `santa_id` with `backup_needed = 0`.
6. **`secret-santa/draw-impossible-never-pair-oracle` (`needs_validation` -> Fix):**
   - Cap `neverPair` per member in `PUT /api/groups/:id/me` at `Math.min(5, Math.max(0, Math.floor(activeMemberCount / 3)))` (Wait: in a 4-member group, `floor(4/3) = 1`; in a 5-member group, `1`; in a 6-member group, `2`; in a 15+ member group, `5`). This stops a single admin from blocking `n - 2` people to probe who excluded them while preserving practical exclusions for couples/managers. (Update `test/drawRoutes.test.ts` and `test/leads.test.ts` impossible-draw fixtures to construct impossible graphs across multiple members rather than 1 member blocking 3 in a 4-person group.)
7. **Defense-in-Depth Hardening (`run-2`):**
   - **Headers & caching (`worker/index.ts`, `web/public/_headers`):** Add `Cache-Control: private, no-store` on all `/api/*` and `/auth/*` responses; apply security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Strict-Transport-Security`, and `CSP`) on `GET /` responses as well as static `_headers`; add `Strict-Transport-Security` to `web/public/_headers`.
   - **CSRF Origin verification (`worker/index.ts`):** For non-GET/HEAD `/api/*` and `/auth/logout`, verify `Origin` (when present) matches `new URL(c.env.APP_URL).origin` (or `c.req.url` origin in loopback dev) and reject `Sec-Fetch-Site: cross-site`, in addition to `SameSite=Lax`.
   - **Dev auth method (`worker/auth.ts`, `web/pages/DevSignIn.tsx`):** Switch `/auth/dev` form submission from `GET` to `POST` (keeping loopback + `DEV_LOGIN === "1"` gate).
   - **Request size bound (`worker/index.ts`):** Apply Hono's built-in `bodyLimit({ maxSize: 64 * 1024 })` to `/api/*` JSON routes.
   - **Join rate-limit key (`worker/groups.ts`):** Key `JOIN_RL` by `${c.var.user.id}` (not `${method}:${user.id}`) so `GET` and `POST` share the 10/60s code-guessing budget.
   - **Moderation & reporting (`worker/thread.ts`):** Require `reported = 1` on `/admin/messages/:messageId/hide` and `/close-thread` so an admin participant cannot silently hide guesses or close their own unreported thread.
   - **Client fixes (`web/`):** Align `web/pages/Landing.tsx` `safe()` regex with `worker/auth.ts` `safeNext` and exclude `/start`; wrap route `:id` with `encodeURIComponent(id)` in `Group.tsx`, `Reveal.tsx`, `Thread.tsx`, `Admin.tsx`, `Giftee.tsx`, `MyCard.tsx`, `Shared.tsx`.

---

## 6. UI / Frontend Changes (`web/`)

- **`web/pages/Join.tsx`:**
  - `POST /api/join/:code` now transitions to a clean **"Request sent — waiting for admin approval"** state (`pending: true`) instead of immediately jumping to Projects/Wishlist steps.
  - If the user is already `restricted` in that group, render an access-restricted notice.
  - If the user revisits `/join/:code` while pending, show the pending status with an option to withdraw the request (`DELETE /api/join/:code`).
- **`web/pages/Group.tsx`:**
  - Handle `403 restricted` gracefully with a clear message ("Your access to this group was restricted by an admin") and hide all tabs.
- **`web/pages/Admin.tsx`:**
  - Add a **Members & Access** panel (admin-only):
    - **Pending join requests:** list `{ name, email, requestedAt }` with **Approve** and **Decline** buttons (and friendly `409` feedback if a late-join approval fails because all matches opened or the group is full/overdue).
    - **Member list:** show active and restricted members with **Restrict / Unrestrict** toggle and **Remove** (with confirmation dialog, especially when a draw is active, explaining the group's draw will be repaired automatically without showing matches).
    - **Invite link / code rotation:** add a **Reset join link** action calling `POST /api/groups/:id/code/rotate` with confirmation.

---

## 7. What's Left to the Builder

- Exact file layout and helper decompositions inside `worker/rbac.ts` and `web/pages/Admin.tsx` (following existing repo style and shadcn/ui components).
- Updating existing `test/*.test.ts` helpers (e.g., `test/helpers.ts` or per-suite `join` helpers that previously assumed `POST /api/join/:code` admitted without approval, `test/drawRoutes.test.ts` claim tests opening `/giftee` first, and `neverPair` cap fixtures) plus writing comprehensive regression tests for:
  - RBAC permission matrix (`admin` vs `member` vs `restricted` vs `pending` vs `outsider`),
  - Join approval (`open` and `drawn`/`locked`), decline, withdraw, code rotation,
  - Restrict/unrestrict (every read & write endpoint returns `403 restricted`),
  - Remove member (before draw and mid-draw repair),
  - Every `run-2` confirmed & `needs_validation` race/oracle finding and hardening item.
- Running `npm install` (if needed locally), `npm run typecheck`, `npm test`, and `npm run build` (verifying `dist/_headers` still matches `web/index.html`).
