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
  it("Santa deleting mid-exchange flags the giftee for backup; my-santa is null after reveal; cookie cleared", async () => {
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
    const board = await api(g.admin, "GET", `/api/groups/${g.id}/board`, undefined, deps);
    expect(board.body.needsBackup).toEqual([{ id: giftee.id, name: giftee.name }]);
    await api(g.admin, "POST", `/api/groups/${g.id}/reveal`, undefined, deps);
    expect((await api(giftee, "GET", `/api/groups/${g.id}/my-santa`, undefined, deps)).body).toEqual({ santa: null });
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
