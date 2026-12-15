-- Saved games (and, at step 4, replays) kept in the cloud for a signed-in
-- player: step 3 of docs/login.md ("Syncing", "Uploads and quota"), whose
-- table this is. The bytes are in R2 at u/<userId>/<kind>/<id>, compressed;
-- a row is written before its bytes, so R2 never holds an object D1 does not
-- know about. users.used_bytes and users.file_seq came with 0001.

-- The highest seq of a tombstone the cleanup pass removed: a listing from
-- before it cannot show every delete, and is answered in full instead.
ALTER TABLE users ADD COLUMN purged_seq INTEGER NOT NULL DEFAULT 0;

-- A file is known by a random id the device gives it, not by its name or
-- its bytes. A deleted file's id is never used again.
CREATE TABLE files (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,               -- 'save' | 'replay'
  id         TEXT NOT NULL,               -- random UUID; the R2 key's last part
  hash       TEXT NOT NULL,               -- SHA-256 of the stored (compressed) bytes
  name       TEXT NOT NULL,               -- the OPFS name it was uploaded under, for display
  size       INTEGER NOT NULL,            -- the stored (compressed) bytes; what the quota counts
  codec      TEXT NOT NULL,               -- how the bytes are compressed: 'zstd'
  meta       TEXT,                        -- the head a list row shows
  state      TEXT NOT NULL,               -- 'uploading' | 'ready' | 'deleting' | 'deleted'
  seq        INTEGER NOT NULL,            -- the account's change number of this row's last change
  created_at INTEGER NOT NULL,
  deleted_at INTEGER,                     -- tombstone time, so other devices delete too
  PRIMARY KEY (user_id, kind, id)
);
-- The listing, paged by change number.
CREATE INDEX files_seq ON files (user_id, seq);
-- The cleanup pass: every row that is not simply there.
CREATE INDEX files_pending ON files (state, created_at) WHERE state <> 'ready';
