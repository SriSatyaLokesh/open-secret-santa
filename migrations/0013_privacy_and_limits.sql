-- 1 = joined after the current draw.
ALTER TABLE group_members ADD COLUMN joined_late INTEGER NOT NULL DEFAULT 0;
-- How many people have left since the current draw.
ALTER TABLE groups ADD COLUMN left_since_draw INTEGER NOT NULL DEFAULT 0;
