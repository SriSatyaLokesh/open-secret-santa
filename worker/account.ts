import { Hono } from "hono";
import { deleteCookie } from "hono/cookie";
import type { AppEnv } from "./env";
import { fail } from "./http";
import { abortIf, countDeparture, flagBackup, repairStatements } from "./repair";

export const account = new Hono<AppEnv>();

account.get("/api/me", (c) => c.json(c.var.user));

account.post("/api/me/accept-terms", async (c) => {
  await c.env.DB.prepare("UPDATE users SET accepted_terms_at = COALESCE(accepted_terms_at, ?) WHERE id = ?")
    .bind(c.var.deps.now().toISOString(), c.var.user.id).run();
  return c.json({ ok: true });
});

account.delete("/api/me", async (c) => {
  const me = c.var.user.id;
  const mine = "SELECT group_id FROM group_members WHERE user_id = ? AND role = 'admin'";
  const now = c.var.deps.now();
  const groups = await c.env.DB.prepare("SELECT g.id FROM groups g JOIN group_members m ON m.group_id = g.id WHERE m.user_id = ? AND g.draw_state IN ('drawn', 'locked')").bind(me).all<{ id: string }>();
  for (const { id } of groups.results) {
    const repair = await repairStatements(c.env.DB, id, me, now);
    if (!repair.length) continue;
    try {
      await c.env.DB.batch(repair);
    } catch (e) {
      if (!/(NOT NULL|UNIQUE) constraint failed/.test(String(e))) throw e;
      return fail(c, 409, "conflict", "Something changed in one of your groups. Try again.");
    }
  }
  try {
    await c.env.DB.batch([
      // A live draw that names me as giftee again (a re-draw after the repairs above) would lose that row to the cascade and strand its Santa.
      abortIf(c.env.DB, "EXISTS (SELECT 1 FROM assignments a JOIN groups g ON g.id = a.group_id JOIN group_members m ON m.group_id = a.group_id AND m.user_id = ?1 " +
        "WHERE a.giftee_id = ?1 AND g.draw_state IN ('drawn', 'locked'))", me),
      countDeparture(c.env.DB, me), // here, not with the repairs above: those are committed first and may run again on a retry
      // Where I'm the only admin, hand admin to the earliest-joined other unrestricted member (the 20-group cap is deliberately not applied: succession must always
      // leave the group an admin); the IN is false for NULL, so groups with nobody else are untouched, and those with only restricted members are deleted below.
      c.env.DB.prepare(
        "UPDATE group_members SET role = 'admin' WHERE (group_id, user_id) IN (SELECT m.group_id, (SELECT o.user_id FROM group_members o " +
          "WHERE o.group_id = m.group_id AND o.user_id <> ? AND o.restricted = 0 ORDER BY o.joined_at, o.user_id LIMIT 1) FROM group_members m WHERE m.user_id = ? AND m.role = 'admin' AND NOT EXISTS (SELECT 1 FROM group_members a WHERE a.group_id = m.group_id AND a.role = 'admin' AND a.user_id <> ?))",
      ).bind(me, me, me),
      c.env.DB.prepare(`DELETE FROM groups WHERE id IN (${mine}) AND NOT EXISTS (SELECT 1 FROM group_members o WHERE o.group_id = groups.id AND o.user_id <> ? AND o.restricted = 0)`).bind(me, me),
      c.env.DB.prepare("DELETE FROM never_pair WHERE other_id = ?").bind(me),
      // A row that still names me as Santa in a live draw (a race the repairs above didn't see) is freed, and flagged for a backup by the same rule, instead of silently losing its Santa.
      c.env.DB.prepare(`UPDATE assignments SET santa_id = NULL, ${flagBackup("?2")} ` +
        "WHERE santa_id = ?1 AND group_id IN (SELECT id FROM groups WHERE draw_state IN ('drawn', 'locked'))").bind(me, now.toISOString()),
      c.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(me),
    ]);
  } catch (e) {
    if (!/NOT NULL constraint failed/.test(String(e))) throw e;
    return fail(c, 409, "conflict", "Something changed in one of your groups. Try again.");
  }
  deleteCookie(c, "ss_session", { path: "/" });
  return c.json({ ok: true });
});
