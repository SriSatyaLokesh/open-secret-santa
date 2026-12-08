import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);

/** n players (u[0] is admin) in a known cycle u[i] -> u[i+1], plus a member who sat out. */
async function drawn(n: number, revealMode?: string) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24", ...(revealMode && { revealMode }) }, deps);
  const u = [admin];
  for (let i = 1; i <= n; i++) {
    const m = await createUser(`M${i}`);
    await api(m, "POST", `/api/join/${r.body.code}`, undefined, deps);
    u.push(m);
  }
  const sit = u.pop()!;
  const id = r.body.id as string;
  await env.DB.batch([
    sql("UPDATE group_members SET sat_out = 1 WHERE group_id = ? AND user_id = ?", id, sit.id),
    ...u.map((s, i) => sql("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES (?, ?, ?, ?)", `${id}-${i}`, id, s.id, u[(i + 1) % n].id)),
    sql("UPDATE groups SET draw_state = 'drawn', participants_at_draw = ? WHERE id = ?", n, id),
  ]);
  return { id, code: r.body.code as string, u, sit };
}
type T = Awaited<ReturnType<typeof drawn>>;
const reveal = (t: T) => api(t.u[0], "POST", `/api/groups/${t.id}/reveal`, undefined, deps);
const wall = (t: T, who = t.u[0]) => api(who, "GET", `/api/groups/${t.id}/reveal-wall`, undefined, deps);
const mySanta = (t: T, i: number) => api(t.u[i], "GET", `/api/groups/${t.id}/my-santa`, undefined, deps);
const secret = (t: T, i: number, on = true) => api(t.u[i], "PUT", `/api/groups/${t.id}/me`, { keepSecret: on }, deps);
const patch = (t: T, revealMode: string) => api(t.u[0], "PATCH", `/api/groups/${t.id}`, { revealMode }, deps);
const guessed = (t: T, i: number) => sql("UPDATE assignments SET guessed_correct_at = 'x' WHERE group_id = ? AND giftee_id = ?", t.id, t.u[i].id).run();
const who = (x: { id: string; name: string }) => ({ id: x.id, name: x.name });

describe("reveal mode setting", () => {
  it("defaults to private; set on create, returned by group and join preview; bad values 400", async () => {
    const t = await drawn(3);
    expect((await api(t.u[0], "GET", `/api/groups/${t.id}`)).body.revealMode).toBe("private");
    const a = await createUser("A");
    const r = await api(a, "POST", "/api/groups", { name: "P", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24", revealMode: "party" }, deps);
    expect((await api(a, "GET", `/api/groups/${r.body.id}`)).body.revealMode).toBe("party");
    expect((await api(await createUser("B"), "GET", `/api/join/${r.body.code}`)).body.revealMode).toBe("party");
    expect((await api(a, "POST", "/api/groups", { name: "P", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24", revealMode: "loud" }, deps)).status).toBe(400);
    expect((await api(a, "PATCH", `/api/groups/${r.body.id}`, { revealMode: "none" }, deps)).status).toBe(200);
    expect((await api(a, "GET", `/api/groups/${r.body.id}`)).body.revealMode).toBe("none");
  });

  it("after the draw only party -> private is allowed", async () => {
    const t = await drawn(3, "party");
    expect((await patch(t, "none")).body.error.code).toBe("group_locked");
    expect((await patch(t, "private")).status).toBe(200);
    for (const m of ["party", "none"]) expect([m, (await patch(t, m)).status]).toEqual([m, 409]);
    const n = await drawn(3, "none");
    for (const m of ["private", "party"]) expect([m, (await patch(n, m)).status]).toEqual([m, 409]);
    expect((await patch(n, "none")).status).toBe(200); // unchanged is fine
  });
});

describe("keep me secret", () => {
  it("only in the caller's own /me; settable until reveal, then 409", async () => {
    const t = await drawn(3);
    expect((await api(t.u[1], "GET", `/api/groups/${t.id}/me`)).body.keepSecret).toBe(false);
    expect((await api(t.u[1], "PUT", `/api/groups/${t.id}/me`, { keepSecret: "yes" })).status).toBe(400);
    expect((await secret(t, 1)).status).toBe(200);
    expect((await api(t.u[1], "GET", `/api/groups/${t.id}/me`)).body.keepSecret).toBe(true);
    expect((await api(t.u[2], "GET", `/api/groups/${t.id}/me`)).body.keepSecret).toBe(false);
    await reveal(t);
    const r = await secret(t, 1, false);
    expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
    expect((await api(t.u[1], "GET", `/api/groups/${t.id}/me`)).body.keepSecret).toBe(true);
  });
});

describe("/my-santa", () => {
  it("private: keep-secret hides the Santa after reveal unless the giftee guessed right", async () => {
    const t = await drawn(4);
    await secret(t, 0); // u0 is Santa of u1
    await secret(t, 1); // u1 is Santa of u2
    await guessed(t, 2);
    expect((await mySanta(t, 1)).status).toBe(409);
    expect((await mySanta(t, 2)).body).toEqual({ santa: who(t.u[1]) });
    await reveal(t);
    expect((await mySanta(t, 1)).body).toEqual({ santa: null, hidden: "santa" });
    expect((await mySanta(t, 2)).body).toEqual({ santa: who(t.u[1]) });
    expect((await mySanta(t, 3)).body).toEqual({ santa: who(t.u[2]) });
  });

  it("private: a keep-secret Santa who leaves after reveal stays hidden", async () => {
    const t = await drawn(3);
    await secret(t, 1); // u1 (non-admin) is Santa of u2
    await reveal(t);
    expect((await api(t.u[1], "DELETE", `/api/groups/${t.id}/members/me`, undefined, deps)).status).toBe(200);
    expect((await mySanta(t, 2)).body).toEqual({ santa: null, hidden: "santa" });
  });

  it("none: no Santa after reveal, except by a correct guess (even with keep-secret)", async () => {
    const t = await drawn(3, "none");
    await secret(t, 0);
    await guessed(t, 1);
    await reveal(t);
    expect((await mySanta(t, 1)).body).toEqual({ santa: who(t.u[0]) });
    expect((await mySanta(t, 2)).body).toEqual({ santa: null, hidden: "group" });
    expect((await mySanta(t, 0)).body).toEqual({ santa: null, hidden: "group" });
  });

  it("party: same per-giftee rules as private", async () => {
    const t = await drawn(3, "party");
    await secret(t, 0);
    await guessed(t, 2);
    await secret(t, 1);
    await reveal(t);
    expect((await mySanta(t, 1)).body).toEqual({ santa: null, hidden: "santa" });
    expect((await mySanta(t, 2)).body).toEqual({ santa: who(t.u[1]) });
    expect((await mySanta(t, 0)).body).toEqual({ santa: who(t.u[2]) });
  });
});

describe("reveal wall", () => {
  it("409 before reveal for every role, and in private/none after reveal", async () => {
    const t = await drawn(3, "party");
    for (const x of [...t.u, t.sit]) expect((await wall(t, x)).body.error.code).toBe("not_revealed");
    for (const m of ["private", "none"]) {
      const o = await drawn(3, m);
      await reveal(o);
      expect([m, (await wall(o)).status]).toEqual([m, 409]);
    }
    expect((await wall(t, await createUser("Outsider"))).status).toBe(404);
  });

  it("party: every member (sitter too) sees all pairs; sat-out never on it; leaderboard unchanged", async () => {
    const t = await drawn(4, "party");
    await guessed(t, 1);
    await api(t.u[1], "PUT", `/api/groups/${t.id}/me`, { leaderboardOptIn: true });
    await reveal(t);
    const pairs = t.u.map((s, i) => ({ santa: who(s), giftee: who(t.u[(i + 1) % 4]) }));
    for (const x of [...t.u, t.sit]) {
      const r = await wall(t, x);
      expect(r.status).toBe(200);
      expect(r.body.pairs).toHaveLength(4);
      expect(r.body.pairs).toEqual(expect.arrayContaining(pairs));
      expect(JSON.stringify(r.body)).not.toContain(t.sit.id);
    }
    expect((await api(t.u[2], "GET", `/api/groups/${t.id}/leaderboard`)).body).toEqual({ detectives: [{ name: t.u[1].name, guesses: 0 }] });
  });

  it("one hidden Santa, several, or a drop-out orphan: byte-identical { pairs: null }", async () => {
    const bodies: string[] = [];
    for (const hide of [[1], [0, 1, 2]]) {
      const t = await drawn(4, "party");
      for (const i of hide) await secret(t, i);
      await reveal(t);
      for (const x of [t.u[0], t.u[3]]) bodies.push(JSON.stringify((await wall(t, x)).body));
    }
    const o = await drawn(4, "party");
    await sql("UPDATE assignments SET santa_id = NULL WHERE group_id = ? AND santa_id = ?", o.id, o.u[2].id).run();
    await reveal(o);
    bodies.push(JSON.stringify((await wall(o)).body));
    expect(new Set(bodies)).toEqual(new Set(['{"pairs":null}']));
  });

  it("party -> private after reveal removes the wall", async () => {
    const t = await drawn(3, "party");
    await reveal(t);
    expect((await wall(t)).status).toBe(200);
    expect((await patch(t, "private")).status).toBe(200);
    expect((await wall(t)).status).toBe(409);
  });
});
