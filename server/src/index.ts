import {createReadStream, existsSync, readdirSync, statSync} from 'node:fs';
import {createServer, type ServerResponse} from 'node:http';
import {extname, join, normalize, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {WebSocketServer} from 'ws';
import {logEvent} from './event.ts';
import {clientFields} from './log.ts';
import {persistRooms, restorePersistedRooms} from './persist.ts';
import {logMatchStart, Relay} from './relay.ts';
import {REPLAY_API_PREFIX, handleReplayApi} from './replayApi.ts';
import {RoomTable, TICK_MS, pumpRoom} from './rooms.ts';

/**
 * The Fire and Rice server on Node: rooms, the simulation, and per-client
 * state frames. It owns the world — clients send orders and render what
 * they are told, and never hold state their seat has not observed. What
 * each message does is relay.ts, shared with the Cloudflare Worker; this
 * file is the process around it — the static game, the socket server, the
 * clock, and the snapshot at SIGTERM.
 */

/** Every room this process holds. */
const table = new RoomTable();

/** Matches start right here, in this process. */
const relay = new Relay(table, {
  lobby: true,
  begin(room, conns) {
    table.startMatch(room);
    logMatchStart(room, table, {
      conn: conns[0]?.id,
      ip: conns[0]?.client.ip,
    });
    return {seats: room.seats.map(s => ({kind: s.kind}))};
  },
});

const PORT = Number(process.env.PORT ?? 8787);

/**
 * One process, one port: this HTTP server serves the built game (the vite
 * dist/) and upgrades the same origin's WebSocket connections to the relay
 * — so production is a single service, and the client's relay URL is just
 * its own origin. The game needs cross-origin isolation for
 * SharedArrayBuffer, so every response carries COOP/COEP.
 */
const DIST_DIR = resolve(
  process.env.DIST_DIR ?? join(fileURLToPath(import.meta.url), '../../../dist'),
);
const SERVES_GAME = existsSync(join(DIST_DIR, 'index.html'));

/**
 * The dist/ tree as a set, walked once at boot. A deploy replaces the whole
 * image, so the tree is immutable for this process's lifetime — which frees
 * the request path of its per-request existsSync/statSync, sync calls that
 * ran on the same thread that pumps every room's simulation.
 */
// Path -> the file's mtime, frozen at boot as its Last-Modified header.
// The date is what lets 'no-cache' below actually be cheap: a client that
// holds the bytes revalidates with If-Modified-Since and gets a 304, not a
// second copy of a 10 MB model.
const STATIC_FILES = new Map<string, string>();
if (SERVES_GAME) {
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else STATIC_FILES.set(full, statSync(full).mtime.toUTCString());
    }
  };
  walk(DIST_DIR);
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

function isolationHeaders(res: ServerResponse): void {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

const http = createServer((req, res) => {
  if (req.url === '/health') {
    // Deliberately more than 'ok': this process now simulates, so the useful
    // question is how close to full it is.
    res.writeHead(200, {'content-type': 'application/json'});
    res.end(JSON.stringify({ok: true, ...table.serverStats()}));
    return;
  }
  // The replay shelf, ahead of the static tree: /api/ names no file of
  // ours, so the SPA fallback below would otherwise answer every one of
  // these with the game's document. It is also the one route here that
  // takes a POST, and the only one that answers when SERVES_GAME is
  // false — a relay running without a dist/ still collects recordings.
  // Its own rejections are its business; a throw on the request path takes
  // the process and every live room with it.
  if ((req.url ?? '').split('?')[0]!.startsWith(REPLAY_API_PREFIX)) {
    void handleReplayApi(req, res).catch((err: unknown) => {
      console.error('[serf] replay api failed:', err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
    return;
  }
  if (!SERVES_GAME || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404);
    res.end();
    return;
  }
  // Static game: sanitized path under dist/, SPA-falling back to index.html.
  // decodeURIComponent throws on malformed percent-encoding ("GET /%"), and
  // an uncaught throw on the request path takes the process down — every
  // room with it, unpersisted (persist runs on SIGTERM, not on a crash).
  // Junk encoding names no file of ours, so it gets a 400 rather than the
  // SPA fallback.
  let decoded: string;
  try {
    decoded = decodeURIComponent((req.url ?? '/').split('?')[0]!);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  const urlPath = normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST_DIR, urlPath);
  if (!file.startsWith(DIST_DIR) || !STATIC_FILES.has(file)) {
    file = join(DIST_DIR, 'index.html');
  }
  const ext = extname(file);
  isolationHeaders(res);
  res.setHeader('content-type', MIME[ext] ?? 'application/octet-stream');
  // Only what is named by a hash is truly immutable — vite's bundle files
  // and the art (build/shipArtPlugin.ts): a new build writes new names.
  // Everything else keeps a stable name across
  // deploys (the document, sw.js, models, audio, fonts, icons, the
  // manifest) and revalidates instead: an in-place edit to a model must
  // reach returning clients, and the worker's warmAssets must fill a NEW
  // versioned cache with NEW bytes — a year-fresh immutable copy in the
  // browser's HTTP cache used to satisfy that warm with the OLD ones, so
  // the stale model rendered forever. no-cache still stores; it only
  // insists on the conditional request, which a 304 answers for free.
  const immutable = ['assets', 'art'].some(folder =>
    file.startsWith(join(DIST_DIR, folder) + sep),
  );
  res.setHeader(
    'cache-control',
    immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
  );
  // The conditional half of no-cache: exact-match If-Modified-Since (the
  // tree is frozen at boot, so the stamp a client echoes back is the stamp
  // it was given). A miss just serves the bytes — never a false 304.
  // A person opening the game — the document, by whatever path the SPA
  // fallback mapped there. Counted before the 304 short-circuit: a return
  // visit whose browser still holds the page is still a visit. Solo play
  // never opens a socket, so for most visitors this is the only line.
  if (req.method === 'GET' && file === join(DIST_DIR, 'index.html')) {
    logEvent('page_view', `page view ${decoded}`, {
      path: decoded,
      ...clientFields(req),
    });
  }
  const lastModified = STATIC_FILES.get(file);
  if (lastModified !== undefined) {
    res.setHeader('last-modified', lastModified);
    if (req.headers['if-modified-since'] === lastModified) {
      res.writeHead(304);
      res.end();
      return;
    }
  }
  createReadStream(file).pipe(res);
});

/** The largest frame a client may send. The biggest honest one is a full
 * frame of orders each naming an army; ws would otherwise take 100 MB. */
const MAX_CLIENT_FRAME = 256 * 1024;

// No permessage-deflate: at 20 Hz of small binary frames the zlib contexts
// cost far more in CPU and per-socket memory than the bytes they save.
const wss = new WebSocketServer({
  server: http,
  perMessageDeflate: false,
  maxPayload: MAX_CLIENT_FRAME,
});
wss.on('error', err => console.error('[serf] websocket server error:', err));

wss.on('connection', (ws, req) => {
  const conn = relay.open(ws, clientFields(req));

  // A client that vanishes rudely — phone reload, tab kill, radio drop —
  // surfaces as an 'error' on its socket, and an EventEmitter error with
  // no listener takes down the whole process, every room with it. The
  // close handler right below does the actual seat bookkeeping; this only
  // has to exist.
  ws.on('error', err => {
    console.warn(
      '[serf] client socket error:',
      err instanceof Error ? err.message : err,
    );
  });
  ws.on('message', (data, isBinary) => {
    const bytes = data as Buffer;
    relay.message(
      conn,
      isBinary ? new Uint8Array(bytes) : bytes.toString('utf8'),
    );
  });
  ws.on('close', () => relay.close(conn));
});

// One clock for every room. A room that manages to throw despite the
// screening at the socket boundary loses its own tick, not everyone's — an
// uncaught error here would stop the interval and freeze every live match.
setInterval(() => {
  const now = Date.now();
  for (const room of table) {
    try {
      pumpRoom(room, now);
    } catch (err) {
      room.pumpErrors = (room.pumpErrors ?? 0) + 1;
      // Loud the first time, then occasionally: this fires at 100 Hz.
      if (room.pumpErrors === 1 || room.pumpErrors % 1000 === 0) {
        console.error(
          `[serf] room ${room.code} pump failed (x${room.pumpErrors}):`,
          err,
        );
      }
    }
  }
}, 10);
setInterval(() => table.sweepRooms(Date.now()), 30_000);

// Rooms the previous process left behind (a deploy's SIGTERM, below):
// restored before the listener opens, so the tokens clients are already
// retrying with are honored from the very first upgrade.
const restored = restorePersistedRooms(table, Date.now());
if (restored > 0)
  console.log(`[serf] restored ${restored} room(s) from the previous process`);

// Every deploy replaces this process: SIGTERM, grace, then the new image
// (SIGINT is Ctrl-C on a local run). Running rooms go to disk for the next
// process; the sockets just die, which is fine — clients reconnect-loop
// through the downtime and rejoin by token once the new listener answers.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    try {
      console.log(
        `[serf] ${signal}: persisted ${persistRooms(table)} running room(s)`,
      );
    } catch (err) {
      console.error(`[serf] ${signal}: persisting rooms failed:`, err);
    }
    process.exit(0);
  });
}

http.listen(PORT, () => {
  console.log(`serf relay listening on :${PORT} (tick ${TICK_MS}ms)`);
});
