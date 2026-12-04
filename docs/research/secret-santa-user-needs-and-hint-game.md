# Secret Santa: User Needs and the Hint & Guess Game

Research date: 2026-12-04. This follows on from `secret-santa-product-research.md` (called "the earlier report" below) and doesn't repeat it. Section and gap numbers like G4 and M6 refer to that report.

**Labels** (same as the earlier report):
- **(sourced)**: taken from the cited page.
- **(inferred)**: my own reasoning. Not verified.
- **(user)**: the user's own request in this brief.

Source numbers: **[C#]** is a competitor page, **[U#]** is a voice-of-user source. Both lists are in section 7.

**Limits of this research.**
- Reddit refused automated fetches, so I couldn't read Reddit threads directly. Reddit quotes here come from articles that quote the thread and link to it, and they're marked "via".
- Google Play pages returned 404 or 429, so there's no Play Store review text.
- Quora returned nothing useful.
- App Store "see all reviews" pages hit rate limits. I used the reviews visible on listing pages plus JustUseApp mirrors of App Store reviews.
- The sample is small (about 120 statements in total) and skews toward US and UK users. Treat the counts as a guide to direction, not as frequencies.

---

## 0. Two corrections to the earlier report (read first)

1. **Elfster already has gift tracking and a received confirmation.** In Elfster, the giftee taps "Mark a Gift as Received", can send a thank-you note with a photo, and the note is posted to the group feed unless they make it visible to their Santa only [C3]. The organizer gets a per-guest list showing who has "marked their gift as sent or received" [C4]. The earlier report's differentiator #5 ("status board plus received confirmation") and its gap 3b-4 ("not observed") are therefore **wrong as written**. What *is* still unique is the following (inferred):
   - **The status board is blind.** It shows counts only, with no names.
   - **Problems can be resolved without unmasking anyone.** Elfster's fix for "my Santa didn't send a gift" is "Contact the Organizer", because "the organizer can see who drew whom" [C6].
2. **The blind organizer still holds as a differentiator, but Elfster's marketing muddies it.**
   - An Elfster blog post says "even the organizer doesn't see who got whom" [C9].
   - Elfster's help center gives the organizer "Show All Draws" and "Unhide Name" [C5].
   - The help center describes how the product actually works, so the earlier claim stands. Expect some users to believe Elfster is already blind. Landing-page copy should say "enforced by the server, and you can check the code", not just "organizer can't see".

---

## 1. Hint & Guess: feature spec

### 1.1 What the user asked for (user)
- When the Santa marks a gift as sent, they can attach a hint.
- The receiver can separately claim "I received a gift" and add details: what it was, a photo, and a thank-you note.
- A small game runs between the two. The Santa gets **10 hints**, the receiver gets **10 guesses** at who their Santa is, and then comes the reveal.

### 1.2 Design in one paragraph
Each Santa→giftee pair gets a private thread with two parts.

**1. Gift track.** This is a small state machine that both sides write to:
- The Santa marks the gift *sent*, then *delivered*.
- The giftee marks it *received*.
- The server combines the two into *confirmed*.

**2. Game track.**
- The Santa has 10 hint slots. A hint attached to "sent" uses one of them.
- The giftee has up to 10 guesses. Each guess is a **pick from the member list**, plus an optional short note.
- The **server** answers each guess with yes or no. The Santa never answers it.
- A correct guess unmasks that pair **privately**, to the giftee only. It scores points, and the result shows on a team leaderboard **only after the group reveal**.
- The organizer only ever sees counts.

### 1.3 Flows

**Santa: mark sent**
1. Tap "I've sent / handed over the gift". Choose a method: in person or desk drop, courier, or digital (voucher or e-gift).
2. A checklist appears to protect anonymity (see F4): remove your name from the gift note, turn off the Amazon or Flipkart gift message name, and don't use your own return address.
3. Optionally add a hint (up to 280 characters, uses 1 of 10).
4. The state moves to **SENT**. The giftee sees "Your Santa says a gift is on its way" plus the hint, if there was one.
5. For courier deliveries, a later "Mark delivered" moves it to **DELIVERED**. For in-person handovers, SENT and DELIVERED are the same step.

**Giftee: claim received**
1. Tap "I got my gift". This works from any state (see edge cases).
2. Optionally add what it was (up to 140 characters), a thank-you note (up to 280 characters) and a photo (v1).
3. If the Santa has already marked it SENT or DELIVERED, the state moves to **CONFIRMED**.
4. If the Santa hasn't marked anything yet, the state moves to **CLAIMED_UNMATCHED**. The Santa is then asked "Your giftee says they got a gift. Was it yours?"
   - **Yes:** the state moves to CONFIRMED.
   - **Not yet:** the giftee sees "Your Santa says theirs is still coming", and the state returns to the Santa's real state.

**Game**
- **Santa:** sends hints at any time from the draw until the reveal, up to 10. With daily drop on (the default), hints are released at the team's drop time (see the privacy section).
- **Giftee:** taps "Guess my Santa", picks a member and optionally adds a note (up to 140 characters, no links). The server checks the guess and answers straight away.
  - **Wrong:** "Not them. N guesses left." The Santa sees the guess, for example "They think it's Ravi 😄".
  - **Right:** both see "Found!" The giftee now knows the Santa. The Santa's remaining hint slots close, and the thread becomes ordinary chat for that pair.
- **Group reveal** (by the admin or the automatic reveal, M6): every game ends, and unused hints and guesses are lost. The leaderboard appears, and everyone sees the pairs.

### 1.4 State machines

**Gift track (one per assignment).**

```mermaid
stateDiagram-v2
    [*] --> NOT_SENT : draw done
    NOT_SENT --> SENT : Santa marks sent (+optional hint)
    SENT --> DELIVERED : Santa marks delivered (courier)
    NOT_SENT --> CLAIMED_UNMATCHED : giftee claims received first
    CLAIMED_UNMATCHED --> CONFIRMED : Santa: "yes, that was mine"
    CLAIMED_UNMATCHED --> NOT_SENT : Santa: "not yet" (giftee told "still coming")
    SENT --> CONFIRMED : giftee claims received
    DELIVERED --> CONFIRMED : giftee claims received
    SENT --> LOST : Santa reports lost / giftee reports missing after ETA
    DELIVERED --> LOST : giftee: "not here" after grace
    LOST --> NOT_SENT : Santa re-sends
    NOT_SENT --> OVERDUE : exchange date + grace passes
    SENT --> OVERDUE : exchange date + grace passes
    OVERDUE --> CONFIRMED : giftee claims received
    OVERDUE --> RESCUE : giftee opts in to backup gift (v1)
    RESCUE --> CONFIRMED : backup gift received
    CONFIRMED --> [*]
```

**Game track (one per assignment).**

```mermaid
stateDiagram-v2
    [*] --> OFF : team < 6 members or game disabled
    [*] --> OPEN : draw done
    OPEN --> OPEN : hint sent (h < 10) / wrong guess (g < cap)
    OPEN --> FOUND : correct guess (score = cap - wrong guesses)
    OPEN --> EXHAUSTED : g = cap, all wrong (Santa "kept secret")
    OPEN --> VOID : Santa or giftee drops out (repair)
    FOUND --> REVEALED : group reveal
    EXHAUSTED --> REVEALED : group reveal
    OPEN --> REVEALED : group reveal (unsolved)
    VOID --> [*]
    REVEALED --> [*]
```

The gift track and the game track are independent. You can find your Santa before your gift arrives, and the reverse. Tying them together would block the game on courier delays (inferred).

### 1.5 Rules and limits

| Rule | Proposed value | Why |
|---|---|---|
| Hints per Santa | 10, including the hint attached to "sent" | (user) |
| Hint length | Up to 280 chars, text and emoji only, **no links, no images** (MVP) | Images carry EXIF data and handwriting. Links: see the privacy section (inferred). |
| Guesses per giftee | `min(10, max(2, floor(c/2)))`, where `c` = number of possible Santas (see below). Fixed at 10 for large teams. | With yes/no answers, eliminating `c` candidates finds the Santa for certain in at most `c−1` guesses. For any team of 12 or fewer, 10 guesses would always win, so the game would be pointless (inferred, math). **Open question Q1.** |
| Guess format | Pick from the member list (**not free text**), plus an optional note up to 140 chars | Scoring is exact. No typos or nicknames. A free-text guess can't name someone outside the team. (user, inferred) |
| Who answers a guess | The server, immediately | The Santa can't lie or stall, and reply timing tells you nothing about the Santa (inferred). |
| Candidate list | Every member at draw time except the giftee themselves. The giftee's own giftee is greyed out with "can't be: you're their Santa" (the no-mutual rule is already public). | Hiding anyone based on draw constraints would leak information (inferred). |
| Minimum team size for the game | 6 (so `c ≥ 4`) | With 3 or 4 members the draw can be worked out (G4) (inferred). |
| Correct guess | Private early reveal to the giftee only. Hints close and the pair can chat freely. | Gives a reward without spoiling anything for the team (inferred). Alternative: sealed guesses (Q2). |
| Scoring | `points = cap − wrong_guesses` (finding on the first guess earns the most). The Santa scores if never found. | Simple and explainable (inferred). |
| Leaderboard | Live: counts only ("5 of 12 Santas unmasked"). Named, **after the group reveal only**: Sharpest detective (fewest guesses), Fastest (time from draw to found), Best-kept secret (Santas never found). Can be turned off for the team. | A named live board would tell everyone that Priya has found her Santa, which narrows the search for others in small teams (inferred). |
| Santa questions | Optional: a Santa's slot can be a **question** instead of a hint. The giftee's answer to a question is free (one reply per question). | Covers the "Santas can't ask questions" theme from the earlier report without a separate open chat (inferred). |
| Edits and deletes | None after sending. The slot is used. | Simpler, and stops "edit to deny it" (inferred). |

### 1.6 Privacy and anonymity risks

| Risk | What leaks | Mitigation |
|---|---|---|
| **Writing style** (language, Hinglish, emoji habits, typos) | Who wrote the hints | Mostly part of the game. Offer optional hint prompts ("A food I'd never eat…", "Something on my desk…") that make hints read more uniformly. Warn the Santa once (inferred). |
| **Timing** (a hint arrives just after Ravi left a meeting) | Who was free to type | **Daily hint drop**: hints are held and released at a team-set time (for example 6 pm local). No read receipts, no typing indicator, and times shown only as "today / yesterday". This also matches the Indian "Chris Mom" pattern of a daily surprise [U16][U17] (inferred). |
| **Links in guess notes** | A giftee could send an IP-logging link to unmask the Santa | No links in guesses or hints: strip URLs on the server and don't make them clickable (inferred). |
| **Images** | EXIF data (location, device), reflections, handwriting | No images in the game. Receipt photos are giftee→Santa only, with EXIF stripped (v1) (inferred). |
| **Wrong-guess elimination across members** | If giftees pool their "not X" answers, small teams can reconstruct the draw | Accept this, since it's the game, and say so in the rules. The guess cap (above) limits it (inferred). |
| **Small teams** | With 3 to 5 members the pairs are deducible (G4) | Game off below 6 members (inferred). |
| **Status board plus gift timestamps** | The admin matches "Ravi marked sent at 10:02" with "Priya received at 10:05" | The board shows only counts, never per-person times (extends G10) (inferred). |
| **Notification previews** | A lock-screen notification shows a hint while a coworker looks over your shoulder | Generic text: "You have a new hint" (inferred). |
| **Shipping** | The courier label, gift note or return address shows the Santa's name [U18][U12] | The checklist shown on "mark sent" (F4). |
| **Drop-out repair** | If hints existed and the Santa then leaves the team, the giftee sees the thread reset and can work out who it was | Unavoidable once hints exist. Use neutral wording ("Your thread was refreshed") and archive the old hints out of view (inferred). |

### 1.7 Abuse and moderation (a 10-message cap helps but isn't enough)

- **The cap limits volume.** At most 10 hints up to 280 characters, and up to 10 notes up to 140 characters, per pair. That's at most about 4 KB of text per pair, so long-running harassment isn't possible (inferred).
- **Report**, on any hint or note:
  - The admin sees the message text and the reporter's name.
  - The admin **does not see the sender**. They only see "reported by Priya about a message from her Santa", which reveals nothing about the pair.
- **Mute.** The admin (or 2 reports, automatically) mutes the thread. The server blocks further hints or notes for that pair. The game for that pair ends as VOID.
- **Break-glass unmask** (Q6). In a workplace, a harassment report may need a name for HR.
  - Proposal: the unmask needs a co-admin's approval.
  - It reveals only that one sender.
  - The team gets a notice: "An admin unmasked one sender after a report."
  - That keeps the promise of a blind organizer honest.
- **No anonymous messages to anyone except your own pair.** Elfster allows anonymous messages to anyone in the group unless the organizer turns it off [C1]. A narrower default here means less harassment surface (inferred).
- Rate limit: about 3 hints a day per Santa. It stops 10 hints being dumped at once and spreads out the suspense (inferred).

### 1.8 Status board tie-in (counts only)

```
Gifts:  Sent 9/12 · Delivered 7 · Received 6 · Confirmed 6 · Overdue 1
Game:   Hints dropped 41 · Santas unmasked 4/12
[Nudge Santas who haven't sent]   → prefilled WhatsApp/mailto to the whole team, no names (M7)
[Nudge people to confirm receipt] → same
```

- Overdue items go into a **private** system nudge to that one Santa (this needs V6 email or push, because WhatsApp from the admin can't target one person without naming them) (inferred).
- The "Rescue" flow (F2) is the only path where the admin learns a giftee's name, and only with that giftee's consent.

### 1.9 Edge cases

| Case | Behaviour |
|---|---|
| Receiver claims before the Santa marks sent | CLAIMED_UNMATCHED. The Santa confirms or says "not yet". A parcel from someone else (a "random delivery via a PR company" [U18]) gets sorted out this way. |
| Gift lost in transit | The Santa or giftee marks it LOST. The Santa re-sends. Hint slots aren't refunded. |
| Never delivered | After the exchange date plus grace (3 days): OVERDUE, a private nudge to the Santa, then the giftee may opt into RESCUE (F2). |
| Santa never marks anything, but the giftee confirms | CONFIRMED anyway. The giftee's claim plus the Santa's "yes" (or 7 days of silence) is enough. |
| Santa drops out before sending | Repair (V2) gives the giftee a new Santa. The game is VOID and restarts with full budgets. The old hints are archived. |
| Santa drops out after sending | The gift track carries on as is. The game is FROZEN: no more hints, but guesses still count. |
| Giftee drops out | The pair's game is VOID. The Santa is reassigned through repair. |
| Late joiner (spliced in) | New pairs start fresh budgets. "Fastest" is measured from each pair's own start time. |
| Group reveal with games still open | Every game ends. Unsolved Santas get "Best-kept secret". |
| Admin is a player | No special view of guesses or hints. |
| Several gifts (Chris Mom style) | MVP: one gift per assignment. Later: several gift rows per assignment (F5). |
| Giftee guesses someone who has left the team | Still allowed. The list is frozen at draw time. |

### 1.10 MVP vs v1

| Ship | Scope | Effort |
|---|---|---|
| **MVP (Dec 8 / Dec 10)** | The gift track only: Santa "mark sent" (+1 optional hint, shown to the giftee); giftee "I got it" (+ what it was and a thank-you note, text only); CONFIRMED; status board counts. This is mostly an extension of M6. | S–M |
| **v1 (Dec 11–20)** | The full game: 10 hint slots and the guess cap, the member picker, the server checking guesses, daily drop, report and mute, the post-reveal leaderboard, Santa questions. Also OVERDUE/LOST/RESCUE, and receipt photos with EXIF stripped. **Recommendation: ship this *instead of* open anonymous chat (V1).** The caps make it easier to moderate, it covers the questions use case, and it's the headline. | M–L |
| **Later** | Chris Mom multi-day mode (several gifts, daily dares), a team "gift wall" after the reveal, break-glass unmask if not done in v1. | M each |

**Data impact (inferred, no code).**
- `assignments` gains gift-state columns and game counters.
- `messages` gains a `kind` column (hint, question, answer, guess or system) and `guess_member_id`.
- Whether a guess is correct is computed on the server and never sent to anyone who shouldn't see it.
- The caps are enforced by a count inside the insert transaction.
- That stays within the earlier report's 9 tables.

---

## 2. Competitor check: hint and guess features

| Product | Hints | Anonymous messaging | Guess-your-Santa | Gift sent/received | Source |
|---|---|---|---|---|---|
| **Elfster** | No hint feature. Blog suggests offline clues ("Three clues is the sweet spot") | Yes. Anonymous by default to your draw, and organizers can allow it to anyone in the group | **No in-app game.** The blog suggests an offline activity: "having everyone guess who their Secret Santa is before the reveal", where the first correct guesser "wins a small prize" | Yes: Mark as Received, thank-you note with photo, and organizer sees sent/received per guest | [C1][C2][C3][C4][C7][C8] |
| **Elfster Secret Santa questionnaire** | — | Anonymous Q&A. The guide says "Three to five questions is the sweet spot" (advice, not a cap) | No | — | [C2] |
| **Secret Santa Helper App** | "Optional wish lists or gift hints" | "ask your assigned partner anonymous questions", "anonymous partner chats - images in chats" | No | No | [U5] |
| **Swappi** | "Drop hints… without spoiling the surprise" (through chat) | Anonymous chat, plus confetti on trigger words | No (has a "reveal" mode) | No | [C10] |
| **Santa's Secret Gift Christmas** | "premium features to send personalized messages and hints" (paid) | Paid | No | No | [C11] |
| **My Secret Santa** (Product Hunt) | One hint per user, the same for every group | Santa→giftee only | No. A commenter asked "What features could be added to encourage more engagement between the Santas and recipients?" | No | [U6] |
| **Secret Santa App: Gifts & Draw** | No | "Ask anonymous questions to your giftee" | No | No | [C12] |
| **Offline: Chris Mom / Chris Child (India)** | Small gifts over several days, plus dares | — | **Yes, it's the core of the game:** "The Chris Children have to try to guess who their particular Santa is", then the givers reveal themselves at a get-together | — | [U16][U17] |

**Conclusion.**
- I found **no app with a structured, capped hint-and-guess game with server-checked guesses and scoring.** This is "not observed in the pages fetched", not proven absent (inferred).
- The behaviour clearly exists offline:
  - Elfster recommends a guessing game with prizes [C7].
  - Indian offices run multi-day "Chris Mom" games built around guessing [U16][U17].
- So the app is digitizing a ritual people already run, not inventing a new one. That's a strong sign (inferred).

---

## 3. Voice of user

**Count** means distinct user statements and distinct sources. Statements were deduplicated per person.

### 3.1 Pain points

| # | Pain point | Count | Representative verbatim quotes |
|---|---|---|---|
| P1 | **Left out: the gift never came, or the Santa flaked** | **14 statements / 7 sources** | "I was the only one without a gift." and "It made me feel so left out." (helen3000, Mumsnet [U11]) · "Someone got my name and didn't bother." (r/AskUK via AOL [U12]) · "I have done countless Secret Santas where I have been the one person to end up with nothing." [U12] · "I participated in reddit secretsanta years ago, and never got anything in return." ([schmookeeg, HN](https://news.ycombinator.com/item?id=27456548)) · "got nothing." ([toast0, HN](https://news.ycombinator.com/item?id=27458437)) · "this would mean that 1 person would receive 2 gifts, while 1 person would not receive any at all" (Shannon, DrawNames review [U3]) · "Two of them were told to give presents to the same person, and one person was left present-free." ([capnrefsmmat, HN](https://news.ycombinator.com/item?id=6864613)) · "A couple of gifts didn't arrive in time for the reveal" (paraphrase of [U18]) |
| P2 | **Nobody owns fixing it, and accountability conflicts with anonymity** | 6 / 2 | "the organisers should have kept track of who is supposed to be buying for who." (DJBaggySmalls [U11]) · "The manager should have had a couple of spare generic presents." (TheNoseyProject [U11]) · "your boss kind of shrugged her shoulders when it could have been sorted so easily." (trainedopossum [U11]) · "I think because people know there's accountability they're less likely to take the piss." (Glumglowworm [U11]) · Elfster's own fix is to ask the organizer, because "the organizer can see who drew whom" [C6] |
| P3 | **Cost pressure and forced participation** (strong in India) | 11 / 6 | "Some people said no because $50 is too much" and "[They] said that if we don't join we are not team players" (r/Vent via YourTango [U13]) · "I find once the wheels start turning on SS there's NEVER an option to not join in" (keeponworking [U11]) · "I don't have the guts to opt out though although I really resent it." (AntiGrinch [U11]) · "spending money on Secret Santa gifts, and still working in the office with no holiday" (@kmeanskaran on X, via Business Today [U14]) · "it's automatically forced on everyone in the office." (Legally India [U15]) · Shipping from the UK pushed a $25 gift to about $50 [U18] |
| P4 | **Spoilers: the organizer or app shows who has whom** | 7 / 4 | "all of the surprises are spoiled for you." (Emilyp6658), "Do not like knowing who was paired together" (Mdorris55), "Too bad it's not "Secret"" (DiegoAndino), "I didn't want to see who got who" (SweetArification), all [U4] · "As the administrator of the system I must not be able to figure out the pairings either." (Simon Willison [U19]) · "With three people, wouldn't a valid Secret Santa solution have everyone knowing…" ([clarle, HN](https://news.ycombinator.com/item?id=6864821)) |
| P5 | **Sign-in and getting back into an exchange already running** | 11 / 5 | "You CANNOT log in" (Mocha Micah), "I can't login and I can't get access to the celebrations already in progress." (Mgodzik), "there's no way to log in to my account an view my current already drawn name" (Me57654226), all [U3] · "I can't get past the loading screen and everyone else in our exchange can't login" (Citygrl00 [U2]) · "Please add copy/paste to join group" [U5] · "am I signed in, do I have account or do I not?!" ([hablahaha, HN](https://news.ycombinator.com/item?id=6864632)) |
| P6 | **Messages and invites not arriving, and the admin can't tell** | 7 / 4 | "the emails never sent out so why even bother telling the people" (Masha4123 [U4]) · "two people said they didn't get any emails even tho they were included" [U4] · "I have invited 17 people but it shows 0 INVITES." (Mel_la [U2]) · "all mails end up in spam." ([jrnkntl, HN](https://news.ycombinator.com/item?id=6862538)) · "I have no idea what's going out to the recipients" ([ftay, HN](https://news.ycombinator.com/item?id=6862789)) |
| P7 | **Paywalls and ads** | 9 / 2 | "You will hit a paywall before you get anything from it." (Utjay), "Why people got to pay just to add more than 2 people" (TWIN09742917), both [U4] · "Some features are only available after taking paid subscription." (listing [C12]) |
| P8 | **Duplicate gifts: the "purchased" mark is unreliable** | 6 / 2 | "you have zero visibility into what gifts were already purchased" (SpartanGirl2006 [U1]) · "So once again we had duplication of gifting." (Slayer_Solo [U1]) · "showing them as not purchased so we had several people receiving duplicate gifts." (Tjack322 [U2]) |
| P9 | **Anonymity broken by shipping or the gift itself** | 4 / 3 | The post office required the sender's name, "ruining the mystery entirely" [U18] · "Last year I got post its and I know who it was" [U12] · "The company boss found out who my santa was" (ToothTrauma [U11]) |
| P10 | **Drop-outs and late joiners force a re-draw** | 5 / 3 | "A nice to have would be the ability to recompute matches with minimal disruption when someone drops out." ([chucktorres, HN](https://news.ycombinator.com/item?id=18649546)) · "I had to do it myself… it was a bit painful." ([diogoredin, HN](https://news.ycombinator.com/item?id=18649626)) · "It wanted us to start a whole new drawing." (Rmdiaz1 [U3]) · "Is it possible to add participants once you've already made a list and sent out invitations?" [U3] |
| P11 | **Wishlist links and photos break** | 8 / 3 | "you either have a picture with no link in your wishlist or a link with no picture" [U2] · "Please allow photo uploads…" [U2] · "You need to be able to type a note with the item." [U3] |
| P12 | **Remote and global: currency fairness, reveal timing** | 3 / 1 | Some people opened gifts early because the reveal date "didn't get through clearly enough". Exchange rates gave some people more value. A donation gift couldn't be proven [U18]. |
| P13 | **Privacy of contact details** | 3 / 2 | "Giving out phone numbers feels icky - a violation of privacy." ([chucktorres, HN](https://news.ycombinator.com/item?id=18649546)) · "Should I be worried about giving the emails of all my relatives and friends?" ([nej, HN](https://news.ycombinator.com/item?id=6864542)) · "Privacy settings are buried and completely off as default." (DelEagleEye [U2]) |

### 3.2 Wishes

| # | Wish | Count | Quotes |
|---|---|---|---|
| W1 | **More playful interaction between Santa and giftee, without spoilers** | 6 / 4 | "Love the feature of anonymously messaging, it definitely ups the game." (Manmohit Grewal [U6]) · "What features could be added to encourage more engagement between the Santas and recipients?" (Sophia Kim [U6]) · "The anonymous messaging sounds like it adds the perfect sprinkle of mystery." [U6] · Offline guessing games with prizes [C7] and the Chris Mom guessing tradition [U16][U17] |
| W2 | **Ask the giftee things, and have them able to reply** | 3 / 3 | Secret Santa Helper added "ask your assigned partner anonymous questions" [U5] · "you can message the app what you would like to receive" ([diogoredin, HN](https://news.ycombinator.com/item?id=18648513)) · Elfster's anonymous Q&A [C2] |
| W3 | **Someone keeps track so nobody is left out** | (overlaps with P1 and P2) | See P2 quotes. |
| W4 | **One place instead of email threads** | 2 / 1 | "So that, if I want to play with 12 friends, there aren't 12 separate email threads I need to track." ([mankyd, HN](https://news.ycombinator.com/item?id=8637502)) · "managing the email lists was indeed a major pain in the neck." ([JshWright, HN](https://news.ycombinator.com/item?id=8637318)) |
| W5 | **Share wishlists and profiles beyond the app, plus an "about me" section** | 3 / 2 | "a way to share my wish list with people who do not use Elfster", "a general information section would be nice" (Nerise95 [U2]). The earlier report's About me covers this. |
| W6 | **Multiple managers, and managing family members' lists** | 3 / 1 | Wish for several managers on a family-managed account (SpartanGirl2006 [U1]) · "I'd love to see a family manager option for children who don't have their own accounts." (Rczaps [U1]). Partly covered by V3. |

**What this adds beyond the earlier report (inferred).**
- **P1 and P2** ("left out", and nobody can fix it without unmasking) are the strongest signal, and nobody solves them while keeping anonymity. Elfster's answer is to unmask through the organizer [C6].
- **P3** (cost and coercion) is loud in India [U14][U15] and isn't covered by the earlier report.
- **W1** supports Hint & Guess directly.

---

## 4. New feature candidates (priority order)

Effort uses the earlier report's scale (S is under half a day, M is 1–2 days, L is 3 or more days). "Fit" refers to the differentiators: blind organizer, no ads, OSS, India-first, status board, private address.

### MVP (small enough for Dec 8 / Dec 10)

| ID | Feature | Why (evidence) | Effort | Fit | Basis |
|---|---|---|---|---|---|
| **F1** | **Two-sided gift status**: Santa "sent / delivered (+1 hint)", giftee "got it (+ what, + thanks)", CONFIRMED, counts on the board | P1 and P2 (14 + 6 statements). Elfster has one-sided marks visible to the organizer [C3][C4]. Here, the board stays counts-only. | S–M (extends M6) | Status board, blind organizer | sourced need, inferred design |
| **F4** | **Shipping-anonymity checklist** on "mark sent": no name on the gift note, Amazon/Flipkart gift-message name off, team code name, ship-by date | P9 [U18][U12]. Elfster's tip is to use a code name on the receipt [C9]. | S (text only) | India-first (Indian retailers), keeps the surprise | sourced |
| **F6** | **"Don't open until" date and a reveal countdown** on the giftee's card and in the WhatsApp share text | P12: people opened early because the date "didn't get through clearly enough" [U18] | S | WhatsApp-first | sourced |

### v1 (Dec 11–20)

| ID | Feature | Why (evidence) | Effort | Fit | Basis |
|---|---|---|---|---|---|
| **F0** | **Hint & Guess game** (section 1) | W1 [U6][C7], India Chris Mom tradition [U16][U17]. No competitor has it (section 2). | M–L | Headline differentiator. Replaces open chat with a capped channel that's easier to moderate. | sourced need, inferred design |
| **F2** | **"Nobody left out" rescue**: OVERDUE, then a private system nudge to that Santa, then the giftee opts in ("I'm happy for the organizer to know I'm missing a gift"), then the admin sees *"Priya needs a backup gift"*, never the Santa. Optional team "backup gift" pool or a co-admin as the backup Santa. | P1 and P2 are the strongest signals. "The manager should have had a couple of spare generic presents." [U11]. Elfster only offers unmasking through the organizer [C6]. | M | **Unique combination: blind organizer plus follow-through.** | sourced need, inferred design |
| **F3** | **Quiet opt-out and an anonymous budget poll**: before the draw, members vote on the budget anonymously (for example ₹300 / ₹500 / ₹1000). Anyone can "sit this one out" privately. The admin sees "11 in, 2 sitting out", with no names. | P3 (11 statements, India [U14][U15], r/Vent [U13], Mumsnet [U11]) | S–M | India-first, privacy-first | sourced need, inferred design |
| **F7** | **Thank-you note and receipt photo, private to the Santa by default**, with EXIF stripped. Optional "share to team wall after the reveal". | Table stakes, since Elfster has it [C3]. Making it private by default is the difference. | S (+R2 storage for photos) | Privacy | sourced |
| **F8** | **Delivery status per invite for the admin**: "joined / opened match" only (not gift status), plus resend through WhatsApp | P6 [U4][U2] | S | WhatsApp-first; follows G10's rule | sourced |

### Later

| ID | Feature | Why | Effort | Basis |
|---|---|---|---|---|
| F5 | **Chris Mom mode**: several days, several small gifts, a daily hint drop, optional dares, reveal at a get-together | Indian office tradition [U16][U17] | M | sourced (tradition), inferred (product) |
| F9 | **Charity or digital gift with proof** (an e-voucher code shown only to the giftee) | "There wasn't a way to make a donation and notify Nate" [U18] | M | sourced |
| F10 | **Fair value across currencies**: each member's local equivalent of the team budget | P12 [U18] | S | sourced |
| F11 | Photo upload for wishlist items | P11 [U2] | M | sourced |

**Dropped because already in the earlier report, with no new angle:** exclusions, reminders (M7/V6), co-admins (V3), wishlist claims (M5). P8 only adds "make claims reliable", which the unique index in G19 already covers. Repair (V2) is reinforced by P10 but unchanged.

---

## 5. Changes to the earlier report

**Section 2 and 3b (differentiators).**
- Rewrite #5 as "**blind** status board plus resolving missing gifts **without unmasking** (F2)".
- Correct 3b-4: Elfster has sent/received tracking and thank-you notes [C3][C4].
- Add a new #7: "Hint & Guess game. A guessing ritual people already run offline (Elfster blog [C7], Chris Mom [U16]), with no app equivalent found."

**MVP list (section 4).**
- **M6** becomes "Reveal plus two-sided gift status (F1)", effort S→M.
- **M4**: board counts now include sent, delivered, received, confirmed and overdue. No per-person timestamps.
- **New M10**: shipping-anonymity checklist (F4), S.
- **New M11**: "Don't open until" date (F6), S. It can merge into M9.

**v1 list.**
- **V1 (anonymous chat)** becomes **Hint & Guess (F0)**, which includes Santa questions and answers, and gets the moderation from G15. Open chat opens only after a correct guess or the reveal.
- **New V9**: rescue (F2), which depends on V6 email for the private nudge.
- **New V10**: quiet opt-out and anonymous budget poll (F3).
- **New V11**: private thank-you and photo (F7), which needs R2 (free tier).
- **New V12**: invite delivery status (F8).

**Later list.**
- **L6**: Guess-your-Santa moves up to v1. White Elephant and AI ideas stay in Later.
- Add F5, F9, F10 and F11.

**Gaps.**
- **G15 (chat moderation)** gets smaller: the caps, the ban on links and images, and mute.
- **G4 (small n)** now also controls whether the game is available (6 or more members).

**New open questions** (add to section 7):
1. **Guess cap.** Scale the cap to team size (`min(10, floor(c/2))`, which keeps the game winnable but not guaranteed), or a flat 10 as asked, which means anyone in a team of 12 or fewer always finds their Santa?
2. **Correct guess.** Instant private yes/no answers (fun, fast), or **sealed guesses** that are only checked at the group reveal (more suspense, no elimination)?
3. **Replace open anonymous chat** with the capped Hint & Guess thread plus Santa questions, or ship both?
4. **Minimum team size for the game.** Is 6 right?
5. **Leaderboard.** On by default? Names only after the reveal (recommended)?
6. **Break-glass unmask** for harassment reports: allow it with co-admin approval and a team-visible notice, or never (which keeps "blind" absolute but leaves HR without a name)?
7. **Rescue (F2).** Is it acceptable that the admin learns *which giftee* is missing a gift (with the giftee's opt-in), and who provides the backup gift?
8. **Hint delivery.** A daily drop at a fixed time (safer, more suspense) or instant (more chatty)?
9. **Receipt photos in v1.** Add R2 storage and EXIF stripping now, or text only until later?
10. **Chris Mom mode.** Is the multi-day, multi-gift version an India headline worth building for this season, or next year?

---

## 6. Descriptions if Hint & Guess is the headline

**One-liners.**
- "Ten hints. Ten guesses. Can you catch your Secret Santa?"
- "The Secret Santa you *play*, not just draw. Ad-free, and even the organizer can't peek."
- "Drop hints, guess your Santa, and make sure nobody's left without a gift."

**App-store short descriptions** (character counts checked):
- "Draw names, drop 10 hints, guess your Santa. Ad-free and organizer-blind." (73)
- "Secret Santa you play: hints, guesses, no ads, even the organizer can't peek." (77)

If guesses are scaled to team size (Q1), change "10 guesses" to "up to 10 guesses" in public copy.

**Paragraph to add to the long description.**
> Then the fun starts. Your Santa can drop up to ten anonymous hints ("I drink my chai with no sugar…"), and you get guesses to work out who it is. Pick a name, and the app tells you instantly if you're right. Crack it early and you top the team's detective board on reveal day; stay hidden and you're crowned best-kept secret. When your gift arrives, tap "I got it" and send a private thank-you. If a gift goes missing, the app quietly chases it, and nobody gets left out, without anyone being unmasked.

**Taglines.**
1. "Hint. Guess. Reveal."
2. "Nobody peeks. Nobody's left out."
3. "Your Chris Mom, now with ten hints." (India-specific; check that the term is understood outside the south and west first, which is unverified)

---

## 7. Sources

**Competitors**
- [C1] Elfster Help, "How do I send anonymous messages and questions": https://help.elfster.com/en/articles/11500602-how-do-i-send-anonymous-messages-and-questions
- [C2] Elfster, Secret Santa questionnaire: https://www.elfster.com/secret-santa-questionnaire/
- [C3] Elfster Help, "How do I send a thank you note": https://help.elfster.com/en/articles/11500540-how-do-i-send-a-thank-you-note
- [C4] Elfster Help, "How do I see who has sent their gift": https://help.elfster.com/en/articles/11488194-how-do-i-see-who-has-sent-their-gift
- [C5] Elfster Help, "How do I see who someone or everyone drew": https://help.elfster.com/en/articles/11500522-how-do-i-see-who-someone-or-everyone-drew
- [C6] Elfster Help, "What do I do if the person who drew me didn't send a gift": https://help.elfster.com/en/articles/11500578-what-do-i-do-if-the-person-who-drew-me-didn-t-send-a-gift
- [C7] Elfster blog, Secret Santa reveal ideas: https://www.elfster.com/blog/secret-santa-reveal-ideas
- [C8] Elfster blog, "Who's your Secret Santa": https://www.elfster.com/blog/whos-your-secret-santa
- [C9] Elfster blog, guide to hosting an anonymous office exchange (contains the "organizer doesn't see" claim): https://www.elfster.com/blog/2016/11/30/guide-hosting-anonymous-secret-santa-office-gift-exchange-coworkers/
- [C10] Swappi, App Store: https://apps.apple.com/us/app/swappi/id6472562936
- [C11] Santa's Secret Gift Christmas, App Store: https://apps.apple.com/us/app/id6468573650
- [C12] Secret Santa App: Gifts & Draw, App Store: https://apps.apple.com/us/app/id6744048709
- (checked, no hint or guess feature) Santa's Secret, App Store: https://apps.apple.com/app/id948144205

**Voice of user**
- [U1] Elfster, App Store listing reviews: https://apps.apple.com/us/app/elfster-the-secret-santa-app/id751594890
- [U2] Elfster reviews, JustUseApp mirror of App Store reviews: https://justuseapp.com/en/app/751594890/elfster-the-secret-santa-app/reviews
- [U3] drawnames reviews, JustUseApp: https://justuseapp.com/en/app/932002377/drawnames-tirage-au-sort/reviews
- [U4] "Secret Santa app – draw names" reviews, JustUseApp: https://justuseapp.com/en/app/1442673273/secret-santa-gift-generator/reviews
- [U5] Secret Santa Helper App, App Store (features and reviews): https://apps.apple.com/app/id1440374842
- [U6] Product Hunt, "My Secret Santa" comments: https://www.producthunt.com/posts/my-secret-santa
- [U7] Hacker News, "Sunsetting Secret Santa and Reddit Gifts" thread: https://news.ycombinator.com/item?id=27454418 (comments linked inline)
- [U8] Hacker News, "Show HN: Conspiracy Santa": https://news.ycombinator.com/item?id=8636990
- [U9] Hacker News, "Show HN: My girlfriend needed a Secret Santa web app": https://news.ycombinator.com/item?id=6861738
- [U10] Hacker News, "Show HN: I made a better Secret Santa generator": https://news.ycombinator.com/item?id=18648470
- [U11] Mumsnet, "To refuse to participate in Secret Santa this year": https://www.mumsnet.com/talk/am_i_being_unreasonable/3096304-To-refuse-to-participate-in-Secret-Santa-this-year
- [U12] AOL roundup of Secret Santa stories (cites r/AskUK threads such as https://www.reddit.com/r/AskUK/comments/rk46pf/what_is_the_most_unforgivableridoculous_secret/hp82v9s/): https://www.aol.com/never-ever-taking-part-one-060056804.html
- [U13] YourTango, quoting r/Vent (https://www.reddit.com/r/Vent/comments/1p5nv28/my_manager_is_trying_to_force_us_to_do_secret/): https://www.yourtango.com/node/392515
- [U14] Business Today (India), on an X post about Secret Santa and Diwali in Indian offices, Dec 2025: https://www.businesstoday.in/latest/trends/story/just-to-stop-employees-from-user-calls-out-secret-santa-diwali-celebrations-in-offices-netizens-weigh-in-507827-2025-12-23
- [U15] Legally India forum, "Secret Santa at law firms": https://www.legallyindia.com/convos/topic/312370-secret-santa-at-law-firms
- [U16] Deccan Chronicle, "Who's giving me these gifts" (Chris Mom / Chris Child in Indian offices): https://www.deccanchronicle.com/lifestyle/viral-and-trending/191219/whos-giving-me-these-gifts.html
- [U17] echoVME blog, a 10-day Chris Mom game at an Indian company: https://echovme.in/blog/echovme-hosts-several-santas-this-christmas/
- [U18] The Next Web, "The magic and madness of doing a global Secret Santa for your team": https://thenextweb.com/news/the-magic-and-madness-of-doing-a-global-secret-santa-for-your-team
- [U19] Simon Willison, "Over-engineering Secret Santa with Python cryptography and Datasette": https://simonwillison.net/2022/Dec/11/over-engineering-secret-santa/
