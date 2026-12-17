import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const OPTS = [[200, 300], [400, 500], [800, 1000]];

async function setup() {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const m: Awaited<ReturnType<typeof createUser>>[] = [];
  for (let i = 0; i < 4; i++) {
    const u = await createUser(`M${i}`);
    await join(u, r.body.code, deps);
    m.push(u);
  }
  const p = `/api/groups/${r.body.id}/poll`;
  return { admin, m, id: r.body.id as string, p, start: (o: unknown = OPTS) => api(admin, "PUT", p, { options: o }, deps), get: (u: any) => api(u, "GET", p, undefined, deps), vote: (u: any, choice: unknown) => api(u, "PUT", `${p}/vote`, { choice }, deps) };
}

describe("budget poll", () => {
  it("admin starts a poll with 2-4 valid options only", async () => {
    const t = await setup();
    for (const o of [[[1, 2]], [[1, 2], [3, 4], [5, 6], [7, 8], [9, 10]], [[5, 1], [3, 4]], [[0, 5], [3, 4]], [[1, 10_000_001], [3, 4]], [[1.5, 5], [3, 4]], "x"]) expect((await t.start(o)).status).toBe(400);
    expect((await api(t.m[0], "PUT", t.p, { options: OPTS }, deps)).status).toBe(403);
    expect((await t.start([[1, 10_000_000], [3, 4]])).status).toBe(200);
    expect((await t.start()).status).toBe(200);
    expect((await t.get(t.admin)).body).toEqual({ options: OPTS, myVote: null, counts: [0, 0, 0], voted: 0 });
  });

  it("non-voters see no counts; voting reveals totals, changing a vote moves it", async () => {
    const t = await setup();
    await t.start();
    expect((await t.get(t.m[0])).body).toEqual({ options: OPTS, myVote: null, counts: null, voted: 0 });
    expect((await t.vote(t.m[0], 1)).status).toBe(200);
    await t.vote(t.m[1], 1);
    expect((await t.get(t.m[0])).body).toEqual({ options: OPTS, myVote: 1, counts: [0, 2, 0], voted: 2 });
    expect((await t.get(t.m[2])).body.counts).toBeNull();
    await t.vote(t.m[0], 2);
    expect((await t.get(t.m[0])).body).toMatchObject({ myVote: 2, counts: [0, 1, 1], voted: 2 });
    expect((await t.get(t.admin)).body).toMatchObject({ myVote: null, counts: [0, 1, 1] });
  });

  it("bad choice is 400, no poll is 409 no_poll", async () => {
    const t = await setup();
    expect(await t.vote(t.m[0], 0)).toMatchObject({ status: 409, body: { error: { code: "no_poll" } } });
    expect((await api(t.admin, "POST", `${t.p}/apply`, { choice: 0 }, deps)).body.error.code).toBe("no_poll");
    expect((await t.get(t.m[0])).body).toEqual({ options: null, myVote: null, counts: null, voted: 0 });
    await t.start();
    for (const c of [3, -1, 1.5, "1", null]) expect((await t.vote(t.m[0], c)).status).toBe(400);
    expect((await api(t.admin, "POST", `${t.p}/apply`, { choice: 3 }, deps)).status).toBe(400);
  });

  it("apply sets the budget, ends the poll and clears votes; non-admin 403", async () => {
    const t = await setup();
    await t.start();
    await t.vote(t.m[0], 1);
    expect((await api(t.m[0], "POST", `${t.p}/apply`, { choice: 1 }, deps)).status).toBe(403);
    expect((await api(t.admin, "POST", `${t.p}/apply`, { choice: 1 }, deps)).status).toBe(200);
    const g = (await api(t.admin, "GET", `/api/groups/${t.id}`, undefined, deps)).body;
    expect([g.budgetMin, g.budgetMax]).toEqual([400, 500]);
    expect((await t.get(t.admin)).body).toEqual({ options: null, myVote: null, counts: null, voted: 0 });
    expect((await env.DB.prepare("SELECT count(*) n FROM budget_votes WHERE group_id = ?").bind(t.id).first<any>()).n).toBe(0);
  });

  it("DELETE ends the poll without touching the budget; restarting clears votes", async () => {
    const t = await setup();
    await t.start();
    await t.vote(t.m[0], 0);
    expect((await api(t.m[0], "DELETE", t.p, undefined, deps)).status).toBe(403);
    expect((await api(t.admin, "DELETE", t.p, undefined, deps)).status).toBe(204);
    const g = (await api(t.admin, "GET", `/api/groups/${t.id}`, undefined, deps)).body;
    expect([g.budgetMin, g.budgetMax, (await t.get(t.admin)).body.options]).toEqual([1, 2, null]);
    await t.start();
    await t.vote(t.m[0], 0);
    await t.start([[1, 2], [3, 4]]);
    expect((await t.get(t.admin)).body).toEqual({ options: [[1, 2], [3, 4]], myVote: null, counts: [0, 0], voted: 0 });
  });

  it("the draw ends the poll; vote and apply are then 409 group_locked", async () => {
    const t = await setup();
    await t.start();
    await t.vote(t.m[0], 0);
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps)).status).toBe(200);
    expect((await t.get(t.admin)).body.options).toBeNull();
    expect((await env.DB.prepare("SELECT count(*) n FROM budget_votes WHERE group_id = ?").bind(t.id).first<any>()).n).toBe(0);
    expect(await t.vote(t.m[0], 0)).toMatchObject({ status: 409, body: { error: { code: "group_locked" } } });
    expect((await api(t.admin, "POST", `${t.p}/apply`, { choice: 0 }, deps)).body.error.code).toBe("group_locked");
    expect((await t.start()).body.error.code).toBe("group_locked");
  });

  it("a member who leaves takes their vote with them", async () => {
    const t = await setup();
    await t.start();
    await t.vote(t.m[0], 1);
    await t.vote(t.m[1], 1);
    expect((await api(t.m[0], "DELETE", `/api/groups/${t.id}/members/me`, undefined, deps)).status).toBeLessThan(300);
    expect((await t.get(t.admin)).body).toMatchObject({ counts: [0, 1, 0], voted: 1 });
  });
});
