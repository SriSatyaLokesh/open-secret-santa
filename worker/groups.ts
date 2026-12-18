import { Hono, type Context } from "hono";
import type { AppEnv } from "./env";
import { isOverdue, LATE_AT, MISSING, OPTED_OUT, RESULTS_SHOWN } from "./gifts";
import { fail, rateLimited } from "./http";
import { can, requirePermission } from "./rbac";
import { abortIf, countDeparture, repairStatements } from "./repair";
import { addDays, moments } from "./time";

export type G = { Bindings: AppEnv["Bindings"]; Variables: AppEnv["Variables"] & { role: string } };
export const groups = new Hono<G>();

export const TEAMS = ["Data", "Backend", "Frontend", "DevOps", "Product"];

export const COUNTRY: Record<string, string> = { IN: "India", US: "United States" };
const isCountry = (v: unknown) => v === "IN" || v === "US";

const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CAP = 100;
const newCode = (rng: () => number) => Array.from({ length: 6 }, () => ALPHABET[Math.floor(rng() * ALPHABET.length)]).join("");
export const MAX_RUPEES = 10_000_000;
export const bad = (c: Context, message: string) => fail(c, 400, "invalid_input", message);
export const body = (c: Context): Promise<any> => c.req.json().catch(() => ({})).then((b) => (b && typeof b === "object" ? b : {}));
export const int = (v: unknown, min: number, max = Infinity) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
/** Trimmed string within [min, max] chars, else null. */
const str = (v: unknown, max: number, min = 0) => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length >= min && t.length <= max ? t : null;
};
const validPhone = (v: string) => {
  if (v.length > 30 || !/^[+\d\s().-]+$/.test(v)) return false;
  const digits = v.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 20;
};

type GroupFields = { name: string; budgetMin: number; budgetMax: number; houseRules: string; exchangeDate: string; timezone: string; gameOn: boolean; revealMode: string; theme: string; groupType: string; revealDate: string | null; graceDays: number };

/** Merge `b` over `cur` and validate; returns the fields plus the schedule moments, or an error message. */
function parseGroup(b: any, cur: Partial<GroupFields>, now: Date) {
  const g = { ...cur, ...b } as any;
  const name = str(g.name, 60, 1);
  if (name === null) return "name must be 1-60 characters";
  if (!int(g.budgetMin, 1, MAX_RUPEES) || !int(g.budgetMax, 1, MAX_RUPEES) || g.budgetMin > g.budgetMax) return "budget must be whole rupees from 1 to 10,000,000 with budgetMin <= budgetMax";
  const houseRules = str(g.houseRules, 1000);
  if (houseRules === null) return "houseRules must be at most 1000 characters";
  if (typeof g.gameOn !== "boolean") return "gameOn must be true or false";
  if (!["private", "party", "none"].includes(g.revealMode)) return "revealMode must be private, party or none";
  if (typeof g.theme !== "string" || !["hum", "christmas", "diwali", "winter"].includes(g.theme)) return "theme must be hum, christmas, diwali or winter";
  if (typeof g.timezone !== "string") return "timezone must be a string";
  let today: string;
  try { today = new Intl.DateTimeFormat("en-CA", { timeZone: g.timezone }).format(now); } catch { return "unknown timezone"; }
  if (!["in_person", "remote"].includes(g.groupType)) return "groupType must be in_person or remote";
  const remote = g.groupType === "remote";
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`);
  const real = (d: any) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !isNaN(day(d)) && new Date(day(d)).toISOString().startsWith(d);
  const d = g.exchangeDate;
  const fromToday = (x: string) => (day(x) - day(today)) / 864e5;
  if (!cur.exchangeDate || d !== cur.exchangeDate) {
    if (!real(d) || d <= today) return "exchangeDate must be a real future date (YYYY-MM-DD)";
    if (fromToday(d) > 366) return "exchangeDate must be within a year from today";
  }
  let revealDate = null, graceDays = 14;
  if (remote) {
    if (!real(g.revealDate) || (g.revealDate !== cur.revealDate && g.revealDate <= today)) return "revealDate must be a real future date (YYYY-MM-DD)";
    if (!int(g.graceDays, 1) || g.graceDays > 30) return "graceDays must be a whole number from 1 to 30";
    const after = (day(g.revealDate) - day(d)) / 864e5;
    if (after < 1 || after > 60) return "revealDate must be 1 to 60 days after the exchange date";
    if ((d !== cur.exchangeDate || g.groupType !== cur.groupType) && fromToday(d) < 7) return "exchangeDate must be at least 7 days away for a remote group";
    ({ revealDate, graceDays } = g);
  }
  const m = moments({ groupType: g.groupType, exchangeDate: d, timezone: g.timezone, revealDate, graceDays });
  if (remote && (revealDate !== cur.revealDate || graceDays !== cur.graceDays) && Date.parse(m.revealAt) <= now.getTime()) return "graceDays would reveal the group right away. Use Reveal now instead.";
  return { name, budgetMin: g.budgetMin, budgetMax: g.budgetMax, houseRules, exchangeDate: d, timezone: g.timezone, gameOn: g.gameOn, revealMode: g.revealMode, theme: g.theme, groupType: g.groupType, revealDate, graceDays, ...m };
}

groups.post("/api/groups", async (c) => {
  const now = c.var.deps.now();
  const g = parseGroup(await body(c), { houseRules: "", timezone: "Asia/Kolkata", gameOn: true, revealMode: "private", theme: "hum", groupType: "in_person", graceDays: 14 }, now);
  if (typeof g === "string") return bad(c, g);
  const id = crypto.randomUUID();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode(c.var.deps.rng);
    try {
      // The cap check is part of the insert, so racing creates can't both slip past 20.
      const [made] = await c.env.DB.batch([
        c.env.DB.prepare("INSERT INTO groups (id, name, code, budget_min, budget_max, house_rules, exchange_date, timezone, reveal_at, game_on, reveal_mode, theme, show_guesses, created_at, group_type, reveal_date, grace_days, hints_at, late_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM group_members WHERE user_id = ? AND role = 'admin') < 20")
          .bind(id, g.name, code, g.budgetMin, g.budgetMax, g.houseRules, g.exchangeDate, g.timezone, g.revealAt, +g.gameOn, g.revealMode, g.theme, now.toISOString(), g.groupType, g.revealDate, g.graceDays, g.hintsAt, g.lateAt, c.var.user.id),
        c.env.DB.prepare("INSERT INTO group_members (group_id, user_id, role, joined_at) SELECT id, ?, 'admin', ? FROM groups WHERE id = ?").bind(c.var.user.id, now.toISOString(), id),
      ]);
      if (!made.meta.changes) return fail(c, 409, "limit_reached", "You can be the organiser of up to 20 groups.");
      return c.json({ id, code });
    } catch (e) {
      if (!String(e).includes("UNIQUE")) throw e;
    }
  }
  return fail(c, 500, "code_exhausted", "Could not allocate a join code, try again");
});

groups.get("/api/groups", async (c) => {
  const now = c.var.deps.now().toISOString();
  const { results } = await c.env.DB.prepare(
    "SELECT g.id, g.name, m.role, g.draw_state drawState, g.exchange_date exchangeDate, g.group_type groupType, m.restricted, g.theme, " +
    "(m.restricted = 0 AND (" +
    `(g.draw_state <> 'revealed' AND ${MISSING}) OR ` +
    "(g.draw_state IN ('drawn', 'locked') AND m.sat_out = 0 AND m.opened_match_at IS NULL) OR " +
    "(g.draw_state = 'open' AND g.poll_options IS NOT NULL AND NOT EXISTS (SELECT 1 FROM budget_votes v WHERE v.group_id = g.id AND v.user_id = m.user_id)) OR " +
    `(g.draw_state IN ('drawn', 'locked') AND (EXISTS (SELECT 1 FROM assignments a WHERE a.group_id = g.id AND a.giftee_id = m.user_id AND a.sent_at IS NOT NULL AND a.received_at IS NULL) OR EXISTS (SELECT 1 FROM assignments a WHERE a.group_id = g.id AND a.santa_id = m.user_id AND a.sent_at IS NULL AND ${LATE_AT} <= ?2))) OR ` +
    "(m.role = 'admin' AND g.draw_state <> 'revealed' AND EXISTS (SELECT 1 FROM join_requests r WHERE r.group_id = g.id))" +
    ")) needsAttention " +
    "FROM group_members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ?1 ORDER BY g.created_at",
  ).bind(c.var.user.id, now).all<any>();
  // Restricted groups stay listed (no details), so the group doesn't just vanish.
  return c.json(results.map((r) => ({ ...r, restricted: !!r.restricted, theme: r.restricted ? "hum" : r.theme, needsAttention: !!r.needsAttention })));
});

// -- joining: anyone with the code may ask; only an admin's approval makes them a member ----------

// Per signed-in user, so guessing codes is slow; preview, ask and withdraw share one budget.
groups.use("/api/join/:code", async (c, next) =>
  (await c.env.JOIN_RL.limit({ key: c.var.user.id })).success ? next() : rateLimited(c));

const byCode = (c: Context<G>) =>
  c.env.DB.prepare(`SELECT id, name, budget_min budgetMin, budget_max budgetMax, exchange_date exchangeDate, draw_state drawState, ${LATE_AT} lateAt, group_type groupType, reveal_date revealDate, reveal_mode revealMode, open_cards openCards, theme, (SELECT count(*) FROM group_members WHERE group_id = groups.id) memberCount FROM groups WHERE code = ?`)
    .bind(c.req.param("code")!.toUpperCase()).first<any>();

/** The caller in group `gid`: restricted is null for a non-member. */
const standing = (c: Context<G>, gid: string) =>
  c.env.DB.prepare("SELECT (SELECT restricted FROM group_members WHERE group_id = ?1 AND user_id = ?2) restricted, EXISTS (SELECT 1 FROM join_requests WHERE group_id = ?1 AND user_id = ?2) pending")
    .bind(gid, c.var.user.id).first<{ restricted: number | null; pending: number }>().then((r) => r!);

const noGroup = (c: Context) => fail(c, 404, "not_found", "No group with that code");
const restrictedHere = (c: Context) => fail(c, 403, "restricted", "Your access to this group has been restricted by an admin.");
const groupFull = (c: Context) => fail(c, 409, "group_full", "This group is full");
const revealedLocked = (c: Context) => fail(c, 409, "group_locked", "The draw has happened; this group is closed");

groups.get("/api/join/:code", async (c) => {
  const g = await byCode(c);
  if (!g) return noGroup(c);
  const s = await standing(c, g.id);
  // The group id is only for active members, so they can be sent back to their group.
  return c.json({
    name: g.name, budgetMin: g.budgetMin, budgetMax: g.budgetMax, exchangeDate: g.exchangeDate, memberCount: g.memberCount, drawState: g.drawState, revealMode: g.revealMode, groupType: g.groupType, revealDate: g.revealDate, openCards: !!g.openCards, theme: g.theme,
    member: s.restricted !== null, pending: !!s.pending, ...(s.restricted === 1 && { restricted: true }), ...(s.restricted === 0 && { id: g.id }),
  });
});

groups.post("/api/join/:code", async (c) => {
  const g = await byCode(c);
  if (!g) return noGroup(c);
  const [DB, gid, uid] = [c.env.DB, g.id as string, c.var.user.id];
  const s = await standing(c, gid);
  if (s.restricted === 1) return restrictedHere(c);
  if (s.restricted === 0) return c.json({ id: gid, status: "member" });
  if (g.drawState === "revealed") return revealedLocked(c);
  // Nothing is spliced until an admin approves, and asking says nothing about the draw (which pairs are still open); only the public date can refuse here.
  if (g.drawState !== "open" && isOverdue(g.lateAt, null, c.var.deps.now())) return tooLate(c);
  const { country } = await body(c);
  if (!isCountry(country)) return bad(c, "country must be IN or US");
  const pending = () => c.json({ pending: true, name: g.name }, 202);
  const [, r] = await DB.batch([
    DB.prepare("UPDATE join_requests SET country = ? WHERE group_id = ? AND user_id = ?").bind(country, gid, uid), // asking again changes it
    // Members and waiting requests are each capped, so strangers can't flood a group's queue.
    DB.prepare(
      "INSERT OR IGNORE INTO join_requests (group_id, user_id, requested_at, country) SELECT ?1, ?2, ?3, ?5 WHERE (SELECT count(*) FROM group_members WHERE group_id = ?1) < ?4 " +
      "AND (SELECT count(*) FROM join_requests WHERE group_id = ?1) < ?4 AND NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = ?1 AND user_id = ?2)",
    ).bind(gid, uid, c.var.deps.now().toISOString(), CAP, country),
  ]);
  if (r.meta.changes || s.pending) return pending();
  // Refused: a racing request by this same user won, an admin approved meanwhile, or the group is full.
  const now = await standing(c, gid);
  if (now.restricted === 1) return restrictedHere(c);
  if (now.restricted === 0) return c.json({ id: gid, status: "member" });
  return now.pending ? pending() : groupFull(c);
});

groups.delete("/api/join/:code", async (c) => {
  const g = await byCode(c);
  if (!g) return noGroup(c);
  await c.env.DB.prepare("DELETE FROM join_requests WHERE group_id = ? AND user_id = ?").bind(g.id, c.var.user.id).run();
  return c.json({ ok: true });
});

type Pair = { id: string; s: string; g: string };

const tooLate = (c: Context) => fail(c, 409, "group_locked", "It's too close to the exchange to join.");
/** One answer for every other late refusal, so it never says which reason applied. */
const closedToNew = (c: Context) => fail(c, 409, "group_locked", "This group can't take new people now that matches are being opened.");
/** Holds once 2 people have left since the draw (?1), or fewer than 2 of those drawn in the newcomer's country (?3), besides the approving admin (?2), still have to open. Both are only counts. */
const CLOSED = "((SELECT left_since_draw FROM groups WHERE id = ?1) >= 2 OR (SELECT count(*) FROM group_members WHERE group_id = ?1 AND user_id <> ?2 AND country = ?3 AND joined_late = 0 AND sat_out = 0 AND opened_match_at IS NULL) < 2)";

/**
 * Pairs a late joiner N can go into (spec 5.3): unopened, unsettled, message-free, both ends members in N's country.
 * Restriction is ignored on purpose: if it narrowed the choice, restrict/unrestrict plus approve would let an admin map the pairs.
 */
const splicePairs = (DB: D1Database, gid: string, country: string) =>
  DB.prepare(
    "SELECT a.id, a.santa_id s, a.giftee_id g FROM assignments a JOIN group_members m ON m.group_id = a.group_id AND m.user_id = a.santa_id JOIN group_members gm ON gm.group_id = a.group_id AND gm.user_id = a.giftee_id " +
    "WHERE a.group_id = ? AND m.country = ? AND gm.country = m.country AND m.opened_match_at IS NULL AND a.sent_at IS NULL AND a.received_at IS NULL AND NOT EXISTS (SELECT 1 FROM messages WHERE assignment_id = a.id)",
  ).bind(gid, country).all<Pair>().then((r) => r.results);

/** Admit `uid` into an open group. The membership insert needs the request to still be there, so a withdrawn or declined request can't be approved. */
const admitOpen = (DB: D1Database, gid: string, uid: string, now: Date) => DB.batch([
  DB.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at, country) SELECT id, ?2, 'member', ?3, (SELECT country FROM join_requests WHERE group_id = ?1 AND user_id = ?2) FROM groups WHERE id = ?1 AND draw_state = 'open' " +
    "AND (SELECT count(*) FROM group_members WHERE group_id = ?1) < ?4 AND EXISTS (SELECT 1 FROM join_requests WHERE group_id = ?1 AND user_id = ?2)").bind(gid, uid, now.toISOString(), CAP),
  DB.prepare("DELETE FROM join_requests WHERE group_id = ?1 AND user_id = ?2 AND EXISTS (SELECT 1 FROM group_members WHERE group_id = ?1 AND user_id = ?2)").bind(gid, uid),
]);

/** Admit `uid` after the draw: splice N into a random spliceable pair A->B, giving A->N and N->B. */
async function admitLate(c: Context<G>, gid: string, uid: string, lateAt: string): Promise<Response | null> {
  const [DB, now, admin] = [c.env.DB, c.var.deps.now(), c.var.user.id];
  if (isOverdue(lateAt, null, now)) return tooLate(c);
  const country = (await DB.prepare("SELECT country FROM join_requests WHERE group_id = ? AND user_id = ?").bind(gid, uid).first<{ country: string | null }>())?.country;
  if (!country) return fail(c, 409, "country_missing", "They asked before choosing a country. Ask them to withdraw their request and ask again.");
  const g = (await DB.prepare(`SELECT ${CLOSED} closed, (SELECT count(*) FROM group_members WHERE group_id = ?1) n`).bind(gid, admin, country).first<{ closed: number; n: number }>())!;
  if (g.closed) return closedToNew(c);
  if (g.n >= CAP) return groupFull(c); // before looking for a pair, so a full group's answer doesn't depend on there being one
  const pairs = await splicePairs(DB, gid, country);
  if (!pairs.length) return closedToNew(c);
  const p = pairs[Math.floor(c.var.deps.rng() * pairs.length)];
  const s = (sql: string, ...a: unknown[]) => DB.prepare(sql).bind(...a);
  const isMember = "EXISTS (SELECT 1 FROM group_members WHERE group_id = ?2 AND user_id = ?1)";
  // If the membership insert is refused (cap, state, request gone) everything else no-ops. If A->B changed since the read, or A or B left,
  // giftee_id is NULL and the NOT NULL constraint rolls the whole batch back. UNIQUE (group_id, santa_id) / UNIQUE (group_id, giftee_id)
  // also refuse a racing leave's hand-on and this splice both taking the same Santa or giftee.
  const intact = "CASE WHEN NOT EXISTS (SELECT 1 FROM assignments WHERE id = ?3) AND (SELECT count(*) FROM group_members WHERE group_id = ?2 AND user_id IN (?4, ?5) AND sat_out = 0 AND country = ?7) = 2 THEN";
  try {
    await DB.batch([
      abortIf(DB, isMember, uid, gid), // already a member (a racing approval): splicing them again would break their pairs
      abortIf(DB, CLOSED, gid, admin, country),
      abortIf(DB, "EXISTS (SELECT 1 FROM join_requests WHERE group_id = ? AND user_id = ? AND country IS NOT ?)", gid, uid, country), // asked again for another country meanwhile
      s("INSERT OR IGNORE INTO group_members (group_id, user_id, role, joined_at, joined_late, country) SELECT id, ?1, 'member', ?3, 1, ?5 FROM groups WHERE id = ?2 AND draw_state IN ('drawn', 'locked') " +
        "AND (SELECT count(*) FROM group_members WHERE group_id = ?2) < ?4 AND EXISTS (SELECT 1 FROM join_requests WHERE group_id = ?2 AND user_id = ?1)", uid, gid, now.toISOString(), CAP, country),
      s(`DELETE FROM assignments WHERE id = ?3 AND santa_id = ?4 AND giftee_id = ?5 AND sent_at IS NULL AND received_at IS NULL AND NOT EXISTS (SELECT 1 FROM messages WHERE assignment_id = ?3) ` +
        `AND EXISTS (SELECT 1 FROM group_members WHERE group_id = ?2 AND user_id = ?4 AND opened_match_at IS NULL) AND ${isMember}`, uid, gid, p.id, p.s, p.g),
      s(`INSERT INTO assignments (id, group_id, santa_id, giftee_id) SELECT ?6, ?2, ?4, ${intact} ?1 END WHERE ${isMember}`, uid, gid, p.id, p.s, p.g, crypto.randomUUID(), country),
      s(`INSERT INTO assignments (id, group_id, santa_id, giftee_id) SELECT ?6, ?2, ?1, ${intact} ?5 END WHERE ${isMember}`, uid, gid, p.id, p.s, p.g, crypto.randomUUID(), country),
      s(`DELETE FROM join_requests WHERE group_id = ?2 AND user_id = ?1 AND ${isMember}`, uid, gid),
    ]);
  } catch (e) {
    if (!/(NOT NULL|UNIQUE) constraint failed/.test(String(e))) throw e;
    return fail(c, 409, "conflict", "Something changed in the group. Try approving again.");
  }
  return null;
}

// -- everything below needs active membership of :id; index.ts registers rbac.requireGroupAccess --

groups.get("/api/groups/:id", async (c) => {
  const g = await c.env.DB.prepare(
    `SELECT id, name, code, budget_min budgetMin, budget_max budgetMax, house_rules houseRules, exchange_date exchangeDate, timezone, reveal_at revealAt, game_on gameOn, reveal_mode revealMode, theme, draw_state drawState, participants_at_draw p, show_guesses sg, open_cards openCards, cards_opened_at cardsOpenedAt, group_type groupType, reveal_date revealDate, grace_days graceDays, hints_at hintsAt, ${LATE_AT} lateAt, (SELECT count(*) FROM group_members WHERE group_id = groups.id) memberCount, ` +
    // Only a count before the reveal (the wall carries the results after), never which giftees; opted-out solvers don't count.
    `CASE WHEN ${RESULTS_SHOWN} AND draw_state <> 'revealed' THEN (SELECT count(guessed_correct_at) FROM assignments a WHERE group_id = groups.id AND NOT ${OPTED_OUT}) END gf,`
    // People who joined after the draw can't guess, so they aren't in the total.
    + " (SELECT count(*) FROM assignments a WHERE group_id = groups.id AND NOT EXISTS (SELECT 1 FROM group_members WHERE group_id = a.group_id AND user_id = a.giftee_id AND joined_late = 1)) gt FROM groups WHERE id = ?",
  ).bind(c.req.param("id")).first<any>();
  const { p, gameOn, openCards, sg, gf, gt, ...rest } = g;
  return c.json({ ...rest, gameOn: !!gameOn, openCards: !!openCards, showGuesses: !!sg, guessed: gf == null ? null : { found: gf, total: gt }, role: c.var.role, certificate: p == null ? null : { participants: p } });
});

groups.patch("/api/groups/:id", requirePermission("group:update"), async (c) => {
  const cur = await c.env.DB.prepare("SELECT name, budget_min budgetMin, budget_max budgetMax, house_rules houseRules, exchange_date exchangeDate, timezone, game_on gameOn, reveal_mode revealMode, theme, draw_state drawState, group_type groupType, reveal_date revealDate, grace_days graceDays FROM groups WHERE id = ?")
    .bind(c.req.param("id")).first<any>();
  const b = await body(c);
  const g = parseGroup(b, { ...cur, gameOn: !!cur.gameOn }, c.var.deps.now());
  if (typeof g === "string") return bad(c, g);
  if (b.openCards !== undefined && typeof b.openCards !== "boolean") return bad(c, "openCards must be true or false");
  // party -> private only reduces exposure, so it stays allowed.
  const modeLocked = g.revealMode !== cur.revealMode && !(cur.revealMode === "party" && g.revealMode === "private");
  if (cur.drawState !== "open" && modeLocked) return fail(c, 409, "group_locked", "The reveal mode can't change after names are drawn");
  // Moving the exchange date, type or zone after the draw would let the admin dodge the late window's name guard (late_at never moves once drawn).
  // The locks are in the WHERE, so a racing draw or reveal can't be overwritten. The reveal itself may move until it happens.
  // The schedule is also compare-and-set against what was read, so a save that changes none of it can't write back a stale copy over another admin's.
  const moved = g.groupType !== cur.groupType || g.exchangeDate !== cur.exchangeDate || g.timezone !== cur.timezone;
  const reMoved = g.revealDate !== cur.revealDate || g.graceDays !== cur.graceDays;
  const openCards = b.openCards === undefined ? null : +b.openCards;
  const r = await c.env.DB.prepare("UPDATE groups SET name = ?, budget_min = ?, budget_max = ?, house_rules = ?, exchange_date = ?, timezone = ?, reveal_at = ?, game_on = ?, reveal_mode = ?, theme = ?, group_type = ?, reveal_date = ?, grace_days = ?, hints_at = ?, late_at = ?, cards_opened_at = CASE WHEN ? = 1 AND open_cards = 0 THEN ? ELSE cards_opened_at END, open_cards = COALESCE(?, open_cards) " + // written only when sent, so another save can't reopen cards an admin just closed
    `WHERE id = ? AND (? = 0 OR draw_state = 'open') AND (? = 0 OR draw_state <> 'revealed') AND (? = 0 OR draw_state = 'open') ` +
    "AND group_type = ? AND exchange_date = ? AND timezone = ? AND reveal_date IS ? AND grace_days = ?")
    .bind(g.name, g.budgetMin, g.budgetMax, g.houseRules, g.exchangeDate, g.timezone, g.revealAt, +g.gameOn, g.revealMode, g.theme, g.groupType, g.revealDate, g.graceDays, g.hintsAt, g.lateAt, openCards, c.var.deps.now().toISOString(), openCards, c.req.param("id"), +moved, +reMoved, +modeLocked, cur.groupType, cur.exchangeDate, cur.timezone, cur.revealDate, cur.graceDays).run();
  if (!r.meta.changes) {
    const now = (await c.env.DB.prepare("SELECT draw_state FROM groups WHERE id = ?").bind(c.req.param("id")).first<{ draw_state: string }>())?.draw_state;
    if (!now) return fail(c, 404, "not_found", "Not found");
    if (moved && now !== "open") return fail(c, 409, "group_locked", "The type, exchange date and time zone can't change after names are drawn");
    if (reMoved && now === "revealed") return fail(c, 409, "group_locked", "The reveal has already happened");
    if (modeLocked && now !== "open") return fail(c, 409, "group_locked", "The reveal mode can't change after names are drawn");
    return fail(c, 409, "conflict", "Someone else changed these settings. Reload and try again.");
  }
  return c.json({ ok: true });
});

// Names and roles: who organises a group isn't secret, and the never-pair and guess pickers need nothing more. Only admins see who is restricted.
groups.get("/api/groups/:id/members", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT u.id, u.name, m.role, m.restricted FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY u.name").bind(c.req.param("id")).all<any>();
  const admin = can(c.var.role, "group:manage_members");
  return c.json(results.map(({ restricted, ...r }) => (admin ? { ...r, restricted: !!restricted } : r)));
});

// Admin changes are single guarded statements, so racing requests can't exceed 3 admins or remove the last one.
groups.post("/api/groups/:id/admins", requirePermission("group:manage_admins"), async (c) => {
  const target = (await body(c)).userId;
  const gid = c.req.param("id");
  if (typeof target !== "string") return bad(c, "userId is required");
  const m = await c.env.DB.prepare("SELECT role, restricted FROM group_members WHERE group_id = ? AND user_id = ?").bind(gid, target).first<{ role: string; restricted: number }>();
  if (!m) return fail(c, 404, "not_found", "Not found");
  if (m.role === "admin") return c.json({ ok: true });
  const restrictedMember = () => fail(c, 409, "restricted_member", "Unrestrict this member before making them an admin.");
  if (m.restricted) return restrictedMember();
  const r = await c.env.DB.prepare(
    "UPDATE group_members SET role = 'admin' WHERE group_id = ?1 AND user_id = ?2 AND role = 'member' AND restricted = 0 AND (SELECT count(*) FROM group_members WHERE group_id = ?1 AND role = 'admin') < 3 AND (SELECT count(*) FROM group_members WHERE user_id = ?2 AND role = 'admin') < 20",
  ).bind(gid, target).run();
  if (r.meta.changes) return c.json({ ok: true });
  const [n, theirs] = await Promise.all([
    c.env.DB.prepare("SELECT count(*) n FROM group_members WHERE group_id = ? AND role = 'admin'").bind(gid).first<{ n: number }>(),
    c.env.DB.prepare("SELECT count(*) n FROM group_members WHERE user_id = ? AND role = 'admin'").bind(target).first<{ n: number }>(),
  ]);
  if (n!.n >= 3) return fail(c, 409, "limit_reached", "A group can have up to 3 admins.");
  if (theirs!.n >= 20) return fail(c, 409, "limit_reached", "They're already organising 20 groups.");
  const now = await c.env.DB.prepare("SELECT role, restricted FROM group_members WHERE group_id = ? AND user_id = ?").bind(gid, target).first<{ role: string; restricted: number }>();
  if (!now) return fail(c, 404, "not_found", "Not found");
  return now.role === "admin" ? c.json({ ok: true }) : restrictedMember(); // a racing request made them admin, or restricted them
});

groups.delete("/api/groups/:id/admins/me", requirePermission("group:manage_admins"), async (c) => {
  const r = await c.env.DB.prepare(
    "UPDATE group_members SET role = 'member' WHERE group_id = ?1 AND user_id = ?2 AND role = 'admin' AND (SELECT count(*) FROM group_members WHERE group_id = ?1 AND role = 'admin') > 1",
  ).bind(c.req.param("id"), c.var.user.id).run();
  return r.meta.changes ? c.json({ ok: true }) : fail(c, 409, "last_admin", "Make someone else an admin before you step down.");
});

/**
 * Takes `uid` out of group `gid` in one batch, repairing the draw (spec 5.2). The membership delete goes before the repair and only happens if `guard` holds;
 * if it doesn't, abortIf rolls the whole batch back. Returns false when the batch was refused or something changed meanwhile.
 */
async function removeMember(c: Context<G>, gid: string, uid: string, guard: string): Promise<boolean> {
  const DB = c.env.DB;
  try {
    await DB.batch([
      countDeparture(DB, uid, gid),
      DB.prepare(`DELETE FROM group_members WHERE group_id = ?1 AND user_id = ?2 AND ${guard}`).bind(gid, uid),
      abortIf(DB, "EXISTS (SELECT 1 FROM group_members WHERE group_id = ?1 AND user_id = ?2)", gid, uid),
      ...(await repairStatements(DB, gid, uid, c.var.deps.now())),
      // Others' never-pair rows naming them and their claims on others' wishlists aren't tied to their membership, so they go explicitly.
      DB.prepare("DELETE FROM never_pair WHERE group_id = ? AND other_id = ?").bind(gid, uid),
      DB.prepare("DELETE FROM claims WHERE santa_id = ? AND item_id IN (SELECT id FROM wishlist_items WHERE group_id = ?)").bind(uid, gid),
    ]);
    return true;
  } catch (e) {
    if (!/(NOT NULL|UNIQUE) constraint failed/.test(String(e))) throw e;
    return false;
  }
}
const roleOf = (c: Context<G>, gid: string, uid: string) =>
  c.env.DB.prepare("SELECT role FROM group_members WHERE group_id = ? AND user_id = ?").bind(gid, uid).first<{ role: string }>();
const changed = (c: Context) => fail(c, 409, "conflict", "Something changed in the group. Try again.");

groups.delete("/api/groups/:id/members/me", async (c) => {
  const [gid, uid, DB] = [c.req.param("id"), c.var.user.id, c.env.DB];
  // The last one out deletes the group; the count is in the statement, so someone admitted meanwhile isn't deleted with it.
  if (await DB.prepare("DELETE FROM groups WHERE id = ?1 AND (SELECT count(*) FROM group_members WHERE group_id = ?1) = 1 RETURNING id").bind(gid).first()) return c.json({ ok: true });
  const lastAdmin = () => fail(c, 409, "last_admin", "Make someone else an admin before you leave.");
  if (c.var.role === "admin" && (await DB.prepare("SELECT count(*) n FROM group_members WHERE group_id = ? AND role = 'admin'").bind(gid).first<{ n: number }>())!.n === 1) return lastAdmin();
  // The admin count is in the guard too, so two admins leaving at once can't both go.
  if (await removeMember(c, gid, uid, "(role <> 'admin' OR (SELECT count(*) FROM group_members WHERE group_id = ?1 AND role = 'admin') > 1)")) return c.json({ ok: true });
  return (await roleOf(c, gid, uid))?.role === "admin" ? lastAdmin() : changed(c);
});

// Admin view: name, role, join date, card progress. Who has opened is only a count, on the board.
groups.get("/api/groups/:id/admin/members", requirePermission("group:manage_members"), async (c) => {
  const [gid, DB] = [c.req.param("id"), c.env.DB];
  const { results } = await DB.prepare(
    `SELECT u.id, u.name, m.role, m.restricted, m.joined_at joinedAt,
       EXISTS (SELECT 1 FROM member_projects p WHERE p.group_id = m.group_id AND p.user_id = m.user_id)
       + EXISTS (SELECT 1 FROM wishlist_items w WHERE w.group_id = m.group_id AND w.user_id = m.user_id)
       + EXISTS (SELECT 1 FROM member_cards k WHERE k.group_id = m.group_id AND k.user_id = m.user_id AND (k.about <> '' OR k.allergies <> '' OR k.please_no <> ''))
       + (NOT ${MISSING})
       + (m.team IS NOT NULL) cardParts
     FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY u.name`,
  ).bind(gid).all<any>();
  return c.json(results.map((r) => ({ ...r, restricted: !!r.restricted })));
});

// Same clean-up and draw repair as leaving; nothing about pairs comes back to the admin.
groups.delete("/api/groups/:id/members/:userId", requirePermission("group:manage_members"), async (c) => {
  const [gid, target] = [c.req.param("id"), c.req.param("userId")];
  if (target === c.var.user.id) return bad(c, "Use Leave group to leave.");
  const isAdmin = () => fail(c, 409, "is_admin", "Admins can't be removed. They can step down first.");
  const m = await roleOf(c, gid, target);
  if (!m) return fail(c, 404, "not_found", "Not found");
  if (m.role === "admin") return isAdmin();
  if (await removeMember(c, gid, target, "role = 'member'")) return c.json({ ok: true });
  const now = await roleOf(c, gid, target);
  return !now ? fail(c, 404, "not_found", "Not found") : now.role === "admin" ? isAdmin() : changed(c);
});

// Pending requests, for admins only. The Google-verified email lets an admin tell two people of the same name apart before letting one in.
groups.get("/api/groups/:id/join-requests", requirePermission("group:manage_members"), async (c) => {
  const { results } = await c.env.DB.prepare("SELECT u.id userId, u.name, u.email, r.requested_at requestedAt FROM join_requests r JOIN users u ON u.id = r.user_id WHERE r.group_id = ? ORDER BY r.requested_at, u.name")
    .bind(c.req.param("id")).all();
  return c.json(results);
});

// Approving never returns pair data: where a late joiner was spliced in stays secret, from admins too.
groups.post("/api/groups/:id/join-requests/:userId/approve", requirePermission("group:manage_members"), async (c) => {
  const [gid, uid, DB] = [c.req.param("id"), c.req.param("userId"), c.env.DB];
  const g = (await DB.prepare(`SELECT draw_state s, ${LATE_AT} r, EXISTS (SELECT 1 FROM join_requests WHERE group_id = ?1 AND user_id = ?2) asked, EXISTS (SELECT 1 FROM group_members WHERE group_id = ?1 AND user_id = ?2) m FROM groups WHERE id = ?1`)
    .bind(gid, uid).first<{ s: string; r: string; asked: number; m: number }>())!;
  if (!g.asked) return fail(c, 404, "not_found", "Not found");
  if (g.m) { // a stale request from someone already in: drop it, never splice them again
    await DB.prepare("DELETE FROM join_requests WHERE group_id = ? AND user_id = ?").bind(gid, uid).run();
    return c.json({ ok: true });
  }
  if (g.s === "revealed") return revealedLocked(c);
  if (g.s === "open") await admitOpen(DB, gid, uid, c.var.deps.now());
  else {
    const refused = await admitLate(c, gid, uid, g.r);
    if (refused) return refused;
  }
  const now = (await DB.prepare("SELECT draw_state s, EXISTS (SELECT 1 FROM group_members WHERE group_id = ?1 AND user_id = ?2) m, EXISTS (SELECT 1 FROM join_requests WHERE group_id = ?1 AND user_id = ?2) asked FROM groups WHERE id = ?1")
    .bind(gid, uid).first<{ s: string; m: number; asked: number }>())!;
  if (now.m) return c.json({ ok: true });
  if (!now.asked) return fail(c, 404, "not_found", "Not found"); // withdrawn or declined meanwhile
  return now.s === g.s ? groupFull(c) : fail(c, 409, "conflict", "Something changed in the group. Try approving again.");
});

groups.post("/api/groups/:id/join-requests/:userId/decline", requirePermission("group:manage_members"), async (c) => {
  const r = await c.env.DB.prepare("DELETE FROM join_requests WHERE group_id = ? AND user_id = ?").bind(c.req.param("id"), c.req.param("userId")).run();
  return r.meta.changes ? c.json({ ok: true }) : fail(c, 404, "not_found", "Not found");
});

// A leaked code stops working at once. Waiting requests stay, so colleagues who already asked aren't dropped; admins decline the rest.
groups.post("/api/groups/:id/code/rotate", requirePermission("group:manage_members"), async (c) => {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode(c.var.deps.rng);
    try {
      await c.env.DB.prepare("UPDATE groups SET code = ? WHERE id = ?").bind(code, c.req.param("id")).run();
      return c.json({ code });
    } catch (e) {
      if (!String(e).includes("UNIQUE")) throw e;
    }
  }
  return fail(c, 500, "code_exhausted", "Could not allocate a join code, try again");
});

// Restrict blocks every group read and action; assignments stay as they are (Remove is what repairs the draw).
const setRestricted = (on: boolean) => async (c: Context<G>) => {
  const [gid, target, DB] = [c.req.param("id"), c.req.param("userId"), c.env.DB];
  if (target === c.var.user.id) return bad(c, "You can't restrict yourself.");
  // Admins can't be restricted (they step down first), so co-admins can't lock each other out.
  const r = await DB.prepare("UPDATE group_members SET restricted = ?3 WHERE group_id = ?1 AND user_id = ?2 AND role = 'member'").bind(gid, target, +on).run();
  if (r.meta.changes) return c.json({ ok: true });
  const m = await DB.prepare("SELECT 1 x FROM group_members WHERE group_id = ? AND user_id = ?").bind(gid, target).first();
  return m ? fail(c, 409, "is_admin", "Admins can't be restricted. They can step down first.") : fail(c, 404, "not_found", "Not found");
};
groups.post("/api/groups/:id/members/:userId/restrict", requirePermission("group:manage_members"), setRestricted(true));
groups.post("/api/groups/:id/members/:userId/unrestrict", requirePermission("group:manage_members"), setRestricted(false));

groups.get("/api/groups/:id/projects", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, name FROM projects WHERE group_id = ? ORDER BY lower(name)").bind(c.req.param("id")).all();
  return c.json(results);
});

groups.post("/api/groups/:id/projects", async (c) => {
  const name = str((await body(c)).name, 60, 1);
  if (name === null) return bad(c, "name must be 1-60 characters");
  const gid = c.req.param("id");
  // One statement so racing adds cannot pass the cap; an existing name is ignored and returned below.
  // Also at most 10 new names per member, so one person cannot fill the group's 50.
  await c.env.DB.prepare("INSERT OR IGNORE INTO projects (id, group_id, name, added_by) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT count(*) FROM projects WHERE group_id = ?2) < 50 AND (SELECT count(*) FROM projects WHERE group_id = ?2 AND added_by = ?4) < 10").bind(crypto.randomUUID(), gid, name, c.var.user.id).run();
  const p = await c.env.DB.prepare("SELECT id, name FROM projects WHERE group_id = ? AND lower(name) = lower(?)").bind(gid, name).first();
  return p ? c.json(p) : fail(c, 409, "limit_reached", "This group already has 50 projects, or you have added your 10.");
});

// -- my card, projects, wishlist and preferences ---------------------------

groups.get("/api/groups/:id/me", async (c) => {
  const [gid, uid] = [c.req.param("id"), c.var.user.id];
  const q = (sql: string) => c.env.DB.prepare(sql).bind(gid, uid);
  const [m, p, card, w, n, t] = await c.env.DB.batch<any>([
    q("SELECT sat_out, game_opt_out, leaderboard_opt_in, keep_secret, card_share, team, country FROM group_members WHERE group_id = ? AND user_id = ?"),
    q("SELECT project_id FROM member_projects WHERE group_id = ? AND user_id = ?"),
    q("SELECT about, allergies, please_no, address, phone FROM member_cards WHERE group_id = ? AND user_id = ?"),
    q("SELECT id, title, link, price, notes FROM wishlist_items WHERE group_id = ? AND user_id = ? ORDER BY created_at, id"),
    q("SELECT other_id FROM never_pair WHERE group_id = ? AND user_id = ?"),
    c.env.DB.prepare("SELECT DISTINCT team FROM group_members WHERE group_id = ? AND team IS NOT NULL").bind(gid),
  ]);
  const teams = new Map(TEAMS.map((x) => [x.toLowerCase(), x]));
  for (const r of t.results) if (!teams.has(r.team.toLowerCase())) teams.set(r.team.toLowerCase(), r.team);
  const k = card.results[0];
  return c.json({
    projects: p.results.map((r: any) => r.project_id),
    card: { about: k?.about ?? "", allergies: k?.allergies ?? "", pleaseNo: k?.please_no ?? "", address: k?.address ?? "", phone: k?.phone ?? "" },
    wishlist: w.results,
    neverPair: n.results.map((r: any) => r.other_id),
    sitOut: !!m.results[0].sat_out, gameOptOut: !!m.results[0].game_opt_out, leaderboardOptIn: !!m.results[0].leaderboard_opt_in, keepSecret: !!m.results[0].keep_secret, cardShare: m.results[0].card_share,
    country: m.results[0].country, team: m.results[0].team, teams: [...teams.values()].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())),
  });
});

groups.put("/api/groups/:id/me", async (c) => {
  const [gid, uid, DB] = [c.req.param("id"), c.var.user.id, c.env.DB];
  const b = await body(c);
  for (const k of ["sitOut", "gameOptOut", "leaderboardOptIn", "keepSecret"]) if (k in b && typeof b[k] !== "boolean") return bad(c, `${k} must be true or false`);
  if ("cardShare" in b && !["santa", "projects", "group"].includes(b.cardShare)) return bad(c, "cardShare must be santa, projects or group");
  if ("country" in b && !isCountry(b.country)) return bad(c, "country must be IN or US");
  const country: string | null = b.country ?? null;
  const ids = async (key: string, sql: string, self = false) => {
    if (!(key in b)) return null;
    const have = new Set((await DB.prepare(sql).bind(gid).all<{ id: string }>()).results.map((r) => r.id));
    const want = b[key];
    return Array.isArray(want) && want.every((x) => typeof x === "string" && have.has(x) && !(self && x === uid)) ? [...new Set<string>(want)] : false;
  };
  const projects = await ids("projects", "SELECT id FROM projects WHERE group_id = ?");
  const never = await ids("neverPair", "SELECT user_id id FROM group_members WHERE group_id = ?", true);
  if (projects === false) return bad(c, "projects must be ids of projects in this group");
  if (never === false) return bad(c, "neverPair must be ids of other members of this group");
  const sameSet = (a: Set<string>, b: string[]) => a.size === b.length && b.every((x) => a.has(x));
  const curIds = async (sql: string) => new Set((await DB.prepare(sql).bind(gid, uid).all<{ id: string }>()).results.map((r) => r.id));
  const curProjects = projects ? await curIds("SELECT project_id id FROM member_projects WHERE group_id = ? AND user_id = ?") : null;
  const curNever = never ? await curIds("SELECT other_id id FROM never_pair WHERE group_id = ? AND user_id = ?") : null;
  if (never) {
    // A third of the people who play in the member's own country (or haven't set one yet), as in the draw. A longer list saved before someone sat out may stay (the draw refuses it), but can't gain a name.
    const others = (await DB.prepare("SELECT count(*) n FROM group_members WHERE group_id = ?1 AND user_id <> ?2 AND sat_out = 0 AND (country IS NULL OR country = coalesce(?3, (SELECT country FROM group_members WHERE group_id = ?1 AND user_id = ?2), country))").bind(gid, uid, country).first<{ n: number }>())!.n;
    const max = Math.min(5, Math.floor((others + 1) / 3));
    if (never.length > max && !never.every((x) => curNever!.has(x))) return bad(c, `You can choose at most ${max} people to never be paired with in this group`);
  }
  const writeProjects = projects && !sameSet(curProjects!, projects) ? projects : null;
  const writeNever = never && !sameSet(curNever!, never) ? never : null;
  let team: string | null = null; // spelling: the starters first, then other members', else as typed
  if ("team" in b && b.team !== null) {
    const typed = str(b.team, 60, 1);
    if (typed === null) return bad(c, "team must be 1-60 characters, or null for none");
    const others = (await DB.prepare("SELECT DISTINCT team FROM group_members WHERE group_id = ? AND user_id <> ? AND team IS NOT NULL ORDER BY team").bind(gid, uid).all<{ team: string }>()).results.map((r) => r.team);
    team = [...TEAMS, ...others].find((x) => x.toLowerCase() === typed.toLowerCase()) ?? typed;
  }
  const card: Record<string, string | null> = { about: null, allergies: null, please_no: null, address: null, phone: null };
  if ("card" in b) {
    const given = b.card && typeof b.card === "object" ? b.card : {};
    for (const [col, key] of [["about", "about"], ["allergies", "allergies"], ["please_no", "pleaseNo"], ["address", "address"]]) {
      if (!(key in given)) continue;
      const v = str(given[key], 1000);
      if (v === null) return bad(c, `${key} must be text of at most 1000 characters`);
      card[col] = v;
    }
    if ("phone" in given) {
      const v = str(given.phone, 30);
      if (v === null || (v !== "" && !validPhone(v))) return bad(c, "phone must be a valid phone number (7-20 digits)");
      card.phone = v;
    }
  }
  const s = (sql: string, ...a: unknown[]) => DB.prepare(sql).bind(...a);
  const purgeGuard = card.address !== null || card.phone !== null;
  // Checked inside the batch, so a draw or reveal landing after the reads rolls the whole write back.
  const locked = [
    ...("projects" in b || "neverPair" in b || "sitOut" in b || "team" in b ? ["draw_state <> 'open'"] : []),
    ...("keepSecret" in b ? ["draw_state = 'revealed'"] : []),
    ...(purgeGuard ? ["revealed_at <= ?2"] : []), // the cron purges addresses and phone numbers 30 days after the reveal; they mustn't come back
  ];
  // In a remote group, whoever is in the draw keeps an address and phone until the reveal.
  const NEEDS_DELIVERY = "EXISTS (SELECT 1 FROM group_members m JOIN groups g ON g.id = m.group_id WHERE m.group_id = ?1 AND m.user_id = ?2 AND coalesce(?3, m.sat_out) = 0 AND g.group_type = 'remote' AND g.draw_state <> 'revealed')";
  const satOut = "sitOut" in b ? +b.sitOut : null;
  const purgedBefore = new Date(c.var.deps.now().getTime() - 30 * 864e5).toISOString();
  try {
    await DB.batch([
      ...(locked.length ? [abortIf(DB, `EXISTS (SELECT 1 FROM groups WHERE id = ?1 AND (${locked.join(" OR ")}))`, gid, ...(purgeGuard ? [purgedBefore] : []))] : []),
      ...(card.address === "" || card.phone === "" ? [abortIf(DB, NEEDS_DELIVERY, gid, uid, satOut)] : []),
      // From the draw on, a country can be added but not changed.
      ...(country ? [abortIf(DB, "EXISTS (SELECT 1 FROM group_members m JOIN groups g ON g.id = m.group_id WHERE m.group_id = ? AND m.user_id = ? AND m.country <> ? AND g.draw_state <> 'open')", gid, uid, country)] : []),
      s("UPDATE group_members SET country = COALESCE(?, country), sat_out = COALESCE(?, sat_out), game_opt_out = COALESCE(?, game_opt_out), leaderboard_opt_in = COALESCE(?, leaderboard_opt_in), keep_secret = COALESCE(?, keep_secret), card_share = COALESCE(?, card_share) WHERE group_id = ? AND user_id = ?",
      country, ...["sitOut", "gameOptOut", "leaderboardOptIn", "keepSecret"].map((k) => (k in b ? +b[k] : null)), b.cardShare ?? null, gid, uid),
    ...("team" in b ? [s("UPDATE group_members SET team = ? WHERE group_id = ? AND user_id = ?", team, gid, uid)] : []),
    s("INSERT OR IGNORE INTO member_cards (group_id, user_id) VALUES (?, ?)", gid, uid),
    s("UPDATE member_cards SET about = COALESCE(?, about), allergies = COALESCE(?, allergies), please_no = COALESCE(?, please_no), address = COALESCE(?, address), phone = COALESCE(?, phone) WHERE group_id = ? AND user_id = ?",
      card.about, card.allergies, card.please_no, card.address, card.phone, gid, uid),
    ...(writeProjects ? [s("DELETE FROM member_projects WHERE group_id = ? AND user_id = ?", gid, uid), ...writeProjects.map((p) => s("INSERT INTO member_projects (group_id, user_id, project_id) VALUES (?, ?, ?)", gid, uid, p))] : []),
    ...(writeNever ? [s("DELETE FROM never_pair WHERE group_id = ? AND user_id = ?", gid, uid), ...writeNever.map((o) => s("INSERT INTO never_pair (group_id, user_id, other_id) VALUES (?, ?, ?)", gid, uid, o))] : []),
    ]);
  } catch (e) {
    if (/FOREIGN KEY constraint failed/.test(String(e))) return fail(c, 404, "not_found", "Not found"); // removed from the group meanwhile
    if (!/NOT NULL constraint failed/.test(String(e))) throw e;
    if ((card.address === "" || card.phone === "") && (await s(`SELECT 1 x WHERE ${NEEDS_DELIVERY}`, gid, uid, satOut).first()))
      return bad(c, `${card.address === "" && card.phone === "" ? "address and phone are" : `${card.address === "" ? "address" : "phone"} is`} required while you're in the draw`);
    return fail(c, 409, "group_locked", "The draw or reveal has happened; this can no longer change");
  }
  return c.json({ ok: true });
});

/** Shared-card visibility predicate for `group_members m` in group `?1` viewed by user `?2`. */
export const CAN_SEE_CARD =
  "m.group_id = ?1 AND m.user_id != ?2 AND m.restricted = 0 AND (EXISTS (SELECT 1 FROM groups WHERE id = ?1 AND open_cards = 1) OR m.card_share = 'group' OR (m.card_share = 'projects' AND EXISTS (" +
  "SELECT 1 FROM member_projects a JOIN member_projects b ON b.project_id = a.project_id WHERE a.group_id = ?1 AND a.user_id = m.user_id AND b.group_id = ?1 AND b.user_id = ?2)))";

// Cards members chose to show the caller, or every card when an admin opened them (the members' own choices stay stored). Hints and gift state are never selected here; claims expose only anonymous claimed status and the caller's own buyingByMe flag (never santa_id).
groups.get("/api/groups/:id/shared-cards", async (c) => {
  const [gid, uid, DB] = [c.req.param("id"), c.var.user.id, c.env.DB];
  const { results } = await DB.prepare(
    `SELECT u.id, u.name, m.team, m.country, m.sat_out, g.group_type, g.draw_state FROM group_members m JOIN users u ON u.id = m.user_id JOIN groups g ON g.id = m.group_id WHERE ${CAN_SEE_CARD} ORDER BY u.name`,
  ).bind(gid, uid).all<{ id: string; name: string; team: string | null; country: string | null; sat_out: number; group_type: string; draw_state: string }>();
  const who = JSON.stringify(results.map((r) => r.id));
  const [cards, wishes, projs] = await DB.batch<any>([
    DB.prepare("SELECT user_id, about, allergies, please_no, address, phone FROM member_cards WHERE group_id = ? AND user_id IN (SELECT value FROM json_each(?))").bind(gid, who),
    DB.prepare("SELECT w.id, w.user_id, w.title, w.link, w.price, w.notes, c.item_id IS NOT NULL claimed, c.santa_id = ?3 buyingByMe FROM wishlist_items w LEFT JOIN claims c ON c.item_id = w.id WHERE w.group_id = ?1 AND w.user_id IN (SELECT value FROM json_each(?2)) ORDER BY w.created_at, w.id").bind(gid, who, uid),
    DB.prepare("SELECT mp.user_id, p.name FROM member_projects mp JOIN projects p ON p.id = mp.project_id WHERE mp.group_id = ? AND mp.user_id IN (SELECT value FROM json_each(?)) ORDER BY lower(p.name)").bind(gid, who),
  ]);
  return c.json(results.map(({ id, name, team, country, sat_out, group_type, draw_state }) => {
    const k = cards.results.find((r: any) => r.user_id === id);
    const card = { about: k?.about ?? "", allergies: k?.allergies ?? "", pleaseNo: k?.please_no ?? "", address: k?.address ?? "", phone: k?.phone ?? "" };
    const needsAttention = draw_state !== "revealed" && !sat_out && group_type === "remote" && (!country?.trim() || !card.address.trim() || !card.phone.trim());
    return {
      id, name, team, country, projects: projs.results.filter((r: any) => r.user_id === id).map((r: any) => r.name),
      card,
      wishlist: wishes.results.filter((r: any) => r.user_id === id).map(({ user_id, claimed, buyingByMe, ...w }: any) => ({ ...w, claimed: !!claimed, buyingByMe: !!buyingByMe })),
      needsAttention,
    };
  }).filter((x) => x.wishlist.length || Object.values(x.card).some(Boolean)));
});

groups.get("/api/groups/:id/shared-summary", async (c) => {
  const [gid, uid, DB] = [c.req.param("id"), c.var.user.id, c.env.DB];
  const [members, projs] = await DB.batch<any>([
    DB.prepare(
      "SELECT u.id, u.name, m.team, " +
      "(EXISTS (SELECT 1 FROM member_cards mc WHERE mc.group_id = m.group_id AND mc.user_id = m.user_id " +
      "AND (trim(coalesce(mc.about, '')) <> '' OR trim(coalesce(mc.allergies, '')) <> '' OR trim(coalesce(mc.please_no, '')) <> '' OR trim(coalesce(mc.address, '')) <> '' OR trim(coalesce(mc.phone, '')) <> '')) " +
      "OR EXISTS (SELECT 1 FROM wishlist_items w WHERE w.group_id = m.group_id AND w.user_id = m.user_id)) filled " +
      "FROM group_members m JOIN users u ON u.id = m.user_id " +
      "WHERE m.group_id = ? AND m.restricted = 0 ORDER BY u.name",
    ).bind(gid),
    DB.prepare(
      "SELECT mp.user_id, p.name FROM member_projects mp JOIN projects p ON p.id = mp.project_id WHERE mp.group_id = ? ORDER BY lower(p.name)",
    ).bind(gid),
  ]);
  const totalCount = members.results.length;
  const filledCount = members.results.filter((m: any) => !!m.filled).length;
  const incomplete = members.results
    .filter((m: any) => !m.filled && m.id !== uid)
    .map((m: any) => ({
      id: m.id,
      name: m.name,
      team: m.team,
      projects: projs.results.filter((p: any) => p.user_id === m.id).map((p: any) => p.name),
    }));
  return c.json({ filledCount, totalCount, incomplete });
});

/** A wishlist idea's checked fields, or the message saying what is wrong. */
const wishFields = (b: any) => {
  const title = str(b.title, 120, 1);
  const notes = b.notes === undefined ? "" : str(b.notes, 1000);
  const price = b.price ?? null;
  if (title === null) return "title must be 1-120 characters";
  if (notes === null) return "notes must be at most 1000 characters";
  if (price !== null && !int(price, 0, MAX_RUPEES)) return "price must be a whole number of rupees from 0 to 10,000,000";
  const raw = typeof b.link === "string" ? b.link.trim() : "";
  const link = raw.startsWith("https://") && raw.length <= 1000 && URL.canParse(raw) ? raw : null;
  return { title, link, price, notes };
};

groups.post("/api/groups/:id/wishlist", async (c) => {
  const f = wishFields(await body(c));
  if (typeof f === "string") return bad(c, f);
  const { title, link, price, notes } = f;
  const item = { id: crypto.randomUUID(), ...f };
  const [gid, uid] = [c.req.param("id"), c.var.user.id];
  const r = await c.env.DB.prepare("INSERT INTO wishlist_items (id, group_id, user_id, title, link, price, notes, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT count(*) FROM wishlist_items WHERE group_id = ? AND user_id = ?) < 50")
    .bind(item.id, gid, uid, title, link, price, notes, c.var.deps.now().toISOString(), gid, uid).run();
  return r.meta.changes ? c.json(item) : fail(c, 409, "limit_reached", "You can have up to 50 wishlist ideas in a group.");
});

// Fields left out keep their value. The row stays, so a Santa's claim on it survives; the owner is never told there is one.
groups.patch("/api/groups/:id/wishlist/:itemId", async (c) => {
  const key = [c.req.param("itemId"), c.req.param("id"), c.var.user.id];
  const old = await c.env.DB.prepare("SELECT title, link, price, notes FROM wishlist_items WHERE id = ? AND group_id = ? AND user_id = ?").bind(...key).first();
  if (!old) return fail(c, 404, "not_found", "Not found");
  const b = await body(c);
  const f = wishFields({ ...old, ...b });
  if (typeof f === "string") return bad(c, f);
  // Adding drops a bad link; here that would wipe a good one.
  if (b.link && !f.link) return bad(c, "link must be a valid https:// address of at most 1000 characters");
  const r = await c.env.DB.prepare("UPDATE wishlist_items SET title = ?, link = ?, price = ?, notes = ? WHERE id = ? AND group_id = ? AND user_id = ?").bind(f.title, f.link, f.price, f.notes, ...key).run();
  return r.meta.changes ? c.json({ id: key[0], ...f }) : fail(c, 404, "not_found", "Not found");
});

groups.delete("/api/groups/:id/wishlist/:itemId", async (c) => {
  const r = await c.env.DB.prepare("DELETE FROM wishlist_items WHERE id = ? AND group_id = ? AND user_id = ?").bind(c.req.param("itemId"), c.req.param("id"), c.var.user.id).run();
  return r.meta.changes ? c.json({ ok: true }) : fail(c, 404, "not_found", "Not found");
});
