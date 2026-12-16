# Teams on the card and in the draw

## Why

People should be matched with someone they can relate to. Projects say what someone works on; a team says which area they work in (Backend, Data). Using both makes matches closer.

## What members see

- **My card** gets a **Team** part after Projects. Pick one team or none, and tap it again to clear it.
- Every group, including existing ones, starts with Data, Backend, Frontend, DevOps and Product.
- If yours is missing, type it under "Not listed? Add your team". Others see it in the list once you save your card. "backend" and "Backend" are the same team.
- Everyone in the group can see your team, like projects. It shows beside your name in Shared, on the My giftee page, and in the "What my Santa sees" preview.
- Team is fixed once names are drawn, because the draw uses it.

```
(✓) Team                                   Group  ^
    Everyone in the group sees this
    [ Backend ✓ ] [ Data ] [ DevOps ] [ Frontend ] [ Product ]
    Not listed? Add your team
    [ Team name            ]  [ + Add team ]
```

## The draw

For each Santa, try in this order:

1. Someone who shares a project **and** the team
2. Anyone else who shares a project
3. Anyone else in the team
4. Anyone else

- A circle counts only with at least 5 people in the draw, counting the Santa. This applies to each project, each team, and each project-and-team overlap. A smaller one falls through to the next step, so a tiny circle doesn't point straight at one person. People left over when everyone else pairs inside a big team can still be easier to guess. If the draw can't finish with teams, it falls back to projects only.
- These are preferences. "Never pair with" always wins, nobody draws the person who drew them, and people with few possible partners are still placed first.
- When the draw compares complete results, it prefers more step 1 pairs, then step 2, then step 3.
- Hint & Guess: the number of guesses follows the size of the giftee's closest counted circle, in the same order. With none, it uses everyone in the draw, as today.

## Approaches

- **Team as backup** (project, then team, then anyone): simpler, and Santas are harder to guess, but team is ignored whenever a project match exists.
- **Team narrows it** (the order above): **chosen**, because it gives the closest matches. The cost is that Santas are somewhat easier to guess.
- Equal weight for both: ruled out, project comes first.

## Build notes

- Store the name in a new `group_members.team` column (null for none, up to 60 characters). The list is the five starters plus the teams members have picked. No teams table and no separate "add" request are needed; a team nobody picks any more drops off the list.
- A team is saved in the spelling already in use, if there is one, and compared ignoring case.
- A change to team after the draw is refused by the server, like projects.
- Update the admin's "parts filled in" count, privacy notice and README to include team.

## Not included

- A "my team" option under "Who can see your card". Project mates keeps meaning projects only.
- More than one team per person, or admins editing the list.
- Late joiners: they are still fitted in at random, as today.

## Tests

- Draw: each step is preferred in order; an overlap of 4 falls through and one of 5 counts; never-pair still wins; existing draw tests pass unchanged.
- Guess limits follow the closest circle.
- Saving: pick, clear, add, a different spelling, too long, refused after the draw.
- Team never appears to people outside the group.
