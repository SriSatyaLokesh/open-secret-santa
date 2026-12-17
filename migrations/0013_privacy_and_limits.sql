-- 1 = joined after the current draw.
ALTER TABLE group_members ADD COLUMN joined_late INTEGER NOT NULL DEFAULT 0;
-- How many people have left since the current draw.
ALTER TABLE groups ADD COLUMN left_since_draw INTEGER NOT NULL DEFAULT 0;
-- When an admin last opened all cards to the group. Stays after they are closed.
ALTER TABLE groups ADD COLUMN cards_opened_at TEXT;
UPDATE groups SET cards_opened_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE open_cards = 1;
-- Where a person's gift is sent. People are only matched within one country. NULL = not chosen yet.
ALTER TABLE group_members ADD COLUMN country TEXT CHECK (country IN ('IN', 'US'));
ALTER TABLE join_requests ADD COLUMN country TEXT CHECK (country IN ('IN', 'US'));
