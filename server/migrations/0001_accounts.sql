-- Accounts, names, sign-ups and sessions: step 1 of docs/login.md, whose tables these
-- are. Applied by tools/deploy/cloudflare.mjs before each deploy, and for
-- cf dev with `pnpm --dir server db:local`.

CREATE TABLE users (
  id           TEXT PRIMARY KEY,          -- random, never shown
  created_at   INTEGER NOT NULL,
  display_name TEXT NOT NULL,             -- as typed; see "Display names"
  used_bytes   INTEGER NOT NULL DEFAULT 0, -- R2 bytes reserved; see "Quota"
  deleted_at   INTEGER,                   -- set when deletion starts; see "Account deletion"
  sockets_closed_at INTEGER,              -- when the relay confirmed closing them; see there
  file_seq     INTEGER NOT NULL DEFAULT 0 -- last change number given to a files row
);

-- Every name that is taken, current or held, in one namespace: the primary
-- key alone makes two claims on a name impossible. A user's current name
-- has held_until NULL; an old name kept for 30 days after a rename has the
-- time it frees. Taking a name is one INSERT; a held name that has expired is
-- deleted first in the same batch.
CREATE TABLE names (
  name_key   TEXT PRIMARY KEY,            -- the folded form; see "Display names"
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  held_until INTEGER                      -- NULL for the current name
);
-- One current name per user; also the index ON DELETE CASCADE looks up by.
CREATE UNIQUE INDEX names_current ON names (user_id) WHERE held_until IS NULL;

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
