# Reveal Cards Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the party-reveal arrow trail graph with a grid of hanging flip cards (one per person, with random emojis per reload, desktop hover flip, and 5-per-row phone tap pop-up spin) above the summary table.

**Architecture:** All changes are client-side in `web/` (plus pure unit tests in `test/` and `README.md` wording). `web/lib/revealCards.ts` provides a 100-emoji pool, per-load shuffled `person.id -> emoji` mapping, and alphabetical pair sorting; `web/components/RevealCards.tsx` + `RevealCards.css` render the hanging card grid, desktop 3D flip, phone pop-up spin dialog, and alphabetical summary table using the existing `/reveal-wall` `Pair[] | null` payload. Unused trail-graph files (`chains.ts`, `SantaGraph.tsx`, `SantaGraph.css`, `chains.test.ts`) are removed.

**Tech Stack:** React 19, TypeScript, CSS 3D transforms & animations, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-reveal-cards-design.md`

## Global Constraints

- No server, database, or `/reveal-wall` API changes.
- Keepsecret fallback stays `{"pairs":null}` -> `"Some Santas are staying secret, so everyone sees only their own."`.
- When `guesses` is absent on `pairs` (`show_guesses = 0`, `gameOn = false`, or `< 6` participants), show no guess wording, no guess count, no card-back guess badge, and no guess table column.
- No new dependencies. Colors through design tokens. Focus-visible on every interactive control, >=44px tap targets on phones, works at 375, 768, and 1280 px, light and dark, and all 4 themes (`hum`, `christmas`, `diwali`, `winter`) with zero horizontal page scroll. Never edit the inline script in `web/index.html`.
- Honor `prefers-reduced-motion: reduce` (no 3D spin animation; flipped content must still appear cleanly).
- Commits use the repo's configured git identity. Never add `Co-authored-by`, "Generated with...", or any AI attribution to commits.

## Review Focus

1. Duplicate names (`Priya` and `Priya` with distinct `id`s): emoji assignment and sorting must key by `id`, never merge two people with the same name. Pinned in Task 1.
2. 100 participants: `EMOJIS` has at least 100 distinct emojis so no two people collide on a single load, and a 100-card 5-column mobile grid wraps without horizontal overflow. Pinned in Tasks 1 and 2.
3. Missing `guesses` key: no guess count, no badge on flipped card back, and no 3rd table column. Pinned in Task 2.
4. Phone tap pop-up vs desktop hover flip: tapping on `< 720px` opens an accessible dialog (`Escape`, Close button, backdrop click, focus return to trigger); hovering/clicking on desktop flips in place without opening a modal. Pinned in Task 2.
5. Reduced motion: flipping/pop-up remains readable with no 3D backface occlusion when animations/transitions are disabled. Pinned in Task 2.

---

### Task 1: Emoji pool, assignment, and sorting helper

**Files:**
- Create: `web/lib/revealCards.ts`, `test/revealCards.test.ts`
- Delete (in Task 2 once `RevealCards` replaces `SantaGraph`): `web/lib/chains.ts`, `test/chains.test.ts`

**Interfaces:**
- Produces, in `web/lib/revealCards.ts` (must not import React, so Vitest loads it directly):
  - `export type Person = { id: string; name: string }`
  - `export type Pair = { santa: Person; giftee: Person; guesses?: number | null }`
  - `export const EMOJIS: readonly string[]` (100 distinct emojis)
  - `export function assignEmojis(pairs: Pair[], rng?: () => number): Map<string, string>` (shuffles `EMOJIS` using Fisher-Yates with `rng` defaulting to `Math.random`, assigns one emoji per unique `person.id` across both `santa` and `giftee`, wrapping modulo `EMOJIS.length` only if >100 unique IDs)
  - `export function sortRevealPairs(pairs: Pair[]): Pair[]` (returns a new array sorted by `a.giftee.name.localeCompare(b.giftee.name)` with `a.giftee.id.localeCompare(b.giftee.id)` tie-breaker)

- [ ] **Step 1: Write the failing tests in `test/revealCards.test.ts`**

  - `EMOJIS holds at least 100 distinct emojis`: `expect(new Set(EMOJIS).size).toBeGreaterThanOrEqual(100)`.
  - `assignEmojis gives every person up to 100 a unique emoji and reuses it across roles`: 100-person cycle (`0..99`) yields 100 unique emojis in the returned `Map`, and every person's `santa.id` and `giftee.id` map to the same emoji.
  - `assignEmojis separates duplicate names by id`: two people named `"Priya"` (`id: "1"` and `id: "2"`) receive distinct emojis.
  - `assignEmojis changes with rng`: different `rng` seeds produce different emoji assignments.
  - `sortRevealPairs sorts alphabetically by giftee name with id tie-breaker and preserves guesses`: unsorted input including two `"Priya"` entries (`"2"`, `"1"`) and `"Arjun"` returns `"Arjun"`, `"Priya"` (`"1"`), `"Priya"` (`"2"`) without mutating the input array and keeping `guesses` intact.

- [ ] **Step 2: Run tests to verify failure**

  Run: `npx vitest run test/revealCards.test.ts`
  Expected: FAIL (`Cannot find module '../web/lib/revealCards'`).

- [ ] **Step 3: Implement `web/lib/revealCards.ts`**

  Define `Person`, `Pair`, 100 distinct festive/playful emojis in `EMOJIS`, Fisher-Yates shuffle in `assignEmojis(pairs, rng = Math.random)`, and `sortRevealPairs(pairs)`.

- [ ] **Step 4: Run tests to verify pass**

  Run: `npx vitest run test/revealCards.test.ts`
  Expected: PASS (5/5 tests).

- [ ] **Step 5: Commit**

  `git add web/lib/revealCards.ts test/revealCards.test.ts && git commit -m "feat(web): add reveal card emoji assignment and sorting helper"`

---

### Task 2: `RevealCards` component, `Reveal.tsx` wiring, and cleanup

**Files:**
- Create: `web/components/RevealCards.tsx`, `web/components/RevealCards.css`
- Modify: `web/pages/Reveal.tsx` (swap `SantaGraph` -> `RevealCards`, `Pair` import -> `../lib/revealCards`), `README.md:70`
- Delete: `web/components/SantaGraph.tsx`, `web/components/SantaGraph.css`, `web/lib/chains.ts`, `test/chains.test.ts`

**Interfaces:**
- Consumes: `Pair`, `assignEmojis`, `sortRevealPairs` from `../lib/revealCards`.
- Produces: `export function RevealCards({ pairs }: { pairs: Pair[] | null })` in `web/components/RevealCards.tsx`.

- [ ] **Step 1: Build `web/components/RevealCards.tsx` and `web/components/RevealCards.css`**

  - Outer wrapper matches existing `<Card asChild className="wall grid gap-3 min-w-0"><section aria-labelledby="wall-h">` with `<h2 id="wall-h">Who gave to whom</h2>`.
  - When `pairs === null`, render `<p className="small">Some Santas are staying secret, so everyone sees only their own.</p>`.
  - Otherwise, memoize `sorted = useMemo(() => sortRevealPairs(pairs), [pairs])` and `emojis = useMemo(() => assignEmojis(pairs), [pairs])`, and `results = pairs.some((p) => p.guesses !== undefined)`.
  - Intro line: `{results && `${pairs.filter((p) => p.guesses != null).length} of ${pairs.length} guessed their Santa. `}Hover or tap a card to reveal their Santa, or scroll down for the table.`
  - Skip link `<a className="rc-skip" href="#wall-t">Skip to the table</a>`.
  - Hanging card grid (`.rc-grid`):
    - `< 720px`: `grid-template-columns: repeat(5, minmax(0, 1fr))` with tight gap (`12px 6px`), each tag `min-height: 62px` (>= 44px touch target), hole punch (`::before`), kraft string (`::after`), subtle alternating tilt, emoji + 2-line clamped name on the front.
    - `>= 720px`: `grid-template-columns: repeat(auto-fill, minmax(132px, 1fr))` (`gap: 24px 14px`), card height `148px` with 3D `perspective` + `.rc-inner` (`transform-style: preserve-3d`), front face (`backface-visibility: hidden`) showing person's emoji + full readable name, back face (`rotateY(180deg)`, accent surface) showing `"{giftee.name}'s Santa was"`, Santa's emoji + name, and (when `results`) guess badge (`✓ Guessed in N` or `Didn't guess`).
    - Desktop hover flips via CSS (`@media (hover: hover) and (min-width: 720px)` `.rc-card:hover .rc-inner`); clicking/pressing a card on desktop also toggles `flippedId` (`.is-flipped`) for keyboard/touch-laptop users.
    - On phone (`!window.matchMedia("(min-width: 720px)").matches`), clicking/tapping opens a centered pop-up modal (`role="dialog"`, `aria-modal="true"`, `aria-labelledby="rc-pop-title"`) containing an enlarged hanging card that animates (`scale` + `rotateY(180deg)`) to reveal `"{giftee.name}'s Santa was"`, Santa's emoji + name, guess badge (when `results`), and a `Close` button (`min-h-11`). Pressing `Escape` or clicking the backdrop closes it and returns focus to the triggering card `<button>`.
    - Under `@media (prefers-reduced-motion: reduce)`: disable 3D animation/transitions and toggle front/back visibility cleanly so the revealed back never gets clipped or hidden.
  - Summary table (`<table className="rc-table" id="wall-t" tabIndex={-1}>`) directly below:
    - Caption: `"The same details as a list, ordered alphabetically by person."`
    - Columns: `Person` (`l.giftee.name` as `<th scope="row">`), `Secret Santa` (`l.santa.name`), and (when `results`) `Did they guess?` (`Yes, in N guess(es)` / `No`).

- [ ] **Step 2: Wire `web/pages/Reveal.tsx`, update `README.md`, and remove old graph files**

  - Update `web/pages/Reveal.tsx` imports and both `<SantaGraph pairs={data.wall} />` sites to `<RevealCards pairs={data.wall} />`.
  - Update `README.md` step 8: replace `"as a graph and a table"` with `"as hanging reveal cards and a table"`.
  - Delete `web/components/SantaGraph.tsx`, `web/components/SantaGraph.css`, `web/lib/chains.ts`, `test/chains.test.ts`.

- [ ] **Step 3: Verify tests, types, build, and live browser behavior**

  - Run `npx vitest run --no-file-parallelism && npm run typecheck && npm run build`: expect all tests pass, exit 0.
  - Run `npx wrangler dev --var DEV_LOGIN:1 --port 8794` with SQL-seeded revealed party groups (6, 12, 100 people, `show_guesses = 0`, and keep-secret Santa) and verify with Playwright at 375, 768, and 1280 px, light and dark, all 4 themes, and `prefers-reduced-motion`:
    - 5 cards per row at 375px with zero horizontal page scroll and >=44px tap targets.
    - Tapping a card on 375px opens the pop-up spin modal with matching Santa, emoji, and guess badge; `Escape`/Close restores focus.
    - Desktop hover/click flips in place without opening the modal.
    - Reloading changes assigned emojis while keeping a person's front emoji identical to their Santa emoji on others' backs.
    - Keep-secret shows fixed line only; pre-0010 (`show_guesses = 0`) hides guess counts/badges/column.
  - Stop dev server cleanly.

- [ ] **Step 4: Commit**

  `git add -A && git commit -m "feat(web): replace party reveal graph with hanging flip cards"`
