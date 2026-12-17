# Delivery phone number: Design (short)

Date: 2026-12-17. Status: approved (Approach A).

## Intent

Collect a recipient's phone number alongside their delivery address so Santas have a contact number for shipping/couriers, require it before drawing in remote groups, and prompt participants who already filled in their card/address to add their phone number.

## Goals and Non-goals

- **Goals:**
  - Add nullable `phone TEXT` to `member_cards` (`migrations/0014_phone_number.sql`).
  - Require a valid non-empty phone number (7–20 digits; allows `+`, spaces, hyphens, parentheses) for playing members in unrevealed `remote` groups (optional in `in_person` groups and for sitters).
  - Extend `MISSING` in `worker/gifts.ts` so `POST /draw`, Admin **Details missing**, `admin/members` `cardParts`, card progress, and the top prompt on **My card** all enforce `phone` uniformly.
  - Purge `phone = NULL` alongside `address = NULL` 30 days after reveal (`worker/cron.ts`), and refuse writing `phone` back after day 30 (`PUT /me`).
  - Display `phone` on **My giftee** (`Giftee.tsx`) and **Shared** (`Shared.tsx`), and update notices/docs (`Privacy.tsx`, `Landing.tsx`, `Overview.tsx`, `Privacy-rules.md`, `Deploying.md`).
- **Non-goals:** Requiring phone in `in_person` groups, SMS/OTP verification, collecting phone on the Join page, or altering draw matching logic.

## Approaches

1. **Approach A (picked):** Phone number on `member_cards`, required in remote groups, purged at +30 days alongside address.
2. **Approach B (rejected):** Required in all groups (in-person and remote), kept for 60 days.
