# Card Sharing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Members can choose to share their card (address, about, allergies, please-no, wishlist) with project mates or the whole group; sharers appear on the group dashboard for those allowed.

**Architecture:** One migration adds `group_members.card_share`; `/me` reads/writes `cardShare`; new `GET /api/groups/:id/shared-cards` filters server-side. Web: radio group on My card, "Shared with you" section on Group.tsx.

**Tech Stack:** Cloudflare Workers, Hono, D1, vitest; React 19, shadcn/ui, Tailwind v4.

**Spec:** `docs/superpowers/specs/2026-12-09-card-sharing-design.md`

## Global Constraints
- Ponytail: smallest diff; reuse `/me` flag handling in `worker/groups.ts`, `bad`/`fail`, test helpers, existing UI components. No new deps.
- Migration `migrations/0006_card_share.sql`: `ALTER TABLE group_members ADD COLUMN card_share TEXT NOT NULL DEFAULT 'santa' CHECK (card_share IN ('santa','projects','group'));`
- Values exactly `santa` | `projects` | `group`; API field `cardShare`.
- `/shared-cards` shape exactly as spec; never includes claims, hints, thread, gift state, or the caller.
- Non-sharers and empty sharers are absent (no marker, no count).
- Copy: section "Shared with you"; setting "Who can see your card and wishlist" with options "Only my Santa", "My project mates", "Everyone in the group"; help "Your Santa always can."
- Commits: repo git identity, **no Claude attribution of any kind**. Don't edit `web/index.html`.

## Review Focus
1. Member with no shared project and `projects` share → not listed for that viewer — Task 1.
2. Viewer who left the group → 404 (mustBeMember) — Task 1.
3. Wishlist item claimed by the Santa → shared view shows the item with no claim field — Task 1.
4. Invalid `cardShare` ("everyone", 1, null) → 400, value unchanged — Task 1.
5. Sharer with blank card and no wishlist → absent — Task 1.

---

### Task 1: Card sharing API
**Files:** Create `migrations/0006_card_share.sql`, `test/share.test.ts`. Modify `worker/groups.ts` (`/me` GET+PUT, new `GET /api/groups/:id/shared-cards` under the member-only block), `test/privacy.test.ts` (sweep: claims never in `/shared-cards`; non-mate gets no card), `docs/wiki/Privacy-rules.md` (row: card/wishlist visible to Santa, plus project mates/group if the member chooses).
- [ ] Failing tests: default `santa` hides from everyone; `projects` visible only to members sharing ≥1 project; `group` visible to all members; caller never in own list; Review Focus 1–5. Run `npx vitest run test/share.test.ts` → FAIL.
- [ ] Migration (+ `npm run db:migrate:local`), implement, `npx vitest run`, `npm run typecheck` → pass.
- [ ] Commit `feat: share card and wishlist with project mates or group`.

### Task 2: Card sharing screens
**Files:** Modify `web/pages/MyCard.tsx` (radio group under address), `web/pages/Group.tsx` ("Shared with you" section; tap a person to open their card read-only: address with copy button, about, allergies, please-no, wishlist links), `web/api.ts` (type `SharedCard`), `docs/wiki/Home.md` or feature list if it enumerates features.
- [ ] Implement with existing components and exact copy; section hidden when list is empty.
- [ ] `npm run typecheck`, `npx vitest run`, `npx vite build`; screenshots 375/768/1280 light+dark of My card and Group (own wrangler on a spare port, `/dev-sign-in`), no overflow; restore local data.
- [ ] Commit `feat(web): shared cards on the group dashboard`.
