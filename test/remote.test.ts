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

  it("a concurrent schedule change returns conflict, not group_locked", async () => {
    const race = (id: string) => {
      let n = 0;
      return { now: () => { if (++n === 2) void env.DB.prepare("UPDATE groups SET reveal_date = '2027-01-10', reveal_at = '2027-01-24T03:30:00.000Z' WHERE id = ?").bind(id).run(); return new Date("2026-12-01T00:00:00Z"); } };
    };
    const d = await drawnRemote(5);
    const r1 = await api(d.admin, "PATCH", `/api/groups/${d.id}`, { revealDate: "2027-01-12" }, race(d.id));
    expect([r1.status, r1.body.error.code, r1.body.error.message]).toEqual([409, "conflict", "Someone else changed these settings. Reload and try again."]);
    const admin = await createUser("OpenAdmin");
    const open = await api(admin, "POST", "/api/groups", REMOTE, deps);
    const r2 = await api(admin, "PATCH", `/api/groups/${open.body.id}`, { exchangeDate: "2026-12-26" }, race(open.body.id));
    expect([r2.status, r2.body.error.code, r2.body.error.message]).toEqual([409, "conflict", "Someone else changed these settings. Reload and try again."]);
  });

  describe("Hint & Guess starts on exchange day", () => {
    const HINTS = "2026-12-24T03:30:00.000Z";
    const url = (d: { id: string }, p = "thread") => `/api/groups/${d.id}/${p}`;
    /** A drawn group of 6 and one pair, the Santa having opened their match. */
    async function pairOf(extra: object = {}, build = drawnRemote) {
      const d = await build(6, extra);
      const a = (await env.DB.prepare("SELECT santa_id s, giftee_id g FROM assignments WHERE group_id = ? AND santa_id IS NOT NULL LIMIT 1").bind(d.id).first<any>())!;
      const [santa, giftee] = [a.s, a.g].map((id) => d.members.find((m) => m.id === id)!);
      await api(santa, "POST", url(d, "giftee"), undefined, deps);
      return { ...d, santa, giftee };
    }
    const send = (u: any, d: any, b: object, now: string) => api(u, "POST", url(d), b, at(now));
    const sendAll = (p: any, now: string) => [
      send(p.santa, p, { as: "santa", kind: "hint", body: "x" }, now), send(p.santa, p, { as: "santa", kind: "answer", body: "x" }, now),
      send(p.giftee, p, { as: "giftee", kind: "question", body: "x" }, now), send(p.giftee, p, { as: "giftee", kind: "guess", guessMemberId: p.members.find((m: any) => m !== p.giftee)!.id }, now),
    ];

    it("nothing can be sent before exchange day", async () => {
      const p = await pairOf();
      const before = "2026-12-24T03:29:00.000Z";
      for (const r of await Promise.all(sendAll(p, before))) expect([r.status, r.body.error.code, r.body.error.message]).toEqual([409, "game_not_started", "Hint & Guess starts on exchange day"]);
      expect((await env.DB.prepare("SELECT count(*) n FROM messages").first<any>()).n).toBe(0);
      expect((await api(p.giftee, "GET", url(p) + "?as=giftee", undefined, at(before))).body).toMatchObject({ startsAt: HINTS, messages: [], closed: false });
    });

    it("the game opens at 9 am on exchange day", async () => {
      const p = await pairOf();
      expect((await send(p.santa, p, { as: "santa", kind: "hint", body: "x" }, HINTS)).status).toBe(201);
      expect((await send(p.giftee, p, { as: "giftee", kind: "guess", guessMemberId: p.members.find((m) => m !== p.giftee)!.id }, HINTS)).status).toBe(201);
      expect((await api(p.giftee, "GET", url(p) + "?as=giftee", undefined, at(HINTS))).body.startsAt).toBeNull();
    });

    it("the game stays open past the planned reveal", async () => {
      const p = await pairOf();
      expect((await send(p.santa, p, { as: "santa", kind: "hint", body: "x" }, "2027-01-08T00:00:00Z")).status).toBe(201);
    });

    it("in-person groups start at once", async () => {
      const p = await pairOf({ groupType: "in_person", revealDate: undefined }, drawnRemote);
      expect((await send(p.santa, p, { as: "santa", kind: "hint", body: "x" }, "2026-12-01T00:00:00Z")).status).toBe(201);
      expect((await api(p.giftee, "GET", url(p) + "?as=giftee", undefined, deps)).body.startsAt).toBeNull();
    });

    it("the hint sent with a gift waits too", async () => {
      const p = await pairOf();
      expect((await api(p.santa, "POST", url(p, "sent"), { hint: "I like tea" }, deps)).status).toBe(200);
      const mine = (now: string) => api(p.giftee, "GET", url(p, "my-gift"), undefined, at(now));
      const early = await mine("2026-12-24T03:29:00.000Z");
      expect(early.body).toMatchObject({ state: "sent", hintOnSend: null });
      expect(JSON.stringify(early.body)).not.toContain("tea");
      expect((await api(p.santa, "POST", url(p, "giftee"), undefined, deps)).body.gift.hintOnSend).toBe("I like tea");
      expect((await mine(HINTS)).body.hintOnSend).toBe("I like tea");
    });

    it("an early reveal closes the thread and releases the hint", async () => {
      const p = await pairOf();
      await api(p.santa, "POST", url(p, "sent"), { hint: "I like tea" }, deps);
      expect((await api(p.admin, "POST", url(p, "reveal"), undefined, deps)).status).toBe(200);
      expect((await api(p.giftee, "GET", url(p) + "?as=giftee", undefined, deps)).body).toMatchObject({ closed: true, startsAt: null });
      expect((await api(p.giftee, "GET", url(p, "my-gift"), undefined, deps)).body.hintOnSend).toBe("I like tea");
    });

    describe("missingAddress", () => {
      const board = (u: any, id: string, now = deps) => api(u, "GET", `/api/groups/${id}/board`, undefined, now);
      const setup = async () => {
        const admin = await createUser("Admin");
        const { body } = await api(admin, "POST", "/api/groups", REMOTE, deps);
        const ms: any[] = [];
        for (const n of ["Bo", "Cy", "Di", "Ed", "Fay", "Gus"]) { const u = await createUser(n); await join(u, body.code, deps); ms.push(u); }
        await api(ms[0], "PUT", `/api/groups/${body.id}/me`, { sitOut: true }, deps);
        await api(ms[1], "PUT", `/api/groups/${body.id}/me`, { card: { address: "Home 1" } }, deps);
        await api(ms[2], "PUT", `/api/groups/${body.id}/me`, { card: { about: "x" } }, deps); // the card route trims, so the blank is set by SQL
        await env.DB.prepare("UPDATE member_cards SET address = '  ' WHERE group_id = ? AND user_id = ?").bind(body.id, ms[2].id).run();
        return { id: body.id, admin, ms };
      };

      it("lists everyone without one", async () => {
        const { id, admin, ms } = await setup();
        const want = [admin, ...ms.filter((m) => m !== ms[1])].map((u) => ({ id: u.id, name: u.name })).sort((a, b) => a.name.localeCompare(b.name));
        const b = await board(admin, id);
        expect(b.body.missingAddress).toEqual(want);
        expect(want.map((w) => w.name)).toContain("Bo"); // the sitter
        expect(JSON.stringify(b.body)).not.toContain("Home 1");
        await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps);
        expect((await board(admin, id)).body.missingAddress).toEqual(want);
      });

      it("is limited", async () => {
        const { id, admin, ms } = await setup();
        expect((await board(ms[3], id)).status).toBe(403);
        await api(admin, "POST", `/api/groups/${id}/draw`, undefined, deps);
        await api(admin, "POST", `/api/groups/${id}/reveal`, undefined, deps);
        expect((await board(admin, id)).body).not.toHaveProperty("missingAddress");
        const inPerson = await api(admin, "POST", "/api/groups", IN_PERSON, deps);
        expect((await board(admin, inPerson.body.id)).body).not.toHaveProperty("missingAddress");
      });
    });
  });
});
