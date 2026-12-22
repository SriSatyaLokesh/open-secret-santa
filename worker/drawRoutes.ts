import { Hono, type Context } from "hono";
import { draw } from "./draw";
import { giftState, isOverdue, LATE_AT, MISSING } from "./gifts";
import { fail, rateLimited } from "./http";
import { CAN_SEE_CARD, COUNTRY, type G } from "./groups";
import { requirePermission } from "./rbac";
import { abortIf } from "./repair";

export const drawRoutes = new Hono<G>();

// Re-runs may not touch anything once a Santa has seen their match (or the group is locked/revealed).
const OPEN = "NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = ?1 AND opened_match_at IS NOT NULL) AND EXISTS (SELECT 1 FROM groups WHERE id = ?1 AND draw_state IN ('open','drawn'))";

drawRoutes.post("/api/groups/:id/draw", requirePermission("draw:run"), async (c) => {
  if (!(await c.env.DRAW_RL.limit({ key: c.var.user.id })).success) return rateLimited(c);
  const [gid, DB] = [c.req.param("id"), c.env.DB];
  const all = <T>(sql: string) => DB.prepare(sql).bind(gid).all<T>().then((r) => r.results);
  const allMembers = await all<{ u: string; c: string; missing: number }>(`SELECT m.user_id u, m.country c, ${MISSING} missing FROM group_members m WHERE m.group_id = ? AND m.sat_out = 0`);
  const playing = allMembers.filter((r) => !r.missing);
  const autoSitOut = allMembers.filter((r) => r.missing).map((r) => r.u);
  if (playing.length < 4) return fail(c, 422, "too_few", "At least 4 people are needed to draw");
  // People are only matched within their own country: one separate draw for each.
  const countries: Record<string, string[]> = {};
  for (const r of playing) (countries[r.c] ??= []).push(r.u);
  const short = Object.keys(countries).filter((k) => countries[k].length < 4).sort();
  if (short.length) return fail(c, 422, "too_few", `People are only matched within their own country, and each country needs at least 4 people. Not enough yet: ${short.map((k) => COUNTRY[k]).join(" and ")}.`);
  const projects: Record<string, string[]> = {};
  for (const r of await all<{ p: string; u: string }>(`SELECT mp.project_id p, mp.user_id u FROM member_projects mp JOIN group_members m ON m.group_id = mp.group_id AND m.user_id = mp.user_id WHERE mp.group_id = ? AND m.sat_out = 0 AND NOT ${MISSING}`))
    (projects[r.p] ??= []).push(r.u);
  const neverPair = (await all<{ a: string; b: string }>("SELECT user_id a, other_id b FROM never_pair WHERE group_id = ?")).map((r): [string, string] => [r.a, r.b]);
  const teams: Record<string, string> = {};
  for (const r of await all<{ u: string; t: string }>(`SELECT user_id u, team t FROM group_members m WHERE m.group_id = ? AND m.sat_out = 0 AND NOT ${MISSING} AND m.team IS NOT NULL`)) teams[r.u] = r.t;
  // Someone's list can outgrow the group when others sit out after it was saved. Same answer as any other impossible draw.
  const pairs: Array<{ santa: string; giftee: string }> = [];
  for (const participants of Object.values(countries)) {
    const inDraw = new Set(participants);
    const own = new Map<string, number>();
    for (const [a, b] of neverPair) if (inDraw.has(a) && inDraw.has(b)) own.set(a, (own.get(a) ?? 0) + 1);
    const tooLong = [...own.values()].some((n) => n > Math.max(1, participants.length - 4));
    const res = tooLong ? ({ ok: false } as const) : draw({ participants, projects, neverPair, teams }, c.var.deps.rng);
    if (!res.ok) return fail(c, 422, "draw_impossible", "No valid draw exists with these never-pair choices");
    pairs.push(...res.pairs);
  }
  const locked = () => fail(c, 409, "group_locked", "The draw is locked; matches have been opened");
  // Someone who left, sat out, changed country or cleared an address or phone since the reads leaves giftee_id NULL, and the NOT NULL constraint rolls the whole draw back.
  // Restricted members stay in the draw: if restricting shrank it, restrict + draw would probe who excluded whom (Remove takes someone out).
  const active = `(SELECT count(*) = 2 AND count(DISTINCT m.country) = 1 FROM group_members m WHERE m.group_id = ?1 AND m.user_id IN (?3, ?4) AND m.sat_out = 0 AND NOT ${MISSING})`;
  let out: D1Result[];
  try {
    out = await DB.batch([
      // Someone admitted, sat out, or changed required details since the reads would get no match or a stale draw: roll back instead.
      abortIf(DB, "(SELECT count(*) FROM group_members WHERE group_id = ?1 AND sat_out = 0) <> ?2", gid, allMembers.length),
      abortIf(DB, `(SELECT count(*) FROM group_members m WHERE m.group_id = ?1 AND m.sat_out = 0 AND NOT ${MISSING}) <> ?2`, gid, playing.length),
      ...(autoSitOut.length ? [DB.prepare(`UPDATE group_members SET sat_out = 1 WHERE group_id = ?1 AND sat_out = 0 AND EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = group_members.group_id AND m.user_id = group_members.user_id AND ${MISSING}) AND ${OPEN}`).bind(gid)] : []),
      DB.prepare(`DELETE FROM claims WHERE item_id IN (SELECT id FROM wishlist_items WHERE group_id = ?1) AND ${OPEN} AND EXISTS (SELECT 1 FROM groups WHERE id = ?1 AND draw_state = 'drawn')`).bind(gid),
      DB.prepare(`DELETE FROM budget_votes WHERE group_id = ?1 AND ${OPEN}`).bind(gid),
      DB.prepare(`DELETE FROM assignments WHERE group_id = ?1 AND ${OPEN}`).bind(gid),
      ...pairs.map((p) => DB.prepare(`INSERT INTO assignments (id, group_id, santa_id, giftee_id) SELECT ?2, ?1, ?3, CASE WHEN ${active} THEN ?4 END WHERE ${OPEN}`).bind(gid, crypto.randomUUID(), p.santa, p.giftee)),
      DB.prepare(`UPDATE group_members SET joined_late = 0 WHERE group_id = ?1 AND joined_late = 1 AND ${OPEN}`).bind(gid),
      DB.prepare(`UPDATE groups SET draw_state = 'drawn', participants_at_draw = ?2, poll_options = NULL, left_since_draw = 0 WHERE id = ?1 AND ${OPEN}`).bind(gid, playing.length),
    ]);
  } catch (e) {
    if (!/NOT NULL constraint failed/.test(String(e))) throw e;
    return fail(c, 409, "conflict", "Something changed in the group while drawing. Draw again.");
  }
  return out[out.length - 1].meta.changes ? c.json({ participants: playing.length }) : locked();
});

// POST: opening records opened_match_at and locks the draw, so it must not be a GET (prefetch, link previews, CSRF).
drawRoutes.post("/api/groups/:id/giftee", async (c) => {
  const [gid, uid, DB] = [c.req.param("id"), c.var.user.id, c.env.DB];
  const g = (await DB.prepare(`SELECT draw_state s, ${LATE_AT} r FROM groups WHERE id = ?`).bind(gid).first<{ s: string; r: string }>())!;
  if (g.s === "open") return fail(c, 409, "not_ready", "The draw has not happened yet");
  // Open and lock first, then read, all in one batch: what is shown is the stored assignment, and a re-run can no longer change it.
  const mine = "EXISTS (SELECT 1 FROM assignments WHERE group_id = ?1 AND santa_id = ?2)";
  const [, , asg, items] = await DB.batch<any>([
    DB.prepare(`UPDATE group_members SET opened_match_at = COALESCE(opened_match_at, ?3) WHERE group_id = ?1 AND user_id = ?2 AND ${mine}`).bind(gid, uid, c.var.deps.now().toISOString()),
    DB.prepare(`UPDATE groups SET draw_state = 'locked' WHERE id = ?1 AND draw_state = 'drawn' AND EXISTS (SELECT 1 FROM assignments WHERE group_id = ?1 AND santa_id = ?2)`).bind(gid, uid),
    DB.prepare("SELECT a.giftee_id id, u.name, a.handed_on_at, a.sent_at, a.hint_on_send, a.received_at, a.received_note, k.about, k.allergies, k.please_no, k.address, k.phone, gm.team, gm.country FROM assignments a JOIN users u ON u.id = a.giftee_id LEFT JOIN member_cards k ON k.group_id = a.group_id AND k.user_id = a.giftee_id LEFT JOIN group_members gm ON gm.group_id = a.group_id AND gm.user_id = a.giftee_id WHERE a.group_id = ?1 AND a.santa_id = ?2").bind(gid, uid),
    DB.prepare("SELECT w.id, w.title, w.link, w.price, w.notes, c.item_id IS NOT NULL claimed, c.santa_id = ?2 buyingByMe FROM wishlist_items w LEFT JOIN claims c ON c.item_id = w.id WHERE w.group_id = ?1 AND w.user_id = (SELECT giftee_id FROM assignments WHERE group_id = ?1 AND santa_id = ?2) ORDER BY w.created_at, w.id").bind(gid, uid),
  ]);
  const a = asg.results[0];
  if (!a) {
    // Drawn and not sitting out, yet no row: whoever they were giving to left the group.
    const m = await DB.prepare("SELECT sat_out FROM group_members WHERE group_id = ? AND user_id = ?").bind(gid, uid).first<{ sat_out: number }>();
    if (m?.sat_out !== 0) return fail(c, 404, "not_found", "You are not in the draw");
    // Once locked, they've seen the news and count as opened. While 'drawn' a re-draw can still fix it, so don't block it.
    await DB.prepare("UPDATE group_members SET opened_match_at = COALESCE(opened_match_at, ?3) WHERE group_id = ?1 AND user_id = ?2 AND EXISTS (SELECT 1 FROM groups WHERE id = ?1 AND draw_state <> 'drawn')").bind(gid, uid, c.var.deps.now().toISOString()).run();
    return c.json({ giftee: null, reason: "giftee_left" });
  }
  return c.json({
    handedOn: !!a.handed_on_at,
    giftee: {
      id: a.id, name: a.name, team: a.team, country: a.country,
      card: { about: a.about ?? "", allergies: a.allergies ?? "", pleaseNo: a.please_no ?? "", address: a.address ?? null, phone: a.phone ?? null },
      wishlist: items.results.map((w: any) => ({ ...w, claimed: !!w.claimed, buyingByMe: !!w.buyingByMe })),
    },
    gift: {
      state: giftState(a), sentAt: a.sent_at, hintOnSend: a.hint_on_send, receivedAt: a.received_at, receivedNote: a.received_note,
      overdue: isOverdue(g.r, a.received_at, c.var.deps.now()),
    },
  });
});

// Only after the Santa opened (which locks the draw): before that, claims would let a Santa probe item ids for their giftee without locking anything.
const myGiftee = (c: Context<G>, itemId: string) =>
  c.env.DB.prepare("SELECT 1 x FROM assignments a JOIN wishlist_items w ON w.user_id = a.giftee_id AND w.group_id = a.group_id JOIN group_members m ON m.group_id = a.group_id AND m.user_id = a.santa_id " +
    "JOIN groups g ON g.id = a.group_id WHERE a.group_id = ? AND a.santa_id = ? AND w.id = ? AND m.opened_match_at IS NOT NULL AND g.draw_state IN ('locked', 'revealed')")
    .bind(c.req.param("id"), c.var.user.id, itemId).first();

const canSeeSharedItem = (c: Context<G>, itemId: string) =>
  c.env.DB.prepare(`SELECT 1 x FROM wishlist_items w JOIN group_members m ON m.group_id = w.group_id AND m.user_id = w.user_id WHERE w.id = ?3 AND ${CAN_SEE_CARD}`)
    .bind(c.req.param("id"), c.var.user.id, itemId).first();

drawRoutes.post("/api/groups/:id/claims", async (c) => {
  const itemId = ((await c.req.json().catch(() => ({}))) as any)?.itemId;
  if (typeof itemId !== "string" || (!(await myGiftee(c, itemId)) && !(await canSeeSharedItem(c, itemId)))) return fail(c, 404, "not_found", "Not found");
  const r = await c.env.DB.prepare("INSERT OR IGNORE INTO claims (item_id, santa_id, created_at) VALUES (?, ?, ?)").bind(itemId, c.var.user.id, c.var.deps.now().toISOString()).run();
  if (r.meta.changes) return c.json({ ok: true }, 201);
  const existing = await c.env.DB.prepare("SELECT santa_id FROM claims WHERE item_id = ?").bind(itemId).first<{ santa_id: string }>();
  return existing?.santa_id === c.var.user.id ? c.json({ ok: true }, 200) : fail(c, 409, "already_claimed", "Someone else is already gifting this");
});

drawRoutes.delete("/api/groups/:id/claims/:itemId", async (c) => {
  await c.env.DB.prepare("DELETE FROM claims WHERE item_id = ? AND santa_id = ? AND item_id IN (SELECT id FROM wishlist_items WHERE group_id = ?)")
    .bind(c.req.param("itemId"), c.var.user.id, c.req.param("id")).run();
  return c.body(null, 204);
});
