import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);

/** Group with admin A, B (project X, like A), C (project Y), D (no projects). Everyone has a one-line card and a wishlist item. */
async function setup() {
  const [a, b, c, d] = await Promise.all(["A", "B", "C", "D"].map((n) => createUser(n)));
  const g = await api(a, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const id = g.body.id as string;
  for (const u of [b, c, d]) await join(u, g.body.code, deps);
  const px = (await api(a, "POST", `/api/groups/${id}/projects`, { name: "X" })).body.id;
  const py = (await api(a, "POST", `/api/groups/${id}/projects`, { name: "Y" })).body.id;
  for (const [u, projects] of [[a, [px]], [b, [px]], [c, [py]], [d, []]] as const) {
    await api(u, "PUT", `/api/groups/${id}/me`, { projects, card: { about: `about ${u.name}`, address: `addr ${u.name}` } }, deps);
    await api(u, "POST", `/api/groups/${id}/wishlist`, { title: `wish ${u.name}` });
  }
  const share = (u: typeof a, cardShare: unknown) => api(u, "PUT", `/api/groups/${id}/me`, { cardShare }, deps);
  const seen = async (u: typeof a) => (await api(u, "GET", `/api/groups/${id}/shared-cards`)).body.map((x: any) => x.name);
  return { a, b, c, d, id, px, py, share, seen };
}

describe("card sharing", () => {
  it("defaults to santa: nobody sees anybody", async () => {
    const t = await setup();
    expect((await api(t.a, "GET", `/api/groups/${t.id}/me`)).body.cardShare).toBe("santa");
    for (const u of [t.a, t.b, t.c, t.d]) expect(await t.seen(u)).toEqual([]);
  });

  it("projects: only members sharing a project see it; the caller is never listed", async () => {
    const t = await setup();
    await t.share(t.b, "projects");
    await t.share(t.a, "projects");
    expect(await t.seen(t.a)).toEqual(["B"]);
    expect(await t.seen(t.b)).toEqual(["A"]);
    expect(await t.seen(t.c)).toEqual([]);
    expect(await t.seen(t.d)).toEqual([]);
    // dropping the shared project removes access at once
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { projects: [t.py] }, deps);
    expect(await t.seen(t.a)).toEqual([]);
    expect(await t.seen(t.c)).toEqual(["B"]);
  });

  it("group: every other member sees it, with the exact shape", async () => {
    const t = await setup();
    await t.share(t.b, "group");
    for (const u of [t.a, t.c, t.d]) expect(await t.seen(u)).toEqual(["B"]);
    expect(await t.seen(t.b)).toEqual([]);
    const [x] = (await api(t.c, "GET", `/api/groups/${t.id}/shared-cards`)).body;
    expect(x).toEqual({
      id: t.b.id, name: "B", projects: ["X"], team: null, country: "IN", needsAttention: false,
      card: { about: "about B", allergies: "", pleaseNo: "", address: "addr B", phone: "" },
      wishlist: [{ id: expect.any(String), title: "wish B", link: null, price: null, notes: "", claimed: false, buyingByMe: false }],
    });
  });

  it("a claimed item shows claimed status anonymously without exposing who claimed it", async () => {
    const t = await setup();
    await t.share(t.b, "group");
    const item = (await api(t.b, "GET", `/api/groups/${t.id}/me`)).body.wishlist[0].id;
    await sql("INSERT INTO claims (item_id, santa_id, created_at) VALUES (?, ?, 'x')", item, t.a.id).run();
    const [x] = (await api(t.c, "GET", `/api/groups/${t.id}/shared-cards`)).body;
    expect(Object.keys(x.wishlist[0]).sort()).toEqual(["buyingByMe", "claimed", "id", "link", "notes", "price", "title"]);
    expect(x.wishlist[0]).toMatchObject({ claimed: true, buyingByMe: false });
    expect(JSON.stringify(x)).not.toContain(t.a.id);
  });

  it("a sharer with a blank card and no wishlist is absent", async () => {
    const t = await setup();
    await api(t.d, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group", card: { about: "", address: "" } }, deps);
    const wl = (await api(t.d, "GET", `/api/groups/${t.id}/me`)).body.wishlist[0].id;
    await api(t.d, "DELETE", `/api/groups/${t.id}/wishlist/${wl}`);
    expect(await t.seen(t.a)).toEqual([]);
    await api(t.d, "POST", `/api/groups/${t.id}/wishlist`, { title: "back" });
    expect(await t.seen(t.a)).toEqual(["D"]);
  });

  it("a non-member gets 404; invalid cardShare is a 400 and changes nothing", async () => {
    const t = await setup();
    expect((await api(await createUser("Out"), "GET", `/api/groups/${t.id}/shared-cards`)).status).toBe(404);
    await t.share(t.b, "group");
    for (const v of ["everyone", 1, null, true]) expect((await t.share(t.b, v)).status).toBe(400);
    expect((await api(t.b, "GET", `/api/groups/${t.id}/me`)).body.cardShare).toBe("group");
  });

  it("leaving the group removes access", async () => {
    const t = await setup();
    await t.share(t.b, "group");
    await api(t.c, "DELETE", `/api/groups/${t.id}/members/me`);
    expect((await api(t.c, "GET", `/api/groups/${t.id}/shared-cards`)).status).toBe(404);
  });
  it("sharing is per group: group 1's setting never leaks into group 2", async () => {
    const t = await setup();
    await t.share(t.b, "group");
    const g2 = await api(t.a, "POST", "/api/groups", { name: "T2", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
    const id2 = g2.body.id as string;
    for (const u of [t.b, t.c, t.d]) await join(u, g2.body.code, deps);
    await api(t.b, "PUT", `/api/groups/${id2}/me`, { card: { about: "g2 about", address: "g2 addr B" } }, deps);
    const view2 = (u: typeof t.a) => api(u, "GET", `/api/groups/${id2}/shared-cards`);
    const r = await view2(t.c);
    expect(r.body).toEqual([]);
    expect(JSON.stringify(r.body)).not.toContain("addr B");
    await api(t.b, "PUT", `/api/groups/${id2}/me`, { cardShare: "group" }, deps);
    expect((await view2(t.c)).body.map((x: any) => x.name)).toEqual(["B"]);
    expect(await t.seen(t.c)).toEqual(["B"]);
    const [x] = (await api(t.c, "GET", `/api/groups/${t.id}/shared-cards`)).body;
    expect(x.card.address).toBe("addr B");
  });

  it("a sharer who left the group is no longer listed", async () => {
    const t = await setup();
    await t.share(t.b, "group");
    expect(await t.seen(t.a)).toEqual(["B"]);
    expect((await api(t.b, "DELETE", `/api/groups/${t.id}/members/me`)).status).toBeLessThan(300);
    const r = await api(t.a, "GET", `/api/groups/${t.id}/shared-cards`);
    expect(r.body).toEqual([]);
    expect(JSON.stringify(r.body)).not.toContain(t.b.id);
  });

  it("open cards: an admin shows every card, saved addresses included; closing brings back each member's own choice", async () => {
    const t = await setup();
    const open = (u: typeof t.a, openCards: unknown) => api(u, "PATCH", `/api/groups/${t.id}`, { openCards }, deps);
    const other = (await api(t.a, "POST", "/api/groups", { name: "T2", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps)).body;
    await join(t.b, other.code, deps);
    await api(t.b, "PUT", `/api/groups/${other.id}/me`, { card: { address: "other" } }, deps);
    await t.share(t.b, "projects");
    expect((await open(t.b, true)).status).toBe(403);
    for (const v of ["yes", 1, null]) expect((await open(t.a, v)).status).toBe(400);
    expect(await t.seen(t.c)).toEqual([]);

    expect((await open(t.a, true)).status).toBe(200);
    expect((await api(t.c, "GET", `/api/groups/${t.id}`)).body.openCards).toBe(true);
    expect(await t.seen(t.c)).toEqual(["A", "B", "D"]);
    expect((await api(t.c, "GET", `/api/groups/${t.id}/shared-cards`)).body.map((x: any) => x.card.address)).toEqual(["addr A", "addr B", "addr D"]);
    expect((await api(t.a, "GET", `/api/groups/${other.id}/shared-cards`)).body).toEqual([]); // this group only
    await sql("UPDATE group_members SET restricted = 1 WHERE group_id = ? AND user_id = ?", t.id, t.d.id).run();
    expect(await t.seen(t.c)).toEqual(["A", "B"]);
    expect((await api(t.d, "GET", `/api/groups/${t.id}/shared-cards`)).status).toBe(403);

    await api(t.a, "PATCH", `/api/groups/${t.id}`, { name: "Renamed" }, deps); // a save that doesn't mention it leaves it open
    expect(await t.seen(t.c)).toEqual(["A", "B"]);
    expect((await api(t.b, "GET", `/api/groups/${t.id}/me`)).body.cardShare).toBe("projects");
    expect((await open(t.a, false)).status).toBe(200);
    expect(await t.seen(t.c)).toEqual([]);
    expect(await t.seen(t.a)).toEqual(["B"]);
  });

  it("members can see when cards were last opened, also after they are closed again", async () => {
    const t = await setup();
    const patch = (b: object, day: string) => api(t.a, "PATCH", `/api/groups/${t.id}`, b, { now: () => new Date(`${day}T10:00:00Z`) });
    const since = async () => (await api(t.b, "GET", `/api/groups/${t.id}`)).body.cardsOpenedAt;
    expect(await since()).toBeNull();
    await patch({ openCards: false }, "2026-12-01");
    expect(await since()).toBeNull();
    await patch({ openCards: true }, "2026-12-02");
    expect(await since()).toBe("2026-12-02T10:00:00.000Z");
    await patch({ openCards: true, name: "Renamed" }, "2026-12-03"); // already open
    await patch({ openCards: false }, "2026-12-04");
    await patch({ name: "Again" }, "2026-12-05");
    expect(await since()).toBe("2026-12-02T10:00:00.000Z");
    await patch({ openCards: true }, "2026-12-06");
    expect(await since()).toBe("2026-12-06T10:00:00.000Z");
  });
});
