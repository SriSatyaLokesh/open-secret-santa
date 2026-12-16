ALTER TABLE groups ADD COLUMN group_type TEXT NOT NULL DEFAULT 'in_person' CHECK (group_type IN ('in_person','remote'));
ALTER TABLE groups ADD COLUMN reveal_date TEXT;
ALTER TABLE groups ADD COLUMN grace_days INTEGER NOT NULL DEFAULT 14;
ALTER TABLE groups ADD COLUMN hints_at TEXT;
ALTER TABLE groups ADD COLUMN late_at TEXT; -- null: 48 hours before reveal_at
