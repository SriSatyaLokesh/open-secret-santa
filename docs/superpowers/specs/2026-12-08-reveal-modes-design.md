# Reveal modes and "keep me secret" — Design (short)

Date: 2026-12-08. Status: decided by the owner's delegated advisor [advisor, 2026-12-08] under the owner's instruction to continue autonomously. Parent spec: `2026-12-04-secret-santa-design.md` §7.7, §8. Research: V-4 ("forced public guessing backfired badly in an Indian office"). Roadmap #25.

## Intent
Let a group choose how the reveal happens, and let any Santa stay anonymous, without the reveal ever leaking a pair by elimination.

## Modes
- **private** (default): today's behaviour — each giftee sees only their own Santa at reveal.
- **party**: at reveal every member sees a reveal wall of all pairs. The admin's existing Reveal button is the party moment; no separate in-person flow.
- **none**: no reveal; you learn your Santa only by guessing correctly. `draw_state` still becomes `revealed` at `reveal_at` so purges and the leaderboard work as now.

## Keep me secret (per Santa)
- Hides the Santa's name from their giftee after reveal in private and party modes ("Your Santa is staying secret."). Hidden toggle in `none` mode (nothing to hide).
- A correct guess still shows the Santa — the game was agreed to. The toggle's help text says: "Want to stay fully secret? Turn off Hint & Guess for yourself too."
- Settable until reveal; 409 `group_locked` after. Stored on the member (survives re-draw). Never returned to anyone else, never in admin responses or counts.
- **Party wall rule:** if any Santa keeps secret, or any assignment has no Santa (`santa_id IS NULL`, e.g. after a drop-out), there is no wall: `{ pairs: null }` and everyone falls back to private. The response is identical whatever the number of hidden Santas. Never a partial wall (elimination would expose the rest).

## Who picks, when
- Admin chooses at group creation or in settings; default `private`. Shown on the invite/join preview so people join knowing it.
- After the draw the mode is locked (409 `group_locked`), except **party → private**, which only reduces exposure.

## Data / API
- Migration `0005_reveal_modes.sql`: `ALTER TABLE groups ADD COLUMN reveal_mode TEXT NOT NULL DEFAULT 'private' CHECK (reveal_mode IN ('private','party','none'));` and `ALTER TABLE group_members ADD COLUMN keep_secret INTEGER NOT NULL DEFAULT 0;`
- `revealMode` accepted by `POST /api/groups` and `PATCH /api/groups/:id` (via `parseGroup`), guarded after the draw next to the date lock; returned by `GET /api/groups/:id` and the join preview `GET /api/join/:code`.
- `keepSecret` in `GET/PUT /api/groups/:id/me` next to `leaderboardOptIn`; 409 `group_locked` once revealed.
- `GET /api/groups/:id/my-santa` order: correct guess → show Santa; not revealed → 409 `not_revealed`; mode `none` → `{ santa: null, hidden: "group" }`; Santa keeps secret → `{ santa: null, hidden: "santa" }`; else `{ santa }`. (Ruling 2026-12-09: a Santa who left the group or deleted their account also returns `{ santa: null, hidden: "santa" }`, not the old `{ santa: null }`.)
- New `GET /api/groups/:id/reveal-wall`: 409 `not_revealed` unless revealed **and** party; `{ pairs: null }` if any `keep_secret = 1` among Santas in the draw or any `santa_id IS NULL`; else `{ pairs: [{ santa: { id, name }, giftee: { id, name } }] }`. Sat-out members never appear.
- Spec §7.7 and §8 updated: in party mode every member sees all pairs after reveal; the admin still learns nothing before reveal.

## Tests to pin
Wall 409 before reveal for every role incl. admin; wall identical with 1 or many hidden/deleted; `/my-santa` hidden rules per mode incl. correct guess in all modes; `keepSecret` only in own `/me` (privacy sweep); mode change after draw 409 except party→private; keepSecret change after reveal 409; sat-out never on wall; leaderboard unchanged (detectives only).

## Screens
- New group + Admin settings: "How the reveal works" — three choices with one-line explanations; locked after the draw (party→private still allowed).
- Join preview: one line naming the mode.
- My card settings: "Keep me secret at the reveal" switch with the help text (hidden in `none`).
- Reveal page: hidden states ("Your Santa chose to stay secret." / "This group doesn't reveal Santas. Only a correct guess shows yours."), and in party mode the wall of pairs (or the fallback line "Some Santas are staying secret, so everyone sees only their own." (Copy per ruling 2026-12-09; it also covers departed Santas.) — same text whatever the count).

## Trade-offs accepted
One shy Santa turns off the wall for everyone; the mode is locked at the draw; keep-secret doesn't block a correct guess. No staged in-person reveal this season.
