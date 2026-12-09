# Group Themes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the organiser pick one of four group themes (Hum, Christmas, Diwali, Winter) that recolour every page of that group, in light and dark.

**Architecture:** One new `groups.theme` column validated in `parseGroup` like `revealMode`. In the web app, `web/themes.css` overrides the Hum colour custom properties on `<html data-group-theme="…">`, and a hook sets that attribute while a group page is mounted.

**Tech Stack:** Cloudflare Worker (Hono) + D1, vitest with `@cloudflare/vitest-plugin`; React 19 + Tailwind v4 in `web/`.

**Spec:** `docs/superpowers/specs/2026-12-09-group-themes-design.md`

## Global Constraints

- Theme values, exactly: `hum`, `christmas`, `diwali`, `winter`. Default `hum`.
- Error copy for a bad value: `theme must be hum, christmas, diwali or winter` (400 `invalid_input`, via the existing `bad()`).
- Theme can change in any draw state, including after the reveal. Only admins can change it (the existing PATCH guard).
- Light and dark both work. Text on every themed fill meets 4.5:1: `--color-accent-ink` on `--color-accent`, and `--color-ink` on `--color-accent-3` and `--color-mint`, in each mode.
- The theme never shows outside `/g/:id/*` and `/g/:id/reveal`. Leaving a group page restores Hum.
- No new dependencies, fonts or image files. Motifs are inline SVG data URIs in CSS.
- Never edit the inline script in `web/index.html` (its CSP hash is pinned).
- Commits use the repo's configured git identity. Never add `Co-authored-by: Claude`, "Generated with Claude Code", or any Claude/AI attribution or session trailer to commits or PRs.

## Review Focus

1. A PATCH that omits `theme` (e.g. only `name`) must keep the stored theme, not reset it to `hum`. Pinned in Task 1.
2. Switching from a themed group to a Hum group, or to `/groups`, in the same tab must drop the old theme (no stale `data-group-theme`). Pinned in Task 2 by the hook's cleanup and checked in the browser.
3. Dark mode with a theme: the theme's dark values must win over `dark.css` (selector specificity). Checked in Task 2 with computed styles.
4. The join page (`GET /api/join/:code`) is outside scope and must not start returning or applying a theme. Nothing to add; reviewers confirm.
5. A non-string theme (`theme: 3`, `null`) returns 400, not a 500 or a stored `"3"`. Pinned in Task 1.

---

### Task 1: Server: `groups.theme`

**Files:**
- Create: `migrations/0007_group_theme.sql`
- Modify: `worker/groups.ts` (the `GroupFields` type ~line 23, `parseGroup` ~line 25-46, create ~line 50-59, GET ~line 161, PATCH ~line 167-179)
- Test: `test/themes.test.ts` (new)
- Docs: `docs/wiki/Deploying.md` if it lists migrations; `docs/wiki/Architecture.md` if it lists group columns (check both; add one line each only where such a list exists)

**Interfaces:**
- Produces: `GET /api/groups/:id` body gains `theme: "hum" | "christmas" | "diwali" | "winter"`. `POST /api/groups` and `PATCH /api/groups/:id` accept optional `theme`.

- [ ] **Step 1: Write the migration**

`ALTER TABLE groups ADD COLUMN theme TEXT NOT NULL DEFAULT 'hum' CHECK (theme IN ('hum','christmas','diwali','winter'));`

- [ ] **Step 2: Write the failing tests in `test/themes.test.ts`** (same setup style as `test/reveal.test.ts`: `api`, `createUser`, `deps` with a fixed `now`)

- `new groups default to hum`: POST without theme, then GET gives `body.theme === "hum"`.
- `create with a theme`: POST `{…, theme: "diwali"}`, then GET gives `"diwali"`.
- `rejects unknown or non-string themes`: POST with `theme: "neon"`, `theme: 3` and `theme: null` each give status 400, and the message equals `theme must be hum, christmas, diwali or winter`.
- `admin can change it after the draw`: create, add members to reach 4, draw (as `test/reveal.test.ts` does), then PATCH `{ theme: "winter" }` gives 200 and GET gives `"winter"`.
- `PATCH without theme keeps it`: create with `"christmas"`, PATCH `{ name: "Renamed" }` gives 200, and GET still gives `"christmas"`.
- `non-admin cannot change it`: a member's PATCH `{ theme: "winter" }` gives 403.

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run test/themes.test.ts`
Expected: FAIL (`theme` undefined / 400 not returned)

- [ ] **Step 4: Implement**

- Add `theme: string` to `GroupFields`.
- In `parseGroup`, add a check next to the `revealMode` one: `typeof g.theme === "string"` and in the list, else the exact error copy. Return `theme` in the parsed object.
- Create defaults `theme: "hum"`. PATCH reads the current `theme` into `cur`, so an omitted field keeps the stored value.
- Add `theme` to the INSERT, the GET select and the PATCH UPDATE.
- No draw-state guard for theme.

- [ ] **Step 5: Apply the migration locally and run the whole suite**

Run: `npm run db:migrate:local` then `npx vitest run`
Expected: all pass (207 existing + 6 new).

- [ ] **Step 6: Commit**

`git add migrations/0007_group_theme.sql worker/groups.ts test/themes.test.ts docs/wiki` then `git commit -m "feat: group theme setting (hum, christmas, diwali, winter)"`

---

### Task 2: Web: theme picker, theme styles, motifs

**Files:**
- Create: `web/themes.css`, `web/components/ThemePicker.tsx`
- Modify: `web/styles.css` (import line after `@import "./dark.css";`; `.gift-tag` background to carry a `--motif` layer), `web/pages/Group.tsx` (`Group` type gains `theme`; call the hook), `web/pages/Reveal.tsx` (its `Group` Pick gains `"theme"`; call the hook), `web/pages/NewGroup.tsx` and `web/pages/Admin.tsx` (render `ThemePicker` right after `RevealMode`; send `theme` from the form)

**Interfaces:**
- Consumes: Task 1's `theme` field on `GET /api/groups/:id`, and `theme` accepted by POST and PATCH.
- Produces:
  - `export type ThemeValue = "hum" | "christmas" | "diwali" | "winter"`, exported from `ThemePicker.tsx`.
  - `export function ThemePicker({ value = "hum" }: { value?: ThemeValue })`, an uncontrolled radio group named `theme`.
  - `export function useGroupTheme(theme: ThemeValue | undefined): void`, in the same file.

- [ ] **Step 1: `ThemePicker`**

Copy the `RevealMode` fieldset structure: a legend "Theme", one radio per value, labels `Hum`, `Christmas`, `Diwali`, `Winter`. Each label shows a swatch: two 16px circles filled with that theme's light `--color-accent` and `--color-accent-3`. Use literal oklch values from the table below, set as inline style on the swatch spans; this one place is allowed to hold literal colours, because the swatch previews a theme that isn't applied yet. No disabled states.

- [ ] **Step 2: `useGroupTheme`**

`useEffect` sets `document.documentElement.dataset.groupTheme = theme` when `theme` is set and not `"hum"`. Otherwise it deletes the attribute. The cleanup deletes it. Call it in `Group` (with the loaded group's theme) and in `Reveal`. Pass `undefined` while the group is loading.

- [ ] **Step 3: Forms**

`NewGroup` and `Admin` read `d.get("theme")` and send it as `theme`. In Admin, render `<ThemePicker key={group.theme} value={group.theme} />`.

- [ ] **Step 4: `web/themes.css`**

For each theme, write a block `:root[data-group-theme="<t>"] { … }` with the light values, plus a dark variant using the same `dark` custom variant as `web/dark.css` (`@variant dark { … }` nested inside). Values:

| theme | mode | --color-accent | --color-accent-deep | --color-accent-3 | --color-kraft | paper (paper, paper-2, paper-3) |
|---|---|---|---|---|---|---|
| christmas | light | oklch(80% 0.13 145) | oklch(62% 0.13 148) | oklch(68% 0.19 25) | oklch(52% 0.13 25) | unchanged |
| christmas | dark | oklch(80% 0.13 145) | oklch(55% 0.12 148) | oklch(44% 0.15 25) | oklch(45% 0.12 25) | unchanged |
| diwali | light | oklch(82% 0.15 70) | oklch(66% 0.15 60) | oklch(68% 0.2 350) | oklch(60% 0.12 80) | unchanged |
| diwali | dark | oklch(82% 0.15 70) | oklch(58% 0.14 60) | oklch(44% 0.16 350) | oklch(50% 0.1 80) | unchanged |
| winter | light | oklch(86% 0.07 225) | oklch(68% 0.09 230) | oklch(70% 0.15 5) | oklch(60% 0.05 240) | oklch(97% 0.008 240), oklch(94.5% 0.012 240), oklch(91% 0.016 240) |
| winter | dark | oklch(86% 0.07 225) | oklch(58% 0.08 230) | oklch(44% 0.13 5) | oklch(48% 0.05 240) | unchanged (dark paper) |

Each block also sets `--motif` to an inline SVG data URI, about 24px: a five-point star in the theme's accent-3 for Christmas, a diya (a small bowl with a flame) in marigold for Diwali, and a six-arm snowflake in `oklch(60% 0.08 230)` for Winter. Hum sets nothing.

- [ ] **Step 5: Motif on gift tags**

In `web/styles.css`, give `.gift-tag` and `.gift-tag--coral` a first background layer `var(--motif, none) top 20px right 20px / 28px no-repeat` in front of the existing grain/fibre/fill layers. Keep the rest of the shorthand as it is.

- [ ] **Step 6: Verify (no web test harness exists)**

Run: `npx tsc --noEmit -p web && npm run build`
Expected: no errors.

Then `npm run db:migrate:local` and `npm run dev`. Sign in at `/dev-sign-in`, make a group per theme, and for each one, in light and in `[data-theme="dark"]`:
- check in the console that `getComputedStyle(document.documentElement).getPropertyValue('--color-accent')` matches the table;
- check that the gift tag on My giftee or My card shows the motif;
- go to `/groups` and confirm `document.documentElement.dataset.groupTheme` is undefined.

Report the computed values in the task report.

- [ ] **Step 7: Commit**

`git add web/themes.css web/components/ThemePicker.tsx web/styles.css web/pages/Group.tsx web/pages/Reveal.tsx web/pages/NewGroup.tsx web/pages/Admin.tsx` then `git commit -m "feat(web): group themes picker, theme colours and gift-tag motifs"`
