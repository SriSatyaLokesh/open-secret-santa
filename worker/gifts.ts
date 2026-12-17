import { Hono, type Context } from "hono";
import { bodyAllowed } from "./game";
import type { G } from "./groups";
import { fail } from "./http";
import { requirePermission } from "./rbac";

/** When a group's late window opens: its stored `late_at`, else 48h before the reveal (in-person groups, and rows seeded without one). */
export const LATE_AT = "COALESCE(late_at, strftime('%Y-%m-%dT%H:%M:%fZ', reveal_at, '-48 hours'))";

export type GiftState = "not_sent" | "sent" | "received" | "confirmed";
export const giftState = (r: { sent_at: string | null; received_at: string | null }): GiftState =>
  r.received_at ? (r.sent_at ? "confirmed" : "received") : r.sent_at ? "sent" : "not_sent";
/** Overdue = the late window is open and nothing is received. */
export const isOverdue = (lateAt: string, receivedAt: string | null, now: Date): boolean => !receivedAt && now.getTime() >= Date.parse(lateAt);

export const gifts = new Hono<G>();
/** The party reveal carries guess results: one predicate for the wall and the group's pre-reveal count. */
export const RESULTS_SHOWN = "reveal_mode = 'party' AND show_guesses = 1 AND game_on = 1 AND participants_at_draw >= 6";
// Opted out of the game reads as "No", even after a solve.
export const OPTED_OUT = "EXISTS (SELECT 1 FROM group_members WHERE group_id = a.group_id AND user_id = a.giftee_id AND game_opt_out = 1)";

type C = Context<G>;
const notFound = (c: C) => fail(c, 404, "not_found", "Not found");
export const notOpened = (c: Context) => fail(c, 409, "not_opened", "Open your match first");
/** Optional hint/note: null if absent, false if present but not allowed. */
const note = async (c: C): Promise<string | null | false> => {
  const b: any = await c.req.json().catch(() => ({}));
  const v = b?.hint ?? b?.note;
  return v === undefined ? null : typeof v === "string" && bodyAllowed(v) ? v.trim() : false;
};
const badNote = (c: C) => fail(c, 400, "invalid_input", "Message must be 1-280 characters and contain no links");

gifts.post("/api/groups/:id/sent", async (c) => {
  const [gid, uid, DB] = [c.req.param("id"), c.var.user.id, c.env.DB];
  const hint = await note(c);
  if (hint === false) return badNote(c);
  // Only after opening: a Santa can't act on a pair the draw could still change.
  const r = await DB.prepare("UPDATE assignments SET sent_at = ?1, hint_on_send = ?2 WHERE group_id = ?3 AND santa_id = ?4 AND sent_at IS NULL " +
    "AND EXISTS (SELECT 1 FROM group_members WHERE group_id = ?3 AND user_id = ?4 AND opened_match_at IS NOT NULL)").bind(c.var.deps.now().toISOString(), hint, gid, uid).run();
  if (r.meta.changes) return c.json({ ok: true });
  const mine = await DB.prepare("SELECT m.opened_match_at IS NOT NULL opened FROM assignments a JOIN group_members m ON m.group_id = a.group_id AND m.user_id = a.santa_id WHERE a.group_id = ? AND a.santa_id = ?")
    .bind(gid, uid).first<{ opened: number }>();
  return !mine ? notFound(c) : !mine.opened ? notOpened(c) : fail(c, 409, "already_sent", "Already marked as sent");
});

gifts.post("/api/groups/:id/received", async (c) => {
  const [gid, uid, DB] = [c.req.param("id"), c.var.user.id, c.env.DB];
  const n = await note(c);
  if (n === false) return badNote(c);
  const r = await DB.prepare("UPDATE assignments SET received_at = ?, received_note = ? WHERE group_id = ? AND giftee_id = ? AND received_at IS NULL").bind(c.var.deps.now().toISOString(), n, gid, uid).run();
  if (r.meta.changes) return c.json({ ok: true });
  if (!(await DB.prepare("SELECT 1 x FROM assignments WHERE group_id = ? AND giftee_id = ?").bind(gid, uid).first())) return notFound(c);
  // Already received: a later thank-you is kept only if none was written yet. 200 either way.
  if (n) await DB.prepare("UPDATE assignments SET received_note = ? WHERE group_id = ? AND giftee_id = ? AND received_note IS NULL").bind(n, gid, uid).run();
  return c.json({ ok: true });
});

const myRow = (c: C) =>
  c.env.DB.prepare(`SELECT a.sent_at, a.hint_on_send, a.received_at, a.received_note IS NOT NULL thanked, a.backup_needed, g.hints_at, g.draw_state, ${LATE_AT} late_at FROM assignments a JOIN groups g ON g.id = a.group_id WHERE a.group_id = ? AND a.giftee_id = ?`)
    .bind(c.req.param("id"), c.var.user.id).first<any>();

gifts.get("/api/groups/:id/my-gift", async (c) => {
  const a = await myRow(c);
  if (!a) return notFound(c);
  const overdue = isOverdue(a.late_at, a.received_at, c.var.deps.now());
  // The hint sent with the gift waits for exchange day too, unless the group is revealed.
  const hintOnSend = !a.hints_at || a.hints_at <= c.var.deps.now().toISOString() || a.draw_state === "revealed" ? a.hint_on_send : null;
  return c.json({ state: giftState(a), hintOnSend, receivedAt: a.received_at, thanked: !!a.thanked, overdue,canRequestBackup: overdue && !a.backup_needed });
});

gifts.post("/api/groups/:id/backup-request", async (c) => {
  const a = await myRow(c);
  if (!a) return notFound(c);
  if (!isOverdue(a.late_at, a.received_at, c.var.deps.now())) return fail(c, 409, "not_overdue", "Backup can be requested once the gift is overdue");
  await c.env.DB.prepare("UPDATE assignments SET backup_needed = 1 WHERE group_id = ? AND giftee_id = ? AND received_at IS NULL").bind(c.req.param("id"), c.var.user.id).run();
  return c.json({ ok: true });
});

/** True when "who hasn't opened" must stay hidden: the reveal window is open, or sitters exist and fewer than 3 players still wait. Sitters never open, so as players drop off the survivors would be singled out. */
export async function namesHidden(DB: D1Database, gid: string, now: Date): Promise<boolean> {
  const r = (await DB.prepare(`SELECT ${LATE_AT} late_at, count(*) joined, coalesce(sum(m.sat_out), 0) sittingOut, coalesce(sum(m.sat_out = 0 AND m.opened_match_at IS NOT NULL), 0) opened FROM groups g JOIN group_members m ON m.group_id = g.id WHERE g.id = ?`).bind(gid).first<any>())!;
  return isOverdue(r.late_at, null, now) || (r.sittingOut > 0 && r.joined - r.sittingOut - r.opened < 3);
}

gifts.get("/api/groups/:id/board", requirePermission("board:read"), async (c) => {
  const [gid, DB] = [c.req.param("id"), c.env.DB];
  const g = (await DB.prepare(`SELECT ${LATE_AT} late_at, group_type = 'remote' AND draw_state <> 'revealed' remote FROM groups WHERE id = ?`).bind(gid).first<{ late_at: string; remote: number }>())!;
  const [m, a, notOpened, needsBackup, missing] = await DB.batch<any>([
    DB.prepare(
      "SELECT count(*) joined, coalesce(sum(m.sat_out), 0) sittingOut, coalesce(sum(m.sat_out = 0 AND m.opened_match_at IS NOT NULL), 0) opened, " +
      "coalesce(sum(m.sat_out = 0 AND trim(coalesce(k.about, '')) = '' AND trim(coalesce(k.allergies, '')) = '' AND trim(coalesce(k.please_no, '')) = '' AND trim(coalesce(k.address, '')) = '' AND NOT EXISTS (SELECT 1 FROM wishlist_items w WHERE w.group_id = m.group_id AND w.user_id = m.user_id)), 0) notFilled, " +
      "(SELECT count(*) FROM join_requests r WHERE r.group_id = ?1) pendingRequests " +
      "FROM group_members m LEFT JOIN member_cards k ON k.group_id = m.group_id AND k.user_id = m.user_id WHERE m.group_id = ?1",
    ).bind(gid),
    DB.prepare("SELECT coalesce(sum(sent_at IS NOT NULL), 0) sent, coalesce(sum(received_at IS NOT NULL), 0) received, coalesce(sum(sent_at IS NOT NULL AND received_at IS NOT NULL), 0) confirmed, coalesce(sum(received_at IS NULL), 0) unreceived FROM assignments WHERE group_id = ?").bind(gid),
    DB.prepare("SELECT u.id, u.name FROM group_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? AND m.opened_match_at IS NULL ORDER BY u.name").bind(gid),
    DB.prepare("SELECT u.id, u.name FROM assignments a JOIN users u ON u.id = a.giftee_id WHERE a.group_id = ? AND a.backup_needed = 1 AND a.received_at IS NULL AND a.giftee_id <> ? ORDER BY u.name").bind(gid, c.var.user.id),
    // Names only, sitters included so the list doesn't show who sits out; never the address itself.
    DB.prepare("SELECT u.id, u.name FROM group_members m JOIN users u ON u.id = m.user_id LEFT JOIN member_cards k ON k.group_id = m.group_id AND k.user_id = m.user_id WHERE m.group_id = ? AND trim(coalesce(k.address, '')) = '' ORDER BY u.name").bind(gid),
  ]);
  const { unreceived, ...counts } = a.results[0];
  const windowOpen = isOverdue(g.late_at, null, c.var.deps.now());
  const hidden = await namesHidden(DB, gid, c.var.deps.now());
  // Near the swap, "who hasn't opened" plus the backup list could single out a Santa; only the count (joined - sittingOut - opened) stays.
  return c.json({ ...m.results[0], ...counts, overdue: windowOpen ? unreceived : 0, notOpened: hidden ? [] : notOpened.results, needsBackup: windowOpen ? needsBackup.results : [], ...(g.remote ? { missingAddress: missing.results } : {}) });
});

gifts.post("/api/groups/:id/reveal", requirePermission("reveal:run"), async (c) => {
  const r = await c.env.DB.prepare("UPDATE groups SET draw_state = 'revealed', revealed_at = ? WHERE id = ? AND draw_state IN ('drawn','locked')").bind(c.var.deps.now().toISOString(), c.req.param("id")).run();
  return r.meta.changes ? c.json({ ok: true }) : fail(c, 409, "not_ready", "The draw has not happened yet, or is already revealed");
});

gifts.get("/api/groups/:id/my-santa", async (c) => {
  const a = await c.env.DB.prepare(
    "SELECT a.guessed_correct_at, g.draw_state, g.reveal_mode, COALESCE(sm.keep_secret, 1) keep_secret, u.id, u.name FROM assignments a JOIN groups g ON g.id = a.group_id " +
    "LEFT JOIN users u ON u.id = a.santa_id LEFT JOIN group_members sm ON sm.group_id = a.group_id AND sm.user_id = a.santa_id WHERE a.group_id = ? AND a.giftee_id = ?",
  ).bind(c.req.param("id"), c.var.user.id).first<any>();
  if (!a) return notFound(c);
  const santa = a.id ? { id: a.id, name: a.name } : null;
  if (a.guessed_correct_at) return c.json({ santa }); // the game was agreed to: a correct guess beats mode and keep-secret
  if (a.draw_state !== "revealed") return fail(c, 409, "not_revealed", "Not revealed yet");
  if (a.reveal_mode === "none") return c.json({ santa: null, hidden: "group" });
  if (a.keep_secret) return c.json({ santa: null, hidden: "santa" });
  return c.json({ santa });
});

// Detectives only: listing un-guessed Santas ("hidden") would leak pairs by elimination.
gifts.get("/api/groups/:id/leaderboard", async (c) => {
  const gid = c.req.param("id");
  const g = await c.env.DB.prepare("SELECT draw_state s FROM groups WHERE id = ?").bind(gid).first<{ s: string }>();
  if (g?.s !== "revealed") return fail(c, 409, "not_revealed", "Not revealed yet");
  const { results } = await c.env.DB.prepare(
    "SELECT u.name, (SELECT count(*) FROM messages m WHERE m.assignment_id = a.id AND m.kind = 'guess') guesses FROM assignments a JOIN group_members gm ON gm.group_id = a.group_id AND gm.user_id = a.giftee_id JOIN users u ON u.id = a.giftee_id WHERE a.group_id = ? AND a.guessed_correct_at IS NOT NULL AND gm.leaderboard_opt_in = 1 ORDER BY guesses, u.name",
  ).bind(gid).all();
  return c.json({ detectives: results });
});

// Party mode: all pairs, or none at all. A partial wall would expose hidden Santas by elimination,
// so one hidden or missing Santa gives the same { pairs: null } as many.
gifts.get("/api/groups/:id/reveal-wall", async (c) => {
  const gid = c.req.param("id");
  const g = await c.env.DB.prepare("SELECT draw_state s, reveal_mode m, " + RESULTS_SHOWN + " sg FROM groups WHERE id = ?").bind(gid).first<{ s: string; m: string; sg: number }>();
  if (g?.s !== "revealed" || g.m !== "party") return fail(c, 409, "not_revealed", "Not revealed yet");
  const { results } = await c.env.DB.prepare(
    "SELECT s.id sid, s.name sname, sm.keep_secret k, u.id gid, u.name gname, " +
    "CASE WHEN a.guessed_correct_at IS NOT NULL AND NOT " + OPTED_OUT + " THEN (SELECT count(*) FROM messages WHERE assignment_id = a.id AND kind = 'guess') END gs FROM assignments a JOIN users u ON u.id = a.giftee_id " +
    "LEFT JOIN users s ON s.id = a.santa_id LEFT JOIN group_members sm ON sm.group_id = a.group_id AND sm.user_id = a.santa_id WHERE a.group_id = ? ORDER BY s.name, s.id",
  ).bind(gid).all<any>();
  if (results.some((r) => r.k !== 0)) return c.json({ pairs: null }); // keep-secret, or no Santa (null k)
  return c.json({ pairs: results.map((r) => ({ santa: { id: r.sid, name: r.sname }, giftee: { id: r.gid, name: r.gname }, ...(g.sg ? { guesses: r.gs } : {}) })) });
});
