# The game server

One process, one port: this Node server serves the built game over HTTP
(with the COOP/COEP headers SharedArrayBuffer needs) and speaks the
multiplayer protocol over WebSocket on the same origin.

**It owns the world.** Each room holds a `World`, ticks it at 20 Hz on the
server clock, and sends every seat a filtered view of it. Clients send
orders and render what they are told; they never simulate. That is what
makes information cheating impossible rather than merely inconvenient — a
player is not trusted to hide what they were given, they are never given
it. See `src/sync.ts` for the filter and `../src/sim/visibility.ts` for
what a seat can see.

The filter keeps, for each seat, a copy of the map as that seat knows it:
the landscape as the match began, changed only where the seat has looked.
Everything about the ground that reaches a client comes from that copy, a
rejoin's whole map included. Rival units are sent while they are in sight,
without their standing orders; rival buildings as last seen, without what
is inside them.

The sim is loaded straight from `../src/sim` — no build step. Node strips
the types, and those files spell out `.ts` on their imports so it resolves.
`pnpm smoke` boots a world in this process and ticks it, which is the guard
on that arrangement.

## Run locally

```sh
pnpm build           # produce dist/ (the server serves it when present)
pnpm server          # from the repo root (node --watch, port 8787)
```

Open `http://localhost:8787/` — the production build, fully self-hosted.
The start screen hosts a game, joins one by code, or lists the open ones;
`/?mp=CODE` is a room's invite link. `/?ai=1` is a serverless solo game
that runs entirely in the browser.

During development you can also run `pnpm dev` (vite) next to the server;
the dev client finds the server at `ws://localhost:8787`. In production the
client uses its own origin. Overrides: `?relay=` param or `VITE_RELAY_URL`
at build time.

## AI seats

The computer player (`src/sim/ai/`) runs here, in-process, next to the world
it plays in — one `AiBrain` per AI seat, called each tick alongside the
players' orders. A restart makes new brains with no memory; they take their
towns over as they find them.
Single player does the same thing inside its own worker. Neither holds a
replica world, and there is no AI-specific netcode.

## Cloudflare (Worker + Durable Objects)

The same relay (`src/relay.ts`) also runs on Cloudflare, in `worker/`:

- **The game** is static assets (`../dist`); `public/_headers` gives it the
  cross-origin isolation the Node server sets by hand.
- **`/relay`** goes to the one lobby object (`worker/lobbyObject.ts`): the
  room list, gathering tables, chat, settings.
- **At the word go** the lobby creates a room object of the match's own
  (`worker/roomObject.ts`) in the region nearest the players
  (`worker/region.ts`: the region that keeps the farthest player closest).
  `begin` tells the clients its id, and their match sockets go to
  `/relay/room/<id>`.
- **Every request reaches the Worker first**, the game's files included, so
  that page loads on workers.dev can be sent on to `fireandrice.app` (301,
  path and query kept): the session cookie belongs to one host. The relay
  and `/health` still answer on workers.dev, since a socket cannot follow a
  redirect. Everything that is not the Worker's goes on to the static files.
- **There is no SIGTERM.** A deploy resets every object with no warning, so
  a room object writes its match into its own storage every ten seconds and
  whenever a seat comes or goes, and comes back from that copy. An empty
  room is deleted by an alarm five minutes after its last player left.

```sh
pnpm --dir server db:local              # once: the accounts tables, for cf dev
pnpm --dir server worker                # cf dev on :8787, next to `pnpm dev`
node tools/deploy/cloudflare.mjs        # check the bundle (after `pnpm build`)
node tools/deploy/cloudflare.mjs --go   # deploy
```

CI deploys the newest push to `main` whose jobs all pass: the `deploy` job in
`.github/workflows/ci.yml` ships the build the `check` job made. A run whose
commit is no longer `main`'s tip when it gets to deploy stands down, so `main`
never goes back to an older build. It needs two
repository secrets: `CLOUDFLARE_API_TOKEN`, a token made from the "Edit
Cloudflare Workers" template and limited to the account, and
`CLOUDFLARE_ACCOUNT_ID`. Railway is still deployed by hand.

The Worker is configured in `cloudflare.config.ts` and driven with Cloudflare's
`cf` CLI (`pnpm --dir server exec cf auth login` once per machine before the
first deploy). `cf` supports only the even Node lines, from 22.23, 24.22 and
26.12 on, narrower than the game's own Node 23 or later, so this package
declares that range. `cf` still bundles with Wrangler, which needs
`wrangler.config.ts` for where the built game is. `pnpm --dir server
worker:types` regenerates `.cloudflare/types` after a change to the config or
to what `worker/index.ts` exports.

### Accounts

Signing in is optional (`../docs/login.md` is the design). The Worker answers
`/auth/*` and `/api/*` (`worker/accountRoutes.ts`): Google's OAuth code flow
with PKCE, sessions in an `__Host-session` cookie, and display names. They
live in a D1 database, `DB`, whose id is in `database.json` and whose tables
are `migrations/`. `node migrate.mjs` applies what the database has not had
yet; the deploy script runs it before every deploy, so the Worker never goes
up ahead of its tables. Only ever add a migration; never edit one that ran.

The Google client's ID is `GOOGLE_CLIENT_ID` in `cloudflare.config.ts`; its
secret is the Worker secret `GOOGLE_CLIENT_SECRET`
(`pnpm exec cf workers secrets update GOOGLE_CLIENT_SECRET --worker
fire-and-rice`). With either missing, the start screen offers no sign-in and
nothing else changes. For `cf dev`, put both in `server/.dev.vars` (ignored by
git):

```sh
GOOGLE_CLIENT_ID=…apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=…
```

Signed-in players' saved games and replays live in the R2 bucket
`fire-and-rice-files` (`FILES`), under `u/<userId>/`, and so does the
anonymous replay shelf, under `shelf/` (below). The bucket is made by hand
once, from the repository root:

```sh
pnpm --dir server exec cf r2 buckets create --name fire-and-rice-files
```

`pnpm --dir server worker` runs cf dev with `--local-upstream
localhost:8787`: otherwise the Worker sees its requests as
`http://fireandrice.app`, and Google would be sent back there instead of to
`http://localhost:8787/auth/google/callback`. Accounts need the page and the
Worker on one origin, so sign in on `http://localhost:8787` (a build in
`../dist`), not on Vite's port.

### The anonymous replay shelf

`/api/all-replays` and below is the replay shelf, ported from this Node
server (`src/replayApi.ts`, "Uploaded replays" below) to
`worker/replayShelf.ts`, with the same routes, answers and limits. The
recordings are in R2 at `shelf/<id>`, compressed with zstd; the listing and
the per-address budget are in D1 (`migrations/0006_replay_shelf.sql`); the
hourly cron trigger cleans up after it. `../docs/login.md`, "The anonymous
replay shelf", is the design, with each limit as it was and as it is.

Reading the shelf is open for now, as it was on Railway without
`SERF_REPLAY_KEY`. To shut it, declare `REPLAY_KEY: bindings.secret()` in
`cloudflare.config.ts` and set it before that deploy (`cf` will not deploy
while a declared secret is missing), from the repository root:

```sh
pnpm --dir server exec cf workers secrets update REPLAY_KEY --worker fire-and-rice
```

and for `cf dev`, as `REPLAY_KEY=…` in `server/.dev.vars`. The page is then
`/all-replays?key=…`.

Not ported yet: the `page_view` line, which the Node server writes when it
serves the document and which static assets never reach the Worker for.

## Deploy (Railway — one service)

Deploy the repo root as a single service:

- Build command: `pnpm install && pnpm --dir server install && pnpm build`
  (server deps first: `pnpm build` typechecks this package too, and that
  needs its `@types/node` and `ws` present)
- Start command: `node server/src/index.ts` (Node ≥ 23 strips the shared
  TypeScript natively — no server build step)
- Railway provides `PORT`; `/health` answers 200.
- Attach a **volume** so running matches survive deploys. Railway exposes
  its mount path as `RAILWAY_VOLUME_MOUNT_PATH`, which the server picks up
  by itself (see `src/persist.ts`). Without one the snapshot lands inside
  the image's filesystem, which the next deploy discards — every push is
  back to killing every match.

WebSockets are not subject to COEP/CORP, so no extra headers or services
are needed.

Behind any other proxy, set **`SERF_TRUST_PROXY=1`** so the forwarded
headers are credited (Railway is recognised by its own variables, so it
needs nothing). Exposed directly, leave it alone: an uncredited
`X-Forwarded-For` is a string the caller chose, and the per-address upload
budget is only a budget if the address is one this process observed.

## Uploaded replays

This is the Node server's shelf, for the game it serves; the Worker has its
own (see "The anonymous replay shelf" above), and the two share their rules
(`src/shelf.ts`) but not their recordings.

Every match a client plays to a decision posts its own recording here,
silently — see the archive section in the root README for why, and
`src/app/replayUpload.ts` for the client half. Three routes, in
`src/replayApi.ts`:

| route | what |
| --- | --- |
| `POST /api/all-replays?source=…&ending=…` | file a match's recording |
| `GET /api/all-replays` | the shelf, newest first, as summaries |
| `GET /api/all-replays/<id>` | one recording, as playback reads it |

`source` is `solo` or `net`, `ending` is `decided` or `abandoned` — a
match played to a winner, or one walked out of. Both are stored and both
show on the shelf; a garbled label defaults rather than refusing the
recording, since these are columns on a listing. Networked matches are
`decided` by construction: the relay will not hand out a live room's log,
so a seat that quits mid-match files nothing.

The game never looks at the answer, so every limit is free to refuse: a
refused upload costs an observation, never a game. The body is screened
with the same `parseReplay` the client uses before a byte lands, and what
is written is that parse re-serialized — so the shelf holds nothing but
replay-shaped documents, and a field a client smuggled in never reaches
the disk. Uploads are capped at 8 MB, budgeted at 20 an hour per address
(in memory; a deploy resets it), held to a playback horizon of a day of
sim time, and the shelf is pruned oldest-first past 500 recordings or
256 MB. "Per address" means the address this process can actually see:
see `SERF_TRUST_PROXY` under the log section, because behind no proxy a
forwarded header is a claim rather than an address.

Recordings live under `<state dir>/replays` — the same volume as the room
snapshot, so they survive deploys only if one is attached (see below).
Two files per recording: `<id>.json` is the replay, `<id>.meta.json` the
summary the listing reads, which is why listing five hundred matches never
opens a megabyte. Ids are `YYYYMMDD-HHMMSSsss-<rand>` in UTC, so the sort
that orders the shelf is the sort that orders the prune.

Each summary also carries a `location` — country, and region and city
where known — for the address the upload came from, which is where the
human in the recording was playing, since a client files its own match.
Two sources, the better one winning (`src/geo.ts`). Where the request
came through Cloudflare, its own headers are read: `CF-IPCountry`, which
is on by default, and `CF-IPCity` / `CF-Region-Code`, which arrive only
once the zone's **Add visitor location headers** managed transform is
switched on (Rules → Transform Rules → Managed Transforms). That is the
accurate one, and the only one that places IPv6 visitors. Otherwise, and
for the city when Cloudflare named only a country, the address is looked
up in a database bundled with the server (`geoip-lite`, MaxMind GeoLite
data): the country is dependable, the city is often a neighbouring town
or worse, and IPv6 is mostly unplaced. A database city is dropped when
its country disagrees with Cloudflare's. No address is sent anywhere,
and only the place name is written: the address itself stays in the log
line and never reaches the shelf. The database costs about 110 MB
installed and roughly as much resident once the first upload loads it.
Loopback, private ranges and unlisted blocks get no location.

The reading half can be shut: set **`SERF_REPLAY_KEY`** and both `GET`s
want a matching `?key=`. Uploading cannot be — every copy of the game
would have to carry the secret, which is no secret at all. Left unset the
shelf is open to anyone who knows the path. The page that reads it is
`/all-replays`, which nothing in the game links to.

## Logs: who connected, which matches started

Beyond the human-readable `[serf] ...` lines, the server writes one JSON
object per line for the events an operator wants to count or look up
(`src/log.ts`). Railway's log explorer parses these: `level` and
`message` are the line, every other key is a filterable attribute — so
`@event:match_start` lists every multiplayer game that began, and
`@ip:203.0.113.7` is everything one address did.

Every field each event carries, in full:

| `event` | when | fields |
| --- | --- | --- |
| `page_view` | the game's document was served (a visit; solo play never opens a socket, so this is most visitors' only trace) | `path`, `ip`, `ua` |
| `connect` | a WebSocket client arrived | `conn`, `ip`, `ua` |
| `disconnect` | ...and left | `conn`, `ip`, `durationMs`, `room`, `playerId` |
| `room_create` | a room was made | `conn`, `ip`, `room`, `visibility`, `ai` |
| `room_join` | a human took a seat | `conn`, `ip`, `room`, `playerId`, `humans` |
| `rejoin` | a token came back | `conn`, `ip`, `found`, `room`, `playerId` |
| `match_start` | the host started a match | `conn`, `ip`, `room`, `visibility`, `humans`, `ai`, `seats`, `seed`, `size`, `difficulty`, `matchesStarted`, `runningRooms` |
| `replay_upload` | a client handed up a match's recording | `ip`, `ok`, and on success `id`, `source`, `ending`, `replayVersion`, `endTick`, `bytes`, `commands`, `seats`, `mission`, `difficulty`, `country`, `region`, `city` — on a refusal `reason` and `bytes` |

`page_view` and `connect` also carry `forwardedFor` whenever it says
something the `ip` does not: a chain of more than one hop, or a forwarded
address that was disbelieved (see below). Every line additionally has the
fixed `level`, `time`, `message` and `event` keys, which an event's own
fields can never overwrite.

`conn` is a per-process socket number that ties one connection's lines
together. `ip` is read from a header only **when there is a proxy in
front to have written it**, and it is the one address that proxy itself
recorded: the peer it accepted the request from. Behind most proxies that
is the rightmost `X-Forwarded-For` entry, the one worth believing because
a client can prepend to that header but cannot append after the proxy.
On Railway it is the entry before that: the edge discards the incoming
chain and writes its peer followed by its own node, so the rightmost
entry is the edge, not the visitor, which is what this used to log for
everyone. When that peer is a Cloudflare address the request came through
Cloudflare, and the visitor is read from `CF-Connecting-IP`; on any other
request that header is the caller's own and is ignored. `X-Real-IP` is
read only when no chain arrived at all, and never on Railway, whose edge
always sends one; then the socket peer. Run with nothing in front, none of that holds:
the header is whatever the caller typed, so it is logged but not believed,
and `ip` is the socket peer. Which case this is is decided by
**`SERF_TRUST_PROXY`** (`1` to believe forwarded headers, `0` not to); left
unset, a Railway deployment is credited by its own `RAILWAY_*` variables
and anything else is not. It is not only a logging question: the upload
budget is per address, so a forwarded header taken on trust from a
directly exposed server is a fresh budget for the asking. `difficulty` is read as the sim reads it when the match
was actually built from, not off the lobby's config: the config screens
shape only, so a client may name a tier or a playbook that does not
exist, and the line says what is being played. `matchesStarted` counts
since the process booted and resets with every deploy — the log lines are
the durable record, within Railway's retention window for your plan.

Railway's own **HTTP logs** (Observability → the service's HTTP Logs, for
a service with a public domain) record every request the edge proxied,
including the WebSocket upgrade, with the client address and user agent —
that is the raw per-request traffic view; the lines above are the
game-level one.

## Capacity

`/health` reports load, not just liveness:

```json
{ "ok": true, "rooms": 100, "running": 100, "seats": 200,
  "matchesStarted": 140, "pumpMsAvg": 0.057, "pumpMsPeak": 1.587 }
```

`pumpMsAvg` is the per-room cost of one pump — simulate, recompute
visibility, filter and encode for every seat.

Measured with `pnpm --dir server bench` on an Apple Silicon laptop
(2026-11-30), one room of four seats on the 144-tile map, each seat with a
working town and soldiers marching:

| | 960 people, 240 buildings | 1480 people, 360 buildings |
| --- | --- | --- |
| sent to a seat, in fog | 12.5 KiB/s | 18 KiB/s |
| sent to a seat, everything in sight | 38 to 40 KiB/s | 54 KiB/s |
| processor time a tick (of 50 ms) | 3.5 ms in fog, 7.5 ms all lit | 5.4 ms, 11.3 ms |
| a rejoin's map frame | 700 KiB | 710 KiB |
| snapshot on disk | 1.7 MB | 1.9 MB |

Most of the bytes are buildings and map changes (the structural frames);
the 20 Hz unit frames are 1.4 KiB/s of the 12.5. With four such rooms the
process held 444 MB resident, against 100 MB with none: some 27 MB of each
room is travel-time fields and the maps, and each further room added about
50 MB resident. A room of 960 people takes 50 to 160 ms to write at SIGTERM
and as long to read back, and its first tick afterwards about 80 ms while the
travel fields are rebuilt.

The machine was running other work (load average 20 to 50), so the wall
times it printed measure waiting for a core; the processor times are the
ones above. At 3.5 ms a tick and one thread, expect about ten busy rooms
before ticks start to crowd the 50 ms budget. That is an estimate from the
figures, not a test of ten rooms.

Rooms are ticked sequentially on one thread. That is what makes the
pathfinder's shared scratch buffers safe (see the contract on
`../src/sim/path.ts`) — moving rooms onto worker threads needs per-room
scratch first.

## State & limits

Rooms live in memory while the process runs, and running matches survive a
restart: SIGTERM (which is what a deploy sends; Ctrl-C's SIGINT does the
same) serializes every running room — world, seat tokens, each seat's fog
and memory of the map — to a snapshot on disk, and the
next process restores them before it starts listening, so the rejoin
tokens clients are retrying with stay good across the gap. The clock is
rebased on restore: the downtime reads as a pause, not as minutes of
unattended simulation. The snapshot needs storage that outlives the image
— a Railway volume (`RAILWAY_VOLUME_MOUNT_PATH`, automatic) or
`SERF_STATE_DIR`; local dev falls back to `server/.data/`. Lobby rooms are
not persisted: their occupants never learned a token, so no one could
claim a restored lobby seat.

Disconnected players rejoin by token while the room lives; a room whose
humans have all been gone for 5 minutes is swept, and a restored room
starts that clock at boot — matches nobody comes back for clean
themselves up.

A room keeps ticking while its players are away, which is deliberate: the
tick is derived from wall-clock time since match start, so a room that
paused would have to catch up thousands of ticks on rejoin. Catching a
client up is one state frame regardless of how long the match has run —
there is no history to replay, and so no per-tick log to grow.
