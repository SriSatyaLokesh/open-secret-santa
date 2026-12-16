# Reveal cards: Design (short)

Date: 2026-12-16. Status: draft for owner approval. Supersedes the trail graph UI in `2026-12-16-reveal-graph-design.md` while keeping all server rules, API endpoints, and the summary table.

Tags: **[owner]** the owner decided this. **[call]** the author's choice.

## Intent

At the party reveal, instead of tracing arrows through a winding graph, people want to scan one hanging gift-tag card per participant at the top and flip any card to see who that person's Secret Santa was, with the full table directly below to read or scroll at a glance. [owner]

## Goals and Non-goals

- **Goals:** One hanging gift-tag card per person above the existing party table; random emoji per person (changes on reload, reused consistently wherever that person appears on screen); hover-to-rotate reveal on desktop; 5 cards per row on phones that pop up and rotate on tap; show whether the person guessed their Santa on the back of the card (when guess results are shown). [owner]
- **Non-goals:** Any server, database, or `/reveal-wall` API change; persisting or letting users pick emojis; changing private/no-reveal groups, the keep-secret `{"pairs":null}` fallback, or pre-reveal guess counts.
- **Anti-goals:** Horizontal page scroll at 375px with 5 cards per row, clipped names on desktop or inside the popped-up phone card, or revealing pairs when a Santa kept secret.

## Constraints

- **Privacy & data:** Unchanged—driven solely by `/reveal-wall` (`{"pairs":null}` renders the existing keep-secret message; `guesses` key absent means no guess wording or column).
- **Scale & accessibility:** Works up to 100 participants; keyboard-accessible (`button`, `Enter`/`Space`, `Escape` closes pop-up, focus returns to trigger, `prefers-reduced-motion` skips 3D spin); >=44px tap targets on phone; light/dark and all 4 themes.

## Approaches

1. **Approach A — Replace the graph inside `SantaGraph` with hanging flip cards + mobile pop-up (picked).** [owner] Keeps the `pairs` prop, keep-secret guard, and summary table, swaps the SVG trail for a responsive hanging-card grid, assigns emojis from a shuffled 100-emoji pool in `useMemo` on mount, and removes unused loop-chain graph code (`chains.ts`).
2. **Approach B — Keep the arrow graph behind a toggle.** Rejected: adds switcher UI and maintenance for a graph layout being replaced.
3. **Approach C — Server-stored or seeded emojis.** Rejected: unnecessary API/DB changes when fresh random emojis per reload are desired.

## Behavior

- **Emoji assignment:** On mount/pairs load, shuffle a pool of 100 distinct festive/playful emojis and assign one per unique `person.id`, so the same person keeps the same emoji on their own front card and whenever they appear on the back as someone's Santa. [call]
- **Order:** Cards and the table below are sorted alphabetically by the giftee's name (`localeCompare`), making anyone easy to spot in a ~100-person group. [call] (In the table, columns read `Person`, `Secret Santa`, and `Guessed?` — or `Santa` / `Gave to` / `Did the giftee guess?` aligned to the same sorted order; builder aligns wording cleanly.)
- **Front of card:** Hanging gift-tag hole + string motif, the person's emoji, and their name (2-line compact fit on 5-per-row phones, full readable name on desktop).
- **Reveal interaction:**
  - **Desktop (`>= 720px` / `(hover: hover)`):** Hovering (or clicking/pressing) rotates the card (`rotateY(180deg)`) in place to show `"{Name}'s Santa was"`, the Santa's emoji and name, and the guess badge (`✓ Guessed in N` / `Didn't guess` when `guesses !== undefined`).
  - **Phone (`< 720px`, 5 cards per row):** Tapping any card opens a centered pop-up card overlay that scales up and rotates (`rotateY(180deg)`) to show the same back-of-card details clearly, with a close button / backdrop tap / `Escape` to dismiss. [owner]
- **Below the cards:** Skip link and the full summary table stay directly below so users can scroll straight down to read all pairs at once. [owner]

## Left to the builder

Exact 100-emoji pool, whether `SantaGraph` is renamed (`RevealCards`) or refactored in place, exact CSS breakpoints/keyframes, and updating `README.md` / `test/` (removing or replacing `chains.test.ts`).
