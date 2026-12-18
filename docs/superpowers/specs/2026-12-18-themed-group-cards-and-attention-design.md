# Home Screen Themed Group Cards & Personal Attention Indicator: Design (short)

Date: 2026-12-18. Status: approved for planning.

## Intent

Make each group card on the **My groups** home screen immediately recognizable by decorating it in its own group theme (Christmas, Diwali, Winter, or Hum), improve the card's scannability and polish, and show a generic red exclamation **"Needs attention"** badge whenever the signed-in user personally has an action to perform in that group.

## Goals and Non-goals

- **Goals:**
  - Return `theme` (`'hum' | 'christmas' | 'diwali' | 'winter'`) and `needsAttention` (`boolean`) from `GET /api/groups`.
  - Compute `needsAttention` strictly for the signed-in user's own pending actions (and never for `restricted` memberships, where `theme` stays `'hum'` and `needsAttention` is `false`):
    1. Missing required card details (`draw_state <> 'revealed'` and `MISSING` holds for the caller).
    2. Drawn match not yet opened (`draw_state IN ('drawn', 'locked')`, `sat_out = 0`, `opened_match_at IS NULL`).
    3. Open budget poll not yet voted in (`draw_state = 'open'`, `poll_options IS NOT NULL`, no vote from caller).
    4. Sent gift awaiting receipt confirmation (`draw_state IN ('drawn', 'locked')`, caller is giftee with `sent_at IS NOT NULL AND received_at IS NULL`) OR overdue gift not yet marked sent (`draw_state IN ('drawn', 'locked')`, caller is Santa with `sent_at IS NULL` and `LATE_AT <= now`).
    5. Admin with pending join requests (`role = 'admin'`, `draw_state <> 'revealed'`, `EXISTS` row in `join_requests`).
  - Scope theme gift-tag CSS in `web/themes.css` so individual cards on `/` (`<Link className="card gift-tag ..." data-group-theme={...}>`) render their own theme's ribbon/bow, gold border/marigold, or frost/snow cap in both light and dark modes without affecting the rest of the page.
  - Upgrade `GroupTag` in `web/pages/Groups.tsx` with cleaner visual hierarchy, subtle hover/focus polish (`no-underline`), clear date/countdown presentation, and a prominent red exclamation **"Needs attention"** indicator (`CircleAlert` icon + `"Needs attention"`) when `needsAttention` is true.
- **Non-goals:** Showing group-wide status (e.g., other members' missing details), showing specific reason text on the home card, per-message unread notifications, or any database migration.

## Approaches

1. **Approach A (chosen):** Compute `needsAttention` in SQL inside `GET /api/groups` and apply per-card `data-group-theme` rules in `web/themes.css`.
   - Single request on `/`, zero extra round-trips, zero migrations, and full multi-theme support when a user belongs to groups with different themes.
2. **Approach B (rejected):** Fetch per-group `/me`, `/board`, `/my-gift`, `/poll` on `/` for every group.
   - N+1 API requests on home page load and hits `READ_RL` for users in many groups.
