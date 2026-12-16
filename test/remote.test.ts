import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { runCron } from "../worker/cron";
import { api, createUser, join } from "./helpers";

const at = (iso: string) => ({ now: () => new Date(iso) });
const deps = at("2026-12-01T00:00:00Z");
const REMOTE = { name: "R", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24", groupType: "remote", revealDate: "2027-01-05" };
const IN_PERSON = { name: "R", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" };
const LATE = "2026-12-19T03:30:00.000Z";
const get = async (u: any, id: string, d = deps) => (await api(u, "GET", `/api/groups/${id}`, undefined, d)).body;

/** A group of `n` (the first is admin), drawn. Pass `extra` to override the create body. */
async function drawnRemote(n: number, extra: object = {}) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { ...REMOTE, ...extra }, deps);
  const id = r.body.id as string;
  const members = [admin];
  for (let i = 1; i < n; i++) {
    const u = await createUser(`M${i}`);
    await join(u, r.body.code, deps);
    members.push(u);
  }
  await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps);
  return { id, code: r.body.code as string, admin, members };
}

describe("remote groups", () => {
  it("defaults to in person", async () => {
    const admin = await createUser("A");
    const { body } = await api(admin, "POST", "/api/groups", IN_PERSON, deps);
    expect(await get(admin, body.id)).toMatchObject({ groupType: "in_person", revealDate: null, graceDays: 14, hintsAt: null, lateAt: "2026-12-22T03:30:00.000Z", revealAt: "2026-12-24T03:30:00.000Z" });
  });

  it("remote create stores its moments", async () => {
    const admin = await createUser("A");
    const { body } = await api(admin, "POST", "/api/groups", REMOTE, deps);
    expect(await get(admin, body.id)).toMatchObject({ groupType: "remote", revealDate: "2027-01-05", graceDays: 14, hintsAt: "2026-12-24T03:30:00.000Z", lateAt: LATE, revealAt: "2027-01-19T03:30:00.000Z" });
    expect((await api(admin, "GET", `/api/join/${body.code}`)).body).toMatchObject({ groupType: "remote", revealDate: "2027-01-05" });
    expect((await api(admin, "GET", "/api/groups")).body[0]).toMatchObject({ groupType: "remote" });
  });

  it("validates", async () => {
    const admin = await createUser("A");
    const msg = async (over: object) => { const r = await api(admin, "POST", "/api/groups", { ...REMOTE, ...over }, deps); return [r.status, r.body?.error?.message]; };
    const real = [400, "revealDate must be a real future date (YYYY-MM-DD)"];
    const range = [400, "revealDate must be 1 to 60 days after the exchange date"];
    const grace = [400, "graceDays must be a whole number from 1 to 30"];
    expect(await msg({ groupType: "hybrid" })).toEqual([400, "groupType must be in_person or remote"]);
    for (const revealDate of [undefined, "2027-02-30", 5]) expect(await msg({ revealDate })).toEqual(real);
    for (const revealDate of ["2026-12-24", "2027-02-23"]) expect(await msg({ revealDate })).toEqual(range);
    expect((await msg({ revealDate: "2027-02-22" }))[0]).toBe(200);
    for (const graceDays of [0, 31, 1.5, "14"]) expect(await msg({ graceDays })).toEqual(grace);
    expect(await msg({ exchangeDate: "2026-12-07" })).toEqual([400, "exchangeDate must be at least 7 days away for a remote group"]);
    expect((await msg({ exchangeDate: "2026-12-08" }))[0]).toBe(200);
  });

  it("in person ignores remote fields", async () => {
    const admin = await createUser("A");
    const { body } = await api(admin, "POST", "/api/groups", { ...IN_PERSON, revealDate: "2027-01-05", graceDays: 3 }, deps);
    expect(await get(admin, body.id)).toMatchObject({ revealDate: null, graceDays: 14 });
  });

  it("switching type before the draw", async () => {
    const admin = await createUser("A");
    const { body } = await api(admin, "POST", "/api/groups", IN_PERSON, deps);
    const patch = (b: object, d = deps) => api(admin, "PATCH", `/api/groups/${body.id}`, { ...IN_PERSON, ...b }, d);
    expect((await patch({ groupType: "remote", revealDate: "2027-01-05" })).status).toBe(200);
    expect(await get(admin, body.id)).toMatchObject({ groupType: "remote", revealDate: "2027-01-05", hintsAt: "2026-12-24T03:30:00.000Z", lateAt: LATE, revealAt: "2027-01-19T03:30:00.000Z" });
    expect((await patch({ groupType: "in_person" })).status).toBe(200);
    expect(await get(admin, body.id)).toMatchObject({ groupType: "in_person", revealDate: null, hintsAt: null, lateAt: "2026-12-22T03:30:00.000Z", revealAt: "2026-12-24T03:30:00.000Z" });
    const near = await patch({ groupType: "remote", revealDate: "2027-01-05" }, at("2026-12-21T00:00:00Z"));
    expect([near.status, near.body.error.message]).toEqual([400, "exchangeDate must be at least 7 days away for a remote group"]);
  });

  it("PATCH without the new fields keeps the schedule", async () => {
    const admin = await createUser("A");
    const { body } = await api(admin, "POST", "/api/groups", { ...REMOTE, graceDays: 3 }, deps);
    const before = await get(admin, body.id);
    expect((await api(admin, "PATCH", `/api/groups/${body.id}`, { name: "X" }, deps)).status).toBe(200);
    const { name, ...rest } = await get(admin, body.id);
    expect([name, rest]).toEqual(["X", (({ name, ...r }) => r)(before)]);
  });

  it("after the draw the reveal can move and lateAt can't", async () => {
    const d = await drawnRemote(5);
    const before = await get(d.admin, d.id);
    const patch = (b: object) => api(d.admin, "PATCH", `/api/groups/${d.id}`, b, deps);
    expect((await patch({ revealDate: "2027-01-10", graceDays: 2 })).status).toBe(200);
    expect(await get(d.admin, d.id)).toMatchObject({ revealAt: "2027-01-12T03:30:00.000Z", lateAt: before.lateAt });
    for (const b of [{ exchangeDate: "2026-12-25" }, { timezone: "UTC" }, { groupType: "in_person" }]) {
      const r = await patch(b);
      expect([JSON.stringify(b), r.status, r.body.error.code]).toEqual([JSON.stringify(b), 409, "group_locked"]);
    }
  });

  it("a past plan doesn't block other settings", async () => {
    const d = await drawnRemote(5);
    const late = at("2027-01-08T00:00:00Z");
    const patch = (b: object) => api(d.admin, "PATCH", `/api/groups/${d.id}`, b, late);
    expect((await patch({ name: "X" })).status).toBe(200);
    expect((await patch({ revealDate: "2027-01-12" })).status).toBe(200);
    const r = await patch({ revealDate: "2027-01-07" });
    expect([r.status, r.body.error.message]).toEqual([400, "revealDate must be a real future date (YYYY-MM-DD)"]);
  });

  it("shortening the grace period never reveals by surprise", async () => {
    const d = await drawnRemote(5);
    const r = await api(d.admin, "PATCH", `/api/groups/${d.id}`, { graceDays: 2 }, at("2027-01-08T00:00:00Z"));
    expect([r.status, r.body.error.message]).toEqual([400, "graceDays would reveal the group right away. Use Reveal now instead."]);
  });

  it("after the reveal the schedule is locked", async () => {
    const d = await drawnRemote(5);
    expect((await api(d.admin, "POST", `/api/groups/${d.id}/reveal`, undefined, deps)).status).toBe(200);
    const r = await api(d.admin, "PATCH", `/api/groups/${d.id}`, { revealDate: "2027-01-12" }, deps);
    expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
    expect((await api(d.admin, "PATCH", `/api/groups/${d.id}`, { name: "X" }, deps)).status).toBe(200);
  });

  it("only admins change it", async () => {
    const d = await drawnRemote(5);
    expect((await api(d.members[1], "PATCH", `/api/groups/${d.id}`, { graceDays: 3 }, deps)).status).toBe(403);
  });

  it("the late window is 5 days before exchange day", async () => {
    const d = await drawnRemote(5);
    const gid = (await env.DB.prepare("SELECT giftee_id g FROM assignments WHERE group_id = ? LIMIT 1").bind(d.id).first<any>()).g;
    const g = d.members.find((m) => m.id === gid)!;
    const before = at("2026-12-19T03:29:00Z"), now = at(LATE);
    expect((await api(g, "GET", `/api/groups/${d.id}/my-gift`, undefined, before)).body.overdue).toBe(false);
    const n1 = await createUser("N1");
    expect((await join(n1, d.code, before)).status).toBe(200);
    expect((await api(g, "GET", `/api/groups/${d.id}/my-gift`, undefined, now)).body.overdue).toBe(true);
    expect((await api(g, "POST", `/api/groups/${d.id}/backup-request`, undefined, now)).status).toBe(200);
    const n2 = await createUser("N2");
    const r = await join(n2, d.code, now);
    expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
  });

  it("moving the reveal never brings names back", async () => {
    const d = await drawnRemote(5);
    const now = at(LATE);
    expect((await api(d.admin, "GET", `/api/groups/${d.id}/board`, undefined, now)).body.notOpened).toEqual([]);
    expect((await api(d.admin, "PATCH", `/api/groups/${d.id}`, { revealDate: "2027-02-01" }, now)).status).toBe(200);
    expect((await api(d.admin, "GET", `/api/groups/${d.id}/board`, undefined, now)).body.notOpened).toEqual([]);
  });

  it("the planned day reveals nothing", async () => {
    const d = await drawnRemote(5);
    const state = async (id: string) => (await env.DB.prepare("SELECT draw_state s FROM groups WHERE id = ?").bind(id).first<any>()).s; // not the API: the cron also expires the test sessions
    await runCron(env, new Date("2027-01-05T03:30:00Z"));
    expect(await state(d.id)).toBe("drawn");
    await runCron(env, new Date("2027-01-19T03:29:00Z"));
    expect(await state(d.id)).toBe("drawn");
    await runCron(env, new Date("2027-01-19T03:30:00Z"));
    expect(await state(d.id)).toBe("revealed");
    const e = await drawnRemote(5);
    expect((await api(e.admin, "POST", `/api/groups/${e.id}/reveal`, undefined, at("2027-01-05T03:30:00Z"))).status).toBe(200);
  });

  it("a name-only save doesn't undo another admin's reveal-date change", async () => {
    const d = await drawnRemote(5);
    // The 2nd now() runs after PATCH read the group and before it writes: another admin's save lands there.
    let n = 0;
    const racing = { now: () => { if (++n === 2) void env.DB.prepare("UPDATE groups SET reveal_date = '2027-01-10', reveal_at = '2027-01-24T03:30:00.000Z' WHERE id = ?").bind(d.id).run(); return new Date("2026-12-01T00:00:00Z"); } };
    const r = await api(d.admin, "PATCH", `/api/groups/${d.id}`, { name: "X" }, racing);
    expect([r.status, r.body.error.code, r.body.error.message]).toEqual([409, "conflict", "Someone else changed these settings. Reload and try again."]);
    expect(await get(d.admin, d.id)).toMatchObject({ revealDate: "2027-01-10", revealAt: "2027-01-24T03:30:00.000Z" });
  });
});
