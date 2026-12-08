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
  const fewer = s("UPDATE groups SET participants_at_draw = participants_at_draw - 1 WHERE id = ?", gid);
  const S = sx?.santa_id, G = xg?.giftee_id;
  if (sx && xg && S && G && S !== G && !settled(sx) && !settled(xg)) {
    const blocked = await s("SELECT 1 x FROM assignments WHERE group_id = ?1 AND santa_id = ?3 AND giftee_id = ?2 UNION ALL SELECT 1 FROM never_pair WHERE group_id = ?1 AND ((user_id = ?2 AND other_id = ?3) OR (user_id = ?3 AND other_id = ?2))", gid, S, G).first();
    if (!blocked)
      return [
        s("DELETE FROM assignments WHERE id = ? AND santa_id = ? AND sent_at IS NULL AND received_at IS NULL", sx.id, S),
        s("DELETE FROM assignments WHERE id = ? AND santa_id = ? AND sent_at IS NULL AND received_at IS NULL", xg.id, uid),
        // If anything changed since the reads (a racing leave, send or join), giftee_id is NULL and the NOT NULL constraint rolls the whole batch back.
        s("INSERT INTO assignments (id, group_id, santa_id, giftee_id, handed_on_at) SELECT ?1, ?2, ?3, CASE WHEN NOT EXISTS (SELECT 1 FROM assignments WHERE id IN (?5, ?6) OR (group_id = ?2 AND santa_id = ?4 AND giftee_id = ?3)) " +
          "AND (SELECT count(*) FROM group_members WHERE group_id = ?2 AND user_id IN (?3, ?4)) = 2 THEN ?4 END, ?7",
          crypto.randomUUID(), gid, S, G, sx.id, xg.id, now.toISOString()),
        fewer,
      ];
  }
  // Rule 1 (X->G settled: G is fine) or rule 3 (fallback: G needs a backup). S, if any, now has nobody to give to.
  return [
    s("DELETE FROM assignments WHERE group_id = ? AND giftee_id = ?", gid, uid),
    s("UPDATE assignments SET santa_id = NULL, backup_needed = backup_needed OR (sent_at IS NULL AND received_at IS NULL) WHERE group_id = ? AND santa_id = ?", gid, uid),
    fewer,
  ];
}
