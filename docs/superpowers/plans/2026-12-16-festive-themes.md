# Festive Themes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group themes people notice at once, and section tabs they can't miss.

**Architecture:** A `GroupShell` component owns the header of every group page (decoration, top bar, nav) and the page body below it. `web/themes.css` holds each theme's colours, page pattern and gift-tag decoration, keyed on the existing `<html data-group-theme>`. The garland is SVG markup from a pure function sized to the measured width. The reveal burst is one canvas function.

**Tech Stack:** React 19, Tailwind 4, plain CSS and SVG, lucide-react (already installed), vitest. Server: Hono.

**Spec:** `docs/superpowers/specs/2026-12-16-festive-themes-design.md`
**Approved look:** `web/prototype/themes.html`. It is the source for every colour, shape, size and animation here: port its values, don't reinvent them. Its control bar, sample content and screen switching are not part of the product.

## Global Constraints

- Themes stay `hum`, `christmas`, `diwali`, `winter`. Hum has no decoration, pattern or burst and keeps its current colours.
- Text meets WCAG AA in every theme, light and dark: 4.5:1, or 3:1 for large text and icons. That includes text over the pattern and on the header.
- Decoration is `aria-hidden`, ignores pointer events, and stops under `prefers-reduced-motion: reduce`.
- No new dependencies, fonts or image files. The content security policy in `web/public/_headers` does not change: no remote images, no inline scripts. `data:` images and inline styles are allowed.
- No sideways page scroll from 320px up. Touch targets stay at least 44px.
- Dark mode means both `data-theme="dark"` and the system setting without `data-theme="light"`: use the existing `@variant dark`.
- `web/themes.css` is not in a cascade layer, so its rules beat Tailwind utilities. Keep selectors narrow and scoped to `:root[data-group-theme=…]`.
- Behaviour, wording and routes of existing pages don't change, apart from what a task names. Smallest diff that gets the approved look.
- Commits use the repository's configured git identity. Add no attribution, co-author, "Generated with" or session lines.

## Review Focus

1. Switching between My card and Reveal (two separate routes): the themed header must not flash plain first (Task 1).
2. A 60-character group name, with and without spaces, at 320px, in the pill and beside the theme and account buttons (Task 1).
3. The account menu opened over a dark header: its text must use card colours, not the header's white (Task 3).
4. Places that put `--color-ink` text on a colour a theme now makes dark, or the reverse: envelope, coral tag, hint chips, switches, callout (Tasks 2 and 4).
5. Leaving the reveal, or the group, while the burst is running: it stops and its canvas is removed (Task 4).

---

### Task 1: Group header shell, the new nav bar, and the theme on the invite

**Files:**
- Create: `web/components/GroupShell.tsx`
- Modify: `web/pages/Group.tsx`, `web/pages/Reveal.tsx`, `web/pages/Join.tsx`, `web/components/ThemePicker.tsx` (hook only), `web/styles.css`, `web/dark.css`, `worker/groups.ts` (join preview)
- Test: `test/themes.test.ts`; exact-shape lists in `test/groups.test.ts`, `test/join-requests.test.ts`, `test/privacy.test.ts`

**Interfaces:**
- Produces: `GroupShell({ theme, full, name, nav, busy, children }: { theme?: ThemeValue; full?: boolean; name?: ReactNode; nav?: ReactNode; busy?: boolean; children: ReactNode })`. Markup: `<div className="shell">`, then `<div className="ghead" data-full={full || undefined}>` holding `<Topbar>{name}</Topbar>` and `nav`, then `<main id="main" tabIndex={-1}>`. Task 3 adds decoration inside `.ghead`.
- Produces: `useGroupTheme(theme: ThemeValue | undefined, id?: string): ThemeValue | undefined`. Sets the attribute as now. With an `id` it remembers each group's last theme in a module-level `Map` and returns `theme ?? remembered`, which callers pass to `GroupShell`.
- Produces: `GET /api/join/:code` also returns `theme`.

- [ ] **Step 1: Failing test** in `test/themes.test.ts`: the join preview of a `winter` group has `theme: "winter"` for someone who isn't a member. Run `npx vitest run test/themes.test.ts`, expect FAIL.
- [ ] **Step 2: Server.** Add `theme` to `byCode` and to the preview response. Add it to the exact-shape lists. Run the four test files, expect PASS.
- [ ] **Step 3: Shell.** Use `GroupShell` for every state of `Group.tsx` (error, loading, admin, member), for `shell()` in `Reveal.tsx` (`full`), and for `Shell` in `Join.tsx` (`full`, no nav; keep its 640px column). The header and the body line up with today's `.app` width and padding. The nav moves out of `<main>` into the header; admins' Member/Admin switch moves with it. The admin sections stay in the body. `Join.tsx` calls `useGroupTheme(g?.theme)`.
- [ ] **Step 4: Nav bar.** Restyle `.tabbar` to the prototype's `.tabs`: a raised card-coloured bar, icon above label on phones, beside it from 700px, current one filled with `--color-accent` and `--color-accent-ink`. Icons from lucide-react at 22px: `Tag` My card, `Users` Shared, `Gift` My giftee, `MessageCircleQuestion` (or the closest name the installed version exports) Hint & Guess, `Mail` Reveal. All five labels fit at 360px without scrolling; below that the bar scrolls and the current tab stays in view, as now. Keep the visible focus ring. The admin sections use the same bar on phones, with their icons shown; the rail from 900px keeps its layout, with the current item filled the same way.
- [ ] **Step 5: Group name** in a pill, and the wordmark at 1.35rem from 520px. Under 520px the pill is on its own line below the wordmark row, and the divider is hidden. Pages without a group name keep one row.
- [ ] **Step 6: Check.** `npm test && npm run typecheck && npm run build`, expect PASS. **Commit** `Web: group header shell and a raised nav bar; invite preview returns the theme`

---

### Task 2: Theme colours, page patterns and gift tags

**Files:**
- Modify: `web/themes.css`, `web/styles.css` (body pattern, gift tag hooks), `web/dark.css` if a rule there needs a theme-safe value, `web/components/ThemePicker.tsx` (swatches and lines)

**Interfaces:**
- Consumes: the class names from Task 1.
- Produces: theme variables that later tasks read: `--band`, `--band-2`, `--band-ink` (header, Task 3), `--env`, `--env-ink`, `--seal` (envelope, Task 4), `--pat` (page pattern). The `--motif` variable and its three pictures go away.

- [ ] **Step 1: Palettes.** Map the prototype's values for the three themes, light and dark, onto the app's tokens: `--paper` to `--color-paper` (and `-2` between paper and `--sunk`), `--sunk` to `--color-paper-3`, `--card`, `--ink`, `--muted`, `--rule`, `--edge` to the same-named `--color-*`, `--btn` to `--color-accent`, `--btnink` to `--color-accent-ink`, `--btnedge` to `--color-accent-deep`, `--string` to `--color-kraft`, `--bar` to `--color-mint-deep`. Derive `--color-ink-2`, `--color-mint`, `--color-accent-3`, `--color-hill-1/2`, `--link-line` and `--secondary` so everything that uses them still reads well.
- [ ] **Step 2: Follow each token to its uses.** An accent can now be dark with white text. Search for every use of `--color-accent`, `bg-accent`, `--color-accent-3`, `--color-kraft`, `--color-mint` and `--color-mint-deep`, and fix any place where the text or mark on it no longer passes (hint chips, switch thumb, ticks, meter, selection, callout, countdown, caret, reveal flip cards). Fix with theme-scoped rules or an existing token, not new markup.
- [ ] **Step 3: Page pattern.** `body` paints `var(--pat, none)` above its grain. Use the prototype's three patterns, with marks faint enough that muted text over them still passes; lower the red berries and gold stars in Christmas dark if needed.
- [ ] **Step 4: Gift tags.** Under each theme `.gift-tag::before` becomes the ornament (bow, marigold, or the snow cap across the top) as a `data:` SVG in place of the punched hole, and the tag gets its ribbon, gold border or frosted edge. Christmas dark uses the deep red tag with gold ribbon and bow, and sets its text tokens on the tag. Content never sits under the ribbon or ornament, at 320px too, including tags that set their own padding utilities (My giftee, Hint & Guess, reveal, Overview, the invite). The ribbon looks right on centred tags.
- [ ] **Step 5: Picker.** New lines: Hum `Cream paper and pear yellow. No decoration.`, Christmas `Pine garland, twinkling lights and red bows.`, Diwali `Marigolds, lamps and gold arches.`, Winter `Icicles, snowflakes and falling snow.` Swatches match the new main colours.
- [ ] **Step 6: Check.** `npm run typecheck && npm run build && npx vitest run test/themes.test.ts`. In the report, list the contrast ratio of each text and background pair per theme and mode, worked out with a throwaway script outside the repo (oklch to sRGB, WCAG formula). Every pair passes. **Commit** `Web: festive colours, patterns and gift tags`

---

### Task 3: The festive header

**Files:**
- Create: `web/lib/festoon.ts`, `test/festoon.test.ts`
- Modify: `web/components/GroupShell.tsx`, `web/themes.css`, `web/components/ThemePicker.tsx` (hook: browser bar colour)

**Interfaces:**
- Consumes: `GroupShell`, `.ghead`, `--band*` variables.
- Produces: `festoon(theme: "christmas" | "diwali" | "winter", width: number): { top: string; edge: string; snow: { left: number; size: number; duration: number; delay: number }[] }`. `top` and `edge` are the contents of SVGs with view boxes `0 0 {width} 112` and `0 0 {width} 58`. Pure, with a fixed seed: the same input always gives the same output. `snow` is empty except for winter.

- [ ] **Step 1: Failing tests** in `test/festoon.test.ts`: for each theme at widths 320, 768 and 1920, the output contains no `NaN`, `undefined` or `Infinity`; two calls match; a wider header has at least as many garland swags (count the bows, lamps or hanging flakes); `snow` has entries only for winter, at most 46. Run `npx vitest run test/festoon.test.ts`, expect FAIL.
- [ ] **Step 2: Port** the prototype's `garland()` drawing code to `festoon`, typed. It takes no user text, so setting it with `dangerouslySetInnerHTML` is safe; say so in a comment there. Run the tests, expect PASS.
- [ ] **Step 3: Header.** In `GroupShell`, for a theme other than Hum: the full-width band (`--band` to `--band-2`), garland on top, edge at the bottom, snow for winter, stars behind the garland only in Christmas dark. Redraw on width changes with one `ResizeObserver`; use the window's width for the first paint so nothing jumps. `full` draws at the prototype's size; otherwise draw at 0.6 scale (ask `festoon` for `width / 0.6` and show it at 0.6 of the height), edge at 0.7.
- [ ] **Step 4: Text on the band.** Wordmark, group name pill, and the theme and account buttons use `--band-ink`, with hover and focus styles that show on the band. The open account menu and its buttons keep card colours. The nav bar and the Member/Admin switch stay readable.
- [ ] **Step 5: Motion.** Twinkle, flicker, turn and fall as in the prototype, all off under reduced motion (no snow at all).
- [ ] **Step 6: Browser bar.** While a theme is on, the `theme-color` metas match the top of the band for light and dark; they go back when it is removed. `ThemeToggle` changes their `media`, so change only `content`.
- [ ] **Step 7: Check.** `npm test && npm run typecheck && npm run build`. **Commit** `Web: festive header with garlands, lamps and snow`

---

### Task 4: The reveal, and the docs

**Files:**
- Create: `web/lib/burst.ts`
- Modify: `web/pages/Reveal.tsx`, `web/themes.css`, `web/styles.css` if the envelope needs a hook, `README.md`, `docs/wiki/Architecture.md`

**Interfaces:**
- Consumes: `--env`, `--env-ink`, `--seal`; the theme from `useGroupTheme`.
- Produces: `burst(theme: ThemeValue, from: Element): () => void`. Draws on one fixed canvas it adds to `body` and removes when done; the returned function stops it at once. Does nothing for Hum, under reduced motion, or when no 2D context is available.

- [ ] **Step 1: Envelope.** `.env` uses `var(--env, var(--color-kraft))` and `var(--env-ink, var(--color-ink))`. Themed sealed envelopes look like the prototype's: flap line and a round seal with the bow, lamp or snowflake, centred where the flap meets. The seal is CSS only, hidden from screen readers, and doesn't push the text out of view on a phone. Buttons inside pass contrast in every theme. The opened strip, and the tag with the Santa's name that comes out of it, match.
- [ ] **Step 2: Burst.** Port the prototype's `burst()`. Start it when "Open it" is pressed, from the envelope or name tag; stop it when the page is left. Focus still goes to the Santa's name.
- [ ] **Step 3: Docs.** README "Group themes" bullet says what a theme now changes. The wiki's Architecture page gets two or three lines: `GroupShell`, `themes.css`, `festoon.ts`, `burst.ts`, and how to add a theme. Fix anything there the change makes untrue.
- [ ] **Step 4: Check.** `npm test && npm run typecheck && npm run build`. **Commit** `Web: themed envelope and reveal burst`

The controller tests every task in a browser; don't add a component test setup.
