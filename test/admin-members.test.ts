import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const inWindow = { now: () => new Date("2026-12-23T00:00:00Z") };
const count = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a).first<{ n: number }>().then((r) => r!.n);

async function setup(n = 3) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const id = r.body.id as string;
  const m = [];
  for (let i = 1; i <= n; i++) {
    const u = await createUser(`M${i}`);
    await api(u, "POST", `/api/join/${r.body.code}`, undefined, deps);
    m.push(u);
  }
  return { admin, id, m };
}
const list = (t: { admin: any; id: string }, d: any = deps) => api(t.admin, "GET", `/api/groups/${t.id}/admin/members`, undefined, d);
const draw = (t: { admin: any; id: string }) => api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);

describe("admin members", () => {
  it("non-admins get 403", async () => {
    const t = await setup(2);
    expect((await api(t.m[0], "GET", `/api/groups/${t.id}/admin/members`)).status).toBe(403);
    expect((await api(t.m[0], "DELETE", `/api/groups/${t.id}/members/${t.m[1].id}`)).status).toBe(403);
  });

  it("lists members with safe fields only", async () => {
    const t = await setup(2);
    await api(t.m[0], "PUT", `/api/groups/${t.id}/me`, { sitOut: true, keepSecret: true, neverPair: [t.m[1].id], card: { address: "secret street" } });
    const r = await list(t);
    expect(r.body).toHaveLength(3);
    for (const x of r.body) expect(Object.keys(x).sort()).toEqual(["cardParts", "id", "joinedAt", "name", "opened", "role"]);
    expect(r.body.map((x: any) => x.name)).toEqual(["Admin", "M1", "M2"]);
    const s = JSON.stringify(r.body);
    for (const k of ["satOut", "sat_out", "neverPair", "keepSecret", "address", "secret street"]) expect(s).not.toContain(k);
  });

  it("cardParts counts filled parts", async () => {
    const t = await setup(1);
    const p = await api(t.admin, "POST", `/api/groups/${t.id}/projects`, { name: "P" });
    await api(t.m[0], "PUT", `/api/groups/${t.id}/me`, { projects: [p.body.id], card: { about: "hi", address: "somewhere" } });
    await api(t.m[0], "POST", `/api/groups/${t.id}/wishlist`, { title: "socks" });
    const by = Object.fromEntries((await list(t)).body.map((x: any) => [x.name, x.cardParts]));
    expect(by).toEqual({ Admin: 0, M1: 4 });
  });

  it("opened is null before the draw", async () => {
    const t = await setup(2);
    expect((await list(t)).body.map((x: any) => x.opened)).toEqual([null, null, null]);
  });

  async function drawnSix() {
    const t = await setup(5);
    await api(t.m[4], "PUT", `/api/groups/${t.id}/me`, { sitOut: true });
    expect((await draw(t)).status).toBe(200);
    for (const u of [t.m[0], t.m[1]]) expect((await api(u, "POST", `/api/groups/${t.id}/giftee`, undefined, deps)).status).toBe(200);
    return t;
  }

  it("after the draw, a sitter looks like a non-opener", async () => {
    const t = await drawnSix();
    const by = Object.fromEntries((await list(t)).body.map((x: any) => [x.name, x.opened]));
    expect(by).toEqual({ Admin: false, M1: true, M2: true, M3: false, M4: false, M5: false });
  });

  it("opened is null when the board would hide names", async () => {
    const t = await drawnSix();
    expect((await list(t, inWindow)).body.map((x: any) => x.opened)).toEqual(Array(6).fill(null));
  });

  it("opened is null when sitters exist and fewer than 3 players still wait", async () => {
    const t = await setup(4);
    await api(t.m[3], "PUT", `/api/groups/${t.id}/me`, { sitOut: true });
    expect((await draw(t)).status).toBe(200);
    for (const u of [t.m[0], t.m[1]]) await api(u, "POST", `/api/groups/${t.id}/giftee`, undefined, deps); // 4 players, 2 open, 2 wait
    expect((await list(t)).body.map((x: any) => x.opened)).toEqual(Array(5).fill(null));
  });

  it("admin removes a member before the draw", async () => {
    const t = await setup(2);
    const [a, b] = t.m;
    const p = await api(t.admin, "POST", `/api/groups/${t.id}/projects`, { name: "P" });
    await api(a, "PUT", `/api/groups/${t.id}/me`, { projects: [p.body.id], neverPair: [b.id], card: { about: "x" } });
    await api(b, "PUT", `/api/groups/${t.id}/me`, { neverPair: [a.id] });
    await api(a, "POST", `/api/groups/${t.id}/wishlist`, { title: "socks" });
    expect((await api(t.admin, "DELETE", `/api/groups/${t.id}/members/${a.id}`, undefined, deps)).status).toBe(200);
    expect((await api(t.admin, "GET", `/api/groups/${t.id}/members`)).body.map((x: any) => x.id)).not.toContain(a.id);
    for (const tbl of ["never_pair", "wishlist_items", "member_cards", "member_projects"])
      expect([tbl, await count(`SELECT count(*) n FROM ${tbl} WHERE group_id = ? AND user_id = ?`, t.id, a.id)]).toEqual([tbl, 0]);
    expect(await count("SELECT count(*) n FROM never_pair WHERE group_id = ? AND other_id = ?", t.id, a.id)).toBe(0);
    expect((await api(b, "GET", `/api/groups/${t.id}/me`)).body.neverPair).toEqual([]);
    expect((await api(t.admin, "DELETE", `/api/groups/${t.id}/members/${a.id}`)).status).toBe(404);
  });

  it("remove refuses", async () => {
    const t = await setup(3);
    const del = (id: string) => api(t.admin, "DELETE", `/api/groups/${t.id}/members/${id}`, undefined, deps);
    expect((await del(t.admin.id)).status).toBe(400);
    expect((await del("nobody")).status).toBe(404);
    await api(t.admin, "POST", `/api/groups/${t.id}/admins`, { userId: t.m[0].id });
    const a = await del(t.m[0].id);
    expect([a.status, a.body.error.code]).toEqual([409, "is_admin"]);
    expect((await draw(t)).status).toBe(200);
    const l = await del(t.m[1].id);
    expect([l.status, l.body.error.code]).toEqual([409, "group_locked"]);
  });
});
