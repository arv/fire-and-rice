-- Settings and campaign progress, kept in the cloud for a signed-in player:
-- step 2 of docs/login.md ("Syncing"), whose tables these are. A setting's
-- key and a mission are bounded by allowlists in src/protocol/sync.ts, so
-- each account holds at most a handful of rows of either.

CREATE TABLE settings (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  key        TEXT NOT NULL,               -- the same key localStorage uses
  value      TEXT NOT NULL,               -- JSON
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);

CREATE TABLE campaign (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mission TEXT NOT NULL,
  done_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, mission)
);
