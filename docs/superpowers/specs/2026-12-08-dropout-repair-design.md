# Drop-out and late-join repair — Design

Date: 2026-12-08. Status: approved approach [owner, 2026-12-08: "hand on the giftee"]. Parent spec: `2026-12-04-secret-santa-design.md` (§7.2, §7.4, §7.8, §8). Epic: post-launch roadmap #25.

Labels as in the parent spec: **[owner]** decided by the owner, **[call]** designer's call, **[builder]** left to the builder.

## 1. Intent

Anti-goal #2 of the parent spec: *anyone is left without a gift and nobody notices.* Today, after names are drawn:

- There is no "Leave group". The only way out is deleting the whole account.
- Deleting leaves two people stranded. Say X leaves; S was X's Santa and G was X's giftee. S's assignment disappears (S has nobody to give to); G's row loses its Santa and is flagged for a backup gift, which the admin sees only in the 48h window before reveal.
- Nobody can join after the draw (`group_locked`), even a colleague who was on leave.

This feature lets people leave and join after the draw, and repairs the chain automatically so that, wherever possible, every remaining participant still gives one gift and gets one.

## 2. Goals, non-goals, anti-goals

**Goals**
- A member can leave a group at any time from the app.
- When someone leaves after the draw, their Santa takes over their giftee ("hand on"), automatically, with no admin action.
- Someone can join after the draw and is slotted in straight away.
- Account deletion uses the same repair.

**Non-goals**
- Admin-triggered partial redraw (approach 2, rejected).
- Removing someone else from a group (admin kick). Not asked for.
- Re-matching by project after a repair. Repairs ignore project matching.
- Repairing after the reveal. After reveal nothing is repaired.

**Anti-goals**
- The admin learns anything about pairs through a repair (timing, counts, flags).
- A repair creates a self-pair, a mutual pair (A→B and B→A) or a never-pair pair.
- Someone who already sent a gift is asked to give a second one.
- A late joiner disturbs someone who has already opened their match.

## 3. Accepted privacy cost [owner, 2026-12-08]

Any repair lets someone work out part of a pair that involved the person who left:
- On hand-on, S can work out that X was G's Santa.
- G's thread restarts with a new Santa, so G can work out that X was their Santa.

Both concern only the person who left, who is no longer in the group. The owner accepted this when picking the approach. The admin learns nothing new.

Late join costs [call]: the admin sees the member count and the not-opened list grow, which only says someone joined (already visible in the member list). Because only rows with no messages and an unopened Santa are spliced, B loses nothing and A never saw B.

## 4. Approaches considered

1. **Hand on the giftee** — chosen [owner]. Leaver's Santa inherits the leaver's giftee; a late joiner is spliced between two people who haven't opened their match. Small, automatic, touches at most two people. Cost: §3.
2. **Partial redraw** — admin reshuffles everyone who hasn't opened. Less inference, but needs 4+ unopened members and moves matches people may be planning around. Rejected.
3. **Backup only** — keep today's flag, add Leave, let a late joiner fill the gap. Rarely repairs without the admin. Rejected.

## 5. Behaviour

Terms: for leaver X, **S→X** is the row where X is giftee, **X→G** the row where X is Santa. A row is **settled** if `sent_at` or `received_at` is set.

### 5.1 Leave — `DELETE /api/groups/:id/members/me` [call: path]

| Group state | What happens |
|---|---|
| `open` (before draw) | Membership removed (card, wishlist, projects, never-pair go with it — existing cascades). |
| `drawn` / `locked`, X sat out | Membership removed. No rows to repair. |
| `drawn` / `locked`, X in the draw | Repair (§5.2), then membership removed. `participants_at_draw` is not changed: it stays the count at the draw (certificate, Hint & Guess gate and guess cap) [owner ruling via final review, 2026-12-08]. |
| `revealed` | Membership removed; assignments are left as they are (others' "who was my Santa" stays readable until the purge). |

Admin rules (same as stepping down, §6 of the parent spec):
- X is the only member → the group is deleted.
- X is the last admin and others remain → `409 last_admin`, "Make someone else an admin before you leave." [call: consistent with `DELETE /admins/me`; account deletion keeps its automatic succession].

Response: `{ ok: true }`. The leaver is sent to `/groups`.

### 5.2 Repair when X leaves a drawn group

Decide from S→X and X→G, in order:

1. **X→G is settled** (X already sent, or G already got it): G is fine. Delete S→X. Set X→G `santa_id = NULL`. S now has nobody to give to (§5.4).
2. **Hand on** when all hold: S→X exists with a Santa; S→X is **not** settled (S hasn't sent X a gift); S ≠ G; G is not S's Santa (no mutual); S and G are not a never-pair either way. Then delete S→X and X→G, and insert **S→G**, with `handed_on_at = now` only if S has opened their match (checked in the same insert); otherwise NULL, since S never saw X [owner ruling via final review, 2026-12-08]. The new row starts fresh: no messages, no guesses, not sent.
3. **Otherwise** (fallback, today's behaviour): delete S→X; set X→G `santa_id = NULL, backup_needed = 1`. The existing 48h-window gating decides when the admin sees it.

S is never made G's backup in rule 3: every rule-3 trigger is a reason S may not give to G (S already sent a gift, a mutual or never-pair pair, or no S). A later late joiner does not fill an orphaned G either [call: keeps the join splice simple; the backup flag covers it].

Deleting a row cascades its thread messages. S's claims on X's wishlist go when X's wishlist goes.

### 5.3 Late join — `POST /api/join/:code` after the draw

Allowed when all hold, else today's errors:
- `draw_state` is `drawn` or `locked` (not `revealed`);
- now is before the 48h window (`reveal_at − 48h`) [call: a joiner inside the window couldn't get a gift in time and would trip the overdue logic];
- the member cap (100) isn't reached;
- there is at least one **splice-able** row A→B: A is not NULL, A has not opened their match, the row is not settled, and the row has **no thread messages** [call: so nothing anyone wrote is lost, and B has no conversation that visibly restarts].

Then, in one guarded batch: pick one splice-able row at random (crypto rng) [call], replace A→B with **A→N** and **N→B** (both fresh; `handed_on_at` is **not** set [call: A hasn't opened their match, so from A's side nothing changed, and the "your giftee left" note would be false]), add N to the group. `participants_at_draw` is not changed [owner ruling via final review, 2026-12-08]. No mutual pair is possible (N is new). Never-pair can't apply (N has none yet).

If nothing is splice-able: `409 group_locked`, "Everyone has opened their match, so this group can't take new people." Inside the window: `409 group_locked`, "It's too close to the exchange to join."

`GET /api/join/:code` keeps working after the draw; the Join page says the person will get someone to give to straight away.

### 5.4 What people see [call]

- **S after hand-on**: on the giftee page, above the card, a note: "Your giftee left the group, so you're now giving to G." Shown while `handed_on_at` is set, which is only when S had opened their match before the hand-on [owner ruling via final review, 2026-12-08]; no dismiss.
- **S with nobody to give to** (rule 1 or 3): the giftee page says "The person you were giving to left the group. You don't need to get a gift." (Today this case shows "You are not in the draw".) Seeing it records S's `opened_match_at`, so S leaves the admin's not-opened list [owner ruling via final review, 2026-12-08].
- **G**: sees nothing new. Their thread is empty again.
- **Admin**: nothing new. Status board counts follow the rows. A backup flag (rule 3) appears only under the existing window rule.
- **Leave button**: on the member's own settings (My card page, end of the settings section), destructive style, with a confirm dialog whose text depends on state:
  - before draw: "You'll leave {group}. Your card and wishlist are deleted."
  - after draw: "You'll leave {group}. Your card and wishlist are deleted, and whoever was giving to you will be given someone else."
  - last admin: button disabled with "Make someone else an admin first."
- **Invite link after the draw**: the admin page keeps showing the invite code and link until the 48h window opens.

### 5.5 Account deletion

`DELETE /api/me` runs §5.2 for every drawn, unrevealed group the user is in, instead of today's blanket backup flag. Admin succession stays as it is. This supersedes the parent spec §7.8's backup-only rule [owner, 2026-12-08, by choosing hand-on].

Atomicity [call]: the repair reads rows, so deletion can't be one static batch any more. Repair group by group (each group's writes one guarded batch), then run today's batch (succession, sole-member groups, user row) last. A failure part-way leaves the account in place with some groups already repaired; retrying is safe because a group the user has left has nothing left to repair.

## 6. Data

Migration `0003_handed_on.sql`: `ALTER TABLE assignments ADD COLUMN handed_on_at TEXT;` Nothing else.

`POST /api/groups/:id/giftee` response gains `handedOn: boolean`. When the caller is a participant with no assignment because of a leave, it returns `200 { giftee: null, reason: "giftee_left" }` instead of 404 [builder: exact shape; the web client needs to tell "left" apart from "not in the draw" (sat out)]. Tell them apart by: the caller has `opened_match_at` or was a participant at draw time — [builder] pick a reliable signal; a `group_members.repaired_at` column is acceptable if needed.

## 7. Privacy rules (additions to §8 of the parent spec)

- Leave and join responses carry no pair data.
- `handed_on_at` is returned only to the Santa of that row.
- Timing: repairs happen in the leaver's or joiner's request; nothing about them is shown to the admin.

## 8. Testing

Worker tests (vitest, existing harness), at least:
- Leave before draw removes membership and cascades.
- Hand-on: S gets G, fresh row, `handedOn` true for S only; G sees no `handedOn`; S→X messages gone.
- Each fallback trigger: X sent; S sent to X; S's Santa is G (mutual); never-pair S–G; S is NULL (S deleted earlier).
- Leave after reveal leaves assignments intact.
- Last admin → 409; sole member → group deleted.
- Late join: splices into an unopened row; refuses when all opened; refuses inside the window; refuses when revealed; `participants_at_draw` stays the draw-time count on join and leave [owner ruling via final review, 2026-12-08].
- Account deletion uses the repair.
- Privacy sweep still passes (no pair fields leak in new responses).

## 9. Left to the builder

- SQL shape and guards so a racing leave/join can't double-splice (each write guarded by the row state it read; report `409` and let the client retry).
- Whether the repair lives in a new `worker/repair.ts` or in `groups.ts`.
- Exact UI component choices, following the existing Hum look and `web/components/ui`.
