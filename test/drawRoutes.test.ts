import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const REVEAL = Date.parse("2026-12-24T03:30:00.000Z");

/** A group of n members (first is admin) joined through the API. */
async function team(n: number) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const id = r.body.id as string;
  const members = [admin];
  for (let i = 1; i < n; i++) {
    const u = await createUser(`M${i}`);
    await join(u, r.body.code, deps);
    members.push(u);
  }
  return { id, admin, members };
}
const rows = async (id: string) => (await env.DB.prepare("SELECT santa_id, giftee_id FROM assignments WHERE group_id = ? ORDER BY santa_id").bind(id).all<any>()).results;
const keys = (v: any): string[] => (v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : []);

describe("draw", () => {
  it("draws, writes the certificate; re-run before anyone opens, then 409 after", async () => {
    const { id, admin, members } = await team(5);
    const r = await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps);
    expect([r.status, r.body]).toEqual([200, { participants: 5 }]);
    expect((await api(admin, "GET", `/api/groups/${id}`)).body).toMatchObject({ drawState: "drawn", certificate: { participants: 5 } });
    expect(await rows(id)).toHaveLength(5);
    expect((await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps)).status).toBe(200);
    expect(await rows(id)).toHaveLength(5);

    expect((await api(members[1], "POST", `/api/groups/${id}/giftee`, undefined, deps)).status).toBe(200);
    const before = await rows(id);
    const again = await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps);
    expect([again.status, again.body.error.code]).toEqual([409, "group_locked"]);
    expect(await rows(id)).toEqual(before);
  });

  it("re-run is guarded in SQL when a match was opened behind the state check", async () => {
    const { id, admin, members } = await team(5);
    await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps);
    const before = await rows(id);
    // opened_match_at set while draw_state still reads 'drawn' (the race window)
    await env.DB.prepare("UPDATE group_members SET opened_match_at = 'x' WHERE group_id = ? AND user_id = ?").bind(id, members[2].id).run();
    const r = await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps);
    expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
    expect(await rows(id)).toEqual(before);
  });

  it("too few and impossible write nothing", async () => {
    const t = await team(3);
    const r = await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    expect([r.status, r.body.error.code]).toEqual([422, "too_few"]);
    expect((await api(t.admin, "GET", `/api/groups/${t.id}`)).body.drawState).toBe("open");
    expect(await rows(t.id)).toHaveLength(0);

    const u = await team(4);
    const [a, b, c] = u.members;
    await api(a, "PUT", `/api/groups/${u.id}/me`, { neverPair: [b.id] }); // a can only pair with d both ways: a mutual pair
    await api(c, "PUT", `/api/groups/${u.id}/me`, { neverPair: [a.id] });
    const x = await api(u.admin, "POST", `/api/groups/${u.id}/draw`, undefined, deps);
    expect([x.status, x.body.error.code]).toEqual([422, "draw_impossible"]);
    expect(await rows(u.id)).toHaveLength(0);
  });

  it("non-admin gets 403; non-member gets 404 on every route", async () => {
    const { id, members } = await team(5);
    const r = await api(members[1], "POST", `/api/groups/${id}/draw`, undefined, deps);
    expect([r.status, r.body.error.code]).toEqual([403, "forbidden"]);
    const out = await createUser("Out");
    for (const [m, p, b] of [["POST", "draw"], ["POST", "giftee"], ["POST", "claims", { itemId: "x" }], ["DELETE", "claims/x"]] as any) {
      const x = await api(out, m, `/api/groups/${id}/${p}`, b, deps);
      expect([p, x.status, x.body.error.code]).toEqual([p, 404, "not_found"]);
    }
  });

  it("sat-out members are not drawn; they get 404 on /giftee; undrawn gets 409", async () => {
    const { id, admin, members } = await team(5);
    expect((await api(members[1], "POST", `/api/groups/${id}/giftee`)).body.error.code).toBe("not_ready");
    const extra = await createUser("Sit");
    const code = (await env.DB.prepare("SELECT code FROM groups WHERE id = ?").bind(id).first<any>()).code;
    await join(extra, code);
    await api(extra, "PUT", `/api/groups/${id}/me`, { sitOut: true });
    expect((await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps)).body).toEqual({ participants: 5 });
    expect((await api(extra, "POST", `/api/groups/${id}/giftee`)).status).toBe(404);
  });
});

describe("giftee view and claims", () => {
  async function drawn() {
    const t = await team(5);
    const [a, b] = t.members;
    await api(b, "PUT", `/api/groups/${t.id}/me`, { card: { about: "hi", address: "1 Road" } });
    await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    const pair = (await rows(t.id)).find((r: any) => r.santa_id === a.id)!;
    const giftee = t.members.find((m) => m.id === pair.giftee_id)!;
    const item = await api(giftee, "POST", `/api/groups/${t.id}/wishlist`, { title: "Mug" });
    return { ...t, santa: a, giftee, item: item.body, pair };
  }

  it("shows only the giftee, never the santa; opens and locks", async () => {
    const t = await drawn();
    await env.DB.prepare("INSERT OR IGNORE INTO member_cards (group_id, user_id, address) VALUES (?, ?, 'Giftee St')").bind(t.id, t.giftee.id).run();
    await env.DB.prepare("UPDATE member_cards SET address = 'Giftee St' WHERE group_id = ? AND user_id = ?").bind(t.id, t.giftee.id).run();
    const r = await api(t.santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect(r.status).toBe(200);
    expect(r.body.giftee).toMatchObject({ id: t.giftee.id, name: t.giftee.name, card: { address: "Giftee St" } });
    expect(r.body.giftee.wishlist).toEqual([{ id: t.item.id, title: "Mug", link: null, price: null, notes: "", claimed: false, buyingByMe: false }]);
    expect(r.body.gift).toEqual({ state: "not_sent", sentAt: null, hintOnSend: null, receivedAt: null, receivedNote: null, overdue: false });
    const bad = keys(r.body).filter((k) => /santa/i.test(k));
    expect(bad).toEqual([]);
    expect(JSON.stringify(r.body)).not.toContain(t.santa.id);
    expect(JSON.stringify(r.body)).not.toContain("1 Road");
    expect((await api(t.admin, "GET", `/api/groups/${t.id}`)).body.drawState).toBe("locked");
    const m = await env.DB.prepare("SELECT opened_match_at o FROM group_members WHERE group_id = ? AND user_id = ?").bind(t.id, t.santa.id).first<any>();
    expect(m.o).toBeTruthy();
  });

  it("giftee route opens and locks for the caller; a sat-out caller locks nothing", async () => {
    const t = await drawn();
    const r = await api(t.santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect(r.body.giftee.id).toBe(t.pair.giftee_id);
    expect((await api(t.admin, "GET", `/api/groups/${t.id}`)).body.drawState).toBe("locked");
    const s = await team(5);
    const x = await createUser("Sitter");
    await join(x, (await env.DB.prepare("SELECT code FROM groups WHERE id = ?").bind(s.id).first<any>()).code);
    await api(x, "PUT", `/api/groups/${s.id}/me`, { sitOut: true });
    await api(s.admin, "POST", `/api/groups/${s.id}/draw`, undefined, deps);
    expect((await api(x, "POST", `/api/groups/${s.id}/giftee`)).status).toBe(404);
    expect((await api(s.admin, "GET", `/api/groups/${s.id}`)).body.drawState).toBe("drawn");
    const o = await env.DB.prepare("SELECT opened_match_at o FROM group_members WHERE group_id = ? AND user_id = ?").bind(s.id, x.id).first<any>();
    expect(o.o).toBeNull();
  });

  it("re-run clears stale claims", async () => {
    const { id, admin, members } = await team(5);
    await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps);
    const item = await api(members[1], "POST", `/api/groups/${id}/wishlist`, { title: "Mug" });
    await env.DB.prepare("INSERT INTO claims (item_id, santa_id, created_at) VALUES (?, ?, 'x')").bind(item.body.id, members[2].id).run();
    await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps);
    expect((await env.DB.prepare("SELECT count(*) n FROM claims WHERE item_id = ?").bind(item.body.id).first<any>()).n).toBe(0);
  });

  it("giftee with no card gets empty card; owner's wishlist has no claim fields", async () => {
    const t = await drawn();
    await env.DB.prepare("DELETE FROM member_cards WHERE group_id = ? AND user_id = ?").bind(t.id, t.giftee.id).run();
    const r = await api(t.santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect(r.body.giftee.card).toEqual({ about: "", allergies: "", pleaseNo: "", address: null, phone: null });
    await api(t.santa, "POST", `/api/groups/${t.id}/claims`, { itemId: t.item.id });
    const me = await api(t.giftee, "GET", `/api/groups/${t.id}/me`);
    expect(JSON.stringify(me.body)).not.toMatch(/buyingByMe|claim/i);
  });

  it("editing an idea keeps the Santa's claim and tells the owner nothing about it", async () => {
    const t = await drawn();
    const url = `/api/groups/${t.id}/wishlist/${t.item.id}`;
    await api(t.santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    const free = await api(t.giftee, "PATCH", url, { title: "New" });
    expect((await api(t.santa, "POST", `/api/groups/${t.id}/claims`, { itemId: t.item.id })).status).toBe(201);
    expect(await api(t.giftee, "PATCH", url, { title: "New" })).toEqual(free);
    expect(Object.keys(free.body).sort()).toEqual(["id", "link", "notes", "price", "title"]);
    expect((await api(t.santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps)).body.giftee.wishlist[0]).toMatchObject({ title: "New", claimed: true, buyingByMe: true });
  });

  it("claims are idempotent, scoped to the giftee, and removable", async () => {
    const t = await drawn();
    const url = `/api/groups/${t.id}/claims`;
    await api(t.santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect((await api(t.santa, "POST", url, { itemId: t.item.id })).status).toBe(201);
    expect((await api(t.santa, "POST", url, { itemId: t.item.id })).status).toBe(200);
    expect((await env.DB.prepare("SELECT count(*) n FROM claims WHERE item_id = ?").bind(t.item.id).first<any>()).n).toBe(1);
    expect((await api(t.santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps)).body.giftee.wishlist[0]).toMatchObject({ claimed: true, buyingByMe: true });
    const other = t.members.find((m) => m.id !== t.santa.id && m.id !== t.giftee.id)!;
    const theirs = await api(other, "POST", `/api/groups/${t.id}/wishlist`, { title: "Pen" });
    expect((await api(t.santa, "POST", url, { itemId: theirs.body.id })).status).toBe(404);
    expect((await api(t.santa, "POST", url, {})).status).toBe(404);
    expect((await api(t.santa, "DELETE", `${url}/${t.item.id}`)).status).toBe(204);
    expect((await env.DB.prepare("SELECT count(*) n FROM claims WHERE item_id = ?").bind(t.item.id).first<any>()).n).toBe(0);
  });

  it("giftee shows claimed: true, buyingByMe: false and POST /claims returns 409 already_claimed when claimed by another member", async () => {
    const t = await drawn();
    await api(t.giftee, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group" }, deps);
    const other = t.members.find((m) => m.id !== t.santa.id && m.id !== t.giftee.id)!;
    expect((await api(other, "POST", `/api/groups/${t.id}/claims`, { itemId: t.item.id }, deps)).status).toBe(201);
    const g = await api(t.santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect(g.body.giftee.wishlist[0]).toMatchObject({ id: t.item.id, claimed: true, buyingByMe: false });
    const collide = await api(t.santa, "POST", `/api/groups/${t.id}/claims`, { itemId: t.item.id }, deps);
    expect([collide.status, collide.body.error]).toEqual([409, { code: "already_claimed", message: "Someone else is already gifting this" }]);
  });

  it("derives gift state and overdue from reveal_at - 48h", async () => {
    const t = await drawn();
    const at = (h: number) => ({ now: () => new Date(REVEAL - h * 36e5) });
    const get = (h: number) => api(t.santa, "POST", `/api/groups/${t.id}/giftee`, undefined, at(h));
    expect((await get(47)).body.gift.overdue).toBe(true);
    expect((await get(49)).body.gift.overdue).toBe(false);
    const set = (sql: string) => env.DB.prepare(`UPDATE assignments SET ${sql} WHERE group_id = ? AND santa_id = ?`).bind(t.id, t.santa.id).run();
    await set("sent_at = 's'");
    expect((await get(47)).body.gift).toMatchObject({ state: "sent", overdue: true });
    await set("received_at = 'r'");
    expect((await get(47)).body.gift).toMatchObject({ state: "confirmed", overdue: false });
    await set("sent_at = NULL");
    expect((await get(47)).body.gift.state).toBe("received");
  });
});
