import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);
const one = (q: string, ...a: unknown[]) => sql(q, ...a).first<any>();
const rows = async (gid: string) => (await sql("SELECT id, santa_id s, giftee_id g, handed_on_at h FROM assignments WHERE group_id = ? ORDER BY id", gid).all<any>()).results;

/** A drawn group of 4 with a known cycle u0->u1->u2->u3->u0; row ids are `${gid}-${i}` (keyed by Santa index). */
async function drawn() {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const u = [admin];
  for (let i = 1; i < 4; i++) {
    const m = await createUser(`M${i}`);
    await join(m, r.body.code, deps);
    u.push(m);
  }
  const id = r.body.id as string;
  await env.DB.batch([
    ...u.map((s, i) => sql("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES (?, ?, ?, ?)", `${id}-${i}`, id, s.id, u[(i + 1) % 4].id)),
    sql("UPDATE groups SET draw_state = 'drawn', participants_at_draw = 4 WHERE id = ?", id),
  ]);
  return { id, code: r.body.code as string, u };
}
const opened = (gid: string, uid: string) => sql("UPDATE group_members SET opened_match_at = 'x' WHERE group_id = ? AND user_id = ?", gid, uid).run();
/** Someone has written in u[i]'s thread, so their pair can't take a newcomer. */
const written = (gid: string, i: number) => sql("INSERT INTO messages (id, assignment_id, sender_role, kind, body, created_at) VALUES (?, ?, 'santa', 'hint', 'hi', 'x')", crypto.randomUUID(), `${gid}-${i}`).run();
const ask = async (code: string, d: object = deps) => {
  const n = await createUser("New");
  return { n, r: await join(n, code, d) };
};

describe("join after the draw", () => {
  it("late join splices into an unopened, message-free pair", async () => {
    const { id, code, u } = await drawn();
    await opened(id, u[0].id);
    await opened(id, u[1].id);
    await written(id, 3); // only u2->u3 is splice-able
    const { n, r } = await ask(code);
    expect(r).toEqual({ status: 200, body: { ok: true } });
    const a = await rows(id);
    expect(a.map((x: any) => [x.s, x.g, x.h])).toEqual(expect.arrayContaining([[u[2].id, n.id, null], [n.id, u[3].id, null]]));
    expect(a.find((x: any) => x.s === u[2].id && x.g === u[3].id)).toBeUndefined();
    expect(a).toHaveLength(5);
    expect((await one("SELECT participants_at_draw p FROM groups WHERE id = ?", id)).p).toBe(4); // R1: stays the draw-time count
    const g = await api(u[2], "POST", `/api/groups/${id}/giftee`, undefined, deps);
    expect([g.body.giftee.id, g.body.handedOn]).toEqual([n.id, false]);
    expect((await api(n, "POST", `/api/groups/${id}/giftee`, undefined, deps)).body.giftee.id).toBe(u[3].id);
  });

  it("works in a locked group", async () => {
    const { id, code } = await drawn();
    await sql("UPDATE groups SET draw_state = 'locked' WHERE id = ?", id).run();
    expect((await ask(code)).r).toEqual({ status: 200, body: { ok: true } });
    expect(await rows(id)).toHaveLength(5);
  });

  it("skips pairs with messages", async () => {
    const { id, code, u } = await drawn();
    await opened(id, u[0].id);
    await written(id, 2);
    await written(id, 3);
    const { n, r } = await ask(code);
    expect(r.status).toBe(200);
    const a = await rows(id);
    expect(a.find((x: any) => x.id === `${id}-2`)).toMatchObject({ s: u[2].id, g: u[3].id });
    expect(a.map((x: any) => [x.s, x.g])).toEqual(expect.arrayContaining([[u[1].id, n.id], [n.id, u[2].id]]));
  });

  it("refuses when every Santa has opened", async () => {
    const { id, code, u } = await drawn();
    for (const m of u) await opened(id, m.id);
    const { n, r } = await ask(code);
    expect(r).toEqual({ status: 409, body: { error: { code: "group_locked", message: "This group can't take new people now that matches are being opened." } } });
    expect(await one("SELECT 1 x FROM group_members WHERE group_id = ? AND user_id = ?", id, n.id)).toBeNull();
  });

  it("refuses inside the 48h window", async () => {
    const { id, code } = await drawn();
    const { revealAt } = await one("SELECT reveal_at revealAt FROM groups WHERE id = ?", id);
    const { r } = await ask(code, { now: () => new Date(Date.parse(revealAt) - 36e5) });
    expect(r).toEqual({ status: 409, body: { error: { code: "group_locked", message: "It's too close to the exchange to join." } } });
    expect(await rows(id)).toHaveLength(4);
  });

  it("refuses after reveal", async () => {
    const { id, code } = await drawn();
    await sql("UPDATE groups SET draw_state = 'revealed' WHERE id = ?", id).run();
    const { r } = await ask(code);
    expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
  });

  it("full group -> group_full, assignments unchanged", async () => {
    const { id, code } = await drawn();
    const ids = Array.from({ length: 96 }, () => crypto.randomUUID());
    await env.DB.batch(ids.flatMap((uid) => [
      sql("INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, 'f@x', 'F', 'x')", uid, `sub-${uid}`),
      sql("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', 'x')", id, uid),
    ]));
    const before = await rows(id);
    const { r } = await ask(code);
    expect([r.status, r.body.error.code]).toEqual([409, "group_full"]);
    expect(await rows(id)).toEqual(before);
    expect((await one("SELECT count(*) n FROM group_members WHERE group_id = ?", id)).n).toBe(100);
    expect((await one("SELECT participants_at_draw p FROM groups WHERE id = ?", id)).p).toBe(4);
  });

  it("asking doesn't splice; only the admin's approval does", async () => {
    const { id, code, u } = await drawn();
    const n = await createUser("New");
    expect((await api(n, "POST", `/api/join/${code}`, undefined, deps)).status).toBe(202);
    expect(await rows(id)).toHaveLength(4);
    expect(await one("SELECT 1 x FROM group_members WHERE group_id = ? AND user_id = ?", id, n.id)).toBeNull();
    for (const m of u) await opened(id, m.id); // everyone opened while the request waited
    const r = await api(u[0], "POST", `/api/groups/${id}/join-requests/${n.id}/approve`, undefined, deps);
    expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
    expect(await rows(id)).toHaveLength(4);
    expect(await one("SELECT 1 x FROM join_requests WHERE group_id = ? AND user_id = ?", id, n.id)).not.toBeNull();
  });

  // Otherwise restrict + a second account's join request would map which unopened pairs exist.
  it("restricting someone doesn't change where a late joiner can go", async () => {
    const { id, code, u } = await drawn();
    await opened(id, u[0].id);
    await sql("UPDATE group_members SET restricted = 1 WHERE group_id = ? AND user_id = ?", id, u[2].id).run();
    expect((await ask(code)).r).toEqual({ status: 200, body: { ok: true } });
    expect(await rows(id)).toHaveLength(5);
  });

  it("asking tells a stranger nothing about the draw; only approval can be refused", async () => {
    const { id, code, u } = await drawn();
    for (const m of u) await opened(id, m.id);
    const n = await createUser("New");
    expect((await api(n, "POST", `/api/join/${code}`, undefined, deps)).status).toBe(202);
  });

  it("already a member -> { id }", async () => {
    const { id, code, u } = await drawn();
    expect(await api(u[1], "POST", `/api/join/${code}`, undefined, deps)).toEqual({ status: 200, body: { id, status: "member" } });
    expect(await rows(id)).toHaveLength(4);
  });
});
