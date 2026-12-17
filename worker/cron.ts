import type { Env } from "./env";

const DAY = 864e5;

// RETURNING, not meta.changes: D1 counts cascaded child rows in changes.
/** All time maths in JS; SQL only compares ISO strings. */
export async function runCron(env: Env, now: Date) {
  const iso = now.toISOString();
  const ago = (d: number) => new Date(now.getTime() - d * DAY);
  const [reveal, addr, groups, stale, sessions, users, joinRequests] = await env.DB.batch([
    env.DB.prepare("UPDATE groups SET draw_state = 'revealed', revealed_at = ? WHERE reveal_at <= ? AND draw_state IN ('drawn','locked')").bind(iso, iso),
    env.DB.prepare("UPDATE member_cards SET address = NULL, phone = NULL WHERE (address IS NOT NULL OR phone IS NOT NULL) AND group_id IN (SELECT id FROM groups WHERE revealed_at <= ?)").bind(ago(30).toISOString()),
    env.DB.prepare("DELETE FROM groups WHERE revealed_at <= ? RETURNING id").bind(ago(60).toISOString()),
    // reveal_at is 09:00 local in the group's timezone (on the exchange date in person, after the grace period for remote), so this follows it.
    env.DB.prepare("DELETE FROM groups WHERE draw_state = 'open' AND reveal_at <= ? RETURNING id").bind(ago(60).toISOString()),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(iso),
    env.DB.prepare("DELETE FROM users WHERE accepted_terms_at IS NULL AND created_at <= ? AND NOT EXISTS (SELECT 1 FROM group_members WHERE user_id = users.id) RETURNING id").bind(ago(7).toISOString()),
    env.DB.prepare("DELETE FROM join_requests WHERE group_id IN (SELECT id FROM groups WHERE draw_state = 'revealed')"),
  ]);
  return {
    revealed: reveal.meta.changes,
    addressesPurged: addr.meta.changes,
    groupsDeleted: groups.results.length + stale.results.length,
    sessionsDeleted: sessions.meta.changes,
    usersDeleted: users.results.length,
    joinRequestsDeleted: joinRequests.meta.changes,
  };
}
