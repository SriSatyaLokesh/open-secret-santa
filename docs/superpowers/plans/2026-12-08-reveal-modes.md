# Reveal Modes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Groups pick private / party / none reveals; any Santa can keep their name secret at reveal; the party wall never leaks by elimination.

**Architecture:** One migration; `revealMode` through `parseGroup` and the group/join responses; `keepSecret` through `/me`; `/my-santa` gains hidden states; new `GET /reveal-wall`. Web: settings choice, join line, My card switch, Reveal page states and wall.

**Tech Stack:** Cloudflare Workers, Hono, D1, vitest; React 19, shadcn/ui, Tailwind v4.

**Spec:** `docs/superpowers/specs/2026-12-08-reveal-modes-design.md`

## Global Constraints
- Ponytail: smallest diff; reuse `parseGroup`, the date-lock guard, `/me` flag handling, `fail`, test helpers. No new deps.
- Migration `migrations/0005_reveal_modes.sql` exactly as spec.
- Response shapes, order of `/my-santa` checks, error codes and exact user-facing copy as in the spec.
- Nothing about modes or `keepSecret` changes any response before reveal; `keepSecret` is never in another person's or the admin's response.
- Commits: repo git identity, **no Claude attribution of any kind**. Don't edit `web/index.html`.

## Review Focus
1. Wall with exactly one hidden Santa vs several → byte-identical `{ pairs: null }` — Task 1.
2. Drop-out orphan (`santa_id IS NULL`) → no wall — Task 1.
3. party → private allowed after draw; every other change 409 — Task 1.
4. Correct guess shows the Santa even in `none` and with keep-secret — Task 1.
5. Sat-out members absent from the wall — Task 1.

---

### Task 1: Reveal modes API
**Files:** Create `migrations/0005_reveal_modes.sql`, `test/reveal.test.ts`. Modify `worker/groups.ts` (parseGroup, POST/PATCH, GET group, join preview, `/me`), `worker/gifts.ts` (`/my-santa`, new `/reveal-wall`), `test/privacy.test.ts` (sweep: `keepSecret` only in own `/me`; `/reveal-wall`), parent spec §7.7/§8 lines, `docs/wiki/Privacy-rules.md` and `docs/wiki/Draw-and-repair.md` (short additions).
- [ ] Failing tests covering the spec's "Tests to pin" and the Review Focus. Run → FAIL.
- [ ] Migration (+ `npm run db:migrate:local`), implement, run `npx vitest run`, `npm run typecheck` → pass.
- [ ] Commit `feat: reveal modes and keep me secret`.

### Task 2: Reveal modes screens
**Files:** Modify `web/pages/NewGroup.tsx`, `web/pages/Admin.tsx` (settings), `web/pages/Join.tsx` (preview line), `web/pages/MyCard.tsx` (switch), `web/pages/Reveal.tsx` (hidden states, wall).
- [ ] Implement per spec "Screens" with existing components and exact copy; locked choice after draw shows only the allowed party→private change.
- [ ] `npm run typecheck`, `npx vitest run`, `npx vite build`; screenshots 375/768/1280 light+dark of each changed screen (own wrangler on a spare port, `/dev-sign-in`), no overflow; restore local data.
- [ ] Commit `feat(web): reveal modes, keep me secret, party wall`.
