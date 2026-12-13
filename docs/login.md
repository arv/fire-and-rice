# Login and cloud saves — design

Status: agreed design, not built yet.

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
| View and audio settings | localStorage via `stashGet`/`stashSet` (`src/ui/viewSettings.ts`, `src/audio/settings.ts`) | one JSON value per key |
| Campaign progress | localStorage (`src/ui/campaign.ts`) | a JSON list of finished mission keys; only ever grows |
| Saved games | OPFS `/saves` (`src/app/saveStore.ts`) | one file per save, named by the time it was written, never rewritten |
| Replays | OPFS `/replays` (`src/app/replayStore.ts`) | same: one immutable file each |
| Anonymous replay upload | `src/app/replayUpload.ts` → Railway's `server/src/replayApi.ts` | silent, best effort; the Worker has no replay route yet |

Every piece is either a small value or an immutable, timestamp-named file.
That makes syncing simple: files are copied, never merged.

## Where it lives on Cloudflare

- **D1** (SQLite) for accounts, sessions, settings, campaign progress and the
  list of each player's files.
- **R2** for the save and replay files themselves (a big village is
  megabytes), at `u/<userId>/<kind>/<hash>`.

### Tables

```sql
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

-- A file is known by the SHA-256 of its bytes, not its name: names are
-- stamped to the second, so two devices can make the same name for
-- different files. The same bytes are the same file, whatever its name.
CREATE TABLE files (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       TEXT NOT NULL,               -- 'save' | 'replay'
  hash       TEXT NOT NULL,               -- SHA-256 of the bytes, hex; the R2 key's last part
  name       TEXT NOT NULL,               -- the OPFS name it was uploaded under, for display
  size       INTEGER NOT NULL,
  meta       TEXT,                        -- the head a list row shows
  created_at INTEGER NOT NULL,
  deleted_at INTEGER,                     -- tombstone, so other devices delete too
  PRIMARY KEY (user_id, kind, hash)
);
```

Only Google's `sub` (a stable account number) is stored, not the email
address or the Google name.

## Signing in with Google

Server-side OAuth 2.0 authorization-code flow with PKCE, all in the Worker:

1. **`GET /auth/google`** makes a random `state` and PKCE verifier, keeps
   them in a short-lived (10 min) HttpOnly cookie, and redirects to Google
   asking only for `openid`.
2. **`GET /auth/google/callback`** checks `state`, trades the code (with the
   verifier and the client secret) for tokens at Google's token endpoint, and
   checks the ID token before reading `sub`: `iss` is
   `https://accounts.google.com` (or `accounts.google.com`), `aud` is our
   client ID, and `exp` has not passed. The token comes straight from
   Google's token endpoint over TLS, which OpenID Connect accepts in place of
   checking its signature against Google's keys; if the token ever arrives
   any other way, the signature must be checked too.
3. It finds the `credentials` row for `('google', sub)`, or makes a new user
   and row, creates a session, sets the cookie and redirects back to the page
   the player came from.
4. **`GET /api/me`** answers `{signedIn: false}` or the account summary.
   **`POST /auth/logout`** deletes the session row and clears the cookie.

The session cookie: `__Host-session`, `HttpOnly; Secure; SameSite=Lax;
Path=/`, 90 days, renewed when used. Every state-changing `/api/*` request
must carry an `Origin` header that matches the site, which with
`SameSite=Lax` blocks cross-site forgery.

Google setup (done once, by Erik): a Google Cloud OAuth client of type
"Web application" with redirect URIs
`https://fireandrice.app/auth/google/callback` and
`http://localhost:8787/auth/google/callback`. The client ID goes in the
Worker config; the client secret is a Worker secret.

## Syncing

The local copy stays the one the game reads and writes, so play never waits
on the network and works offline. A small sync module in the client mirrors
it while signed in.

- **Settings:** the newest write wins, using `updated_at`.
  `PUT /api/settings/:key`, and `GET /api/settings` on start.
- **Campaign progress:** a union. A mission finished on any device is done
  everywhere. `PUT /api/campaign/:mission`, `GET /api/campaign`.
- **Saves and replays:** files are never edited, so there is nothing to
  merge. On start the client lists `GET /api/files?kind=save` and copies
  whatever one side has and the other lacks, matching by hash. A new local
  file is uploaded with `PUT /api/files/:kind/:hash` (the name and size in
  headers); the server checks the hash of what it stored, and deleting one
  sets a tombstone so the other devices delete it too. The upload streams
  straight into R2. A file downloaded under a name the device already uses
  for different bytes gets the local store's usual suffix.
- **First sign-in on a device that already has data:** ask once,
  "Keep this device's saves, progress and settings in your account?" Yes
  uploads it all; no leaves it local.

**Quota.** A per-account quota of 500 MB caps R2 use. Before an upload
starts streaming, the server reserves its declared size in one D1 statement,
`UPDATE users SET used_bytes = used_bytes + ?size WHERE id = ? AND
used_bytes + ?size <= 500 MB`. If no row changes, the upload is refused and
the game says so. Two devices uploading at once therefore cannot both pass.
A stream longer than its declared size is cut off; a failed or short upload
gives its bytes back, and deleting a file gives back its size. A periodic
pass recomputes `used_bytes` from `files` to repair any drift from a crash
between the two steps.

The anonymous replay upload stays as it is: it is a training set, not the
player's shelf. A signed-in player's replays also go to their account.

## Multiplayer

The relay WebSocket is on the same origin, so the browser sends the session
cookie with the upgrade request. The lobby reads it once, when the socket
opens, and knows which account sits in each seat without the client sending
anything new. `LobbySeat` gains a `name`: the player's display name, or none
for a guest, whom the lobby shows as "Guest".

## Display names

- **Chosen at first sign-in**, in a short form prefilled with a suggestion
  (never the Google name, which would reveal a real name). Changeable later
  in settings.
- **Rules:** 2 to 20 characters after trimming; letters from any script
  (Japanese included), digits, spaces and a little punctuation; no control
  or invisible characters. The server checks; the client only helps.
- **Unique** (decided). No two accounts share a name. Uniqueness is
  checked on a folded form, `name_key`: Unicode NFKC, then case-folded, with
  runs of spaces made one. So "Kenji", "kenji" and "ＫＥＮＪＩ" are the same
  name, while the name shows as typed.
- **Taking a name:** the form checks as the player types
  (`GET /api/names/:name` answers free or taken) and offers a free variant
  when one is taken. The unique index decides a race between two players;
  the loser is told the name was just taken.
- **The suggestion** prefilled at first sign-in is always a free name.
- **Freeing names:** deleting an account frees its name at once. Changing a
  name frees the old one after 30 days, so nobody can take a name the moment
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
   `deleted_at`, deletes the account's credentials and sessions (so the
   player is signed out everywhere), and frees the display name (its
   `name_key` becomes `deleted:<id>`). The player sees the account as gone.
2. **A cron trigger** finds users with `deleted_at` set and deletes their R2
   objects under `u/<userId>/`, one page of the listing at a time. It is safe
   to run again after any failure, since it only ever lists what is left.
3. When the prefix is empty, the same pass deletes the `users` row, and the
   cascade removes the rest.

The account cannot come back to life: its credentials are gone, so signing in
again with the same Google account makes a new user, with a new id and a new
R2 prefix that never overlaps the old one.

Signing out on a device leaves its local data in place.

## Build order

1. **Sign-in:** D1 database, Google flow, sessions, `/api/me`, the
   display-name form, and a "Sign in" / "Signed in" control on the start
   screen. Names on lobby seats come with it.
2. **Settings and campaign progress** sync.
3. **Saved games** sync, with R2 and the quota.
4. **Replays** sync.
5. **Passkeys:** "Add a passkey" in settings, then passkey sign-in.

Each step ships on its own and leaves signed-out play untouched.

## Settled details

- **No email address is stored.** Only Google's `sub` identifies the
  Google credential; "Signed in as …" shows the display name. Email can be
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
