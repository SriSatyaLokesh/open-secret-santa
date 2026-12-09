# Group themes: design

Date: 2026-12-09. Status: approved by the owner ("A yes").

## Intent

The roadmap item "Themes" means **group themes**. The organiser picks a look for the group, and everyone in that group sees it on the group's pages. Office teams in India run Secret Santa around Christmas, but also around Diwali and the New Year, and a festive look makes the group feel like it belongs to the occasion. Light and dark mode keep working on top of a theme.

## Goals

- Four themes: **Hum** (today's look, the default), **Christmas** (pine green and holly red), **Diwali** (marigold and magenta), **Winter** (icy blue and berry).
- The organiser picks the theme when creating the group and can change it any time in group settings, including after the draw. A theme is not secret and does not affect the draw.
- The theme applies to every page of that group (`/g/:id/*` and `/g/:id/reveal`) for every member.
- One small motif per theme on gift tags: a star (Christmas), a diya flame (Diwali), a snowflake (Winter). Hum has none.
- Works in light and dark. Text on every themed fill meets WCAG AA (4.5:1 for body text) in both modes.

## Non-goals

- A custom colour picker.
- Themes on the landing page, sign-in, the group list, the join page, or the privacy page.
- New fonts, illustrations or images beyond the three inline SVG motifs.

## Anti-goals

- A theme that makes any text hard to read in either mode.
- A theme that leaks out of the group: after leaving a group page, the app looks like Hum again.

## Approaches

- **A, picked: token overrides.** The UI already draws every colour from a short set of custom properties (`--color-accent`, `--color-accent-deep`, `--color-accent-3`, `--color-kraft`, the paper tones). Each theme overrides those on `<html data-group-theme="…">`, with dark variants. It is small, keeps the Hum look, and adds no assets.
- B: a separate stylesheet and artwork per theme. Richer, but about four times the work and upkeep, and more bytes to download.
- C: the organiser picks colours freely. Rejected, because nothing would stop unreadable choices.

## How it works

- **Data:** migration `0007_group_theme.sql` adds `groups.theme TEXT NOT NULL DEFAULT 'hum' CHECK (theme IN ('hum','christmas','diwali','winter'))`.
- **API:**
  - `POST /api/groups` accepts an optional `theme`, defaulting to `hum`.
  - `PATCH /api/groups/:id` (the admin settings update) accepts `theme` in any draw state.
  - `GET /api/groups/:id` returns `theme`.
  - Any other value returns a 400 with "theme must be hum, christmas, diwali or winter".
- **Web:**
  - A `ThemePicker` radio fieldset, styled like `RevealMode`, with a two-colour swatch per option. It appears in New group and in Admin settings.
  - A `useGroupTheme(theme)` hook in the group and reveal pages sets `document.documentElement.dataset.groupTheme`, except for Hum, and removes it when the page unmounts.
  - The overrides live in `web/themes.css`, imported after `dark.css`.
- **Privacy:** no change. Every member already sees the group's settings, and the theme is one of them.

## Left to the builder

The exact motif SVG paths, the swatch markup, and the placement of the picker within each form (next to "How the reveal works").
