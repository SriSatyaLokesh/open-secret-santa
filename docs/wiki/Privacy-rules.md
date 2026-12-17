# Privacy rules

Privacy is server-enforced. Every API response is built per viewer. Never send a field and rely on the UI to hide it. The authoritative table is section 8 of the [design spec](../superpowers/specs/2026-12-04-secret-santa-design.md); the repair additions are section 7 of the [drop-out repair spec](../superpowers/specs/2026-12-08-dropout-repair-design.md).

| Data | Who can see it |
|---|---|
| Who drew whom | A Santa sees their own giftee; a giftee who guessed correctly sees their own Santa. After reveal: each giftee their own Santa, unless that Santa keeps secret or has left, or the mode is `none`. In `party` mode, all pairs when no Santa is hidden or missing. Nobody, admin included, sees more before reveal. |
| Wishlist, about me, country, address, phone | The member and their Santa; also their project mates or the whole group if the member chose (`card_share`, `/shared-cards`; [spec](../superpowers/specs/2026-12-09-card-sharing-design.md)). An admin can open every card to the whole group (`open_cards`), whatever members chose; everyone in the group can see when that last happened (`cards_opened_at`), also after the cards are closed. Project mates are self-declared: members who picked one of your projects. Never hints, thread or gift state; wishlist items on `/shared-cards` show anonymous `claimed` status and the viewer's own `buyingByMe` flag, never who claimed. Access is computed on read, so leaving or dropping the project removes it. Addresses and phone numbers still purge 30 days after reveal; the country goes with the group. A country alone doesn't make an empty card show up in `/shared-cards` |
| Wishlist claims | Only the claimer (Santa or shared-card viewer) sees `buyingByMe`, and other viewers on `/giftee` or `/shared-cards` see an anonymous `claimed` boolean (never who claimed); never the wishlist owner |
| Thread messages | The two people in the pair. The admin sees the text of a reported message, never its author |
| Never-pair lists, sit-out choices, keep-me-secret | Only the member. In `party` mode the list of pairs after the reveal shows who took part, so who sat out can be worked out then |
| Projects and team | Whole group (they're the matching basis) |
| When a reported message was written | Admins: the date only |
| Guesses and their results | The guesser, and the Santa only for a correct guess. In party groups created since `show_guesses`, everyone sees after the reveal who found their Santa and in how many guesses; before it, only a count |
| Admin status board | Counts, plus a missing-gift flag naming the giftee only: people who asked for a backup, or whose Santa left before the late window opened. Who has opened their match is only a count |
| Missing required details (country; address and phone in remote groups) | Admins, until the reveal: names only (`missingDetails`), never the details. People sitting out are never listed, and card progress counts the part as done for them, so they look like people who filled it in. The draw's errors name countries, never people |
| Admin members list | Admins: name, role, joined date, card progress (count of filled parts). Never who has opened, sit-out, never-pair, keep-secret, card content or gift state |
| Join requests | Admins: name, Google email and time asked, so they can tell two people of the same name apart. A requester sees nothing of the group beyond the invite preview, and no group id, until approved |
| Restricted status | Admins only (`/members`, `/admin/members`). The restricted member sees the group listed as restricted and gets `403 restricted` everywhere in it |

Repair additions:

- A wishlist link opens the site directly, so the app shows its host and tells the Santa that the site can see a visit.
- Accepting the terms counts only from `TERMS_SINCE` (`worker/auth.ts`). Move it when the terms change, and everyone is asked again.
- Leave, join, approve and admin-remove responses carry no pair data.
- RBAC ([spec](../superpowers/specs/2026-12-10-rbac-and-security-design.md)): `worker/rbac.ts` is the one gate. Non-members get 404, restricted members 403 on every `/api/groups/:id` route; admin-only routes declare `requirePermission(...)`. Restricting changes no assignments; Remove repairs the draw like a leave.
- `handed_on_at` is returned only to the Santa of that row.
- Repairs happen inside the leaver's or joiner's request; nothing about them is shown to the admin, except in their own match. When someone leaves or is removed, their Santa usually takes over their giftee, so people matched with them can see that change in their own match.
- Guesses are accepted only once the draw is locked (someone has opened their match), and never from someone who joined after the draw. Their questions and hints work as usual.
- Approving someone after the draw has limits that depend only on counts ([Draw and repair](Draw-and-repair.md#joining-after-the-draw)). Every refusal there reads the same, except the late window's.
- When someone leaves inside the late window, no backup flag is set for their giftee, who can ask for one on their own card. An earlier departure sets it, and it shows once the window opens.
- A country is chosen when asking to join or on the card. It can change until the draw; from then on it can only be set if it is still empty. In a remote group, someone in the draw can't clear their address or phone until the reveal; someone sitting out can.
- `draw_impossible` never says whose never-pair list is in the way, or whether one is too long.
- Reveal modes ([design](../superpowers/specs/2026-12-08-reveal-modes-design.md)): the party wall (`/reveal-wall`) is all pairs or `{ pairs: null }`, never partial, and the response is the same whether one Santa or many is hidden or missing. A Santa who keeps secret is hidden from their giftee after reveal; a correct guess still shows them. A Santa who left the group or deleted their account is treated as hidden (`hidden: "santa"`), and the wall is off.
- Budget poll votes: totals only, to the admin and to members who have voted; never who voted what, and the draw deletes them.

## When you add an endpoint

Build the response from the viewer's role and add a case to `test/privacy.test.ts`. See [Testing](Testing.md).
