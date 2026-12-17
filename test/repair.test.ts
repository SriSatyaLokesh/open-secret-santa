import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { repairStatements } from "../worker/repair";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const LEFT = { giftee: null, reason: "giftee_left" };

/** A group of n members (first is admin) joined through the API. */
async function team(n: number) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const u = [admin];
  for (let i = 1; i < n; i++) {
    const m = await createUser(`M${i}`);
    await join(m, r.body.code, deps);
    u.push(m);
  }
  return { id: r.body.id as string, u };
}

/** Drawn with a known cycle: u[i] gives to u[i+1]; row ids are `${gid}-${i}` (keyed by Santa index). */
async function cycle(n: number) {
  const t = await team(n);
  await env.DB.batch([
    ...t.u.map((s, i) => env.DB.prepare("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES (?, ?, ?, ?)").bind(`${t.id}-${i}`, t.id, s.id, t.u[(i + 1) % n].id)),
    env.DB.prepare("UPDATE groups SET draw_state = 'drawn', participants_at_draw = ? WHERE id = ?").bind(n, t.id),
  ]);
  return t;
}

const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);
const one = (q: string, ...a: unknown[]) => sql(q, ...a).first<any>();
const leave = (u: { cookie: string }, gid: string) => api(u, "DELETE", `/api/groups/${gid}/members/me`, undefined, deps);
const giftee = (u: { cookie: string }, gid: string) => api(u, "POST", `/api/groups/${gid}/giftee`, undefined, deps);
const rowFor = (gid: string, gifteeId: string) => one("SELECT * FROM assignments WHERE group_id = ? AND giftee_id = ?", gid, gifteeId);
const msg = (id: string, aid: string) => sql("INSERT INTO messages (id, assignment_id, sender_role, kind, body, created_at) VALUES (?, ?, 'santa', 'hint', 'hi', 'x')", id, aid).run();

describe("leave a group", () => {
  it("leave before draw removes membership, card, wishlist, and others' never-pair rows naming the leaver; draw still runs", async () => {
    const { id, u } = await team(5);
    const x = u[1];
    await api(x, "PUT", `/api/groups/${id}/me`, { card: { about: "me" } });
    await api(x, "POST", `/api/groups/${id}/wishlist`, { title: "Mug" });
    await api(u[2], "PUT", `/api/groups/${id}/me`, { neverPair: [x.id] });
    expect(await leave(x, id)).toEqual({ status: 200, body: { ok: true } });
    for (const t of ["group_members", "member_cards", "wishlist_items"])
      expect([t, (await one(`SELECT count(*) n FROM ${t} WHERE group_id = ? AND user_id = ?`, id, x.id)).n]).toEqual([t, 0]);
    expect((await one("SELECT count(*) n FROM never_pair WHERE group_id = ? AND other_id = ?", id, x.id)).n).toBe(0);
    expect((await api(u[0], "POST", `/api/groups/${id}/draw`, undefined, deps)).body).toEqual({ participants: 4 });
    expect((await giftee(x, id)).status).toBe(404);
  });

  it("hand-on: S gets G; not marked handed-on when S hadn't opened (R2)", async () => {
    const { id, u } = await cycle(5);
    const [s, x, g] = [u[1], u[2], u[3]];
    await msg("m-sx", `${id}-1`);
    await msg("m-xg", `${id}-2`);
    const gBefore = await api(g, "GET", `/api/groups/${id}/my-gift`, undefined, deps);
    expect(await leave(x, id)).toEqual({ status: 200, body: { ok: true } });
    const r = await giftee(s, id);
    expect([r.status, r.body.giftee.id, r.body.handedOn]).toEqual([200, g.id, false]);
    expect((await giftee(g, id)).body.handedOn).toBe(false);
    expect(await api(g, "GET", `/api/groups/${id}/my-gift`, undefined, deps)).toEqual(gBefore);
    const row = await rowFor(id, g.id);
    expect([row.santa_id, row.sent_at, row.handed_on_at, [`${id}-1`, `${id}-2`].includes(row.id)]).toEqual([s.id, null, null, false]);
    expect((await one("SELECT count(*) n FROM messages WHERE id IN ('m-sx', 'm-xg')")).n).toBe(0);
    expect((await one("SELECT count(*) n FROM assignments WHERE group_id = ? AND (santa_id = ? OR giftee_id = ?)", id, x.id, x.id)).n).toBe(0);
    expect((await one("SELECT participants_at_draw p FROM groups WHERE id = ?", id)).p).toBe(5); // R1: stays the draw-time count
  });

  it("hand-on works in a locked group, marked handed-on since S had opened (R2); the leaver's claims on others' items go", async () => {
    const { id, u } = await cycle(5);
    const [s, x, g] = [u[1], u[2], u[3]];
    expect((await giftee(s, id)).body.giftee.id).toBe(x.id); // opening locks the draw
    expect((await one("SELECT draw_state d FROM groups WHERE id = ?", id)).d).toBe("locked");
    const item = await api(g, "POST", `/api/groups/${id}/wishlist`, { title: "Mug" });
    await giftee(x, id);
    expect((await api(x, "POST", `/api/groups/${id}/claims`, { itemId: item.body.id }, deps)).status).toBe(201);
    expect((await leave(x, id)).status).toBe(200);
    expect((await one("SELECT count(*) n FROM claims WHERE item_id = ?", item.body.id)).n).toBe(0);
    const r = await giftee(s, id);
    expect([r.body.giftee.id, r.body.handedOn]).toEqual([g.id, true]);
    expect((await api(s, "POST", `/api/groups/${id}/claims`, { itemId: item.body.id }, deps)).status).toBe(201);
  });

  // Each: [name, members, leaver index, setup, expected backup_needed on X->G]
  const fallbacks: [string, number, number, (id: string, u: { id: string }[]) => Promise<unknown>, number][] = [
    ["X already sent", 5, 2, (id) => sql("UPDATE assignments SET sent_at = 's' WHERE id = ?", `${id}-2`).run(), 0],
    ["S already sent to X", 5, 2, (id) => sql("UPDATE assignments SET sent_at = 's' WHERE id = ?", `${id}-1`).run(), 1],
    ["3-cycle would be mutual", 3, 1, async () => {}, 1],
    ["S and G never-pair", 5, 2, (id, u) => sql("INSERT INTO never_pair (group_id, user_id, other_id) VALUES (?, ?, ?)", id, u[3].id, u[1].id).run(), 1],
    ["S row has NULL santa", 5, 2, (id) => sql("UPDATE assignments SET santa_id = NULL WHERE id = ?", `${id}-1`).run(), 1],
  ];
  for (const [name, n, xi, setup, backup] of fallbacks)
    it(`fallback: ${name}`, async () => {
      const { id, u } = await cycle(n);
      const [s, x, g] = [u[xi - 1], u[xi], u[(xi + 1) % n]];
      await setup(id, u);
      expect((await leave(x, id)).status).toBe(200);
      const row = await rowFor(id, g.id);
      expect([row.santa_id, row.backup_needed, row.handed_on_at]).toEqual([null, backup, null]);
      expect(await giftee(s, id)).toEqual({ status: 200, body: LEFT });
      // Still 'drawn': seeing "giftee left" is not seeing a match, so it must not block the admin's re-draw.
      expect((await one("SELECT opened_match_at o FROM group_members WHERE group_id = ? AND user_id = ?", id, s.id)).o).toBeNull();
      expect((await one("SELECT count(*) n FROM assignments WHERE group_id = ? AND giftee_id = ?", id, x.id)).n).toBe(0);
      expect((await one("SELECT participants_at_draw p FROM groups WHERE id = ?", id)).p).toBe(n);
    });

  it("a Santa whose giftee left in a drawn group can still be re-drawn after opening", async () => {
    const { id, u } = await cycle(5);
    await sql("UPDATE assignments SET sent_at = 's' WHERE id = ?", `${id}-2`).run();
    await leave(u[2], id);
    expect(await giftee(u[1], id)).toEqual({ status: 200, body: LEFT });
    expect((await api(u[0], "POST", `/api/groups/${id}/draw`, undefined, deps)).body).toEqual({ participants: 4 });
    expect((await giftee(u[1], id)).body.giftee).not.toBeNull();
  });

  it("a hand-on whose rows changed after the reads rolls back whole", async () => {
    const { id, u } = await cycle(5);
    const writes = await repairStatements(env.DB, id, u[2].id, deps.now());
    await sql("UPDATE assignments SET sent_at = 's' WHERE id = ?", `${id}-1`).run(); // S sends to X in between
    const before = (await sql("SELECT * FROM assignments WHERE group_id = ? ORDER BY id", id).all()).results;
    await expect(env.DB.batch(writes)).rejects.toThrow(/NOT NULL/);
    expect((await sql("SELECT * FROM assignments WHERE group_id = ? ORDER BY id", id).all()).results).toEqual(before);
  });

  it("two leavers along one chain both hand on", async () => {
    const { id, u } = await cycle(5);
    await leave(u[1], id);
    await leave(u[2], id);
    const r = await giftee(u[0], id);
    expect([r.body.giftee.id, r.body.handedOn]).toEqual([u[3].id, false]);
    expect((await one("SELECT count(*) n FROM assignments WHERE group_id = ?", id)).n).toBe(3);
    expect((await one("SELECT participants_at_draw p FROM groups WHERE id = ?", id)).p).toBe(5);
  });

  const codeOf = async (gid: string) => (await one("SELECT code FROM groups WHERE id = ?", gid)).code as string;
  const lateJoin = async (gid: string) => {
    const n = await createUser("New");
    expect((await join(n, await codeOf(gid), deps)).status).toBe(200);
    return n;
  };
  /** Puts a message in every thread but the one `keep` gives in, so that pair is the only splice-able one. */
  const onlyFree = (gid: string, keep: string) =>
    sql("INSERT INTO messages (id, assignment_id, sender_role, kind, body, created_at) SELECT 'note-' || id, id, 'giftee', 'question', 'hi?', 'x' FROM assignments WHERE group_id = ? AND santa_id <> ?", gid, keep).run();

  it("a late joiner who leaves before their Santa opens restores A->B, not marked handed-on", async () => {
    const { id, u } = await cycle(5);
    const n = await lateJoin(id);
    const [a, b] = [(await rowFor(id, n.id)).santa_id, (await one("SELECT giftee_id g FROM assignments WHERE group_id = ? AND santa_id = ?", id, n.id)).g];
    expect((await leave(n, id)).status).toBe(200);
    const r = await giftee(u.find((m) => m.id === a)!, id);
    expect([r.body.giftee.id, r.body.handedOn]).toEqual([b, false]);
    expect((await one("SELECT count(*) n FROM assignments WHERE group_id = ?", id)).n).toBe(5);
  });

  it("a late join can splice into a row created by a hand-on", async () => {
    const { id, u } = await cycle(5);
    await leave(u[2], id); // u1 -> u3 is now a hand-on row
    await onlyFree(id, u[1].id);
    const n = await lateJoin(id);
    expect([(await rowFor(id, n.id)).santa_id, (await rowFor(id, u[3].id)).santa_id]).toEqual([u[1].id, n.id]);
    expect((await one("SELECT count(*) n FROM assignments WHERE group_id = ?", id)).n).toBe(5);
  });

  // A late join splicing into S->X or X->G after the leave's reads: the stale batch must reject whole (hand-on and fallback alike).
  for (const [name, splicer, setup] of [
    ["hand-on, splice into S->X", 1, async () => {}],
    ["hand-on, splice into X->G", 2, async () => {}],
    ["fallback, splice into S->X", 1, (id: string, u: { id: string }[]) => sql("INSERT INTO never_pair (group_id, user_id, other_id) VALUES (?, ?, ?)", id, u[3].id, u[1].id).run()],
  ] as const)
    it(`splice-vs-leave race: ${name}`, async () => {
      const { id, u } = await cycle(5);
      await setup(id, u);
      const writes = await repairStatements(env.DB, id, u[2].id, deps.now());
      await onlyFree(id, u[splicer].id);
      await lateJoin(id);
      const before = (await sql("SELECT * FROM assignments WHERE group_id = ? ORDER BY id", id).all()).results;
      await expect(env.DB.batch(writes)).rejects.toThrow(/NOT NULL|UNIQUE/);
      expect((await sql("SELECT * FROM assignments WHERE group_id = ? ORDER BY id", id).all()).results).toEqual(before);
    });

  it("a leave in a 6-player game leaves the other pairs' game on, messages kept (R1)", async () => {
    const { id, u } = await cycle(6);
    await msg("m-45", `${id}-4`);
    expect((await leave(u[1], id)).status).toBe(200);
    await sql("UPDATE group_members SET opened_match_at = 'x' WHERE group_id = ? AND user_id = ?", id, u[4].id).run(); // a Santa reads their thread after opening
    const t = await api(u[4], "GET", `/api/groups/${id}/thread?as=santa`, undefined, deps);
    expect([t.body.gameOn, t.body.messages.length]).toEqual([true, 1]);
  });

  it("leave after reveal keeps assignments", async () => {
    const { id, u } = await cycle(5);
    await sql("UPDATE groups SET draw_state = 'revealed' WHERE id = ?", id).run();
    expect((await leave(u[2], id)).status).toBe(200);
    expect((await one("SELECT count(*) n FROM assignments WHERE group_id = ?", id)).n).toBe(5);
    expect((await api(u[3], "GET", `/api/groups/${id}/my-santa`, undefined, deps)).body).toEqual({ santa: null, hidden: "santa" }); // a departed Santa is always hidden, like the wall
  });

  it("last admin gets 409 last_admin", async () => {
    const { id, u } = await team(3);
    const r = await leave(u[0], id);
    expect([r.status, r.body.error]).toEqual([409, { code: "last_admin", message: "Make someone else an admin before you leave." }]);
    await api(u[0], "POST", `/api/groups/${id}/admins`, { userId: u[1].id }, deps);
    expect((await leave(u[0], id)).status).toBe(200);
  });

  it("sole member leaving deletes the group", async () => {
    const { id, u } = await team(1);
    expect((await leave(u[0], id)).status).toBe(200);
    expect(await one("SELECT id FROM groups WHERE id = ?", id)).toBeNull();
  });

  it("sat-out member gets 404 from /giftee as before", async () => {
    const { id, u } = await cycle(4);
    const sitter = await createUser("Sitter");
    await sql("INSERT INTO group_members (group_id, user_id, role, sat_out, joined_at) VALUES (?, ?, 'member', 1, 'x')", id, sitter.id).run();
    expect((await giftee(sitter, id)).status).toBe(404);
    expect((await leave(sitter, id)).status).toBe(200);
    expect((await one("SELECT participants_at_draw p FROM groups WHERE id = ?", id)).p).toBe(4);
    expect((await giftee(u[0], id)).body.handedOn).toBe(false);
  });
});
