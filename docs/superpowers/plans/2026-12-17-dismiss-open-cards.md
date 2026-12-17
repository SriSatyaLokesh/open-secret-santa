# Dismissible Open-Cards Banner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the open-cards banners on `MyCard.tsx` dismissible with `localStorage` persistence across page refreshes.

**Architecture:** Add a pure key helper `openCardsNoticeKey(group)` in `web/lib/utils.ts`, add `localStorage`-backed dismissal state and accessible `X` dismiss buttons inside `MyCard.tsx`, unit-test the key behavior, and verify in headless Chromium across `320px`/`1280px` light & dark.

**Tech Stack:** React 19, TypeScript, Tailwind CSS, `lucide-react` (`X`), Vitest, Playwright/Chromium.

**Spec:** `docs/superpowers/specs/2026-12-17-dismiss-open-cards-design.md`

---

### Task 1: Dismissible Open-Cards Banner & Verification

**Files:**
- Modify: `web/lib/utils.ts`
- Modify: `web/pages/MyCard.tsx`
- Create: `test/open-cards-dismiss.test.ts`

- [ ] **Step 1: Write failing unit test in `test/open-cards-dismiss.test.ts`**
  Verify `openCardsNoticeKey` returns distinct stable keys for:
  - active `openCards: true` vs closed `openCards: false` with the same `cardsOpenedAt`
  - re-opened `cardsOpenedAt` timestamp vs earlier `cardsOpenedAt`
  - different `group.id` values
  - `null` when `!openCards && !cardsOpenedAt`
- [ ] **Step 2: Run `npx vitest run test/open-cards-dismiss.test.ts` and observe RED**
- [ ] **Step 3: Implement `openCardsNoticeKey` in `web/lib/utils.ts` and dismiss UI in `web/pages/MyCard.tsx`**
  - Import `X` from `lucide-react`.
  - Read initial dismissed state from `localStorage` inside a `try/catch` and update both React state and `localStorage` on click, also re-syncing state if `noticeKey` changes (e.g., admin closes or re-opens cards).
  - Wrap the heading / closed-notice text alongside the `Button` (`variant="ghost"`, `size="sm"`, `className="size-11 min-h-11 shrink-0 p-0 -mt-1 -mr-1"`, `aria-label="Dismiss notice"`) inside a flex header row inside `<Alert>` so `Alert`'s `*:data-[slot=button]` rule does not push the dismiss button below the text.
  - On click, move focus to `document.getElementById("main")?.focus()`.
- [ ] **Step 4: Run `npm run typecheck`, `npm test`, `npm run build` and verify in headless Chromium**
  - Verify at `320px` and `1280px` (light & dark): active open-cards banner dismisses on click, stays hidden across full reload, closed-again banner also dismisses and stays hidden across reload, re-opening cards (new `cardsOpenedAt`) shows the banner again, keyboard focus moves cleanly to `#main`, and zero horizontal overflow.
- [ ] **Step 5: Commit cleanly on `feat/dismiss-open-cards`.**
