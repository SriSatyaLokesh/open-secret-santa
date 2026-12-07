CREATE TABLE users (id TEXT PRIMARY KEY, google_sub TEXT NOT NULL UNIQUE, email TEXT NOT NULL, name TEXT NOT NULL,
  accepted_terms_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, code TEXT NOT NULL UNIQUE,
  budget_min INTEGER NOT NULL, budget_max INTEGER NOT NULL, house_rules TEXT NOT NULL DEFAULT '',
  exchange_date TEXT NOT NULL, timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata', reveal_at TEXT NOT NULL,
  game_on INTEGER NOT NULL DEFAULT 1,
  draw_state TEXT NOT NULL DEFAULT 'open' CHECK (draw_state IN ('open','drawn','locked','revealed')),
  participants_at_draw INTEGER, revealed_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE group_members (group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin','member')), sat_out INTEGER NOT NULL DEFAULT 0,
  game_opt_out INTEGER NOT NULL DEFAULT 0, leaderboard_opt_in INTEGER NOT NULL DEFAULT 0,
  opened_match_at TEXT, joined_at TEXT NOT NULL, PRIMARY KEY (group_id, user_id));
CREATE TABLE projects (id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE, name TEXT NOT NULL);
CREATE UNIQUE INDEX projects_group_name ON projects (group_id, lower(name));
CREATE TABLE member_projects (group_id TEXT NOT NULL, user_id TEXT NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (group_id, user_id, project_id), FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE);
CREATE TABLE member_cards (group_id TEXT NOT NULL, user_id TEXT NOT NULL, about TEXT NOT NULL DEFAULT '',
  allergies TEXT NOT NULL DEFAULT '', please_no TEXT NOT NULL DEFAULT '', address TEXT,
  PRIMARY KEY (group_id, user_id), FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE);
CREATE TABLE wishlist_items (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, user_id TEXT NOT NULL, title TEXT NOT NULL,
  link TEXT, price INTEGER, notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL,
  FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE);
CREATE TABLE claims (item_id TEXT PRIMARY KEY REFERENCES wishlist_items(id) ON DELETE CASCADE,
  santa_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at TEXT NOT NULL);
CREATE TABLE never_pair (group_id TEXT NOT NULL, user_id TEXT NOT NULL, other_id TEXT NOT NULL,
  PRIMARY KEY (group_id, user_id, other_id), FOREIGN KEY (group_id, user_id) REFERENCES group_members(group_id, user_id) ON DELETE CASCADE);
CREATE TABLE assignments (id TEXT PRIMARY KEY, group_id TEXT NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  santa_id TEXT REFERENCES users(id) ON DELETE SET NULL, giftee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sent_at TEXT, hint_on_send TEXT, received_at TEXT, received_note TEXT,
  guessed_correct_at TEXT, backup_needed INTEGER NOT NULL DEFAULT 0, thread_closed INTEGER NOT NULL DEFAULT 0,
  UNIQUE (group_id, giftee_id), UNIQUE (group_id, santa_id));
CREATE TABLE messages (id TEXT PRIMARY KEY, assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('santa','giftee')),
  kind TEXT NOT NULL CHECK (kind IN ('hint','question','answer','guess')),
  body TEXT NOT NULL DEFAULT '', guess_member_id TEXT, guess_correct INTEGER,
  hidden INTEGER NOT NULL DEFAULT 0, reported INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX messages_assignment ON messages (assignment_id, sender_role);
