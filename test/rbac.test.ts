import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { can, ROLE_PERMISSIONS } from "../worker/rbac";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);

async function setup(n = 4) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const id = r.body.id as string;
  const m = [];
  for (let i = 1; i <= n; i++) {
    const u = await createUser(`M${i}`);
    await join(u, r.body.code, deps);
    m.push(u);
  }
  return { admin, id, code: r.body.code as string, m };
}
type T = Awaited<ReturnType<typeof setup>>;
const restrict = (t: T, uid: string, on = true) => api(t.admin, "POST", `/api/groups/${t.id}/members/${uid}/${on ? "restrict" : "unrestrict"}`, undefined, deps);

// Every group route, with a body good enough to get past validation.
const ROUTES: [string, string, unknown?][] = [
  ["GET", ""], ["PATCH", "", { name: "x" }], ["GET", "/members"], ["GET", "/projects"], ["POST", "/projects", { name: "P" }],
  ["GET", "/me"], ["PUT", "/me", { gameOptOut: true }], ["POST", "/wishlist", { title: "t" }], ["PATCH", "/wishlist/x", { title: "t" }], ["DELETE", "/wishlist/x"], ["GET", "/shared-cards"],
  ["DELETE", "/members/me"], ["POST", "/admins", { userId: "x" }], ["DELETE", "/admins/me"], ["GET", "/admin/members"],
  ["POST", "/draw"], ["POST", "/giftee"], ["POST", "/claims", { itemId: "x" }], ["DELETE", "/claims/x"],
  ["POST", "/sent"], ["POST", "/received"], ["GET", "/my-gift"], ["POST", "/backup-request"], ["GET", "/board"], ["POST", "/reveal"],
  ["GET", "/my-santa"], ["GET", "/leaderboard"], ["GET", "/reveal-wall"], ["GET", "/thread?as=santa"], ["POST", "/thread", { as: "santa", kind: "hint", body: "hi" }],
  ["GET", "/admin/reports"], ["GET", "/poll"], ["PUT", "/poll/vote", { choice: 0 }], ["GET", "/join-requests"], ["POST", "/code/rotate"],
];

describe("rbac policy", () => {
  it("members hold no admin permission; admins hold them all", () => {
    for (const p of ROLE_PERMISSIONS.admin) expect([p, can("member", p)]).toEqual([p, false]);
    expect(can("admin", "draw:run")).toBe(true);
    expect(can("nobody" as any, "draw:run")).toBe(false);
  });
});

describe("restricted members", () => {
  it("get 403 restricted on every group route, and nothing changes", async () => {
    const t = await setup();
    const x = t.m[0];
    expect((await restrict(t, x.id)).status).toBe(200);
    for (const [method, path, body] of ROUTES) {
      const r = await api(x, method, `/api/groups/${t.id}${path}`, body, deps);
      expect([method, path, r.status, r.body?.error?.code]).toEqual([method, path, 403, "restricted"]);
    }
    expect((await sql("SELECT count(*) n FROM wishlist_items WHERE user_id = ?", x.id).first<any>()).n).toBe(0);
  });

  it("an outsider still gets 404, never 403", async () => {
    const t = await setup(0);
    const out = await createUser("Out");
    for (const [method, path, body] of ROUTES) expect((await api(out, method, `/api/groups/${t.id}${path}`, body, deps)).status).toBe(404);
  });

  it("see the group listed as restricted, and get access back when unrestricted", async () => {
    const t = await setup();
    const x = t.m[0];
    await restrict(t, x.id);
    expect((await api(x, "GET", "/api/groups")).body).toEqual([{ id: t.id, name: "T", role: "member", drawState: "open", exchangeDate: "2026-12-24", groupType: "in_person", restricted: true, theme: "hum", needsAttention: false }]);
    expect((await restrict(t, x.id, false)).status).toBe(200);
    expect((await api(x, "GET", `/api/groups/${t.id}`)).status).toBe(200);
    expect((await api(x, "GET", "/api/groups")).body[0].restricted).toBe(false);
  });

  it("restrict refuses: self, admins, non-members, non-admin callers", async () => {
    const t = await setup();
    expect((await restrict(t, t.admin.id)).status).toBe(400);
    expect((await restrict(t, "nobody")).status).toBe(404);
    await api(t.admin, "POST", `/api/groups/${t.id}/admins`, { userId: t.m[0].id });
    expect((await restrict(t, t.m[0].id)).body.error.code).toBe("is_admin");
    expect((await api(t.m[1], "POST", `/api/groups/${t.id}/members/${t.m[2].id}/restrict`)).status).toBe(403);
  });

  it("cannot be made admin", async () => {
    const t = await setup();
    await restrict(t, t.m[0].id);
    const r = await api(t.admin, "POST", `/api/groups/${t.id}/admins`, { userId: t.m[0].id });
    expect([r.status, r.body.error.code]).toEqual([409, "restricted_member"]);
  });

  it("restricted shows only to admins in /members", async () => {
    const t = await setup();
    await restrict(t, t.m[0].id);
    const asAdmin = (await api(t.admin, "GET", `/api/groups/${t.id}/members`)).body;
    expect(asAdmin.find((x: any) => x.id === t.m[0].id).restricted).toBe(true);
    for (const x of (await api(t.m[1], "GET", `/api/groups/${t.id}/members`)).body) expect(Object.keys(x).sort()).toEqual(["id", "name", "role"]);
    expect((await api(t.admin, "GET", `/api/groups/${t.id}/admin/members`)).body.find((x: any) => x.id === t.m[0].id).restricted).toBe(true);
  });

  // Restricting must not change the draw or the board: otherwise restrict/unrestrict becomes a free probe of never-pair choices (spec 2, anti-goals).
  it("are left out of shared cards, but stay in the draw and the board", async () => {
    const t = await setup(4);
    const [x, viewer] = t.m;
    await api(x, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group", card: { about: "hi" } });
    expect((await api(viewer, "GET", `/api/groups/${t.id}/shared-cards`)).body.map((c: any) => c.id)).toEqual([x.id]);
    await restrict(t, x.id);
    expect((await api(viewer, "GET", `/api/groups/${t.id}/shared-cards`)).body).toEqual([]);
    expect((await api(t.admin, "GET", `/api/groups/${t.id}/board`, undefined, deps)).body.joined).toBe(5);
    const d = await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    expect(d.body).toEqual({ participants: 5 });
  });

  it("can't report messages, and nor can someone who left", async () => {
    const t = await setup(4);
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps)).status).toBe(200);
    const a = (await sql("SELECT id, santa_id s, giftee_id g FROM assignments WHERE group_id = ? AND giftee_id = ?", t.id, t.m[0].id).first<any>())!;
    await sql("INSERT INTO messages (id, assignment_id, sender_role, kind, body, created_at) VALUES (?, ?, 'santa', 'hint', 'hi', 'x')", `${a.id}-m`, a.id).run();
    await restrict(t, t.m[0].id);
    expect((await api(t.m[0], "POST", `/api/messages/${a.id}-m/report`)).status).toBe(404);
    await restrict(t, t.m[0].id, false);
    await sql("DELETE FROM group_members WHERE group_id = ? AND user_id = ?", t.id, t.m[0].id).run(); // left, row kept by a race
    expect((await api(t.m[0], "POST", `/api/messages/${a.id}-m/report`)).status).toBe(404);
  });
});
