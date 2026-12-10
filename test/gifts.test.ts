import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const REVEAL = Date.parse("2026-12-24T03:30:00.000Z");
const at = (h: number) => ({ now: () => new Date(REVEAL - h * 36e5) });
const keys = (v: any): string[] => (v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : []);

/** Drawn group of 5 (first is admin); returns who is whose Santa. */
async function drawn() {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const id = r.body.id as string;
  const members = [admin];
  for (let i = 1; i < 5; i++) {
    const u = await createUser(`M${i}`);
    await join(u, r.body.code, deps);
    members.push(u);
  }
  await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps);
  const rows = (await env.DB.prepare("SELECT santa_id, giftee_id FROM assignments WHERE group_id = ?").bind(id).all<any>()).results;
  const by = (uid: string) => members.find((m) => m.id === uid)!;
  const pair = rows.find((r) => r.giftee_id !== admin.id)!; // board hides the viewer's own backup flag
  return { id, admin, members, santa: by(pair.santa_id), giftee: by(pair.giftee_id), by, rows };
}
const outsider = async (d: Awaited<ReturnType<typeof drawn>>) => {
  const u = await createUser("Out");
  await env.DB.prepare("INSERT INTO group_members (group_id, user_id, role, sat_out, joined_at) VALUES (?, ?, 'member', 1, 'x')").bind(d.id, u.id).run();
  return u;
};

describe("gift status", () => {
  it("received before sent -> received; then sent -> confirmed", async () => {
    const d = await drawn();
    expect((await api(d.giftee, "POST", `/api/groups/${d.id}/received`, { note: "lovely" }, deps)).status).toBe(200);
    expect((await api(d.giftee, "GET", `/api/groups/${d.id}/my-gift`, undefined, deps)).body).toMatchObject({ state: "received" });
    await api(d.santa, "POST", `/api/groups/${d.id}/giftee`, undefined, deps);
    expect((await api(d.santa, "POST", `/api/groups/${d.id}/sent`, { hint: "wrapped in red" }, deps)).status).toBe(200);
    expect((await api(d.giftee, "GET", `/api/groups/${d.id}/my-gift`, undefined, deps)).body).toMatchObject({ state: "confirmed", hintOnSend: "wrapped in red" });
  });

  it("thank-you after received: stored once if none yet, never overwritten, links rejected", async () => {
    const d = await drawn();
    const note = () => env.DB.prepare("SELECT received_note n FROM assignments WHERE group_id = ? AND giftee_id = ?").bind(d.id, d.giftee.id).first<{ n: string | null }>().then((r) => r!.n);
    const post = (body?: object) => api(d.giftee, "POST", `/api/groups/${d.id}/received`, body, deps);
    expect((await post()).status).toBe(200);
    expect((await api(d.giftee, "GET", `/api/groups/${d.id}/my-gift`, undefined, deps)).body).toMatchObject({ state: "received", thanked: false });
    expect((await post({ note: "see www.x.com" })).status).toBe(400);
    expect((await post({ note: "thank you!" })).status).toBe(200);
    expect(await note()).toBe("thank you!");
    expect((await post({ note: "second try" })).status).toBe(200);
    expect(await note()).toBe("thank you!");
    expect((await api(d.giftee, "GET", `/api/groups/${d.id}/my-gift`, undefined, deps)).body).toMatchObject({ thanked: true });
  });

  it("hint with a URL -> 400 invalid_input; second /sent -> 409 already_sent", async () => {
    const d = await drawn();
    await api(d.santa, "POST", `/api/groups/${d.id}/giftee`, undefined, deps);
    const bad = await api(d.santa, "POST", `/api/groups/${d.id}/sent`, { hint: "see https://x.com" }, deps);
    expect([bad.status, bad.body.error.code]).toEqual([400, "invalid_input"]);
    expect((await api(d.santa, "POST", `/api/groups/${d.id}/sent`, undefined, deps)).status).toBe(200);
    const twice = await api(d.santa, "POST", `/api/groups/${d.id}/sent`, undefined, deps);
    expect([twice.status, twice.body.error.code]).toEqual([409, "already_sent"]);
  });

  it("non-pair member gets 404 on sent / received / my-gift", async () => {
    const d = await drawn();
    const o = await outsider(d);
    for (const [m, p] of [["POST", "sent"], ["POST", "received"], ["GET", "my-gift"], ["GET", "my-santa"], ["POST", "backup-request"]])
      expect([p, (await api(o, m, `/api/groups/${d.id}/${p}`, undefined, deps)).status]).toEqual([p, 404]);
  });

  it("overdue inside 48h of reveal allows backup; outside 409; same overdue in /giftee and /my-gift", async () => {
    const d = await drawn();
    const near = at(47);
    const mg = await api(d.giftee, "GET", `/api/groups/${d.id}/my-gift`, undefined, near);
    expect(mg.body).toMatchObject({ overdue: true, canRequestBackup: true });
    expect((await api(d.santa, "POST", `/api/groups/${d.id}/giftee`, undefined, near)).body.gift.overdue).toBe(true);
    expect((await api(d.giftee, "POST", `/api/groups/${d.id}/backup-request`, undefined, near)).status).toBe(200);
    const board = await api(d.admin, "GET", `/api/groups/${d.id}/board`, undefined, near);
    expect(board.body.needsBackup).toEqual([{ id: d.giftee.id, name: d.giftee.name }]);
    expect(board.body.overdue).toBe(5);

    const far = at(49);
    expect((await api(d.giftee, "GET", `/api/groups/${d.id}/my-gift`, undefined, far)).body).toMatchObject({ overdue: false, canRequestBackup: false });
    expect((await api(d.santa, "POST", `/api/groups/${d.id}/giftee`, undefined, far)).body.gift.overdue).toBe(false);
    const other = d.by(d.rows[1].giftee_id);
    const no = await api(other, "POST", `/api/groups/${d.id}/backup-request`, undefined, far);
    expect([no.status, no.body.error.code]).toEqual([409, "not_overdue"]);
    expect((await api(d.admin, "GET", `/api/groups/${d.id}/board`, undefined, far)).body.overdue).toBe(0);
  });
});

describe("board", () => {
  it("non-admin 403; counts; no key mentions santa", async () => {
    const d = await drawn();
    expect((await api(d.members[1], "GET", `/api/groups/${d.id}/board`, undefined, deps)).status).toBe(403);
    await api(d.santa, "POST", `/api/groups/${d.id}/giftee`, undefined, deps);
    await api(d.santa, "POST", `/api/groups/${d.id}/sent`, undefined, deps);
    await api(d.giftee, "POST", `/api/groups/${d.id}/received`, undefined, deps);
    await outsider(d);
    const b = await api(d.admin, "GET", `/api/groups/${d.id}/board`, undefined, deps);
    expect(b.body).toMatchObject({ joined: 6, sittingOut: 1, opened: 1, sent: 1, received: 1, confirmed: 1, overdue: 0 });
    expect(b.body.notOpened).toHaveLength(5); // the sitter is listed too
    expect(keys(b.body).filter((k) => /santa/i.test(k))).toEqual([]);
  });

  it("notOpened names before the 48h window, none inside it (the count stays)", async () => {
    const d = await drawn();
    expect((await api(d.admin, "GET", `/api/groups/${d.id}/board`, undefined, at(49))).body.notOpened).toHaveLength(5);
    const b = (await api(d.admin, "GET", `/api/groups/${d.id}/board`, undefined, at(47))).body;
    expect(b).toMatchObject({ joined: 5, sittingOut: 0, opened: 0, notOpened: [] });
  });
});

describe("board sit-out privacy", () => {
  const get = (d: Awaited<ReturnType<typeof drawn>>) => api(d.admin, "GET", `/api/groups/${d.id}/board`, undefined, deps).then((r) => r.body);
  const open = (d: Awaited<ReturnType<typeof drawn>>, n: number) =>
    env.DB.prepare("UPDATE group_members SET opened_match_at = 'x' WHERE group_id = ? AND user_id IN (SELECT user_id FROM group_members WHERE group_id = ? AND sat_out = 0 ORDER BY user_id LIMIT ?)").bind(d.id, d.id, n).run();

  it("with sitters, names show while 3+ wait (sitters included) and hide below that", async () => {
    const d = await drawn();
    const o1 = await outsider(d);
    const o2 = await outsider(d);
    let b = await get(d);
    expect(b.notOpened.map((n: any) => n.id)).toEqual(expect.arrayContaining([o1.id, o2.id]));
    expect(b.notOpened).toHaveLength(7);
    await open(d, 2); // waiting = 3
    b = await get(d);
    expect(b).toMatchObject({ opened: 2, sittingOut: 2 });
    expect(b.notOpened).toHaveLength(5);
    expect(b.notOpened.map((n: any) => n.id)).toEqual(expect.arrayContaining([o1.id, o2.id]));
    await open(d, 3); // waiting = 2
    expect((await get(d)).notOpened).toEqual([]);
    await open(d, 5); // waiting = 0
    expect(await get(d)).toMatchObject({ joined: 7, sittingOut: 2, opened: 5, notOpened: [] });
  });

  it("with no sitters, names still show at waiting = 1", async () => {
    const d = await drawn();
    await open(d, 4);
    const b = await get(d);
    expect(b).toMatchObject({ sittingOut: 0, opened: 4 });
    expect(b.notOpened).toHaveLength(1);
  });
});

describe("reveal, my-santa, leaderboard", () => {
  it("reveal on an undrawn group -> 409 not_ready; non-admin 403", async () => {
    const admin = await createUser("Solo");
    const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
    const x = await api(admin, "POST", `/api/groups/${r.body.id}/reveal`, undefined, deps);
    expect([x.status, x.body.error.code]).toEqual([409, "not_ready"]);
    const d = await drawn();
    expect((await api(d.members[1], "POST", `/api/groups/${d.id}/reveal`, undefined, deps)).status).toBe(403);
  });

  it("my-santa 409 before reveal, Santa after, hidden santa once the Santa's account is deleted", async () => {
    const d = await drawn();
    const before = await api(d.giftee, "GET", `/api/groups/${d.id}/my-santa`, undefined, deps);
    expect([before.status, before.body.error.code]).toEqual([409, "not_revealed"]);
    expect((await api(d.admin, "POST", `/api/groups/${d.id}/reveal`, undefined, deps)).status).toBe(200);
    expect((await api(d.giftee, "GET", `/api/groups/${d.id}/my-santa`, undefined, deps)).body).toEqual({ santa: { id: d.santa.id, name: d.santa.name } });
    await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(d.santa.id).run();
    expect((await api(d.giftee, "GET", `/api/groups/${d.id}/my-santa`, undefined, deps)).body).toEqual({ santa: null, hidden: "santa" });
  });

  it("a correct guess shows the Santa before reveal", async () => {
    const d = await drawn();
    await env.DB.prepare("UPDATE assignments SET guessed_correct_at = 'x' WHERE group_id = ? AND giftee_id = ?").bind(d.id, d.giftee.id).run();
    expect((await api(d.giftee, "GET", `/api/groups/${d.id}/my-santa`, undefined, deps)).body.santa.id).toBe(d.santa.id);
  });

  it("leaderboard 409 before reveal; after: detectives only (opted in), fewest guesses first, no hidden key", async () => {
    const d = await drawn();
    const early = await api(d.admin, "GET", `/api/groups/${d.id}/leaderboard`, undefined, deps);
    expect([early.status, early.body.error.code]).toEqual([409, "not_revealed"]);
    const [a, b, c] = d.rows.map((r) => d.by(r.giftee_id));
    const asg = async (u: any) => (await env.DB.prepare("SELECT id FROM assignments WHERE group_id = ? AND giftee_id = ?").bind(d.id, u.id).first<any>()).id;
    for (const [u, n] of [[a, 3], [b, 1]] as const) {
      await env.DB.prepare("UPDATE assignments SET guessed_correct_at = 'x' WHERE id = ?").bind(await asg(u)).run();
      await env.DB.prepare("UPDATE group_members SET leaderboard_opt_in = 1 WHERE group_id = ? AND user_id = ?").bind(d.id, u.id).run();
      for (let i = 0; i < n; i++)
        await env.DB.prepare("INSERT INTO messages (id, assignment_id, sender_role, kind, created_at) VALUES (?, ?, 'giftee', 'guess', 'x')").bind(crypto.randomUUID(), await asg(u)).run();
    }
    await env.DB.prepare("UPDATE assignments SET guessed_correct_at = 'x' WHERE id = ?").bind(await asg(c)).run(); // not opted in
    await api(d.admin, "POST", `/api/groups/${d.id}/reveal`, undefined, deps);
    const r = await api(d.admin, "GET", `/api/groups/${d.id}/leaderboard`, undefined, deps);
    expect(r.body).toEqual({ detectives: [{ name: b.name, guesses: 1 }, { name: a.name, guesses: 3 }] });
    expect(r.body).not.toHaveProperty("hidden");
  });
});
