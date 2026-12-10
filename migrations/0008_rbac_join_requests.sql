-- Join requests wait here for an admin; only approved people get a group_members row.
CREATE TABLE join_requests (
  group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_at TEXT NOT NULL,
  PRIMARY KEY (group_id, user_id)
);
-- 1 = an admin has restricted this member: every group read and action is refused.
ALTER TABLE group_members ADD COLUMN restricted INTEGER NOT NULL DEFAULT 0;
