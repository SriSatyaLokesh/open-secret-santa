# Remote Groups and Reveal Graph Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remote groups get a separate, admin-approved reveal day with hints starting on exchange day, and party groups get a graph and table of who gave to whom at the reveal.

**Architecture:** Saving a group works out its key moments (`hints_at`, `late_at`, `reveal_at`) and stores them; other server code reads those and doesn't branch on group type. The cron job is unchanged. The graph is our own trail of gift tags fed by the existing all-or-nothing `/reveal-wall` endpoint.

**Tech Stack:** Cloudflare Worker (Hono, TypeScript) + D1, vitest with `@cloudflare/vitest-plugin`; React 19, React Router, Tailwind 4 in `web/`.

**Spec:** `docs/superpowers/specs/2026-12-16-remote-groups-design.md` (R) and `docs/superpowers/specs/2026-12-16-reveal-graph-design.md` (G)

## Global Constraints

- Group types, exactly: `in_person` (default), `remote`. In-person behaviour doesn't change; existing tests pass without edits, except the exact join-preview shapes named in Task 1.
- Remote: exchange day at least 7 days away when set; reveal date 1 to 60 days after exchange day; `graceDays` 1 to 30, default 14; send-by is exchange day minus 7; `late_at` is exchange day minus 5. All moments are 09:00 in the group's time zone.
- Nobody, admins included, learns or can narrow down a pair before the reveal. No copy tells a Santa to ask anyone about their giftee.
- Privacy is enforced by the server: never send a field and hide it in the UI.
- The party wall is all pairs or exactly `{"pairs":null}`.
- In the UI, format days from the date strings (`exchangeDate`, `revealDate`), never from an instant, so a viewer in another time zone sees the right day. Format instants with `timeZone: group.timezone`.
- No new dependencies. Colours through tokens. Focus-visible on every control, 44px targets. Works at 375, 768 and 1280 px, light and dark, with no horizontal page scroll. Never edit the inline script in `web/index.html`.
- Commits use the repo's configured git identity. Never add `Co-authored-by: Claude`, "Generated with Claude Code", a session trailer or any AI attribution to commits, issues or PRs. This applies to subagents too.

## Review Focus

1. A remote group whose planned reveal day has passed: saving only a new name must still work. Pinned in Task 1.
2. A stale tab or old client saves settings without the new fields: the remote schedule must be kept, not reset. Pinned in Task 1.
3. A group switched to remote then back to in person: no leftover reveal date or hint delay. Pinned in Task 1.
4. A remote group revealed before exchange day: the thread reads closed, and the hint sent with the gift is released, not stuck. Pinned in Task 2.
5. Two people with the same name, or a chain broken by someone leaving: the graph must not merge people or loop forever. Pinned in Task 6.

## Delivery

One epic ("Remote groups and reveal graph"), one story issue and PR per task, in order, each branched from updated `main` with "Closes #N". The specs and this plan go in first, from `docs/remote-groups-design`. Run migrations before deploying.

## Files

| File | Responsibility |
|---|---|
| `migrations/0009_remote_groups.sql`, `migrations/0010_show_guesses.sql` | New columns |
| `worker/time.ts` | Date arithmetic and the moments |
| `worker/groups.ts` | Validation, storage, group and join responses |
| `worker/gifts.ts`, `worker/drawRoutes.ts`, `worker/thread.ts` | Read the moments; board, wall |
| `web/components/GroupType.tsx` | Type, date and grace fields, shared by create and settings |
| `web/lib/dates.ts` | Client date helpers |
| `web/lib/chains.ts` | Pairs to ordered loops (pure) |
| `web/components/SantaGraph.tsx` | Trail of tags and table |

---

### Task 1: Server: group type and schedule

**Files:**
- Create: `migrations/0009_remote_groups.sql`, `test/remote.test.ts`
- Modify: `worker/time.ts`, `worker/groups.ts` (`GroupFields`, `parseGroup`, create, list, `byCode`, join preview, `splicePairs`, `admitLate`, approve, group GET, PATCH), `worker/gifts.ts` (`isOverdue` and its callers), `worker/drawRoutes.ts:49,77`
- Test: `test/remote.test.ts`, `test/time.test.ts`; join-preview shapes in `test/groups.test.ts`, `test/join-requests.test.ts`, `test/privacy.test.ts`
- Docs: `docs/wiki/Draw-and-repair.md` ("Joining after the draw": the window is `late_at`), `docs/wiki/Architecture.md` (`time.ts` row)

**Interfaces:**
- Produces, in `worker/time.ts`:
  - `addDays(date: string, n: number): string` (YYYY-MM-DD, UTC arithmetic)
  - `type Schedule = { groupType: "in_person" | "remote"; exchangeDate: string; timezone: string; revealDate: string | null; graceDays: number }`
  - `moments(s: Schedule): { hintsAt: string | null; lateAt: string | null; revealAt: string }` (in person: the first two are null), built on `revealAtUtc`
- Produces, in `worker/gifts.ts`:
  - `LATE_AT: string`, the SQL fragment `COALESCE(late_at, strftime('%Y-%m-%dT%H:%M:%fZ', reveal_at, '-48 hours'))`
  - `isOverdue(lateAt: string, receivedAt: string | null, now: Date): boolean`, now comparing with `lateAt` directly. Every caller selects `LATE_AT` instead of `reveal_at`.
- Produces, in the API:
  - `POST` and `PATCH /api/groups` accept `groupType`, `revealDate`, `graceDays`
  - `GET /api/groups/:id` adds `groupType`, `revealDate`, `graceDays`, `hintsAt`, `lateAt` (always a string, through `LATE_AT`)
  - `GET /api/join/:code` adds `groupType`, `revealDate`; `GET /api/groups` adds `groupType`

- [ ] **Step 1: Write the migration**

```sql
ALTER TABLE groups ADD COLUMN group_type TEXT NOT NULL DEFAULT 'in_person' CHECK (group_type IN ('in_person','remote'));
ALTER TABLE groups ADD COLUMN reveal_date TEXT;
ALTER TABLE groups ADD COLUMN grace_days INTEGER NOT NULL DEFAULT 14;
ALTER TABLE groups ADD COLUMN hints_at TEXT;
ALTER TABLE groups ADD COLUMN late_at TEXT; -- null: 48 hours before reveal_at
```

- [ ] **Step 2: Write the failing tests for `time.ts`**

```ts
it("addDays crosses months and years", () => {
  expect(addDays("2026-12-24", 14)).toBe("2027-01-07");
  expect(addDays("2027-01-03", -5)).toBe("2026-12-29");
});
it("remote moments", () => expect(moments({ groupType: "remote", exchangeDate: "2026-12-24", timezone: "Asia/Kolkata", revealDate: "2027-01-05", graceDays: 14 }))
  .toEqual({ hintsAt: "2026-12-24T03:30:00.000Z", lateAt: "2026-12-19T03:30:00.000Z", revealAt: "2027-01-19T03:30:00.000Z" }));
it("remote moments across a daylight-saving change", () => expect(moments({ groupType: "remote", exchangeDate: "2027-03-10", timezone: "America/New_York", revealDate: "2027-03-13", graceDays: 1 }))
  .toEqual({ hintsAt: "2027-03-10T14:00:00.000Z", lateAt: "2027-03-05T14:00:00.000Z", revealAt: "2027-03-14T13:00:00.000Z" }));
it("in-person moments", () => expect(moments({ groupType: "in_person", exchangeDate: "2026-12-24", timezone: "Asia/Kolkata", revealDate: null, graceDays: 14 }))
  .toEqual({ hintsAt: null, lateAt: null, revealAt: "2026-12-24T03:30:00.000Z" }));
```

- [ ] **Step 3: Write the failing tests in `test/remote.test.ts`**

Setup as in `test/gifts.test.ts`: `deps.now` is `2026-12-01T00:00:00Z`; `REMOTE = { name: "R", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24", groupType: "remote", revealDate: "2027-01-05" }`. A `drawnRemote(n, extra?)` helper makes a group of `n` (first is admin) and runs the draw; Task 2 reuses it.

- `defaults to in person`: without the new fields, GET has `groupType: "in_person"`, `revealDate: null`, `graceDays: 14`, `hintsAt: null`, `lateAt: "2026-12-22T03:30:00.000Z"`, `revealAt: "2026-12-24T03:30:00.000Z"`.
- `remote create stores its moments`: GET has the Step 2 Kolkata values and `graceDays: 14`. The join preview has `groupType: "remote"` and `revealDate: "2027-01-05"`. The list has `groupType: "remote"`.
- `validates`: each is 400 with the exact message:
  - `groupType: "hybrid"` gives `groupType must be in_person or remote`
  - no `revealDate`, `"2027-02-30"` or `5` gives `revealDate must be a real future date (YYYY-MM-DD)`
  - `revealDate: "2026-12-24"` and `"2027-02-23"` give `revealDate must be 1 to 60 days after the exchange date`; `"2027-02-22"` is accepted
  - `graceDays: 0`, `31`, `1.5`, `"14"` give `graceDays must be a whole number from 1 to 30`
  - `exchangeDate: "2026-12-07"` gives `exchangeDate must be at least 7 days away for a remote group`; `"2026-12-08"` is accepted
- `in person ignores remote fields`: create with `revealDate: "2027-01-05", graceDays: 3` and no type; GET has `revealDate: null`, `graceDays: 14`.
- `switching type before the draw`: in person to remote recomputes all moments. Back to in person gives `revealDate: null`, `hintsAt: null` and the in-person `lateAt` and `revealAt`. Switching a group whose unchanged exchange date is 3 days away to remote is 400 with the 7-day message.
- `PATCH without the new fields keeps the schedule`: PATCH `{ name: "X" }` leaves `groupType`, `exchangeDate`, `revealDate`, `graceDays`, `hintsAt`, `lateAt` and `revealAt` equal.
- `after the draw the reveal can move and lateAt can't`: PATCH `{ revealDate: "2027-01-10", graceDays: 2 }` is 200; `revealAt` is `"2027-01-12T03:30:00.000Z"` and `lateAt` is unchanged. Changing `exchangeDate`, `timezone` or `groupType` is 409 `group_locked`.
- `a past plan doesn't block other settings`: at `2027-01-08`, PATCH `{ name: "X" }` is 200 and `{ revealDate: "2027-01-12" }` is 200, but `{ revealDate: "2027-01-07" }` is 400 with the real-future-date message.
- `shortening the grace period never reveals by surprise`: at `2027-01-08` with the original plan, PATCH `{ graceDays: 2 }` is 400 `graceDays would reveal the group right away. Use Reveal now instead.`
- `after the reveal the schedule is locked`: PATCH `{ revealDate: "2027-01-12" }` is 409 `group_locked`; `{ name: "X" }` is 200.
- `only admins change it`: a member's PATCH is 403.
- `the late window is 5 days before exchange day`: one minute before `lateAt`, `/my-gift` has `overdue: false` and a late joiner is admitted; at `lateAt`, `overdue` is true, `POST /backup-request` is 200 and joining is 409 `group_locked`.
- `moving the reveal never brings names back`: at `lateAt` the board has `notOpened: []`; after PATCH `{ revealDate: "2027-02-01" }` it is still `[]`.
- `the planned day reveals nothing`: `runCron` at `2027-01-05T03:30:00Z` leaves the state `drawn`; one minute before `revealAt` still `drawn`; at `revealAt` it is `revealed`. In a second group, admin `POST /reveal` at `2027-01-05T03:30:00Z` is 200.

- [ ] **Step 4: Run them to see them fail**

Run: `npx vitest run test/time.test.ts test/remote.test.ts`
Expected: FAIL (`addDays` and `moments` are not exported; schedule fields undefined)

- [ ] **Step 5: Implement**

- Share one real-date check between `exchangeDate` and `revealDate` in `parseGroup`.
- Check "is in the future" only when that date changed. Check the 1 to 60 day range always. Check the 7-day rule when the exchange date or the type changed. Check `revealAt > now` when the reveal date or grace period changed.
- In person always stores `reveal_date` null and `grace_days` 14.
- PATCH's UPDATE carries the locks in its WHERE, so a racing draw or cron run can't be overwritten: if the type, exchange date or time zone changed, require `draw_state = 'open'`; if the reveal date or grace period changed, require `draw_state <> 'revealed'`. Zero changed rows is 409 `group_locked`.
- Keep the comment explaining why the date is locked, reworded for `late_at`.

- [ ] **Step 6: Run everything**

Run: `npm test && npm run typecheck`
Expected: PASS. The only existing tests to edit are the exact join-preview shapes, which gain `groupType: "in_person"` and `revealDate: null`: `test/groups.test.ts:48`, `test/join-requests.test.ts:35`, `test/privacy.test.ts:259` and `:267-268` (that one builds its key list with `slice(0, 4)`, so `id` must still land in sorted order)

- [ ] **Step 7: Commit**

`git commit -m "feat: remote groups with a separate reveal date and grace period"`

---

### Task 2: Server: hints from exchange day, missing addresses

**Files:**
- Modify: `worker/thread.ts` (`pair`, GET, POST), `worker/gifts.ts` (`myRow`, `/my-gift`, `/board`)
- Test: `test/remote.test.ts`, `test/privacy.test.ts`
- Docs: `docs/wiki/Privacy-rules.md`, one table row: "Missing addresses (remote groups) | Admins, until the reveal: names only, including people sitting out, so the list doesn't expose that choice. Never the address"

**Interfaces:**
- Consumes: the `hints_at` and `group_type` columns and `drawnRemote` from Task 1.
- Produces:
  - `GET /thread` adds `startsAt: string | null`: `hints_at` while it is in the future and the thread is neither closed nor game-off, else null
  - `POST /thread` before `hints_at`: 409 `game_not_started`, "Hint & Guess starts on exchange day"
  - `GET /board` adds `missingAddress: { id: string; name: string }[]`, present only for remote groups that aren't revealed

- [ ] **Step 1: Write the failing tests** (groups of 6, so the game is on; `HINTS = "2026-12-24T03:30:00.000Z"`)

- `nothing can be sent before exchange day`: one minute before `HINTS`, `hint` and `answer` as Santa and `question` and `guess` as giftee are each 409 `game_not_started`; `messages` has no rows; GET has `startsAt: HINTS`, `messages: []`, `closed: false`.
- `the game opens at 9 am on exchange day`: at `HINTS` a hint and a guess are 201 and `startsAt` is null.
- `the game stays open past the planned reveal`: at `2027-01-08T00:00:00Z` a hint is 201.
- `in-person groups start at once`: right after the draw a hint is 201 and `startsAt` is null.
- `the hint sent with a gift waits too`: Santa marks sent with `{ hint: "I like tea" }`. Before `HINTS`, the giftee's `/my-gift` has `state: "sent"`, `hintOnSend: null`, and its JSON doesn't contain `tea`; the Santa's own `/giftee` shows the hint. At `HINTS` the giftee sees it.
- `an early reveal closes the thread and releases the hint`: reveal before `HINTS`; GET thread has `closed: true`, `startsAt: null`; `/my-gift` has the hint.
- `missingAddress lists everyone without one`: before the draw, with one member sitting out, one with address `"Home 1"` and one with `"  "`, the admin's board lists every member except the one at `Home 1`, the sitter included, ordered by name, and its JSON doesn't contain `Home 1`. It is the same list after the draw.
- `missingAddress is limited`: a member gets 403 on the board; in person, and after the reveal, the key is absent.
- In `test/privacy.test.ts`, run the existing sweep tests for a remote group as well. Give `seed()` a `remote` flag that sets `group_type`, `reveal_date = '2027-01-05'`, `hints_at`, `late_at` and `reveal_at` to the Task 1 values, and wrap the sweep in `describe.each([false, true])`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run test/remote.test.ts test/privacy.test.ts`
Expected: FAIL (hint accepted with 201; `startsAt` and `missingAddress` undefined)

- [ ] **Step 3: Implement**

In POST, check `game_not_started` after the closed and game-off checks. The stored hint is released when `hints_at` is null, has passed, or the group is revealed.

- [ ] **Step 4: Run everything**

Run: `npm test && npm run typecheck`
Expected: PASS

- [ ] **Step 5: Commit**

`git commit -m "feat: remote groups start hints on exchange day and flag missing addresses"`

---

### Task 3: Web: creating, joining and running a remote group

**Files:**
- Create: `web/components/GroupType.tsx`, `web/lib/dates.ts`, `test/dates.test.ts`
- Modify: `web/pages/Group.tsx` (`Group` type), `web/pages/NewGroup.tsx`, `web/pages/admin/Settings.tsx`, `web/pages/admin/Overview.tsx`, `web/pages/admin/common.tsx` (`Board`), `web/pages/Join.tsx`, `web/pages/Groups.tsx`

**Interfaces:**
- Consumes: the Task 1 and 2 API fields.
- Produces:
  - `Group` gains `groupType: "in_person" | "remote"; revealDate: string | null; graceDays: number; hintsAt: string | null; lateAt: string`; `Board` gains `missingAddress?: Named[]`
  - `web/lib/dates.ts`: `addDays(date: string, n: number): string` and `sendBy(exchangeDate: string): string` (minus 7). It must not import React, so tests can load it.
  - `GroupType(props: { value?: Pick<Group, "groupType" | "exchangeDate" | "revealDate" | "graceDays">; drawn?: boolean; revealed?: boolean })`: form fields named `groupType`, `exchangeDate`, `revealDate`, `graceDays`

- [ ] **Step 1: Test and write `dates.ts`**

`expect(sendBy("2027-01-03")).toBe("2026-12-27")`; `expect(addDays("2026-12-24", 60)).toBe("2027-02-22")`. Run `npx vitest run test/dates.test.ts`: FAIL before, PASS after.

- [ ] **Step 2: Build `GroupType`**, using the `RevealMode` fieldset pattern

- Legend "How will gifts be exchanged?". Options: **In person**, "Handed over on the day"; **Remote**, "Shipped to each person".
- It owns the exchange date input. In-person help stays as today. Remote help: "Everyone opens their gift. Hints and guessing start."
- Remote only: "Reveal date", help "An admin approves the reveal on or after this day."; "If nobody approves, reveal after (days)", a number from 1 to 30, default 14; and the line "Send gifts by {sendBy}".
- `min` and `max`: remote exchange date from today + 7; reveal date from the day after the later of exchange day and today, to exchange day + 60. Picking an exchange date suggests a reveal date 7 days later while the reveal field is untouched.
- `drawn` locks type and exchange date; `revealed` also locks reveal date and grace period. Locked values must still be sent as they were.

- [ ] **Step 3: Create and Settings**

Both send the three new fields, and only `groupType` when in person. Show server messages in plain words: the 7-day rule as "Remote gifts need time to arrive. Pick an exchange date at least 7 days away.", the range as "Pick a reveal date within 60 days after the exchange date.", and the grace refusal as "That would reveal everyone's Santa right away. Use Reveal now on the Overview instead." Settings' text about 9:00 am on the exchange date shows for in person only.

- [ ] **Step 4: Join preview and groups list**

Remote preview: "Gifts opened" with the exchange date, and "Santas revealed" with "From {revealDate}, when the organizer approves" (in `none` mode, "Game ends" instead of "Santas revealed"). Remote list: "Gifts opened on {date}".

- [ ] **Step 5: Admin overview**

- Replace both `revealAt - 48h` calculations with `group.lateAt`.
- Remote reveal panel: "Planned for {revealDate}. Nothing is revealed until an admin approves. If nobody does, it happens on its own on {revealAt in the group's zone}.", then "{overdue} gifts haven't been marked received." only once `lateAt` has passed and the count is above 0, then Reveal now and a "Change the date" link to `/g/:id/admin/settings`.
- "No address yet" section when `missingAddress` is non-empty, before and after the draw. Each row has a WhatsApp nudge: "Hi {name}, please add your address to our Secret Santa group {group} so your gift can reach you: {link}". Help: "Only names are shown. Their Santa is the only one who sees an address, unless they share their card."

- [ ] **Step 6: Verify**

Run: `npm test && npm run typecheck && npm run build`
Expected: PASS

Then `npm run db:migrate:local && npm run dev`, sign in at `/dev-sign-in`, and check at 375 and 1280 px, light and dark: create one group of each type; each refused date shows its message; after a draw the locked fields can't change but the reveal date can; the keyboard alone can complete the form; a browser set to another time zone shows the same days.

- [ ] **Step 7: Commit**

`git commit -m "feat(web): create, join and run remote groups"`

---

### Task 4: Web: playing in a remote group

**Files:**
- Modify: `web/pages/Giftee.tsx`, `web/pages/MyCard.tsx`, `web/pages/Thread.tsx`, `web/pages/Reveal.tsx` (its `Group` Pick and the sealed state), `web/pages/Privacy.tsx`, `web/components/Topbar.tsx` (only if its wording is wrong for remote), `web/public/landing/index.html` (lines 98, 109, 137), `README.md` (How it works, steps 1 and 7)

**Interfaces:**
- Consumes: `Group` fields and `sendBy` from Task 3; `startsAt` from Task 2.

- [ ] **Step 1: My giftee (remote)**

- The countdown runs to `sendBy` with "days left to send" while not sent (0 or past: "Send it now"), then to exchange day. The tag keeps "Don't open until {exchange date}".
- No address: "No address yet. The organizer can see who's missing one and can remind them, so you don't need to ask."
- Late gift: "{name} hasn't marked it received, and gifts are opened on {date}. If it's on its way, mark it sent so the group knows."
- Mark as sent, before `hintsAt`: hint help adds "{name} sees this on {exchange date}."

- [ ] **Step 2: My card (remote)**

- With no saved address and the group not revealed, a notice above the sections: "Add your address so your gift can reach you. Only your Santa sees it, unless you share your card.", with a button that opens the Address section. It goes away after a save with an address.
- Address placeholder: "Where your Santa should ship your gift".
- Arrival card: "Did your parcel arrive?", plus "Keep it wrapped until {exchange date}." before that day. Backup copy: "Gifts are opened soon and nothing has arrived. The organizer can arrange a backup gift without learning who your Santa is."

- [ ] **Step 3: Hint & Guess**

When `startsAt` is set, show a card instead of the board: "Hint & Guess starts on {exchange date}", "Hints and guesses open at 9:00 am, {time zone} time." The existing 30-second refresh opens the board. Treat a `game_not_started` refusal as a reload.

- [ ] **Step 4: Reveal (remote, sealed)**

Count down to the planned moment, `revealAt` minus `graceDays` days (an hour's drift across a daylight-saving change affects only the countdown). Text: "Planned for {revealDate}, once the organizer approves." After it passes, heading "Waiting for the organizer", text "If they don't reveal it, it opens by itself on {revealAt in the group's zone}." In `none` mode keep today's line. Poll each minute from the planned moment, so an approval shows up without a reload.

- [ ] **Step 5: Public wording**

Landing, README and privacy page cover both types. In-person statements stay true ("48 hours before the exchange, or 5 days for remote groups"). On the privacy page, correct the "never the full list" claim: in party groups everyone sees all pairs after the reveal.

- [ ] **Step 6: Verify**

Run: `npm test && npm run typecheck && npm run build`
Expected: PASS

In the running app, with a remote group of 6: check each state above at 375 and 1280 px, light and dark. To move time, edit `hints_at`, `late_at` or `reveal_at` in the local database with `npx wrangler d1 execute secret-santa --local --command "..."`. Confirm an in-person group looks the same as on `main`.

- [ ] **Step 7: Commit**

`git commit -m "feat(web): send-by dates, delayed hints and approved reveal for remote groups"`

---

### Task 5: Server: guess results at the party reveal

**Files:**
- Create: `migrations/0010_show_guesses.sql`
- Modify: `worker/groups.ts` (create INSERT, group GET), `worker/gifts.ts` (`/reveal-wall`)
- Test: `test/reveal.test.ts`
- Docs: `docs/wiki/Privacy-rules.md`: the "Guesses and their results" row gains "In party groups created since `show_guesses`, everyone sees after the reveal who found their Santa and in how many guesses; before it, only a count"

**Interfaces:**
- Produces:
  - Results are shown when `reveal_mode = 'party' AND show_guesses = 1 AND game_on = 1 AND participants_at_draw >= 6`
  - `GET /reveal-wall` pairs gain `guesses: number | null` when results are shown; otherwise the key is absent
  - `GET /api/groups/:id` gains `guessed: { found: number; total: number } | null`: null before the draw or when results aren't shown; `total` is the number of assignments

- [ ] **Step 1: Write the migration**

`ALTER TABLE groups ADD COLUMN show_guesses INTEGER NOT NULL DEFAULT 0;` The create route inserts 1.

- [ ] **Step 2: Write the failing tests** (extend `test/reveal.test.ts`; its `drawn(n, mode)` already gives a known cycle)

- `party wall says who guessed`: `drawn(6, "party")`; giftee 1 has one wrong and one right guess, giftee 2 one wrong guess, giftee 3 opted out. After the reveal, `guesses` for giftees 1, 2, 3 and 4 are `2, null, null, null`, for every viewer.
- `one hidden Santa still hides everything`: the same group with one keep-secret Santa returns exactly `{"pairs":null}`.
- `results are left out`: no pair has a `guesses` key with `show_guesses = 0` (set by SQL), with the game off, or with 5 players.
- `before the reveal, only a count`: with 2 solved pairs, every member's group GET has `guessed: { found: 2, total: 6 }`, and `/reveal-wall` is 409. Moving the two solved flags to other giftees gives an identical group response.
- `no count where results aren't shown`: private, none, an undrawn party group and `show_guesses = 0` each have `guessed: null`.

- [ ] **Step 3: Run them to see them fail**

Run: `npx vitest run test/reveal.test.ts`
Expected: FAIL (`guesses` and `guessed` undefined)

- [ ] **Step 4: Implement**

`guesses` is the number of `kind = 'guess'` messages on that assignment when `guessed_correct_at` is set, else null. Never return a number for someone who didn't find their Santa. Keep the all-or-nothing check before building pairs.

- [ ] **Step 5: Run everything**

Run: `npm test && npm run typecheck`
Expected: PASS, with the existing wall tests unedited

- [ ] **Step 6: Commit**

`git commit -m "feat: party reveal includes who guessed their Santa"`

---

### Task 6: Web: the reveal graph and table

**Files:**
- Create: `web/lib/chains.ts`, `web/components/SantaGraph.tsx`, `test/chains.test.ts`
- Modify: `web/pages/Reveal.tsx` (replace `Wall`), `web/pages/Group.tsx` (`Group` gains `guessed`), `web/pages/admin/Overview.tsx`, `web/pages/MyCard.tsx`, `web/components/RevealMode.tsx` (`REVEAL_LINE.party`), `README.md` (reveal modes line)

**Interfaces:**
- Consumes: Task 5's `guesses` and `guessed`.
- Produces:
  - `type Person = { id: string; name: string }`
  - `type Pair = { santa: Person; giftee: Person; guesses?: number | null }`
  - `chains(pairs: Pair[]): { people: Person[]; links: Pair[]; closed: boolean }[]`, where `links[i]` goes from `people[i]` to the next person
  - `SantaGraph({ pairs }: { pairs: Pair[] | null })`

- [ ] **Step 1: Write the failing tests for `chains`**

- `one loop`: A to B, B to C, C to A, given out of order, gives one closed chain with 3 people and 3 links, each link starting at its person.
- `two loops`: a loop of 3 and a loop of 4 give two closed chains, the larger first.
- `same names stay separate`: two people called "Priya" with different ids are both in `people`.
- `a broken chain is open`: A to B, B to C gives `closed: false`, people A, B, C and 2 links, whatever the input order.
- `empty`: `[]` gives `[]`.

Run: `npx vitest run test/chains.test.ts`
Expected: FAIL (module not found)

- [ ] **Step 2: Implement `chains`**

Index pairs by Santa id. Start first from Santas who are nobody's giftee (open chains), then from any unvisited Santa (loops). Every pair is used once, so it always ends. Run the tests again: PASS.

- [ ] **Step 3: Build `SantaGraph`** as look B of the prototype, the trail of gift tags the owner chose on 2026-12-16 (pictures: branch `assets/prototypes`, `remote-groups/graph-b-*`)

- Null pairs: today's fixed line, "Some Santas are staying secret, so everyone sees only their own."
- Each chain is a trail of tags on a grid: it winds down through columns 2 and up, then returns up column 1 to the start. Tags are 64px tall and at most 136px wide, with 44px between columns and 38px between rows; the column count follows the box's width, never fewer than 2. It never scrolls sideways. An open chain leaves out the arrow back to the start.
- Each person is a real `<button>` with the full name (long names get smaller type and up to 3 lines). Arrows are one decorative SVG behind the tags.
- Guessed: solid arrow with a tick beside it. Not guessed: dashed arrow. No `guesses` key: plain solid arrows, with no ticks, key or guess wording. Key: "Giftee guessed their Santa", "Giftee didn't guess".
- Intro: "{found} of {total} guessed their Santa. Each arrow goes from a Santa to the person they gave to. Tap a name to follow it."
- Choosing a person highlights their two arrows, both neighbours and their table row. A one-line status stays in view: "{A} gave to {B}. {C} gave to {A}, who guessed it in 2 guesses." or "who didn't guess." Escape clears it.
- More than one loop: caption each "Loop 1 of 2, 7 people".
- The trail is a labelled group, not `role="img"`, which would hide the buttons from screen readers. A skip link leads to the table.
- Below it, a real `<table>` with the caption "The same details as a list. Each person is followed by the one they gave to." and the columns Santa, Gave to, and "Did the giftee guess?" ("Yes, in 1 guess", "Yes, in 3 guesses", "No"; left out with no `guesses` key). Rows follow chain order.
- Arrows appear one after another once, not again on resize, and not at all under reduced motion.

- [ ] **Step 4: Place it**

- Reveal page: in both places `Wall` is used now, still after the envelope is opened. Let this section use the page's full width instead of the 720px column.
- Sealed state and admin Overview, while not revealed: "{found} of {total} have guessed their Santa" when `guessed` is set.
- Overview after a party reveal: a "See who gave to whom" button to `/g/:id/reveal`.
- `REVEAL_LINE.party`: "At the reveal everyone sees who gave to whom, and who guessed their Santa."
- My card, leaderboard switch, when `guessed` is set or the group is an undrawn party group: "In this group everyone's result is also shown at the reveal."

- [ ] **Step 5: Verify**

Run: `npm test && npm run typecheck && npm run build`
Expected: PASS

In the running app, reveal party groups of 6, 12 and 40 people (seed the larger ones with SQL). Check at 375 and 1280 px, light and dark, and in all four themes: names readable, arrows point from Santa to giftee, guessed and not guessed can be told apart in greyscale, the page itself never scrolls sideways, and the table matches the graph. Check one group with a keep-secret Santa and one created before migration 0010.

- [ ] **Step 6: Commit**

`git commit -m "feat(web): reveal graph and table of who gave to whom"`
