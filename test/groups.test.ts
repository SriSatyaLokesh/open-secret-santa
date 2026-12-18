import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { api, createUser, join as joinCode } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const body = (over: object = {}) => ({ name: "Team", budgetMin: 500, budgetMax: 1000, exchangeDate: "2026-12-24", ...over });
const make = async (over: object = {}) => {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", body(over), deps);
  return { admin, id: r.body.id as string, code: r.body.code as string, res: r };
};
const join = async (code: string, name = "Mem") => {
  const u = await createUser(name);
  const r = await joinCode(u, code, deps);
  return { u, r };
};

describe("groups", () => {
  it("create then list shows admin; code is 6 safe chars; revealAt computed", async () => {
    const { admin, id, code, res } = await make();
    expect(res.status).toBe(200);
    expect(code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/);
    const list = await api(admin, "GET", "/api/groups");
    expect(list.body).toEqual([{ id, name: "Team", role: "admin", drawState: "open", exchangeDate: "2026-12-24", groupType: "in_person", restricted: false, theme: "hum", needsAttention: false }]);
    const g = await api(admin, "GET", `/api/groups/${id}`);
    expect(g.body.revealAt).toBe("2026-12-24T03:30:00.000Z");
    expect(g.body).toMatchObject({ role: "admin", memberCount: 1, certificate: null, gameOn: true, houseRules: "" });
  });

  it("validates input", async () => {
    const bad = [
      { name: "" }, { name: "x".repeat(61) }, { budgetMin: 0 }, { budgetMin: 2000 }, { budgetMax: 10.5 },
      { exchangeDate: "2026-02-31" }, { exchangeDate: "2026-12-01" }, { exchangeDate: "2025-01-01" },
      { exchangeDate: "24-12-2026" }, { timezone: "Mars/Olympus" }, { timezone: ["UTC"] },
      { exchangeDate: undefined }, { exchangeDate: "2026-13-01" }, { exchangeDate: "2026-12-32" }, { exchangeDate: "2026-00-10" },
    ];
    const admin = await createUser("V");
    for (const b of bad) {
      const r = await api(admin, "POST", "/api/groups", body(b), deps);
      expect([JSON.stringify(b), r.status, r.body.error.code]).toEqual([JSON.stringify(b), 400, "invalid_input"]);
    }
  });

  it("join is idempotent and shows a preview", async () => {
    const { id, code } = await make();
    const u = await createUser("J");
    const p = await api(u, "GET", `/api/join/${code}`);
    expect(p.body).toEqual({ name: "Team", budgetMin: 500, budgetMax: 1000, exchangeDate: "2026-12-24", memberCount: 1, drawState: "open", revealMode: "private", groupType: "in_person", revealDate: null, openCards: false, theme: "hum", member: false, pending: false });
    expect((await joinCode(u, code)).body).toEqual({ ok: true });
    expect((await api(u, "GET", `/api/join/${code}`)).body).toMatchObject({ member: true, id, memberCount: 2 });
    expect((await api(u, "POST", `/api/join/${code}`)).body).toEqual({ id, status: "member" });
    expect((await api(u, "GET", `/api/groups/${id}`)).body).toMatchObject({ role: "member", memberCount: 2 });
  });

  it("join refused: unknown code, drawn, full, terms not accepted", async () => {
    expect((await join("NOPE22")).r.status).toBe(404);
    const g = await make();
    const fresh = await createUser("NoTerms", false);
    expect((await api(fresh, "POST", `/api/join/${g.code}`)).status).toBe(403);
    expect((await api(fresh, "GET", `/api/join/${g.code}`)).status).toBe(403);

    await env.DB.prepare("UPDATE groups SET draw_state = 'drawn' WHERE id = ?").bind(g.id).run();
    const late = await join(g.code);
    expect((await api(late.u, "GET", `/api/join/${g.code}`)).body.drawState).toBe("drawn");
    expect(late.r.status).toBe(409);
    expect(late.r.body.error.code).toBe("group_locked");
    const row = await env.DB.prepare("SELECT 1 x FROM group_members WHERE user_id = ?").bind(late.u.id).first();
    expect(row).toBeNull();

    const f = await make();
    const seed = Array.from({ length: 99 }, (_, i) => `u${f.id}-${i}`);
    await env.DB.batch([
      ...seed.map((u) => env.DB.prepare("INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, 'S', '')").bind(u, u, u)),
      ...seed.map((u) => env.DB.prepare("INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?, ?, 'member', '')").bind(f.id, u)),
    ]);
    const over = await join(f.code);
    expect(over.r.status).toBe(409);
    expect(over.r.body.error.code).toBe("group_full");
    const n = await env.DB.prepare("SELECT COUNT(*) n FROM group_members WHERE group_id = ?").bind(f.id).first<{ n: number }>();
    expect(n!.n).toBe(100);
  });

  it("non-member sees 404 everywhere", async () => {
    const { id } = await make();
    const o = await createUser("Outsider");
    for (const [m, p] of [["GET", ""], ["GET", "/members"], ["GET", "/projects"], ["GET", "/me"], ["PATCH", ""]]) {
      expect((await api(o, m, `/api/groups/${id}${p}`, m === "PATCH" ? {} : undefined)).status).toBe(404);
    }
  });

  it("members lists names and roles only", async () => {
    const { admin, id, code } = await make();
    const { u } = await join(code, "Bob");
    const r = await api(u, "GET", `/api/groups/${id}/members`);
    expect(r.body).toHaveLength(2);
    expect(r.body.find((m: any) => m.id === u.id)).toEqual({ id: u.id, name: "Bob", role: "member" });
    expect((await api(admin, "GET", `/api/groups/${id}/members`)).body.find((m: any) => m.id === u.id)).toEqual({ id: u.id, name: "Bob", role: "member", restricted: false });
  });

  it("projects dedupe case-insensitively", async () => {
    const { admin, id } = await make();
    const a = await api(admin, "POST", `/api/groups/${id}/projects`, { name: "Payments" });
    const b = await api(admin, "POST", `/api/groups/${id}/projects`, { name: "payments" });
    expect(b.body.id).toBe(a.body.id);
    expect((await api(admin, "GET", `/api/groups/${id}/projects`)).body).toEqual([{ id: a.body.id, name: "Payments" }]);
  });

  it("me: card, projects, never-pair, flags round-trip and replace wholesale", async () => {
    const { admin, id, code } = await make();
    const { u } = await join(code);
    await join(code, "Third"); // never-pair allows floor(members / 3) choices
    const p = (await api(admin, "POST", `/api/groups/${id}/projects`, { name: "P" })).body.id;
    const put = await api(admin, "PUT", `/api/groups/${id}/me`, {
      projects: [p], card: { about: "  hi ", allergies: "nuts", pleaseNo: "socks", address: "Home" }, neverPair: [u.id],
      sitOut: true, gameOptOut: true, leaderboardOptIn: true,
    });
    expect(put.status).toBe(200);
    expect((await api(admin, "GET", `/api/groups/${id}/me`)).body).toEqual({
      projects: [p], card: { about: "hi", allergies: "nuts", pleaseNo: "socks", address: "Home", phone: "" }, wishlist: [],
      neverPair: [u.id], sitOut: true, gameOptOut: true, leaderboardOptIn: true, keepSecret: false, cardShare: "santa",
      country: "IN", team: null, teams: ["Backend", "Data", "DevOps", "Frontend", "Product"],
    });
    await api(admin, "PUT", `/api/groups/${id}/me`, { projects: [], neverPair: [], card: { about: "x" } });
    const me = (await api(admin, "GET", `/api/groups/${id}/me`)).body;
    expect(me).toMatchObject({ projects: [], neverPair: [], card: { about: "x", allergies: "nuts" }, sitOut: true });
    // the other member sees none of it
    expect((await api(u, "GET", `/api/groups/${id}/me`)).body).toMatchObject({ card: { about: "", address: "", phone: "" }, neverPair: [], sitOut: false });
  });

  it("me: rejects bad refs and long fields", async () => {
    const a = await make();
    const b = await make();
    const foreign = (await api(b.admin, "POST", `/api/groups/${b.id}/projects`, { name: "Z" })).body.id;
    const put = (x: object) => api(a.admin, "PUT", `/api/groups/${a.id}/me`, x);
    expect((await put({ projects: [foreign] })).status).toBe(400);
    expect((await put({ neverPair: [a.admin.id] })).status).toBe(400);
    expect((await put({ neverPair: [b.admin.id] })).status).toBe(400);
    expect((await put({ card: { about: "x".repeat(1001) } })).status).toBe(400);
  });

  it("locked fields 409 after the draw; card still editable", async () => {
    const { admin, id } = await make();
    await env.DB.prepare("UPDATE groups SET draw_state = 'drawn' WHERE id = ?").bind(id).run();
    for (const x of [{ sitOut: true }, { projects: [] }, { neverPair: [] }]) {
      const r = await api(admin, "PUT", `/api/groups/${id}/me`, x);
      expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
    }
    expect((await api(admin, "PUT", `/api/groups/${id}/me`, { card: { about: "ok" }, gameOptOut: true })).status).toBe(200);
  });

  it("wishlist: owner-only edit keeps the place and anything left out, and refuses bad fields", async () => {
    const { admin, id, code } = await make();
    const { u } = await join(code);
    const url = `/api/groups/${id}/wishlist`;
    const a = (await api(admin, "POST", url, { title: "Pen", link: "https://x.test/p", price: 300, notes: "blue" })).body;
    await api(admin, "POST", url, { title: "Mug" });
    expect((await api(admin, "PATCH", `${url}/${a.id}`, { title: " Ink pen " })).body).toEqual({ ...a, title: "Ink pen" });
    for (const b of [{ title: "" }, { price: -1 }, { price: 1.5 }, { link: "javascript:alert(1)" }, { link: 5 }])
      expect([b, (await api(admin, "PATCH", `${url}/${a.id}`, b)).status]).toEqual([b, 400]);
    const other = await make();
    expect((await api(u, "PATCH", `${url}/${a.id}`, { title: "Hacked" })).status).toBe(404);
    expect((await api(other.admin, "PATCH", `/api/groups/${other.id}/wishlist/${a.id}`, { title: "Hacked" })).status).toBe(404);
    const cleared = { ...a, title: "Ink pen", link: null, price: null };
    expect((await api(admin, "PATCH", `${url}/${a.id}`, { link: null, price: null })).body).toEqual(cleared);
    expect((await api(admin, "GET", `/api/groups/${id}/me`)).body.wishlist).toEqual([cleared, expect.objectContaining({ title: "Mug" })]);
  });

  it("wishlist: https only, owner-only delete", async () => {
    const { admin, id, code } = await make();
    const { u } = await join(code);
    const bad = await api(admin, "POST", `/api/groups/${id}/wishlist`, { title: "Mug", link: "javascript:alert(1)", price: 300 });
    expect(bad.body).toMatchObject({ title: "Mug", link: null, price: 300, notes: "" });
    const ok = await api(admin, "POST", `/api/groups/${id}/wishlist`, { title: "Pen", link: "https://x.test/p" });
    expect(ok.body).toMatchObject({ link: "https://x.test/p", price: null });
    const broken = await api(admin, "POST", `/api/groups/${id}/wishlist`, { title: "Cup", link: "https://[" });
    expect(broken.body).toMatchObject({ title: "Cup", link: null });
    await api(admin, "DELETE", `/api/groups/${id}/wishlist/${broken.body.id}`);
    const edit = (b: object) => api(admin, "PATCH", `/api/groups/${id}/wishlist/${ok.body.id}`, b);
    expect(await edit({ link: "https://[" })).toEqual({ status: 400, body: { error: { code: "invalid_input", message: "link must be a valid https:// address of at most 1000 characters" } } });
    // A link saved before the check goes the next time the idea is edited.
    await env.DB.prepare("UPDATE wishlist_items SET link = 'https://[' WHERE id = ?").bind(ok.body.id).run();
    expect((await edit({ title: "Blue pen" })).body).toMatchObject({ title: "Blue pen", link: null });
    expect((await api(admin, "POST", `/api/groups/${id}/wishlist`, { title: "" })).status).toBe(400);
    expect((await api(admin, "POST", `/api/groups/${id}/wishlist`, { title: "a", price: -1 })).status).toBe(400);
    expect((await api(u, "DELETE", `/api/groups/${id}/wishlist/${ok.body.id}`)).status).toBe(404);
    expect((await api(admin, "DELETE", `/api/groups/${id}/wishlist/${ok.body.id}`)).status).toBe(200);
    expect((await api(admin, "GET", `/api/groups/${id}/me`)).body.wishlist.map((w: any) => w.title)).toEqual(["Mug"]);
  });

  it("patch: admin only, recomputes revealAt, validates", async () => {
    const { admin, id, code } = await make();
    const { u } = await join(code);
    const r = await api(u, "PATCH", `/api/groups/${id}`, { name: "Hax" }, deps);
    expect([r.status, r.body.error.code]).toEqual([403, "forbidden"]);
    expect((await api(admin, "PATCH", `/api/groups/${id}`, { exchangeDate: "2026-02-31" }, deps)).status).toBe(400);
    expect((await api(admin, "PATCH", `/api/groups/${id}`, { budgetMax: 100 }, deps)).status).toBe(400);
    expect((await api(admin, "PATCH", `/api/groups/${id}`, { name: "New", exchangeDate: "2026-12-25", budgetMax: 2000, gameOn: false }, deps)).status).toBe(200);
    expect((await api(admin, "GET", `/api/groups/${id}`)).body).toMatchObject({
      name: "New", revealAt: "2026-12-25T03:30:00.000Z", budgetMax: 2000, gameOn: false,
    });
  });

  it("code generation retries on collision", async () => {
    const first = await make();
    const seq = [...Array(6).fill(0), ...Array(6).fill(0.5)];
    let i = 0;
    const admin = await createUser("Dup");
    // the rng yields the same code as `first` only by chance, so force a collision by reusing its code
    await env.DB.prepare("UPDATE groups SET code = 'AAAAAA' WHERE id = ?").bind(first.id).run();
    const r = await api(admin, "POST", "/api/groups", body(), { ...deps, rng: () => seq[i++ % seq.length] });
    expect(r.status).toBe(200);
    expect(r.body.code).toBe("SSSSSS");
  });

  it("future-date cutoff uses the group's local date", async () => {
    const admin = await createUser("Tz");
    const late = { now: () => new Date("2026-12-23T20:00:00Z") }; // already Dec 24 in IST
    expect((await api(admin, "POST", "/api/groups", body(), late)).status).toBe(400);
    expect((await api(admin, "POST", "/api/groups", body({ timezone: "America/Los_Angeles" }), late)).status).toBe(200);
  });

  it("patch with an unchanged exchangeDate skips the date check", async () => {
    const { admin, id } = await make();
    const after = { now: () => new Date("2026-12-30T00:00:00Z") };
    expect((await api(admin, "PATCH", `/api/groups/${id}`, { name: "Renamed", exchangeDate: "2026-12-24" }, after)).status).toBe(200);
  });

  it("the 11th join attempt in a minute is rate_limited, per user", async () => {
    const { code } = await make();
    const u = await createUser("Burst");
    for (let i = 0; i < 10; i++) expect((await api(u, "POST", `/api/join/${code}`)).status).toBe(202);
    expect(await api(u, "POST", `/api/join/${code}`)).toEqual({ status: 429, body: { error: { code: "rate_limited", message: expect.any(String) } } });
    expect((await api(await createUser("Other"), "GET", `/api/join/${code}`)).status).toBe(200);
  });

  it("concurrent join requests by one user both succeed with one row", async () => {
    const { id, code } = await make();
    const u = await createUser("Racer");
    const rs = await Promise.all([api(u, "POST", `/api/join/${code}`), api(u, "POST", `/api/join/${code}`)]);
    expect(rs.map((r) => r.status)).toEqual([202, 202]);
    const n = await env.DB.prepare("SELECT COUNT(*) n FROM join_requests WHERE group_id = ? AND user_id = ?").bind(id, u.id).first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it("me: skips deleting and inserting projects and never-pair when the set is unchanged", async () => {
    const { admin, id, code } = await make();
    const { u: m1 } = await join(code, "One");
    const { u: m2 } = await join(code, "Two");
    await join(code, "Three");
    await join(code, "Four");
    await join(code, "Five");
    const p1 = (await api(admin, "POST", `/api/groups/${id}/projects`, { name: "P1" })).body.id;
    const p2 = (await api(admin, "POST", `/api/groups/${id}/projects`, { name: "P2" })).body.id;
    await api(admin, "PUT", `/api/groups/${id}/me`, { projects: [p1, p2], neverPair: [m1.id, m2.id] });
    const spy = vi.spyOn(env.DB, "prepare");
    try {
      expect((await api(admin, "PUT", `/api/groups/${id}/me`, { projects: [p2, p1], neverPair: [m2.id, m1.id], card: { about: "hi" } })).status).toBe(200);
      const sqls = spy.mock.calls.map(([sql]) => sql);
      expect(sqls.some((s) => s.includes("DELETE FROM member_projects"))).toBe(false);
      expect(sqls.some((s) => s.includes("INSERT INTO member_projects"))).toBe(false);
      expect(sqls.some((s) => s.includes("DELETE FROM never_pair"))).toBe(false);
      expect(sqls.some((s) => s.includes("INSERT INTO never_pair"))).toBe(false);
    } finally {
      spy.mockRestore();
    }
    expect((await api(admin, "GET", `/api/groups/${id}/me`)).body).toMatchObject({
      projects: expect.arrayContaining([p1, p2]),
      neverPair: expect.arrayContaining([m1.id, m2.id]),
      card: { about: "hi" },
    });
  });
});
