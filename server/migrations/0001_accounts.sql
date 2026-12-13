-- Accounts, names, sign-ups and sessions: step 1 of docs/login.md, whose tables these
-- are. Applied by tools/deploy/cloudflare.mjs before each deploy, and for
-- cf dev with `pnpm --dir server db:local`.

CREATE TABLE users (
  id           TEXT PRIMARY KEY,          -- random, never shown
  created_at   INTEGER NOT NULL,
  display_name TEXT NOT NULL,             -- as typed; see "Display names"
  name_key     TEXT NOT NULL UNIQUE,      -- the folded form that must be unique
  used_bytes   INTEGER NOT NULL DEFAULT 0, -- R2 bytes reserved; see "Quota"
  deleted_at   INTEGER                    -- set when deletion starts; see "Account deletion"
);

-- Old names kept from others for 30 days after a rename. Taking a name
-- checks both users.name_key and this table (its owner may take it back).
CREATE TABLE name_holds (
  name_key   TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  until      INTEGER NOT NULL
);

-- A first Google sign-in that has not chosen a name yet. The user row is made
-- only when the name is, so every user has one. Rows expire after 30 min.
CREATE TABLE signups (
  token_hash TEXT PRIMARY KEY,            -- SHA-256 of a random token in a short cookie
  kind       TEXT NOT NULL,               -- 'google'
  subject    TEXT NOT NULL,               -- Google `sub`
  return_to  TEXT NOT NULL,               -- the validated path to land on afterwards
  expires_at INTEGER NOT NULL
);

-- One row per way to sign in: a Google identity now, passkeys later.
CREATE TABLE credentials (
  id           TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL,             -- 'google' | 'passkey'
  subject      TEXT NOT NULL,             -- Google `sub`, or passkey credential id
  data         TEXT,                      -- passkey public key and counter; null for Google
  created_at   INTEGER NOT NULL,
  last_used_at INTEGER,
  UNIQUE (kind, subject)
);

-- The cookie holds a random token; only its SHA-256 is stored.
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);
