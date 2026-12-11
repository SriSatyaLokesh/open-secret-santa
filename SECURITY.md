# Security policy

Open Secret Santa keeps a promise: nobody, not even the organizer, sees who drew whom before the reveal. A bug that breaks that promise, or exposes someone's wishlist, address or messages, is a security issue.

## Reporting a vulnerability

Please **don't open a public issue**. Report it privately through [GitHub's private vulnerability reporting](https://github.com/SriSatyaLokesh/open-secret-santa/security/advisories/new).

Include what an attacker can see or do, and the steps to reproduce. Test only with your own accounts and groups, on a local copy where you can (`npm run dev` has a local sign-in).

You'll get a reply within a week. Fixes are released on `main` and deployed to the live app; reporters are credited in the advisory unless they'd rather not be.

## Scope

In scope: this repository and the live app at https://secret-santa.srisatyalokesh2-12.workers.dev.

Especially interesting:
- Learning who drew whom, who sits out, never-pair choices, or who wrote a reported message
- Reading another member's card, wishlist claims or thread
- Acting on a group you're not a member or admin of
- Sign-in or session problems

Out of scope: denial of service, rate-limit tuning, and reports from automated scanners without a demonstrated impact.

## Supported versions

Only the latest `main` is supported.
