import { describe, expect, it } from "vitest";
import { api, createUser } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const grp = (over: object = {}) => ({ name: "Team", budgetMin: 500, budgetMax: 1000, exchangeDate: "2026-12-24", ...over });
const limit = { status: 409, body: { error: { code: "limit_reached", message: expect.any(String) } } };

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
    for (let i = 0; i < 50; i++) expect((await api(u, "POST", `/api/groups/${id}/projects`, { name: `P${i}` })).status).toBe(200);
    expect(await api(u, "POST", `/api/groups/${id}/projects`, { name: "P51" })).toEqual(limit);
    const again = await api(u, "POST", `/api/groups/${id}/projects`, { name: "p0" });
    expect(again).toEqual({ status: 200, body: { id: expect.any(String), name: "P0" } });
  });

  it("a member holds at most 50 wishlist items per group", async () => {
    const u = await createUser("Wish");
    const id = (await api(u, "POST", "/api/groups", grp(), deps)).body.id;
    for (let i = 0; i < 50; i++) expect((await api(u, "POST", `/api/groups/${id}/wishlist`, { title: `T${i}` })).status).toBe(200);
    expect(await api(u, "POST", `/api/groups/${id}/wishlist`, { title: "one more" })).toEqual(limit);
  });

  it("exchangeDate more than 366 days ahead is rejected", async () => {
    const u = await createUser("Far");
    expect((await api(u, "POST", "/api/groups", grp({ exchangeDate: "2027-12-02" }), deps)).status).toBe(200);
    const r = await api(u, "POST", "/api/groups", grp({ exchangeDate: "2027-12-03" }), deps);
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/exchangeDate/);
  });
});
