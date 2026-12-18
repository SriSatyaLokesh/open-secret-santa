import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);

async function setup(groupType: "remote" | "in_person" = "remote") {
  const [a, b, c] = await Promise.all(["Alice", "Bob", "Cara"].map((n) => createUser(n)));
  const g = await api(a, "POST", "/api/groups", {
    name: "G",
    budgetMin: 100,
    budgetMax: 500,
    exchangeDate: "2026-12-24",
    groupType,
    ...(groupType === "remote" ? { revealDate: "2026-12-30" } : {}),
  }, deps);
  expect(g.status).toBe(200);
  const id = g.body.id as string;
  for (const u of [b, c]) await join(u, g.body.code, deps);
  return { a, b, c, id, code: g.body.code as string };
}

describe("GET /api/groups/:id/shared-summary", () => {
  it("counts filled and total non-restricted members and shapes incomplete strictly without the caller", async () => {
    const t = await setup();
    const p1 = (await api(t.a, "POST", `/api/groups/${t.id}/projects`, { name: "Alpha" })).body.id;
    const p2 = (await api(t.a, "POST", `/api/groups/${t.id}/projects`, { name: "Beta" })).body.id;
    // Alice (caller) is blank; Bob has a card field; Cara is blank with team & projects
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { card: { about: "Likes coffee" } }, deps);
    await api(t.c, "PUT", `/api/groups/${t.id}/me`, { team: "Design", projects: [p2, p1] }, deps);

    const res = await api(t.a, "GET", `/api/groups/${t.id}/shared-summary`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      filledCount: 1,
      totalCount: 3,
      incomplete: [
        { id: t.c.id, name: "Cara", team: "Design", projects: ["Alpha", "Beta"] },
      ],
    });
    expect(Object.keys(res.body.incomplete[0]).sort()).toEqual(["id", "name", "projects", "team"]);
  });

  it("treats any trimmed non-empty card field or wishlist item as filled", async () => {
    const t = await setup();
    // Alice has only whitespace in member_cards (via SQL) -> still incomplete
    await sql("INSERT INTO member_cards (group_id, user_id, about) VALUES (?, ?, '   ')", t.id, t.a.id).run();
    // Bob has only a wishlist item -> filled
    await api(t.b, "POST", `/api/groups/${t.id}/wishlist`, { title: "Mug" });
    // Cara has only pleaseNo -> filled
    await api(t.c, "PUT", `/api/groups/${t.id}/me`, { card: { pleaseNo: "No candles" } }, deps);

    const res = await api(t.b, "GET", `/api/groups/${t.id}/shared-summary`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      filledCount: 2,
      totalCount: 3,
      incomplete: [{ id: t.a.id, name: "Alice", team: null, projects: [] }],
    });
  });

  it("keeps blank-card members excluded from shared-cards even when cardShare is group", async () => {
    const t = await setup();
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group" }, deps);
    const cards = await api(t.a, "GET", `/api/groups/${t.id}/shared-cards`);
    expect(cards.status).toBe(200);
    expect(cards.body).toEqual([]);
  });

  it("excludes restricted members from counts and incomplete, and enforces 403/404", async () => {
    const t = await setup();
    const d = await createUser("Dave");
    await join(d, t.code, deps);
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { card: { about: "hi" } }, deps);
    // Restrict Dave (blank) and Bob (filled? no, keep Dave restricted)
    await sql("UPDATE group_members SET restricted = 1 WHERE group_id = ? AND user_id = ?", t.id, d.id).run();

    const res = await api(t.a, "GET", `/api/groups/${t.id}/shared-summary`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      filledCount: 1,
      totalCount: 3,
      incomplete: [{ id: t.c.id, name: "Cara", team: null, projects: [] }],
    });

    expect((await api(d, "GET", `/api/groups/${t.id}/shared-summary`)).status).toBe(403);
    const outsider = await createUser("Outsider");
    expect((await api(outsider, "GET", `/api/groups/${t.id}/shared-summary`)).status).toBe(404);
  });
});

describe("GET /api/groups/:id/shared-cards needsAttention", () => {
  it("is true in remote groups before reveal when country, address, or phone is missing, and false when all 3 are filled", async () => {
    const t = await setup("remote");
    // Bob: missing phone
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group", card: { address: "123 St" } }, deps);
    // Cara: all 3 filled (country is IN from join)
    await api(t.c, "PUT", `/api/groups/${t.id}/me`, {
      cardShare: "group",
      card: { address: "456 Ave", phone: "9876543210" },
    }, deps);

    const cards = (await api(t.a, "GET", `/api/groups/${t.id}/shared-cards`)).body as any[];
    expect(cards.find((x) => x.id === t.b.id).needsAttention).toBe(true);
    expect(cards.find((x) => x.id === t.c.id).needsAttention).toBe(false);

    // Missing country -> needsAttention true even if address and phone are filled
    await sql("UPDATE group_members SET country = NULL WHERE group_id = ? AND user_id = ?", t.id, t.c.id).run();
    const cardsNoCountry = (await api(t.a, "GET", `/api/groups/${t.id}/shared-cards`)).body as any[];
    expect(cardsNoCountry.find((x) => x.id === t.c.id).needsAttention).toBe(true);
  });

  it("is false after reveal, when sat_out = 1, or in in_person groups", async () => {
    const t = await setup("remote");
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group", card: { about: "hi" }, sitOut: true }, deps);
    await api(t.c, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group", card: { about: "yo" } }, deps);

    // Before reveal: sat_out Bob is false, active Cara (missing addr/phone) is true
    const before = (await api(t.a, "GET", `/api/groups/${t.id}/shared-cards`)).body as any[];
    expect(before.find((x) => x.id === t.b.id).needsAttention).toBe(false);
    expect(before.find((x) => x.id === t.c.id).needsAttention).toBe(true);

    // After reveal: Cara becomes false
    await sql("UPDATE groups SET draw_state = 'revealed' WHERE id = ?", t.id).run();
    const after = (await api(t.a, "GET", `/api/groups/${t.id}/shared-cards`)).body as any[];
    expect(after.find((x) => x.id === t.c.id).needsAttention).toBe(false);

    // In-person group: false even with missing address/phone
    const t2 = await setup("in_person");
    await api(t2.b, "PUT", `/api/groups/${t2.id}/me`, { cardShare: "group", card: { about: "in person" } }, deps);
    const inPerson = (await api(t2.a, "GET", `/api/groups/${t2.id}/shared-cards`)).body as any[];
    expect(inPerson.find((x) => x.id === t2.b.id).needsAttention).toBe(false);
  });
});
