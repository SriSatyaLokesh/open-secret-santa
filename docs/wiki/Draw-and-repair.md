# Draw and repair

Code: `worker/draw.ts` (algorithm), `worker/drawRoutes.ts` (endpoints), `worker/repair.ts` (leaving). Full text: [design spec 7.2](../superpowers/specs/2026-12-04-secret-santa-design.md) and the [repair spec](../superpowers/specs/2026-12-08-dropout-repair-design.md).

## The draw

Hard rules: nobody draws themselves; no never-pair pair in either direction; no mutual pairs (A to B and B to A); only members who have not sat out; both people in the same country. Fewer than 4 participants gives `422 too_few`; if the never-pair choices leave no valid draw it gives `422 draw_impossible`.

Required details: everyone in the draw needs a country (`IN` or `US`), and in a remote group an address and phone number. The one definition is `MISSING` in `worker/gifts.ts`; someone sitting out never counts as missing anything. If anyone in the draw lacks one, the draw gives `422 details_missing` and names nobody.

The participants are split by country and `draw()` runs once for each. Every country present needs at least 4 people, otherwise `422 too_few` names the countries that are short. The batch that writes the pairs checks each one again (both in the draw, same country, details present), and any change since the reads rolls the whole draw back with `409 conflict`.

A never-pair list holds at most a third of the people who play in the member's own country or haven't set one yet, up to 5. A longer list saved before others sat out can stay or shrink but not gain a name. The draw answers `draw_impossible` while anyone's own list, counting only people who play in their country, has more than `max(1, participants in that country - 4)` names.

Among valid draws it prefers, for each Santa, a giftee in this order: same project and team, same project, same team, anyone. It compares complete draws by most pairs in the first step, then the second, then the third. Each project, team and project-and-team overlap counts only with 5 or more participants. If the draw can't finish with teams, it falls back to projects only. The guess limit follows the giftee's closest counted circle in the same order, counting only people in their country. The draw can be re-run until any member opens their match, then it locks.

`participants_at_draw` is the count at the draw and never changes afterwards: leaving, account deletion and late joins don't touch it. The certificate shows it, and the Hint & Guess gate (6 or more) and guess cap use it.

## Leaving a drawn group (S gives to X, X gives to G)

A row is settled if it has `sent_at` or `received_at`.

1. X to G is settled: delete S to X; X to G loses its Santa. S has nobody to give to.
2. Otherwise, if S to X is not settled, S is not G, G is not S's Santa, S and G are not a never-pair, and their countries don't differ (one not set is fine; only groups drawn before countries can have either): hand on. Delete both rows and create S to G, fresh (no messages, guesses or sent state). `handed_on_at` is set only if S had already opened their match (so S gets the "your giftee changed" note); a Santa who never opened just sees G.
3. Otherwise: delete S to X; X to G gets no Santa. Before the late window `backup_needed = 1` is set, and the admin sees it once the window opens. Inside the window nothing is set, and G can ask for a backup on their own card.

Before the draw, leaving just removes the membership. A sole member leaving deletes the group. After the reveal, assignments are left alone. A row left without a Santa turns off the party reveal wall for the whole group (`{ pairs: null }`). Leaving the group or deleting your account after the reveal also turns the wall off (the Santa is treated as hidden). The last admin cannot leave while others remain (`409 last_admin`). Account deletion runs the same repair for each drawn, unrevealed group.

Every departure from a drawn, unrevealed group (leaving, removal or account deletion, playing or not) adds 1 to `groups.left_since_draw`, in the batch that ends the membership. A new draw sets it back to 0.

## Joining after the draw

Allowed if the group is drawn or locked (not revealed), it is before the late window opens (`late_at`: 48 hours before `reveal_at` for an in-person group, 5 days before exchange day for a remote one; it never moves after the draw), the cap of 100 is not reached, fewer than 2 people have left since the draw, at least 2 people in the newcomer's country other than the approving admin still have to open their match (not counting late joiners or people sitting out), and some row A to B is splice-able: A and B are both in the newcomer's country, A has not opened their match, the row is not settled, and it has no thread messages. One such row is chosen at random and replaced by A to N and N to B. Otherwise `409 group_locked`, with one message for every reason except the late window, which has its own. A request made before there were countries has none: before the draw it is approved and the person sets it on their card, after it the answer is `409 country_missing` and they ask again. A group at the cap answers `409 group_full` instead. The limits are checked before a pair is looked for and again in the batch.

A late joiner has `group_members.joined_late = 1`: they can ask, answer and send hints, but not guess. This includes someone who left and came back. A new draw clears it. Nobody can guess before the first match is opened.
