import { Hono, type Context } from "hono";
import type { G } from "./groups";
import { fail } from "./http";

export const poll = new Hono<G>();

const bad = (c: Context, m: string) => fail(c, 400, "invalid_input", m);
const body = (c: Context): Promise<any> => c.req.json().catch(() => ({})).then((b) => (b && typeof b === "object" ? b : {}));
const int = (v: unknown, min: number) => Number.isInteger(v) && (v as number) >= min;
const admin = (c: Context<G>) => (c.var.role === "admin" ? null : fail(c, 403, "forbidden", "Only an admin can run the poll"));
const state = (c: Context<G>) => c.env.DB.prepare("SELECT draw_state s, poll_options o FROM groups WHERE id = ?").bind(c.req.param("id")).first<{ s: string; o: string | null }>().then((g) => g!);
/** 409 when the draw has happened or no poll is open, else null. */
const open = (c: Context, g: { s: string; o: string | null }) =>
  g.s !== "open" ? fail(c, 409, "group_locked", "The draw has happened; the poll is closed") : g.o == null ? fail(c, 409, "no_poll", "No budget poll is open") : null;
// Same guard as the statements below, so a race with the draw or another poll change can't slip through.
const LIVE = "EXISTS (SELECT 1 FROM groups WHERE id = ?1 AND draw_state = 'open' AND poll_options IS NOT NULL AND json_array_length(poll_options) > ?2)";

poll.get("/api/groups/:id/poll", async (c) => {
  const [gid, uid, DB] = [c.req.param("id"), c.var.user.id, c.env.DB];
  const [g, mine, tally] = await DB.batch<any>([
    DB.prepare("SELECT poll_options o FROM groups WHERE id = ?").bind(gid),
    DB.prepare("SELECT choice FROM budget_votes WHERE group_id = ? AND user_id = ?").bind(gid, uid),
    DB.prepare("SELECT choice, count(*) n FROM budget_votes WHERE group_id = ? GROUP BY choice").bind(gid),
  ]);
  const options = g.results[0].o ? JSON.parse(g.results[0].o) : null;
  const myVote: number | null = mine.results[0]?.choice ?? null;
  const counts = options && (c.var.role === "admin" || myVote != null) ? options.map((_: unknown, i: number) => tally.results.find((r: any) => r.choice === i)?.n ?? 0) : null;
  return c.json({ options, myVote: options ? myVote : null, counts, voted: options ? tally.results.reduce((a: number, r: any) => a + r.n, 0) : 0 });
});

poll.put("/api/groups/:id/poll", async (c) => {
  const no = admin(c);
  if (no) return no;
  const { options } = await body(c);
  if (!Array.isArray(options) || options.length < 2 || options.length > 4
    || !options.every((o) => Array.isArray(o) && o.length === 2 && int(o[0], 1) && int(o[1], 1) && o[0] <= o[1])) return bad(c, "options must be 2-4 [min, max] pairs of whole rupees with 0 < min <= max");
  const [gid, DB] = [c.req.param("id"), c.env.DB];
  const [r] = await DB.batch([
    DB.prepare("UPDATE groups SET poll_options = ?2 WHERE id = ?1 AND draw_state = 'open'").bind(gid, JSON.stringify(options)),
    DB.prepare("DELETE FROM budget_votes WHERE group_id = ?1 AND EXISTS (SELECT 1 FROM groups WHERE id = ?1 AND draw_state = 'open')").bind(gid),
  ]);
  return r.meta.changes ? c.json({ ok: true }) : fail(c, 409, "group_locked", "The draw has happened; the poll is closed");
});

poll.delete("/api/groups/:id/poll", async (c) => {
  const no = admin(c);
  if (no) return no;
  const gid = c.req.param("id");
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE groups SET poll_options = NULL WHERE id = ?").bind(gid),
    c.env.DB.prepare("DELETE FROM budget_votes WHERE group_id = ?").bind(gid),
  ]);
  return c.body(null, 204);
});

poll.put("/api/groups/:id/poll/vote", async (c) => {
  const err = open(c, await state(c));
  if (err) return err;
  const { choice } = await body(c);
  if (!int(choice, 0)) return bad(c, "choice must be an option index");
  const r = await c.env.DB.prepare(`INSERT INTO budget_votes (group_id, user_id, choice) SELECT ?1, ?3, ?2 WHERE ${LIVE} ON CONFLICT (group_id, user_id) DO UPDATE SET choice = excluded.choice`)
    .bind(c.req.param("id"), choice, c.var.user.id).run();
  return r.meta.changes ? c.json({ ok: true }) : bad(c, "choice must be an option index");
});

poll.post("/api/groups/:id/poll/apply", async (c) => {
  const no = admin(c);
  if (no) return no;
  const err = open(c, await state(c));
  if (err) return err;
  const { choice } = await body(c);
  if (!int(choice, 0)) return bad(c, "choice must be an option index");
  const gid = c.req.param("id");
  const [r] = await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE groups SET budget_min = json_extract(poll_options, '$[' || CAST(?2 AS INT) || '][0]'), budget_max = json_extract(poll_options, '$[' || CAST(?2 AS INT) || '][1]'), poll_options = NULL WHERE id = ?1 AND ${LIVE}`).bind(gid, choice),
    c.env.DB.prepare("DELETE FROM budget_votes WHERE group_id = ?1 AND EXISTS (SELECT 1 FROM groups WHERE id = ?1 AND poll_options IS NULL)").bind(gid),
  ]);
  return r.meta.changes ? c.json({ ok: true }) : bad(c, "choice must be an option index");
});
