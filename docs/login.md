# Login and cloud saves — design

Status: agreed design. Steps 1–4 of the build order are built: sign-in,
settings and campaign sync, saved games with R2 and the quota, and
replays. Passkeys are not.

## Decisions so far

- **Login is optional.** Signed out, the game works exactly as today: settings
  and campaign progress in localStorage, saves and replays as OPFS files.
- **An account keeps four things in the cloud:** settings, campaign progress,
  saved games and replays. They follow the player between devices.
- **Google first, passkeys next.** One account can hold several ways to sign
  in, so a passkey is later added to the same account rather than making a
  second one.
- **Signed-in players have a display name** that shows in the lobby, on
  seats and in chat.

## What exists today

| Data | Where | Shape |
| --- | --- | --- |
| View and audio settings | localStorage via `stashGet`/`stashSet` (`src/account/viewSettings.ts`, `src/audio/settings.ts`) | one JSON value per key |
| Campaign progress | localStorage (`src/ui/campaign.ts`) | a JSON list of finished mission keys; only ever grows |
| Saved games | OPFS `/saves` (`src/account/saveStore.ts`) | one file per save, named by the time it was written, never rewritten |
| Replays | OPFS `/replays` (`src/account/replayStore.ts`) | same: one immutable file each |
| Anonymous replay upload | `src/account/replayUpload.ts` → the Worker's `server/worker/replayShelf.ts` | silent, best effort; see "The anonymous replay shelf" |

Every piece is either a small value or an immutable, timestamp-named file.
That makes syncing simple: files are copied, never merged.

## Where it lives on Cloudflare

- **D1** (SQLite) for accounts, sessions, settings, campaign progress and the
  list of each player's files.
- **R2** for the save and replay files themselves (a big village is
  megabytes), at `u/<userId>/<kind>/<fileId>`. The anonymous replay shelf
  keeps its recordings in the same bucket at `shelf/<id>`, outside every
  account's prefix (see "The anonymous replay shelf").

### Tables

```sql
CREATE TABLE users (
  id           TEXT PRIMARY KEY,          -- random, never shown
  created_at   INTEGER NOT NULL,
  display_name TEXT NOT NULL,             -- as typed; see "Display names"
  used_bytes   INTEGER NOT NULL DEFAULT 0, -- R2 bytes reserved; see "Quota"
  deleted_at   INTEGER,                   -- set when deletion starts; see "Account deletion"
  sockets_closed_at INTEGER,              -- when the relay confirmed closing them; see there
  file_seq     INTEGER NOT NULL DEFAULT 0, -- last change number given to a files row
  purged_seq   INTEGER NOT NULL DEFAULT 0 -- highest seq of a tombstone the cleanup removed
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

-- Relay sockets still to be closed, written in the same batch that ends a
-- session (sign-out) or an account (deletion), and deleted only once the
-- relay confirms the close. The cron pass retries whatever is left.
CREATE TABLE revocations (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL,               -- no foreign key: it outlives the user row
  session    TEXT,                        -- sessions.id, or NULL for every session of the user
  created_at INTEGER NOT NULL
);

-- A first Google sign-in that has not chosen a name yet. The user row is made
-- only when the name is, so every user has one. Rows expire after 30 min.
CREATE TABLE signups (
  token_hash TEXT PRIMARY KEY,            -- SHA-256 of a random token in a short cookie
  kind       TEXT NOT NULL,               -- 'google'
  subject    TEXT NOT NULL,               -- Google `sub`
  return_to  TEXT NOT NULL,               -- the validated path to land on afterwards
  expires_at INTEGER NOT NULL,
  picture    TEXT                         -- Google's picture URL, until the name is chosen (0002)
);

-- The player's picture, copied from Google at sign-in (0002); see "The picture".
CREATE TABLE avatars (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,               -- image/jpeg | image/png | image/webp
  data       TEXT NOT NULL,               -- the bytes, base64; at most 32 KB of them
  hash       TEXT NOT NULL,               -- of the bytes: the version in its URL
  updated_at INTEGER NOT NULL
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
  id           TEXT NOT NULL UNIQUE,      -- random, not secret: names the session to the relay
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL
);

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

-- A file is known by a random id the device gives it when the file is
-- written, not by its name (names are stamped to the second, so two devices
-- can make the same one) and not by its bytes (the same bytes saved twice
-- are two files on the shelf, deleted one at a time). A deleted file's id is
-- never used again.
CREATE TABLE files (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,               -- 'save' | 'replay'
  id         TEXT NOT NULL,               -- random UUID; the R2 key's last part
  hash       TEXT NOT NULL,               -- SHA-256 of the stored (compressed) bytes; see "Compression"
  name       TEXT NOT NULL,               -- the OPFS name it was uploaded under, for display
  size       INTEGER NOT NULL,            -- of the stored (compressed) bytes, as the quota counts them
  codec      TEXT NOT NULL,               -- how the stored bytes are compressed: 'zstd' (0004)
  meta       TEXT,                        -- the head a list row shows
  state      TEXT NOT NULL,               -- 'uploading' | 'ready' | 'deleting' | 'deleted'
  seq        INTEGER NOT NULL,            -- the account's change number of this row's last change
  created_at INTEGER NOT NULL,
  deleted_at INTEGER,                     -- tombstone time, so other devices delete too
  PRIMARY KEY (user_id, kind, id)
);
```

Of the Google account only its `sub` (a stable account number) and its
picture are stored, never the email address or the Google name.

## Signing in with Google

**The service worker steps aside.** Today `src/app/sw.js` answers every
page navigation with the cached app shell. `/auth/*` navigations must
reach the Worker, so the worker's fetch handler returns early for
`/auth/` paths, as it already does for `/art/`, and never caches them. The
name form after a first sign-in is an ordinary page of the app (the callback
redirects to `/?signup`), and `/api/*` calls are plain fetches that also
pass through uncached.

**The Worker runs first for them.** Static assets are served before the
Worker unless a path is listed in `runWorkerFirst` in
`server/cloudflare.config.ts`, which today lists only `/relay`, `/relay/*`
and `/health`. Login adds `/auth/*` and `/api/*` there, and
`server/worker/index.ts` dispatches them to the auth and API handlers
before its fall-through to `ASSETS`; an unknown `/api/*` path answers 404
JSON, never the app shell. The exception is `/api/all-replays` and below,
the anonymous replay shelf (`src/account/replayUpload.ts`,
`server/worker/replayShelf.ts`): the Worker dispatches that prefix to the
shelf, ahead of the account API, never to the account routes' 404. It reads
no cookie and belongs to no account (see "The anonymous replay shelf").

Server-side OAuth 2.0 authorization-code flow with PKCE, all in the Worker:

1. **`GET /auth/google?return=/path`** makes a random `state` and PKCE
   verifier and keeps them, with the return path, in a 10-minute
   `__Host-oauth` cookie, then redirects to Google asking for `openid profile`
   (`profile` only for the picture; the name it also brings is never read). The
   return path is checked here: it must start with a single `/` (not `//` or
   `/\`), and anything else becomes `/`. The callback never reads a return
   address from its own query or from `Referer`, so it cannot be turned into
   an open redirect.
2. **`GET /auth/google/callback`** checks `state`, trades the code (with the
   verifier and the client secret) for tokens at Google's token endpoint, and
   checks the ID token before reading `sub`: `iss` is
   `https://accounts.google.com` (or `accounts.google.com`), `aud` is our
   client ID, and `exp` has not passed. The token comes straight from
   Google's token endpoint over TLS, which OpenID Connect accepts in place of
   checking its signature against Google's keys; if the token ever arrives
   any other way, the signature must be checked too.
3. If a `credentials` row for `('google', sub)` exists, it creates a
   session, sets the cookie and redirects to the stored return path.
   Otherwise this is a first sign-in: it writes a `signups` row and a
   30-minute `__Host-signup` cookie holding its token, then redirects to the
   name form. Nothing is in `users` yet.
4. **`POST /api/signup`** with the chosen name makes the user, the Google
   credential and a session in one D1 batch, deletes the `signups` row and
   lands on the return path. If the name was just taken, nothing is written
   and the form says so. A sign-up abandoned at the form simply expires.
5. **`GET /api/me`** answers `{signedIn: false}` or the account summary,
   with `avatar`, the picture's address, when there is one.
   **`POST /auth/logout`** deletes the session row and clears the cookie.

All three cookies (`__Host-session`, `__Host-oauth`, `__Host-signup`) are
`HttpOnly; Secure; SameSite=Lax; Path=/` with no `Domain`, so scripts cannot
read them and no other host receives them. The signup token, like the
session token, is a random secret stored in D1 only as its SHA-256, and is
deleted when used. The session lasts 90 days, renewed when used. Every state-changing `/api/*` request
must carry an `Origin` header that matches the site, which with
`SameSite=Lax` blocks cross-site forgery.

### The picture

The ID token carries `picture`, an address on `*.googleusercontent.com`,
once the `profile` scope is asked for. The page never loads it from Google:
it is cross-origin isolated (COEP `require-corp`), which a hot-linked image
may fail, and every view of the menu would tell Google. So the Worker copies
it (`server/worker/avatar.ts`):

- **When.** At every sign-in of an existing account, and once a first
  sign-in has chosen its name (until then the address waits on the
  `signups` row, which goes when the account is made, or after it expires
  at the next Google sign-in of anyone, which sweeps expired sign-ups). No
  picture in the token deletes the stored one; an address that is refused
  or a fetch that fails keeps it. A picture that cannot be stored never
  stops the sign-in.
- **What.** Only an https address on Google's picture host is fetched, no
  redirect followed,
  asked for at 96 px (`=s96-c`), within 3 seconds, and kept only if it is
  JPEG, PNG or WebP of at most 32 KB, counted as it streams.
- **Served** at **`GET /api/me/avatar?v=<hash>`**, the signed-in player's
  own picture only (401 signed out, 404 none), with
  `Cross-Origin-Resource-Policy: same-origin` and `nosniff`. The service
  worker leaves `/api/` alone, so it is never in Cache Storage. The browser's
  HTTP cache may hold it, as `private, no-cache` with an `ETag` (the hash of
  the bytes, as in `v`): every use asks the server first, which answers 304
  for a current copy, and only with the session. So a copy left behind after
  signing out is never shown again; the server answers that browser 401.
- **No picture**, or one that will not load: the start screen's account
  button shows its person glyph, which lies under the picture.

Google setup (done once, by Erik): a Google Cloud OAuth client of type
"Web application" with redirect URIs
`https://fireandrice.app/auth/google/callback` and
`http://localhost:8787/auth/google/callback`. The client ID goes in the
Worker config; the client secret is a Worker secret. The OAuth consent
screen lists the `openid` and `profile` scopes (both non-sensitive).

## Syncing

The local copy stays the one the game reads and writes, so play never waits
on the network and works offline. A small sync module in the client mirrors
it while signed in.

**Each account has its own local copy.** localStorage and OPFS belong to the
origin, not to a player, so they are split by owner. Signed out, the game
uses the guest store, exactly today's keys and directories. Signed in, it
uses the account's: OPFS under `/u/<userId>/saves` and `/u/<userId>/replays`,
and localStorage keys prefixed `u:<userId>:`. Signing out switches back to
the guest store and leaves the account's local copy in place for the next
sign-in, so nothing of one account is ever shown to, or uploaded into,
another. (A shared computer can remove it with "Sign out and forget this
device".)

One small module, the active-account store, owns this choice: it knows
which account is active (or none) and hands every storage user its key
prefix and OPFS directories. The settings modules, campaign progress, the
save and replay stores, the map editor's drafts and slots
(`serf-editor-draft`, `serf-editor-maps`, `serf-editor-draft-slot` in
`src/editor/storage.ts`), the seat stash, and the short-lived stores (the
`serf-load-pending` sessionStorage handoff and the `replay-scratch` OPFS
directory) all go through it instead of naming fixed keys. A switch also
clears the short-lived stores, so a world carried across a reload never
lands in the next account.

**Boot knows the account before anything reads storage.** The settings
modules read localStorage as soon as they load, before `/api/me` could
answer. So the active account is also kept in a plain localStorage key,
`active-account` (the user id, or absent for a guest), written at sign-in
and cleared at sign-out. The page's entry module reads it synchronously and
sets up the active-account store before it imports any module that touches
storage. `/api/me` then confirms it; if the server's account differs (the
session expired, or another tab switched), the entry clears or rewrites the
key and reloads before anything is synced.

Signing in and signing out reload the page, so every module starts fresh
from the new account's data and no live value from the old one survives.
The session cookie is shared by every tab, so the switch is broadcast on a
`BroadcastChannel` and every other open tab reloads too.

The real guard is on the server. Every sync request, reading or writing,
carries an `X-Account` header naming the account that owns the local store
it came from. The server compares it with the account of the session cookie
on that same request and refuses it (409) if they differ; the client then
stops syncing and reloads. So a tab that missed the broadcast, or raced a
sign-in in another tab, can never send one account's data under another's
session, because the check and the write are the same request.

The relay's rejoin token (`sengoku-seat`, `src/net/lobbyClient.ts`) is
account data too: it lives under the same prefix, so one account never sees
another's. The relay also binds each seat to the account that took it, and
refuses a rejoin whose session is a different account (or a guest rejoining
an account's seat).

- **Settings:** the newest write wins. `updated_at` is the server's clock
  when the write arrives, never the device's, so a device with a wrong
  clock cannot win or lose unfairly. A setting changed while offline is
  marked dirty locally. Each sync **pushes first, then pulls**: it sends
  every dirty setting (`PUT /api/settings/:key`, which then counts as the
  newest), clears the mark only when the server accepts it, and only then
  applies `GET /api/settings`. So an offline change is never overwritten by
  the pull that follows it.
- **Campaign progress:** a union. A mission finished on any device is done
  everywhere. `PUT /api/campaign/:mission`, `GET /api/campaign`. Finishing
  offline is queued and pushed the same way, before the pull.
- **Bounds.** Settings keys must be one of the client's known settings keys
  (an allowlist in shared code, today the view and audio settings), each
  value at most 4 KB of JSON. Mission ids must be ones the campaign defines.
  Anything else is refused before D1 is written, so settings and campaign
  rows are bounded by those lists.
- **Saves and replays:** files are never edited, so there is nothing to
  merge. Each local file has a random id, given when it is written and kept
  in the account's local sync index beside the files (a downloaded file
  keeps the id it came with). The index lives in localStorage under the
  account's prefix, one `file:<kind>:<name>` key per file holding its id
  and whether the server has it; a file that has no entry (written before
  sync existed, or copied in from the guest store) gets its id at the next
  sync. Each sync lists `GET /api/files` once for both kinds (live files
  and tombstones), paged by change number: `?since=<seq>`
  answers the rows with a larger `seq`, at most 500, in `seq` order, and the
  device stores the last `seq` it saw. Every change to a `files` row
  (insert, state change, tombstone) takes the next number in the same D1
  batch: first `UPDATE users SET file_seq = file_seq + 1 WHERE id = ?`, then
  the statement that writes the row sets `seq = (SELECT file_seq FROM users
  WHERE id = ?)`. A D1 batch runs its statements in order as one
  transaction, so the subquery reads the number just taken, and a crash
  leaves neither change. No value is passed between statements. (The
  reserve is the one batch in the other order; see "Uploads and quota".) Numbers are per
  account and strictly increasing, so two devices' changes at the same
  moment still get distinct, ordered numbers, and a device never misses one.
  The listing leaves out `uploading` rows (they are not files yet) but
  still counts them in its paging: each page answers `seq`, the number to
  ask from next, and `more`, true when the page was full. The device saves
  its `seq` after every row it applies, so a sync cut short resumes there.
  Then it first deletes locally every file whose id is
  tombstoned, then copies whatever one side has and the other lacks,
  matching by id.
  - **Replays are fetched when opened.** Every decided match files a
    replay unasked, and few are watched again, so a device does not
    download the account's replays as it does saves. The listing notes
    each replay the device lacks in the account's local sync index (a
    `file-cloud:replay:<id>` key with its name, hash, size, codec and
    `meta`), and the replay list shows it beside the device's own, from
    its `meta` (`{"replayVersion": n}`, so a replay from another build is
    marked as one). Opening it downloads it as a sync would (checked
    against the listed hash, under a free name), keeps it, and then plays
    it; offline, the row stays for another try, and a replay deleted
    meanwhile (404) leaves the list. A tombstone, or a full listing that
    no longer has it, removes the note. Deleting a replay that is only in
    the account is owed to the server like any delete, and reaches every
    device. Noting a replay and deleting one take the same lock, so a
    listing already on its way never notes back a replay just deleted.
    One fetched while a listing that names it lands may be noted again;
    the list never shows a note whose id is here, and the next sync
    forgets it.
  - **Download:** `GET /api/files/:kind/:id` streams the bytes. It looks
    only under the signed-in user's own rows and R2 prefix, and answers 404
    for another account's id, a tombstone or a file still uploading. The
    client checks the bytes against the listed hash. A file downloaded under
    a name the device already uses gets the local store's usual suffix.
  - **Upload:** `PUT /api/files/:kind/:id`, with the name, hash and size in
    headers; see "Uploads and quota".
  - **Delete:** `DELETE /api/files/:kind/:id` tombstones the row, so the
    other devices delete it too. On the device, deleting a file and each
    step of a sync that reads or changes a local file and its index entry
    take one lock (Web Locks, one per account and kind), so a sync never
    reads a file mid-delete, and never removes one the player has just
    saved under a deleted file's name; no request to the server is made
    holding it. A tombstoned id stays deleted: a `PUT` of
    it is refused, so a deleted file never comes back. Saving the same bytes
    again makes a new file with a new id.
  - **Tombstones expire** after 180 days, when the cleanup pass removes
    `deleted` rows and raises `users.purged_seq` to the highest `seq` it
    removed. A listing whose `since` is below `purged_seq` cannot be trusted
    to show every delete, so the server answers it with `full: true` and the
    complete list of live files instead. The device then reconciles fully:
    it downloads what it lacks and, for any local file the server does not
    list, does not upload it but asks the player whether to put it back,
    since it may have been deleted elsewhere. A file put back gets a new id and is uploaded as
    a new file, so an old id is still never reused.
- **First sign-in on a device that already has guest data:** ask once,
  "Keep this device's saves, progress and settings in your account?" Yes
  copies the guest store into the account's local copy, which then uploads;
  no leaves it as guest data. Only guest data is ever offered, never another
  account's. Saved games are answered apart from progress and settings
  (`guest-saves-answered` beside `guest-data-answered`), so an account that
  answered before saves synced is asked once more, about its saves only.
  Replays joined at step 4 the same way (`guest-replays-answered`): replays
  kept in the shared `/replays` by a build before step 4, while signed in,
  are guest data now, and are offered once like any other.
  A guest save or replay whose name and free variants the account already uses is
  copied under a name of its own, as a download is; a guest file under a
  name no build writes can never be read, so it is neither offered nor
  waited on. A save that fails to copy for a moment keeps the question open.

**Uploads and quota.** A per-account quota of 500 MB caps R2 use. The
`files` row is the record of every byte in R2, and it is written before the
bytes, so R2 never holds an object D1 does not know about:

0. **Check the request.** `kind` must be `save` or `replay` and `id` a
   lowercase UUID, on every file route (list, download, upload, delete);
   anything else answers 404 before D1 or R2 is touched. The declared size must be a whole number from 1
   to 500 MB, and the hash 64 hex digits; anything else is refused (400) before D1
   is touched. So are a name outside `[A-Za-z0-9_ .()-]{1,64}`, a codec the
   server does not know, and a `meta` over 512 bytes. These checks read only
   the request, so they come before the session is looked up; then a missing
   session answers 401 and a wrong `X-Account` 409. An account may hold at most 2,000 rows of each kind,
   tombstones included, and uploads are rate-limited per account (30 a
   minute), so tiny files cannot fill D1 or bloat every sync.
1. **Reserve.** One D1 batch inserts the row as `uploading` and adds its
   declared size to `used_bytes`, but only if the new total stays within
   500 MB and the user is not being deleted. The insert comes first here:
   it is an `INSERT ... SELECT` from the user's row that writes nothing when
   the checks fail (or the id exists), with `seq = file_seq + 1`; then
   `UPDATE users SET file_seq = file_seq + 1, used_bytes = used_bytes + ?
   WHERE EXISTS` a row of this user with `seq = users.file_seq + 1`. So the
   number and the bytes are taken only if the row was written, without
   passing a value between statements, and every row's `seq` is at most
   `file_seq` once the batch ends. If a row with that id already
   exists, nothing is reserved: `ready` answers "already have it" only if its stored hash and size equal the declared ones, and "conflict" (the device gives its file a new id) otherwise;
   `uploading` answers "busy, try later", and `deleting` or `deleted`
   answers "deleted". If no row was written for lack of room, the upload is
   refused (507) and the game says so: the save still happens on the
   device, and the account menu says the account is full until a delete
   makes room. Room is kept apart per kind on the device (`files-full:<kind>`):
   too many replays never tells the player their saves will not fit. The answers are 201 stored, 200 already have it, 412
   conflict, 423 busy, 410 deleted, 507 full or too many files, and 422
   when the bytes did not match.
2. **Stream** into R2 at the row's key. Exactly the declared number of
   bytes must arrive. A stream that goes past the declared size, ends short
   of it, or is still running after 30 minutes fails as a whole: nothing it
   sent is kept, not even a prefix that happens to match the hash.
3. **Finish.** If the stored hash and size match, the row becomes `ready`
   with `UPDATE ... WHERE state = 'uploading'`. If not, or if the write
   failed, the object is deleted, then the row is deleted and its size given
   back.

**Deleting a file** moves the row from `ready` to `deleting` with a
conditional `UPDATE ... WHERE state = 'ready'` (a tombstone the other devices
see), deletes the R2 object, and only once R2 confirms sets it to `deleted`
and gives the size back. A delete of a row still `uploading` is refused with
"busy, try later", and the device retries on its next sync, after it has
downloaded and uploaded everything else; so a delete
never runs while bytes for that id are being written, and quota is never
freed for bytes that still exist. Because ids are never reused, there is no
way back from `deleting` or `deleted`.

A cleanup pass on the cron trigger (hourly) repairs anything a crash left between the
steps: an `uploading` row older than an hour is finished if its R2 object is
complete and dropped (with its refund) if not; a `deleting` row has its
delete retried. Each run also takes one sixteenth of the accounts, those
whose id starts with the hex digit of the hour mod 16, lists their R2
prefixes (up to 20 pages a run, going on after the last key the slice's
previous run read, kept in `file_sweeps`, and from the start again once a
sweep reaches the end) against the rows and deletes any object with
no row that was written a day or more before (a newer one may be a retry of
a failed upload whose row the sweep has not seen), then recomputes their
`used_bytes`. It recomputes
`used_bytes` in a single statement, `UPDATE users SET used_bytes = (SELECT
COALESCE(SUM(size), 0) FROM files WHERE user_id = ? AND state IN ('uploading', 'ready',
'deleting')) WHERE id = ?`. D1 runs each statement alone, so no reservation
or refund can land between the sum and the write and be lost.

### Compression

A file is stored in R2 compressed with zstd, level 9, and the row's
`codec` says so; a new codec, or a dictionary, would be a new `codec`
value, so every stored file keeps saying how to read it. The quota, `size`
and `hash` all count the compressed bytes: the hash is SHA-256 of what R2
holds, so R2 checks it on the write (`put` with `sha256`) and the server
never decompresses anything, and the client checks a download before it
decodes it. The local OPFS copy stays plain JSON, so the save list still
reads only a file's head; the client compresses on upload and decompresses
on download, on the main thread (about 20 ms for a late-game save).

Measured on real saves (AI matches on hard, from the start to 75 minutes
in, 0.4 to 1.3 MB of JSON), in Chromium:

| Codec | Late save, 1,343,093 B | Small save, 413,719 B | Compress, late |
| --- | --- | --- | --- |
| gzip (CompressionStream) | 87,011 | 9,122 | 20 ms |
| brotli 5 (wasm) | 72,017 | 8,033 | 44 ms |
| brotli 11 (wasm) | 54,796 | 6,220 | 2,332 ms |
| zstd 9 (wasm) | 66,460 | 8,155 | 21 ms |
| zstd 19 (wasm) | 58,613 | 6,719 | 424 ms |

Why zstd 9: browsers' CompressionStream has only gzip and deflate, so
anything better is wasm, and zstd's (80 KB gzipped) is a fifth of
brotli's (500 KB). At the same cost as gzip it is 11–24 % smaller; the
slower levels save more but take long enough to need a worker. A trained
dictionary made the files larger, also on saves held out of training,
because a save's bulk is its own map, not shared text.

The anonymous replay upload stays as it is: it is a training set, not the
player's shelf. A signed-in player's replays also go to their account.

### The anonymous replay shelf

Every match a client plays to a decision, and every solo match walked out
of after 30 seconds, posts its recording to `/api/all-replays`, signed in
or not, silently and without waiting for the answer
(`src/account/replayUpload.ts`). It ran on Railway (`server/src/replayApi.ts`)
and is ported to the Worker (`server/worker/replayShelf.ts`) with the same
routes, bodies and answers: the client did not change.

| route | what |
| --- | --- |
| `POST /api/all-replays?source=…&ending=…` | file a match's recording: 201 `{id}`, 400 not a replay, 413 too large, 429 over the hour's budget, 500 storage |
| `GET /api/all-replays` | `{replays: [summary…]}`, newest first |
| `GET /api/all-replays/<id>` | one recording, as playback reads it |

The body is screened with `parseReplay` and what is kept is that parse
written out again. The rules that do not depend on where the shelf runs
(ids, the summary, the two labels, the limits) are `server/src/shelf.ts`,
shared with the Node server.

**Storage.** The recording is compressed with zstd at level 9, the level
account files use (see "Compression"), and stored in R2 at `shelf/<id>`. The
client's codec (`src/account/fileCodec.ts`) is wasm, and a Worker may not
compile WebAssembly from bytes, so the Worker compresses with the runtime's
own zstd (`node:zlib`); the frames are the same format. The shelf hands a
recording back decompressed, as plain JSON, as Railway did. A recording at
the 8 MB cap (7.3 MB of JSON) takes about 130 ms to screen, 26 ms to write
out and 48 ms to compress, and stores in 0.3 MB.

The listing lives in D1 (migration 0006):

```sql
CREATE TABLE shelf_replays (
  id          TEXT PRIMARY KEY,          -- YYYYMMDD-HHMMSSsss-<6 hex>, UTC: sorts by time
  uploaded_ms INTEGER NOT NULL,
  size        INTEGER NOT NULL,          -- of the stored (zstd) bytes
  summary     TEXT NOT NULL,             -- the listing's row, JSON
  ready       INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE shelf_uploads (             -- the hourly budget
  addr TEXT NOT NULL,                    -- SHA-256 of the address (an IPv6 one's /64)
  at   INTEGER NOT NULL
);
```

A row is written before its bytes and becomes `ready` once R2 has them;
only ready rows are listed. Taking a recording off the shelf deletes its
bytes first and its row after, so R2 never holds bytes no row names, and a
failure of R2 leaves the row to be tried again. The hourly cron pass removes
a row still not ready five minutes after its upload, with whatever bytes it
has, deletes budget rows older than an hour, and prunes.

**Limits**, all carried over from Railway:

| limit | Railway | Worker |
| --- | --- | --- |
| body | 8 MB, refused unread past it | the same: a declared length past it is refused unread, a streamed body as soon as it passes |
| uploads per address | 20 an hour, in the process's memory (a deploy reset it) | 20 an hour, in D1 (survives deploys); an IPv6 address counted by its /64 |
| shelf size | 500 recordings or 256 MB of JSON, oldest first | 500 recordings or 256 MB of stored (compressed) bytes, oldest first, after each upload and on the cron pass |
| match length | a day of sim time (`parseReplay`) | the same |
| age | none: only count and size | none |

An upload counts against its address's hour before its body is read, as on
Railway, so refused ones count too. The 256 MB is now counted in what R2
holds rather than in JSON; replays compress tenfold or more, so the 500
recordings bite first either way.

**Location.** Each summary may carry where the upload came from, a place
and never the address: Cloudflare's reading of it (`request.cf`: country,
region code, city), as Railway read it from Cloudflare's headers. Railway's
fallback, a bundled GeoIP database, is not ported: on the Worker every
request has Cloudflare's reading.

**Reading is open for now**, as Railway's was without `SERF_REPLAY_KEY`:
anyone who knows the path can list the shelf, locations included. It can be
shut: declare `REPLAY_KEY: bindings.secret()` in
`server/cloudflare.config.ts` and set it (`cf workers secrets update
REPLAY_KEY --worker fire-and-rice`); both `GET`s then want `?key=` to match
and answer 404 otherwise, and the page at `/all-replays?key=…` passes it
on. Set it before the deploy that declares it: `cf` refuses to deploy a
Worker whose declared secret is missing. Uploading cannot be shut, since
every copy of the game would have to carry the key.

The recordings on Railway's shelf were not moved to R2. The Node server
keeps its own shelf for the game it serves.

**Replays need no limit of their own** (measured for step 4). A replay is
the match's command log, and from a save, the save's world too, so it
compresses as well as a save does and is never much larger than one.
Measured on AI matches on hard, every seat a computer, recorded as the sim
worker records a match, on a 112 map, with zstd 9 (a person's orders are
logged the same way, but how many a person gives was not measured):

| Replay | JSON | zstd 9 |
| --- | --- | --- |
| 2 seats, decided at 30 min | 57,164 | 4,578 |
| 4 seats, 10 min | 26,801 | 2,566 |
| 4 seats, 45 min | 225,419 | 16,718 |
| 4 seats, 75 min | 341,362 | 25,152 |
| 2 seats, from a save at 45 min, to 75 | 869,348 | 25,876 |
| 4 seats, from a save at 45 min, to 75 | 1,280,202 | 64,452 |

So the 2,000 replay rows an account may hold come to about 50 MB of
replays from the start of a match, and 130 MB if every one began from a
late save: replays cannot crowd the saves out of the 500 MB, and no share
of the quota is set aside for them. What can run out first is the row
limit: rows count tombstones for 180 days, and a player who finishes 15
matches a day reaches 2,000 replays in about four months; past it, new
replays stay on the device and the account menu says so.

## Multiplayer

The relay WebSocket is on the same origin, so the browser sends the session
cookie with the upgrade request. Because a WebSocket is not covered by
`SameSite` the way a fetch is, the Worker first checks the handshake's
`Origin`: it must be `https://fireandrice.app`, the workers.dev host, or a
local dev origin. Any other origin is refused before the cookie is read, so
another site cannot open a relay socket as a signed-in player. The lobby
then reads the cookie once, when the socket opens, and knows which account sits in each seat without the client sending
anything new. `LobbySeat` gains a `name`: the player's display name, or none
for a guest, whom the lobby shows as "Guest".

Each socket is tied to the session that opened it: the Worker passes the
session's non-secret `sessions.id` and the user id to the lobby with the
upgrade, and the lobby passes them on when it hands a seat to a room. So the
relay can close one session's sockets (sign-out on one device) or all of an
account's (deletion), without touching the account's other devices.

The lobby keeps a durable index, in its own Durable Object storage, from
session id and user id to the rooms where it seated them, written when it
seats a player and cleared when the room ends. Closing is a fan-out: the
lobby closes its own matching sockets, sends a close call to each room in
the index, and confirms only when every room has confirmed. A room that has
ended counts as confirmed. A room also refuses a `rejoin` whose session no
longer exists in D1, so a socket that missed a close cannot come back.

## Display names

- **Chosen at first sign-in**, in a short form prefilled with a suggestion
  (never the Google name, which would reveal a real name). Changeable later
  in settings.
- **Rules:** 2 to 20 characters after trimming; letters from any script
  (Japanese included), digits, spaces and a little punctuation; no control
  or invisible characters. The server checks; the client only helps.
- **Unique** (decided). No two accounts share a name, and no one can take a
  name another account holds. Uniqueness is checked on a folded form,
  `name_key`: Unicode NFKC, then case-folded, with runs of spaces made one.
  Current and held names share the `names` table, so its primary key alone
  settles every claim. So "Kenji", "kenji" and "ＫＥＮＪＩ" are the same
  name, while the name shows as typed.
- **Taking a name:** the form checks as the player types
  (`GET /api/names/:name` answers free or taken) and offers a free variant
  when one is taken. Taking a name is one `INSERT` into `names` in the same
  batch that makes the user or renames them, so when two players race for a
  name the primary key lets exactly one in; the other is told it was just
  taken.
- **The suggestion** prefilled at first sign-in is always a free name.
- **Freeing names:** deleting an account frees its name once the relay confirms the account's sockets are closed (see "Account deletion"). Changing a
  name keeps the old one in `names` with `held_until` 30 days ahead (its
  owner may take it back), so nobody can take a name the moment
  its owner renames to impersonate them. Abandoned accounts keep their names
  for now; reclaiming them can wait until it matters.
- The free-or-taken check reveals that a name exists and nothing else, and
  it is rate-limited.
- The server sends names to other players only inside rooms they share;
  there is no public directory.
- A blocklist for offensive names can come later; for now a name can be
  reset by hand in D1.

## Account deletion

Deleting an account is a job, not one request, because D1's cascade cannot
reach R2 and deleting many R2 objects can stop partway.

1. **`DELETE /api/me`** does the quick part in one D1 batch: it sets
   `deleted_at` and deletes the account's credentials, sessions and picture
   (`avatars`), so the
   player is signed out everywhere and no new socket can open as them. It
   keeps the display name for now, and in the same batch writes a
   `revocations` row for the account. It then asks the lobby to close every
   relay socket of that account, in the lobby and in any room it sits in;
   each seat is left as a disconnected guest. When the lobby confirms, it
   deletes the `revocations` row, sets `sockets_closed_at` and only then
   frees the name (deletes its rows
   in `names`). The player sees the account as gone. If the close fails or
   times out, the request still answers, and the cron pass below retries the
   close until it is confirmed; the name stays taken until then. So no open
   socket can go on under a name someone else has taken.

   **Signing out** works the same way: one batch deletes the session row and
   writes a `revocations` row for that session; the lobby closes the
   session's sockets; the row is deleted when the close is confirmed. A
   failed close is never lost, because the row is durable and the cron pass
   retries it.
2. **A cron trigger** retries every `revocations` row left over, deleting
   each once the relay confirms. It finds users with `deleted_at` set; if
   `sockets_closed_at` is not set and their revocation is confirmed, it sets
   it and frees the name. It also waits for
   their uploads to settle: no new upload can start (step 1 of an upload
   refuses a deleted user, and the sessions are gone), and it moves on only
   when no row is `uploading`. An upload cut short after the hour is dropped
   as the cleanup pass describes. The Worker aborts any upload still
   streaming after 30 minutes, so once the hour has passed no late write can
   land.
3. It then deletes the R2 objects under `u/<userId>/`, one page of the
   listing at a time. It is safe to run again after any failure, since it
   only ever lists what is left.
4. When the prefix is empty, the same pass deletes the `users` row, and the
   cascade removes the rest.

The account cannot come back to life: its credentials are gone, so signing in
again with the same Google account makes a new user, with a new id and a new
R2 prefix that never overlaps the old one.

Signing out on a device leaves that account's local copy in place (see "Each account has its own local copy").

## Build order

1. **Sign-in:** D1 database, Google flow, sessions, `/api/me`, the
   display-name form, and a "Sign in" / "Signed in" control on the start
   screen. Names on lobby seats come with it.
2. **Settings and campaign progress** sync.
3. **Saved games** sync, with R2 and the quota.
4. **Replays** sync, fetched when opened.
5. **Passkeys:** "Add a passkey" in settings, then passkey sign-in.

Each step ships on its own and leaves signed-out play untouched.

## Settled details

- **No email address is stored.** Only Google's `sub` identifies the
  Google credential; "Signed in as …" shows the display name. The picture
  is the one other thing kept of the Google profile. Email can be
  added later if support ever needs it.
- **One host.** Once login ships, page loads on
  `fire-and-rice.erik-arvidsson.workers.dev` redirect (301, path and query
  kept) to `fireandrice.app`, since the session cookie belongs to one host
  and Google only returns to registered addresses. Only navigations and
  static files redirect. A browser cannot follow a redirect when opening a
  WebSocket, and a page loaded before the switch still dials the relay on
  its own host, so `/relay` (and `/health`) keep answering on workers.dev.
  Both hosts reach the same Durable Objects, so such a player stays in their
  room; they are simply a guest until they reload onto the new host.
- **Quota:** 500 MB of saves and replays per account. Easy to raise.
