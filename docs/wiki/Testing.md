# Testing

```bash
npm test
npm run typecheck
```

Tests use Vitest with `@cloudflare/vitest-plugin` (config in `vitest.config.mts`). Each test file gets a real D1 database; `test/setup.ts` applies everything in `migrations/` first. Files live in `test/*.test.ts`, roughly one per area (`draw`, `repair`, `privacy`, `thread`, and so on).

## Writing a test

`test/helpers.ts` has two helpers:

- `createUser(name)` inserts a user and session and returns the user with a `cookie`.
- `api(user, method, path, body?, deps?)` calls the app in-process and returns `{ status, body }`. Pass `null` for a signed-out request. `deps` can override `now`, `rng` or `googleFetch` for deterministic time, randomness and Google.

```ts
const admin = await createUser("Asha");
const res = await api(admin, "POST", "/api/groups", { /* ... */ });
expect(res.status).toBe(200);
```

Look at a nearby test file for the exact request bodies.

## Expectations

- Behaviour changes come with a test.
- New endpoints that return group data get a case in `test/privacy.test.ts`. See [Privacy rules](Privacy-rules.md).
- The privacy sweep makes many D1 calls; the test timeout is 20 s.
