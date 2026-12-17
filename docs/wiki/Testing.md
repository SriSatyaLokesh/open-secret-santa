# Testing

```bash
npm test
npm run typecheck
```

Tests use Vitest with `@cloudflare/vitest-plugin` (config in `vitest.config.mts`). Each test file gets a real D1 database; `test/setup.ts` applies everything in `migrations/` first. Files live in `test/*.test.ts`, roughly one per area (`draw`, `repair`, `privacy`, `thread`, and so on).

## Writing a test

`test/helpers.ts` has two helpers:

- `createUser(name)` inserts a user and session and returns the user with a `cookie`.
- `api(user, method, path, body?, deps?)` calls the app in-process and returns `{ status, body }`. Pass `null` for a signed-out request. `deps` can override `now`, `rng` or `googleFetch` for deterministic time, randomness and Google. Unless a test says otherwise, the admin of a new group and anyone asking to join are in India; use `addAddresses(groupId)` before drawing a remote group.

```ts
const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const admin = await createUser("Admin");
const res = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
expect(res.status).toBe(200);
const join = await api(await createUser("M1"), "POST", `/api/join/${res.body.code}`, undefined, deps);
expect(join).toEqual({ status: 200, body: { id: res.body.id } });
```

Look at a nearby test file for the exact request bodies.

## Expectations

- Behaviour changes come with a test.
- New endpoints that return group data get a case in `test/privacy.test.ts`. See [Privacy rules](Privacy-rules.md).
- The privacy sweep makes many D1 calls; the test timeout is 20 s.
