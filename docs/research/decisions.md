# Decisions log

Answers from the product owner to open questions in the research docs.

## 2026-12-04 — Hint & Guess game (from secret-santa-user-needs-and-hint-game.md)

| # | Question | Decision |
|---|----------|----------|
| 1a | Max members per group | 100 |
| 1b | Guess cap: scale with team size or flat 10? | Default: scaled, `min(10, floor(c/2))` where c = candidate count. Confirmed. |
| 2 | Guess answered instantly or sealed until group reveal? | Instantly (right away) |
| 3 | Capped hint/guess thread vs open anonymous chat? | Same feature: one Santa↔giftee thread, with a message cap |
| 4 | Minimum team size for the game = 6? | Yes |
| 5 | Break-glass unmask for harassment reports? | No. Never unmask. |
| 6 | Rescue flow: who provides the backup gift? | Flag it to the admin; admin arranges it |
| 7 | Multi-day "Chris Mom" mode this season? | No |

## 2026-12-04 — Brainstorm

| Topic | Decision |
|---|---|
| Own team's draw | **Dec 15, 2026** (spec said Dec 8) |
| Public launch | **Dec 14, 2026** (spec said Dec 10) |
| Domain | Cloudflare `workers.dev` subdomain for now; custom domain later |
| Name | **Secret Santa** (for search reach) |
| Sign-in at launch | Google only (owner's team uses personal Gmail); Microsoft later |
| Workers Paid | Approved ($5/month) if the 100-member draw doesn't fit the free CPU limit |
| Stack | **Approach B — Cloudflare only**: one Worker (app + API), D1 database, Google/Microsoft OAuth in the Worker. Replaces spec's Neon + Firebase |
| Joining | Via invite link; WhatsApp is only one way to share it |
| Projects | On joining, members add projects they worked on. Group-wide project list; first entry creates it, others pick from a dropdown |
| Project matching strength | **Strong**: draw matches within shared projects whenever possible, falls back to cross-project. Owner accepts that guessing gets easier |
| Platforms | Phone and desktop both first-class: phone at 375 px, own desktop layout from 900 px, content capped at 1120 px |
| UI look | Hum theme (cream grained paper, card-stock buttons, Chillax). **The gift tag** (hole-punched card on a kraft string) is the signature on every screen |
| Screen layouts (UX), picked from prototypes 2026-12-04 | Landing: gift tag. My groups: two doors (start / enter a code). Join: one question per screen. My card: checklist with progress. My giftee: tabs with countdown. Hint & Guess: chat bubbles. Admin: status board. Reveal: sealed envelope |

Note on #1: with instant yes/no answers, any guess cap ≥ (team size − 2) guarantees the giftee finds their Santa by elimination.
