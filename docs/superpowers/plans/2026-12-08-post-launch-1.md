# Post-launch 1: Deleted-Santa Flag and Co-admins Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship the first two post-launch stories under epic #25: #41 (delay the backup flag when a Santa deletes their account) and #42 (co-admins).

**Architecture:** Server changes in `worker/` with vitest tests in `test/`; the Admin page in `web/pages/Admin.tsx` gets a small admins section. Each task is one branch from fresh `main` and one PR.

**Tech Stack:** Cloudflare Workers, Hono, D1, `@cloudflare/vitest-plugin`, React 19 + shadcn/ui.

**Spec:** `docs/superpowers/specs/2026-12-04-secret-santa-design.md` (§6 roles, §7.4 gift status, §7.6 board, §7.8 account and data, §8 privacy).

## Global Constraints

- Admins never see pairs or Santa identities, and must not be able to infer them (spec §6, §8). This holds for every admin, co-admins included.
- Owner decisions (2026-12-08): a deleted Santa's giftee is flagged at the normal overdue time, not immediately; co-admins up to 3 per group.
- Every behaviour change has a vitest test that fails before the change.
- Existing `fail(c, status, code, message)` / `bad(c, message)` helpers; plain, short copy; no new dependencies.
- The write rate limit (`WRITE_RL`, 60/min per user) and the 20-admin-groups cap stay in force.
- `npx vitest run` and `npm run build` pass at the end of every task.
- Commits use the repo's git identity, conventional messages, and no Claude attribution of any kind.
- Never read or print `.dev.vars`.

## Review Focus

- A Santa deletes their account days before the overdue window: the admin's board must show nothing new until the window opens.
- Inside the window, the board must not distinguish a giftee flagged because their Santa left from one who asked for a backup.
- A group must never end up with zero admins (step-down, account deletion), or more than 3.
- A co-admin who is also somebody's giftee must not learn their own backup status from the board in a way a plain member couldn't.
- Making someone co-admin when they are already admin of 20 groups is refused.

---

### Task 1: Delay the deleted-Santa backup flag (#41)

**Files:**
- Modify: `worker/gifts.ts` (board route, `needsBackup` in the response)
- Modify: `docs/superpowers/specs/2026-12-04-secret-santa-design.md` §7.8 (record the owner decision)
- Test: `test/account.test.ts` or `test/gifts.test.ts`, whichever already covers the deleted-Santa flag

- [ ] **Step 1: Failing tests.**
  - `deleted Santa: board shows no backup need before the overdue window` — draw a group, delete one Santa's account 5 days before the exchange date; admin `GET /board` has `needsBackup: []`.
  - `deleted Santa: board shows the giftee once the overdue window opens` — same group, clock moved inside the window (reveal_at − 48h or later); the giftee's name is in `needsBackup`.
- [ ] **Step 2:** Run, see the first FAIL.
- [ ] **Step 3:** In the board route return `needsBackup: windowOpen ? needsBackup.results : []`, reusing the existing `windowOpen` (`isOverdue(g.reveal_at, null, now)`). A giftee can only request a backup once overdue, so requested flags are unaffected. Keep `backup_needed = 1` being set at deletion time (no opt-in needed, spec §7.8). Update §7.8 to say the flag appears at the normal overdue time so the admin can't tie it to the deletion `[owner, 2026-12-08]`.
- [ ] **Step 4:** Tests PASS; full suite.
- [ ] **Step 5:** Commit `fix(worker): show a deleted Santa's backup flag only once gifts are overdue`.

### Task 2: Co-admins (#42)

**Files:**
- Modify: `worker/groups.ts` (two routes), `worker/account.ts` (promotion rule)
- Modify: `web/pages/Admin.tsx` (admins section)
- Modify: spec §6 (co-admins)
- Test: `test/coadmins.test.ts` (new)

**Interfaces:**
- `POST /api/groups/:id/admins` body `{ userId: string }` → `{ ok: true }`. Admin only (403 `forbidden`). Target must be a member (404 `not_found`). 409 `limit_reached` "A group can have up to 3 admins." when 3 admins exist; 409 `limit_reached` "They're already organising 20 groups." when the target is admin of 20 groups. Making an existing admin admin again → `{ ok: true }`, no change.
- `DELETE /api/groups/:id/admins/me` → `{ ok: true }`. Admin only. 409 `last_admin` "Make someone else an admin before you step down." when no other admin remains.
- `GET /api/groups/:id/members` already lists members; add `role` to each entry only if the Admin page needs it to show who is admin (members can already see who the creator is? check — if members can't currently see roles, return `role` only to admins).

- [ ] **Step 1: Failing tests** in `test/coadmins.test.ts`:
  - admin makes a member co-admin; the co-admin can PATCH settings, run the draw, read the board, moderate.
  - non-admin can't make anyone admin (403); target not in group → 404.
  - 4th admin refused (409 `limit_reached`); target already admin of 20 groups refused.
  - step down works with another admin present; last admin can't step down (409 `last_admin`).
  - account deletion: with a co-admin present, deleting the creator promotes nobody else; with no other admin, the earliest-joined member is promoted (existing behaviour kept).
  - co-admin's board view: `needsBackup` still excludes the viewer's own giftee entry.
- [ ] **Step 2:** Run, see FAIL.
- [ ] **Step 3:** Implement. Use single-statement guarded updates (`UPDATE ... WHERE (SELECT count(*) ...) < 3` and check `meta.changes`) so concurrent requests can't exceed the caps or remove the last admin. In `account.ts`, only promote in groups where no other admin remains. Admin page: an "Admins" section listing admins, a "Make co-admin" action per member (AlertDialog confirm, plain copy: "They'll be able to change settings, run the draw and moderate. They still won't see who has whom."), and "Step down" for yourself; show server messages on 409. Update spec §6.
- [ ] **Step 4:** Tests PASS; `npx vitest run`; `npm run build`.
- [ ] **Step 5:** Commit `feat: co-admins`.
