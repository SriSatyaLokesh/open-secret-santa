import { LATE_AT } from "./gifts";

/** A batch statement that fails (NOT NULL) and so rolls the whole batch back when `cond` holds at that point in the batch. */
export const abortIf = (DB: D1Database, cond: string, ...binds: unknown[]) =>
  DB.prepare(`INSERT INTO assignments (id, group_id, giftee_id) SELECT 'abort', 'abort', NULL WHERE ${cond}`).bind(...binds);

/** Counts `uid` leaving each drawn, unrevealed group they are in (only `gid` if given). Goes in the batch that ends the membership, before it does, so each departure counts once. */
export const countDeparture = (DB: D1Database, uid: string, gid: string | null = null) =>
  DB.prepare("UPDATE groups SET left_since_draw = left_since_draw + 1 WHERE draw_state IN ('drawn', 'locked') AND id IN (SELECT group_id FROM group_members WHERE user_id = ?1 AND (?2 IS NULL OR group_id = ?2))").bind(uid, gid);

/** SET clause for a row that loses its Santa: flagged for a backup unless settled or already in the late window, where the giftee can ask for one. `now` is the bound ISO time. */
export const flagBackup = (now: string) =>
  `backup_needed = backup_needed OR (sent_at IS NULL AND received_at IS NULL AND (SELECT ${LATE_AT} FROM groups WHERE groups.id = assignments.group_id) > ${now})`;

type Row = { id: string; santa_id: string | null; giftee_id: string; sent_at: string | null; received_at: string | null };
const settled = (r: Row) => !!(r.sent_at || r.received_at);

/**
 * The writes that repair a drawn, unrevealed group when `uid` (X) leaves (spec §5.2); [] if there is nothing to repair.
 * S->X is the row where X is giftee, X->G the row where X is Santa. Does not remove the membership.
 */
export async function repairStatements(DB: D1Database, gid: string, uid: string, now: Date): Promise<D1PreparedStatement[]> {
  const s = (sql: string, ...a: unknown[]) => DB.prepare(sql).bind(...a);
  const g = await s("SELECT draw_state d FROM groups WHERE id = ?", gid).first<{ d: string }>();
  if (g?.d !== "drawn" && g?.d !== "locked") return [];
  const { results } = await s("SELECT id, santa_id, giftee_id, sent_at, received_at FROM assignments WHERE group_id = ?1 AND (giftee_id = ?2 OR santa_id = ?2)", gid, uid).all<Row>();
  const sx = results.find((r) => r.giftee_id === uid);
  const xg = results.find((r) => r.santa_id === uid);
  if (!sx && !xg) return [];
  const S = sx?.santa_id, G = xg?.giftee_id;
  if (sx && xg && S && G && S !== G && !settled(sx) && !settled(xg)) {
    // Two different countries (a country not set yet, in a group drawn before there were any, is no obstacle) are as good as a never-pair.
    const blocked = await s("SELECT 1 x FROM assignments WHERE group_id = ?1 AND santa_id = ?3 AND giftee_id = ?2 UNION ALL SELECT 1 FROM never_pair WHERE group_id = ?1 AND ((user_id = ?2 AND other_id = ?3) OR (user_id = ?3 AND other_id = ?2)) UNION ALL SELECT 1 WHERE (SELECT count(DISTINCT country) FROM group_members WHERE group_id = ?1 AND user_id IN (?2, ?3)) = 2", gid, S, G).first();
    if (!blocked)
      return [
        s("DELETE FROM assignments WHERE id = ? AND santa_id = ? AND sent_at IS NULL AND received_at IS NULL", sx.id, S),
        s("DELETE FROM assignments WHERE id = ? AND santa_id = ? AND sent_at IS NULL AND received_at IS NULL", xg.id, uid),
        // If anything changed since the reads (a racing leave, send or join, or a new row naming X), giftee_id is NULL and the NOT NULL constraint rolls the whole batch back;
        // UNIQUE (group_id, santa_id) and UNIQUE (group_id, giftee_id) stop a racing splice and this insert both claiming S or G.
        // handed_on_at only if S has already seen X (R2): a Santa who never opened just sees G as their match.
        s("INSERT INTO assignments (id, group_id, santa_id, giftee_id, handed_on_at) SELECT ?1, ?2, ?3, CASE WHEN NOT EXISTS (SELECT 1 FROM assignments WHERE id IN (?5, ?6) OR (group_id = ?2 AND santa_id = ?4 AND giftee_id = ?3)) " +
          "AND (SELECT count(*) FROM group_members WHERE group_id = ?2 AND user_id IN (?3, ?4)) = 2 AND (SELECT count(DISTINCT country) FROM group_members WHERE group_id = ?2 AND user_id IN (?3, ?4)) < 2 " +
          "AND NOT EXISTS (SELECT 1 FROM assignments WHERE group_id = ?2 AND id NOT IN (?5, ?6) AND (santa_id = ?8 OR giftee_id = ?8)) THEN ?4 END, " +
          "CASE WHEN EXISTS (SELECT 1 FROM group_members WHERE group_id = ?2 AND user_id = ?3 AND opened_match_at IS NOT NULL) THEN ?7 END",
          crypto.randomUUID(), gid, S, G, sx.id, xg.id, now.toISOString(), uid),
      ];
  }
  // Rule 1 (X->G settled: G is fine) or rule 3 (fallback: G may need a backup). S, if any, now has nobody to give to.
  // Only the rows that were read; if any row still names X afterwards (a racing splice or hand-on), draw_state goes NULL and the batch rolls back.
  return [
    s("DELETE FROM assignments WHERE id = ? AND giftee_id = ?", sx?.id ?? null, uid),
    s(`UPDATE assignments SET santa_id = NULL, ${flagBackup("?3")} WHERE id = ?1 AND santa_id = ?2`, xg?.id ?? null, uid, now.toISOString()),
    s("UPDATE groups SET draw_state = CASE WHEN NOT EXISTS (SELECT 1 FROM assignments WHERE group_id = ?1 AND (giftee_id = ?2 OR santa_id = ?2)) THEN draw_state END WHERE id = ?1", gid, uid),
  ];
}
