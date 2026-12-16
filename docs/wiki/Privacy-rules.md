# Privacy rules

Privacy is server-enforced. Every API response is built per viewer. Never send a field and rely on the UI to hide it. The authoritative table is section 8 of the [design spec](../superpowers/specs/2026-12-04-secret-santa-design.md); the repair additions are section 7 of the [drop-out repair spec](../superpowers/specs/2026-12-08-dropout-repair-design.md).

| Data | Who can see it |
|---|---|
| Who drew whom | A Santa sees their own giftee; a giftee who guessed correctly sees their own Santa. After reveal: each giftee their own Santa, unless that Santa keeps secret or has left, or the mode is `none`. In `party` mode, all pairs when no Santa is hidden or missing. Nobody, admin included, sees more before reveal. |
| Wishlist, about me, address | The member and their Santa; also their project mates or the whole group if the member chose (`card_share`, `/shared-cards`; [spec](../superpowers/specs/2026-12-09-card-sharing-design.md)). An admin can open every card to the whole group (`open_cards`), whatever members chose. Project mates are self-declared: members who picked one of your projects. Never claims, hints, thread or gift state. Access is computed on read, so leaving or dropping the project removes it. Addresses still purge 30 days after reveal |
| Wishlist claims | Only the Santa who claimed, never the wishlist owner |
| Thread messages | The two people in the pair. The admin sees the text of a reported message, never its author |
| Never-pair lists, sit-out choices, keep-me-secret | Only the member |
| Projects and team | Whole group (they're the matching basis) |
| Guesses and their results | The guesser, and the Santa only for a correct guess. In party groups created since `show_guesses`, everyone sees after the reveal who found their Santa and in how many guesses; before it, only a count |
| Admin status board | Counts, plus a missing-gift flag only if the giftee opted in, naming the giftee only |
| Missing addresses (remote groups) | Admins, until the reveal: names only, including people sitting out, so the list doesn't expose that choice. Never the address |
| Admin members list | Admins: name, role, joined date, card progress (count of filled parts), opened match under the board's hiding rules. Never sit-out, never-pair, keep-secret, card content or gift state |
| Join requests | Admins: name, Google email and time asked, so they can tell two people of the same name apart. A requester sees nothing of the group beyond the invite preview, and no group id, until approved |
| Restricted status | Admins only (`/members`, `/admin/members`). The restricted member sees the group listed as restricted and gets `403 restricted` everywhere in it |

Repair additions:

- Leave, join, approve and admin-remove responses carry no pair data.
- RBAC ([spec](../superpowers/specs/2026-12-10-rbac-and-security-design.md)): `worker/rbac.ts` is the one gate. Non-members get 404, restricted members 403 on every `/api/groups/:id` route; admin-only routes declare `requirePermission(...)`. Restricting changes no assignments; Remove repairs the draw like a leave.
- `handed_on_at` is returned only to the Santa of that row.
- Repairs happen inside the leaver's or joiner's request; nothing about them is shown to the admin.
- Reveal modes ([design](../superpowers/specs/2026-12-08-reveal-modes-design.md)): the party wall (`/reveal-wall`) is all pairs or `{ pairs: null }`, never partial, and the response is the same whether one Santa or many is hidden or missing. A Santa who keeps secret is hidden from their giftee after reveal; a correct guess still shows them. A Santa who left the group or deleted their account is treated as hidden (`hidden: "santa"`), and the wall is off.
- Budget poll votes: totals only, to the admin and to members who have voted; never who voted what, and the draw deletes them.

## When you add an endpoint

Build the response from the viewer's role and add a case to `test/privacy.test.ts`. See [Testing](Testing.md).
