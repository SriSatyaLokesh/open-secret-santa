# Secret Santa: Product Research

Research date: 2026-12-04. Input: "Secret Santa — Product Spec & Launch Plan" (rev 21, dated 2026-12-03).

**How to read this.** Every external claim has a source number like [12], and the full list is in section 9. Labels:

- **(sourced)**: taken from the page cited.
- **(inferred)**: my reasoning from sourced facts or from the spec. Not verified.
- **(spec)**: the user's own document says it.

Where a vendor page would not load (HTTP 403), I say so and lean on search-result snippets of that vendor's own help pages, or on third-party reviews. Those claims carry less weight and are marked as such.

---

## 1. Summary of the spec as written

**What it is (spec).** An open-source (MIT) Secret Santa / gift-exchange web app. A team can use the hosted version or self-host it on Cloudflare Workers with Neon Postgres and Firebase Auth. The authors run it in their own org first, with an internal draw on Dec 8. Public sign-ups open Dec 10, 2026, aimed at Indian office exchanges, and a launch push (Show HN, Product Hunt, Reddit) follows on Dec 11–13.

**Goals (spec).**
- Own org runs its draw before Dec 13.
- Costs nothing to run, staying within the free tiers of Cloudflare Workers, Neon and Firebase Auth.
- Self-hosting takes 10 minutes: fork, set 3 secrets, deploy.
- Polished UI that works on phones, with themes per team.

**Users (spec).** Office teams, with India as the main market (WhatsApp-first, ₹ budgets, Diwali and New Year use), plus self-hosters.

**User research the spec relies on (spec).** One Gemini pass on Dec 3 over app reviews, Reddit and competitor sites produced seven themes, each resting on 2–4 sources. The spec itself calls this "direction rather than proof." The seven themes:

| Theme | Change planned for launch |
|---|---|
| Sign-up walls and verification-code loops | Guest demo, plus one-click Google or Microsoft sign-in |
| Santas can't ask questions without giving themselves away | Two-way anonymous chat |
| Organizers can't see who is lagging | Status board with counts only, a nudge button and "received" confirmation |
| Teams share on WhatsApp | WhatsApp share button |
| Cheap gifts disappoint | Gift guidelines and a "please no" list |
| "Christmas-only" feel | Neutral wording, plus Diwali and New Year themes |
| Remote addresses | Private address shown only to the person's Santa |

**Flow (spec).**
1. Guest demo, with nothing saved.
2. Sign in with Google, Microsoft or an email link. There are no guest accounts.
3. Create or join a team using an invite link or a 6-character code. The creator becomes admin.
4. Fill in a card: a wishlist (title, link, price, notes, priority) and an About me (sizes, likes, "please no" list, optional address).
5. Set private draw preferences: *never pair* (hard rule, applies both ways), *I'd love to gift* (soft) and *I'd love a gift from* (soft).
6. The admin runs the draw.
7. Each person sees their giftee, chats anonymously and claims items. Anyone can claim from anyone's wishlist.
8. The admin's status board shows counts and a nudge button.
9. The admin reveals the pairs, and each giftee confirms they received a gift.

**Privacy model (spec).**
- The server never sends hidden fields to a browser that shouldn't see them.
- The admin cannot see pairs before the reveal, so the admin can play too.
- A wishlist owner never sees claim status.
- Draw preferences are visible to their owner only.
- The address is shown only to that person's Santa.

**Draw (spec).**
- Hard rules: no self-draw, no *never pair* in either direction, and no mutual pairs (A→B with B→A) when there are 3 or more members.
- Soft score: +2 for each preference that is met.
- Method: 300 randomized backtracking attempts, with a step cap that keeps it under about 100 ms.
- A team needs at least 3 members. The draw can be re-run until the reveal.
- Repairs: if someone drops out, their Santa takes over their giftee. A late joiner is spliced into an existing pair (A→new→B). If no repair is valid, the admin runs a full re-draw.

**Stack (spec).**
- One Cloudflare Worker serves the React, Vite, Tailwind and React Router frontend plus a Hono API.
- Neon Postgres with Drizzle.
- Firebase Auth, with ID tokens verified using `jose`. Auth is isolated in `worker/auth.ts`.
- Tests use Vitest with PGlite.
- 9 tables (the text says "seven"): users, teams, team_members, member_profiles, preferences, wishlist_items, claims, assignments, messages.
- About 26 endpoints.
- Seven themes, set through CSS variables.

**Backlog (spec).**
- White Elephant game
- Guess-your-Santa
- Link previews (Amazon.in, Flipkart, Myntra, Nykaa)
- No repeat of last year's pairs
- Auto-delete personal data after 60 days
- Slack and Teams bot
- AI gift ideas
- Scheduled reminders
- Join automatically by email domain

**Open questions in the spec.**
- Name and domain
- How the guest demo stores its data
- Whether gift guidelines are advisory or enforced
- Whether wishlist items can be edited after they're claimed
- Whether the admin can exclude a member from the draw while keeping them in the team

---

## 2. Competitor landscape

| Product | Core features | Pricing / money | Notable UX | Weaknesses / gaps |
|---|---|---|---|---|
| **Elfster** (web + iOS/Android) | Name draw for groups of 3 to 300+ [2][4]. Exclusions for couples, kids and last year's matches [2][4]. Wishlists that take pasted links, custom ideas, experiences and gift cards [4]. Mark-as-purchased [4]. Anonymous messages to your draw [2]. Reminders [3]. Budget at setup [3]. Invites by email or text [1]. "Office Gift Exchange" page [1]. "Wish It" Chrome extension [1]. | Free ("Free Forever") [3]. Affiliate commissions on shop links [1]. "Advertise With Us" [1]. The App Store lists "Contains advertising" [4]. | 4.9★ from about 337K ratings [4]. Sign in with Google, Facebook, Apple, or an email code [5]. | Uses email one-time codes [5], which matches the spec's "verification loop" theme (inferred). Monetized through ads and affiliate links [1][4]. The organizer can change pairings [2], so the organizer is not blind (inferred). One review complains about missing co-manager and purchase visibility [4]. No India or WhatsApp-specific features mentioned (inferred from [1][3]). |
| **DrawNames** (drawnames.com, drawnames.in, apps) | Draw with "no account needed" [6]. Exclusions for groups of 4 or more, hidden by default [7]. Previous year's matches excluded when you reuse a celebration [7]. Wishlists, including Amazon links [6][7]. Invites by email or WhatsApp [6]. ChatGPT plugin [7]. | Free ("And it's free!") [6]. The app has "No ads" [6]. | App rated 4.8★ from 312K ratings [6]. Has an Indian domain (.in) [6]. | **The organizer can see every match after the celebration date** [7]. Exclusions can only be changed while fewer than 4 members have drawn [7]. The main pages mention no anonymous chat, reminders or budget [6][7]. |
| **SecretSantaOrganizer.com** | "No account needed" [8]. Exclusions [8]. Wishlists where people tick items off to avoid duplicates [8]. A WhatsApp joining link [8]. Assignments sent by email [8]. Anonymous messages, according to one third-party review [15]. | Free: "completely and permanently free" [8]. Paid for by Amazon and bol.com affiliate links [8]. | It shares the bol.com affiliate with DrawNames, which suggests the same Dutch operator (inferred). | One review calls it "functional but suboptimal on mobile" [14]. |
| **Giftster** | Family wishlists. Secret Santa draw with organizer exclusions. Saves past draws so pairs don't repeat. Needs at least 3 approved members. | Free, no display ads, affiliate-funded. This comes from a third-party comparison [10]. No official pricing page was found. | Built around wishlists first. | Giftster's own site and help pages returned 403, so these claims come from search snippets of help.giftster.com [9] and are unverified. Looks family-focused rather than workplace-focused (inferred). |
| **Small app-store apps** (Swappi, "Draw Names – Secret Santa", Easy Secret Santa, "Secret Santa App: Gifts & Draw") | Anonymous gifter↔giftee chat, including photos in Swappi's case. Reveal mode. | Free with in-app purchases. Easy Secret Santa sells Premium to remove ads. "Secret Santa App" puts some features behind a subscription. | Native apps. | Features sit behind paywalls or ads. Mostly consumer-focused. These details come from App Store search snippets [11]. |
| **Smarter Secret Santa** (Microsoft marketplace) | A SharePoint web part that can be added as a Teams tab. | Free, with no license needed [12]. | Data stays in the company's own SharePoint lists [12]. | Only works for Microsoft 365 tenants (inferred). |
| **Open-source / self-host options** (jolicode/secret-santa, FoxUSA/GiftExchange, others) | jolicode is a bot for Slack, Discord and Webex [13]. FoxUSA can be self-hosted, enforces exclusions and is MIT-licensed [13]. | Free and OSS. | Developer tools. | None I found combines wishlists, chat, a status board and a modern mobile UI. That conclusion comes from search results only [13] and isn't exhaustive. |

**What this means for the spec's "what we already do that competitors don't" line.** The line claims four differentiators. Here is how each holds up:

- **Free exclusions: not unique.** DrawNames [7], Elfster [2][4], Giftster [9] and SecretSantaOrganizer [8] all offer exclusions for free.
- **Free-text wishes: not unique.** Elfster supports "custom ideas" [4].
- **Hidden claims: not unique.** Elfster [4] and SecretSantaOrganizer [8] both have mark-as-purchased or tick-off to prevent duplicates. Whether the owner is hidden from these varies.
- **Organizer can't see pairs: partly unique.** DrawNames shows the organizer every match after the date [7], and Elfster's organizer can change pairings [2].

The defensible differentiators are the following (inferred):
1. An organizer who is blind to pairs, enforced on the server.
2. Open source and self-hostable at zero cost.
3. No ads and no affiliate links. Every major competitor is ad- or affiliate-funded [1][4][8][10].
4. India-first: WhatsApp, ₹, Diwali and New Year, plus Indian retailers in link previews later.
5. A status board for the organizer, plus confirmation that each gift was received.
6. A shipping address shared privately with the Santa only.

Anonymous chat and exclusions are expected features ("table stakes"), not differentiators.

---

## 3. Gap analysis

### How the gaps were found

1. **Privacy walk.** I took each row of the spec's privacy table and asked what a member could *infer*, not only what the API returns.
2. **Lifecycle walk.** I traced a team through create, invite, draw, edit, drop-out, late join, reveal and archive. For each state change I checked whether an endpoint, a rule and a notification exist.
3. **Small-n math.** I ran the draw rules by hand for n = 3, 4 and 5.
4. **Stack-limits check.** I compared the spec's numbers (100 ms draw, email-link fallback, zero cost) with the vendors' published free-tier limits.
5. **Competitor diff.** I took features competitors ship, such as reminders and avoiding last year's pairs, and checked whether the spec covers them.
6. **Legal check.** I compared the data collected (address, sizes, chat) with DPDP and GDPR obligations.

### 3a. Gaps in the spec

Severity: **H** blocks launch or breaks a promise. **M** will hurt real teams. **L** is polish.

| # | Gap | Sev | How it was found / evidence |
|---|---|---|---|
| G1 | **The Workers free plan allows 10 ms of CPU per request, but the draw budget is "about 100 ms".** A long draw on the free plan risks hitting the CPU limit. The paid plan costs $5/month minimum and allows up to 5 minutes [20][21]. This clashes with the "zero-cost" goal. | **H** | Stack-limits check: Free is 10 ms per HTTP request [20]. Firebase token verification uses native WebCrypto RSASSA-PKCS1-v1_5 [24], so it should be cheap (inferred). The draw is the risk. **Action:** measure CPU time for n = 50 and 100. Cap the work by CPU time, not by number of attempts, or put the hosted version on Paid. |
| G2 | **The email-link fallback allows 5 emails a day on Firebase Spark.** Going beyond that needs a billing instrument; Blaze allows 25,000 a day [28]. A launch where many people lack Google or Microsoft accounts breaks the fallback after 5 sign-ins. Self-hosters hit the same limit. | **H** | Stack-limits check [28]. **Action:** put the hosted project on Blaze (still free below the limits [27]) and document this for self-hosters. |
| G3 | **Redirect sign-in breaks on browsers that block third-party storage.** The app is served from the Worker's domain, not `firebaseapp.com`. Chrome M115+, Firefox 109+ and Safari 16.1+ need a fix [30]. Phones are the main target, and Firebase prefers redirect on mobile [29]. | **H** | Stack-limits check. **Action:** reverse-proxy `/__/auth/*` from the Worker to `<project>.firebaseapp.com` and set `authDomain` to the app's domain (option 3 in [30]). Add `/__/auth/handler` to the Microsoft redirect URIs [29][30]. |
| G4 | **With 3 members and the no-mutual-pair rule, everyone can work out the whole draw.** If A→B, then B can't draw A, so B→C and C→A. With 4 members the draw is always a single 4-cycle. Each person also knows their Santa is not their giftee. | **H** | Small-n math (inferred, deterministic). **Action:** say so in the UI ("with 3 people, everyone can work out the pairs"), or set the minimum to 4. DrawNames requires 4 or more for exclusions [7]. |
| G5 | **The soft preference "I'd love a gift from X" leaks the Santa.** The draw tries to satisfy it (+2), so the receiver can guess X with high confidence. | **H** | Privacy walk (inferred). **Action:** drop this preference, or only apply it with some probability and tell users it is "best effort, not a hint". |
| G6 | **The admin can re-run the draw until they get the giftee they want.** The admin plays, and "the draw can be re-run until the reveal". | **H** | Lifecycle walk (inferred). **Action:** lock the draw once any member has opened their match. After that, allow only repairs. Show members a re-draw count or audit line ("Draw #3 run by Admin"). |
| G7 | **A re-draw after people have opened their matches spoils the old pairs and wastes purchases and chats.** The spec gives no rules for what happens to claims, messages and "bought" status in a new round. | **M** | Lifecycle walk. `draw_round` exists in the data model, but there are no carry-over rules. |
| G8 | **Repairs leak and don't cover in-flight work.** In a late-join repair, A's giftee changes from B to N. A knows B now has a new Santa, and if A sees the newcomer N, A can guess N→B. In a drop-out repair, S→G may break an exclusion or create a mutual pair. There's no rule for A's existing chat thread with B, or for gifts A already bought for B. | **M** | Privacy and lifecycle walk (inferred). **Action:** choose repair pairs where the affected person has not opened their match yet. Archive the old chat thread, and tell the affected Santa in neutral wording. |
| G9 | **No notification channel exists.** The nudge button, "draw done, open your match", reveal day and reminders have no delivery mechanism. Email and push providers aren't in the stack, and scheduled reminders are in the backlog. | **H** | Lifecycle walk, and competitor diff: Elfster "sends the reminders" [3]. **Action:** for MVP, have the nudge open a `wa.me/?text=` link [32] or a `mailto:` link sent from the admin's own device, at zero cost. Later, add Resend (100 emails a day free [33]) or web push. On iOS, push needs the app installed to the Home Screen and a user gesture [34]. |
| G10 | **The API returns who is pending, but the spec says counts only.** `GET /status` returns "counts only, plus who is pending". With the received/bought timestamps, the admin can narrow down pairs in small teams. | **M** | Privacy walk: the spec's table and API list disagree (spec). **Action:** decide which is right. Return "who hasn't opened" only, never "who hasn't received". |
| G11 | **About me (sizes and likes) is visible to all members.** Clothing sizes are personal, and only the Santa needs them. | **M** | Privacy walk (spec table). **Action:** show it to the Santa only, or let each person choose per field. |
| G12 | **Admin lifecycle is missing.** No rules for transferring admin, having several admins, the admin leaving or going inactive, or deleting the team. The reveal depends entirely on the admin being around. | **M** | Lifecycle walk, and competitor diff: Elfster reviewers complain about not being able to add co-managers [4]. **Action:** add co-admins and an automatic reveal on `exchange_date` through a Cron Trigger (5 per account on Free [20]). |
| G13 | **Invite code abuse.** A 6-character code can be brute-forced. There's no join approval, rotating code, or lock after the draw. | **M** | Abuse review. Cloudflare Free gives only 1 rate-limiting rule [23]. **Action:** rate-limit `/teams/join` with that rule, add code rotation, let the admin approve joins, and auto-lock the team after the draw. |
| G14 | **Exclusion abuse.** A member can mark everyone as "never pair" and make the draw impossible. The "impossible" message may also reveal that someone excluded someone. | **M** | Abuse review (inferred). **Action:** cap exclusions (for example, at most n−3), and make the impossibility message generic. Let the admin add team-wide rules, such as manager/report pairs. |
| G15 | **Chat has no moderation.** There's no report, block, rate limit or length limit. It's a workplace setting with an anonymous channel, which creates a harassment risk. | **M** | Abuse review (inferred). **Action:** add a report button that sends to the admin *without* revealing the pair, a message length cap and a per-user rate limit. |
| G16 | **Time zones are undefined.** `exchange_date` has no time zone, and the countdown, automatic reveal and reminders are ambiguous for distributed teams. | L | Lifecycle walk. **Action:** store a date plus an IANA time zone for each team. |
| G17 | **Data retention and deletion.** Addresses are kept, but auto-delete is in the backlog. There's no "delete my account" or "export my data" endpoint. | **H** for hosted | Legal check. Under DPDP, people have rights of erasure and access, and requests must be answered within 90 days [40]. Storage limitation is a principle of the Act [40]. GDPR may apply too [42]. **Action:** delete account and leave team (exists), purge addresses N days after the reveal, and publish a privacy notice. |
| G18 | **Wishlist URLs can be used for phishing or XSS, and the price field has no currency.** | M | Abuse review (inferred). **Action:** accept only http(s) URLs, add `rel="noopener noreferrer nofollow"`, show the domain, and use the team's currency. |
| G19 | **Claim races and transactions.** "One claim per item" needs a DB unique constraint. The draw and repair writes need to be atomic. Over HTTP, Neon supports only non-interactive transactions [26]. | M | Stack-limits check [26]. **Action:** add a unique index on `claims.item_id`, and write draw rounds in one `transaction()` batch. |
| G20 | **Self-hosting in 10 minutes doesn't add up.** Self-hosters also need a Firebase project, an Azure app registration for Microsoft sign-in [29], authorized domains, the auth proxy (G3) and Blaze for email links (G2). Docker Compose (Dec 14–20) has no Firebase-free story. | M | Spec goals compared with the setup steps in [29][30][28]. **Action:** make Microsoft optional for self-hosters. Document the realistic setup time. Treat the Docker path as dependent on the "swap auth" plan. |
| G21 | **Multiple teams mean one wishlist per team, so users retype.** | L | Data model (spec). **Action:** add "copy my card from another team". |
| G22 | **The guest demo could be mistaken for a real team, and there's no product analytics.** | L | Launch plan (inferred). |
| G23 | **Accessibility and motion.** Snowfall can be turned off, but nothing respects `prefers-reduced-motion`, and theme contrast isn't checked. | L | Inferred. |
| G24 | **The randomness source isn't specified.** Jitter should come from `crypto.getRandomValues`, not `Math.random`. | L | Inferred. Workers support Web Crypto [24]. |
| G25 | **Smaller spec inconsistencies.** It says "seven tables" but lists 9. It says "counts only" but the API returns pending names. The 2–4-source user research is the only evidence the market exists. | L | Read-through. |
| G26 | **The schedule is very tight.** As of today (Dec 4): infra Dec 4, six launch features in 2 days (Dec 6–7), internal draw Dec 8, public Dec 10. | **H** | Spec timeline. **Action:** cut to the MVP list in section 4 and move chat and repair to v1 if needed. |

### 3b. Market gaps competitors leave open (inferred from section 2)

1. **Organizer-blind draws.** DrawNames shows the organizer all matches [7], and Elfster lets the organizer change pairings [2]. In office settings where a manager organizes and also plays, a blind organizer matters.
2. **No ads or affiliate tracking.** Elfster, DrawNames, SecretSantaOrganizer and Giftster are all ad- or affiliate-funded [1][4][8][10]. This appeals to privacy-conscious teams and companies.
3. **Self-hosted or in-tenant.** The only in-tenant option I found was Smarter Secret Santa, which is SharePoint-only [12]. Open-source alternatives are basic [13].
4. **Organizer follow-through.** Competitor pages describe reminders [3], but none of the pages I fetched describe a status board or received confirmation [1]–[8]. This is "not observed", not proven absent.
5. **India-specific.** DrawNames has a `.in` site and WhatsApp invites [6], but none of the pages I fetched mention Indian retailers, ₹ budgets, Diwali themes or guidance on gift quality.
6. **Private shipping address.** None of the Elfster pages I fetched mention addresses [2][3].

---

## 4. Feature list by priority

Effort: S is under half a day, M is 1–2 days, L is 3 or more days, assuming one experienced developer (inferred). "Evidence" points to section 2 or 3, or to the spec's own research (Gemini, 2–4 sources per theme, weak).

### MVP: must work for the Dec 8 internal draw and the Dec 10 public launch

| # | Feature | Why | Effort | Depends on |
|---|---|---|---|---|
| M1 | **Sign-in that works on mobile Safari and Chrome.** Google and Microsoft with redirect through the `/__/auth` proxy, plus the email link on Blaze. | Nobody can join without it. G2 and G3 are known failure modes [28][30]. The spec's top user complaint is sign-up friction. | M | Firebase project on Blaze, Worker proxy route |
| M2 | **Team create and join**, with an invite link, WhatsApp share (`wa.me/?text=` [32]), a 6-character code, a join rate limit [23] and a lock after the draw. | This is the core loop, and WhatsApp is how Indian teams share (spec theme). Competitors also offer WhatsApp invites [6][8], so it's expected. | M | M1 |
| M3 | **Draw engine:** hard rules, minimum 4 members (or a 3-member warning), a CPU budget under 10 ms or a Paid plan, crypto randomness, and atomic writes. Drop the "I'd love a gift from" preference. | This is the product. Fixes G1, G4, G5, G24 and G19. | M | DB schema |
| M4 | **Server-enforced privacy**, including the blind organizer, a draw lock after the first open (G6), and the counts-only status board (G10). | This is the main differentiator (section 3b-1). Without it, "organizer can play" isn't true. | M | M3 |
| M5 | **My giftee view, wishlist and About me with a private address**, with claims protected by a unique index. | Gift quality and duplicate prevention are table stakes [4][8]. The private address is a differentiator (3b-6). | M | M2 |
| M6 | **Reveal and received confirmation.** Admin reveal, plus an automatic reveal on the exchange date via cron [20]. | This closes the loop and covers an absent admin (G12). | S | M3, Cron Trigger |
| M7 | **Nudge using the admin's own channel**: a prefilled WhatsApp or mailto message with no names of pairs. | This is the only zero-cost way to remind people (G9). Reminders are expected [3]. | S | M4 |
| M8 | **Privacy notice, delete my account, and purging addresses after the exchange.** | The hosted product collects addresses. Needed for DPDP and GDPR (section 5) [40][42]. | S | — |
| M9 | **Gift guidelines (advisory text) and budget plus currency.** | Matches the spec's theme. Competitors set a budget at setup [3]. | S | M2 |

### v1: right after launch, Dec 11–20, during the launch push

| # | Feature | Why | Effort | Depends on |
|---|---|---|---|---|
| V1 | **Anonymous two-way chat** with report, rate limit and length limits (G15). | Expected: Elfster [2] and several apps [11] have it. The spec's #2 theme. Could ship at MVP if time allows, but it's the riskiest for abuse. | M | M4 |
| V2 | **Drop-out and late-join repair**, with rules for what carries over (G7, G8). | Real teams change after the draw. Without repair the only option is a full re-draw, which spoils the surprise. | M | M3 |
| V3 | **Co-admins and admin transfer** (G12). | Elfster reviewers complain about missing co-managers [4]. | S | M2 |
| V4 | **Guest demo** (browser-only sample data). | Reduces sign-up friction (spec theme). Not needed for the internal draw. | M | UI |
| V5 | **Themes** (Diya, New Year, and so on) and occasion-neutral wording. | Spec theme. Cheap and good first contributions. | S each | UI tokens |
| V6 | **Email notifications through Resend** (free plan: 100 a day, 3,000 a month [33]): draw done, nudge, reveal. | Moves reminders from "admin copies a message" to automatic (G9). | M | Domain, M6 |
| V7 | **Admin team rules** (team-wide exclusions such as manager/report) and exclusion caps (G14). | Spec open question #5, and an abuse fix. | S | M3 |
| V8 | **Team time zone** (G16) and copying a card between teams (G21). | Fixes for distributed teams and multi-team users. | S | — |

### Later: after the season or next year

| # | Feature | Why | Effort |
|---|---|---|---|
| L1 | No repeat of last year's pairs, and carrying wishlists over to the next season | Competitors already have this [2][7][9]. It's table stakes for returning teams. | M |
| L2 | Link previews for Amazon.in, Flipkart, Myntra and Nykaa | Indian-market differentiator (3b-5). Watch the 50-subrequest cap on Free [20]. | M |
| L3 | Slack and Teams bot | Competes with jolicode [13] and Smarter Secret Santa [12]. | L |
| L4 | Join automatically with a verified email domain, and the org admin role | B2B path. Microsoft tenant restriction is supported [29]. | M |
| L5 | Web push for installed PWAs | iOS needs the app on the Home Screen [34]. | M |
| L6 | Guess-your-Santa, White Elephant (Durable Objects), AI gift ideas | Engagement features. Durable Objects and LLM costs break "zero cost" (inferred). | L |
| L7 | Docker Compose self-host without Firebase | Needs the auth abstraction swap (spec). | L |

---

## 5. Technical and legal considerations

**Cloudflare Workers (Free)**
- 100,000 requests a day, and going over returns Error 1027 [20].
- 10 ms of CPU per request [20].
- 50 subrequests per request [20].
- 128 MB of memory [20].
- 5 Cron Triggers per account [20].
- Static asset requests are "free and unlimited" [21][22], but `run_worker_first` routes return 429 once over the limit [22]. Keep API routes as the only Worker-first paths (inferred).
- The Paid plan costs $5/month minimum [21].
- Only 1 WAF rate-limiting rule on Free [23]. Use it on `/api/teams/join` and the auth endpoints (inferred).
- Hono runs on Workers with an `assets` directory [35].

**Neon (Free)**
- 1 GB storage per project [25].
- 100 CU-hours a month [25].
- 5 GB of transfer a month [25].
- Scales to zero after 5 minutes, and cold starts take "a few hundred milliseconds" [25]. The first request after idle will feel slow (inferred).
- Hitting limits suspends compute but doesn't delete data [25].
- Use the HTTP driver from Workers. It supports only non-interactive `transaction()` [26]. Drizzle uses `drizzle-orm/neon-http` [26].

**Firebase Auth**
- Spark plan: 50K MAU [27], and 3,000 daily active users per day on Identity Platform Tier 1 [28].
- Email-link sign-in: 5 a day on Spark and 25,000 a day on Blaze [28].
- Account creation: 100 an hour per IP [28]. An office signing up from one NAT IP could hit this (inferred).
- Microsoft sign-in needs an Azure AD v2 app registration. It supports both personal and work accounts, and a `tenant` parameter can restrict it to one organization [29]. Use the `oid` claim, not `sub`, for the Microsoft ID [29].
- Redirect sign-in needs the `/__/auth` proxy fix [30].
- Rules for verifying ID tokens: RS256, `kid` matching Google's x509 keys, `iss`/`aud` equal to the project, `exp`/`iat`/`auth_time` checks, and key caching by `Cache-Control` max-age [31]. Workers Web Crypto supports RSASSA-PKCS1-v1_5 [24].

**Messaging**
- WhatsApp click-to-chat with no phone number: `https://wa.me/?text=<urlencoded>` opens a contact picker [32]. No WhatsApp Business API is needed for MVP (inferred).
- Resend free plan: 100 emails a day and 3,000 a month [33]. Enough for internal use and small launch volume (inferred).
- iOS web push works only for apps added to the Home Screen and needs a user gesture [34].

**Testing.** PGlite is a full Postgres in WebAssembly, under 3 MB gzipped [36].

**India: DPDP Act 2023 and DPDP Rules 2025**
- The Rules were notified on 14 Nov 2025 [40].
- An 18-month phased compliance period [40].
- Per secondary sources [41]:
  - Rules 1, 2 and 17–21 took effect immediately.
  - The consent-manager rule (Rule 4) applies after one year.
  - Most fiduciary obligations (Rules 3, 5–16, 22–23) apply after 18 months, around May 2027.
- Obligations that matter here [40]:
  - A clear consent notice for a specific purpose.
  - Telling affected people about a breach "without delay".
  - A published contact for data queries.
  - Rights of access, correction and erasure, answered within 90 days.
  - Verifiable parental consent for children's data.
- Maximum penalties [40]:
  - Up to ₹250 crore for failing to keep reasonable security safeguards.
  - Up to ₹200 crore for failing to notify a breach, and again for breaking the rules on children's data.
- The hosted operator is a "Data Fiduciary" [40] (inferred).
- What this means here (inferred):
  - The obligations aren't fully in force for this launch, but addresses and chats are personal data.
  - Build the notice, deletion and purge in now (M8).
  - Restrict the hosted service to adults (18+) in the terms, because the DPDP "child" is under 18. That is the Act's definition, not shown in [40], so verify it against the Act text.

**GDPR.** It applies to non-EU operators that offer services to people in the EU, "irrespective of whether a payment … is required" [42]. A global Show HN / Product Hunt launch will attract EU users (inferred). That means a privacy notice, a lawful basis (contract, or legitimate interest) and erasure rights. The same items as M8 cover most of it.

**COPPA (US).** It covers children under 13 and services aimed at children. The eCFR text wouldn't load during this research. For a workplace app with an 18+ term, it shouldn't apply (inferred). Revisit if families with kids become a target. Elfster markets exclusions for "kids paired with adults" [4], so family use does exist.

**App stores.** Not relevant for MVP. The spec is web-only, and a PWA avoids store review (inferred).

---

## 6. Delegatable work breakdown

Chunks are as independent as possible. Arrows show hard dependencies. **Chunk 0 must land first** (about half a day). After that, chunks A–F can run in parallel.

| Chunk | Contents | Depends on | Hand-off artifact |
|---|---|---|---|
| **0. Skeleton and contracts** | Repo scaffold. Drizzle schema with unique indexes (claims.item_id, assignments per giver and receiver per round). Shared TypeScript types for API responses (the privacy-filtered DTOs). PGlite test harness. Wrangler config with assets. | — | Schema, a typed API contract, `npm test` passes |
| **A. Infra and auth** | Neon project. Firebase on Blaze. Azure app registration. Worker `/__/auth/*` proxy [30]. `worker/auth.ts` token verification [31]. GitHub Actions deploy. WAF rate-limit rule [23]. Cron Trigger stub. | 0 | Sign-in works on iOS Safari and Android Chrome, and is deployed |
| **B. Draw engine (pure function)** | Hard rules, scoring, a CPU budget, crypto randomness, an impossibility result, and a repair function. Property tests: no self-draw, no exclusions broken, no 2-cycles, a permutation, and a benchmark for n = 100 within the CPU budget. | 0 (types only) | `draw(members, rules, rng) → pairs \| Impossible` plus tests |
| **C. Team, wishlist and profile API** | Teams, join and invite, wishlist, claims, About me, status, reveal, and lock after first open. Privacy-filter tests for every row of the spec's privacy table. | 0, then B for the draw endpoints | Endpoints and privacy tests |
| **D. Frontend core** | Sign-in screens, team list, join, my card, giftee view, admin board, reveal, WhatsApp and mailto nudges [32]. Mobile-first. | 0 (against the typed contract, mocked), then A and C to integrate | Screens behind the router |
| **E. Themes and polish** | CSS-variable themes, `prefers-reduced-motion`, contrast checks, empty and loading states. | D's token layer | Theme blocks |
| **F. Legal and docs** | Privacy notice and terms (18+, data use, retention). README. Self-host guide with realistic steps (Firebase Blaze, Azure, proxy). CONTRIBUTING. | — | Docs |
| **G. Launch ops** | Landing copy (section 8), launch posts, support rota for the internal draw on Dec 8. | F, and a deployed build | Posts, checklist |
| **H. v1 follow-ups** | Chat with moderation (needs C), repair UI (needs B and C), co-admins, Resend email [33], guest demo. | MVP shipped | — |

**Critical path (inferred):** 0 → A and B in parallel → C → D integration → internal draw on Dec 8. B and F are the easiest to hand to an outside person or agent, because they're pure functions and prose.

---

## 7. Open questions for the user

1. **Minimum team size.** Make it 4, or keep 3 with a "pairs can be worked out" warning (G4)?
2. **"I'd love a gift from".** Drop it, or keep it as a deliberately weak, best-effort hint (G5)?
3. **Re-draw policy.** Lock the draw after the first member opens their match, or allow re-draws with a visible audit (G6, G7)?
4. **Hosted budget.** Accept $5/month for Workers Paid if the draw can't fit in 10 ms of CPU, and add a billing card to Firebase (Blaze) for email links? Or drop the email-link fallback (G1, G2)?
5. **Who sees the About me card.** All members (the spec as written) or the Santa only (G11)?
6. **Status board detail.** Strictly counts, or names of people who haven't opened (G10)?
7. **Admin team rules.** Can the admin add team-wide exclusions or exclude a member from the draw (the spec's open question #5, G14)?
8. **Nudges for MVP.** Is it acceptable that nudges are a prefilled message sent from the admin's own WhatsApp or email (no server email), with automatic email in v1 (G9)?
9. **Automatic reveal.** Should the reveal happen automatically on the exchange date if the admin hasn't triggered it (G12)?
10. **Retention.** How many days after the reveal should addresses and chats be purged? Is 60 days for all data right (G17)?
11. **Chat at launch.** Ship anonymous chat for Dec 10 with basic moderation, or defer it to v1 to protect the timeline (G15, G26)?
12. **Name and positioning.** Keep "Secret Santa", or choose an occasion-neutral name (the spec's open question #1)? This affects the descriptions below.
13. **Audience.** Workplace only (18+), or families with children too? This affects COPPA and DPDP children's consent.
14. **Self-host promise.** Change "10 minutes" to something realistic, and decide whether Microsoft sign-in is optional for self-hosters (G20)?
15. **Monetization stance.** Commit publicly to "no ads, no affiliate links, ever"? It's a differentiator against every major competitor.

---

## 8. Candidate app descriptions

Grounded in the differentiators from section 2: a blind organizer, no ads or affiliate links, open source and self-hostable, WhatsApp-friendly, private addresses, and status tracking. Placeholder name: "Secret Santa" (see question 12).

**One-liner:**
> The gift exchange where even the organizer doesn't know who's got whom: free, ad-free and open source.

**Short app-store description (about 80 characters):**
> Ad-free gift exchange for teams: fair draw, blind organizer, WhatsApp invites.

(78 characters)

**Long description:**

> Run your office Secret Santa, Diwali gift swap or New Year exchange without the spreadsheet, the hat or the awkwardness. Create a team, share the invite on WhatsApp, and everyone joins with one tap using Google or Microsoft. Set a budget and a few gift guidelines ("₹500 minimum, no mugs") so nobody ends up with another pen.
>
> The draw is fair and private. Partners and managers can be kept apart, nobody draws themselves, and nobody ends up in a simple swap. Even the organizer can't see who has whom until the reveal, so the organizer gets to play too. Our server enforces this, not just the screen, so peeking isn't possible.
>
> Everyone fills in a short card: a wishlist, sizes, things they love, a "please no" list, and an optional address that only their Santa can see. That makes buying for a remote teammate easy. Santas can claim wishlist items so nobody buys the same thing twice, and the person receiving never finds out what was claimed. The organizer's board shows how many people have opened their match and bought a gift, never who has whom, with a one-tap nudge for anyone behind.
>
> No ads. No affiliate links. No selling your data. The app is open source under MIT, so you can use our hosted version or run your own copy on Cloudflare with a free database. Pick a theme (Classic, Frost, Diya, New Year and more), set the exchange date, and on the day, reveal who was everyone's Santa.

**Alternative taglines:**
1. "Fair draw. Blind organizer. No ads."
2. "Gift exchanges your whole team can trust, including the organizer."
3. "Secret Santa without the sign-up hassle, ads or spoilers."

(Before using "one tap" in public copy, check it against G2 and G3: the email-link path isn't one tap.)

---

## 9. Sources

Competitors
- [1] Elfster home page: https://www.elfster.com/
- [2] Elfster Secret Santa generator: https://www.elfster.com/secret-santa-generator/
- [3] Elfster gift exchange page: https://www.elfster.com/gift-exchange/
- [4] Elfster on the App Store: https://apps.apple.com/us/app/elfster-the-secret-santa-app/id751594890
- [5] Elfster Help, "Why does Elfster use verification codes": https://help.elfster.com/en/articles/13047085-why-does-elfster-user-verification-codes
- [6] DrawNames (drawnames.com redirected to drawnames.in for this region): https://www.drawnames.in/
- [7] DrawNames, set exclusions: https://www.drawnames.com/features/set-exclusions
- [8] SecretSantaOrganizer.com: https://www.secretsantaorganizer.com/
- [9] Giftster Help (403 when fetched; claims come from search snippets): https://help.giftster.com/article/4-secret-santa-draw and https://help.giftster.com/article/8-draw-gift-exchange-manager-questions
- [10] WishDeck, "Giftster vs Elfster vs WishDeck (2026)" (third-party): https://www.wishdeck.com/blog/giftster-vs-elfster-vs-wishdeck-family-gift-list-apps-2026
- [11] App Store listings (search snippets):
  - Swappi: https://apps.apple.com/us/app/swappi/id6472562936
  - Draw Names – Secret Santa: https://apps.apple.com/us/app/-/id1133660909
  - Easy Secret Santa: https://apps.apple.com/us/app/id1213490940
  - Secret Santa App: Gifts & Draw: https://apps.apple.com/us/app/id6744048709
- [12] Smarter Secret Santa, Microsoft Marketplace: https://marketplace.microsoft.com/product/office/WA200009580
- [13] Open-source projects:
  - https://github.com/jolicode/secret-santa
  - https://github.com/FoxUSA/GiftExchange
- [14] Uplup, "Best Secret Santa generator tools" (third-party): https://uplup.com/blog/best-secret-santa-generator-tools
- [15] PopSci, "The best Secret Santa platforms, ranked" (third-party): https://www.popsci.com/story/diy/secret-santa-websites-guide/

Technology
- [20] Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- [21] Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- [22] Cloudflare static assets billing and limitations: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- [23] Cloudflare WAF rate limiting rules: https://developers.cloudflare.com/waf/rate-limiting-rules/
- [24] Cloudflare Workers Web Crypto: https://developers.cloudflare.com/workers/runtime-apis/web-crypto/
- [25] Neon pricing: https://neon.com/pricing
- [26] Neon serverless driver: https://neon.com/docs/serverless/serverless-driver
- [27] Firebase pricing: https://firebase.google.com/pricing
- [28] Firebase Auth limits: https://firebase.google.com/docs/auth/limits
- [29] Firebase Auth, Microsoft sign-in (web): https://firebase.google.com/docs/auth/web/microsoft-oauth
- [30] Firebase, redirect sign-in best practices: https://firebase.google.com/docs/auth/web/redirect-best-practices
- [31] Firebase, verify ID tokens: https://firebase.google.com/docs/auth/admin/verify-id-tokens
- [32] WhatsApp Help, click to chat: https://faq.whatsapp.com/5913398998672934
- [33] Resend pricing: https://resend.com/pricing
- [34] WebKit, web push for web apps on iOS and iPadOS: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- [35] Hono on Cloudflare Workers: https://hono.dev/docs/getting-started/cloudflare-workers
- [36] PGlite: https://pglite.dev/

Legal
- [40] PIB Backgrounder, "DPDP Rules, 2025 Notified" (17 Nov 2025): https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf
- [41] Phasing details (secondary):
  - https://yourstory.com/2025/11/digital-personal-data-protection-dpdp-rules-2025-rollout-over-18-months
  - https://chambers.com/articles/s-r-data-india-s-digital-personal-data-protection-regime-takes-effect
  - https://it.delhi.gov.in/sites/default/files/IT/generic_multiple_files/annexure-i.pdf
- [42] GDPR Article 3 (territorial scope): https://gdpr-info.eu/art-3-gdpr/
- COPPA, 16 CFR 312.2 (the page redirected to a bot check and wasn't read): https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312/section-312.2
