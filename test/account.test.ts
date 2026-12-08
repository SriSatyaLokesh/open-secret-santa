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
    await api(u, "POST", `/api/join/${r.body.code}`, undefined, deps);
    members.push(u);
  }
  return { id: r.body.id as string, admin, members };
}
const draw = async (g: Awaited<ReturnType<typeof group>>) => {
  await api(g.admin, "POST", `/api/groups/${g.id}/draw`, undefined, deps);
  return (await env.DB.prepare("SELECT santa_id, giftee_id FROM assignments WHERE group_id = ?").bind(g.id).all<any>()).results;
};
const role = (g: string, u: string) => env.DB.prepare("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?").bind(g, u).first<any>().then((r) => r?.role);

describe("DELETE /api/me", () => {
  it("Santa deleting mid-exchange: cookie cleared, no assignment names them", async () => {
    const g = await group(5);
    const rows = await draw(g);
    const pair = rows.find((r) => r.santa_id !== g.admin.id && r.giftee_id !== g.admin.id)!; // board hides the viewer's own backup flag
    const santa = g.members.find((m) => m.id === pair.santa_id)!;
    const giftee = g.members.find((m) => m.id === pair.giftee_id)!;
    const del = await (await import("../worker/index")).makeApp(deps).request("/api/me", { method: "DELETE", headers: { cookie: santa.cookie } }, env);
    expect(del.status).toBe(200);
    expect(await del.json()).toEqual({ ok: true });
    expect(del.headers.get("set-cookie")).toMatch(/ss_session=;/);
    expect((await api(santa, "GET", "/api/me")).status).toBe(401);
    expect((await env.DB.prepare("SELECT COUNT(*) n FROM assignments WHERE santa_id = ? OR giftee_id = ?").bind(santa.id, santa.id).first<any>()).n).toBe(0);
    void giftee;
  });

  // Owner decision 2026-12-08: the flag is set at deletion but only surfaces at the normal overdue time, so the admin can't tie it to the deletion.
  const deleteOne = async () => {
    const g = await group(5);
    const rows = await draw(g);
    const pair = rows.find((r) => r.santa_id !== g.admin.id && r.giftee_id !== g.admin.id)!;
    const giftee = g.members.find((m) => m.id === pair.giftee_id)!;
    await api(g.members.find((m) => m.id === pair.santa_id)!, "DELETE", "/api/me", undefined, { now: () => new Date("2026-12-19T00:00:00Z") });
    return { g, giftee };
  };
  const boardAt = (g: Awaited<ReturnType<typeof group>>, now: string) => api(g.admin, "GET", `/api/groups/${g.id}/board`, undefined, { now: () => new Date(now) });

  it("deleted Santa: board shows no backup need before the overdue window", async () => {
    const { g } = await deleteOne();
    expect((await boardAt(g, "2026-12-19T00:00:00Z")).body.needsBackup).toEqual([]);
  });

  const cycle = async (n: number) => {
    const g = await group(n);
    await env.DB.batch([
      ...g.members.map((s, i) => env.DB.prepare("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES (?, ?, ?, ?)").bind(`${g.id}-${i}`, g.id, s.id, g.members[(i + 1) % n].id)),
      env.DB.prepare("UPDATE groups SET draw_state = 'drawn', participants_at_draw = ? WHERE id = ?").bind(n, g.id),
    ]);
    return g;
  };
  const giftee = (u: { cookie: string }, gid: string) => api(u, "POST", `/api/groups/${gid}/giftee`, undefined, deps);

  it("deleting an account hands the giftee on", async () => {
    const g = await cycle(5);
    const [s, x, gg] = [g.members[1], g.members[2], g.members[3]];
    expect((await api(x, "DELETE", "/api/me", undefined, deps)).status).toBe(200);
    const r = await giftee(s, g.id);
    expect(r.body.handedOn).toBe(true);
    expect(r.body.giftee.id).toBe(gg.id);
  });

  it("deleting falls back to backup when S already sends to G's Santa target", async () => {
    const g = await cycle(3); // A->B->C->A; B leaves: A->C would pair with C->A
    expect((await api(g.members[1], "DELETE", "/api/me", undefined, deps)).status).toBe(200);
    expect((await giftee(g.members[0], g.id)).body).toMatchObject({ giftee: null, reason: "giftee_left" });
  });

  it("a Santa whose gift was already received, or in a revealed group, is not flagged", async () => {
    const g = await group(5);
    const rows = await draw(g);
    const [a, b] = rows.filter((r) => r.santa_id !== g.admin.id);
    await env.DB.prepare("UPDATE assignments SET received_at = 'x' WHERE group_id = ? AND santa_id = ?").bind(g.id, a.santa_id).run();
    const santa = g.members.find((m) => m.id === b.santa_id)!;
    await env.DB.prepare("UPDATE groups SET draw_state = 'revealed' WHERE id = ?").bind(g.id).run();
    await api(santa, "DELETE", "/api/me");
    expect((await env.DB.prepare("SELECT COUNT(*) n FROM assignments WHERE group_id = ? AND backup_needed = 1").bind(g.id).first<any>()).n).toBe(0);
  });

  it("received gift is not flagged when its Santa deletes", async () => {
    const g = await group(5);
    const rows = await draw(g);
    const pair = rows.find((r) => r.santa_id !== g.admin.id)!;
    await env.DB.prepare("UPDATE assignments SET received_at = 'x' WHERE group_id = ? AND santa_id = ?").bind(g.id, pair.santa_id).run();
    await api(g.members.find((m) => m.id === pair.santa_id)!, "DELETE", "/api/me");
    expect((await env.DB.prepare("SELECT COUNT(*) n FROM assignments WHERE group_id = ? AND backup_needed = 1").bind(g.id).first<any>()).n).toBe(0);
  });

  it("a non-admin deleting promotes nobody", async () => {
    const g = await group(3);
    expect((await api(g.members[1], "DELETE", "/api/me")).status).toBe(200);
    expect(await role(g.id, g.admin.id)).toBe("admin");
    expect(await role(g.id, g.members[2].id)).toBe("member");
  });

  it("sole admin deleting promotes the earliest-joined member; an admin alone deletes the group", async () => {
    const g = await group(3);
    await env.DB.prepare("UPDATE group_members SET joined_at = ? WHERE group_id = ? AND user_id = ?").bind("2026-01-02", g.id, g.members[1].id).run();
    await env.DB.prepare("UPDATE group_members SET joined_at = ? WHERE group_id = ? AND user_id = ?").bind("2026-01-01", g.id, g.members[2].id).run();
    expect((await api(g.admin, "DELETE", "/api/me")).status).toBe(200);
    expect(await role(g.id, g.members[2].id)).toBe("admin");
    expect(await role(g.id, g.members[1].id)).toBe("member");

    const solo = await group(1);
    await api(solo.admin, "DELETE", "/api/me");
    expect(await env.DB.prepare("SELECT 1 FROM groups WHERE id = ?").bind(solo.id).first()).toBeNull();
  });
});
