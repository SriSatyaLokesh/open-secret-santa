import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { makeApp } from "../worker/index";
import { api, createUser, join } from "./helpers";

// What still works, and what doesn't, once names are drawn: late joining, guessing, admin views and backup flags.
const at = (s: string) => ({ now: () => new Date(s) });
const deps = at("2026-12-01T00:00:00Z");
const late = at("2026-12-23T00:00:00Z"); // inside the 48 hours before the reveal
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);
const one = (q: string, ...a: unknown[]) => sql(q, ...a).first<any>();
type U = Awaited<ReturnType<typeof createUser>>;
type T = { id: string; code: string; u: U[] };

async function team(n: number): Promise<T> {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const u = [admin];
  for (let i = 1; i < n; i++) {
    const m = await createUser(`M${i}`);
    await join(m, r.body.code, deps);
    u.push(m);
  }
  return { id: r.body.id, code: r.body.code, u };
}
/** Drawn with a known cycle u[i] -> u[i+1]; row ids `${gid}-${i}`. `sitters` more members sit out. */
async function cycle(n: number, sitters = 0): Promise<T & { out: U[] }> {
  const t = await team(n + sitters);
  const [u, out] = [t.u.slice(0, n), t.u.slice(n)];
  await env.DB.batch([
    ...u.map((s, i) => sql("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES (?, ?, ?, ?)", `${t.id}-${i}`, t.id, s.id, u[(i + 1) % n].id)),
    ...out.map((s) => sql("UPDATE group_members SET sat_out = 1 WHERE group_id = ? AND user_id = ?", t.id, s.id)),
    sql("UPDATE groups SET draw_state = 'drawn', participants_at_draw = ? WHERE id = ?", n, t.id),
  ]);
  return { ...t, u, out };
}
const open = (t: T, ...who: U[]) => env.DB.batch(who.map((m) => sql("UPDATE group_members SET opened_match_at = 'x' WHERE group_id = ? AND user_id = ?", t.id, m.id)));
const note = (t: T, i: number) => sql("INSERT INTO messages (id, assignment_id, sender_role, kind, body, created_at) VALUES (?, ?, 'giftee', 'question', 'hi?', 'x')", crypto.randomUUID(), `${t.id}-${i}`).run();
const newcomer = async (t: T, d: object = deps) => { const n = await createUser("New"); return { n, r: await join(n, t.code, d) }; };
const leave = (t: T, who: U, d: object = deps) => api(who, "DELETE", `/api/groups/${t.id}/members/me`, undefined, d);
const remove = (t: T, who: U, d: object = deps) => api(t.u[0], "DELETE", `/api/groups/${t.id}/members/${who.id}`, undefined, d);
const left = async (t: T) => (await one("SELECT left_since_draw n FROM groups WHERE id = ?", t.id)).n;
const REFUSED = { status: 409, body: { error: { code: "group_locked", message: "This group can't take new people now that matches are being opened." } } };

describe("joining after the draw: limits", () => {
  it("needs 2 people besides the approving admin who still have to open", async () => {
    const t = await cycle(4);
    await open(t, t.u[1]);
    expect((await newcomer(t)).r.status).toBe(200); // u2 and u3 wait
    await open(t, t.u[2]);
    expect((await newcomer(t)).r).toEqual(REFUSED); // u3, the admin and the first newcomer wait
  });

  it("gives the same answer whether the admin plays, has opened or sits out", async () => {
    for (const [waiting, status] of [[2, 200], [1, 409]] as const)
      for (const admin of ["waits", "opened", "sits out"]) {
        const t = await cycle(5, 1);
        if (admin === "opened") await open(t, t.u[0]);
        if (admin === "sits out") { // the sitter is the admin instead, and u0 one more player who has opened
          await sql("UPDATE group_members SET role = CASE user_id WHEN ?2 THEN 'admin' ELSE 'member' END WHERE group_id = ?1", t.id, t.out[0].id).run();
          await open(t, t.u[0]);
        }
        await open(t, ...t.u.slice(1, 5 - waiting));
        expect([waiting, admin, (await newcomer(t)).r.status]).toEqual([waiting, admin, status]);
      }
  });

  it("stops after 2 people have left since the draw", async () => {
    const t = await cycle(8);
    expect((await leave(t, t.u[2])).status).toBe(200);
    const { n, r } = await newcomer(t);
    expect(r.status).toBe(200);
    expect((await remove(t, n)).status).toBe(200); // a newcomer who goes again counts too
    expect(await left(t)).toBe(2);
    expect((await newcomer(t)).r).toEqual(REFUSED);
  });

  it("someone removed by mistake can come back once, with a new match", async () => {
    const t = await cycle(5);
    expect((await remove(t, t.u[2])).status).toBe(200);
    expect((await join(t.u[2], t.code, deps)).status).toBe(200);
    expect((await api(t.u[2], "POST", `/api/groups/${t.id}/giftee`, undefined, deps)).body.giftee).not.toBeNull();
  });

  it("every refusal reads the same, and the late window keeps its own message", async () => {
    const few = await cycle(4);
    await open(few, few.u[1], few.u[2]);
    const gone = await cycle(6);
    await sql("UPDATE groups SET left_since_draw = 2 WHERE id = ?", gone.id).run();
    const none = await cycle(4);
    for (let i = 0; i < 4; i++) await note(none, i);
    for (const t of [few, gone, none]) expect((await newcomer(t)).r).toEqual(REFUSED);
    const { n } = await newcomer(gone);
    expect((await api(gone.u[0], "POST", `/api/groups/${gone.id}/join-requests/${n.id}/approve`, undefined, late)).body.error.message).toBe("It's too close to the exchange to join.");
  });

  it("a full group says it is full, with or without a free pair", async () => {
    for (const blocked of [false, true]) {
      const t = await cycle(4);
      const n = await createUser("New");
      expect((await api(n, "POST", `/api/join/${t.code}`, undefined, deps)).status).toBe(202);
      await env.DB.batch(Array.from({ length: 96 }, () => crypto.randomUUID()).flatMap((uid) => [
        sql("INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, 'f@x', 'F', 'x')", uid, `sub-${uid}`),
        sql("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', 'x')", t.id, uid),
      ]));
      if (blocked) for (let i = 0; i < 4; i++) await note(t, i);
      const r = await api(t.u[0], "POST", `/api/groups/${t.id}/join-requests/${n.id}/approve`, undefined, deps);
      expect([blocked, r.status, r.body.error.code]).toEqual([blocked, 409, "group_full"]);
    }
  });

  it("both limits are checked again as the newcomer is added", async () => {
    for (const change of ["UPDATE groups SET left_since_draw = 2 WHERE id = ?1", "UPDATE group_members SET opened_match_at = 'x' WHERE group_id = ?1 AND user_id <> ?2"]) {
      const t = await cycle(5);
      for (const i of [0, 2, 3, 4]) await note(t, i); // only u1 -> u2 is free, and u1 stays unopened
      const n = await createUser("New");
      await api(n, "POST", `/api/join/${t.code}`, undefined, deps);
      let fired = false;
      const rng = () => { if (!fired) { fired = true; void sql(change, ...(change.includes("?2") ? [t.id, t.u[1].id] : [t.id])).run(); } return 0; };
      const r = await api(t.u[0], "POST", `/api/groups/${t.id}/join-requests/${n.id}/approve`, undefined, { ...deps, rng });
      expect([r.status, r.body.error.code]).toEqual([409, "conflict"]);
      expect(await one("SELECT 1 x FROM group_members WHERE group_id = ? AND user_id = ?", t.id, n.id)).toBeNull();
      expect((await one("SELECT count(*) n FROM assignments WHERE group_id = ?", t.id)).n).toBe(5);
    }
  });
});

describe("departures since the draw", () => {
  it("each one counts once: leaving, removal and account deletion, playing or not", async () => {
    const t = await cycle(7, 3);
    expect((await leave(t, t.u[1])).status).toBe(200);
    expect((await remove(t, t.u[3])).status).toBe(200);
    expect((await api(t.u[5], "DELETE", "/api/me", undefined, deps)).status).toBe(200);
    expect(await left(t)).toBe(3);
    await leave(t, t.out[0]);
    await remove(t, t.out[1]);
    await api(t.out[2], "DELETE", "/api/me", undefined, deps);
    expect(await left(t)).toBe(6);
  });

  it("someone whose pairs are already gone counts once", async () => {
    const t = await cycle(5);
    await sql("DELETE FROM assignments WHERE group_id = ?1 AND (santa_id = ?2 OR giftee_id = ?2)", t.id, t.u[2].id).run();
    await leave(t, t.u[2]);
    expect(await left(t)).toBe(1);
  });

  it("two removals of one person at once, or a refused one, don't count twice", async () => {
    const t = await cycle(5, 1);
    await Promise.all([remove(t, t.out[0]), remove(t, t.out[0])]);
    expect(await left(t)).toBe(1);
    expect((await leave(t, t.u[0])).status).toBe(409); // the last admin stays
    expect(await left(t)).toBe(1);
  });

  it("an account deletion that has to be tried again counts once", async () => {
    const t = await cycle(5);
    const me = t.u[2];
    let batches = 0;
    const DB = new Proxy(env.DB, {
      get(target, k) {
        if (k !== "batch") return (target as any)[k]?.bind?.(target) ?? (target as any)[k];
        return async (stmts: D1PreparedStatement[]) => {
          if (++batches === 2) await sql("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES ('again', ?, NULL, ?)", t.id, me.id).run();
          return target.batch(stmts);
        };
      },
    });
    const res = await makeApp(deps).request("/api/me", { method: "DELETE", headers: { cookie: me.cookie } }, { ...env, DB });
    expect([res.status, await left(t)]).toEqual([409, 0]);
    expect((await api(me, "DELETE", "/api/me", undefined, deps)).status).toBe(200);
    expect(await left(t)).toBe(1);
  });

  it("only counts between the draw and the reveal", async () => {
    const t = await team(5);
    await leave(t, t.u[4]);
    expect(await left(t)).toBe(0);
    const r = await cycle(5);
    await sql("UPDATE groups SET draw_state = 'revealed' WHERE id = ?", r.id).run();
    await leave(r, r.u[4]);
    expect(await left(r)).toBe(0);
  });

  it("a new draw starts over; a refused one changes nothing", async () => {
    const t = await cycle(6);
    const { n } = await newcomer(t);
    const flags = async () => [await left(t), (await one("SELECT joined_late j FROM group_members WHERE group_id = ? AND user_id = ?", t.id, n.id)).j];
    await leave(t, t.u[2]);
    expect(await flags()).toEqual([1, 1]);
    await open(t, t.u[1]);
    expect((await api(t.u[0], "POST", `/api/groups/${t.id}/draw`, undefined, deps)).status).toBe(409);
    expect(await flags()).toEqual([1, 1]);
    await sql("UPDATE group_members SET opened_match_at = NULL WHERE group_id = ?", t.id).run();
    expect((await api(t.u[0], "POST", `/api/groups/${t.id}/draw`, undefined, deps)).status).toBe(200);
    expect(await flags()).toEqual([0, 0]);
  });
});

describe("guesses after the draw", () => {
  const send = (t: T, who: U, b: object, d: object = deps) => api(who, "POST", `/api/groups/${t.id}/thread`, { as: "giftee", ...b }, d);
  const guess = (t: T, who: U, whom: U, d?: object) => send(t, who, { kind: "guess", guessMemberId: whom.id }, d);
  const view = async (t: T, who: U, as = "giftee") => (await api(who, "GET", `/api/groups/${t.id}/thread?as=${as}`, undefined, deps)).body;
  const messages = async (t: T) => (await one("SELECT count(*) n FROM messages m JOIN assignments a ON a.id = m.assignment_id WHERE a.group_id = ? AND m.kind = 'guess'", t.id)).n;

  it("start once someone has opened their match; questions don't wait", async () => {
    const t = await cycle(6);
    expect(await guess(t, t.u[1], t.u[3])).toEqual({ status: 409, body: { error: { code: "not_ready", message: "You can guess once someone has opened their match" } } });
    expect(await messages(t)).toBe(0);
    expect(await view(t, t.u[1])).toMatchObject({ left: { mine: 10, guesses: 0 }, guessing: "not_yet" });
    expect((await send(t, t.u[1], { kind: "question", body: "Tea?" })).status).toBe(201);
    await api(t.u[4], "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect(await view(t, t.u[1])).toMatchObject({ left: { mine: 9, guesses: 2 }, guessing: "open" });
    expect((await guess(t, t.u[1], t.u[3])).status).toBe(201);
  });

  it("aren't for someone who joined after the draw; questions and hints are", async () => {
    const t = await cycle(6);
    await sql("UPDATE groups SET draw_state = 'locked' WHERE id = ?", t.id).run();
    const { n } = await newcomer(t);
    expect(await guess(t, n, t.u[3])).toEqual({ status: 409, body: { error: { code: "game_off", message: "You joined after the draw, so you can't guess. Questions and hints still work." } } });
    expect(await messages(t)).toBe(0);
    expect(await view(t, n)).toMatchObject({ gameOn: true, left: { mine: 10, guesses: 0 }, guessing: "late" });
    expect((await send(t, n, { kind: "question", body: "Tea?" })).status).toBe(201);
    await api(n, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect((await send(t, n, { as: "santa", kind: "hint", body: "Tea" })).status).toBe(201);
    const theirs = await one("SELECT santa_id s FROM assignments WHERE group_id = ? AND giftee_id = ?", t.id, n.id); // their Santa isn't told why
    const santa = t.u.find((m) => m.id === theirs.s)!;
    await api(santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect(await view(t, santa, "santa")).not.toHaveProperty("guessing");
  });

  // The 1st now() is the session check; the 2nd runs after the handler's reads and before the insert.
  it("both rules are in the insert too", async () => {
    for (const [change, code] of [["UPDATE groups SET draw_state = 'drawn' WHERE id = ?1", "not_ready"], ["UPDATE group_members SET joined_late = 1 WHERE group_id = ?1", "game_off"]]) {
      const t = await cycle(6);
      await sql("UPDATE groups SET draw_state = 'locked' WHERE id = ?", t.id).run();
      let n = 0;
      const r = await guess(t, t.u[1], t.u[3], { now: () => { if (++n === 2) void sql(change, t.id).run(); return deps.now(); } });
      expect([r.status, r.body.error.code]).toEqual([409, code]);
      expect(await messages(t)).toBe(0);
    }
  });
});

describe("admin views after the draw", () => {
  it("say how many have opened, never who", async () => {
    const t = await cycle(8);
    await open(t, t.u[1], t.u[2], t.u[3]);
    const board = (await api(t.u[0], "GET", `/api/groups/${t.id}/board`, undefined, deps)).body;
    expect(board).toMatchObject({ joined: 8, opened: 3 });
    expect(board).not.toHaveProperty("notOpened");
    for (const r of (await api(t.u[0], "GET", `/api/groups/${t.id}/admin/members`, undefined, deps)).body) expect(r).not.toHaveProperty("opened");
  });

  it("reports carry the date only", async () => {
    const t = await cycle(4);
    await sql("INSERT INTO messages (id, assignment_id, sender_role, kind, body, created_at, reported) VALUES ('m', ?, 'santa', 'hint', 'Rude', '2026-12-01T09:41:00.000Z', 1)", `${t.id}-1`).run();
    expect((await api(t.u[0], "GET", `/api/groups/${t.id}/admin/reports`, undefined, deps)).body).toEqual([{ messageId: "m", body: "Rude", createdAt: "2026-12-01" }]);
  });
});

describe("backup flag when someone leaves", () => {
  // X = u2 gives to G = u3 and can't be handed on, because u1 already sent.
  const stuck = async () => {
    const t = await cycle(5);
    await sql("UPDATE assignments SET sent_at = 's' WHERE id = ?", `${t.id}-1`).run();
    return t;
  };
  const row = (t: T) => one("SELECT santa_id s, backup_needed b FROM assignments WHERE group_id = ? AND giftee_id = ?", t.id, t.u[3].id);
  const flagged = async (t: T) => (await api(t.u[0], "GET", `/api/groups/${t.id}/board`, undefined, late)).body.needsBackup.map((x: any) => x.id);

  for (const [how, go] of [
    ["removal", (t: T, d: object) => remove(t, t.u[2], d)],
    ["leaving", (t: T, d: object) => leave(t, t.u[2], d)],
    ["account deletion", (t: T, d: object) => api(t.u[2], "DELETE", "/api/me", undefined, d)],
  ] as const)
    it(`${how}: set before the late window; inside it the giftee asks`, async () => {
      const early = await stuck();
      expect((await go(early, deps)).status).toBe(200);
      expect(await row(early)).toEqual({ s: null, b: 1 });
      const t = await stuck();
      expect((await go(t, late)).status).toBe(200);
      expect(await row(t)).toEqual({ s: null, b: 0 });
      expect(await flagged(t)).toEqual([]);
      expect((await api(t.u[3], "GET", `/api/groups/${t.id}/my-gift`, undefined, late)).body.canRequestBackup).toBe(true);
      expect((await api(t.u[3], "POST", `/api/groups/${t.id}/backup-request`, undefined, late)).status).toBe(200);
      expect(await flagged(t)).toEqual([t.u[3].id]);
    });

  it("the late window starts exactly 48 hours before the reveal", async () => {
    for (const [before, b] of [[1, 1], [0, 0]]) {
      const t = await stuck();
      const lateAt = Date.parse("2026-12-22T03:30:00.000Z"); // 48 hours before the reveal, 9:00 am in India
      expect((await leave(t, t.u[2], at(new Date(lateAt - before).toISOString()))).status).toBe(200);
      expect([before, await row(t)]).toEqual([before, { s: null, b }]);
    }
  });

  it("an account deletion that finds an unrepaired row follows the same rule", async () => {
    for (const [d, b] of [[deps, 1], [late, 0]] as const) {
      const t = await cycle(4);
      await sql("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", t.id, t.u[1].id).run();
      expect((await api(t.u[1], "DELETE", "/api/me", undefined, d)).status).toBe(200);
      expect(await one("SELECT santa_id s, backup_needed b FROM assignments WHERE id = ?", `${t.id}-1`)).toEqual({ s: null, b });
    }
  });
});

describe("never-pair lists", () => {
  const put = (t: T, who: U, b: object) => api(who, "PUT", `/api/groups/${t.id}/me`, b, deps);
  const draw = (t: T) => api(t.u[0], "POST", `/api/groups/${t.id}/draw`, undefined, deps);

  it("the limit counts only people who play", async () => {
    const t = await team(6);
    await put(t, t.u[5], { sitOut: true });
    expect((await put(t, t.u[1], { neverPair: [t.u[2].id, t.u[3].id] })).status).toBe(400);
    expect((await put(t, t.u[1], { neverPair: [t.u[2].id] })).status).toBe(200);
  });

  it("a longer list saved earlier can stay or shrink but not change, and the draw waits for it", async () => {
    const t = await team(6);
    const [a, b, c] = [t.u[2].id, t.u[3].id, t.u[4].id];
    expect((await put(t, t.u[1], { neverPair: [a, b] })).status).toBe(200);
    await put(t, t.u[5], { sitOut: true });
    expect((await put(t, t.u[1], { neverPair: [a, b], card: { address: "Home" } })).status).toBe(200);
    expect((await put(t, t.u[1], { neverPair: [a, c] })).status).toBe(400);
    const r = await draw(t);
    expect([r.status, r.body.error.code]).toEqual([422, "draw_impossible"]);
    expect((await put(t, t.u[1], { neverPair: [a] })).status).toBe(200);
    expect((await draw(t)).status).toBe(200);
  });

  it("4 players can still keep one couple apart", async () => {
    const t = await team(4);
    expect((await put(t, t.u[1], { neverPair: [t.u[2].id] })).status).toBe(200);
    expect((await draw(t)).status).toBe(200);
  });
});
