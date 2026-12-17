# Delivery Phone Number Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Collect a delivery phone number (`member_cards.phone`), require it before drawing in remote groups, prompt participants who already filled in their card/address to add it, display it to their Santa and shared viewers, and purge it 30 days after reveal.

**Architecture:** Extend `member_cards` with a nullable `phone TEXT` column (`0014_phone_number.sql`), fold `phone` into the shared `MISSING` predicate (`worker/gifts.ts`) and `PUT /me` / `runCron` rules, then expose `card.phone` across `MyCard.tsx`, `Giftee.tsx`, `Shared.tsx`, `Overview.tsx`, and privacy notices.

**Tech Stack:** Cloudflare Workers, D1 (SQLite), Hono, React 19, TypeScript, Vite, Tailwind CSS, Vitest (`@cloudflare/vitest-plugin`), Playwright/Chromium.

**Spec:** `docs/superpowers/specs/2026-12-17-delivery-phone-design.md`

## Global Constraints

- Work only in `D:/professional/code/SriSatyaLokesh/secret-santa/.claude/worktrees/delivery-phone` on branch `feat/delivery-phone`.
- Do not use `--remote`, never read `.dev.vars`, and add no AI attribution trailers in commits.
- Keep existing comments/line endings (CRLF where files use CRLF), concise UI copy with no em dashes, and atomic SQL batch guards.
- All tests (`npm run typecheck`, `npm test`, `npm run build`) must pass after final edits.

## Review Focus

1. **Existing participants who already saved `country` + `address` without `phone`:** `MISSING` must return true for them in remote groups, `POST /draw` must refuse with `422 details_missing`, Admin `Overview` must list them under `Details missing`, and `MyCard` must show `"Add your phone number"` banner (both before and after draw).
2. **Invalid or cleared phone numbers in `PUT /me`:** Non-phone strings (`"abc"`, `"123"`, `>20` digits, `>30` chars) return `400 invalid_input`; clearing `phone: ""` while playing in an unrevealed remote group returns `400 invalid_input` enforced inside the D1 batch, while sitters, in-person members, and revealed groups may clear it.
3. **30-day post-reveal purge (`worker/cron.ts` & `PUT /me`):** `runCron` sets both `address = NULL` and `phone = NULL` at `+30d`, and `PUT /me` refuses restoring `phone` after `+30d` with `409 group_locked`.
4. **Already-drawn remote group (`draw_state = 'drawn'` / `'locked'`):** A member without `phone` can still save `phone` on `MyCard` (since `phone` is not locked at draw), while `country` remains locked.
5. **Privacy & Shared views:** Empty `phone` (`""` / `null`) alone never leaks into `/shared-cards`, and `Giftee.tsx` / `Shared.tsx` handle missing `phone` gracefully without extra noise.

---

### Task 1: Schema, Worker Rules, Cron Purge & API Tests

**Files:**
- Create: `migrations/0014_phone_number.sql`
- Modify: `worker/gifts.ts` (`MISSING`, `GET /board` `notFilled`)
- Modify: `worker/groups.ts` (`GET /me`, `PUT /me`, `GET /shared-cards`)
- Modify: `worker/drawRoutes.ts` (`POST /giftee`, `POST /draw` message)
- Modify: `worker/cron.ts` (`runCron` 30-day purge)
- Modify: `test/helpers.ts` (`addAddresses` helper populates `phone` too so existing tests keep working)
- Create: `test/phone.test.ts`
- Modify: existing exact-shape assertions in `test/drawRoutes.test.ts`, `test/share.test.ts`, `test/remote.test.ts`, `test/country.test.ts`, `test/cron.test.ts`, `test/groups.test.ts`

**Interfaces:**
- `card` JSON shape on `GET /me`, `PUT /me`, `POST /giftee`, `GET /shared-cards`:
  - `GET /me` and `GET /shared-cards`: `{ about: string, allergies: string, pleaseNo: string, address: string, phone: string }`
  - `POST /giftee`: `{ about: string, allergies: string, pleaseNo: string, address: string | null, phone: string | null }`
  - `PUT /me` `card.phone`: trimmed string, `""` (empty) or valid phone (`7..20` digits, only `[+\d\s().-]` and length `<= 30`), else `400 invalid_input` (`"phone must be a valid phone number (7-20 digits)"`).

- [ ] **Step 1: Write failing tests in `test/phone.test.ts`**
  Cover:
  1. Participant who already saved `country` + `address` without `phone` blocks remote draw (`422 details_missing`), appears in `board.missingDetails`, and `MyCard` `/me` reflects `phone: ""`; adding valid `phone` clears `missingDetails` and allows draw.
  2. Invalid phone formats (`"abc"`, `"12345"`, `"1".repeat(21)`) return `400 invalid_input`; valid formats (`"+91 98765 43210"`, `"(555) 123-4567"`) succeed.
  3. Clearing `phone: ""` is refused (`400 invalid_input`) inside batch while playing in an unrevealed remote group (including race where `satOut` changes or `draw` lands), allowed for sitters, in-person groups, and revealed groups.
  4. `POST /giftee` and `GET /shared-cards` return `card.phone`, and a blank card with `phone: ""` stays hidden from `/shared-cards`.
  5. `runCron` at `+30d` purges both `address` and `phone` to `NULL`, and `PUT /me` refuses restoring `phone` afterwards (`409 group_locked`).
- [ ] **Step 2: Run `npx vitest run test/phone.test.ts` and verify RED**
- [ ] **Step 3: Create `migrations/0014_phone_number.sql`** (`ALTER TABLE member_cards ADD COLUMN phone TEXT;`)
- [ ] **Step 4: Update `worker/gifts.ts`, `worker/groups.ts`, `worker/drawRoutes.ts`, `worker/cron.ts`**
  - `worker/gifts.ts`: update `MISSING` to require both trimmed `address` and trimmed `phone` non-empty in `remote` groups; update `notFilled` in `GET /board` to check `trim(coalesce(k.phone, '')) = ''`.
  - `worker/groups.ts`: add `phone` to `GET /me`, `PUT /me` (validation, `revealed_at <= ?2` lock, `NEEDS_DELIVERY` batch guard for `card.address === "" || card.phone === ""`, `UPDATE member_cards`), and `GET /shared-cards`.
  - `worker/drawRoutes.ts`: return `phone: a.phone ?? null` in `POST /giftee`; update `details_missing` message to `"Some people still need to add their country, address or phone."`.
  - `worker/cron.ts`: purge `phone = NULL` alongside `address = NULL` at `+30d`.
- [ ] **Step 5: Update `test/helpers.ts` (`addAddresses`) and exact-shape test expectations**
  Run `npm test` and fix any existing exact-shape `.toEqual` assertions (`drawRoutes.test.ts`, `share.test.ts`, `groups.test.ts`, `remote.test.ts`, `country.test.ts`, `cron.test.ts`).
- [ ] **Step 6: Verify `npm run typecheck && npm test` pass cleanly and commit Task 1.**

---

### Task 2: Web UI, Existing-Participant Prompt, Docs & Browser Check

**Files:**
- Modify: `web/pages/MyCard.tsx`
- Modify: `web/pages/Giftee.tsx`
- Modify: `web/pages/Shared.tsx`
- Modify: `web/pages/admin/Overview.tsx`
- Modify: `web/pages/Privacy.tsx`
- Modify: `web/pages/Landing.tsx`
- Modify: `docs/wiki/Privacy-rules.md`
- Modify: `docs/wiki/Deploying.md`

**Interfaces:**
- Consumes Task 1's `card.phone` (`string` on `/me` & `/shared-cards`, `string | null` on `/giftee`).

- [ ] **Step 1: Update `web/pages/MyCard.tsx`**
  - Add `phone: string` to `Card` type and `saved` state (`phone: !!mine.card.phone.trim()`).
  - Add `validPhone(v: string)` matching server rule (`7..20` digits, only `[+\d\s().-]` and `<= 30` chars).
  - Compute `noPhone = required && remote && !validPhone(card.phone)`.
  - Update `missing` list formatting (`country`, `address`, `phone number`) so anyone who already saved `country` + `address` sees `"Add your phone number"` banner and `"Add my phone number"` jump button focusing `#phone`.
  - Rename section `"Country and address"` to `"Country, address and phone"`; add `Phone number` input (`id="phone"`, `type="tel"`, `autoComplete="tel"`, `maxLength={30}`, `(required)` / `(optional)` label, inline error `#ph-err`, helper text noting 30-day post-reveal deletion and open-cards).
  - Update `save()` guard (`if (noCountry || noAddress || noPhone)`), checklist completion (`out || (!!country && (!remote || (!!card.address.trim() && validPhone(card.phone))))`), head copy (`"Country, address and phone are required. Everything else is optional."`), and open-cards banner copy.
- [ ] **Step 2: Update `web/pages/Giftee.tsx` & `web/pages/Shared.tsx`**
  - `Giftee.tsx`: show `g.card.phone` under `Where to send it` (with a Copy phone button or combined cleanly alongside address, and handle missing phone in remote unrevealed groups).
  - `Shared.tsx`: show `Phone` in the `Person` dialog `<dl>` when present (with Copy button).
- [ ] **Step 3: Update `web/pages/admin/Overview.tsx`, `Privacy.tsx`, `Landing.tsx`, `docs/wiki/Privacy-rules.md`, `docs/wiki/Deploying.md`**
  - Update `Overview.tsx` `DRAW_ERR.details_missing`, `#draw-why`, `Details missing` helper copy, and `DrawConfirmDialog` warning text to mention phone.
  - Update `Privacy.tsx` and `Landing.tsx` to include phone number in stored items, visibility, and 30-day deletion.
  - Update `docs/wiki/Privacy-rules.md` and `docs/wiki/Deploying.md` (`0015_...sql`).
- [ ] **Step 4: Run `npm run typecheck && npm test && npm run build` and verify in headless Chromium**
  - Seed a remote group where a participant already saved `country` + `address` with `phone = NULL`: confirm **My card** displays `"Add your phone number"`, saving without phone focuses `#phone` with inline error, saving valid phone clears the prompt, **Giftee** and **Shared** display the phone number cleanly, and `320px`/`1280px` light/dark have zero overflow.
- [ ] **Step 5: Commit Task 2 cleanly.**
