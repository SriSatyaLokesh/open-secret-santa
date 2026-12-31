import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };

async function setup() {
  const [a, b, c, d] = await Promise.all(["A", "B", "C", "D"].map((n) => createUser(n)));
  const g = await api(a, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const id = g.body.id as string;
  for (const u of [b, c, d]) await join(u, g.body.code, deps);
  const px = (await api(a, "POST", `/api/groups/${id}/projects`, { name: "X" })).body.id as string;
  const py = (await api(a, "POST", `/api/groups/${id}/projects`, { name: "Y" })).body.id as string;
  const items: Record<string, string> = {};
  for (const [u, projects] of [[a, [px]], [b, [px]], [c, [py]], [d, []]] as const) {
    await api(u, "PUT", `/api/groups/${id}/me`, { projects, card: { about: `about ${u.name}` } }, deps);
    items[u.id] = (await api(u, "POST", `/api/groups/${id}/wishlist`, { title: `wish ${u.name}` })).body.id;
  }
  return { a, b, c, d, id, code: g.body.code as string, px, py, items };
}

const wishOf = async (u: { cookie: string }, gid: string, ownerId: string) => {
  const r = await api(u, "GET", `/api/groups/${gid}/shared-cards`, undefined, deps);
  return r.body.find((x: any) => x.id === ownerId)?.wishlist[0];
};

describe("shared wishlist claims", () => {
  it("viewing shared cards (group, projects, open_cards) and claiming before draw stays anonymous to viewers and invisible to the owner", async () => {
    const t = await setup();
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group" }, deps);
    await api(t.c, "PUT", `/api/groups/${t.id}/me`, { cardShare: "projects" }, deps);
    await api(t.d, "PUT", `/api/groups/${t.id}/me`, { projects: [t.py] }, deps);

    expect(await wishOf(t.c, t.id, t.b.id)).toMatchObject({ id: t.items[t.b.id], claimed: false, buyingByMe: false });
    expect(await wishOf(t.d, t.id, t.c.id)).toMatchObject({ id: t.items[t.c.id], claimed: false, buyingByMe: false });

    // Claiming via group share before draw
    const claimB = await api(t.c, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.b.id] }, deps);
    expect([claimB.status, claimB.body]).toEqual([201, { ok: true }]);
    // Idempotent repeat claim by same user
    expect((await api(t.c, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.b.id] }, deps)).status).toBe(200);

    // Claimer sees buyingByMe: true, claimed: true; another viewer sees claimed: true, buyingByMe: false, no claimer id
    expect(await wishOf(t.c, t.id, t.b.id)).toMatchObject({ claimed: true, buyingByMe: true });
    const dView = await api(t.d, "GET", `/api/groups/${t.id}/shared-cards`, undefined, deps);
    const bCard = dView.body.find((x: any) => x.id === t.b.id);
    expect(bCard.wishlist[0]).toMatchObject({ claimed: true, buyingByMe: false });
    expect(JSON.stringify(bCard)).not.toContain(t.c.id);

    // Claiming via projects share
    expect((await api(t.d, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.c.id] }, deps)).status).toBe(201);
    expect(await wishOf(t.d, t.id, t.c.id)).toMatchObject({ claimed: true, buyingByMe: true });

    // Claiming via open_cards
    await api(t.a, "PATCH", `/api/groups/${t.id}`, { openCards: true }, deps);
    expect(await wishOf(t.b, t.id, t.a.id)).toMatchObject({ claimed: false, buyingByMe: false });
    expect((await api(t.b, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.a.id] }, deps)).status).toBe(201);
    expect(await wishOf(t.c, t.id, t.a.id)).toMatchObject({ claimed: true, buyingByMe: false });

    // Owner cannot claim own item and sees no claim fields on /me or PATCH /wishlist
    expect((await api(t.b, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.b.id] }, deps)).status).toBe(404);
    const meB = await api(t.b, "GET", `/api/groups/${t.id}/me`, undefined, deps);
    expect(Object.keys(meB.body.wishlist[0]).sort()).toEqual(["id", "link", "notes", "price", "title"]);
    const patchB = await api(t.b, "PATCH", `/api/groups/${t.id}/wishlist/${t.items[t.b.id]}`, { title: "wish B2" }, deps);
    expect(Object.keys(patchB.body).sort()).toEqual(["id", "link", "notes", "price", "title"]);
  });

  it("collision returns 409 already_claimed and unclaim only removes caller's own claim within the group", async () => {
    const t = await setup();
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group" }, deps);
    const itemId = t.items[t.b.id];

    expect((await api(t.c, "POST", `/api/groups/${t.id}/claims`, { itemId }, deps)).status).toBe(201);
    const collide = await api(t.d, "POST", `/api/groups/${t.id}/claims`, { itemId }, deps);
    expect([collide.status, collide.body.error]).toEqual([409, { code: "already_claimed", message: "Someone else is already gifting this" }]);

    // Second viewer DELETE leaves first claim intact
    expect((await api(t.d, "DELETE", `/api/groups/${t.id}/claims/${itemId}`, undefined, deps)).status).toBe(204);
    expect(await wishOf(t.c, t.id, t.b.id)).toMatchObject({ claimed: true, buyingByMe: true });
    expect(await wishOf(t.d, t.id, t.b.id)).toMatchObject({ claimed: true, buyingByMe: false });

    // DELETE from a different group does not delete claim in this group
    const g2 = await api(t.c, "POST", "/api/groups", { name: "G2", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
    expect((await api(t.c, "DELETE", `/api/groups/${g2.body.id}/claims/${itemId}`, undefined, deps)).status).toBe(204);
    expect(await wishOf(t.c, t.id, t.b.id)).toMatchObject({ claimed: true, buyingByMe: true });

    // First viewer DELETE releases it
    expect((await api(t.c, "DELETE", `/api/groups/${t.id}/claims/${itemId}`, undefined, deps)).status).toBe(204);
    expect(await wishOf(t.d, t.id, t.b.id)).toMatchObject({ claimed: false, buyingByMe: false });
    expect((await api(t.d, "POST", `/api/groups/${t.id}/claims`, { itemId }, deps)).status).toBe(201);
  });

  it("enforces access boundaries: non-shared, dropped project, restricted, and leaving group", async () => {
    const t = await setup();
    // Non-shared (card_share = 'santa') returns 404
    expect((await api(t.c, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.b.id] }, deps)).status).toBe(404);

    // Dropping shared project blocks new claims
    await api(t.a, "PUT", `/api/groups/${t.id}/me`, { cardShare: "projects" }, deps);
    expect((await api(t.b, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.a.id] }, deps)).status).toBe(201);
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { projects: [t.py] }, deps);
    expect((await api(t.b, "DELETE", `/api/groups/${t.id}/claims/${t.items[t.a.id]}`, undefined, deps)).status).toBe(204);
    expect((await api(t.b, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.a.id] }, deps)).status).toBe(404);

    // Restricted owner's item cannot be claimed
    await api(t.d, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group" }, deps);
    await api(t.a, "POST", `/api/groups/${t.id}/members/${t.d.id}/restrict`, undefined, deps);
    expect((await api(t.c, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.d.id] }, deps)).status).toBe(404);

    // Leaving the group clears the leaver's shared claim
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group" }, deps);
    expect((await api(t.c, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.b.id] }, deps)).status).toBe(201);
    expect(await wishOf(t.a, t.id, t.b.id)).toMatchObject({ claimed: true, buyingByMe: false });
    expect((await api(t.c, "DELETE", `/api/groups/${t.id}/members/me`, undefined, deps)).status).toBe(200);
    expect(await wishOf(t.a, t.id, t.b.id)).toMatchObject({ claimed: false, buyingByMe: false });
  });

  it("interplays with Santa /giftee: Santa claim shows on shared-cards and Shared claim shows on /giftee with 409 collision", async () => {
    const t = await setup();
    // Everyone shares card to group so Santa and colleagues see shared cards
    for (const u of [t.a, t.b, t.c, t.d]) await api(u, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group" }, deps);
    await api(t.a, "POST", `/api/groups/${t.id}/draw`, undefined, deps);

    const santa = t.a;
    const gifteeRes = await api(santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    const gifteeId = gifteeRes.body.giftee.id as string;
    const gifteeItem = gifteeRes.body.giftee.wishlist[0].id as string;
    const colleague = [t.b, t.c, t.d].find((u) => u.id !== gifteeId)!;

    // Colleague claims via Shared -> Santa sees claimed: true, buyingByMe: false on /giftee and gets 409
    expect((await api(colleague, "POST", `/api/groups/${t.id}/claims`, { itemId: gifteeItem }, deps)).status).toBe(201);
    const santaView = await api(santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect(santaView.body.giftee.wishlist[0]).toMatchObject({ id: gifteeItem, claimed: true, buyingByMe: false });
    const santaCollide = await api(santa, "POST", `/api/groups/${t.id}/claims`, { itemId: gifteeItem }, deps);
    expect([santaCollide.status, santaCollide.body.error.code]).toEqual([409, "already_claimed"]);

    // Colleague unclaims, Santa claims -> colleague sees claimed: true, buyingByMe: false on /shared-cards and gets 409
    await api(colleague, "DELETE", `/api/groups/${t.id}/claims/${gifteeItem}`, undefined, deps);
    expect((await api(santa, "POST", `/api/groups/${t.id}/claims`, { itemId: gifteeItem }, deps)).status).toBe(201);
    expect(await wishOf(colleague, t.id, gifteeId)).toMatchObject({ id: gifteeItem, claimed: true, buyingByMe: false });
    const colCollide = await api(colleague, "POST", `/api/groups/${t.id}/claims`, { itemId: gifteeItem }, deps);
    expect([colCollide.status, colCollide.body.error.code]).toEqual([409, "already_claimed"]);
  });

  it("first draw preserves pre-draw Shared claims, while re-draw clears stale claims", async () => {
    const t = await setup();
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group" }, deps);
    expect((await api(t.c, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.b.id] }, deps)).status).toBe(201);

    // First draw (open -> drawn) preserves pre-draw claim
    expect((await api(t.a, "POST", `/api/groups/${t.id}/draw`, undefined, deps)).status).toBe(200);
    expect(await wishOf(t.c, t.id, t.b.id)).toMatchObject({ claimed: true, buyingByMe: true });
    expect((await env.DB.prepare("SELECT count(*) n FROM claims WHERE item_id = ?").bind(t.items[t.b.id]).first<any>()).n).toBe(1);

    // Re-draw (drawn -> drawn) clears stale claims
    expect((await api(t.a, "POST", `/api/groups/${t.id}/draw`, undefined, deps)).status).toBe(200);
    expect(await wishOf(t.c, t.id, t.b.id)).toMatchObject({ claimed: false, buyingByMe: false });
    expect((await env.DB.prepare("SELECT count(*) n FROM claims WHERE item_id = ?").bind(t.items[t.b.id]).first<any>()).n).toBe(0);
  });

  it("reveals wishlist gifters only to the wishlist owner after reveal, respecting keep_secret and reveal_mode", async () => {
    const t = await setup();
    await api(t.b, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group" }, deps);
    const secondItem = (await api(t.b, "POST", `/api/groups/${t.id}/wishlist`, { title: "B Item 2" }, deps)).body.id as string;

    expect((await api(t.c, "POST", `/api/groups/${t.id}/claims`, { itemId: t.items[t.b.id] }, deps)).status).toBe(201);
    expect((await api(t.d, "POST", `/api/groups/${t.id}/claims`, { itemId: secondItem }, deps)).status).toBe(201);
    expect((await api(t.a, "POST", `/api/groups/${t.id}/draw`, undefined, deps)).status).toBe(200);

    // Before reveal: 409 not_revealed
    const before = await api(t.b, "GET", `/api/groups/${t.id}/my-wishlist-gifters`, undefined, deps);
    expect([before.status, before.body.error.code]).toEqual([409, "not_revealed"]);

    // D opts into keepSecret before reveal; C stays non-secret
    expect((await api(t.d, "PUT", `/api/groups/${t.id}/me`, { keepSecret: true }, deps)).status).toBe(200);

    // Reveal: B sees C for "wish B" and gifter: null for D's secret claim; C sees nothing for B's items
    expect((await api(t.a, "POST", `/api/groups/${t.id}/reveal`, undefined, deps)).status).toBe(200);
    const bAfter = await api(t.b, "GET", `/api/groups/${t.id}/my-wishlist-gifters`, undefined, deps);
    expect(bAfter.status).toBe(200);
    expect(bAfter.body.items).toHaveLength(2);
    expect(bAfter.body.items).toEqual(expect.arrayContaining([
      { itemId: t.items[t.b.id], title: "wish B", gifter: { id: t.c.id, name: "C" } },
      { itemId: secondItem, title: "B Item 2", gifter: null },
    ]));
    expect((await api(t.c, "GET", `/api/groups/${t.id}/my-wishlist-gifters`, undefined, deps)).body).toEqual({ items: [] });

    // reveal_mode = 'none' hides all
    await env.DB.prepare("UPDATE groups SET reveal_mode = 'none' WHERE id = ?").bind(t.id).run();
    expect((await api(t.b, "GET", `/api/groups/${t.id}/my-wishlist-gifters`, undefined, deps)).body).toEqual({ items: [] });
  });
});
