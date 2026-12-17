# Shared Wishlist Claims ("I'm gifting this") Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let viewers mark `"I'm gifting this"` on wishlist items in **Shared**, display anonymous `"Being gifted"` / `"Claimed"` status across **Shared** and **My giftee**, and keep claim status hidden from the wishlist owner.

**Architecture:** Reuse the existing `claims` table (`item_id` primary key) and `/api/groups/:id/claims` endpoints so Santa claims and Shared claims share one pool. Extend `POST /claims` authorization to allow callers who can view the owner's card in `/shared-cards`, return `409 already_claimed` if another user holds the claim, return `{ claimed, buyingByMe }` on both `/shared-cards` and `/giftee`, and update `Shared.tsx`, `Giftee.tsx`, `Privacy-rules.md`, and tests.

**Tech Stack:** Cloudflare Workers, D1 (SQLite), Hono, React 19, TypeScript, Tailwind CSS, Vitest, Playwright/Chromium.

**Spec:** `docs/superpowers/specs/2026-12-17-shared-wishlist-claims-design.md`

## Global Constraints

- Work in an isolated git worktree (`feat/shared-wishlist-claims`) off `main`. Do not run `--remote`, never read `.dev.vars`, and add no AI attribution trailers in commits.
- Preserve existing privacy invariants: the wishlist owner (`GET /me`, `PATCH /wishlist/:itemId`, and `GET /shared-cards` which excludes the caller) NEVER sees `claimed`, `buyingByMe`, or who claimed; claimer identity (`santa_id`) is NEVER returned to anyone; a Santa whose giftee has `card_share = 'santa'` and `open_cards = 0` STILL cannot claim before opening their match (`404 not_found`).
- Match existing code style, CRLF line endings where files use CRLF, and plain concise UI copy with no em dashes.
- `npm run typecheck`, `npm test`, and `npm run build` must pass cleanly after final edits.

## Review Focus

1. **Before-open Santa probe guard (`test/audit.test.ts`):** When a giftee's `card_share = 'santa'` and `open_cards = 0`, `POST /claims` before the Santa opens their match must still return `404 not_found` and leave `draw_state = 'drawn'`.
2. **Claim collision / race handling (`409 already_claimed`):** If Member A claims an item and Member B (or the Santa) tries to `POST /claims` on the same `itemId`, the server must return `409 already_claimed` without overwriting Member A's claim; repeating `POST /claims` by Member A returns `200 { ok: true }`.
3. **Unclaim ownership:** `DELETE /api/groups/:id/claims/:itemId` only deletes when `santa_id = caller` AND `item_id` belongs to `:id`; Member B calling `DELETE` cannot remove Member A's claim.
4. **First draw vs re-draw (`POST /draw`):** Running `POST /draw` when `draw_state = 'open'` preserves existing Shared claims; re-running `POST /draw` when `draw_state = 'drawn'` clears stale claims as before.
5. **Owner blindness & access revocation:** The wishlist owner sees zero claim fields on `/me`, `/wishlist`, or `/shared-cards`. Leaving a group (`removeMember`) or deleting an account removes that user's claims so items become available again.

---

### Task 1: Worker Claim Authorization, Collision Handling, Shared/Giftee Responses & Tests

**Files:**
- Modify: `worker/drawRoutes.ts` (`POST /draw` claim cleanup condition, `POST /giftee` `claimed` field, `POST /claims`, `DELETE /claims/:itemId`)
- Modify: `worker/groups.ts` (`GET /shared-cards` wishlist query + response shape)
- Modify: `docs/wiki/Privacy-rules.md` (update `Wishlist claims` and `Wishlist...` rows for anonymous `claimed` status on Shared cards)
- Create: `test/shared-claims.test.ts`
- Modify: `test/share.test.ts` (update lines 55 and 59-67)
- Modify: `test/privacy.test.ts` (update line 218 wishlist key assertion)
- Modify: `test/drawRoutes.test.ts` (add `claimed` field checks on `/giftee` + `409 already_claimed` when claimed by another member)

**Interfaces:**
- `POST /api/groups/:id/giftee` wishlist item shape:
  `{ id: string, title: string, link: string | null, price: number | null, notes: string, claimed: boolean, buyingByMe: boolean }`
- `GET /api/groups/:id/shared-cards` wishlist item shape:
  `{ id: string, title: string, link: string | null, price: number | null, notes: string, claimed: boolean, buyingByMe: boolean }`
- `POST /api/groups/:id/claims` body `{ itemId: string }`:
  - Allowed if `myGiftee(c, itemId)` OR `canSeeSharedItem(c, itemId)` (where `w.group_id = ?`, `w.user_id <> caller`, `m.restricted = 0`, and `(g.open_cards = 1 OR m.card_share = 'group' OR (m.card_share = 'projects' AND shared project))`).
  - `201 { ok: true }` on new claim; `200 { ok: true }` if already claimed by caller; `409 already_claimed` (`"Someone else is already gifting this"`) if claimed by another user; `404 not_found` otherwise.
- `DELETE /api/groups/:id/claims/:itemId`:
  - Deletes `FROM claims WHERE item_id = ? AND santa_id = ? AND item_id IN (SELECT id FROM wishlist_items WHERE group_id = ?)`, returns `204`.

- [ ] **Step 1: Write failing tests in `test/shared-claims.test.ts`**
  Cover:
  1. Viewing shared cards (`group`, `projects`, `open_cards`) returns `claimed: false, buyingByMe: false` initially; claiming via `POST /claims` works before draw, sets `buyingByMe: true, claimed: true` for the claimer, `claimed: true, buyingByMe: false` for another viewer (with no claimer ID anywhere in the response), and leaves the owner's `/me` and `/wishlist` free of claim fields.
  2. Collision & unclaim ownership: second viewer claiming the same item gets `409 already_claimed` without overwriting the first claim; second viewer `DELETE /claims/:itemId` leaves the first claim intact; first viewer `DELETE /claims/:itemId` releases it.
  3. Access boundaries: claiming an item on a non-shared (`card_share = 'santa'`) member's wishlist returns `404 not_found`; dropping a shared project blocks new `POST /claims` (`404 not_found`); leaving the group clears the leaver's shared claim.
  4. Santa + Shared interplay: Santa claim on `/giftee` shows `claimed: true, buyingByMe: false` on `/shared-cards` for other members; Shared claim by a colleague shows `claimed: true, buyingByMe: false` on Santa's `/giftee` and returns `409 already_claimed` if Santa tries to claim it.
  5. First draw (`open -> drawn`) preserves pre-draw Shared claims; re-draw (`drawn -> drawn`) clears stale claims (`test/drawRoutes.test.ts` contract).
- [ ] **Step 2: Run `npx vitest run test/shared-claims.test.ts` and verify RED**
- [ ] **Step 3: Implement backend changes in `worker/drawRoutes.ts` and `worker/groups.ts`**
  - In `worker/drawRoutes.ts`:
    - Line 52 (`POST /draw`): scope `DELETE FROM claims` with `AND EXISTS (SELECT 1 FROM groups WHERE id = ?1 AND draw_state = 'drawn')`.
    - `POST /giftee` (lines 77 & 93): select `c.item_id IS NOT NULL claimed` alongside `buyingByMe`, returning `claimed: !!w.claimed, buyingByMe: !!w.buyingByMe`.
    - `canSeeSharedItem(c, itemId)` + `canClaim(c, itemId)`: check `myGiftee` OR shared-card visibility (`w.group_id = ?1 AND w.user_id <> ?2 AND m.restricted = 0 AND (g.open_cards = 1 OR m.card_share = 'group' OR (m.card_share = 'projects' AND EXISTS (...)))`).
    - `POST /claims`: run `INSERT OR IGNORE`; if `changes === 0`, query `claims.santa_id` for `itemId` — return `200 { ok: true }` if `santa_id === caller`, else `409 already_claimed` (`"Someone else is already gifting this"`).
    - `DELETE /claims/:itemId`: constrain `DELETE` to items in `:id` and `santa_id = caller`.
  - In `worker/groups.ts`:
    - `GET /shared-cards` (lines 589 & 597): `LEFT JOIN claims c ON c.item_id = w.id`, selecting `c.item_id IS NOT NULL claimed` and `c.santa_id = ?3 buyingByMe` (binding `uid` as `?3`), returning `claimed: !!w.claimed, buyingByMe: !!w.buyingByMe` (stripping `user_id`), while NEVER returning `santa_id`.
- [ ] **Step 4: Update `docs/wiki/Privacy-rules.md`, `test/share.test.ts`, `test/privacy.test.ts`, and `test/drawRoutes.test.ts`**
  - Update `test/share.test.ts` lines 55 and 59-67 (`it("a claimed item shows claimed status anonymously without exposing who claimed it")`).
  - Update `test/privacy.test.ts` line 218 (`["buyingByMe", "claimed", "id", "link", "notes", "price", "title"]`).
  - Update `docs/wiki/Privacy-rules.md` rows for `Wishlist claims` and `Wishlist, about me, country, address, phone`.
- [ ] **Step 5: Run `npm run typecheck && npm test` and commit Task 1.**

---

### Task 2: Shared & Giftee UI, Copy, Accessibility & Browser Check

**Files:**
- Modify: `web/api.ts` (`SharedCard` wishlist item type gains `claimed: boolean; buyingByMe: boolean`)
- Modify: `web/pages/Shared.tsx` (render `"I'm gifting this"` / `"You're gifting this"` toggle and anonymous `"Being gifted"` badge + error handling)
- Modify: `web/pages/Giftee.tsx` (handle `!w.buyingByMe && w.claimed` with `"Already claimed"` status instead of `"I'm buying this"`, plus `409 already_claimed` refresh handling)

**Interfaces:**
- Consumes Task 1's `claimed: boolean` and `buyingByMe: boolean` on `SharedCard.wishlist[i]` and `Giftee` `Item`, plus `409 already_claimed` on `POST /api/groups/:id/claims`.

- [ ] **Step 1: Update `web/api.ts`**
  Add `claimed: boolean; buyingByMe: boolean` to `SharedCard["wishlist"][number]`.
- [ ] **Step 2: Update `web/pages/Shared.tsx`**
  - Pass an item-claim callback (or update local `list` state on `Shared` + pass `onClaim(personId, item)` into `Person`) so clicking `"I'm gifting this"` / `"You're gifting this"` calls `POST /api/groups/:id/claims` or `DELETE /api/groups/:id/claims/:itemId` and updates `claimed` / `buyingByMe` immediately.
  - On `409` (`already_claimed`), show a clear inline alert (`role="alert"`) inside the dialog (`"Someone else just marked this item as claimed."`) and update that item (or reload `/shared-cards`) so the UI reflects `"Being gifted"`.
  - Per wishlist item in `Person` (add `flex-wrap` on the `<li>` so price + action button/badge wrap cleanly on 320px screens):
    - When `w.buyingByMe`: show toggle `Button` `"You're gifting this"` with the existing pressed mint ring (`aria-pressed={true}`, `aria-label={`I'm gifting ${w.title}`}`).
    - When `!w.buyingByMe && w.claimed`: show `<Badge variant="mint">Being gifted</Badge>` (accessible, no claimer name/identity, no button to steal it).
    - When `!w.claimed`: show `Button` `"I'm gifting this"` (`variant="secondary"`, `size="sm"`, `aria-pressed={false}`, `aria-label={`I'm gifting ${w.title}`}`).
  - Add a short privacy note above the wishlist (`className="small"`): `"${p.name} can't see what is marked here."`
  - Reset any claim error when closing/reopening the dialog.
- [ ] **Step 3: Update `web/pages/Giftee.tsx`**
  - Add `claimed: boolean` to `Item`.
  - In `claim(w)`: if `POST /claims` fails with `ApiError` `code === "already_claimed"`, show `"Someone else is already gifting this item."` in `claimErr` and refresh `load()` (or update the item to `claimed: true, buyingByMe: false`).
  - In the wishlist item row: if `!w.buyingByMe && w.claimed`, render `<Badge variant="mint">Being gifted</Badge>` instead of `"I'm buying this"` so the Santa doesn't buy a duplicate or get a failing button.
- [ ] **Step 4: Run `npm run typecheck`, `npm test`, and `npm run build` and verify in headless Chromium**
  - Test against local `wrangler dev --var DEV_LOGIN:1` with scratch D1:
    1. Member A shares card with wishlist items; Member B opens **Shared**, sees `"I'm gifting this"`, clicks it -> button updates to `"You're gifting this"`, persists across reload.
    2. Member C opens **Shared** for Member A -> sees `"Being gifted"` badge (cannot claim, no claimer name shown).
    3. Member A opens **My card** -> wishlist shows no claim status.
    4. Drawn group: Santa claims item on **My giftee** -> colleague on **Shared** sees `"Being gifted"`; colleague claims another item on **Shared** -> Santa on **My giftee** sees `"Being gifted"`.
    5. Verify `320px` and `1280px` in light & dark mode: zero horizontal overflow (`scrollWidth <= innerWidth`), clean wrapping of long item titles + button/badge, accessible touch targets (`>= 44px`).
- [ ] **Step 5: Commit Task 2 cleanly.**
