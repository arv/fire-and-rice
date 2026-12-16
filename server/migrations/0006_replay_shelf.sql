-- The anonymous replay shelf (server/worker/replayShelf.ts): what the Node
-- server kept as a directory of files, on Cloudflare. Nothing here belongs to
-- an account.

-- One row per recording on the shelf. The row is written before its bytes
-- reach R2 (at shelf/<id>) and deleted only after they are gone, so R2 holds
-- nothing the rows do not name. `ready` turns 1 once the bytes are stored;
-- only ready rows are listed, and the cron pass removes a row still 0 after
-- the grace period, with whatever bytes it may have.
CREATE TABLE shelf_replays (
  id          TEXT PRIMARY KEY,          -- YYYYMMDD-HHMMSSsss-<6 hex>, UTC: sorts by time
  uploaded_ms INTEGER NOT NULL,
  size        INTEGER NOT NULL,          -- of the stored (zstd) bytes, as the shelf's budget counts them
  summary     TEXT NOT NULL,             -- the listing's row, JSON (server/src/shelf.ts, ReplaySummary)
  ready       INTEGER NOT NULL DEFAULT 0
);

-- The uploads each address made in the last hour, for the hourly budget.
-- Written whether or not the upload is then stored; the cron pass deletes
-- rows older than an hour.
CREATE TABLE shelf_uploads (
  addr TEXT NOT NULL,                    -- SHA-256 of the address (an IPv6 one's /64)
  at   INTEGER NOT NULL
);
CREATE INDEX shelf_uploads_addr ON shelf_uploads (addr, at);
