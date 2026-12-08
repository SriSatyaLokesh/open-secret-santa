# Anonymous budget poll — Design (short)

Date: 2026-12-08. Status: approved [owner, 2026-12-08: "admin applies the result"]. Parent spec: `2026-12-04-secret-santa-design.md` §10 (post-launch), research F3 / V-3. Roadmap #25.

## Intent
Money pressure is a top complaint. Before the draw, members vote anonymously on the budget; nobody (the admin included) sees who voted for what. The admin applies the result.

## Goals / non-goals / anti-goals
- Goals: admin opens a poll of 2–4 budget ranges; each member votes once and can change it; totals only; admin applies a choice, which sets the group budget and ends the poll.
- Non-goals: polls on anything but the budget; free-text options; polls after the draw; automatic application.
- Anti-goals: any response tying a vote to a person; a poll that survives the draw.

## Approaches
1. **Admin applies** — chosen [owner]. Admin sees totals and presses "Use ₹X–Y".
2. Automatic winner — rejected: ties and low turnout decide the budget.
3. Advisory only — rejected: members can't tell their vote mattered.

## Behaviour [call unless marked]
- Data: migration `0004_budget_poll.sql` — `groups.poll_options TEXT` (JSON `[[min,max],…]`, NULL = no poll); table `budget_votes (group_id, user_id, choice INTEGER, PRIMARY KEY (group_id, user_id), FOREIGN KEY (group_id, user_id) REFERENCES group_members ON DELETE CASCADE)`.
- `PUT /api/groups/:id/poll {options}` — admin, draw `open`. 2–4 options, each whole rupees `0 < min <= max`. Starts or replaces the poll and clears all votes.
- `DELETE /api/groups/:id/poll` — admin; ends the poll without changing the budget.
- `PUT /api/groups/:id/poll/vote {choice}` — any member, poll open, draw `open`; `choice` is an option index. Upsert.
- `POST /api/groups/:id/poll/apply {choice}` — admin; sets `budget_min/max` to that option, ends the poll (options NULL, votes deleted).
- `GET /api/groups/:id/poll` → `{ options: [[min,max]] | null, myVote: number | null, counts: number[] | null, voted: number }`. `counts` only for an admin or a member who has voted; `voted` = total votes. Never any user ids.
- The draw ends any poll (in the draw batch).
- Errors: 409 `group_locked` after the draw; 409 `no_poll` when none is open; 400 `invalid_input` for bad options/choice; 403 `forbidden` for non-admin admin actions.

## Screens [call]
- Admin settings (before the draw): "Ask the group about the budget" — three range rows prefilled ₹200–300 / ₹400–500 / ₹800–1000 (editable, a row can be removed down to 2, added up to 4), "Start poll". While open: each option with its count and a "Use this budget" button, "N voted", and "Stop poll".
- My card (before the draw, poll open): "Budget poll" card — radio choices "₹400–500", "Vote" button; after voting, counts next to each choice and "Change vote".
- Existing Hum components only; exact copy left to the builder.

## Privacy note
Counts can shift right after someone votes, so a member watching live could guess a colleague's choice. Accepted: a budget preference is low-stakes and the admin still can't see names.

## Left to the builder
SQL shape, where routes live (`worker/poll.ts` suggested), component layout.
