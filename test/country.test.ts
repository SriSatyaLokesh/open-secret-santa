import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { makeApp } from "../worker/index";
import { addAddresses, api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);
const one = (q: string, ...a: unknown[]) => sql(q, ...a).first<any>();
type U = Awaited<ReturnType<typeof createUser>>;
type T = { id: string; code: string; u: U[]; of: Map<string, string> };
const mulberry = (a: number) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** An undrawn group with one person per entry of `countries`; the first is the admin, always in India. */
async function group(countries: string[], remote = false): Promise<T> {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24", ...(remote && { groupType: "remote", revealDate: "2027-01-05" }) }, deps);
  const u = [admin];
  for (const [i, c] of countries.slice(1).entries()) {
    const m = await createUser(`M${i + 1}`);
    await join(m, r.body.code, deps, c);
    u.push(m);
  }
  if (remote) await addAddresses(r.body.id);
  return { id: r.body.id, code: r.body.code, u, of: new Map(u.map((x, i) => [x.id, countries[i]])) };
}
const people = (india: number, us: number) => [...Array(india).fill("IN"), ...Array(us).fill("US")] as string[];
/** Marks the group drawn with the pairs given as [santa, giftee] indexes; row ids are `${gid}-${santa}`. */
const pairUp = (t: T, pairs: [number, number][]) => env.DB.batch([
  ...pairs.map(([s, g]) => sql("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES (?, ?, ?, ?)", `${t.id}-${s}`, t.id, t.u[s].id, t.u[g].id)),
  sql("UPDATE groups SET draw_state = 'drawn', participants_at_draw = ? WHERE id = ?", pairs.length, t.id),
]);
const ring = (from: number, n: number) => Array.from({ length: n }, (_, i): [number, number] => [from + i, from + ((i + 1) % n)]);
const put = (t: T, u: U, b: object) => api(u, "PUT", `/api/groups/${t.id}/me`, b, deps);
const me = async (t: T, u: U) => (await api(u, "GET", `/api/groups/${t.id}/me`, undefined, deps)).body;
const drawIt = (t: T, rng?: () => number) => api(t.u[0], "POST", `/api/groups/${t.id}/draw`, undefined, { ...deps, ...(rng && { rng }) });
const rows = async (t: T) => (await sql("SELECT santa_id s, giftee_id g, backup_needed b FROM assignments WHERE group_id = ?", t.id).all<any>()).results;
const countryOf = async (t: T, u: U) => (await one("SELECT country c FROM group_members WHERE group_id = ? AND user_id = ?", t.id, u.id))?.c;
const approve = (t: T, n: U, d: object = deps) => api(t.u[0], "POST", `/api/groups/${t.id}/join-requests/${n.id}/approve`, undefined, d);
const error = (r: { status: number; body: any }) => [r.status, r.body.error?.code];
const REFUSED = { status: 409, body: { error: { code: "group_locked", message: "This group can't take new people now that matches are being opened." } } };

describe("asking to join", () => {
  it("needs India or the United States, and approval puts it on the member", async () => {
    const t = await group(["IN"]);
    const n = await createUser("New");
    for (const b of [{}, { country: "" }, { country: null }, { country: "in" }, { country: "FR" }])
      expect(error(await api(n, "POST", `/api/join/${t.code}`, b, deps))).toEqual([400, "invalid_input"]);
    expect(await one("SELECT 1 x FROM join_requests WHERE group_id = ?", t.id)).toBeNull();
    expect((await api(n, "POST", `/api/join/${t.code}`, { country: "IN" }, deps)).status).toBe(202);
    expect((await api(n, "POST", `/api/join/${t.code}`, { country: "US" }, deps)).status).toBe(202); // asking again changes it
    expect((await approve(t, n)).status).toBe(200);
    expect(await countryOf(t, n)).toBe("US");
    expect((await me(t, n)).country).toBe("US");
  });

  it("a request without a country is approved before the draw, and sits out if still missing when drawn", async () => {
    const t = await group(people(4, 0));
    const n = await createUser("New");
    await sql("INSERT INTO join_requests (group_id, user_id, requested_at) VALUES (?, ?, 'x')", t.id, n.id).run();
    expect((await approve(t, n)).status).toBe(200);
    expect((await me(t, n)).country).toBeNull();
    expect((await drawIt(t)).body).toEqual({ participants: 4 });
    expect((await me(t, n)).sitOut).toBe(true);

    const t2 = await group(people(4, 0));
    const n2 = await createUser("New2");
    await sql("INSERT INTO join_requests (group_id, user_id, requested_at) VALUES (?, ?, 'x')", t2.id, n2.id).run();
    expect((await approve(t2, n2)).status).toBe(200);
    expect((await put(t2, n2, { country: "IN" })).status).toBe(200);
    expect((await drawIt(t2)).body).toEqual({ participants: 5 });
  });

  it("after the draw it has to be asked again with one", async () => {
    const t = await group(people(5, 0));
    await drawIt(t);
    const n = await createUser("New");
    await sql("INSERT INTO join_requests (group_id, user_id, requested_at) VALUES (?, ?, 'x')", t.id, n.id).run();
    const r = await approve(t, n);
    expect(error(r)).toEqual([409, "country_missing"]);
    expect(r.body.error.message).toMatch(/ask again/);
    expect((await api(n, "POST", `/api/join/${t.code}`, { country: "IN" }, deps)).status).toBe(202);
    expect((await approve(t, n)).status).toBe(200);
  });
});

describe("country and address on the card", () => {
  it("takes only India or the United States, and a save without it keeps it", async () => {
    const t = await group(["IN", "US"]);
    for (const country of [null, "", "FR", "us", 1, ["IN"]]) expect(error(await put(t, t.u[1], { country }))).toEqual([400, "invalid_input"]);
    expect((await put(t, t.u[1], { card: { about: "hi" } })).status).toBe(200);
    expect((await me(t, t.u[1])).country).toBe("US");
    expect((await put(t, t.u[1], { country: "IN" })).status).toBe(200);
    expect((await me(t, t.u[1])).country).toBe("IN");
  });

  it("after the draw it can be set once but not changed", async () => {
    const t = await group(people(5, 0));
    await drawIt(t);
    await sql("UPDATE group_members SET country = NULL WHERE group_id = ? AND user_id = ?", t.id, t.u[1].id).run(); // drawn before countries
    expect((await put(t, t.u[1], { country: "US" })).status).toBe(200);
    for (const state of ["drawn", "locked", "revealed"]) {
      await sql("UPDATE groups SET draw_state = ? WHERE id = ?", state, t.id).run();
      expect(error(await put(t, t.u[1], { country: "IN", card: { about: "lost" } }))).toEqual([409, "group_locked"]);
      expect((await put(t, t.u[1], { country: "US", card: { about: "kept" } })).status).toBe(200);
    }
    expect(await me(t, t.u[1])).toMatchObject({ country: "US", card: { about: "kept" } });
  });

  it("someone in the draw of a remote group keeps an address until the reveal; sitters and in-person groups don't have to", async () => {
    const t = await group(people(5, 0), true);
    const [, a, b] = t.u;
    const clear = { card: { address: "  ", about: "new" } };
    expect(error(await put(t, a, clear))).toEqual([400, "invalid_input"]);
    expect((await me(t, a)).card).toMatchObject({ address: "Home", about: "" });
    expect((await put(t, b, { ...clear, sitOut: true })).status).toBe(200);
    expect(error(await put(t, b, { ...clear, sitOut: false }))).toEqual([400, "invalid_input"]);
    expect((await drawIt(t)).status).toBe(200);
    expect(error(await put(t, a, clear))).toEqual([400, "invalid_input"]);
    expect((await put(t, b, clear)).status).toBe(200);
    expect((await api(t.u[0], "POST", `/api/groups/${t.id}/reveal`, undefined, deps)).status).toBe(200);
    expect((await put(t, a, clear)).status).toBe(200);
    const p = await group(["IN"]);
    expect((await put(p, p.u[0], clear)).status).toBe(200);
  });

  it("a never-pair list is capped by the people in the same country, or not set yet", async () => {
    const t = await group(people(9, 3));
    const ids = t.u.map((x) => x.id);
    expect((await put(t, t.u[0], { neverPair: ids.slice(1, 4) })).status).toBe(200); // 9 in India: 3
    expect(error(await put(t, t.u[0], { neverPair: ids.slice(1, 5) }))).toEqual([400, "invalid_input"]);
    expect(error(await put(t, t.u[9], { neverPair: ids.slice(10) }))).toEqual([400, "invalid_input"]); // 3 in the US: 1
    expect((await put(t, t.u[9], { country: "IN", neverPair: ids.slice(1, 4) })).status).toBe(200); // as saved now
    await sql("UPDATE group_members SET country = NULL WHERE group_id = ? AND user_id IN (?, ?, ?, ?)", t.id, ...ids.slice(1, 5)).run();
    expect((await put(t, t.u[10], { neverPair: ids.slice(1, 3) })).status).toBe(200); // 2 in the US and 4 unknown: 2
  });
});

describe("the draw and countries", () => {
  it("never pairs across countries", async () => {
    const t = await group(people(4, 5));
    // 40 seeds in one minute exceed the 5/min DRAW_RL; bypass only the limiter here to exercise all seeds.
    const noDrawRl = { ...env, DRAW_RL: { limit: async () => ({ success: true }) } as RateLimit };
    for (let seed = 0; seed < 40; seed++) {
      const res = await makeApp({ ...deps, rng: mulberry(seed) }).request(`/api/groups/${t.id}/draw`, { method: "POST", headers: { cookie: t.u[0].cookie } }, noDrawRl);
      expect(await res.json()).toEqual({ participants: 9 });
      const r = await rows(t);
      expect(r).toHaveLength(9);
      for (const x of r) expect([seed, t.of.get(x.s)]).toEqual([seed, t.of.get(x.g)]);
    }
  });

  it("needs 4 people in each country, and names the country that is short", async () => {
    const t = await group(people(4, 3));
    const r = await drawIt(t);
    expect(error(r)).toEqual([422, "too_few"]);
    expect(r.body.error.message).toContain("United States");
    expect(r.body.error.message).not.toContain("India");
    const both = await group(people(3, 2));
    expect((await drawIt(both)).body.error.message).toMatch(/India.*United States/);
    expect(await rows(t)).toEqual([]);
  });

  it("opts people with missing details out as sitting out when drawing, and leaves them out of pairs", async () => {
    const t = await group(people(6, 0), true);
    await sql("UPDATE member_cards SET address = ' ' WHERE group_id = ? AND user_id = ?", t.id, t.u[1].id).run();
    await sql("UPDATE group_members SET country = NULL WHERE group_id = ? AND user_id = ?", t.id, t.u[2].id).run();
    expect((await drawIt(t)).body).toEqual({ participants: 4 });
    expect((await me(t, t.u[1])).sitOut).toBe(true);
    expect((await me(t, t.u[2])).sitOut).toBe(true);
    const assigned = await rows(t);
    expect(assigned).toHaveLength(4);
    expect(assigned.flatMap((r) => [r.santa_id, r.giftee_id])).not.toContain(t.u[1].id);
    expect(assigned.flatMap((r) => [r.santa_id, r.giftee_id])).not.toContain(t.u[2].id);
  });

  it("an in-person group doesn't need addresses", async () => {
    expect((await drawIt(await group(people(4, 0)))).status).toBe(200);
  });

  it("anything that changes as names are drawn stops the whole draw", async () => {
    for (const change of [
      "UPDATE group_members SET country = 'US' WHERE group_id = ?1 AND user_id = ?2",
      "UPDATE group_members SET country = NULL WHERE group_id = ?1 AND user_id = ?2",
      "UPDATE member_cards SET address = '' WHERE group_id = ?1 AND user_id = ?2",
    ]) {
      const t = await group(people(4, 4), true);
      let fired = false;
      const rng = () => { if (!fired) { fired = true; void sql(change, t.id, t.u[1].id).run(); } return 0.5; };
      expect([change, ...error(await drawIt(t, rng))]).toEqual([change, 409, "conflict"]);
      expect(await rows(t)).toEqual([]);
      expect((await one("SELECT draw_state s FROM groups WHERE id = ?", t.id)).s).toBe("open");
    }
  });

  it("a never-pair list is measured against the person's own country", async () => {
    const t = await group(people(5, 8));
    const ids = t.u.map((x) => x.id);
    const never = (a: number, b: number) => sql("INSERT INTO never_pair (group_id, user_id, other_id) VALUES (?, ?, ?)", t.id, ids[a], ids[b]).run();
    for (const b of [5, 6, 7, 8, 9]) await never(0, b); // people in the other country don't count
    await never(0, 1);
    expect((await drawIt(t)).status).toBe(200);
    await never(0, 2); // 2 of 5
    expect(error(await drawIt(t))).toEqual([422, "draw_impossible"]);
  });
});

describe("after the draw", () => {
  const ask = async (t: T, country: string) => { const n = await createUser("New"); return { n, r: await join(n, t.code, deps, country) }; };

  it("a late joiner goes between two people in their own country", async () => {
    for (const country of ["IN", "US"]) {
      const t = await group(people(4, 4));
      await pairUp(t, [...ring(0, 4), ...ring(4, 4)]);
      const { n, r } = await ask(t, country);
      expect(r).toEqual({ status: 200, body: { ok: true } });
      const mine = (await rows(t)).filter((x) => x.s === n.id || x.g === n.id);
      expect(mine).toHaveLength(2);
      for (const x of mine) expect(t.of.get(x.s === n.id ? x.g : x.s)).toBe(country);
    }
  });

  it("counts only their country for the people still to open, with the usual answer", async () => {
    const t = await group(people(5, 4));
    await pairUp(t, [...ring(0, 5), ...ring(5, 4)]);
    for (const i of [5, 6, 7]) await sql("UPDATE group_members SET opened_match_at = 'x' WHERE group_id = ? AND user_id = ?", t.id, t.u[i].id).run();
    expect((await ask(t, "US")).r).toEqual(REFUSED);
    expect((await ask(t, "IN")).r.status).toBe(200);
  });

  it("checks the country again as the newcomer is added", async () => {
    for (const change of [
      "UPDATE group_members SET opened_match_at = 'x' WHERE group_id = ?1 AND user_id IN (SELECT user_id FROM group_members WHERE group_id = ?1 AND country = 'US' AND user_id <> ?2)",
      "UPDATE group_members SET country = 'IN' WHERE group_id = ?1 AND user_id = ?2",
      "UPDATE join_requests SET country = 'IN' WHERE group_id = ?1 AND ?2 <> ''",
    ]) {
      const t = await group(people(4, 5));
      await pairUp(t, [...ring(0, 4), ...ring(4, 5)]);
      for (const i of [5, 6, 7, 8]) await sql("INSERT INTO messages (id, assignment_id, sender_role, kind, body, created_at) VALUES (?, ?, 'santa', 'hint', 'hi', 'x')", crypto.randomUUID(), `${t.id}-${i}`).run();
      const n = await createUser("New");
      await api(n, "POST", `/api/join/${t.code}`, { country: "US" }, deps);
      let fired = false;
      const rng = () => { if (!fired) { fired = true; void sql(change, t.id, t.u[4].id).run(); } return 0; };
      expect([change, ...error(await approve(t, n, { ...deps, rng }))]).toEqual([change, 409, "conflict"]);
      expect(await countryOf(t, n)).toBeUndefined();
      expect(await rows(t)).toHaveLength(9);
    }
  });

  it("when someone leaves, two people in different countries aren't matched", async () => {
    for (const [santa, giftee, handed] of [["IN", "US", false], ["US", "US", true], [null, "US", true], [null, null, true]] as const) {
      const t = await group(people(4, 0));
      await pairUp(t, ring(0, 4)); // u1 leaves: u0 -> u1 -> u2
      await sql("UPDATE group_members SET country = ?3 WHERE group_id = ?1 AND user_id = ?2", t.id, t.u[0].id, santa).run();
      await sql("UPDATE group_members SET country = ?3 WHERE group_id = ?1 AND user_id = ?2", t.id, t.u[2].id, giftee).run();
      expect((await api(t.u[1], "DELETE", `/api/groups/${t.id}/members/me`, undefined, deps)).status).toBe(200);
      const row = (await rows(t)).find((x) => x.g === t.u[2].id);
      expect([santa, giftee, row.s, row.b]).toEqual([santa, giftee, handed ? t.u[0].id : null, handed ? 0 : 1]);
    }
  });

  it("a group drawn before countries keeps working", async () => {
    const t = await group(people(4, 0), true);
    await pairUp(t, ring(0, 4));
    await sql("UPDATE group_members SET country = NULL WHERE group_id = ?", t.id).run();
    await sql("UPDATE member_cards SET address = NULL WHERE group_id = ?", t.id).run();
    expect(await me(t, t.u[1])).toMatchObject({ country: null, card: { address: "" } });
    expect((await put(t, t.u[1], { card: { about: "hi" } })).status).toBe(200);
    const g = await api(t.u[0], "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect(g.body.giftee).toMatchObject({ id: t.u[1].id, country: null, card: { about: "hi", address: null } });
    expect((await api(t.u[0], "GET", `/api/groups/${t.id}/board`, undefined, deps)).body.missingDetails).toHaveLength(4);
    expect((await put(t, t.u[1], { country: "US", card: { address: "1 Main St" } })).status).toBe(200);
    expect((await api(t.u[0], "POST", `/api/groups/${t.id}/sent`, {}, deps)).status).toBe(200);
    expect((await api(t.u[2], "DELETE", `/api/groups/${t.id}/members/me`, undefined, deps)).status).toBe(200);
    expect((await api(t.u[0], "POST", `/api/groups/${t.id}/reveal`, undefined, deps)).status).toBe(200);
    expect((await put(t, t.u[3], { country: "IN", card: { address: "" } })).status).toBe(200);
  });

  it("the number of guesses follows the people in the giftee's country", async () => {
    const t = await group(people(4, 8));
    await drawIt(t);
    await sql("UPDATE groups SET draw_state = 'locked' WHERE id = ?", t.id).run();
    const left = async (u: U) => (await api(u, "GET", `/api/groups/${t.id}/thread?as=giftee`, undefined, deps)).body.left.guesses;
    expect([await left(t.u[0]), await left(t.u[5])]).toEqual([1, 3]); // half of the 3 and 7 others
  });
});

describe("who sees the details", () => {
  it("admins get the names of people with details missing until the reveal; sitting out looks like being done", async () => {
    const t = await group(people(6, 0), true);
    const [admin, none, sitter, filled, noCountry] = t.u;
    for (const u of [none, sitter]) await sql("UPDATE member_cards SET address = NULL WHERE group_id = ? AND user_id = ?", t.id, u.id).run();
    for (const u of [none, sitter, noCountry]) await sql("UPDATE group_members SET country = NULL WHERE group_id = ? AND user_id = ?", t.id, u.id).run();
    const board = () => api(admin, "GET", `/api/groups/${t.id}/board`, undefined, deps);
    const parts = async () => Object.fromEntries((await api(admin, "GET", `/api/groups/${t.id}/admin/members`, undefined, deps)).body.map((x: any) => [x.id, x.cardParts]));
    const named = (...u: U[]) => u.map(({ id, name }) => ({ id, name }));
    expect((await board()).body.missingDetails).toEqual(named(none, sitter, noCountry));
    expect(await parts()).toMatchObject({ [none.id]: 0, [sitter.id]: 0, [filled.id]: 1, [noCountry.id]: 0 });
    await put(t, sitter, { sitOut: true });
    const b = await board();
    expect(b.body.missingDetails).toEqual(named(none, noCountry));
    expect(JSON.stringify(b.body)).not.toContain("Home");
    expect((await parts())[sitter.id]).toBe((await parts())[filled.id]);
    expect(error(await api(filled, "GET", `/api/groups/${t.id}/board`, undefined, deps))).toEqual([403, "forbidden"]);
    await sql("UPDATE groups SET draw_state = 'revealed' WHERE id = ?", t.id).run();
    expect((await board()).body).not.toHaveProperty("missingDetails");
  });

  it("an in-person group lists only people without a country", async () => {
    const t = await group(people(3, 0));
    await sql("UPDATE group_members SET country = NULL WHERE group_id = ? AND user_id = ?", t.id, t.u[1].id).run();
    expect((await api(t.u[0], "GET", `/api/groups/${t.id}/board`, undefined, deps)).body.missingDetails).toEqual([{ id: t.u[1].id, name: t.u[1].name }]);
  });

  it("the Santa sees the country, and it shows on a shared card that has something else on it", async () => {
    const t = await group(people(5, 0));
    const [, a, b] = t.u;
    await put(t, a, { cardShare: "group", card: { about: "hi" } });
    await put(t, b, { cardShare: "group" });
    const shared = (await api(t.u[0], "GET", `/api/groups/${t.id}/shared-cards`, undefined, deps)).body;
    expect(shared.map((x: any) => [x.id, x.country])).toEqual([[a.id, "IN"]]);
    await drawIt(t);
    expect((await api(a, "POST", `/api/groups/${t.id}/giftee`, undefined, deps)).body.giftee.country).toBe("IN");
    for (const p of ["members", "admin/members", "join-requests", "board"])
      expect([p, JSON.stringify((await api(t.u[0], "GET", `/api/groups/${t.id}/${p}`, undefined, deps)).body)]).toEqual([p, expect.not.stringContaining("country")]);
  });
});
