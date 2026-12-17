<h1 align="center">Open Secret Santa</h1>

<p align="center">
  <strong>A free, open-source Secret Santa app for office teams.</strong><br>
  Draw names, drop anonymous hints, guess your Santa. No ads, and even the organizer can't peek.
</p>

<p align="center">
  <a href="https://github.com/SriSatyaLokesh/open-secret-santa/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/SriSatyaLokesh/open-secret-santa/actions/workflows/ci.yml/badge.svg"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <a href="https://secret-santa.srisatyalokesh2-12.workers.dev"><img alt="Live app" src="https://img.shields.io/badge/try%20it-live-f2cf1d.svg"></a>
  <a href="CONTRIBUTING.md"><img alt="PRs welcome" src="https://img.shields.io/badge/PRs-welcome-brightgreen.svg"></a>
  <img alt="Built on Cloudflare Workers" src="https://img.shields.io/badge/runs%20on-Cloudflare%20Workers-f38020.svg">
</p>

<p align="center">
  <a href="https://secret-santa.srisatyalokesh2-12.workers.dev"><b>Try it</b></a> ·
  <a href="#self-hosting"><b>Host your own</b></a> ·
  <a href="#contributing"><b>Contribute</b></a> ·
  <a href="docs/wiki/Home.md"><b>Wiki</b></a>
</p>

<p align="center">
  <img src="web/public/landing/shots/giftee-phone.webp" width="240" alt="My giftee screen: a gift tag reading To: Priya, don't open until 17 Dec.">
  <img src="web/public/landing/shots/game-phone.webp" width="240" alt="Hint and Guess: messages and guesses left, and hints from your Santa.">
  <img src="web/public/landing/shots/card-phone.webp" width="240" alt="My card: projects, wishlist and a button to confirm your gift arrived.">
</p>

---

Most Secret Santa generators stop at drawing names. Then gifts go missing, the organizer can see every pair, and the app shows you ads for things to buy. Open Secret Santa runs the whole exchange, from invite to reveal, and the server enforces the privacy rules, so nobody has to trust the organizer.

It was built for Indian office teams ("Chris Mom" / Kris Kringle games over WhatsApp), and works for any group of 4 to 100 people.

## Features

**The game**
- **Hint & Guess.** Your Santa sends anonymous hints in a private thread. You guess who it is from the member list, and the server tells you if you're right. Messages and guesses are capped, so it stays a game. (Groups of 6 or more.)
- **Matched with people you've worked with.** Members list their projects and pick a team, and the draw pairs people by project and team first, then project, then team, when it can, so your Santa has something to go on.
- **Three reveal modes.** Private (you see only your own Santa), party (everyone sees every pair), or no reveal (you only find out by guessing).
- **Group themes.** Hum, Christmas, Diwali or Winter, in light and dark. Hum is plain. The others dress the group's pages and its invite: colours, a page pattern, a decorated header (garland and lights, marigolds and lamps, or icicles and snow), gift tags, the reveal envelope, and confetti, fireworks or a flurry of snow when it opens. With reduced motion on, nothing moves.

**Nobody gets left out**
- Gift status is tracked on both sides: sent, received, confirmed.
- A missing gift is flagged to the admins, who can arrange a backup gift without learning who the Santa was.
- If someone leaves after the draw, the pairs are repaired automatically. Late joiners are fitted into the draw.

**Privacy, enforced by the server**
- **The organizer can't see who drew whom.** Every API response is built for the person asking. Nothing is sent to the browser and hidden by the UI.
- Wishlist, address and "about me" are shared only with your Santa, unless you choose to share your card or an admin opens all cards to the group.
- Wishlist claims, never-pair choices, sitting out and who reported a message are visible only to the person concerned. In party groups, the list of pairs after the reveal shows who took part.
- Addresses are deleted 30 days after the reveal, everything else after 60. You can delete your account at any time.

**For organizers**
- Invite by link, 6-character code or WhatsApp. Admins approve join requests and can reset the invite link.
- An admin dashboard with counts only: who has joined, opened their match, sent and received. Never the pairs.
- Open every card to the whole group with one switch, for teams where everyone gifts everyone. Members see a notice on their card.
- Co-admins, a budget poll, house rules, member restrict and remove, and moderation of reported messages.

**No ads, no affiliate links, no promo messages. Ever.**

## How it works

1. Create a group, in person or remote, and set the budget, dates and reveal mode.
2. Share the invite link. Admins approve who gets in.
3. Members fill in their card: country (India or the United States; people are only matched within their own), address (required in remote groups), projects, team, wishlist, about me.
4. An admin runs the draw. Each Santa opens their giftee.
5. Santas send hints; giftees guess.
6. Both sides mark the gift as sent and received.
7. In person, everyone finds out who their Santa was on the exchange date. Remote groups open their gifts that day, then send hints and guess until an admin approves the reveal. If nobody does, it happens on its own after the grace period.
8. Santas are revealed at the end. In party mode everyone sees who gave to whom, as hanging reveal cards and a table. With Hint & Guess on and 6 or more people in the draw, they also see who guessed their Santa.

## Tech stack

| Layer | Choice |
|---|---|
| Hosting | One [Cloudflare Worker](https://developers.cloudflare.com/workers/) serves the API and the app |
| API | [Hono](https://hono.dev), TypeScript |
| Database | [Cloudflare D1](https://developers.cloudflare.com/d1/) (SQLite) |
| Web app | React 19, React Router, Tailwind CSS 4, Radix UI, Vite |
| Auth | Google OAuth with PKCE, handled in the Worker |
| Jobs | A Cron Trigger every 30 minutes for reveals and data purges |
| Tests | Vitest with the Cloudflare Workers pool, against a real local D1 |

It runs on the Workers free plan: the draw takes about 4.4 ms of CPU (p95) for 100 members.

```
worker/       API: auth, groups, draw, gifts, thread, game, poll, account, cron
web/          React app (pages/, components/)
migrations/   D1 schema, one numbered file per change
test/         Vitest suites, including a privacy sweep of every read endpoint
docs/wiki/    Contributor docs
```

More in [Architecture](docs/wiki/Architecture.md) and [Privacy rules](docs/wiki/Privacy-rules.md).

## Quick start

Requires Node 22 or newer. No Google account needed locally.

```bash
git clone https://github.com/SriSatyaLokesh/open-secret-santa.git
cd open-secret-santa
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev            # builds the app and starts the Worker on http://localhost:8787
```

`npm run dev` turns on a local-only sign-in: "Sign in with Google" opens a page where you type any email and become that user. Open a second browser profile to play as someone else. It only works on localhost and is never enabled in production.

```bash
npm test               # all tests
npm run typecheck      # API and web
npm run dev:web        # optional: Vite hot reload, alongside npm run dev:api
```

Details: [Local development](docs/wiki/Local-development.md).

## Self-hosting

Fork the repo, set two secrets, deploy. You need a Cloudflare account (the free plan is enough) and a Google Cloud project.

1. Log in to Cloudflare:
   ```bash
   npx wrangler login
   ```
2. Create the database, choosing the location nearest your users:
   ```bash
   npx wrangler d1 create secret-santa --location apac
   ```
   Put the printed id into `database_id` in `wrangler.jsonc`. If Wrangler offers to edit the config for you, answer **no**: it adds a duplicate binding, and the code expects the binding to be named `DB`.
3. In Google Cloud Console, create an OAuth client of type **Web application**.
   - Authorized redirect URIs: `https://<worker>.<your-subdomain>.workers.dev/auth/google/callback` and `http://localhost:8787/auth/google/callback`
   - Scopes: `openid`, `email`, `profile`
   - Publish the consent screen to **In production**. In testing mode users are capped and sign-ins expire after 7 days.
4. Store the credentials as secrets, then set `APP_URL` under `vars` in `wrangler.jsonc` to your Worker URL. Use the same URL in the `og:` tags of `web/index.html` and `web/public/landing/index.html`, or link previews will show no image (`npm test` checks this):
   ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   ```
5. Migrate the remote database and deploy:
   ```bash
   npm run db:migrate:remote && npm run deploy
   ```
   Smoke test: `/api/health` returns `{"ok":true}`, and you can sign in, create a group and delete your account.

Rate limiting needs no setup: the Worker uses two [rate limiting bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) declared in `wrangler.jsonc` (join attempts and writes, per signed-in user). If another Worker on your account already uses namespace `1001` or `1002`, change the `namespace_id`. Day-to-day deploys: [Deploying](docs/wiki/Deploying.md).

## Contributing

Contributions are welcome, from typo fixes to new game modes.

- Start with an issue labelled [good first issue](https://github.com/SriSatyaLokesh/open-secret-santa/labels/good%20first%20issue) or [help wanted](https://github.com/SriSatyaLokesh/open-secret-santa/labels/help%20wanted), or open one to discuss your idea.
- Read [CONTRIBUTING](CONTRIBUTING.md) for the workflow and the [wiki](docs/wiki/Home.md) for how the code fits together.
- Run `npm test` and `npm run typecheck` before you open a pull request. CI runs both.

Two rules are fixed: privacy is enforced by the server (never send a field and hide it in the UI), and no ads, affiliate links or anything that lets an organizer see pairs.

Found a security issue? Please report it privately, as described in [SECURITY](SECURITY.md).

## Docs

- [Contributor wiki](docs/wiki/Home.md): local development, architecture, privacy rules, draw and repair, testing, deploying
- [Design spec](docs/superpowers/specs/2026-12-04-secret-santa-design.md) and later specs in [docs/superpowers/specs](docs/superpowers/specs)
- [Product research](docs/research/): competitor review, about 1,900 app-store reviews and 300 Reddit threads

## License

[MIT](LICENSE). Use it for your team, fork it, host it yourself.
