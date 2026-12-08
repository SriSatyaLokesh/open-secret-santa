# Contributing

Thanks for helping. This page is the short version; the [wiki](docs/wiki/Home.md) has the detail.

## Workflow

1. Work starts as a GitHub issue. Larger work is an epic with story issues under it.
2. One branch per story (for example `story/61-contributor-docs`).
3. One pull request per story. PRs are squash merged.
4. Start the next story from a fresh `main`.

Commit messages and PR descriptions carry no AI-tool attribution: no `Co-authored-by` bot trailers and no "Generated with" footers.

## Before you open a PR

```bash
npm test
npm run typecheck
```

Both must pass. Add a test with any behaviour change (see [Testing](docs/wiki/Testing.md)).

## Rules that are not negotiable

- Privacy is enforced by the server. Every API response is built for the viewer; never send a field and hide it in the UI. See [Privacy rules](docs/wiki/Privacy-rules.md).
- No ads, no affiliate links, nothing that lets an organizer see who drew whom.
- If you edit the inline theme script in `web/index.html`, recompute the sha256 in `web/public/_headers`. See [Architecture](docs/wiki/Architecture.md#security-headers).

## Get running

See [Local development](docs/wiki/Local-development.md).
