import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
type U = Awaited<ReturnType<typeof createUser>>;
const STARTERS = ["Backend", "Data", "DevOps", "Frontend", "Product"];

async function group(n: number, tag = "T") {
  const admin = await createUser(`${tag}Admin`);
  const r = await api(admin, "POST", "/api/groups", { name: tag, budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps);
  const id = r.body.id as string;
  const members: U[] = [admin];
  for (let i = 1; i < n; i++) {
    const u = await createUser(`${tag}M${i}`);
    await join(u, r.body.code, deps);
    members.push(u);
  }
  return { id, admin, members };
}
const me = async (u: U, id: string) => (await api(u, "GET", `/api/groups/${id}/me`, undefined, deps)).body;
const put = (u: U, id: string, b: object) => api(u, "PUT", `/api/groups/${id}/me`, b, deps);
const drawIt = (g: { id: string; admin: U }, rng?: () => number) => api(g.admin, "POST", `/api/groups/${g.id}/draw`, undefined, { ...deps, ...(rng ? { rng } : {}) });
const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

describe("teams", () => {
  it("a new group's /me has no team and the starter teams", async () => {
    const g = await group(2);
    expect(await me(g.admin, g.id)).toMatchObject({ team: null, teams: STARTERS });
  });

  it("saves trimmed, lists it for others, null clears it", async () => {
    const g = await group(2);
    expect((await put(g.admin, g.id, { team: "  Design " })).status).toBe(200);
    expect((await me(g.admin, g.id)).team).toBe("Design");
    expect((await me(g.members[1], g.id)).teams).toEqual(["Backend", "Data", "Design", "DevOps", "Frontend", "Product"]);
    await put(g.admin, g.id, { team: null });
    const after = await me(g.members[1], g.id);
    expect((await me(g.admin, g.id)).team).toBeNull();
    expect(after.teams).toEqual(STARTERS);
  });

  it("spelling follows the starters, then others; a lone member can respell", async () => {
    const g = await group(3);
    await put(g.admin, g.id, { team: "BACKEND" });
    expect((await me(g.admin, g.id)).team).toBe("Backend");
    await put(g.admin, g.id, { team: "Design" });
    await put(g.members[1], g.id, { team: "design" });
    expect((await me(g.members[1], g.id)).team).toBe("Design");
    await put(g.members[2], g.id, { team: "Ops Crew" });
    await put(g.members[2], g.id, { team: "OPS CREW" });
    expect((await me(g.members[2], g.id)).team).toBe("OPS CREW");
  });

  it("a PUT without team keeps it", async () => {
    const g = await group(2);
    await put(g.admin, g.id, { team: "Data" });
    await put(g.admin, g.id, { keepSecret: true });
    expect((await me(g.admin, g.id)).team).toBe("Data");
  });

  it("rejects bad teams and changes nothing; 60 characters is fine", async () => {
    const g = await group(2);
    await put(g.admin, g.id, { team: "Data" });
    for (const team of ["", "   ", "x".repeat(61), 1, true, ["Data"]]) {
      const r = await put(g.admin, g.id, { team });
      expect([r.status, r.body.error.message]).toEqual([400, "team must be 1-60 characters, or null for none"]);
      expect((await me(g.admin, g.id)).team).toBe("Data");
    }
    expect((await put(g.admin, g.id, { team: "x".repeat(60) })).status).toBe(200);
    expect((await me(g.admin, g.id)).team).toBe("x".repeat(60));
  });

  it("is locked after the draw, other saves still work", async () => {
    const g = await group(5);
    await put(g.admin, g.id, { team: "Data" });
    expect((await drawIt(g)).status).toBe(200);
    const r = await put(g.admin, g.id, { team: "Backend" });
    expect([r.status, r.body.error.code]).toEqual([409, "group_locked"]);
    expect((await me(g.admin, g.id)).team).toBe("Data");
    expect((await put(g.admin, g.id, { keepSecret: true })).status).toBe(200);
  });

  it("a team is one more card part for the admin's progress list", async () => {
    const g = await group(2);
    const parts = async () => (await api(g.admin, "GET", `/api/groups/${g.id}/admin/members`, undefined, deps)).body.find((x: any) => x.id === g.members[1].id).cardParts;
    expect(await parts()).toBe(1); // their country
    await put(g.members[1], g.id, { team: "Data" });
    expect(await parts()).toBe(2);
  });

  it("another group's custom team is not listed", async () => {
    const a = await group(2, "A");
    const b = await group(2, "B");
    await put(a.admin, a.id, { team: "Design" });
    expect((await me(b.admin, b.id)).teams).toEqual(STARTERS);
  });

  it("shared-cards and giftee carry the team, null when none", async () => {
    const g = await group(5);
    await api(g.admin, "PATCH", `/api/groups/${g.id}`, { openCards: true }, deps);
    await put(g.members[1], g.id, { team: "Data", card: { about: "hi" } });
    await put(g.members[2], g.id, { card: { about: "yo" } });
    const cards = (await api(g.admin, "GET", `/api/groups/${g.id}/shared-cards`, undefined, deps)).body;
    expect(cards.find((x: any) => x.id === g.members[1].id).team).toBe("Data");
    expect(cards.find((x: any) => x.id === g.members[2].id).team).toBeNull();
    await drawIt(g);
    const seen = new Map<string, any>();
    for (const m of g.members) seen.set(m.id, (await api(m, "POST", `/api/groups/${g.id}/giftee`, undefined, deps)).body.giftee);
    const teams = [...seen.values()].map((x) => x.team);
    expect(teams.filter((x) => x === "Data")).toHaveLength(1);
    expect(teams.filter((x) => x === null)).toHaveLength(4);
  });

  it("the draw keeps teams together", async () => {
    let same = 0, total = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const g = await group(10, `D${seed}`);
      for (const [i, m] of g.members.entries()) await put(m, g.id, { team: i < 5 ? "Data" : "Backend" });
      expect((await drawIt(g, mulberry(seed))).status).toBe(200);
      const idx = new Map(g.members.map((m, i) => [m.id, i]));
      for (const m of g.members) {
        const gi = (await api(m, "POST", `/api/groups/${g.id}/giftee`, undefined, deps)).body.giftee;
        total++;
        if ((idx.get(m.id)! < 5) === (idx.get(gi.id)! < 5)) same++;
      }
    }
    expect(same / total).toBeGreaterThan(0.7);
  });

  it("the guess limit follows the closest circle", async () => {
    const limit = async (teamed: number) => {
      const g = await group(12, `C${teamed}`);
      for (const m of g.members.slice(0, teamed)) await put(m, g.id, { team: "Data" });
      await drawIt(g);
      await api(g.members[0], "POST", `/api/groups/${g.id}/giftee`, undefined, deps); // guessing starts once someone has opened
      const ids = new Set(g.members.slice(0, teamed).map((m) => m.id));
      const rows = (await env.DB.prepare("SELECT giftee_id g FROM assignments WHERE group_id = ?").bind(g.id).all<{ g: string }>()).results;
      const who = g.members.find((m) => (teamed ? ids.has(m.id) : true) && rows.some((r) => r.g === m.id))!;
      return (await api(who, "GET", `/api/groups/${g.id}/thread?as=giftee`, undefined, deps)).body.left.guesses;
    };
    expect(await limit(8)).toBe(3); // 7 others on the team
    expect(await limit(0)).toBe(5); // no circle: floor(11 / 2)
  });
});
