# Themed Group Cards & Personal Attention Indicator Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Decorate home-screen group cards with each group's theme, improve card UI/UX hierarchy, and show a personal red exclamation **"Needs attention"** indicator when the signed-in user has an action to take.

**Architecture:** Extend `GET /api/groups` in `worker/groups.ts` to return `theme` and a SQL-computed `needsAttention` boolean covering the 5 personal action conditions (and `false` for restricted members). Update `web/themes.css` so `.gift-tag[data-group-theme="..."]` inherits that theme's tokens and decorations per card in light and dark modes, then update `web/pages/Groups.tsx` with the themed card layout and red exclamation **"Needs attention"** badge.

**Tech Stack:** Cloudflare Workers, D1 (SQLite), Hono, React 19, TypeScript, Tailwind CSS, `lucide-react`, Vitest, Playwright/Chromium.

**Spec:** `docs/superpowers/specs/2026-12-18-themed-group-cards-and-attention-design.md`

## Global Constraints

- Work in an isolated git worktree (`feat/home-themed-cards`) off `main`. Do not use `--remote`, never read `.dev.vars`, and add no AI attribution trailers in commits.
- Privacy: `restricted` members receive `theme: "hum"` and `needsAttention: false` on `GET /api/groups`; `needsAttention` NEVER reflects another member's missing details, pairs, or claims.
- Match existing code style, CRLF line endings where files use CRLF, and plain concise UI copy with no em dashes.
- `npm run typecheck`, `npm test`, and `npm run build` must pass cleanly after final edits.

## Review Focus

1. **Restricted member isolation (`test/rbac.test.ts` & `test/home-attention.test.ts`):** A restricted member with missing details, an open poll, or an unopened match must still receive `needsAttention: false` and `theme: "hum"` on `GET /api/groups`.
2. **Personal-only scope:** Another member having `MISSING` details, or another member not opening their match, must NOT set `needsAttention: true` for the caller (including when the caller is an admin).
3. **Revealed & sitting-out boundaries:** When `draw_state = 'revealed'`, missing details, pending join requests, and unconfirmed gifts no longer trigger `needsAttention`; when `sat_out = 1`, missing details and unopened match do not trigger `needsAttention`.
4. **Multi-theme isolation on `/`:** A user in groups with `hum`, `christmas`, `diwali`, and `winter` renders each card in its own theme (light & dark) without changing `:root` page background or overflowing `320px`.
5. **Contrast & accessibility:** The red exclamation **"Needs attention"** indicator passes WCAG AA contrast across all 4 themes in both light and dark modes (including Christmas dark ruby cards), and card `<Link>` keeps accessible focus rings and clean text hierarchy.

---

### Task 1: `GET /api/groups` `theme` + Personal `needsAttention` API & Tests

**Files:**
- Modify: `worker/groups.ts` (`GET /api/groups`, lines 99-105)
- Create: `test/home-attention.test.ts`
- Modify: `test/rbac.test.ts` (line 65 exact `.toEqual` for restricted member's `/api/groups` item)

**Interfaces:**
- `GET /api/groups` item shape:
  `{ id: string, name: string, role: "admin" | "member", drawState: "open" | "drawn" | "locked" | "revealed", exchangeDate: string, groupType: "in_person" | "remote", restricted: boolean, theme: "hum" | "christmas" | "diwali" | "winter", needsAttention: boolean }`

- [ ] **Step 1: Write failing tests in `test/home-attention.test.ts`**
  Cover:
  1. `GET /api/groups` returns `theme` (`hum`, `christmas`, `diwali`, `winter`) and `needsAttention: false` when a member has no pending personal tasks.
  2. Missing required details (`MISSING`): sets `needsAttention: true` for the member missing `country`/`address`/`phone` (before reveal), stays `false` for another member (even admin) who has filled theirs, clears once filled, and stays `false` for a sitter (`sat_out = 1`) or revealed group.
  3. Unopened drawn match: sets `needsAttention: true` when `draw_state IN ('drawn', 'locked')`, `sat_out = 0`, `opened_match_at IS NULL`; clears on `POST /giftee`; stays `false` for sitters.
  4. Open budget poll: sets `needsAttention: true` when `draw_state = 'open'`, `poll_options IS NOT NULL`, and caller hasn't voted; clears after `PUT /poll/vote`.
  5. Gift confirmation & overdue send: sets `needsAttention: true` for giftee when `sent_at IS NOT NULL AND received_at IS NULL`, clears on `POST /received`; sets `needsAttention: true` for Santa when `sent_at IS NULL` and `LATE_AT <= now`, clears on `POST /sent` (stays `false` before `LATE_AT`).
  6. Admin pending join requests: sets `needsAttention: true` for `role = 'admin'` when a `join_requests` row exists (`draw_state <> 'revealed'`), clears on approve/decline, and stays `false` for non-admin members and revealed groups.
  7. Restricted member: receives `restricted: true, theme: "hum", needsAttention: false` even when missing details / open poll / unopened match apply.
- [ ] **Step 2: Run `npx vitest run test/home-attention.test.ts` and observe RED**
- [ ] **Step 3: Implement `theme` and `needsAttention` in `worker/groups.ts` (`GET /api/groups`)**
  - Select `g.theme` and compute `needsAttention` in SQL using `c.var.deps.now().toISOString()` and `MISSING` + `LATE_AT` (referencing `g.late_at` / `g.reveal_at`), gated by `m.restricted = 0`.
  - Map `theme: r.restricted ? "hum" : r.theme`, `restricted: !!r.restricted`, `needsAttention: !!r.needsAttention`.
- [ ] **Step 4: Update `test/rbac.test.ts` line 65** to include `theme: "hum", needsAttention: false`.
- [ ] **Step 5: Run `npm run typecheck && npm test` and commit Task 1.**

---

### Task 2: Per-Card Theme CSS, Home Card UI/UX & Red "Needs attention" Badge

**Files:**
- Modify: `web/themes.css` (scope theme tokens & `.gift-tag` decorations to also match `.gift-tag[data-group-theme="..."]`)
- Modify: `web/pages/Groups.tsx` (`Group` type, `GroupTag` layout, `data-group-theme`, red exclamation `"Needs attention"` badge)

**Interfaces:**
- Consumes Task 1's `theme` and `needsAttention` fields from `GET /api/groups`.

- [ ] **Step 1: Update `web/themes.css`**
  - Extend `:root[data-group-theme="christmas"]`, `:root[data-group-theme="diwali"]`, and `:root[data-group-theme="winter"]` (light and `@variant dark`) token blocks to also match `.gift-tag[data-group-theme="..."]`.
  - Extend `:root[data-group-theme] .gift-tag::before` and per-theme `.gift-tag` decoration rules (`christmas`, `diwali`, `winter`, including dark variants and `.gift-tag--still`) to also match `.gift-tag[data-group-theme="..."]`.
  - Ensure `.gift-tag[data-group-theme]` inside `Groups.tsx` (`<ul className="... pt-3">`) has enough top/vertical spacing so the bow/marigold/snow cap never clips or collides with the `<h2>Your groups</h2>` heading above it.
- [ ] **Step 2: Update `web/pages/Groups.tsx`**
  - Add `theme: ThemeValue` and `needsAttention: boolean` to `Group` type (importing `ThemeValue` from `../components/ThemePicker`).
  - Pass `data-group-theme={g.theme === "hum" ? undefined : g.theme}` on the `GroupTag` `<Link>`.
  - Upgrade `GroupTag` layout & UI/UX:
    - Remove link underline on the card (`no-underline hover:no-underline`), add gentle hover/focus elevation (`transition-[transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:rotate-0`).
    - Header with group title (`text-xl font-semibold [overflow-wrap:anywhere]`) and, when `g.needsAttention`, a prominent red exclamation pill (`CircleAlert` from `lucide-react` + `"Needs attention"`, styled with high-contrast error tint/border `bg-[color-mix(in_oklab,var(--color-error)_14%,var(--color-card))] text-error border border-[color-mix(in_oklab,var(--color-error)_45%,transparent)]` so it meets AA contrast on every light/dark theme including Christmas dark ruby).
    - Keep role & draw-state badges (`You run it` / `Member`, `Open` / `Names drawn` / `Revealed`) cleanly grouped.
    - Improve date & countdown hierarchy: e.g. `<p className="text-sm text-ink-2 mt-auto pt-1">Gifts {g.groupType === "remote" ? "opened" : "swapped"} <strong className="font-semibold text-ink">{fmtDate(g.exchangeDate)}</strong> · <span className="text-muted"><Countdown date={g.exchangeDate} /></span></p>`.
    - Adjust `.groups` grid `gap-y` / top padding if needed so Christmas bow / Diwali marigold / Winter snow cap have generous breathing room above each row.
- [ ] **Step 3: Run `npm run typecheck`, `npm test`, and `npm run build`**
- [ ] **Step 4: Verify in headless Chromium** against local `npx wrangler dev --var DEV_LOGIN:1` (scratch D1, all 14 migrations applied, server stopped and scratch files removed afterward):
  - Seed a user belonging to 4 groups (`hum`, `christmas`, `diwali`, `winter`), with `needsAttention: true` on at least two (e.g. missing details, pending join request) and `false` on others.
  - Verify all 4 cards render their distinct theme decorations simultaneously on `/` without changing page background, red exclamation `"Needs attention"` badge appears only on action-required cards, WCAG AA contrast passes across light & dark modes at `320px` and `1280px`, and zero horizontal overflow (`scrollWidth <= innerWidth`).
- [ ] **Step 5: Commit Task 2 cleanly.**
