# Admin Mode and Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give admins a Member | Admin switch and a sectioned admin dashboard with a privacy-safe members table, and make the group tabs look like real tabs.

**Architecture:** Two new admin-only endpoints in `worker/groups.ts`. In the web app, a new route `/g/:id/admin/:section?` renders `Group` in admin mode, and today's `web/pages/Admin.tsx` is split into section components under `web/pages/admin/`.

**Tech Stack:** Hono + D1 (vitest with `@cloudflare/vitest-plugin`); React 19, react-router, Tailwind v4.

**Spec:** `docs/superpowers/specs/2026-12-09-admin-dashboard-design.md`

## Global Constraints

- The members list never includes sat-out, never-pair, keep-secret, card share, card content, sent/received state, or any Santa/giftee id.
- `opened` is `null` for everyone when `draw_state = 'open'`, or when `isOverdue(reveal_at, null, now)`, or when `sittingOut > 0 && joined - sittingOut - opened < 3`. Otherwise it is a boolean. These are the same rules as `GET /api/groups/:id/board` in `worker/gifts.ts`, so reuse that logic rather than copy it.
- Remove: admin only; `draw_state` must be `'open'` (else 409 `group_locked`, "Members can only be removed before the draw."); the target must be a `member` (an admin target gives 409 `is_admin`, "Admins can't be removed. They can step down first."); the target can't be the caller (400 `invalid_input`, "Use Leave group to leave."); an unknown target gives 404.
- Member tabs no longer include `admin`. The switch shows only when `group.role === "admin"`.
- Admin section keys, exactly: `overview`, `members`, `settings`, `moderation`, `admins`. Labels: Overview, Members, Settings, Moderation, Admins.
- Every colour through tokens. Focus-visible on every control. 44px minimum targets. Works at 375, 768 and 1280 in light and dark, with no horizontal page overflow (the tab strip itself may scroll).
- Never edit the inline script in `web/index.html`.
- Commits use the repo's configured git identity. Never add `Co-authored-by: Claude`, "Generated with Claude Code", a Claude-Session line, or any AI attribution.

## Review Focus

1. A member, not an admin, opening `/g/:id/admin/...` sees the same "admins only" handling as today's Admin tab, not a broken page. Pinned in Task 2.
2. A sitter is indistinguishable from a non-opener in the members list after the draw. Pinned in Task 1.
3. Removing a member who is in someone's never-pair list, or who claimed a wishlist item, leaves no orphan rows. Pinned in Task 1.
4. An old link to `/g/:id/admin` (the former tab URL) still lands on the Overview. Covered by the route design in Task 2.
5. Two admins removing the same member at once: the second gets 404, not a 500. Pinned in Task 1.

---

### Task 1: Server: admin members list and remove member

**Files:**
- Modify: `worker/groups.ts` (near the members and leave routes, ~lines 185-240), and `worker/gifts.ts` (extract the board's name-hiding rule into an exported helper)
- Test: `test/admin-members.test.ts` (new)
- Docs: `docs/wiki/Privacy-rules.md`, adding one table row: "Admin members list | Admins: name, role, joined date, card progress (count of filled parts), opened match under the board's hiding rules. Never sit-out, never-pair, keep-secret, card content or gift state"

**Interfaces:**
- Produces:
  - `GET /api/groups/:id/admin/members` returns `Array<{ id: string; name: string; role: "admin" | "member"; joinedAt: string; cardParts: number; opened: boolean | null }>`, ordered by name.
  - `DELETE /api/groups/:id/members/:userId` returns `{ ok: true }`.
  - A helper in `worker/gifts.ts`: `export async function namesHidden(DB: D1Database, gid: string, now: Date): Promise<boolean>`. It is true when the reveal window is open, or sitters exist and fewer than 3 players still wait. The board must use it too, with unchanged behaviour.

- [ ] **Step 1: Write the failing tests in `test/admin-members.test.ts`** (setup style as in `test/reveal.test.ts`)

- `non-admins get 403` on both endpoints.
- `lists members with safe fields only`: response keys are exactly `id, name, role, joinedAt, cardParts, opened`. No `satOut`, `sat_out`, `neverPair`, `keepSecret` or `address` appear anywhere in `JSON.stringify(body)`.
- `cardParts counts filled parts`: a member who PUTs `/me` with one project, a card `about`, and an address, and adds one wishlist item, has `cardParts === 4`. A fresh member has `0`.
- `opened is null before the draw`.
- `after the draw, a sitter looks like a non-opener`: 6 members, one sits out, draw, then two players POST `/giftee`. The opened players are `true`. The sitter and the other non-openers are `false`, with no distinguishing field.
- `opened is null when the board would hide names`: the same setup, but with `deps.now` inside the reveal window, gives every `opened === null`.
- `admin removes a member before the draw`: 200. The member is gone from `/members`. Their `never_pair` rows (as `user_id` and as `other_id`), their wishlist items and their card rows are all gone (check with `env.DB` counts).
- `remove refuses`: after the draw, 409 `group_locked`; an admin target, 409 `is_admin`; self, 400; an unknown id, 404; removing the same member twice gives 404 on the second call.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run test/admin-members.test.ts`
Expected: FAIL (404 routes)

- [ ] **Step 3: Implement**

- Move the board's hide rule into `namesHidden` and use it in the board.
- The members query is one SELECT over `group_members` joined to `users`. `cardParts` is the sum of four `EXISTS` and non-empty checks: `member_projects`, `wishlist_items`, `member_cards` about/allergies/please_no non-empty, and `member_cards.address` non-empty. `opened` is `opened_match_at IS NOT NULL`, mapped to `null` per the rule.
- Remove uses one guarded `DELETE … WHERE role = 'member' AND (SELECT draw_state …) = 'open'` inside a batch, after explicitly deleting `never_pair` rows where `other_id` is the target (other rows cascade). Pre-check to return the right error codes.

- [ ] **Step 4: Run the full suite**

Run: `npx vitest run`
Expected: all pass (213 existing plus the new ones; the board tests are unchanged).

- [ ] **Step 5: Commit**

`git commit -m "feat: admin members list and remove member before the draw"`

---

### Task 2: Web: real tabs, Member | Admin switch, admin shell and sections

**Files:**
- Modify: `web/main.tsx` (add the route `{ path: "/g/:id/admin/:section?", element: <Group /> }` before `/g/:id/:tab?`), `web/pages/Group.tsx` (admin mode: switch, section menu, render the section; drop `admin` from `tabsFor`), `web/styles.css` (`.tabbar` restyle, `.modeswitch`, `.adminnav`)
- Create: `web/pages/admin/Overview.tsx`, `web/pages/admin/Settings.tsx`, `web/pages/admin/Moderation.tsx`, `web/pages/admin/Admins.tsx`
- Delete or slim: `web/pages/Admin.tsx`. Move its pieces into the files above unchanged in behaviour. Keep `export const SELECT` reachable (MyCard imports it; move it to `web/lib/utils.ts` and update both imports).

**Interfaces:**
- Consumes: the existing `/board`, `/admin/reports`, `/draw`, `/reveal`, `/admins`, `/poll` and PATCH group endpoints.
- Produces: `export type AdminSection = "overview" | "members" | "settings" | "moderation" | "admins"`. Each section component takes `TabProps` (`{ group, reload }`). Task 3 adds `web/pages/admin/Members.tsx` with `export function Members({ group, reload }: TabProps)`, and Group renders it for `members`.

- [ ] **Step 1: Tabs restyle**

- `.tabbar` becomes a flex row, `overflow-x: auto`, `scrollbar-width: none`, with a bottom border in `--color-rule`.
- Links: transparent background, muted text, padding block 12px, min-height 44px.
- `[aria-current="page"]`: ink text, with an `inset 0 -3px 0 var(--color-ink)` underline.
- Hover: ink text.
- Delete the old grid and `:has()` column rules and the dark.css pill backgrounds for `.tabbar`.

- [ ] **Step 2: Switch and routing**

`Group` reads `section` from the params when on the admin route. For admins it renders `<nav className="modeswitch" aria-label="View">` with two links, Member and Admin, with `aria-current` on the active one. These are pill-segment styling on the existing `--color-paper-3` track.

- In admin mode, it renders the admin section menu with `.adminnav`: a vertical rail at `d:`, and the `.tabbar` style below it, using links to `/g/:id/admin/<key>`.
- A non-admin on an admin URL gets the same "admins only" message the old Admin tab showed. Reuse its copy.
- An unknown section falls back to `overview`.

- [ ] **Step 3: Sections**

Move today's Admin content:
- Overview gets the header, invite code, draw, board tiles and reveal. Add the next-step line from the spec, and a Share on WhatsApp button for the invite: `https://wa.me/?text=` plus the text the existing copy-invite uses.
- Settings gets the existing Settings form, BudgetPoll and the ThemePicker. Hint & Guess becomes a switch using the existing `.sw` markup (`role="switch"`).
- Moderation gets reported messages and the backup list, each with an empty state.
- Admins gets the existing Admins component.

- [ ] **Step 4: Verify**

Run: `npx tsc --noEmit -p web && npm run build && npx vitest run`
Expected: clean, with every test passing. The controller does the browser check.

- [ ] **Step 5: Commit**

`git commit -m "feat(web): real tabs, member/admin switch and sectioned admin dashboard"`

---

### Task 3: Web: Members section

**Files:**
- Create: `web/pages/admin/Members.tsx`
- Modify: `web/pages/Group.tsx` (render Members for `members`), `web/styles.css` (`.mtable`, only if Tailwind classes don't cover it)

**Interfaces:**
- Consumes:
  - Task 1's `GET /api/groups/:id/admin/members` and `DELETE /api/groups/:id/members/:userId`;
  - the existing `POST /api/groups/:id/admins { userId }`;
  - `AdminSection` and `TabProps` from Task 2.

- [ ] **Step 1: Build `Members({ group, reload }: TabProps)`**

- **Toolbar:** a labelled search input ("Search members"), and filter chips All, Not opened and Card not started, using the existing ToggleGroup `type="single"`.
- **Table:** a real `<table>` with columns Name, Role, Joined, Card, Opened, Actions.
  - Below 768px each row becomes a stacked card. Use CSS, not a second markup tree.
  - Name shows "(you)" for `me`.
  - Joined uses `toLocaleDateString("en-IN", { day: "numeric", month: "short" })`.
  - Card shows "N of 4".
  - Opened shows Yes, "Not yet", or "—" for null, with a visually hidden explanation on "—": "Hidden to keep Santas private".
- **Actions per row:**
  - Remind (a `wa.me` link, the same text as the old not-opened reminder), shown unless `opened === true`.
  - Make admin, for members.
  - Remove, for members other than me while `group.drawState === "open"`, behind a confirm box with "Remove <name>? Their card and wishlist are deleted. They can rejoin with the invite code." and buttons "Yes, remove" and "Not yet".
  - On success, reload the list and call `reload()`. On error, show the server message inline.
- **Empty filter result:** "Nobody matches."
- **Load failure:** reuse `loadTrouble`.

- [ ] **Step 2: Verify**

Run: `npx tsc --noEmit -p web && npm run build`
Expected: clean.

- [ ] **Step 3: Commit**

`git commit -m "feat(web): admin members table with search, filters and row actions"`
