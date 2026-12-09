ALTER TABLE groups ADD COLUMN theme TEXT NOT NULL DEFAULT 'hum' CHECK (theme IN ('hum','christmas','diwali','winter'));
