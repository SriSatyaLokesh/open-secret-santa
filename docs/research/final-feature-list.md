# Secret Santa — Final Feature List

Merged from three research reports plus the owner's decisions. Date: 2026-12-04.

Sources (all in this folder):
- **[PR]** `secret-santa-product-research.md` — spec review, competitors, gaps, legal, work breakdown
- **[HG]** `secret-santa-user-needs-and-hint-game.md` — Hint & Guess design, voice of user
- **[RR]** `secret-santa-reddit-and-reviews.md` — ~1,900 store reviews, ~300 Reddit posts, 185 quotes
- **[D]** `decisions.md` — owner answers

Effort: S = under half a day, M = 1–2 days, L = 3+ days (one experienced dev). IDs in brackets point to the source report's own IDs (M1, F2, N6, G10…) so evidence can be traced.

---

## 1. Positioning: what makes this app different

Ordered by strength of evidence. Claims the research disproved are listed so they stay out of copy.

| # | Differentiator | Evidence | Status |
|---|---|---|---|
| 1 | **Hint & Guess game** — Santa drops hints, giftee guesses from the member list, server checks | No app found with a capped, server-checked game [HG §2]. People already do it by hand on r/secretsanta and in Indian "Chris Mom" office games [RR §5, HG §3] | Strong, unique |
| 2 | **Nobody left out** — missing gifts get chased and backed up without unmasking anyone | #1 complaint everywhere: 43 broken-draw reviews + 39 delivery failures + ~20 Reddit no-show threads [RR theme 1]. Elfster's fix requires the organizer to see the draws [HG §0] | Strong, unique as a combination |
| 3 | **No ads, no affiliate links, no promo spam** | 204 negative reviews about money-first apps — the 2nd-biggest theme [RR theme 2] | Strong |
| 4 | **Organizer is blind (server-enforced, open source so you can check)** | 30 reviews on organizer seeing pairs [RR theme 7]; DrawNames and Elfster organizers can see draws [PR §2, HG §0] | Real but **not unique**: a May 2026 Product Hunt launch claims "host can't peek" [RR]. Lead with "verifiable", not "only us" |
| 5 | **India-first** — WhatsApp invites and nudges, ₹ budget bands, private opt-out | India money/coercion threads [RR themes 5–6]; "very few people use emails outside of work" [RR theme 4] | Strong for target market |
| 6 | **Counts-only status board** | Elfster's board shows names [HG §0] | Moderate |

**Disproved — don't claim:** exclusions, free-text wishes, "already bought" marking, anonymous chat, received confirmation, thank-you notes. Competitors already have all of these [PR §2, HG §0].

---

## 2. Owner decisions (locked)

From [D]:

| Topic | Decision |
|---|---|
| Group size | Max **100** members |
| Game minimum | Game only for groups of **6+** |
| Guess cap | `min(10, floor(c/2))`, where c = number of people the giftee could pick (6 members → 2, 10 → 4, 22+ → 10) |
| Guess feedback | **Instant**, private to the guesser |
| Chat vs game | **One thread** per Santa–giftee pair. Hints, questions, answers and guesses all live in it, with message caps |
| Unmasking | **Never.** Not for admins, not for harassment reports. Moderation acts on the message, not the identity |
| Missing gift | Flag to the **admin**, who arranges a backup gift. Admin learns which giftee is missing a gift, never who their Santa is |
| Chris Mom multi-day mode | **Not this season** |

---

## 3. MVP — Dec 8 internal draw / Dec 10 public launch

Everything here must work end to end. Ordered by build dependency.

| # | Feature | Why | Effort | Depends on |
|---|---|---|---|---|
| **MVP-1** | **Mobile sign-in.** Google and Microsoft through the Worker's `/__/auth/*` proxy; email link on Firebase Blaze. [M1] | Nobody can join without it. 77 login-friction reviews [RR theme 4]. Without the proxy, sign-in breaks on Safari, Chrome and Firefox mobile [PR §5] | M | Firebase on Blaze, Worker route |
| **MVP-2** | **Create and join a group.** Invite link, WhatsApp share (`wa.me/?text=`), 6-character code, join rate limit, lock after draw, max 100 members. [M2] | Core loop. WhatsApp is how Indian teams share [RR theme 4] | M | MVP-1 |
| **MVP-3** | **Private opt-out ("cheer from the sidelines").** Before the draw, anyone can sit out quietly; admin sees "11 in, 2 sitting out", no names. [N6, F3 part] | ~18 threads on forced participation, loud in India [RR theme 5] | S | MVP-2 |
| **MVP-4** | **Draw engine.** Exclusions, no self-draw, no 2-person swaps, crypto randomness, atomic save, fits the CPU budget for 100 members. Drop "I'd love a gift from". [M3] | The product. 43 reviews of broken draws (duplicates, self-matches) [RR theme 1]. The preference leaks the Santa [PR G5] | M | Schema |
| **MVP-5** | **Draw certificate.** Every member sees "12 people, 12 Santas, verified" — no names. [N1] | Trust signal against broken-draw fear [RR theme 1]. Cheap proof of the blind organizer | S | MVP-4 |
| **MVP-6** | **Server-enforced privacy.** Blind organizer, draw locks once anyone opens their match, board shows counts only. [M4] | Differentiator #4, #6. Without it the organizer can't fairly play | M | MVP-4 |
| **MVP-7** | **Giftee card.** Wishlist (free-text allowed), About me, allergies and "please no" shown in red before "mark bought", address visible to the Santa only, item claims that can't collide. [M5, N4, N8] | 157 wishlist-friction reviews; allergy story on Reddit [RR theme 3] | M | MVP-2 |
| **MVP-8** | **Budget band in ₹ plus house rules** on the giftee card, acknowledged at draw time; over-budget wishlist items flagged. [M9, N7] | Budget-mismatch threads, India-heavy [RR theme 6] | S | MVP-2 |
| **MVP-9** | **Two-way gift status with one hint.** Santa marks "sent / delivered" and can attach **one** hint; giftee taps "I got it" with what it was and a text thank-you. Board shows counts: sent, received, confirmed. [F1, M6] | 14 + 6 statements on missing or unconfirmed gifts [HG §3]. First taste of the game | S–M | MVP-6 |
| **MVP-10** | **Shipping-anonymity checklist** on "mark sent": no name on the gift note, Amazon/Flipkart gift message name off, return address. [F4] | Anonymity leaks through packaging [HG §3, RR theme 7] | S | MVP-9 |
| **MVP-11** | **"Don't open until" date and reveal countdown**, on the card and in the WhatsApp share text. Automatic reveal on the exchange date. [F6, M6] | Early opening because the date wasn't clear [HG §3]. Covers an absent admin [PR G12] | S | Cron trigger |
| **MVP-12** | **Nudge from the admin's own WhatsApp or email**, prefilled, no pair names. [M7] | Only zero-cost reminder path; no notification service exists yet [PR G9] | S | MVP-6 |
| **MVP-13** | **Clean-links promise** shown in the UI: no affiliate tags, no promo notifications. [N3] | 204 reviews [RR theme 2]. Costs nothing | S | — |
| **MVP-14** | **Privacy notice, delete my account, purge addresses after the exchange, 18+ for hosted app.** [M8] | DPDP Rules notified 14 Nov 2025; GDPR once EU users arrive [PR §5] | S | — |

**MVP total:** roughly 8 M-sized and 9 S-sized items. That's tight for one developer by Dec 8. If something must slip, cut in this order: MVP-10, MVP-5, MVP-8's over-budget flagging, MVP-13's UI text.

---

## 4. v1 — Dec 11–20, during the launch push

| # | Feature | Why | Effort | Depends on |
|---|---|---|---|---|
| **V-1** | **Hint & Guess thread** (the headline). One thread per Santa–giftee pair, replacing open anonymous chat. Rules below. [F0, N12, V1] | Differentiator #1. Demand for two-way anonymous messaging, and complaints when it's one-way [RR theme 17] | M–L | MVP-6, MVP-9 |
| **V-2** | **Nobody-left-out rescue.** Gift overdue → private nudge to that Santa → still missing → giftee opts in → admin sees "Priya needs a backup gift" and arranges it. Santa never revealed. [F2, N2] | #1 user pain [RR theme 1] | M | V-6 |
| **V-3** | **Anonymous budget poll** before the draw (e.g. ₹300 / ₹500 / ₹1000). [F3] | Money pressure [RR themes 5–6] | S | MVP-2 |
| **V-4** | **Reveal modes:** party, private or none, plus a per-Santa "keep me secret". [N9] | Forced public guessing backfired badly in an Indian office (568 upvotes) [RR theme 9] | S | MVP-11 |
| **V-5** | **Drop-out and late-join repair** without a full re-draw. [V2] | Teams change after the draw; organizer can't fix things today [RR theme 12] | M | MVP-4 |
| **V-6** | **Email notifications via Resend** (free plan: 100 a day): draw done, nudge, reveal, rescue. [V6] | Moves reminders off the admin's phone. 39 delivery-failure reviews show the bar is "it must arrive" [RR theme 4] | M | Domain |
| **V-7** | **Co-admins and admin transfer.** [V3] | "I wish there was a way to share administration" [RR theme 12] | S | MVP-2 |
| **V-8** | **No repeat of last year's pairs.** [L1 moved up] | 12+ reviews: "same person three years in a row" [RR theme 11] | M | MVP-4 |
| **V-9** | **Private thank-you photo**, Santa-only by default, location data (EXIF) stripped; optional team wall after the reveal. [F7] | Table stakes; private-by-default is the difference [HG §4] | S + R2 storage | MVP-9 |
| **V-10** | **Invite delivery status for the admin:** joined / opened match only, with a WhatsApp resend. [F8] | Invites lost in spam [RR theme 4] | S | MVP-2 |
| **V-11** | **Admin group rules:** group-wide exclusions (manager/report), exclusion caps. [V7] | Spec open question; abuse fix [PR G14] | S | MVP-4 |
| **V-12** | **Group time zone; copy my card between groups.** [V8] | Distributed and multi-group users [PR G16, G21] | S | — |
| **V-13** | **Accessible by default:** screen-reader labels, no letter-by-letter spelling. [N13] | Blind users locked out of competitors [RR theme 14] | S | UI |
| **V-14** | **Themes** (Diya, New Year, occasion-neutral wording). [V5] | Spec theme; good first contributions | S each | UI tokens |

### Hint & Guess rules (V-1)

Combines [HG §1], [RR §5] and the owner's decisions.

- **Who:** groups of 6+. Opt-in per group (admin) and per person. Anyone can turn it off for themselves.
- **Messages:** Santa gets up to **10 messages** (hints and answers). Giftee gets up to **10 messages** (questions and guesses).
- **Guesses:** picked from the member list, never typed. At most `min(10, floor(c/2))` guesses, counted inside the giftee's 10 messages. Answered **instantly** and privately: "Yes, that's your Santa!" or "Not them."
- **Correct guess:** the giftee sees who their Santa is; the Santa sees "Your giftee found you." Nobody else learns anything until the group reveal.
- **Out of guesses:** nothing is revealed. The Santa is never outed by the game.
- **Hints:** text only, length-capped, no links or images (a link could log the Santa's IP). Released in a daily batch so timing gives nothing away. Push notifications never show hint text.
- **Moderation:** report and mute on every message. The admin can hide a message or end a thread, but **can never see who the Santa is**.
- **Leaderboard (default, owner to confirm):** after the group reveal only, opt-in. "Fastest detective" and "best-kept secret".
- **Small groups:** under 6 members the game is off; the one hint from MVP-9 still works.

---

## 5. Later — after the season or next year

| # | Feature | Why | Effort |
|---|---|---|---|
| L-1 | Chris Mom multi-day mode (several small gifts, daily hint drop, dares) | Indian office tradition [HG F5]. Owner: not this season | M |
| L-2 | Managed members (kids, elders, no phone) | 33 reviews [RR theme 14]. Conflicts with the spec's "no guest accounts" rule — needs a decision | M |
| L-3 | Link previews for Amazon.in, Flipkart, Myntra, Nykaa | India differentiator [PR L2] | M |
| L-4 | Slack and Teams bot | B2B channel [PR L3] | L |
| L-5 | Verified email-domain auto-join, org admin role | B2B [PR L4] | M |
| L-6 | Web push for installed PWAs | iOS needs Home Screen install [PR L5] | M |
| L-7 | Charity or digital gift with proof (e-voucher shown only to giftee) | [HG F9] | M |
| L-8 | Fair value across currencies | International groups [RR theme 13] | S |
| L-9 | Photos on wishlist items | [HG F11] | M |
| L-10 | White Elephant mode, AI gift ideas | Break "zero cost" [PR L6] | L |
| L-11 | Docker Compose self-host without Firebase | Needs an auth swap [PR L7] | L |

---

## 6. Technical risks to settle before building

From [PR §5]:

1. **Cloudflare free plan allows 10 ms CPU per request**; the spec budgets ~100 ms for the draw. Benchmark a 100-member draw first. Otherwise Workers Paid costs $5/month.
2. **Firebase email links: 5 a day on the free plan**, 25,000 on Blaze (needs a billing card).
3. **Mobile Google/Microsoft sign-in breaks** without forwarding `/__/auth/*` to firebaseapp.com.
4. **6-character invite code is guessable**, and the free plan has one rate-limit rule. Spend it on the join endpoint.
5. **No notification service in MVP.** Nudges go from the admin's own WhatsApp or email until V-6.

---

## 7. Still open — owner to decide

Defaults are what the build will assume if not answered.

| # | Question | Default |
|---|---|---|
| 1 | Minimum group size for the **draw** (the game's minimum is 6) | 4 (3 lets everyone work out the pairs) |
| 2 | Re-draw policy | Lock once anyone opens their match |
| 3 | Pay $5/month for Workers Paid if needed, and add a billing card to Firebase | Yes to both |
| 4 | About me card visible to | Santa only |
| 5 | Leaderboard | Opt-in, names after reveal only |
| 6 | Data retention after the reveal | Addresses deleted at 30 days, everything else at 60 |
| 7 | Audience | Adults only (18+) for the hosted app |
| 8 | Public "no ads, no affiliate links, ever" pledge | Yes |
| 9 | Product name: "Secret Santa" or occasion-neutral | Undecided — affects all copy |
| 10 | Self-host promise | "Self-host in about an hour"; Microsoft sign-in optional |
| 11 | Check the May 2026 "host can't peek" Product Hunt launch before final copy | Do it before launch posts |

---

## 8. Delegation — independent work chunks

From [PR §6], updated for the merged list. Chunk 0 lands first (~half a day); A–F then run in parallel.

| Chunk | Contents | Depends on | Good for |
|---|---|---|---|
| **0. Skeleton and contracts** | Repo scaffold, DB schema with unique indexes, gift-state and message tables (kind, guess counters), shared API types, test harness | — | You |
| **A. Infra and auth** | Neon, Firebase Blaze, Azure app, `/__/auth` proxy, deploy pipeline, rate-limit rule, cron | 0 | Someone with cloud access |
| **B. Draw engine** | Pure function + property tests + 100-member CPU benchmark; later repair and no-repeat | 0 (types only) | Easiest to hand off: pure code |
| **C. Groups, cards, status API** | MVP-2/3/6/7/8/9/11, privacy tests for every role | 0, then B | Backend dev |
| **D. Frontend** | All MVP screens, mobile-first, WhatsApp and mailto nudges | 0 (mocked), then A + C | Frontend dev |
| **E. Legal and docs** | Privacy notice, terms, README, self-host guide, CONTRIBUTING | — | Easy to hand off: prose |
| **F. Launch copy** | Landing page, store text, launch posts (section 9) | E, a deployed build | Writer |
| **G. v1: Hint & Guess** | V-1 thread, caps, daily batch, moderation, leaderboard | C, D shipped | Backend + frontend pair |
| **H. v1: rest** | V-2 to V-14 | MVP shipped | Contributors (V-7, V-12, V-13, V-14 are good first issues) |

**Critical path:** 0 → A and B in parallel → C → D integration → Dec 8 internal draw.

---

## 9. App description (final pick)

Built on the strongest differentiators: the game, nobody left out, no ads, a verifiable blind organizer, India-first. Uses "Secret Santa" as a placeholder name (open question 9). Guess wording follows the scaled cap.

**One-liner**
> The Secret Santa you play, not just draw: drop hints, guess your Santa, and nobody gets left out.

**Store short description (79 characters)**
> Draw names, drop hints, guess your Santa. No ads, and even the host can't peek.

**Long description**

> Run your office Secret Santa, Diwali gift swap or New Year exchange without the spreadsheet, the hat or the awkwardness. Create a group, share the invite on WhatsApp, and people join with Google or Microsoft. Set a budget in rupees and a few house rules ("no mugs, please"). Anyone who'd rather sit this one out can do it quietly, and nobody sees who.
>
> The draw is fair and private. Partners and managers can be kept apart, nobody draws themselves, and everyone gets a certificate that the draw worked, without seeing a single name. Even the organizer can't see who has whom, so the organizer plays too. That's enforced by our server, and the code is open, so you can check.
>
> Then the fun starts. Your Santa can drop anonymous hints ("I drink my chai with no sugar…"), and you get a few guesses to work out who it is. Pick a name and find out instantly. Crack it and you're the team's top detective on reveal day; stay hidden and you're the best-kept secret. Nobody is ever unmasked by the game.
>
> When your gift arrives, tap "I got it" and send a private thank-you. If a gift goes missing, the app chases it quietly and makes sure nobody's left without one — still without revealing anyone's Santa. No ads. No shopping links. No promo spam. Ever.

**Taglines**
1. "Hint. Guess. Reveal."
2. "Nobody peeks. Nobody's left out."
3. "The organizer plays too."

**Copy lines from real users** (use as testimonial-style inspiration, not as quotes, unless permission is obtained) [RR §6]: "I love not knowing who has who!" · "No annoying ads or shopping lists" · "I think my santa gave me a hint and i am really excited!"
