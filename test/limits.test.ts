import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const grp = (over: object = {}) => ({ name: "Team", budgetMin: 500, budgetMax: 1000, exchangeDate: "2026-12-24", ...over });
const limit = { status: 409, body: { error: { code: "limit_reached", message: expect.any(String) } } };

// Note: these tests do ~50 writes per user against the 60/min WRITE_RL; adding writes may trip 429.
describe("write limits", () => {
  it("61st write in a minute is 429 rate_limited, GETs still 200", async () => {
    const u = await createUser("Burst");
    for (let i = 0; i < 60; i++) expect((await api(u, "DELETE", "/api/groups/x/wishlist/y")).status).not.toBe(429);
    expect(await api(u, "DELETE", "/api/groups/x/wishlist/y")).toEqual({ status: 429, body: { error: { code: "rate_limited", message: expect.any(String) } } });
    expect((await api(u, "GET", "/api/groups")).status).toBe(200);
    expect((await api(await createUser("Other"), "POST", "/api/groups", grp(), deps)).status).toBe(200);
  });

  it("a user can be admin of at most 20 groups", async () => {
    const u = await createUser("Many");
    for (let i = 0; i < 20; i++) expect((await api(u, "POST", "/api/groups", grp(), deps)).status).toBe(200);
    expect(await api(u, "POST", "/api/groups", grp(), deps)).toEqual(limit);
    expect((await api(u, "GET", "/api/groups")).body).toHaveLength(20);
  });

  it("a group holds at most 50 projects; re-adding an existing name still returns it", async () => {
    const u = await createUser("Proj");
    const id = (await api(u, "POST", "/api/groups", grp(), deps)).body.id;
    const code = (await api(u, "GET", `/api/groups/${id}`)).body.code;
    const members = [u];
    for (let m = 1; m < 6; m++) { const x = await createUser(`Proj${m}`); await join(x, code); members.push(x); }
    for (let i = 0; i < 50; i++) expect((await api(members[i % 5], "POST", `/api/groups/${id}/projects`, { name: `P${i}` })).status).toBe(200);
    expect(await api(members[5], "POST", `/api/groups/${id}/projects`, { name: "P51" })).toEqual(limit);
    const again = await api(members[5], "POST", `/api/groups/${id}/projects`, { name: "p0" });
    expect(again).toEqual({ status: 200, body: { id: expect.any(String), name: "P0" } });
  });

  it("a member adds at most 10 new projects per group; others are unaffected", async () => {
    const a = await createUser("PA"), b = await createUser("PB");
    const id = (await api(a, "POST", "/api/groups", grp(), deps)).body.id;
    const code = (await api(a, "GET", `/api/groups/${id}`)).body.code;
    await join(b, code);
    for (let i = 0; i < 10; i++) expect((await api(a, "POST", `/api/groups/${id}/projects`, { name: `A${i}` })).status).toBe(200);
    expect((await api(a, "POST", `/api/groups/${id}/projects`, { name: "A10" })).body.error.code).toBe("limit_reached");
    expect((await api(a, "POST", `/api/groups/${id}/projects`, { name: "a0" })).status).toBe(200);
    expect((await api(b, "POST", `/api/groups/${id}/projects`, { name: "B0" })).status).toBe(200);
  });

  it("a member holds at most 50 wishlist items per group", async () => {
    const u = await createUser("Wish");
    const id = (await api(u, "POST", "/api/groups", grp(), deps)).body.id;
    for (let i = 0; i < 50; i++) expect((await api(u, "POST", `/api/groups/${id}/wishlist`, { title: `T${i}` })).status).toBe(200);
    expect(await api(u, "POST", `/api/groups/${id}/wishlist`, { title: "one more" })).toEqual(limit);
  });

  it("a group already past its caps still reads, deletes and re-adds, but refuses new inserts", async () => {
    const u = await createUser("Over");
    const id = (await api(u, "POST", "/api/groups", grp(), deps)).body.id;
    const db = env.DB;
    await db.batch([
      ...Array.from({ length: 55 }, (_, i) => db.prepare("INSERT INTO projects (id, group_id, name, added_by) VALUES (?, ?, ?, ?)").bind(`op${i}`, id, `Old${i}`, i < 12 ? u.id : null)),
      ...Array.from({ length: 55 }, (_, i) => db.prepare("INSERT INTO wishlist_items (id, group_id, user_id, title, created_at) VALUES (?, ?, ?, ?, ?)").bind(`ow${i}`, id, u.id, `W${i}`, "2026-12-01T00:00:00Z")),
    ]);
    expect((await api(u, "GET", `/api/groups/${id}/projects`)).body).toHaveLength(55);
    expect((await api(u, "GET", `/api/groups/${id}/me`)).status).toBe(200);
    expect((await api(u, "DELETE", `/api/groups/${id}/wishlist/ow0`)).status).toBe(200);
    expect(await api(u, "POST", `/api/groups/${id}/projects`, { name: "old0" })).toEqual({ status: 200, body: { id: "op0", name: "Old0" } });
    expect(await api(u, "POST", `/api/groups/${id}/projects`, { name: "Brand new" })).toEqual(limit);
    expect(await api(u, "POST", `/api/groups/${id}/wishlist`, { title: "Brand new" })).toEqual(limit);
  });

  it("exchangeDate more than 366 days ahead is rejected", async () => {
    const u = await createUser("Far");
    expect((await api(u, "POST", "/api/groups", grp({ exchangeDate: "2027-12-02" }), deps)).status).toBe(200);
    const r = await api(u, "POST", "/api/groups", grp({ exchangeDate: "2027-12-03" }), deps);
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/exchangeDate/);
  });

  it("301st GET in a minute is 429 rate_limited per user; health stays 200", async () => {
    const u = await createUser("ReadBurst");
    for (let i = 0; i < 300; i++) expect((await api(u, "GET", "/api/me")).status).toBe(200);
    expect(await api(u, "GET", "/api/me")).toEqual({ status: 429, body: { error: { code: "rate_limited", message: expect.any(String) } } });
    expect((await api(await createUser("ReadOther"), "GET", "/api/me")).status).toBe(200);
    expect((await api(null, "GET", "/api/health")).status).toBe(200);
  });

  it("6th draw in a minute is 429 rate_limited per user", async () => {
    const admin = await createUser("DrawBurst");
    const g = (await api(admin, "POST", "/api/groups", grp(), deps)).body;
    for (let i = 0; i < 3; i++) await join(await createUser(`DB${i}`), g.code, deps);
    for (let i = 0; i < 5; i++) expect((await api(admin, "POST", `/api/groups/${g.id}/draw`, undefined, deps)).status).toBe(200);
    expect(await api(admin, "POST", `/api/groups/${g.id}/draw`, undefined, deps)).toEqual({ status: 429, body: { error: { code: "rate_limited", message: expect.any(String) } } });
    const other = await createUser("DrawOther");
    const g2 = (await api(other, "POST", "/api/groups", grp(), deps)).body;
    for (let i = 0; i < 3; i++) await join(await createUser(`DO${i}`), g2.code, deps);
    expect((await api(other, "POST", `/api/groups/${g2.id}/draw`, undefined, deps)).status).toBe(200);
  });

  it("budgets and wishlist prices are capped at 10,000,000", async () => {
    const u = await createUser("Cap");
    const g = await api(u, "POST", "/api/groups", grp({ budgetMax: 10_000_000 }), deps);
    expect(g.status).toBe(200);
    expect((await api(u, "POST", "/api/groups", grp({ budgetMax: 10_000_001 }), deps)).status).toBe(400);
    expect((await api(u, "POST", "/api/groups", grp({ budgetMin: 10_000_001, budgetMax: 10_000_001 }), deps)).status).toBe(400);
    expect((await api(u, "PATCH", `/api/groups/${g.body.id}`, { budgetMax: 10_000_001 }, deps)).status).toBe(400);
    const w = await api(u, "POST", `/api/groups/${g.body.id}/wishlist`, { title: "Max", price: 10_000_000 });
    expect(w.status).toBe(200);
    expect((await api(u, "POST", `/api/groups/${g.body.id}/wishlist`, { title: "TooMuch", price: 10_000_001 })).status).toBe(400);
    expect((await api(u, "PATCH", `/api/groups/${g.body.id}/wishlist/${w.body.id}`, { price: 10_000_001 })).status).toBe(400);
  });
});
