import { Hono, type Context } from "hono";
import { circles } from "./draw";
import { bodyAllowed, guessCap } from "./game";
import { bad, type G } from "./groups";
import { notOpened } from "./gifts";
import { fail } from "./http";
import { requirePermission } from "./rbac";

export const thread = new Hono<G>();

const KINDS: Record<string, string[]> = { santa: ["hint", "answer"], giftee: ["question", "guess"] };
const notFound = (c: Context) => fail(c, 404, "not_found", "Not found");
const notStarted = (c: Context) => fail(c, 409, "game_not_started", "Hint & Guess starts on exchange day");

/** Guesses wait until the draw can't be run again, and aren't for anyone who joined after it; null if this giftee may guess. */
const cantGuess = (c: Context, a: any) =>
  a.late ? fail(c, 409, "game_off", "You joined after the draw, so you can't guess. Questions and hints still work.")
    : a.s === "drawn" ? fail(c, 409, "not_ready", "You can guess once someone has opened their match") : null;

/** The caller's pair in group :id, seen as `as`. Game-on depends only on the group and the GIFTEE's opt-out, never the Santa's. */
async function pair(c: Context<G>, as: string) {
  const a = (await c.env.DB.prepare(
    `SELECT a.id, a.santa_id santa, a.giftee_id giftee, a.guessed_correct_at found, a.thread_closed tc, g.draw_state s, g.game_on on_, g.participants_at_draw p, g.hints_at, m.game_opt_out out, m.joined_late late,
       sm.opened_match_at IS NOT NULL opened
     FROM groups g LEFT JOIN assignments a ON a.group_id = g.id AND a.${as}_id = ?2 LEFT JOIN group_members m ON m.group_id = g.id AND m.user_id = a.giftee_id
     LEFT JOIN group_members sm ON sm.group_id = g.id AND sm.user_id = a.santa_id WHERE g.id = ?1`,
  ).bind(c.req.param("id"), c.var.user.id).first<any>())!;
  // A restricted partner is deliberately not reflected here: if it were, restrict/unrestrict would let an admin find their own Santa.
  const [closed, gameOn] = [!!a.tc || a.s === "revealed" || a.santa == null, !!a.on_ && a.p >= 6 && a.out === 0];
  // Remote groups: nothing is sent before exchange day. An early reveal closes the thread, so startsAt is null then.
  const startsAt: string | null = !closed && gameOn && !!a.hints_at && a.hints_at > c.var.deps.now().toISOString() ? a.hints_at : null;
  return { ...a, closed, gameOn, startsAt };
}
const check = (c: Context, a: any) =>
  a.s === "open" ? fail(c, 409, "not_ready", "The draw has not happened yet") : !a.id ? notFound(c) : null;

/** Guess cap: guessCap of the size of the giftee's closest circle among participants (project and team, then project, then team), else participants_at_draw - 1. Only people who can be their Santa count: with two countries in the group, those in the giftee's. */
async function cap(c: Context<G>, giftee: string, p: number) {
  const projects: Record<string, string[]> = {};
  const teams: Record<string, string> = {};
  const gid = c.req.param("id");
  const { results } = await c.env.DB.prepare("SELECT mp.project_id p, mp.user_id u FROM member_projects mp JOIN group_members m ON m.group_id = mp.group_id AND m.user_id = mp.user_id WHERE mp.group_id = ? AND m.sat_out = 0").bind(gid).all<{ p: string; u: string }>();
  for (const r of results) (projects[r.p] ??= []).push(r.u);
  const members = (await c.env.DB.prepare("SELECT user_id u, team t, coalesce(country <> (SELECT country FROM group_members WHERE group_id = ?1 AND user_id = ?2), 0) abroad FROM group_members WHERE group_id = ?1 AND sat_out = 0").bind(gid, giftee).all<{ u: string; t: string | null; abroad: number }>()).results;
  const near = members.filter((r) => !r.abroad);
  for (const r of near) if (r.t) teams[r.u] = r.t;
  const circle = circles(giftee, { participants: near.map((r) => r.u), projects, neverPair: [], teams }).find((x) => x.size);
  return guessCap(circle?.size || (near.length < members.length ? near.length : p) - 1);
}

thread.get("/api/groups/:id/thread", async (c) => {
  const as = c.req.query("as") ?? "";
  if (as !== "santa" && as !== "giftee") return bad(c, "as must be santa or giftee");
  const a = await pair(c, as);
  const err = check(c, a);
  if (err) return err;
  if (as === "santa" && !a.opened) return notOpened(c); // the giftee's questions are part of the match, so only after opening
  if (!a.gameOn) return c.json({ messages: [], left: { mine: 0, guesses: null }, gameOn: false, closed: a.closed, startsAt: null });
  const { results } = await c.env.DB.prepare(
    "SELECT id, sender_role r, kind, body, guess_member_id gm, guess_correct ok, hidden FROM messages WHERE assignment_id = ? ORDER BY rowid",
  ).bind(a.id).all<any>();
  const guesses = results.filter((m) => m.kind === "guess").length;
  const mine = 10 - results.filter((m) => m.r === as && m.kind !== "guess").length;
  const messages = results
    .filter((m) => !(as === "santa" && m.kind === "guess" && !m.ok)) // the Santa never sees wrong guesses
    .map((m) => {
      const base = { id: m.id, from: m.r === as ? "me" : "them", kind: m.kind };
      if (m.hidden) return { ...base, body: "", hidden: true };
      return { ...base, body: m.body, ...(m.kind === "guess" && { guess: { memberId: m.gm, correct: !!m.ok } }) };
    });
  const guessing = a.late ? "late" : a.s === "drawn" ? "not_yet" : "open";
  return c.json({
    messages,
    // ponytail: the Santa gets guesses: null so the count can't leak how many wrong guesses were made
    left: { mine, guesses: as === "giftee" ? (a.found || guessing !== "open" ? 0 : Math.max(0, (await cap(c, a.giftee, a.p)) - guesses)) : null },
    gameOn: true, closed: a.closed, startsAt: a.startsAt, ...(as === "giftee" && { guessing }),
  });
});

thread.post("/api/groups/:id/thread", async (c) => {
  const b = ((await c.req.json().catch(() => null)) ?? {}) as any;
  const { as, kind } = b;
  if ((as !== "santa" && as !== "giftee") || !KINDS[as].includes(kind)) return bad(c, "Santa may send hint or answer; giftee may send question or guess");
  const isGuess = kind === "guess";
  if (!isGuess && (typeof b.body !== "string" || !bodyAllowed(b.body))) return bad(c, "Message must be 1-280 characters with no links");
  const a = await pair(c, as);
  const err = check(c, a);
  if (err) return err;
  if (as === "santa" && !a.opened) return notOpened(c);
  if (a.closed) return fail(c, 409, "thread_closed", "This thread is closed");
  if (!a.gameOn) return fail(c, 409, "game_off", "Hint & Guess is off for this pair");
  if (a.startsAt) return notStarted(c);
  const refused = isGuess && cantGuess(c, a);
  if (refused) return refused;
  const DB = c.env.DB;
  const gm = isGuess ? b.guessMemberId : null;
  if (isGuess && (typeof gm !== "string" || gm === c.var.user.id
    || !(await DB.prepare("SELECT 1 x FROM group_members WHERE group_id = ? AND user_id = ?").bind(c.req.param("id"), gm).first())))
    return bad(c, "guessMemberId must be another member of this group");

  const [mid, now] = [crypto.randomUUID(), c.var.deps.now().toISOString()];
  const [ins, , row] = await DB.batch<any>([
    DB.prepare(`INSERT INTO messages (id, assignment_id, sender_role, kind, body, guess_member_id, guess_correct, created_at)
      SELECT ?1, a.id, ?2, ?3, ?4, ?5, CASE WHEN ?3 = 'guess' THEN (a.santa_id IS ?5) END, ?6
      FROM assignments a JOIN groups g ON g.id = a.group_id
      WHERE a.id = ?7 AND a.thread_closed = 0 AND a.santa_id IS NOT NULL AND g.draw_state IN ('drawn','locked') AND g.game_on = 1 AND (g.hints_at IS NULL OR g.hints_at <= ?6)
        AND NOT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = a.group_id AND m.user_id = a.giftee_id AND m.game_opt_out = 1)
        AND (?3 = 'guess' OR (SELECT count(*) FROM messages WHERE assignment_id = a.id AND sender_role = ?2 AND kind <> 'guess') < 10)
        AND (?3 <> 'guess' OR (g.draw_state = 'locked' AND NOT EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = a.group_id AND m.user_id = a.giftee_id AND m.joined_late = 1)
          AND (SELECT count(*) FROM messages WHERE assignment_id = a.id AND kind = 'guess') < ?8 AND a.guessed_correct_at IS NULL))`)
      .bind(mid, as, kind, isGuess ? "" : b.body.trim(), gm, now, a.id, isGuess ? await cap(c, a.giftee, a.p) : 0),
    DB.prepare("UPDATE assignments SET guessed_correct_at = ?1 WHERE id = ?2 AND guessed_correct_at IS NULL AND EXISTS (SELECT 1 FROM messages WHERE id = ?3 AND guess_correct = 1)")
      .bind(now, a.id, mid),
    DB.prepare("SELECT m.guess_correct ok, u.id, u.name FROM messages m JOIN assignments a ON a.id = m.assignment_id LEFT JOIN users u ON u.id = a.santa_id WHERE m.id = ?").bind(mid),
  ]);
  if (!ins.meta.changes) {
    const p = await pair(c, as);
    return !p.gameOn ? fail(c, 409, "game_off", "Hint & Guess is off for this pair") : p.startsAt ? notStarted(c) : (isGuess && cantGuess(c, p)) || fail(c, 409, "limit_reached", "No messages left");
  }
  const r = row.results[0];
  if (!isGuess) return c.json({ id: mid }, 201);
  return c.json({ id: mid, correct: !!r.ok, ...(r.ok && { santa: { id: r.id, name: r.name } }) }, 201);
});

// Only the recipient, still an unrestricted member of the group, may report; guesses can't be reported. Anything else is not_found.
// This route sits outside /api/groups/:id, so the membership check that rbac.requireGroupAccess does elsewhere is in the statement.
thread.post("/api/messages/:messageId/report", async (c) => {
  const r = await c.env.DB.prepare(
    `UPDATE messages SET reported = 1 WHERE id = ?1 AND kind <> 'guess' AND EXISTS (SELECT 1 FROM assignments a WHERE a.id = messages.assignment_id
       AND ((messages.sender_role = 'santa' AND a.giftee_id = ?2) OR (messages.sender_role = 'giftee' AND a.santa_id = ?2))
       AND EXISTS (SELECT 1 FROM group_members m WHERE m.group_id = a.group_id AND m.user_id = ?2 AND m.restricted = 0))`,
  ).bind(c.req.param("messageId"), c.var.user.id).run();
  return r.meta.changes ? c.json({ ok: true }) : notFound(c);
});

thread.get("/api/groups/:id/admin/reports", requirePermission("moderation:read"), async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT m.id messageId, m.body, substr(m.created_at, 1, 10) createdAt FROM messages m JOIN assignments a ON a.id = m.assignment_id WHERE a.group_id = ? AND m.reported = 1 AND m.hidden = 0 ORDER BY m.rowid",
  ).bind(c.req.param("id")).all();
  return c.json(results);
});

// Moderation only acts on what the recipient reported, so an admin who is in a pair can't quietly hide or close it.
const mod = (sql: string) => async (c: Context<G>) => {
  const r = await c.env.DB.prepare(sql).bind(c.req.param("id"), c.req.param("messageId")).run();
  return r.meta.changes ? c.json({ ok: true }) : notFound(c);
};
thread.post("/api/groups/:id/admin/messages/:messageId/hide", requirePermission("moderation:act"),
  mod("UPDATE messages SET hidden = 1 WHERE id = ?2 AND reported = 1 AND assignment_id IN (SELECT id FROM assignments WHERE group_id = ?1)"));
thread.post("/api/groups/:id/admin/messages/:messageId/close-thread", requirePermission("moderation:act"),
  mod("UPDATE assignments SET thread_closed = 1 WHERE group_id = ?1 AND id = (SELECT assignment_id FROM messages WHERE id = ?2 AND reported = 1)"));
