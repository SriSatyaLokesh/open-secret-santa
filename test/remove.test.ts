import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { makeApp } from "../worker/index";
import { repairStatements } from "../worker/repair";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);
const one = (q: string, ...a: unknown[]) => sql(q, ...a).first<any>();
const all = async (gid: string) => (await sql("SELECT * FROM assignments WHERE group_id = ? ORDER BY id", gid).all()).results;

async function team(n: number) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const u = [admin];
  for (let i = 1; i < n; i++) {
    const m = await createUser(`M${i}`);
    await join(m, r.body.code, deps);
    u.push(m);
  }
  return { id: r.body.id as string, code: r.body.code as string, u };
}
/** Drawn with a known cycle u[i] -> u[i+1]; row ids `${gid}-${i}`. */
async function cycle(n: number) {
  const t = await team(n);
  await env.DB.batch([
    ...t.u.map((s, i) => sql("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES (?, ?, ?, ?)", `${t.id}-${i}`, t.id, s.id, t.u[(i + 1) % n].id)),
    sql("UPDATE groups SET draw_state = 'drawn', participants_at_draw = ? WHERE id = ?", n, t.id),
  ]);
  return t;
}
const remove = (t: { id: string; u: { cookie: string }[] }, uid: string) => api(t.u[0], "DELETE", `/api/groups/${t.id}/members/${uid}`, undefined, deps);

describe("admin removes a member", () => {
  it("mid-draw: the draw is repaired and nothing about pairs comes back", async () => {
    const t = await cycle(5);
    const [s, x, g] = [t.u[1], t.u[2], t.u[3]];
    expect(await remove(t, x.id)).toEqual({ status: 200, body: { ok: true } });
    expect(await one("SELECT 1 x FROM group_members WHERE group_id = ? AND user_id = ?", t.id, x.id)).toBeNull();
    expect((await one("SELECT santa_id s FROM assignments WHERE group_id = ? AND giftee_id = ?", t.id, g.id)).s).toBe(s.id);
    expect(await one("SELECT 1 x FROM assignments WHERE group_id = ?1 AND (santa_id = ?2 OR giftee_id = ?2)", t.id, x.id)).toBeNull();
  });

  it("a restricted member can be removed", async () => {
    const t = await cycle(5);
    await api(t.u[0], "POST", `/api/groups/${t.id}/members/${t.u[2].id}/restrict`);
    expect((await remove(t, t.u[2].id)).status).toBe(200);
  });

  it("refuses self, admins and strangers; after reveal assignments stay", async () => {
    const t = await cycle(5);
    expect((await remove(t, t.u[0].id)).status).toBe(400);
    expect((await remove(t, "nobody")).status).toBe(404);
    await api(t.u[0], "POST", `/api/groups/${t.id}/admins`, { userId: t.u[1].id });
    expect((await remove(t, t.u[1].id)).body.error.code).toBe("is_admin");
    await sql("UPDATE groups SET draw_state = 'revealed' WHERE id = ?", t.id).run();
    const before = await all(t.id);
    expect((await remove(t, t.u[3].id)).status).toBe(200);
    expect(await all(t.id)).toEqual(before);
  });
});

describe("leave and delete races", () => {
  it("two admins leaving at once can't both go", async () => {
    const t = await team(4);
    await api(t.u[0], "POST", `/api/groups/${t.id}/admins`, { userId: t.u[1].id });
    const rs = await Promise.all([t.u[0], t.u[1]].map((u) => api(u, "DELETE", `/api/groups/${t.id}/members/me`, undefined, deps)));
    expect(rs.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await one("SELECT count(*) n FROM group_members WHERE group_id = ? AND role = 'admin'", t.id)).n).toBe(1);
  });

  it("a hand-on rolls back if a new row names the leaver after the reads", async () => {
    const t = await cycle(6);
    const x = t.u[2];
    await sql("DELETE FROM assignments WHERE id = ?", `${t.id}-5`).run(); // u5 -> u0 gone: u0 has no Santa
    const writes = await repairStatements(env.DB, t.id, x.id, deps.now());
    // In between, X's row X->G is replaced by X->u0 under a new id.
    await env.DB.batch([sql("DELETE FROM assignments WHERE id = ?", `${t.id}-2`), sql("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES ('new', ?, ?, ?)", t.id, x.id, t.u[0].id)]);
    const before = await all(t.id);
    await expect(env.DB.batch(writes)).rejects.toThrow(/NOT NULL/);
    expect(await all(t.id)).toEqual(before);
  });

  it("a member leaving while the draw runs makes the draw roll back, not half-draw", async () => {
    const t = await team(5);
    let fired = false;
    const rng = () => {
      if (!fired) { fired = true; void sql("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", t.id, t.u[4].id).run(); }
      return Math.random();
    };
    const r = await api(t.u[0], "POST", `/api/groups/${t.id}/draw`, undefined, { ...deps, rng });
    expect([r.status, r.body.error?.code]).toEqual([409, "conflict"]);
    expect(await all(t.id)).toEqual([]);
    expect((await one("SELECT draw_state s FROM groups WHERE id = ?", t.id)).s).toBe("open");
  });

  it("a late-join approval rolls back if the pair's Santa leaves after the reads", async () => {
    const t = await cycle(4);
    for (const i of [0, 2, 3]) // messages everywhere else: only u1 -> u2 can be spliced
      await sql("INSERT INTO messages (id, assignment_id, sender_role, kind, body, created_at) VALUES (?, ?, 'santa', 'hint', 'hi', 'x')", crypto.randomUUID(), `${t.id}-${i}`).run();
    const n = await createUser("New");
    expect((await api(n, "POST", `/api/join/${t.code}`, undefined, deps)).status).toBe(202);
    const before = await all(t.id);
    let fired = false;
    const rng = () => {
      if (!fired) { fired = true; void sql("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", t.id, t.u[1].id).run(); }
      return 0;
    };
    const r = await api(t.u[0], "POST", `/api/groups/${t.id}/join-requests/${n.id}/approve`, undefined, { ...deps, rng });
    expect([r.status, r.body.error.code]).toEqual([409, "conflict"]);
    expect(await all(t.id)).toEqual(before);
    expect(await one("SELECT 1 x FROM group_members WHERE group_id = ? AND user_id = ?", t.id, n.id)).toBeNull();
  });
});

describe("account deletion", () => {
  it("removes never-pair rows naming me in every group", async () => {
    const t = await team(4);
    await api(t.u[2], "PUT", `/api/groups/${t.id}/me`, { neverPair: [t.u[1].id] });
    expect((await api(t.u[1], "DELETE", "/api/me", undefined, deps)).status).toBe(200);
    expect((await one("SELECT count(*) n FROM never_pair WHERE other_id = ?", t.u[1].id)).n).toBe(0);
  });

  it("admin succession skips restricted members; only restricted left means the group goes", async () => {
    const t = await team(3);
    await sql("UPDATE group_members SET joined_at = '0' WHERE group_id = ? AND user_id = ?", t.id, t.u[1].id).run(); // earliest
    await api(t.u[0], "POST", `/api/groups/${t.id}/members/${t.u[1].id}/restrict`);
    expect((await api(t.u[0], "DELETE", "/api/me")).status).toBe(200);
    expect((await one("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?", t.id, t.u[2].id)).role).toBe("admin");

    const s = await team(2);
    await api(s.u[0], "POST", `/api/groups/${s.id}/members/${s.u[1].id}/restrict`);
    expect((await api(s.u[0], "DELETE", "/api/me")).status).toBe(200);
    expect(await one("SELECT 1 x FROM groups WHERE id = ?", s.id)).toBeNull();
  });

  it("a row still naming me as Santa that no repair covered is flagged for backup, not silently orphaned", async () => {
    const t = await cycle(4);
    await sql("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", t.id, t.u[1].id).run(); // a racing leave dropped the membership, the row stayed
    expect((await api(t.u[1], "DELETE", "/api/me", undefined, deps)).status).toBe(200);
    expect(await one("SELECT santa_id s, backup_needed b FROM assignments WHERE id = ?", `${t.id}-1`)).toEqual({ s: null, b: 1 });
  });
});

describe("more races (second audit)", () => {
  it("someone admitted while the draw runs makes the draw roll back, so nobody is left without a match", async () => {
    const t = await team(5);
    const late = await createUser("Late");
    let fired = false;
    const rng = () => {
      if (!fired) { fired = true; void sql("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', 'x')", t.id, late.id).run(); }
      return Math.random();
    };
    const r = await api(t.u[0], "POST", `/api/groups/${t.id}/draw`, undefined, { ...deps, rng });
    expect([r.status, r.body.error?.code]).toEqual([409, "conflict"]);
    expect(await all(t.id)).toEqual([]);
  });

  it("a request that raced an approval doesn't come back, and a stale one approves as a no-op", async () => {
    const t = await team(1);
    const u = await createUser("U");
    let calls = 0;
    const now = () => {
      if (++calls === 2) void sql("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', 'x')", t.id, u.id).run(); // approved meanwhile
      return deps.now();
    };
    expect(await api(u, "POST", `/api/join/${t.code}`, undefined, { now })).toEqual({ status: 200, body: { id: t.id, status: "member" } });
    expect(await one("SELECT 1 x FROM join_requests WHERE group_id = ? AND user_id = ?", t.id, u.id)).toBeNull();

    const d = await cycle(4);
    await sql("INSERT INTO join_requests (group_id, user_id, requested_at) VALUES (?, ?, 'x')", d.id, d.u[2].id).run(); // stale row for a member
    const before = await all(d.id);
    expect(await api(d.u[0], "POST", `/api/groups/${d.id}/join-requests/${d.u[2].id}/approve`, undefined, deps)).toEqual({ status: 200, body: { ok: true } });
    expect(await all(d.id)).toEqual(before);
    expect(await one("SELECT 1 x FROM join_requests WHERE group_id = ? AND user_id = ?", d.id, d.u[2].id)).toBeNull();
  });

  it("account deletion refuses if a live draw names me as giftee again after the repairs", async () => {
    const t = await cycle(5);
    const me = t.u[2];
    let batches = 0;
    const DB = new Proxy(env.DB, {
      get(target, k) {
        if (k !== "batch") return (target as any)[k]?.bind?.(target) ?? (target as any)[k];
        return async (stmts: D1PreparedStatement[]) => {
          if (++batches === 2) await sql("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES ('redraw', ?, NULL, ?)", t.id, me.id).run(); // a re-draw put me back
          return target.batch(stmts);
        };
      },
    });
    const res = await makeApp(deps).request("/api/me", { method: "DELETE", headers: { cookie: me.cookie } }, { ...env, DB });
    expect(res.status).toBe(409);
    expect(await one("SELECT 1 x FROM users WHERE id = ?", me.id)).not.toBeNull();
  });

  it("PUT /me for someone removed mid-request is not_found, not a 500", async () => {
    const t = await team(4);
    let calls = 0;
    const now = () => {
      if (++calls === 2) void sql("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", t.id, t.u[1].id).run();
      return deps.now();
    };
    const r = await api(t.u[1], "PUT", `/api/groups/${t.id}/me`, { card: { about: "x" } }, { now });
    expect(r.status).toBe(404);
  });
});
