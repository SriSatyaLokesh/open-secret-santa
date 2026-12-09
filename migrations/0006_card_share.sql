ALTER TABLE group_members ADD COLUMN card_share TEXT NOT NULL DEFAULT 'santa' CHECK (card_share IN ('santa','projects','group'));
