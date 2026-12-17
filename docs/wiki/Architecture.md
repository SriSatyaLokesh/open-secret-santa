# Architecture

One Cloudflare Worker serves the API (Hono) and the built React app (static assets from `dist/`). Storage is Cloudflare D1 (SQLite). Sign-in is Google OAuth with PKCE, handled in the Worker. A Cron Trigger runs every 30 minutes for the reveal and data purges. Config is in `wrangler.jsonc`.

`/` is the Worker's too: signed-out visitors get the static marketing page in `web/public/landing/`; a session cookie (or an old `?next=`/`?error=` link) gets the app, whose sign-in page lives at `/start`.

## `worker/`

| File | Role |
|---|---|
| `index.ts` | builds the Hono app (`makeApp`), mounts routes, rate limits, cron entry |
| `env.ts` | binding and dependency types (`Env`, `AppDeps`: `googleFetch`, `now`, `rng`) |
| `auth.ts` | Google sign-in, sessions, dev sign-in |
| `groups.ts` | groups, joining, members, cards |
| `draw.ts` | the pure draw algorithm |
| `drawRoutes.ts` | draw endpoints and giftee view |
| `repair.ts` | repair writes when someone leaves a drawn group |
| `gifts.ts` | two-sided gift status, overdue logic |
| `thread.ts` | Hint & Guess thread |
| `poll.ts` | anonymous budget poll (counts only) |
| `game.ts` | guess cap and message checks |
| `account.ts` | account deletion |
| `cron.ts` | scheduled reveal and purges |
| `time.ts` | exchange-date to UTC moments: `moments` gives a group's hints, late-window and reveal times (remote groups have a separate reveal date plus grace period) |
| `http.ts` | error response helper |

## `web/`

React 19, React Router, Tailwind. `main.tsx` is the entry, `api.ts` the client, `pages/` one file per screen, `components/` shared pieces (`components/ui/` for primitives), `lib/` plain functions. `web/prototype/` is a static UI reference and is not built.

Group themes: `components/GroupShell.tsx` draws the header of every group page and of the invite. `themes.css` holds each theme's colours, pattern, gift tags and envelope, under `<html data-group-theme="...">`, which `useGroupTheme` (`components/ThemePicker.tsx`) sets. `lib/festoon.ts` generates the header's garland, bottom edge and snow as SVG for a given width, and `lib/burst.ts` runs the canvas animation when a reveal opens. Hum is the base look and has no entry in these.

To add a theme: a migration that widens the `theme` CHECK on `groups`, the value in `parseGroup` in `worker/groups.ts`, an entry in `THEMES` and `BAR` in `ThemePicker.tsx`, its blocks in `themes.css`, and a branch in `festoon.ts` and `burst.ts`.

## Database

`migrations/` holds ordered SQL files (`0001_init.sql` is the full schema). Never edit an applied migration; add a new one.

## Security headers

`web/public/_headers` sets the Content-Security-Policy. It pins a sha256 of the inline theme script in `web/index.html`. If you change that script, recompute the hash and update `_headers`, or the browser will block it.

## Other

`scripts/bench-draw.ts` benchmarks draw CPU time. Design background is in the [design spec](../superpowers/specs/2026-12-04-secret-santa-design.md).
