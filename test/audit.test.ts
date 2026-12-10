import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

// Regressions for the secret-santa-run-2 security audit (spec 5.4).
const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);
const one = (q: string, ...a: unknown[]) => sql(q, ...a).first<any>();
type U = Awaited<ReturnType<typeof createUser>>;

async function team(n: number) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const u: U[] = [admin];
  for (let i = 1; i < n; i++) {
    const m = await createUser(`M${i}`);
    await join(m, r.body.code, deps);
    u.push(m);
  }
  return { id: r.body.id as string, u };
}
/** Drawn group of 6 (game on) and one pair whose giftee isn't the admin. Nobody has opened. */
async function drawn() {
  const t = await team(6);
  await api(t.u[0], "POST", `/api/groups/${t.id}/draw`, undefined, deps);
  const a = await one("SELECT santa_id s, giftee_id g FROM assignments WHERE group_id = ? AND giftee_id <> ? LIMIT 1", t.id, t.u[0].id);
  const by = (id: string) => t.u.find((x) => x.id === id)!;
  return { ...t, santa: by(a.s), giftee: by(a.g) };
}
const open = (t: { id: string }, u: U) => api(u, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);

describe("a Santa can't act before opening their match (claims oracle)", () => {
  it("claims on the giftee's wishlist are not_found until opened", async () => {
    const t = await drawn();
    const item = await api(t.giftee, "POST", `/api/groups/${t.id}/wishlist`, { title: "Mug" });
    expect((await api(t.santa, "POST", `/api/groups/${t.id}/claims`, { itemId: item.body.id })).status).toBe(404);
    expect((await one("SELECT draw_state s FROM groups WHERE id = ?", t.id)).s).toBe("drawn"); // nothing was locked or learned
    await open(t, t.santa);
    expect((await api(t.santa, "POST", `/api/groups/${t.id}/claims`, { itemId: item.body.id })).status).toBe(201);
  });

  it("marking sent and sending a Santa hint need an opened match", async () => {
    const t = await drawn();
    const s = await api(t.santa, "POST", `/api/groups/${t.id}/sent`, {});
    expect([s.status, s.body.error.code]).toEqual([409, "not_opened"]);
    const h = await api(t.santa, "POST", `/api/groups/${t.id}/thread`, { as: "santa", kind: "hint", body: "hi" });
    expect([h.status, h.body.error.code]).toEqual([409, "not_opened"]);
    await open(t, t.santa);
    expect((await api(t.santa, "POST", `/api/groups/${t.id}/sent`, {})).status).toBe(200);
    expect((await api(t.santa, "POST", `/api/groups/${t.id}/thread`, { as: "santa", kind: "hint", body: "hi" })).status).toBe(201);
  });

  it("a Santa can't read their giftee's thread before opening either", async () => {
    const t = await drawn();
    const r = await api(t.santa, "GET", `/api/groups/${t.id}/thread?as=santa`, undefined, deps);
    expect([r.status, r.body.error.code]).toEqual([409, "not_opened"]);
  });

  it("a giftee can ask before their Santa opens", async () => {
    const t = await drawn();
    expect((await api(t.giftee, "POST", `/api/groups/${t.id}/thread`, { as: "giftee", kind: "question", body: "hi?" })).status).toBe(201);
  });
});

describe("threads with a restricted partner", () => {
  // If restricting closed the partner's thread, an admin could restrict members one by one and watch their own thread to find their Santa.
  it("look exactly the same to the partner", async () => {
    const t = await drawn();
    await open(t, t.santa);
    await api(t.u[0], "POST", `/api/groups/${t.id}/members/${t.giftee.id}/restrict`);
    expect((await api(t.santa, "GET", `/api/groups/${t.id}/thread?as=santa`, undefined, deps)).body.closed).toBe(false);
    expect((await api(t.santa, "POST", `/api/groups/${t.id}/thread`, { as: "santa", kind: "hint", body: "hi" })).status).toBe(201);
  });
});

describe("PUT /me", () => {
  it("never-pair is capped at floor(members / 3), at most 5", async () => {
    const t = await team(6); // cap 2
    const put = (ids: string[]) => api(t.u[1], "PUT", `/api/groups/${t.id}/me`, { neverPair: ids });
    expect((await put([t.u[2].id, t.u[3].id])).status).toBe(200);
    const r = await put([t.u[2].id, t.u[3].id, t.u[4].id]);
    expect([r.status, r.body.error.code]).toEqual([400, "invalid_input"]);
    const small = await team(4); // cap 1: no single member can block n - 2 people to probe the draw
    expect((await api(small.u[1], "PUT", `/api/groups/${small.id}/me`, { neverPair: [small.u[2].id, small.u[3].id] })).status).toBe(400);
  });

  it("a draw landing between the check and the write rolls the whole write back", async () => {
    const t = await team(5);
    let calls = 0;
    const now = () => {
      // The 1st call is the session check; the 2nd is PUT /me's own, after its draw-state check.
      if (++calls === 2) void sql("UPDATE groups SET draw_state = 'drawn' WHERE id = ?", t.id).run();
      return deps.now();
    };
    const r = await api(t.u[1], "PUT", `/api/groups/${t.id}/me`, { sitOut: true, card: { about: "x" } }, { now });
    expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
    expect(await one("SELECT sat_out s FROM group_members WHERE group_id = ? AND user_id = ?", t.id, t.u[1].id)).toEqual({ s: 0 });
    expect(await one("SELECT about FROM member_cards WHERE group_id = ? AND user_id = ?", t.id, t.u[1].id)).toBeNull();
  });

  it("an address can't be written back after the 30-day purge", async () => {
    const t = await team(4);
    await sql("UPDATE groups SET draw_state = 'revealed', revealed_at = '2026-10-01T00:00:00.000Z' WHERE id = ?", t.id).run();
    const r = await api(t.u[1], "PUT", `/api/groups/${t.id}/me`, { card: { address: "Home" } }, deps);
    expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
    expect((await api(t.u[1], "PUT", `/api/groups/${t.id}/me`, { card: { about: "fine" } }, deps)).status).toBe(200);
  });
});

describe("moderation", () => {
  it("admins can only hide or close what was reported", async () => {
    const t = await drawn();
    await open(t, t.santa);
    const h = await api(t.santa, "POST", `/api/groups/${t.id}/thread`, { as: "santa", kind: "hint", body: "hi" });
    const mod = (what: string) => api(t.u[0], "POST", `/api/groups/${t.id}/admin/messages/${h.body.id}/${what}`, undefined, deps);
    expect((await mod("hide")).status).toBe(404);
    expect((await mod("close-thread")).status).toBe(404);
    await sql("UPDATE messages SET reported = 1 WHERE id = ?", h.body.id).run();
    expect((await mod("hide")).status).toBe(200);
    expect((await mod("close-thread")).status).toBe(200);
  });
});
