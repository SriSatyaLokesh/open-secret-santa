# Draw confirmation: Design (short)

Date: 2026-12-17. Status: approved (Approach A).

## Intent

Prevent admins from triggering an early draw with an accidental tap or stray Enter key press. Before drawing, admins see clear readiness counts (members joined, playing, sitting out, cards not filled yet, pending join requests) and must type `DRAW` into a text box before the final draw button becomes active.

## Goals and Non-goals

- **Goals:**
  - Add `notFilled` (playing members with no wishlist items and empty card fields) and `pendingRequests` (waiting join requests) to `GET /api/groups/:id/board`.
  - Replace the one-tap inline confirm for **Run draw** and **Run draw again** in `web/pages/admin/Overview.tsx` with a confirmation dialog (`AlertDialog`) that summarizes readiness counts, highlights incomplete cards / pending requests / missing addresses, and requires typing `DRAW` to unlock the confirm button.
  - Keep initial focus on **Not yet** (cancel), never on the final draw button.
- **Non-goals:** Draw-date scheduling, database migrations, changes to `POST /api/groups/:id/draw` rules, or changes to the Reveal confirmation flow.

## Approaches

1. **Approach A (picked):** Add `notFilled` and `pendingRequests` to `GET /api/groups/:id/board`'s existing `DB.batch` and build a typed-`DRAW` `AlertDialog` in `Overview.tsx`. Keeps Overview to a single API request and computes readiness in SQL.
2. **Approach B (rejected):** Fetch `/admin/members` and `/join-requests` separately in the browser. Adds extra round-trips on every Overview load.

## Behavior

- **Board API (`worker/gifts.ts`):** `GET /api/groups/:id/board` adds:
  - `notFilled`: count of playing members (`sat_out = 0`) who have neither any `wishlist_items` row nor any non-empty `member_cards` text (`about`, `allergies`, `please_no`, or trimmed `address`).
  - `pendingRequests`: count of rows in `join_requests` for the group.
- **Confirmation dialog (`web/pages/admin/Overview.tsx`):**
  - Clicking **Run draw** (or **Run draw again**) opens an `AlertDialog` (`AlertDialogCancel` gets initial focus).
  - Shows a compact summary list (`tabular-nums`): Joined, Playing, Sitting out, Cards not filled yet, Pending join requests (and Missing addresses for remote groups). Shows an inline warning notice if any cards aren't filled, requests are pending, or remote addresses are missing.
  - Includes a labeled text input (`Type DRAW to confirm`) with `autoComplete="off"`, `autoCapitalize="characters"`, `spellCheck={false}`.
  - The primary confirm button (**Yes, run the draw** / **Yes, draw again**) stays disabled until `typed.trim() === "DRAW"` and `!busy`.
  - Closing or reopening the dialog resets the input and clears stale errors.
  - On `POST /draw` failure: `group_locked` closes the dialog and refreshes the board/group; other errors stay visible inside the dialog (`role="alert"`).
- **Minimum age copy (`web/pages/Privacy.tsx`, `web/pages/Landing.tsx`):** Updated the minimum age requirement from 18+ to 14+ ("Secret Santa is for people aged 14 and over." and "I'm 14 or older.").
