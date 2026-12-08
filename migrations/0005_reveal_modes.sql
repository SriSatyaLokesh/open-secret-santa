ALTER TABLE groups ADD COLUMN reveal_mode TEXT NOT NULL DEFAULT 'private' CHECK (reveal_mode IN ('private','party','none'));
ALTER TABLE group_members ADD COLUMN keep_secret INTEGER NOT NULL DEFAULT 0;
