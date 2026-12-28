import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
type U = Awaited<ReturnType<typeof createUser>>;

/** A drawn group of n members (first is admin). `prep` runs before the draw. */
async function drawn(n: number, prep?: (id: string, members: U[]) => Promise<unknown>) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const id = r.body.id as string;
  const members = [admin];
  for (let i = 1; i < n; i++) {
    const u = await createUser(`M${i}`);
    await join(u, r.body.code, deps);
    members.push(u);
  }
  await prep?.(id, members);
  expect((await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps)).status).toBe(200);
  for (const m of members) await api(m, "POST", `/api/groups/${id}/giftee`, undefined, deps); // a Santa writes only after opening
  const rows = (await env.DB.prepare("SELECT id, santa_id, giftee_id FROM assignments WHERE group_id = ?").bind(id).all<any>()).results;
  const by = (uid: string) => members.find((m) => m.id === uid)!;
  const pairs = rows.map((a) => ({ aid: a.id as string, santa: by(a.santa_id), giftee: by(a.giftee_id) }));
  const p = pairs[0];
  const others = members.filter((m) => m !== p.santa && m !== p.giftee);
  return { id, admin, members, pairs, ...p, others };
}

const send = (u: U, id: string, b: object) => api(u, "POST", `/api/groups/${id}/thread`, b, deps);
const hint = (u: U, id: string, body = "Likes tea") => send(u, id, { as: "santa", kind: "hint", body });
const guess = (u: U, id: string, who: U) => send(u, id, { as: "giftee", kind: "guess", guessMemberId: who.id });
const view = (u: U, id: string, as: string) => api(u, "GET", `/api/groups/${id}/thread?as=${as}`, undefined, deps);
const code = (r: { status: number; body: any }) => [r.status, r.body?.error?.code];
const count = async (aid: string, extra = "") =>
  (await env.DB.prepare(`SELECT count(*) n FROM messages WHERE assignment_id = ? ${extra}`).bind(aid).first<{ n: number }>())!.n;
const keys = (v: any): string[] => (v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : []);

describe("thread", () => {
  it("Santa sends 10 hints, the 11th is limit_reached; both sides see them", async () => {
    const g = await drawn(6);
    for (let i = 0; i < 10; i++) expect((await hint(g.santa, g.id)).status).toBe(201);
    expect(code(await hint(g.santa, g.id))).toEqual([409, "limit_reached"]);
    const s = (await view(g.santa, g.id, "santa")).body;
    expect(s).toMatchObject({ gameOn: true, closed: false, left: { mine: 0, guesses: null } });
    expect(s.messages).toHaveLength(10);
    const t = (await view(g.giftee, g.id, "giftee")).body;
    expect(t.messages[0]).toEqual({ id: expect.any(String), from: "them", kind: "hint", body: "Likes tea" });
    expect(t.left).toEqual({ mine: 10, guesses: 2 });
  });

  it("concurrency: with 9 stored, 3 parallel sends -> exactly 1 succeeds", async () => {
    const g = await drawn(6);
    for (let i = 0; i < 9; i++) await hint(g.santa, g.id);
    const rs = await Promise.all([1, 2, 3].map(() => hint(g.santa, g.id)));
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect(await count(g.aid)).toBe(10);
  });

  it("cap: 7 project-mates -> 3 guesses, the 4th is limit_reached", async () => {
    const g = await drawn(9);
    const pid = crypto.randomUUID();
    const inProject = [g.giftee, ...g.members.filter((m) => m !== g.giftee).slice(0, 7)];
    await env.DB.batch([
      env.DB.prepare("INSERT INTO projects (id, group_id, name) VALUES (?, ?, 'P')").bind(pid, g.id),
      ...inProject.map((m) => env.DB.prepare("INSERT INTO member_projects (group_id, user_id, project_id) VALUES (?, ?, ?)").bind(g.id, m.id, pid)),
    ]);
    expect((await view(g.giftee, g.id, "giftee")).body.left.guesses).toBe(3);
    for (let i = 0; i < 3; i++) expect((await guess(g.giftee, g.id, g.others[i])).body).toEqual({ id: expect.any(String), correct: false });
    expect(code(await guess(g.giftee, g.id, g.others[3]))).toEqual([409, "limit_reached"]);
    expect((await view(g.giftee, g.id, "giftee")).body.left.guesses).toBe(0);
  });

  it("concurrency at the guess cap: at cap-1, 2 parallel guesses -> 1 succeeds", async () => {
    const g = await drawn(6); // c = 5 -> cap 2
    await guess(g.giftee, g.id, g.others[0]);
    const rs = await Promise.all([guess(g.giftee, g.id, g.others[1]), guess(g.giftee, g.id, g.others[2])]);
    expect(rs.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await count(g.aid, "AND kind = 'guess'")).toBe(2);
  });

  it("a correct guess returns the Santa's name; any guess afterwards is limit_reached", async () => {
    const g = await drawn(6);
    const r = await guess(g.giftee, g.id, g.santa);
    expect([r.status, r.body]).toEqual([201, { id: expect.any(String), correct: true, santa: { id: g.santa.id, name: g.santa.name } }]);
    expect(code(await guess(g.giftee, g.id, g.others[0]))).toEqual([409, "limit_reached"]);
    expect((await view(g.giftee, g.id, "giftee")).body.left.guesses).toBe(0);
  });

  it("a correct guess at the cap is limit_reached and records nothing", async () => {
    const g = await drawn(6);
    await guess(g.giftee, g.id, g.others[0]);
    await guess(g.giftee, g.id, g.others[1]);
    expect(code(await guess(g.giftee, g.id, g.santa))).toEqual([409, "limit_reached"]);
    expect(await env.DB.prepare("SELECT guessed_correct_at x FROM assignments WHERE id = ?").bind(g.aid).first("x")).toBeNull();
  });

  it("the Santa's view omits wrong guesses but shows the correct one", async () => {
    const g = await drawn(6);
    await guess(g.giftee, g.id, g.others[0]);
    await guess(g.giftee, g.id, g.santa);
    const s = (await view(g.santa, g.id, "santa")).body.messages;
    expect(s).toEqual([{ id: expect.any(String), from: "them", kind: "guess", body: "", guess: { memberId: g.santa.id, correct: true } }]);
    expect((await view(g.giftee, g.id, "giftee")).body.messages).toHaveLength(2);
  });

  it("guessing a sat-out member is accepted as a wrong guess", async () => {
    let out!: U;
    const g = await drawn(7, async (id, ms) => {
      out = ms[6];
      await env.DB.prepare("UPDATE group_members SET sat_out = 1 WHERE group_id = ? AND user_id = ?").bind(id, out.id).run();
    });
    expect((await guess(g.giftee, g.id, out)).body).toEqual({ id: expect.any(String), correct: false });
  });

  it("guessMemberId must be another member of the group", async () => {
    const g = await drawn(6);
    const stranger = await createUser("Stranger");
    expect(code(await guess(g.giftee, g.id, g.giftee))).toEqual([400, "invalid_input"]);
    expect(code(await guess(g.giftee, g.id, stranger))).toEqual([400, "invalid_input"]);
  });

  it("a group of 5 is game_off for every kind", async () => {
    const g = await drawn(5);
    expect(code(await send(g.giftee, g.id, { as: "giftee", kind: "question", body: "Hi?" }))).toEqual([409, "game_off"]);
    expect(code(await hint(g.santa, g.id))).toEqual([409, "game_off"]);
    expect(code(await guess(g.giftee, g.id, g.santa))).toEqual([409, "game_off"]);
    expect((await view(g.giftee, g.id, "giftee")).body).toEqual({ messages: [], left: { mine: 0, guesses: null }, gameOn: false, closed: false, startsAt: null });
  });

  it("a giftee who opted out is game_off; the Santa's own opt-out changes nothing", async () => {
    const g = await drawn(6);
    const opt = (u: U) => env.DB.prepare("UPDATE group_members SET game_opt_out = 1 WHERE group_id = ? AND user_id = ?").bind(g.id, u.id).run();
    await opt(g.santa);
    expect((await send(g.giftee, g.id, { as: "giftee", kind: "question", body: "Hi?" })).status).toBe(201);
    await opt(g.giftee);
    expect(code(await guess(g.giftee, g.id, g.santa))).toEqual([409, "game_off"]);
    expect(code(await hint(g.santa, g.id))).toEqual([409, "game_off"]);
  });

  // The 1st deps.now() is auth; the 2nd runs between the pair() check and the INSERT batch, so it hooks the race.
  const racing = (sql: string, ...args: string[]) => { let n = 0; return { now: () => { if (++n === 2) void env.DB.prepare(sql).bind(...args).run(); return new Date("2026-12-01T00:00:00Z"); } }; };

  it("game turned off between the check and the insert records nothing", async () => {
    const g = await drawn(6);
    const r = await api(g.giftee, "POST", `/api/groups/${g.id}/thread`, { as: "giftee", kind: "question", body: "Hi?" }, racing("UPDATE groups SET game_on = 0 WHERE id = ?", g.id));
    expect(code(r)).toEqual([409, "game_off"]);
    expect(await count(g.aid)).toBe(0);
  });

  it("giftee opt-out between the check and the insert records nothing", async () => {
    const g = await drawn(6);
    const r = await api(g.santa, "POST", `/api/groups/${g.id}/thread`, { as: "santa", kind: "hint", body: "Tea" }, racing("UPDATE group_members SET game_opt_out = 1 WHERE group_id = ? AND user_id = ?", g.id, g.giftee.id));
    expect(code(r)).toEqual([409, "game_off"]);
    expect(await count(g.aid)).toBe(0);
  });

  it("left.guesses and left.mine are counted independently", async () => {
    const g = await drawn(6);
    await guess(g.giftee, g.id, g.others[0]);
    expect((await view(g.giftee, g.id, "giftee")).body.left).toEqual({ mine: 10, guesses: 1 });
    for (let i = 0; i < 10; i++) await send(g.giftee, g.id, { as: "giftee", kind: "question", body: `Q${i}?` });
    expect((await view(g.giftee, g.id, "giftee")).body.left).toEqual({ mine: 0, guesses: 1 });
    expect(code(await send(g.giftee, g.id, { as: "giftee", kind: "question", body: "Q11?" }))).toEqual([409, "limit_reached"]);
    expect((await guess(g.giftee, g.id, g.others[1])).status).toBe(201);
  });

  it("roles: Santa can't guess or ask, giftee can't hint; bodies are validated", async () => {
    const g = await drawn(6);
    expect(code(await send(g.santa, g.id, { as: "santa", kind: "guess", guessMemberId: g.giftee.id }))).toEqual([400, "invalid_input"]);
    expect(code(await send(g.santa, g.id, { as: "santa", kind: "question", body: "x" }))).toEqual([400, "invalid_input"]);
    expect(code(await send(g.giftee, g.id, { as: "giftee", kind: "hint", body: "x" }))).toEqual([400, "invalid_input"]);
    expect(code(await hint(g.santa, g.id, "see https://x.y"))).toEqual([400, "invalid_input"]);
    expect(code(await send(g.santa, g.id, { as: "judge", kind: "hint", body: "x" }))).toEqual([400, "invalid_input"]);
    expect(code(await view(g.santa, g.id, "constructor"))).toEqual([400, "invalid_input"]);
    expect((await send(g.giftee, g.id, { as: "giftee", kind: "question", body: "Big?" })).status).toBe(201);
    expect((await send(g.santa, g.id, { as: "santa", kind: "answer", body: "Small" })).status).toBe(201);
  });

  it("report, admin reports list without author, hide shows an empty hidden message", async () => {
    const g = await drawn(6);
    const mid = (await hint(g.santa, g.id, "Rude")).body.id;
    const other = g.others.find((m) => m !== g.admin)!;
    expect(code(await api(other, "POST", `/api/messages/${mid}/report`))).toEqual([404, "not_found"]);
    expect(code(await api(g.santa, "POST", `/api/messages/${mid}/report`))).toEqual([404, "not_found"]);
    expect(code(await api(g.giftee, "POST", `/api/messages/nope/report`))).toEqual([404, "not_found"]);
    expect((await api(g.giftee, "POST", `/api/messages/${mid}/report`)).status).toBe(200);

    const nonAdmin = g.members.find((m) => m !== g.admin)!;
    expect(code(await api(nonAdmin, "GET", `/api/groups/${g.id}/admin/reports`))).toEqual([403, "forbidden"]);
    const list = await api(g.admin, "GET", `/api/groups/${g.id}/admin/reports`);
    expect(list.body).toEqual([{ messageId: mid, body: "Rude", createdAt: expect.any(String) }]);
    for (const k of keys(list.body)) expect(k).not.toMatch(/author|sender|assignment|kind/i);

    expect((await api(g.admin, "POST", `/api/groups/${g.id}/admin/messages/${mid}/hide`)).status).toBe(200);
    expect((await view(g.giftee, g.id, "giftee")).body.messages).toEqual([{ id: mid, from: "them", kind: "hint", body: "", hidden: true }]);
  });

  it("guess rows can't be reported", async () => {
    const g = await drawn(6);
    const mid = (await guess(g.giftee, g.id, g.others[0])).body.id;
    expect(code(await api(g.santa, "POST", `/api/messages/${mid}/report`))).toEqual([404, "not_found"]);
  });

  it("hide and close-thread on another group's message are not_found", async () => {
    const a = await drawn(6);
    const b = await drawn(6);
    const mid = (await hint(a.santa, a.id)).body.id;
    expect(code(await api(b.admin, "POST", `/api/groups/${b.id}/admin/messages/${mid}/hide`))).toEqual([404, "not_found"]);
    expect(code(await api(b.admin, "POST", `/api/groups/${b.id}/admin/messages/${mid}/close-thread`))).toEqual([404, "not_found"]);
    expect(await env.DB.prepare("SELECT hidden FROM messages WHERE id = ?").bind(mid).first("hidden")).toBe(0);
  });

  it("close-thread closes it: GET closed, POST thread_closed", async () => {
    const g = await drawn(6);
    const mid = (await hint(g.santa, g.id)).body.id;
    expect((await api(g.giftee, "POST", `/api/messages/${mid}/report`)).status).toBe(200);
    expect((await api(g.admin, "POST", `/api/groups/${g.id}/admin/messages/${mid}/close-thread`)).status).toBe(200);
    expect((await view(g.giftee, g.id, "giftee")).body.closed).toBe(true);
    expect(code(await hint(g.santa, g.id))).toEqual([409, "thread_closed"]);
  });

  it("a revealed group is closed; a group not drawn is not_ready", async () => {
    const g = await drawn(6);
    await env.DB.prepare("UPDATE groups SET draw_state = 'revealed' WHERE id = ?").bind(g.id).run();
    expect((await view(g.santa, g.id, "santa")).body.closed).toBe(true);
    expect(code(await hint(g.santa, g.id))).toEqual([409, "thread_closed"]);

    await env.DB.prepare("UPDATE groups SET draw_state = 'open' WHERE id = ?").bind(g.id).run();
    expect(code(await view(g.santa, g.id, "santa"))).toEqual([409, "not_ready"]);
    expect(code(await hint(g.santa, g.id))).toEqual([409, "not_ready"]);
  });
});
