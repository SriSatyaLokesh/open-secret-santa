# Remote groups: Design

Date: 2026-12-16. Status: draft, awaiting owner approval. Parent spec: `2026-12-04-secret-santa-design.md`. Builds on `2026-12-08-reveal-modes-design.md`.

Tags: **[owner]** the owner decided this. **[call]** the author's choice, open to correction.

## Intent

In a fully remote company people ship gifts through Amazon and similar, so nobody hands anything over. Today one date does everything: gifts are swapped and names are revealed at 9 am the same day. That leaves a remote team no send-by date, no time to replace a missing gift, and no room to play the game after gifts are opened.

For remote groups, exchange day starts the game and a later, admin-approved reveal ends it.

```
Draw ──> send-by date ──> Exchange day ─────────> Planned reveal ──> Automatic reveal
         order gifts      open gifts,             an admin approves   only if nobody did,
                          hints + guessing start                      after the grace period
```

## Goals

- A group is either in person or remote.
- Remote groups have an exchange day and a separate reveal day. [owner]
- In remote groups, hints and guessing begin on exchange day. [owner]
- In remote groups the reveal waits for an admin's approval; if none comes, it happens automatically after a grace period. [owner] The admin sets the grace period; the default is 14 days. [owner]
- Santas know when to send, and missing addresses are noticed before they cause a missing gift.

## Non-goals

- Currencies other than ₹. It affects remote teams across countries but is a separate project.
- Email or push reminders, courier tracking, store integrations, video calls.
- Any change to in-person groups.

## Anti-goals

- Anything that lets an admin, or anyone else, learn or narrow down a pair before the reveal. This includes advice that would make a Santa identify their giftee to an organizer.
- A group whose data is never deleted because nobody approved the reveal.

## Approaches

1. **Store the key moments on each group (picked).** Saving a group works out when hints open, when gifts count as late, and when the automatic reveal fires. Other code reads those moments and does not branch on group type. The scheduled job is unchanged. Cost: a migration, and the moments must be recomputed whenever a date changes.
2. **Add a `playing` stage to `draw_state`.** Explicit status, but every check of `draw_state` (draw, repair, late join, hints, gifts) would need changing and retesting, and those checks protect the pairs. Hints could open up to 30 minutes late because the job runs half-hourly.

The owner was shown both and continued with approach 1.

## Moments

All are 09:00 in the group's time zone, stored as UTC ISO strings, worked out on create and on every settings change.

| | In person | Remote |
|---|---|---|
| `hints_at` | null: open once drawn, as now | exchange day |
| `late_at` | `reveal_at` minus 48 hours, as now | 5 days before exchange day [call] |
| `reveal_at` (automatic reveal) | exchange day | reveal day + grace days |
| Send-by date (display only, not stored) | none | 7 days before exchange day [call] |

`late_at` replaces every "`reveal_at` minus 48h" rule: overdue gifts, backup requests, the close of late joining, and hiding the names of people who haven't opened their match. `reveal_at` keeps its meaning for the cron job: the moment the app reveals on its own.

## Data

One migration adds to `groups`:

- `group_type`: `in_person` (default) or `remote`
- `reveal_date`: date, null for in-person groups
- `grace_days`: integer, default 14, 1 to 30
- `hints_at`: nullable
- `late_at`: backfilled as `reveal_at` minus 48 hours, in the same format as `toISOString()`, because SQL compares these as strings

Existing groups become in-person and behave exactly as before.

## Rules

**Creating and editing**
- Remote groups need a reveal date. It must be after exchange day and at most 60 days after it. [call] The limit also bounds how long data is kept.
- A remote exchange day must be at least 7 days away when it is set, so the send-by date is never already past. [call] Switching an undrawn group to remote applies the same check, even if the date didn't change. [call]
- Drawing after the send-by date is allowed, as late draws are today. [call]
- In-person groups ignore the reveal date and grace period.
- After the draw, group type, exchange date and time zone are locked. This matters for privacy: `late_at` must not move, or an admin could reopen the list of who hasn't opened their match.
- After the draw and until the reveal, an admin may change the reveal date and grace period. A changed reveal date must be in the future. The resulting `reveal_at` must also be in the future; otherwise refuse and point to the Reveal button, so shortening the grace period never triggers a reveal by surprise.
- After the reveal, these fields are locked. A settings save racing the cron job must not change the schedule of a revealed group.

**Reveal**
- Approval is the existing admin "Reveal now" action, under the same permission, so any admin can do it. It stays available at any time after the draw, as today. [call]
- Passing the planned reveal date does nothing by itself. Hints and guesses stay open until the reveal actually happens.
- If nobody approves, the existing cron job reveals at `reveal_at`.
- Reveal modes work as they do now. In `none` mode, approval ends the game without showing names.

**Hint & Guess**
- Before `hints_at`, the server refuses every message and guess, from both sides, with 409 `game_not_started`. Reading the thread still works and says when it starts.
- If the group is revealed before exchange day, the thread shows as closed, not as starting later. [call]
- The minimum group size, caps and opt-outs are unchanged.
- The optional hint on "mark as sent" is kept, but in remote groups the giftee receives it only from `hints_at`. The server leaves it out until then. [call]

**Addresses**
- Address stays optional, and a missing one does not block the draw. [call] Some people won't want to share one, and digital gifts don't need it.
- In a remote group, a member with no address sees a clear prompt on their card, before and after the draw.
- Admins of a remote group see the names of members with no address, before and after the draw, and can nudge each on WhatsApp. The list includes people who are sitting out, because leaving them off would expose that choice. It never shows an address. It is not returned for in-person groups, or after the reveal, when the address purge would otherwise list everyone. [call]
- A Santa whose giftee has no address reads: "No address yet. The organizer can see who's missing one and can remind them, so you don't need to ask." Telling them to ask would reveal the pair.

**Deletion**
- Unchanged: addresses 30 days after the actual reveal, everything else after 60. The longest possible wait is therefore fixed by the 60-day reveal limit and the 30-day grace limit.

## API

- Create and update accept `groupType`, `revealDate` and `graceDays`.
- Group details return those plus `hintsAt` and `lateAt`. The join preview returns `groupType` and `revealDate`. The groups list returns `groupType`.
- The admin board returns `missingAddress` (id and name) for remote groups.
- Thread reads return `startsAt` while the game has not begun, otherwise null.

## Screens

**Create a group**

```
How will gifts be exchanged?
(•) In person    Handed over on the day
( ) Remote       Shipped to each person

Exchange date    [ 22 Jan ]   Everyone opens their gift. Hints and guessing start.
Reveal date      [ 30 Jan ]   An admin approves the reveal on or after this day.
If nobody approves, reveal after  [ 14 ] days

Send gifts by 15 Jan
```

The last three lines appear only for remote. In-person is the default.

- **Settings:** the same fields; type, exchange date and time zone are read-only after the draw.
- **Join preview and groups list:** remote groups show both dates on the preview, and say "Gifts opened on" instead of "Gifts swapped on".
- **My giftee (remote):** the countdown runs to the send-by date until the gift is sent, then to exchange day. The tag still says "Don't open until" exchange day. Late-gift wording refers to delivery, not a swap.
- **Mark as sent (remote, before exchange day):** the hint field says when the giftee will see it.
- **My card (remote):** the address prompt. The arrival prompt reads "Did your parcel arrive? Keep it wrapped until {exchange day}."
- **Hint & Guess (before it starts):** "Hint & Guess starts on {exchange day}", with no composer.
- **Reveal:** counts down to the planned day. After that: "Waiting for the organizer to reveal. If they don't, it opens by itself on {automatic reveal}."
- **Admin overview (remote):** the missing-address list, and a reveal panel:

```
Reveal
Planned for 30 Jan. Nothing is revealed until an admin approves.
If nobody does, it happens on its own on 13 Feb at 9:00 am.
2 gifts haven't been marked received.
[ Reveal now ]   [ Change the date ]
```

The gift number is a count only, shown once `late_at` has passed. "Change the date" goes to Settings.

README, wiki, the landing page's late-joining and reveal wording, and in-app help are updated where they state the 48-hour or same-day rule.

## Tests to pin

- The migration gives existing groups the same late window and reveal as before; the in-person test suite passes unchanged.
- Remote moments are right across time zones and a daylight-saving change.
- Every message kind is refused before `hints_at` for both roles and accepted at it; a hint on send is absent from the giftee's response before then and present after.
- The planned day passing reveals nothing; cron reveals at `reveal_at`, not before.
- After the draw: reveal date and grace can change, `late_at` cannot; a change that would make `reveal_at` past is refused; a revealed group's schedule can't change.
- Moving the reveal date never brings back the list of who hasn't opened their match.
- `missingAddress` is admin-only, includes people sitting out, contains no address, and is absent for in-person groups and after the reveal.
- The existing privacy sweep also runs on a remote group.

## Left to the builder

Component structure, final wording within the rules above, how the date arithmetic is organised, and how the work is split into stories.
