import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { api, createUser } from "./helpers";

// Spec §8 sweep: a 7-person drawn group (U0 is admin AND a participant) seeded directly, every GET route called as
// every member and an outsider. Pairs live in "worlds" (cycles over user indexes) so the differential test can
// swap everyone else's pairs while keeping the viewer's own pair fixed.
const at = (iso: string) => ({ now: () => new Date(iso) });
let deps = at("2026-12-01T00:00:00Z"); // each sweep sets its own clock in beforeEach
type U = Awaited<ReturnType<typeof createUser>>;
type D = Awaited<ReturnType<typeof seed>>;
const s = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a);
const mod7 = (x: number) => (x + 7) % 7;
const A = [0, 1, 2, 3, 4, 5, 6]; // world A: Ui is Santa of U(i+1)
/** Same cycle around V (V-1 -> V -> V+1), everyone else's pairs changed. */
const B = (v: number) => { const r = [-1, 0, 1, 2, 3, 4, 5].map((k) => mod7(v + k)); return [...r.slice(0, 3), ...r.slice(3).reverse()]; };
/** Only V's Santa changes (V-2 instead of V-1); V's giftee stays. */
const C = (v: number) => [0, 1, 2, 3, 4, 6, 5].map((k) => mod7(v + k));
const GUESSED = [3, 5]; // giftees with a correct guess (U3 sees own Santa before reveal)

async function seed(remote = false) {
  const u: U[] = [];
  for (let i = 0; i < 7; i++) u.push(await createUser(`U${i}`));
  const sit = await createUser("Sit"); // 8th G1 member: sits out, no assignment
  const out = await createUser("Out"); // outsider to G1; admins G2 but sits out
  const g2u: U[] = [];
  for (let i = 0; i < 4; i++) g2u.push(await createUser(`W${i}`));
  const [gid, g2, code] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID().slice(0, 8).toUpperCase()];
  const [pa, pb] = [crypto.randomUUID(), crypto.randomUUID()];
  // remote: the Task 1 values for a 2026-12-24 exchange and a 2027-01-05 planned reveal
  const group = (id: string, c: string, n: number) =>
    remote
      ? s("INSERT INTO groups (id, name, code, budget_min, budget_max, exchange_date, reveal_at, draw_state, participants_at_draw, created_at, group_type, reveal_date, hints_at, late_at) VALUES (?, 'G', ?, 1, 2, '2026-12-24', '2027-01-19T03:30:00.000Z', 'locked', ?, 'x', 'remote', '2027-01-05', '2026-12-24T03:30:00.000Z', '2026-12-19T03:30:00.000Z')", id, c, n)
      : s("INSERT INTO groups (id, name, code, budget_min, budget_max, exchange_date, reveal_at, draw_state, participants_at_draw, created_at) VALUES (?, 'G', ?, 1, 2, '2026-12-24', '2026-12-24T03:30:00.000Z', 'locked', ?, 'x')", id, c, n);
  const member = (g: string, id: string, role: string, satOut: number, opened: string | null) =>
    s("INSERT INTO group_members (group_id, user_id, role, sat_out, leaderboard_opt_in, opened_match_at, joined_at, country) VALUES (?, ?, ?, ?, 1, ?, 'x', 'IN')", g, id, role, satOut, opened);
  await env.DB.batch([
    group(gid, code, 7), group(g2, `${code}2`, 4),
    ...u.map((x, i) => member(gid, x.id, i ? "member" : "admin", 0, i === 4 ? null : "x")), // U4 hasn't opened
    s("INSERT INTO projects (id, group_id, name) VALUES (?, ?, 'Alpha'), (?, ?, 'Beta')", pa, gid, pb, gid),
    member(gid, sit.id, "member", 1, null),
    s("INSERT INTO member_cards (group_id, user_id, about, address, phone) VALUES (?, ?, ?, ?, ?)", gid, sit.id, `ABOUT-${sit.id}`, `ADDR-${sit.id}`, `PHONE-${sit.id}`),
    s("INSERT INTO wishlist_items (id, group_id, user_id, title, created_at) VALUES (?, ?, ?, ?, 'x')", `${sit.id}-w`, gid, sit.id, `WISH-${sit.id}`),
    s("INSERT INTO never_pair (group_id, user_id, other_id) VALUES (?, ?, ?)", gid, sit.id, u[0].id),
    ...u.flatMap((x, i) => [
      s("INSERT INTO member_projects (group_id, user_id, project_id) VALUES (?, ?, ?)", gid, x.id, i % 2 ? pb : pa),
      s("INSERT INTO member_cards (group_id, user_id, about, address, phone) VALUES (?, ?, ?, ?, ?)", gid, x.id, `ABOUT-${x.id}`, `ADDR-${x.id}`, `PHONE-${x.id}`),
      s("INSERT INTO wishlist_items (id, group_id, user_id, title, created_at) VALUES (?, ?, ?, ?, 'x')", `${x.id}-w`, gid, x.id, `WISH-${x.id}`),
      s("INSERT INTO never_pair (group_id, user_id, other_id) VALUES (?, ?, ?)", gid, x.id, u[mod7(i + 3)].id),
    ]),
    member(g2, out.id, "admin", 1, null),
    ...g2u.map((x) => member(g2, x.id, "member", 0, "x")),
    ...g2u.map((x, i) => s("INSERT INTO assignments (id, group_id, santa_id, giftee_id) VALUES (?, ?, ?, ?)", `${g2}-${x.id}`, g2, g2u[(i + 3) % 4].id, x.id)),
    s("INSERT INTO messages (id, assignment_id, sender_role, kind, body, created_at) VALUES (?, ?, 'santa', 'hint', 'G2 hint', 'x')", `${g2}-m`, `${g2}-${g2u[0].id}`),
  ]);
  const d = { u, sit, out, gid, g2, code, santa: [] as number[] };
  await world(d, A);
  return d;
}

/** Rebuild G1's pairs, claims and threads from a cycle; everything keyed by giftee is identical in every world. */
async function world(d: { u: U[]; gid: string; santa: number[] }, order: number[]) {
  const { u, gid } = d;
  order.forEach((x, k) => (d.santa[order[(k + 1) % 7]] = x));
  const msg = (id: string, aid: string, role: string, kind: string, body: string, gm: string | null = null, ok: number | null = null, reported = 0) =>
    s("INSERT INTO messages (id, assignment_id, sender_role, kind, body, guess_member_id, guess_correct, reported, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'x')", id, aid, role, kind, body, gm, ok, reported);
  await env.DB.batch([
    s("DELETE FROM claims WHERE item_id IN (SELECT id FROM wishlist_items WHERE group_id = ?)", gid),
    s("DELETE FROM messages WHERE assignment_id IN (SELECT id FROM assignments WHERE group_id = ?)", gid),
    s("DELETE FROM assignments WHERE group_id = ?", gid),
    ...u.flatMap((g, i) => {
      const sa = u[d.santa[i]];
      const aid = `${gid}-${g.id}`;
      const wrong = u.find((x) => x !== g && x !== sa)!;
      return [
        s("INSERT INTO assignments (id, group_id, santa_id, giftee_id, sent_at, received_at, backup_needed, guessed_correct_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          aid, gid, sa.id, g.id, i === 2 || i === 3 ? "x" : null, i === 2 ? "x" : null, +[0, 2, 5].includes(i), GUESSED.includes(i) ? "x" : null),
        s("INSERT INTO claims (item_id, santa_id, created_at) VALUES (?, ?, 'x')", `${g.id}-w`, sa.id),
        msg(`${aid}-1`, aid, "santa", "hint", `MSG-${g.id} hint`),
        msg(`${aid}-2`, aid, "giftee", "question", `MSG-${g.id} question`),
        msg(`${aid}-3`, aid, "giftee", "guess", "", wrong.id, 0),
        ...(GUESSED.includes(i) ? [msg(`${aid}-4`, aid, "giftee", "guess", "", sa.id, 1)] : []),
        ...(i === 4 ? [msg(`${aid}-5`, aid, "santa", "hint", `MSG-${g.id} REPORTED-TEXT`, null, null, 1)] : []),
      ];
    }),
  ]);
}

const reveal = (d: D, on: boolean) => s("UPDATE groups SET draw_state = ?, revealed_at = ? WHERE id = ?", on ? "revealed" : "locked", on ? "x" : null, d.gid).run();

const groupPaths = ["", "/members", "/projects", "/me", "/giftee", "/my-gift", "/board", "/my-santa", "/leaderboard", "/thread?as=santa", "/thread?as=giftee", "/admin/reports", "/poll", "/reveal-wall", "/shared-cards"];
const paths = (d: D, gid = d.gid) => ["/api/groups", `/api/join/${d.code}`, ...groupPaths.map((p) => `/api/groups/${gid}${p}`)];
async function collect(user: U, d: D, gid = d.gid) {
  const out: Record<string, { status: number; body: any }> = {};
  for (const p of paths(d, gid)) out[p] = await api(user, p.endsWith("/giftee") ? "POST" : "GET", p, undefined, deps);
  return out;
}
/** Every G1 member and the outsider, before and after reveal, in world A. `c` is the caller's index (7 = outsider, 8 = sitter). */
async function matrix(d: D) {
  const rows: { c: number; revealed: boolean; path: string; status: number; body: any }[] = [];
  for (const revealed of [false, true]) {
    await reveal(d, revealed);
    for (const [c, user] of [...d.u, d.out, d.sit].entries())
      for (const [path, r] of Object.entries(await collect(user, d))) rows.push({ c, revealed, path, ...r });
  }
  return rows;
}
const walk = (v: any, f: (k: string, x: any) => void): void => {
  if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) (f(k, x), walk(x, f));
};
const strings = (v: any): string[] => (typeof v === "string" ? [v] : v && typeof v === "object" ? Object.values(v).flatMap(strings) : []);

// The remote group is swept before hints_at (startsAt set) and on the day after (game on, late window open, not revealed).
describe.each([
  { remote: false, now: "2026-12-01T00:00:00Z" },
  { remote: true, now: "2026-12-01T00:00:00Z" },
  { remote: true, now: "2026-12-25T00:00:00Z" },
])("privacy sweep, remote $remote at $now (spec §8)", ({ remote, now }) => {
  beforeEach(() => { deps = at(now); });

  it("who drew whom: santa/giftee-keyed ids are only the caller's own pair", async () => {
    const d = await seed(remote);
    const ids = new Set([...d.u, d.sit].map((x) => x.id));
    for (const r of await matrix(d)) {
      const allowed = r.c < 7 ? [d.u[mod7(r.c + 1)].id] : [];
      if (r.c < 7 && (r.revealed || GUESSED.includes(r.c))) allowed.push(d.u[d.santa[r.c]].id);
      const seen: string[] = [];
      walk(r.body, (k, x) => /santa|giftee/i.test(k) && seen.push(...strings(x).filter((v) => ids.has(v))));
      for (const id of seen) expect(allowed, `${r.path} as U${r.c}`).toContain(id);
    }
  });

  it("differential: a viewer's responses are identical across worlds differing only in others' pairs", async () => {
    const d = await seed(remote);
    for (const v of [0, 3]) // admin-participant and plain member
      for (const revealed of [false, true]) {
        await reveal(d, revealed);
        // U(v+2)'s giftee changes between the worlds, and they have opened (only U4 hasn't), so their Santa thread shows it.
        const probe = () => api(d.u[mod7(v + 2)], "GET", `/api/groups/${d.gid}/thread?as=santa`, undefined, deps);
        await world(d, A);
        const [a, pa] = [await collect(d.u[v], d), await probe()];
        await world(d, B(v));
        const [b, pb] = [await collect(d.u[v], d), await probe()];
        expect(pb, "worlds really differ for someone else").not.toEqual(pa);
        expect(b, `U${v} revealed=${revealed}`).toEqual(a);
      }
  });

  it("differential: before reveal, an unguessed viewer can't tell who their own Santa is", async () => {
    const d = await seed(remote);
    const probe = () => api(d.u[5], "POST", `/api/groups/${d.gid}/giftee`, undefined, deps); // U5 drew U6 in A, U0 in C(0)
    const a = [await collect(d.u[0], d), await probe()];
    await world(d, C(0));
    const c = [await collect(d.u[0], d), await probe()];
    expect(c[1], "worlds really differ for someone else").not.toEqual(a[1]);
    expect(c[0]).toEqual(a[0]);
  });

  it("address, phone, about and wishlist reach only that member and their Santa", async () => {
    const d = await seed(remote);
    const rows = await matrix(d);
    const owners: [number, U, number][] = [...d.u.map((x, j): [number, U, number] => [j, x, d.santa[j]]), [8, d.sit, -1]];
    for (const r of rows)
      for (const [j, x, santa] of owners)
        for (const tag of ["ADDR", "PHONE", "ABOUT", "WISH"])
          if (JSON.stringify(r.body).includes(`${tag}-${x.id}`)) expect([j, santa], `${tag} of ${x.name}: ${r.path} as caller ${r.c}`).toContain(r.c);
    expect(rows.some((r) => r.c === 0 && r.path.endsWith("/giftee") && JSON.stringify(r.body).includes(`ADDR-${d.u[1].id}`))).toBe(true);
    expect(rows.some((r) => r.c === 0 && r.path.endsWith("/giftee") && JSON.stringify(r.body).includes(`PHONE-${d.u[1].id}`))).toBe(true);
  });

  it("claims: the wishlist owner never sees whether an item is being bought", async () => {
    const d = await seed(remote);
    const rows = await matrix(d);
    for (const r of rows.filter((r) => r.c < 7))
      walk({ r: r.body }, (_, x) => {
        if (x?.id === `${d.u[r.c].id}-w`) expect(Object.keys(x).sort(), `${r.path} as U${r.c}`).toEqual(["id", "link", "notes", "price", "title"]);
      });
    const g = rows.find((r) => r.c === 0 && r.path.endsWith("/giftee"))!;
    expect(g.body.giftee.wishlist[0].buyingByMe).toBe(true); // the Santa does see their own claim
    // Claim vs no claim on the owner's item: nothing the owner can fetch changes.
    for (const [v, x] of d.u.entries()) {
      await world(d, A);
      const santaView = () => api(d.u[d.santa[v]], "POST", `/api/groups/${d.gid}/giftee`, undefined, deps);
      const before = [await collect(x, d), await santaView()];
      await s("DELETE FROM claims WHERE item_id = ?", `${x.id}-w`).run();
      const after = [await collect(x, d), await santaView()];
      expect(after[1], "the claim really went").not.toEqual(before[1]);
      expect(after[0], `owner U${v}`).toEqual(before[0]);
    }
  });

  it("never-pair, sit-out and keep-secret appear only in the owner's /me", async () => {
    const d = await seed(remote);
    await s("UPDATE group_members SET keep_secret = 1 WHERE group_id = ? AND user_id = ?", d.gid, d.u[2].id).run();
    for (const r of await matrix(d)) {
      const found: string[] = [];
      // The board's sittingOut count is the one allowed aggregate.
      walk(r.body, (k) => /never|sit|sat_?out|secret/i.test(k) && !(r.path.endsWith("/board") && k === "sittingOut") && found.push(k));
      if (!r.path.endsWith("/me")) expect(found, `${r.path} as caller ${r.c}`).toEqual([]);
      else if (r.c < 7) expect(r.body).toMatchObject({ neverPair: [d.u[mod7(r.c + 3)].id], sitOut: false, keepSecret: r.c === 2 });
      else if (r.c === 8) expect(r.body).toMatchObject({ neverPair: [d.u[0].id], sitOut: true });
    }
    expect((await api(d.out, "GET", `/api/groups/${d.g2}/me`, undefined, deps)).body.sitOut).toBe(true);
  });

  it("shared cards: only what a member chose, to those it admits; anonymous claims only, never the caller; outsider 404", async () => {
    const d = await seed(remote);
    // U2 (Alpha) shares with project mates, U1 (Beta) with the group; everyone else keeps the default.
    await s("UPDATE group_members SET card_share = 'projects' WHERE group_id = ? AND user_id = ?", d.gid, d.u[2].id).run();
    await s("UPDATE group_members SET card_share = 'group' WHERE group_id = ? AND user_id = ?", d.gid, d.u[1].id).run();
    for (const r of (await matrix(d)).filter((r) => r.path.endsWith("/shared-cards"))) {
      const mate = r.c < 7 && r.c % 2 === 0 && r.c !== 2; // Alpha members other than U2
      const want = [...(r.c < 7 && r.c !== 1 || r.c === 8 ? [d.u[1].id] : []), ...(mate ? [d.u[2].id] : [])].sort();
      if (r.c === 7) { expect(r.status).toBe(404); continue; }
      expect(r.body.map((x: any) => x.id).sort(), `as caller ${r.c}`).toEqual(want);
      const text = JSON.stringify(r.body);
      for (const x of d.u) if (!want.includes(x.id)) expect(text, `as caller ${r.c}`).not.toContain(x.id);
      for (const x of r.body) expect(Object.keys(x.wishlist[0]).sort()).toEqual(["buyingByMe", "claimed", "id", "link", "notes", "price", "title"]);
    }
  });

  it("projects: visible to every member", async () => {
    const d = await seed(remote);
    for (const r of (await matrix(d)).filter((r) => r.c < 7 && r.path.endsWith("/projects")))
      expect(r.body.map((p: any) => p.name)).toEqual(["Alpha", "Beta"]);
  });

  it("threads: only the caller's own pairs; admin sees reported text without author; sat-out admin and cross-group moderation 404", async () => {
    const d = await seed(remote);
    for (const r of await matrix(d)) {
      const own = r.c < 7 ? [d.u[r.c].id, d.u[mod7(r.c + 1)].id] : [];
      if (r.c === 0 && r.path.endsWith("/admin/reports")) own.push(d.u[4].id); // reported text from the U3 -> U4 thread
      for (const m of JSON.stringify(r.body).matchAll(/MSG-([\w-]{36})/g)) expect(own, `${r.path} as U${r.c}`).toContain(m[1]);
      if (r.path.endsWith("/admin/reports") && r.c === 0) {
        expect(r.body).toEqual([{ messageId: expect.any(String), body: `MSG-${d.u[4].id} REPORTED-TEXT`, createdAt: "x" }]);
      }
    }
    // Outsider admins G2 but sat out: no pair of their own anywhere.
    for (const p of ["/giftee", "/my-gift", "/my-santa", "/thread?as=santa", "/thread?as=giftee"])
      expect([p, (await api(d.out, p === "/giftee" ? "POST" : "GET", `/api/groups/${d.g2}${p}`, undefined, deps)).status]).toEqual([p, 404]);
    const g1msg = `${d.gid}-${d.u[2].id}-1`; // U1 -> U2 thread, admin U0 not in it
    const tries: [U, string][] = [
      [d.u[0], `/api/groups/${d.gid}/admin/messages/${d.g2}-m/hide`],
      [d.u[0], `/api/groups/${d.gid}/admin/messages/${d.g2}-m/close-thread`],
      [d.out, `/api/groups/${d.g2}/admin/messages/${g1msg}/hide`],
      [d.out, `/api/groups/${d.g2}/admin/messages/${g1msg}/close-thread`],
      [d.out, `/api/messages/${g1msg}/report`],
      [d.u[0], `/api/messages/${g1msg}/report`],
      [d.u[0], `/api/messages/${d.g2}-m/report`],
    ];
    for (const [who, p] of tries) expect([p, (await api(who, "POST", p, undefined, deps)).status]).toEqual([p, 404]);
  });

  it("board: aggregates plus needsBackup names; needsBackup skips the viewer and received gifts", async () => {
    const d = await seed(remote);
    const b = await api(d.u[0], "GET", `/api/groups/${d.gid}/board`, undefined, at("2026-12-01T00:00:00Z"));
    const name = (i: number) => ({ id: d.u[i].id, name: d.u[i].name });
    // Who has opened is only a count.
    // needsBackup stays empty until the overdue window opens (owner decision 2026-12-08, so a deleted Santa's flag can't be tied to the deletion).
    expect(b.body).toEqual({ joined: 8, sittingOut: 1, opened: 6, notFilled: 0, pendingRequests: 0, sent: 2, received: 1, confirmed: 1, overdue: 0, needsBackup: [], missingDetails: [] });
    const inWindow = await api(d.u[0], "GET", `/api/groups/${d.gid}/board`, undefined, at("2026-12-23T00:00:00Z"));
    expect(inWindow.body.needsBackup).toEqual([name(5)]);
    expect((await api(d.u[3], "GET", `/api/groups/${d.gid}/board`, undefined, at("2026-12-01T00:00:00Z"))).status).toBe(403);
  });

  it("outsider: every group route 404s; group list and join preview give nothing away", async () => {
    const d = await seed(remote);
    const r = await collect(d.out, d);
    for (const p of groupPaths) expect([p, r[`/api/groups/${d.gid}${p}`].status]).toEqual([p, 404]);
    expect(r["/api/groups"].body.map((g: any) => g.id)).toEqual([d.g2]);
    expect(Object.keys(r[`/api/join/${d.code}`].body).sort()).toEqual(["budgetMax", "budgetMin", "drawState", "exchangeDate", "groupType", "member", "memberCount", "name", "openCards", "pending", "revealDate", "revealMode", "theme"]);
    expect(r[`/api/join/${d.code}`].body.member).toBe(false);
  });

  it("join preview: id only for members (sitter included), and only that group's id", async () => {
    const d = await seed(remote);
    for (const r of (await matrix(d)).filter((r) => r.path.startsWith("/api/join/"))) {
      const keys = ["budgetMax", "budgetMin", "drawState", "exchangeDate", "groupType", "member", "memberCount", "name", "openCards", "pending", "revealDate", "revealMode", "theme"];
      if (r.c === 7) expect(Object.keys(r.body).sort(), `as caller ${r.c}`).toEqual(keys);
      else expect([Object.keys(r.body).sort(), r.body.member, r.body.id], `as caller ${r.c}`).toEqual([[...keys.slice(0, 5), "id", ...keys.slice(5)], true, d.gid]);
    }
  });
});
