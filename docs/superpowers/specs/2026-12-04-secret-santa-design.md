# Secret Santa — Design

Date: 2026-12-04. Status: draft for owner approval.

Background research (read for evidence, not required to build):
- `docs/research/final-feature-list.md` — merged, ranked feature list
- `docs/research/decisions.md` — every owner decision, dated
- `docs/research/secret-santa-user-needs-and-hint-game.md` §1 — detailed Hint & Guess design
- `docs/research/secret-santa-product-research.md` §5 — technical and legal notes

Labels: **[owner]** = decided by the owner. **[call]** = designer's call; the builder may change it if it doesn't alter what users see. **[builder]** = left to the builder.

---

## 1. Intent

An open-source (MIT), ad-free gift-exchange web app for office teams, India first.

Why it exists:
1. The owner's own team needs it for its draw on **Dec 15, 2026** [owner].
2. It launches publicly on **Dec 14, 2026** [owner] to reach this season's office exchanges.
3. It fixes what users complain about most in existing apps: people left without a gift, ads and affiliate spam, organizers who can see every pair, and gifts from strangers who know nothing about you.

What makes it different, in order:
1. **Hint & Guess** — the Santa drops hints, the giftee guesses from the member list, the server answers. No competitor has this.
2. **Matched with people you've worked with** — members list their projects; the draw pairs project-mates whenever it can, so Santas know their giftee [owner].
3. **Nobody left out** — gift status on both sides, and missing gifts get flagged to the admin without unmasking anyone.
4. **No ads, no affiliate links, no promo messages. Ever.**
5. **The organizer can't see pairs** — enforced by the server, verifiable because the code is open.

## 2. Goals, non-goals, anti-goals

**Goals**
- Public launch Dec 14; owner's team draws Dec 15 without problems.
- Runs on Cloudflare's free plan where possible (see constraint C2).
- Works well on phones: most people open the invite link from WhatsApp.
- Self-hosting is "fork, set secrets, deploy".

**Non-goals (this season)**
- Native mobile apps. Web only.
- Email-link sign-in, push notifications, email notifications.
- Chris Mom multi-day mode [owner], White Elephant, AI gift ideas, Slack/Teams bot, link previews.
- Members without an account (kids, elders).
- Custom domain.

**Anti-goals — failure even if it technically works**
- Anyone learns who a Santa is before the reveal, other than: the Santa, and a giftee who guessed correctly. This includes the admin, through any screen, API response, timing or count.
- Anyone is left without a gift and nobody notices.
- Any ad, affiliate tag or promo message appears.
- The game publicly embarrasses people (forced public guessing, forced reveal).

## 3. Constraints

- **C1. Dates:** feature freeze Dec 13, launch Dec 14, owner's draw Dec 15 [owner].
- **C2. CPU:** Workers Free allows 10 ms CPU per request. **Benchmark a 100-member draw on day one; if it doesn't fit, switch to Workers Paid ($5/month)** [owner: approved]. Don't spend launch days optimising.
- **C3. Domain:** `secret-santa.<account>.workers.dev` [owner]. OAuth redirect URIs register against it.
- **C4. Group size:** max 100 members [owner]. Draw minimum 4 [call: with 3, everyone can deduce the pairs].
- **C5. Legal:** hosted app is 18+. Privacy notice, account deletion, address purge after the exchange (India DPDP Rules 2025; GDPR once EU users arrive).
- **C6. Abuse:** 6-character join codes can be brute-forced. Rate-limit the join endpoint.

## 4. Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | Spec's stack: Worker + Neon Postgres + Firebase Auth | Already designed; Postgres transactions are convenient. But Firebase needs a `/__/auth` proxy for mobile sign-in, a billing card for email links (5/day on the free plan), and three services complicate self-hosting. |
| **B** | **Cloudflare only: Worker + D1 + OAuth in the Worker** | **Chosen [owner].** One vendor, one deploy, simplest self-host, no Firebase workarounds. Costs: ~1 day writing sign-in code carefully; no email-link sign-in at launch. |
| C | Supabase for DB, auth and realtime; Worker serves pages | Sign-in and realtime come ready-made, but adds a vendor and free projects pause when idle. The game doesn't need realtime. |

## 5. Architecture

- **One Cloudflare Worker** serves the frontend (static assets) and the API [owner, approach B].
- **Frontend:** React + Vite + Tailwind + React Router [call, from spec]. Phone and desktop are both first-class: phone layout at 375 px, a real desktop layout (columns, side panels) from 900 px, content capped at 1120 px [owner, 2026-12-04].
- **API:** Hono on the Worker [call, from spec].
- **Database:** Cloudflare D1 with plain SQL migrations (`wrangler d1 migrations`), no ORM [call: fewer dependencies; migrations double as the test schema]. D1 has no long interactive transactions; use `batch()` for multi-statement writes and unique indexes for anything that must not collide [builder: confirm pattern against D1 docs].
- **Sign-in:** **Google only at launch** — the owner's team uses personal Gmail accounts [owner]. Microsoft sign-in is post-launch [call: avoids company IT approval delays]. The owner registers the Google OAuth app under their own account and publishes it to production (test mode caps users and expires sign-ins after 7 days). OAuth authorization code + PKCE handled in the Worker; a sessions table in D1; httpOnly, Secure, SameSite=Lax session cookie [call]. Written directly with `fetch` following the PKCE reference example [call: Arctic's current docs repo marks its client functions deprecated and points to this pattern instead].
- **Scheduled work:** one Cron Trigger (e.g. hourly) for automatic reveal, the daily hint release, overdue-gift flags and data purge [call].
- **Notifications:** none sent by the server. Admin nudges are prefilled WhatsApp (`wa.me/?text=`) or `mailto:` links sent from the admin's own phone [call].
- **Rate limiting:** Cloudflare rate-limit rule on the join endpoint; per-user limits on message sending enforced by the caps [call].

## 6. Users and roles

- **Member:** signed-in person in a group.
- **Admin:** the group's creator, plus co-admins: any admin can make a member a co-admin, up to 3 admins in all `[owner, 2026-12-08]`. Same as a member, plus: group settings, run draw, hide messages, end a thread, see counts and flags. **Never sees pairs or Santa identities** [owner].
- A person can be in many groups.

## 6a. Screens and look [owner, 2026-12-04]

Picked from the prototypes on branch `prototype/ui-screens` (`web/prototype/`, one layout per screen). The prototypes are the reference for layout and states; the build reuses their structure, not their code.

- **Look:** Hum theme: cream grained paper, card-stock controls that press down, blue-black ink, Chillax. Pear = the one primary action, blue = links and focus, coral = the one loud moment, mint = done.
- **Signature:** the gift tag, a hole-punched card on a kraft string. Each screen's hero object is a tag: the invite, the group, your card preview, your giftee, the guess counter, the draw certificate, the reveal (coral).
- **Phone and desktop:** phone layout at 375 px; from 900 px each screen has its own column layout, content capped at 1120 px.

| Screen | Layout |
|---|---|
| Landing and sign-in | Gift tag that flips to the terms |
| My groups | Two doors: start a group, or enter a code; your groups as tags |
| Join | One question per screen |
| My card | Checklist with progress, live "What my Santa sees" tag |
| My giftee | Tabs with a countdown; single "Mark as sent" |
| Hint & Guess | Chat bubbles, history first, composer last |
| Admin | Status board: count tiles, then lists |
| Reveal | Sealed envelope that you open; your Santa's tag comes out |

## 7. Core flows

### 7.1 Create and join
1. Sign in with Google.
2. Create a group: name, budget band in ₹ (min–max), house rules (free text), exchange date, game on/off. Creator becomes admin.
3. Share the invite link (WhatsApp share button, copy link) or the 6-character code [owner: link is primary, WhatsApp is one channel].
4. Joiner signs in, lands in the group, and fills in:
   - **Projects**: pick from the group's project list (dropdown), or type a new one, which adds it to the list for everyone [owner]. Multiple allowed. Optional.
   - **Card**: wishlist (free text, optional link, price), About me (sizes, likes), allergies and "please no" list, optional shipping address.
   - **Never pair with** (private, both directions).
   - **Sit this one out** toggle (private) — stays in the group, excluded from the draw.
5. Group locks to new members once the draw runs.

### 7.2 Draw
Admin presses "Run draw". Hard rules, in order:
1. No one draws themselves.
2. No "never pair" pair, either direction.
3. No mutual pairs (A→B and B→A).
4. Only members who haven't sat out.
5. At least 4 participants.

Objective (**strong project matching** [owner]): among valid assignments, **maximize the number of Santa–giftee pairs that share at least one project**. **Only projects with 5+ participating members count for matching** [PENDING OWNER — default chosen: in a 3-person project chain, A gives to B, B can't give back, so A knows C is their Santa without guessing; 4 narrows it to 2]. Smaller projects match across the group. Members with no projects are matched with anyone. Use crypto randomness; ties broken randomly so results aren't predictable [call].

Method [builder]: e.g. randomized backtracking that tries same-project candidates first, run several attempts within the CPU budget, keep the best score. Must return "impossible" with a reason when hard rules can't be met.

After the draw:
- Every member sees a **draw certificate**: "12 people, 12 Santas, verified" — no names.
- Draw is re-runnable until **any** member opens their match; then it locks [call].
- "I'd love a gift from" preference is **removed** (it points at the Santa).

### 7.3 Giftee card (Santa's view)
Wishlist, About me, allergies and "please no" shown in red before "mark bought", budget band and house rules, the address (visible only to this Santa), and the "don't open until" date. Santa can mark wishlist items "I'm buying this" as a private note; the giftee never sees it, and since each giftee has exactly one Santa there is nothing to collide with [owner, 2026-12-04].

### 7.4 Gift status (two-sided)
Gift track per pair: `not_sent → sent → received → confirmed`, plus `overdue`.
- Santa marks **sent** (shown a shipping-anonymity checklist: no name on the gift note, turn off the name on Amazon/Flipkart gift messages, return address) and may attach **one hint**.
- Giftee taps **I got it**, optionally says what it was and writes a text thank-you to the Santa. Giftee can do this before the Santa marks sent.
- **confirmed** when both sides agree.
- **overdue**: no "received" 2 days before the exchange date [call]. The Santa gets an in-app warning. If still missing on the exchange date and the giftee opts in, the admin sees "Priya needs a backup gift" and arranges one [owner]. The admin never learns who the Santa was.

### 7.5 Hint & Guess thread
One thread per Santa–giftee pair. It replaces open anonymous chat [owner].
- Available only in groups of **6+ participants** with the game on [owner]. Individuals can turn it off for themselves [call].
- **Santa:** up to **10 messages** (hints and answers) [owner].
- **Giftee:** up to **10 messages** (questions and guesses) [owner].
- **Guesses** are picked from the member list (whole group shown), never typed [call]. Max guesses = `max(1, min(10, floor(c/2)))`, counted inside the giftee's 10 messages, where **c = number of the giftee's project-mates** (excluding themselves); if they have no project-mates, c = all other participants [owner: formula; call: project-mates as c].
- Each guess is answered **instantly and privately** [owner]: "Yes!" or "Not them."
- **Correct guess:** giftee sees the Santa's name; Santa sees "Your giftee found you." Nobody else learns anything.
- **Out of guesses:** nothing is revealed. The game never outs a Santa [owner].
- **All messages are delivered instantly** [call: a daily batch would leave only a few question-and-answer rounds between the Dec 15 draw and the exchange]. Hints are text only, length-capped (e.g. 280 characters), no links or images.
- **Moderation:** report and mute on every message. Admin can hide a reported message or end a thread, **without seeing who wrote it** [owner: never unmask].
- **Leaderboard** after the reveal only, opt-in: "fastest detective", "best-kept secret" [call].

### 7.6 Status board (admin)
Counts only, never names tied to pairs: joined, sitting out, opened match, sent, received, confirmed, overdue. Admin can see who hasn't **joined** or **opened their match** (that isn't pair information) and send a WhatsApp/mailto nudge [call].

### 7.7 Reveal
At 9:00 on the exchange date in the group's time zone (default IST) via cron, or earlier when the admin presses Reveal, every member sees **their own Santa only** (mode `private`, the default). In mode `party` every member sees all pairs after the reveal, unless any Santa chose "keep me secret" or a pair has no Santa, in which case everyone falls back to private; in mode `none` only a correct guess shows a Santa. Before the reveal nobody — including the admin — sees any pair beyond their own. See the [reveal modes design](2026-12-08-reveal-modes-design.md) `[advisor, 2026-12-08]`. The leaderboard shows only names that opted in.

### 7.8 Account and data
- Delete my account: allowed at any time; removes the person from all groups. If they were a Santa in a drawn, unrevealed group, their giftee's missing-gift flag is flagged without needing the giftee's opt-in, but the flag reaches the admin only at the normal overdue time (the 48h window before reveal), so the admin can't tie it to the deletion ("Priya needs a backup gift") `[owner, 2026-12-08]`. Full repair flow is post-launch [call].
- Addresses purged 30 days after reveal; all group data 60 days after reveal [call: default, owner hasn't decided].
- Privacy notice and 18+ confirmation at first sign-in.

## 8. Privacy rules (server-enforced)

Every API response is built per viewer. Never send a field and hide it in the UI.

| Data | Who can read it |
|---|---|
| Who drew whom | Nobody until reveal, except: the Santa sees their own giftee; a giftee who guessed correctly sees their own Santa. After reveal: each giftee their own Santa (unless that Santa keeps secret or has left, or mode `none`); in `party` mode every member sees all pairs only when no Santa keeps secret. The admin learns nothing before reveal |
| Wishlist, About me, allergies | The member, their Santa [call: About me is Santa-only, not the whole group] |
| Address | The member and their Santa only |
| Claims on a wishlist | The Santa who claimed; never the wishlist owner |
| Never-pair list, sit-out choice | The member only |
| Projects | Whole group (they're the matching basis) |
| Thread messages | The two people in the pair. Admin sees only a reported message's text, never its author |
| Guesses and their results | The guesser (and the Santa, only for a correct guess) |
| Status board | Admin: counts plus who hasn't joined/opened |
| Missing-gift flag | Admin, only with the giftee's opt-in, naming the giftee only |

## 9. Data model (sketch)

[builder: exact columns]
- `users`, `sessions`
- `groups` (budget band, house rules, exchange date, game on, draw state, revealed_at)
- `group_members` (role, sat_out, opened_match_at)
- `projects` (group_id, name, unique per group, case-insensitive), `member_projects`
- `member_cards` (about, allergies, please_no, address), `wishlist_items`, `claims` (unique per item)
- `never_pair`
- `assignments` (group, santa, giftee, gift_state, hint_on_send, received_note, guesses_used, guessed_correct_at)
- `messages` (assignment_id, sender_role, kind: hint/question/answer/guess, guess_member_id, hidden, reported, release_at)

Caps (10 messages, guess limit) are enforced on insert by counting in the same `batch()` or with a check-and-insert guarded by a unique sequence number [builder].

## 10. Release scope

**Must ship by Dec 14** — everything in §7 except where marked post-launch.

**Cut order if time runs short** [call]:
1. Shipping-anonymity checklist
2. Draw certificate
3. Leaderboard

**Post-launch (Dec 16–31)**: email notifications, drop-out and late-join repair, anonymous budget poll, reveal modes, no repeat of last year's pairs, thank-you photos, accessibility pass beyond basics, themes.

**Timeline** [call]:

| Dates | Work |
|---|---|
| Dec 4–6 | Skeleton, D1 schema, sign-in, groups, invite link, projects, draw + CPU benchmark |
| Dec 7–9 | Giftee card, budget and rules, sit-out, status board, privacy tests |
| Dec 10–12 | Hint & Guess, gift status, reveal, nudges, privacy notice, account deletion |
| Dec 13 | Freeze, test with a few colleagues, fixes |
| Dec 14 | Public launch |
| Dec 15 | Owner's team draw |

## 11. Testing

- **Draw:** property tests over random groups up to 100 members — every participant gives and receives once, no self/never-pair/mutual pairs, project-match count is at least as good as a naive baseline, "impossible" returned correctly. CPU benchmark at 100 members.
- **Privacy:** one test per row of §8, calling the API as each role and asserting forbidden fields are absent.
- **Caps:** 11th message and over-limit guess rejected, including concurrent sends.

## 12. Left to the builder

- OAuth library, session format and expiry.
- Exact schema, indexes, migrations.
- Draw algorithm internals, within §7.2's rules and C2's budget.
- Visual polish beyond §6a (light theme first).
- Test harness setup for D1.
- Repo layout.
