# Shared wishlist claiming ("I'm gifting this"): Design (short)

Date: 2026-12-17. Status: proposed (ready for plan review).

## Intent

Let group members and project mates mark wishlist items as **"I'm gifting this"** on someone's card in **Shared**, and show an anonymous **Claimed** / **Being gifted** status to other viewers so two people don't buy the same item—while never showing who claimed it, and never showing claim status to the wishlist owner.

## Goals and Non-goals

- **Goals:**
  - Share one claim pool (`claims` table, `item_id` primary key) across **My giftee** and **Shared** so Santa claims and Shared claims prevent duplicate gifts in either view.
  - Return `claimed: boolean` and `buyingByMe: boolean` on each wishlist item in `GET /api/groups/:id/shared-cards` and `POST /api/groups/:id/giftee` (never `santa_id` or claimer identity).
  - Allow `POST /api/groups/:id/claims` for any wishlist item belonging to another non-restricted group member whose shared card the caller can currently view (`open_cards = 1`, `card_share = 'group'`, or shared project under `card_share = 'projects'`), in addition to a Santa who has opened their match (`myGiftee`). Return `409 already_claimed` if another user already claimed the item.
  - Allow `DELETE /api/groups/:id/claims/:itemId` to remove only the caller's own claim within that group.
  - Keep the wishlist owner completely unaware of claims (`GET /api/groups/:id/me`, `PATCH /api/groups/:id/wishlist/:itemId`, and `GET /shared-cards` excluding `m.user_id != caller`).
  - Preserve pre-draw Shared claims when `POST /draw` runs on an `open` group (only clear stale claims on re-draw when `draw_state = 'drawn'`).
  - Update **Shared** (`Shared.tsx`) and **My giftee** (`Giftee.tsx`) wishlist items with clear, accessible action buttons and anonymous **Being gifted** status badges.
- **Non-goals:** Per-person (non-item) gifting claims when someone has no wishlist, showing who claimed an item, notifying the owner, or adding a database migration (`claims` already enforces one claim per `item_id`).

## Approaches

1. **Approach A (chosen): Unified `claims` table across My giftee and Shared.**
   - Reuses the existing `claims (item_id PRIMARY KEY, santa_id, created_at)` table and `/claims` endpoints, adding shared-card authorization and returning `{ claimed, buyingByMe }` on both `POST /giftee` and `GET /shared-cards`.
   - Trade-offs: Zero migration, single source of truth preventing Santa + colleague duplicate gifts; intentionally updates the privacy rule in `Privacy-rules.md` / `test/privacy.test.ts` so `shared-cards` exposes anonymous `claimed` booleans (never to the owner).
2. **Approach B (rejected): Separate `shared_claims` table isolated from Santa claims.**
   - Trade-off: Requires a migration and lets a Santa and a colleague claim the same gift simultaneously without knowing.
