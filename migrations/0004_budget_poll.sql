ALTER TABLE groups ADD COLUMN poll_options TEXT;
CREATE TABLE budget_votes (group_id TEXT NOT NULL, user_id TEXT NOT NULL, choice INTEGER NOT NULL,
  PRIMARY KEY (group_id, user_id), FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE);
