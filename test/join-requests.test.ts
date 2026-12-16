import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);
const isMember = async (gid: string, uid: string) => !!(await sql("SELECT 1 x FROM group_members WHERE group_id = ? AND user_id = ?", gid, uid).first());

async function make(n = 0) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "Team", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const t = { admin, id: r.body.id as string, code: r.body.code as string, m: [] as Awaited<ReturnType<typeof createUser>>[] };
  for (let i = 1; i <= n; i++) {
    const u = await createUser(`M${i}`);
    await join(u, t.code, deps);
    t.m.push(u);
  }
  return t;
}
type T = Awaited<ReturnType<typeof make>>;
const ask = (u: { cookie: string }, t: T) => api(u, "POST", `/api/join/${t.code}`, undefined, deps);
const approve = (t: T, uid: string) => api(t.admin, "POST", `/api/groups/${t.id}/join-requests/${uid}/approve`, undefined, deps);
const decline = (t: T, uid: string) => api(t.admin, "POST", `/api/groups/${t.id}/join-requests/${uid}/decline`, undefined, deps);
const requests = (t: T, as: { cookie: string } = t.admin) => api(as, "GET", `/api/groups/${t.id}/join-requests`, undefined, deps);

describe("join requests", () => {
  it("asking to join leaves you pending, not a member, and shows no group id", async () => {
    const t = await make();
    const u = await createUser("Stranger");
    expect(await ask(u, t)).toEqual({ status: 202, body: { pending: true, name: "Team" } });
    expect(await ask(u, t)).toEqual({ status: 202, body: { pending: true, name: "Team" } }); // idempotent
    expect(await isMember(t.id, u.id)).toBe(false);
    expect((await api(u, "GET", `/api/groups/${t.id}`)).status).toBe(404);
    const p = await api(u, "GET", `/api/join/${t.code}`);
    expect(p.body).toEqual({ name: "Team", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24", memberCount: 1, drawState: "open", revealMode: "private", groupType: "in_person", revealDate: null, openCards: false, theme: "hum", member: false, pending: true });
  });

  it("admins see requests with email; members can't", async () => {
    const t = await make(1);
    const u = await createUser("Rahul");
    await ask(u, t);
    expect((await requests(t)).body).toEqual([{ userId: u.id, name: "Rahul", email: u.email, requestedAt: "2026-12-01T00:00:00.000Z" }]);
    expect((await requests(t, t.m[0])).status).toBe(403);
    expect((await approve({ ...t, admin: t.m[0] }, u.id)).status).toBe(403);
  });

  it("approve admits; then the preview has the id and asking again says member", async () => {
    const t = await make();
    const u = await createUser("U");
    await ask(u, t);
    expect(await approve(t, u.id)).toEqual({ status: 200, body: { ok: true } });
    expect(await isMember(t.id, u.id)).toBe(true);
    expect((await requests(t)).body).toEqual([]);
    expect((await api(u, "GET", `/api/join/${t.code}`)).body).toMatchObject({ member: true, pending: false, id: t.id, memberCount: 2 });
    expect(await ask(u, t)).toEqual({ status: 200, body: { id: t.id, status: "member" } });
    expect((await approve(t, u.id)).status).toBe(404);
  });

  it("decline and withdraw remove the request", async () => {
    const t = await make();
    const [a, b] = [await createUser("A"), await createUser("B")];
    await ask(a, t);
    await ask(b, t);
    expect(await decline(t, a.id)).toEqual({ status: 200, body: { ok: true } });
    expect((await decline(t, a.id)).status).toBe(404);
    expect((await api(b, "DELETE", `/api/join/${t.code}`)).status).toBe(200);
    expect((await requests(t)).body).toEqual([]);
    expect((await approve(t, b.id)).status).toBe(404);
    expect(await isMember(t.id, b.id)).toBe(false);
  });

  it("pending people aren't counted, drawn or listed", async () => {
    const t = await make(3);
    const u = await createUser("Pending");
    await ask(u, t);
    expect((await api(t.admin, "GET", `/api/groups/${t.id}`)).body.memberCount).toBe(4);
    expect((await api(t.admin, "GET", `/api/groups/${t.id}/members`)).body.map((x: any) => x.id)).not.toContain(u.id);
    expect((await api(t.admin, "GET", `/api/groups/${t.id}/board`, undefined, deps)).body.joined).toBe(4);
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps)).body).toEqual({ participants: 4 });
  });

  it("restricted members can't ask again and the preview hides the id", async () => {
    const t = await make(1);
    await api(t.admin, "POST", `/api/groups/${t.id}/members/${t.m[0].id}/restrict`);
    const r = await ask(t.m[0], t);
    expect([r.status, r.body.error.code]).toEqual([403, "restricted"]);
    const p = (await api(t.m[0], "GET", `/api/join/${t.code}`)).body;
    expect([p.member, p.restricted, "id" in p]).toEqual([true, true, false]);
  });

  it("refused after reveal and when full", async () => {
    const t = await make();
    const ids = Array.from({ length: 99 }, () => crypto.randomUUID());
    await env.DB.batch(ids.flatMap((uid) => [
      sql("INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, 'f@x', 'F', 'x')", uid, `sub-${uid}`),
      sql("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', 'x')", t.id, uid),
    ]));
    const r = await ask(await createUser("Late"), t);
    expect([r.status, r.body.error.code]).toEqual([409, "group_full"]);
    await sql("UPDATE groups SET draw_state = 'revealed' WHERE id = ?", t.id).run();
    const v = await ask(await createUser("Later"), t);
    expect([v.status, v.body.error.code]).toEqual([409, "group_locked"]);
  });

  it("approving into a group that filled up meanwhile is group_full and keeps the request", async () => {
    const t = await make();
    const u = await createUser("U");
    await ask(u, t);
    const ids = Array.from({ length: 99 }, () => crypto.randomUUID());
    await env.DB.batch(ids.flatMap((uid) => [
      sql("INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, 'f@x', 'F', 'x')", uid, `sub-${uid}`),
      sql("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', 'x')", t.id, uid),
    ]));
    const r = await approve(t, u.id);
    expect([r.status, r.body.error.code]).toEqual([409, "group_full"]);
    expect((await requests(t)).body).toHaveLength(1);
  });

  it("preview and join share one 10-a-minute budget", async () => {
    const t = await make();
    const u = await createUser("Burst");
    for (let i = 0; i < 5; i++) expect((await api(u, "GET", `/api/join/${t.code}`)).status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await ask(u, t)).status).toBe(202);
    expect((await api(u, "GET", `/api/join/${t.code}`)).status).toBe(429);
    expect((await ask(u, t)).status).toBe(429);
  });
});

describe("join code rotation", () => {
  it("gives a new code; the old one stops working; pending requests stay", async () => {
    const t = await make(1);
    const u = await createUser("U");
    await ask(u, t);
    expect((await api(t.m[0], "POST", `/api/groups/${t.id}/code/rotate`)).status).toBe(403);
    const r = await api(t.admin, "POST", `/api/groups/${t.id}/code/rotate`, undefined, deps);
    expect(r.status).toBe(200);
    expect(r.body.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    expect(r.body.code).not.toBe(t.code);
    expect((await api(await createUser("New"), "GET", `/api/join/${t.code}`)).status).toBe(404);
    expect((await api(t.admin, "GET", `/api/groups/${t.id}`)).body.code).toBe(r.body.code);
    expect((await requests(t)).body).toHaveLength(1);
  });
});
