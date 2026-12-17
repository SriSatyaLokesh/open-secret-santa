import { describe, expect, it } from "vitest";
import { api, createUser, join as joinCode } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };

async function setup() {
  const admin = await createUser("Admin");
  const g = await api(admin, "POST", "/api/groups", { name: "Team", budgetMin: 500, budgetMax: 1000, exchangeDate: "2026-12-24" }, deps);
  const id = g.body.id as string;
  const code = g.body.code as string;
  const members = [];
  for (let i = 1; i <= 4; i++) {
    const u = await createUser(`M${i}`);
    await joinCode(u, code, deps);
    members.push(u);
  }
  return { admin, id, code, members };
}

describe("board draw readiness", () => {
  it("notFilled counts playing members with no wishlist and no non-empty card text, excluding sitters", async () => {
    const { admin, id, code, members } = await setup();
    const board = () => api(admin, "GET", `/api/groups/${id}/board`, undefined, deps).then((r) => r.body);

    expect(await board()).toMatchObject({ joined: 5, sittingOut: 0, notFilled: 5 });

    await api(members[0], "PUT", `/api/groups/${id}/me`, { card: { about: "Reads sci-fi" } }, deps);
    expect((await board()).notFilled).toBe(4);

    await api(members[1], "PUT", `/api/groups/${id}/me`, { card: { allergies: "Peanuts" } }, deps);
    expect((await board()).notFilled).toBe(3);

    await api(members[2], "PUT", `/api/groups/${id}/me`, { card: { pleaseNo: "Mugs" } }, deps);
    expect((await board()).notFilled).toBe(2);

    // Whitespace-only address still counts as empty; non-empty address counts as filled.
    await api(members[3], "PUT", `/api/groups/${id}/me`, { card: { address: "   " } }, deps);
    expect((await board()).notFilled).toBe(2);
    await api(members[3], "PUT", `/api/groups/${id}/me`, { card: { address: "123 Main St" } }, deps);
    expect((await board()).notFilled).toBe(1);

    // Wishlist item alone marks the card filled.
    await api(admin, "POST", `/api/groups/${id}/wishlist`, { title: "Coffee beans" }, deps);
    expect((await board()).notFilled).toBe(0);

    // A sitter with an empty card and no wishlist must not increase notFilled.
    const sitter = await createUser("Sitter");
    await joinCode(sitter, code, deps);
    expect((await board()).notFilled).toBe(1);
    await api(sitter, "PUT", `/api/groups/${id}/me`, { sitOut: true }, deps);
    expect(await board()).toMatchObject({ joined: 6, sittingOut: 1, notFilled: 0 });
  });

  it("pendingRequests tracks waiting join requests across ask, approve, and decline", async () => {
    const { admin, id, code } = await setup();
    const otherAdmin = await createUser("OtherAdmin");
    const other = await api(otherAdmin, "POST", "/api/groups", { name: "Other", budgetMin: 500, budgetMax: 1000, exchangeDate: "2026-12-24" }, deps);
    const board = () => api(admin, "GET", `/api/groups/${id}/board`, undefined, deps).then((r) => r.body);

    expect((await board()).pendingRequests).toBe(0);

    const reqA = await createUser("ReqA");
    const reqB = await createUser("ReqB");
    const reqOther = await createUser("ReqOther");
    expect((await api(reqA, "POST", `/api/join/${code}`, { country: "IN" }, deps)).status).toBe(202);
    expect((await api(reqB, "POST", `/api/join/${code}`, { country: "IN" }, deps)).status).toBe(202);
    expect((await api(reqOther, "POST", `/api/join/${other.body.code}`, { country: "IN" }, deps)).status).toBe(202);

    expect((await board()).pendingRequests).toBe(2);

    expect((await api(admin, "POST", `/api/groups/${id}/join-requests/${reqA.id}/approve`, undefined, deps)).status).toBe(200);
    expect(await board()).toMatchObject({ joined: 6, pendingRequests: 1, notFilled: 6 });

    expect((await api(admin, "POST", `/api/groups/${id}/join-requests/${reqB.id}/decline`, undefined, deps)).status).toBe(200);
    expect(await board()).toMatchObject({ joined: 6, pendingRequests: 0 });
  });
});
