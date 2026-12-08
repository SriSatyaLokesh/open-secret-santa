import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };

async function group(n: number) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const members = [admin];
  for (let i = 1; i < n; i++) {
    const u = await createUser(`M${i}`);
    await api(u, "POST", `/api/join/${r.body.code}`, undefined, { now: () => new Date(Date.UTC(2026, 11, 1, 0, i)) }); // distinct join times, so "earliest" is defined
    members.push(u);
  }
  return { id: r.body.id as string, admin, members };
}
type G = Awaited<ReturnType<typeof group>>;
const promote = (g: G, by: { cookie: string }, userId: string) => api(by, "POST", `/api/groups/${g.id}/admins`, { userId }, deps);
const role = (g: string, u: string) => env.DB.prepare("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?").bind(g, u).first<any>().then((r) => r?.role);

describe("co-admins", () => {
  it("members list shows each role", async () => {
    const g = await group(2);
    const r = await api(g.members[1], "GET", `/api/groups/${g.id}/members`, undefined, deps);
    expect(r.body.find((m: any) => m.id === g.admin.id).role).toBe("admin");
    expect(r.body.find((m: any) => m.id === g.members[1].id).role).toBe("member");
  });

  it("a co-admin has every admin power but still can't see pairs", async () => {
    const g = await group(5);
    const co = g.members[1];
    expect(await promote(g, g.admin, co.id)).toEqual({ status: 200, body: { ok: true } });
    const patch = await api(co, "PATCH", `/api/groups/${g.id}`, { name: "Renamed" }, deps);
    expect(patch.status).toBe(200);
    expect((await api(co, "POST", `/api/groups/${g.id}/draw`, undefined, deps)).status).toBe(200);
    const board = await api(co, "GET", `/api/groups/${g.id}/board`, undefined, deps);
    expect(board.status).toBe(200);
    expect(JSON.stringify(board.body)).not.toMatch(/santa|giftee/i);
    expect((await api(co, "GET", `/api/groups/${g.id}/admin/reports`, undefined, deps)).status).toBe(200);
    expect((await api(co, "POST", `/api/groups/${g.id}/admin/messages/nope/hide`, undefined, deps)).status).not.toBe(403);
    expect((await api(co, "GET", `/api/groups/${g.id}/my-santa`, undefined, deps)).body).not.toHaveProperty("santaId");
  });

  it("a co-admin's board omits their own giftee's backup flag", async () => {
    const g = await group(5);
    const co = g.members[1];
    await promote(g, g.admin, co.id);
    await api(g.admin, "POST", `/api/groups/${g.id}/draw`, undefined, deps);
    // everyone is flagged, the co-admin included; the board must leave the viewer out
    await env.DB.prepare("UPDATE assignments SET backup_needed = 1 WHERE group_id = ?").bind(g.id).run();
    const b = await api(co, "GET", `/api/groups/${g.id}/board`, undefined, { now: () => new Date("2026-12-23T00:00:00Z") });
    expect(b.body.needsBackup.map((x: any) => x.id)).not.toContain(co.id);
    expect(b.body.needsBackup.length).toBe(4);
  });

  it("non-admin can't promote (403); target outside the group is 404; repeat is a no-op", async () => {
    const g = await group(3);
    expect((await promote(g, g.members[1], g.members[2].id)).status).toBe(403);
    const stranger = await createUser("Stranger");
    const r = await promote(g, g.admin, stranger.id);
    expect(r.status).toBe(404);
    expect(r.body.error.code).toBe("not_found");
    expect((await promote(g, g.admin, g.admin.id)).body).toEqual({ ok: true });
    expect(await role(g.id, g.admin.id)).toBe("admin");
  });

  it("refuses a 4th admin", async () => {
    const g = await group(5);
    await promote(g, g.admin, g.members[1].id);
    await promote(g, g.admin, g.members[2].id);
    const r = await promote(g, g.admin, g.members[3].id);
    expect(r.status).toBe(409);
    expect(r.body.error).toEqual({ code: "limit_reached", message: "A group can have up to 3 admins." });
    expect(await role(g.id, g.members[3].id)).toBe("member");
  });

  it("refuses a target already admin of 20 groups", async () => {
    const g = await group(2);
    const target = g.members[1];
    const ids = Array.from({ length: 19 }, () => crypto.randomUUID());
    const now = deps.now().toISOString();
    await env.DB.batch([
      ...ids.map((id) => env.DB.prepare("INSERT INTO groups (id, name, code, budget_min, budget_max, house_rules, exchange_date, timezone, reveal_at, game_on, created_at) VALUES (?, 'x', ?, 1, 2, '', '2026-12-24', 'Asia/Kolkata', ?, 1, ?)").bind(id, id.slice(0, 8), now, now)),
      ...ids.map((id) => env.DB.prepare("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'admin', ?)").bind(id, target.id, now)),
    ]);
    // 19 + this group as member: promoting makes 20, which is allowed
    expect((await promote(g, g.admin, target.id)).status).toBe(200);
    const g2 = await group(1);
    await env.DB.prepare("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)").bind(g2.id, target.id, now).run();
    const r = await promote(g2, g2.admin, target.id);
    expect(r.status).toBe(409);
    expect(r.body.error).toEqual({ code: "limit_reached", message: "They're already organising 20 groups." });
  });

  it("step down works with another admin; the last admin can't", async () => {
    const g = await group(3);
    const co = g.members[1];
    const alone = await api(g.admin, "DELETE", `/api/groups/${g.id}/admins/me`, undefined, deps);
    expect(alone.status).toBe(409);
    expect(alone.body.error).toEqual({ code: "last_admin", message: "Make someone else an admin before you step down." });
    await promote(g, g.admin, co.id);
    expect((await api(g.admin, "DELETE", `/api/groups/${g.id}/admins/me`, undefined, deps)).body).toEqual({ ok: true });
    expect(await role(g.id, g.admin.id)).toBe("member");
    expect((await api(g.admin, "PATCH", `/api/groups/${g.id}`, { name: "x" }, deps)).status).toBe(403);
    expect((await api(g.admin, "DELETE", `/api/groups/${g.id}/admins/me`, undefined, deps)).status).toBe(403);
    expect((await api(co, "DELETE", `/api/groups/${g.id}/admins/me`, undefined, deps)).status).toBe(409);
  });

  it("deleting the creator promotes nobody when a co-admin remains", async () => {
    const g = await group(3);
    await promote(g, g.admin, g.members[2].id);
    await api(g.admin, "DELETE", "/api/me", undefined, deps);
    expect(await role(g.id, g.members[1].id)).toBe("member");
    expect(await role(g.id, g.members[2].id)).toBe("admin");
  });

  it("deleting the only admin still promotes the earliest-joined member", async () => {
    const g = await group(3);
    await api(g.admin, "DELETE", "/api/me", undefined, deps);
    expect(await role(g.id, g.members[1].id)).toBe("admin");
    expect(await role(g.id, g.members[2].id)).toBe("member");
  });
});
