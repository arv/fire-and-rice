-- The player's picture (docs/login.md, "The picture"): Google's, copied at
-- sign-in and served from this site, so no page of the game ever loads it
-- from Google. Nothing else of the Google profile is kept.

-- A first sign-in keeps the picture's address until its name is chosen, then
-- the row goes, as it always did.
ALTER TABLE signups ADD COLUMN picture TEXT;  -- Google's picture URL, or NULL

CREATE TABLE avatars (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,               -- image/jpeg | image/png | image/webp
  data       TEXT NOT NULL,               -- the bytes, base64; at most 32 KB of them
  hash       TEXT NOT NULL,               -- of the bytes: the version in its URL
  updated_at INTEGER NOT NULL
);
