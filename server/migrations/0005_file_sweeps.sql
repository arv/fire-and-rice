-- Where the cleanup pass's sweep of R2 (server/worker/fileCleanup.ts) stopped
-- in each slice of accounts: the last key it read. The next run of that slice
-- goes on after it, so a slice too large for one run is still swept to its
-- end; a sweep that reaches the end removes its row and starts over.
CREATE TABLE file_sweeps (
  slice TEXT PRIMARY KEY,                -- the first digit of the account ids
  after TEXT NOT NULL                    -- the last R2 key the sweep read
);
