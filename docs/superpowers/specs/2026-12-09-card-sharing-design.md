# Card sharing (address + wishlist) — design (short)

Owner request 2026-12-09: let members choose to show their address beyond their Santa, "at least their project mates", so anyone can gift anyone. Owner follow-up: those who can see it see the wishlist and everything along with the address.

## Intent
Small extra gifts to colleagues you actually work with, outside the draw. Purely opt-in; today's privacy stays the default.

## Decided (owner)
- Each member picks who can see their card: **Only my Santa** (default) / **My project mates** / **Everyone in the group**.
- "Card" = address, about me, allergies, please-no, and wishlist items (title, link, price, notes).
- Shown as a Group tab, "Shared", always shown; empty state "Nobody has shared their card with you yet." (ruling 2026-12-09). Not a separate page.

## Calls I made (correctable)
- Project mates = shares at least one project with that member in this group. Self-declared: anyone can pick a project, so this is not verified membership. Admitted viewers also see the sharer's project names.
- Not shared: hints, thread messages, gift sent/received state, and wishlist claims ("someone is buying this") — those belong to the Santa game and claims could hint at who the Santa is. Shared view is read-only; only the Santa can claim.
- Default "Only my Santa" for everyone, existing members included (migration default).
- People who don't share show nothing — no "hidden" marker, no count.
- A sharer with an empty card and no wishlist is not listed.
- Visible any time (before/after draw); the existing address purge (30 days after reveal) still applies.
- Leaving the group or dropping a project removes access at once (computed on read).
- My Santa still sees my card through the giftee page as today, whatever I choose.

## Approaches
- A (picked): Group tab "Shared" (always shown; empty state "Nobody has shared their card with you yet.") — name + projects, tap to open card (address with copy, about, allergies, please-no, wishlist).
- B: separate page — rejected: a directory of home addresses, one more place to find.

## Shape
- Migration `0006_card_share.sql`: `group_members.card_share TEXT NOT NULL DEFAULT 'santa' CHECK (card_share IN ('santa','projects','group'))`.
- `/me` GET returns `cardShare`; PUT accepts `cardShare` (400 on other values).
- `GET /api/groups/:id/shared-cards` → `[{ id, name, projects: string[], card: { about, allergies, pleaseNo, address }, wishlist: [{ id, title, link, price, notes }] }]` for members other than the caller whose share admits the caller and who have any card text or wishlist item. Filtering server-side.
- My card: radio group "Who can see your card and wishlist" (help: "Your Santa always can.").
- Privacy wiki row; privacy sweep test: a non-mate never receives another's card; shared view never carries claims.

## Not doing
Per-person allowlists, claiming from the shared view, view notifications.
