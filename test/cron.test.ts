import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { runCron } from "../worker/cron";
// @ts-expect-error vite ?raw import
import wrangler from "../wrangler.jsonc?raw";
import worker from "../worker/index";
import { api, createUser } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const REVEAL = Date.parse("2026-12-24T03:30:00.000Z");
const DAY = 864e5;

async function drawn() {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  for (let i = 1; i < 4; i++) await api(await createUser(`M${i}`), "POST", `/api/join/${r.body.code}`, undefined, deps);
  await api(admin, "POST", `/api/groups/${r.body.id}/draw`, undefined, deps);
  await env.DB.prepare("UPDATE groups SET reveal_at = ? WHERE id = ?").bind(new Date(REVEAL).toISOString(), r.body.id).run();
  return { id: r.body.id as string, admin };
}
const state = (id: string) => env.DB.prepare("SELECT draw_state s, revealed_at r FROM groups WHERE id = ?").bind(id).first<any>();

describe("runCron", () => {
  beforeEach(async () => { await env.DB.prepare("DELETE FROM groups").run(); });
  it("reveals only at reveal_at", async () => {
    const g = await drawn();
    expect((await runCron(env, new Date(REVEAL - 60_000))).revealed).toBe(0);
    expect((await state(g.id)).s).toBe("drawn");
    expect((await runCron(env, new Date(REVEAL))).revealed).toBe(1);
    expect(await state(g.id)).toEqual({ s: "revealed", r: new Date(REVEAL).toISOString() });
    expect((await runCron(env, new Date(REVEAL + 1000))).revealed).toBe(0);
  });

  it("addresses null at +30d (kept at +29d), group deleted at +60d (kept at +59d)", async () => {
    const g = await drawn();
    await runCron(env, new Date(REVEAL));
    await env.DB.prepare("INSERT INTO member_cards (group_id, user_id, address) VALUES (?, ?, 'Home') ON CONFLICT DO UPDATE SET address = 'Home'").bind(g.id, g.admin.id).run();
    const addr = () => env.DB.prepare("SELECT address a FROM member_cards WHERE group_id = ?").bind(g.id).first<any>();
    expect((await runCron(env, new Date(REVEAL + 29 * DAY))).addressesPurged).toBe(0);
    expect((await addr()).a).toBe("Home");
    expect((await runCron(env, new Date(REVEAL + 30 * DAY))).addressesPurged).toBe(1);
    expect((await addr()).a).toBeNull();
    expect((await runCron(env, new Date(REVEAL + 59 * DAY))).groupsDeleted).toBe(0);
    expect(await state(g.id)).not.toBeNull();
    expect((await runCron(env, new Date(REVEAL + 60 * DAY))).groupsDeleted).toBe(1);
    expect(await state(g.id)).toBeNull();
  });

  it("purge keys on revealed_at, not reveal_at (reveal_at PATCHed into the future)", async () => {
    const g = await drawn();
    await runCron(env, new Date(REVEAL));
    await env.DB.prepare("UPDATE groups SET reveal_at = ? WHERE id = ?").bind(new Date(REVEAL + 200 * DAY).toISOString(), g.id).run();
    expect((await runCron(env, new Date(REVEAL + 60 * DAY))).groupsDeleted).toBe(1);
    expect(await state(g.id)).toBeNull();
  });

  it("never-drawn group purged 60d after exchange_date, kept at 59d", async () => {
    const admin = await createUser("Lonely");
    const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
    const ex = Date.parse("2026-12-24T12:00:00Z");
    expect((await runCron(env, new Date(ex + 59 * DAY))).groupsDeleted).toBe(0);
    expect(await state(r.body.id)).not.toBeNull();
    expect((await runCron(env, new Date(ex + 60 * DAY))).groupsDeleted).toBe(1);
    expect(await state(r.body.id)).toBeNull();
  });

  it("never-drawn purge follows the group's timezone, not UTC", async () => {
    const admin = await createUser("Kiwi");
    const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24", timezone: "Pacific/Auckland" }, deps);
    const local = Date.parse("2026-12-23T20:00:00Z"); // 09:00 on the 24th in Auckland
    expect((await runCron(env, new Date(local + 60 * DAY - 60_000))).groupsDeleted).toBe(0);
    expect((await runCron(env, new Date(local + 60 * DAY))).groupsDeleted).toBe(1);
    expect(await state(r.body.id)).toBeNull();
  });

  it("deletes expired sessions but keeps live ones", async () => {
    const live = await createUser("Live");
    await env.DB.prepare("UPDATE sessions SET expires_at = '2999-01-01T00:00:00.000Z' WHERE user_id = ?").bind(live.id).run();
    const u = await createUser("S");
    const n = (await runCron(env, new Date(Date.now() + 31 * DAY))).sessionsDeleted;
    expect(n).toBeGreaterThanOrEqual(1);
    expect(await env.DB.prepare("SELECT 1 FROM sessions WHERE user_id = ?").bind(u.id).first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM sessions WHERE user_id = ?").bind(live.id).first()).not.toBeNull();
  });

  it("scheduled() runs the cron; schedule is every 30 minutes", async () => {
    const g = await drawn();
    const waits: Promise<unknown>[] = [];
    await (worker as any).scheduled({ scheduledTime: REVEAL }, env, { waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    expect((await state(g.id)).s).toBe("revealed");
    expect(wrangler).toContain('"crons": ["*/30 * * * *"]');
  });
});
