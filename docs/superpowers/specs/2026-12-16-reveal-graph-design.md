# Reveal graph: Design (short)

Date: 2026-12-16. Status: approved by the owner in conversation. Extends `2026-12-08-reveal-modes-design.md` (party mode). Ships in one phase with `2026-12-16-remote-groups-design.md`.

Tags: **[owner]** the owner decided this. **[call]** the author's choice.

## Intent

At the end of the game everyone should see who was Santa for whom, as a network graph and a table, and whether each person guessed their Santa. [owner]

## Rules

- **Only at the reveal.** [owner] Before it, people see a count only: "7 of 12 have guessed their Santa". Showing solved pairs live would let people work out the rest and would break the promise that nobody sees pairs before the reveal.
- **Official pairs only.** Extra gifts are not shown; the app doesn't record them. [owner]
- **Party mode only.** Private and no-reveal groups are unchanged.
- **All or nothing.** If any Santa keeps secret or is missing, there is no graph, table or guess result: the response stays exactly `{ pairs: null }`.
- **Guess results.** Each pair says whether the giftee found their Santa and in how many guesses. Someone who never guessed, ran out, or opted out of the game (even after guessing right) all read "No"; the app doesn't say which. [call]
- **Notice before joining.** The party mode description says guess results are shown to everyone. Party groups created before this ships keep the old list without results, because their members joined under the old description. [call]
- If Hint & Guess is off, or fewer than 6 people were in the draw, results and the count are left out.
- The opt-in leaderboard is unchanged.

## Approaches

The official draw always forms loops, so the graph is one or more closed trails of people.

1. **A trail of gift tags (picked).** [owner, from prototypes, 2026-12-16] Tags joined by arrows wind across the page and return to the start. It fits a phone at every group size and shows full names.
2. **A ring of people.** Closer to a classic network graph, but it stops fitting a phone at about 12 people.
3. **A graph library.** A large download and a force layout for a shape that is already known.

## Data and API

- `groups.show_guesses`: 0 for existing groups, 1 for every new one.
- `GET /reveal-wall`: each pair gains `guesses` (a number if found, null if not) when results are shown.
- `GET /api/groups/:id` gains `guessed: { found, total } | null`, non-null only while the group is drawn and not yet revealed, and only when results will be shown.

## Screens

```
 Priya ──✓──> Arjun          Santa    Gave to   Did the giftee guess?
   ^            ┆            Priya    Arjun     Yes, in 3 guesses
   ✓            ┆            Arjun    Meera     No
   └── Meera <──┘            Meera    Priya     Yes, in 1 guess
```

- On the Reveal page, in place of today's list. A solid arrow with a tick means guessed; a dashed arrow means not guessed, so colour is never the only signal.
- The graph never scrolls sideways. The table carries the same information for screen readers and small phones.
- Before the reveal, the count appears on the Reveal page and the admin Overview. After it, the Overview links to the graph.
