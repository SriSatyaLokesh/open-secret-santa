# Anonymous Budget Poll Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Members vote anonymously on 2–4 budget ranges before the draw; the admin applies a choice.

**Architecture:** One migration, one new route file `worker/poll.ts` mounted with the other member routes, one line in the draw batch; web changes on Admin settings and My card.

**Tech Stack:** Cloudflare Workers, Hono, D1, vitest + `@cloudflare/vitest-plugin`; React 19, shadcn/ui, Tailwind v4.

**Spec:** `docs/superpowers/specs/2026-12-08-budget-poll-design.md`

## Global Constraints
- Ponytail: smallest diff, reuse `fail`, `body`/`int`-style validation, `test/helpers.ts`; no new dependencies.
- Migration name `migrations/0004_budget_poll.sql`; schema exactly as spec "Data".
- Routes, bodies, response shape and error codes exactly as spec "Behaviour".
- No response ever contains another member's vote or user id with a vote.
- Commits use the repo's git identity. **No Claude attribution of any kind** in commits or PRs.
- Don't edit `web/index.html` (CSP hash pinned).

## Review Focus
1. A member leaving (Task 1 of the repair epic's `DELETE /members/me`) removes their vote (FK cascade) — test in Task 1.
2. Starting a new poll clears old votes — test in Task 1.
3. Vote/apply after the draw → 409 `group_locked`, and the draw deletes the poll — test in Task 1.
4. A non-voter (non-admin) gets `counts: null` — test in Task 1, and added to the privacy sweep.
5. Choice index out of range or non-integer → 400 — test in Task 1.

---

### Task 1: Poll API

**Files:** Create `migrations/0004_budget_poll.sql`, `worker/poll.ts`, `test/poll.test.ts`. Modify `worker/index.ts` (mount after `mustBeMember`), `worker/drawRoutes.ts` (draw batch ends the poll), `test/privacy.test.ts` (sweep includes `GET /poll`), `docs/wiki/Privacy-rules.md` and `docs/wiki/Architecture.md` (one line each).

**Interfaces — produces:** `GET/PUT/DELETE /api/groups/:id/poll`, `PUT /api/groups/:id/poll/vote`, `POST /api/groups/:id/poll/apply` per spec.

- [ ] Step 1: failing tests in `test/poll.test.ts`: admin starts poll (2–4 options; 1 or 5 options → 400; min>max → 400; non-admin → 403); member votes, changes vote; `GET` before voting has `counts: null`, after voting has counts; admin always has counts; `voted` total; apply sets `budget_min/max` and ends poll (`options: null`); `DELETE` ends poll, budget unchanged; restart clears votes; after draw vote/apply → 409 `group_locked`; draw removes the poll; leaver's vote removed; bad choice → 400; no poll → 409 `no_poll`.
- [ ] Step 2: run `npx vitest run test/poll.test.ts` — FAIL.
- [ ] Step 3: migration + `npm run db:migrate:local`; implement `worker/poll.ts`; mount; draw batch `UPDATE groups SET poll_options = NULL` + `DELETE FROM budget_votes WHERE group_id = ?` guarded like the other draw writes.
- [ ] Step 4: `npx vitest run`, `npm run typecheck` — pass.
- [ ] Step 5: commit `feat: anonymous budget poll API`.

### Task 2: Poll screens

**Files:** Modify `web/pages/Admin.tsx` (settings section, before the draw), `web/pages/MyCard.tsx` (poll card before the draw).

**Interfaces — consumes:** Task 1 routes.

- [ ] Step 1: Admin — "Ask the group about the budget": 2–4 editable range rows (defaults ₹200–300, ₹400–500, ₹800–1000), add/remove row, "Start poll". While open: per option count + "Use this budget" (confirm not needed; it is reversible by editing the budget), "N voted", "Stop poll". After apply, the budget fields show the new values.
- [ ] Step 2: My card — when a poll is open: "Budget poll" card with a radio group of ranges ("₹400–500"), "Vote"; after voting show counts per option and "Change vote". Hidden when no poll or after the draw.
- [ ] Step 3: `npm run typecheck`, `npx vitest run`, `npx vite build`; screenshots at 375/768/1280 light and dark (own `wrangler dev` on a spare port, `/dev-sign-in`); no horizontal overflow; existing a11y patterns (labels, `role=status` for saved/voted messages, focus).
- [ ] Step 4: commit `feat(web): budget poll on admin settings and my card`.
