import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { runCron } from "../worker/cron";
import { api, createUser } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const REVEAL = Date.parse("2026-12-24T03:30:00.000Z");

async function team(n: number) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const id = r.body.id as string;
  const members = [admin];
  for (let i = 1; i < n; i++) {
    const u = await createUser(`Mem${i}`);
    await api(u, "POST", `/api/join/${r.body.code}`, undefined, deps);
    members.push(u);
  }
  return { id, admin, members };
}

describe("privacy leads (#31)", () => {
  it("lead 1: admin cannot move the date or timezone after the draw", async () => {
    const t = await team(4);
    await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    const before = (await api(t.admin, "GET", `/api/groups/${t.id}`)).body.revealAt;
    for (const patch of [{ exchangeDate: "2027-03-01" }, { timezone: "America/Los_Angeles" }]) {
      const r = await api(t.admin, "PATCH", `/api/groups/${t.id}`, patch, deps);
      expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
    }
    expect((await api(t.admin, "GET", `/api/groups/${t.id}`)).body.revealAt).toBe(before);
    // Other edits, and echoing the unchanged date, still work.
    expect((await api(t.admin, "PATCH", `/api/groups/${t.id}`, { name: "Renamed", exchangeDate: "2026-12-24" }, deps)).status).toBe(200);
  });

  it("lead 2: draw_impossible names no members or ids", async () => {
    const t = await team(4);
    const [a, b, c, d] = t.members;
    await api(a, "PUT", `/api/groups/${t.id}/me`, { neverPair: [b.id, c.id, d.id] });
    const r = await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    expect([r.status, r.body.error.code]).toEqual([422, "draw_impossible"]);
    const text = JSON.stringify(r.body);
    for (const m of t.members) { expect(text).not.toContain(m.id); expect(text).not.toContain(m.name); }
  });

  it("lead 3: sent hint and thank-you reject links", async () => {
    const t = await team(4);
    await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    const a = (await env.DB.prepare("SELECT santa_id, giftee_id FROM assignments WHERE group_id = ?").bind(t.id).first<any>())!;
    const santa = t.members.find((m) => m.id === a.santa_id)!, giftee = t.members.find((m) => m.id === a.giftee_id)!;
    for (const link of ["see https://evil.example/x", "www.evil.example"]) {
      expect((await api(santa, "POST", `/api/groups/${t.id}/sent`, { hint: link }, deps)).status).toBe(400);
      expect((await api(giftee, "POST", `/api/groups/${t.id}/received`, { note: link }, deps)).status).toBe(400);
    }
    const row = await env.DB.prepare("SELECT sent_at, received_at FROM assignments WHERE group_id = ? AND santa_id = ?").bind(t.id, a.santa_id).first<any>();
    expect(row).toEqual({ sent_at: null, received_at: null });
    // Positive control: clean text is accepted, so the 400s above are about the links.
    expect((await api(santa, "POST", `/api/groups/${t.id}/sent`, { hint: "Smells like cinnamon" }, deps)).status).toBe(200);
    expect((await api(giftee, "POST", `/api/groups/${t.id}/received`, { note: "Thank you, loved it" }, deps)).status).toBe(200);
  });

  it("lead 4: an address saved after day 30 is cleared by the next cron run", async () => {
    const t = await team(4);
    await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    await env.DB.prepare("UPDATE groups SET reveal_at = ? WHERE id = ?").bind(new Date(REVEAL).toISOString(), t.id).run();
    await runCron(env, new Date(REVEAL));
    await env.DB.prepare("UPDATE sessions SET expires_at = '2099-01-01T00:00:00.000Z'").run(); // session must outlive the simulated clock
    const late = { now: () => new Date(REVEAL + 31 * 864e5) };
    expect((await api(t.admin, "PUT", `/api/groups/${t.id}/me`, { card: { address: "12 Secret Lane" } }, late)).status).toBe(200);
    const saved = await env.DB.prepare("SELECT address FROM member_cards WHERE group_id = ?").bind(t.id).first<any>();
    expect(saved?.address).toBe("12 Secret Lane");
    await runCron(env, new Date(REVEAL + 31 * 864e5 + 30 * 6e4));
    const k = await env.DB.prepare("SELECT address FROM member_cards WHERE group_id = ?").bind(t.id).first<any>();
    expect(k?.address ?? null).toBeNull();
  });
});
