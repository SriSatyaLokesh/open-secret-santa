# Admin mode and dashboard: design

Date: 2026-12-09. Status: approved by the owner ("approved").

## Intent

The owner reported that the group tabs don't look like tabs, that admins need a proper way to switch into admin work, and that the admin page needs a real dashboard: good UI, options, toggles, tools, and a view of each person. Today, Admin is one pill-shaped tab holding a long single page. The owner wants it shipped as one issue, one PR and one deploy.

## Goals

1. **Real tabs.** `.tabbar` becomes a tab strip:
   - one line of text tabs on a bottom rule;
   - the current tab has a 3px ink underline and ink text, the others are muted;
   - on narrow screens the strip scrolls horizontally instead of wrapping into a grid;
   - links keep `aria-current="page"`.
2. **Admin switch.** For admins only, a two-option segmented switch, **Member | Admin**, sits above the tabs.
   - **Member** goes to `/g/:id`.
   - **Admin** goes to `/g/:id/admin`.
   - In admin mode the member tabs are replaced by the admin section menu. Members never see the switch, and the Admin tab is removed from the member tabs.
3. **Admin sections** at `/g/:id/admin/:section?`:
   - `overview` (default):
     - stat tiles: joined, opened, sent, received, confirmed, overdue;
     - a "next step" line (open with fewer than 4 playing: "N more people needed to draw"; open with enough: "Ready to draw"; drawn: "Waiting for everyone to open their match"; locked: "Gifts are on their way"; revealed: "Revealed");
     - draw and reveal controls;
     - the invite code with Copy invite link and Share on WhatsApp.
   - `members`: the table below.
   - `settings`: group settings, the budget poll and the theme. Hint & Guess becomes a switch (`role="switch"`, existing `.sw` style).
   - `moderation`: reported messages and Needs a backup gift.
   - `admins`: the existing co-admins section.
   - On desktop (`d:` breakpoint) the section menu is a left rail. On phones it is the same tab strip as goal 1.
4. **Members table.** One row per member:
   - **Columns:** name (and "You"), role (Admin or Member), joined date, card progress "N of 4", and opened match (Yes, Not yet, or "—").
     - Opened shows "—" before the draw, and whenever the board would hide names (the reveal window is open, or too few players are still waiting).
   - **Row actions:**
     - Remind on WhatsApp: a prefilled `wa.me` link, the same text as today's not-opened reminder.
     - Make admin: the existing endpoint.
     - Remove: only while the draw is open, never for yourself or another admin, behind a confirm step.
   - **Search and filter:** a search box filters by name, and the filter chips are All, Not opened and Card not started.
5. **Server:**
   - `GET /api/groups/:id/admin/members` (admins only).
   - `DELETE /api/groups/:id/members/:userId` (admins only, draw open, target is a member and not the caller).

## Privacy (binding)

- **Sitting out:** sit-out is "only the member", and the landing page promises that the organiser can't see who sat out. The members list never includes sat-out, never-pair, keep-secret, card share, or any card content.
- **Opened:** follows the board's rule exactly. It is `null` for everyone when `draw_state = 'open'`, when the reveal window is open (`isOverdue(reveal_at, null, now)`), or when sitters exist and fewer than 3 players still wait. Otherwise it is a boolean. Sitters are never opened, so a sitter shows "Not yet" like anyone who hasn't opened. They stay hidden among non-openers.
- **No pair data:** no sent or received gift state, and no giftee or Santa.
- **Card progress:** a count of 0 to 4 over projects, wishlist, about, and address. Each part is filled or not; no content. Ruling: a yes/no on whether a part is filled isn't card content. The privacy table still gets a row for it.

## Non-goals

Sent or received by name, CSV export, email, bulk actions, editing another member's card.

## Approaches

- **A, picked:** admin mode as routes under the existing group page. It reuses `Group`, the theme hook, the top bar, and today's `Admin` pieces split into section components.
- B: a separate admin app shell. Rejected: it would duplicate the top bar, data loading and theming.
- C: restyle the single long admin page only. Rejected: the owner asked for a switch and a dashboard.

## Left to the builder

The exact icon choice for the switch and the rail, the tile layout, and the empty states. The empty-state copy follows the house voice: short, plain, and saying what to do.
