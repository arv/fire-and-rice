/**
 * The anonymous replay shelf on Cloudflare: what the Node server answers in
 * ../src/replayApi.ts, with the same routes, answers and limits.
 *
 *   POST /api/all-replays?source=…&ending=…  file a match's recording
 *   GET  /api/all-replays                    the shelf, newest first
 *   GET  /api/all-replays/<id>               one recording, as playback reads it
 *
 * The game posts its recordings without being asked and never looks at the
 * answer (src/app/replayUpload.ts), so the statuses are for the logs, not
 * for a player. Nothing here belongs to an account and no cookie is read.
 *
 * A recording is screened with parseReplay, the same gate playback runs a
 * file through, and what is kept is that parse written out again, so the
 * shelf holds nothing but replay-shaped documents. It is stored in R2 at
 * `shelf/<id>`, apart from the accounts' `u/…`, compressed with zstd at the
 * level account files use (docs/login.md, "Compression"), and handed back
 * decompressed: the client reads plain JSON, as it did from the Node
 * server. The compression is the runtime's own (node:zlib): the client's
 * wasm codec cannot load here, since a Worker may not compile WebAssembly
 * from bytes.
 *
 * Its row in D1 (migrations/0006) is the listing's summary and the record
 * of the bytes: it is written before them and deleted after them, so R2
 * never holds a recording that no row names. The cron pass (cleanShelf)
 * finishes whatever a crash left between the two.
 *
 * Limits (shelf.ts): 8 MB a body, 20 uploads an hour from an address (an
 * IPv6 one counted by its /64), and a shelf of 500 recordings or 256 MB of
 * stored bytes, the oldest going first. Reading is shut by the Worker
 * secret REPLAY_KEY: both GETs want `?key=` to match it (left unset, as
 * under cf dev without one, the shelf is open). Uploading cannot be shut,
 * since every copy of the game would have to carry the secret.
 */
import {constants, zstdCompressSync, zstdDecompressSync} from 'node:zlib';
import {parseReplay, serializeReplay} from '../../src/app/replay.ts';
import {ZSTD_LEVEL} from '../../src/protocol/files.ts';
import {logEvent} from '../src/event.ts';
import type {GeoLocation} from '../src/geo.ts';
import {
  MAX_STORED_BYTES,
  MAX_STORED_REPLAYS,
  MAX_UPLOAD_BYTES,
  MAX_UPLOADS_PER_HOUR,
  endingFrom,
  isReplayId,
  mintReplayId,
  sourceFrom,
  summarize,
} from '../src/shelf.ts';
import {hashToken} from './session.ts';

const SHELF = '/api/all-replays';
const HOUR_MS = 60 * 60_000;

/** How long a row may wait for its bytes before the cron pass takes it
 * for the wreck of an upload. A store holds its row unready for the one R2
 * write of at most a few megabytes. */
export const STORE_GRACE_MS = 5 * 60_000;

export type ShelfBucket = Pick<R2Bucket, 'put' | 'get' | 'delete'>;

export interface ShelfEnv {
  DB: D1Database;
  FILES: ShelfBucket;
  /** The GETs want `?key=` to match it; unset, they want nothing. */
  REPLAY_KEY?: string;
}

export function shelfKey(id: string): string {
  return `shelf/${id}`;
}

/**
 * Headers every answer carries. CORS because in development the game is
 * served by Vite on its own port and reaches the Worker cross-origin, from
 * a cross-origin isolated page; in production it costs nothing. The answers
 * are data, never worth a second copy: the shelf changes with every match.
 */
function headers(type?: string): Headers {
  const h = new Headers({
    'access-control-allow-origin': '*',
    'cross-origin-resource-policy': 'cross-origin',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
  });
  if (type) h.set('content-type', type);
  return h;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: headers('application/json'),
  });
}

/** The shelf's answer, or null for a path that is not the shelf's. */
export async function replayShelfRoute(
  request: Request,
  env: ShelfEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.pathname !== SHELF && !url.pathname.startsWith(`${SHELF}/`)) {
    return null;
  }
  const rest = url.pathname.slice(SHELF.length);
  try {
    // The game's own upload is a text POST, which needs no preflight;
    // this answers any other client that asks.
    if (request.method === 'OPTIONS') {
      const h = headers();
      h.set('access-control-allow-methods', 'GET, POST, OPTIONS');
      h.set('access-control-allow-headers', 'content-type');
      h.set('access-control-max-age', '86400');
      return new Response(null, {status: 204, headers: h});
    }
    if (request.method === 'POST' && (rest === '' || rest === '/')) {
      return await upload(request, env, ctx, url.searchParams);
    }
    if (request.method === 'GET' || request.method === 'HEAD') {
      if (env.REPLAY_KEY && url.searchParams.get('key') !== env.REPLAY_KEY) {
        return json(404, {error: 'not found'});
      }
      if (rest === '' || rest === '/') return await list(env.DB);
      return await one(env.FILES, rest.slice(1));
    }
    return json(405, {error: 'method not allowed'});
  } catch (err) {
    console.log(
      `[shelf] ${request.method} ${rest || '/'} failed: ${String(err)}`,
    );
    return json(500, {error: 'storage'});
  }
}

/** Ready rows only: one still waiting for its bytes is not on the shelf
 * yet. Each summary is spliced in as stored; the Worker wrote it. */
async function list(db: D1Database): Promise<Response> {
  const {results} = await db
    .prepare(
      'SELECT summary FROM shelf_replays WHERE ready = 1 ORDER BY id DESC',
    )
    .all<{summary: string}>();
  return new Response(
    `{"replays":[${results.map(r => r.summary).join(',')}]}`,
    {headers: headers('application/json')},
  );
}

async function one(bucket: ShelfBucket, id: string): Promise<Response> {
  const object = isReplayId(id) ? await bucket.get(shelfKey(id)) : null;
  if (!object) return json(404, {error: 'not found'});
  const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
  return new Response(new Uint8Array(zstdDecompressSync(bytes)), {
    headers: headers('application/json'),
  });
}

/**
 * Who the hourly budget counts: the address Cloudflare saw, and for IPv6
 * its /64, since one subscriber is routinely handed a whole /64 and would
 * otherwise have a fresh budget per address. Kept as a SHA-256, so the
 * table does not hold addresses in the clear; that is not anonymity (the
 * IPv4 space is small enough to reverse), only tidiness, and the rows go
 * within the hour.
 */
export function budgetAddress(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const halves = ip.toLowerCase().split('::');
  if (halves.length > 2) return ip;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves[1] ? halves[1].split(':') : [];
  const groups =
    halves.length === 2
      ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail]
      : head;
  if (groups.length !== 8) return ip;
  return `${groups
    .slice(0, 4)
    .map(g => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

/** Count this upload against its address's hour, in one statement so two
 * at once cannot both take the last slot. False when the hour is spent:
 * nothing is recorded then. */
async function claimSlot(db: D1Database, ip: string, now: number) {
  const addr = await hashToken(budgetAddress(ip));
  const {meta} = await db
    .prepare(
      `INSERT INTO shelf_uploads (addr, at) SELECT ?1, ?2
       WHERE (SELECT COUNT(*) FROM shelf_uploads WHERE addr = ?1 AND at > ?2 - ?3) < ?4`,
    )
    .bind(addr, now, HOUR_MS, MAX_UPLOADS_PER_HOUR)
    .run();
  return meta.changes === 1;
}

/** The body, or null past the cap, which is refused unread where the
 * request declares its length and as soon as it passes the cap where not. */
async function readCapped(
  request: Request,
  limit: number,
): Promise<Uint8Array | null> {
  if (Number(request.headers.get('content-length') ?? 0) > limit) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

/** Where the upload came from, by Cloudflare's reading of the address: a
 * place, never the address. XX is "unknown" and T1 is Tor: neither is a
 * place. */
export function placeOf(
  cf: Request['cf'] | undefined,
): GeoLocation | undefined {
  const text = (v: unknown): string | undefined =>
    typeof v === 'string' && v.trim().length > 0 ? v.trim() : undefined;
  const country = text(cf?.country)?.toUpperCase();
  if (!country || !/^[A-Z]{2}$/.test(country)) return undefined;
  if (country === 'XX' || country === 'T1') return undefined;
  const region = text(cf?.regionCode);
  const city = text(cf?.city);
  return {country, ...(region ? {region} : {}), ...(city ? {city} : {})};
}

async function upload(
  request: Request,
  env: ShelfEnv,
  ctx: Pick<ExecutionContext, 'waitUntil'>,
  params: URLSearchParams,
): Promise<Response> {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const now = Date.now();
  if (!(await claimSlot(env.DB, ip, now))) {
    return json(429, {error: 'too many uploads'});
  }
  let body: Uint8Array | null;
  try {
    body = await readCapped(request, MAX_UPLOAD_BYTES);
  } catch {
    // The client went away mid-body: there is no one to answer.
    return json(400, {error: 'aborted'});
  }
  if (body === null) return json(413, {error: 'too large'});
  const replay = parseReplay(new TextDecoder().decode(body));
  if (replay === null) {
    // Logged, because this is where a client that broke its recording
    // shows up, and nothing else would ever say so.
    logEvent('replay_upload', 'replay upload refused (unreadable)', {
      ip,
      ok: false,
      reason: 'unreadable',
      bytes: body.byteLength,
    });
    return json(400, {error: 'unreadable'});
  }
  const plain = new TextEncoder().encode(serializeReplay(replay));
  const stored = zstdCompressSync(plain, {
    params: {[constants.ZSTD_c_compressionLevel]: ZSTD_LEVEL},
  });
  const id = mintReplayId(new Date(now));
  const location = placeOf(request.cf);
  const summary = summarize(id, replay, {
    bytes: plain.byteLength,
    uploadedMs: now,
    source: sourceFrom(params),
    ending: endingFrom(params),
    location,
  });
  if (!(await store(env, id, now, stored, JSON.stringify(summary)))) {
    logEvent('replay_upload', 'replay upload refused (storage)', {
      ip,
      ok: false,
      reason: 'storage',
      bytes: body.byteLength,
    });
    return json(500, {error: 'storage'});
  }
  logEvent(
    'replay_upload',
    `replay ${id} uploaded ` +
      `(${summary.source}, ${summary.ending}, ${summary.endTick} ticks)`,
    {
      ip,
      ok: true,
      id,
      source: summary.source,
      ending: summary.ending,
      replayVersion: summary.replayVersion,
      endTick: summary.endTick,
      bytes: summary.bytes,
      storedBytes: stored.byteLength,
      commands: summary.commands,
      seats: summary.seats.length,
      mission: summary.mission ?? null,
      difficulty: summary.difficulty ?? null,
      country: location?.country ?? null,
      region: location?.region ?? null,
      city: location?.city ?? null,
    },
  );
  // After the answer: the client is not waiting on it.
  ctx.waitUntil(pruneShelf(env).catch(err => log('prune', err)));
  return json(201, {id});
}

/** The row, the bytes, then the row is ready. Answers whether it all
 * landed; where not, whatever did is taken away again, or left to the
 * cron pass where even that fails. */
async function store(
  env: ShelfEnv,
  id: string,
  now: number,
  bytes: Uint8Array,
  summary: string,
): Promise<boolean> {
  try {
    await env.DB.prepare(
      'INSERT INTO shelf_replays (id, uploaded_ms, size, summary) VALUES (?, ?, ?, ?)',
    )
      .bind(id, now, bytes.byteLength, summary)
      .run();
  } catch {
    return false;
  }
  try {
    await env.FILES.put(shelfKey(id), bytes);
    await env.DB.prepare('UPDATE shelf_replays SET ready = 1 WHERE id = ?')
      .bind(id)
      .run();
    return true;
  } catch {
    await drop(env, [id]).catch(err => log('undo', err));
    return false;
  }
}

/** Take recordings off the shelf: the bytes first, then the rows, so a
 * failure of R2 leaves the rows to try again. */
async function drop(env: ShelfEnv, ids: string[]): Promise<void> {
  // R2 deletes up to 1000 keys a call.
  for (let i = 0; i < ids.length; i += 1000) {
    await env.FILES.delete(ids.slice(i, i + 1000).map(shelfKey));
  }
  await env.DB.prepare(
    'DELETE FROM shelf_replays WHERE id IN (SELECT value FROM json_each(?))',
  )
    .bind(JSON.stringify(ids))
    .run();
}

/** Bring the shelf back inside its limits, oldest first: every ready
 * recording past the newest MAX_STORED_REPLAYS, or past the newest that fit
 * in MAX_STORED_BYTES together. Answers how many went. */
export async function pruneShelf(env: ShelfEnv): Promise<number> {
  const {results} = await env.DB.prepare(
    `SELECT id FROM (
       SELECT id, ROW_NUMBER() OVER w AS n, SUM(size) OVER w AS total
       FROM shelf_replays WHERE ready = 1
       WINDOW w AS (ORDER BY id DESC)
     ) WHERE n > ? OR total > ?`,
  )
    .bind(MAX_STORED_REPLAYS, MAX_STORED_BYTES)
    .all<{id: string}>();
  if (results.length > 0)
    await drop(
      env,
      results.map(r => r.id),
    );
  return results.length;
}

function log(step: string, err: unknown): void {
  console.log(`[shelf] ${step} failed: ${String(err)}`);
}

/**
 * The shelf's part of the hourly cron pass. Each step runs whatever the
 * one before did:
 *
 * - a row still unready past the grace period is the wreck of an upload,
 *   and goes with whatever bytes it may have;
 * - the budget's stamps older than an hour go;
 * - the shelf is pruned to its limits, in case an upload's own prune
 *   failed.
 */
export async function cleanShelf(env: ShelfEnv, now: number): Promise<void> {
  try {
    const {results} = await env.DB.prepare(
      'SELECT id FROM shelf_replays WHERE ready = 0 AND uploaded_ms < ? LIMIT 1000',
    )
      .bind(now - STORE_GRACE_MS)
      .all<{id: string}>();
    if (results.length > 0)
      await drop(
        env,
        results.map(r => r.id),
      );
  } catch (err) {
    log('wreck sweep', err);
  }
  try {
    await env.DB.prepare('DELETE FROM shelf_uploads WHERE at <= ?')
      .bind(now - HOUR_MS)
      .run();
  } catch (err) {
    log('budget sweep', err);
  }
  await pruneShelf(env).catch(err => log('prune', err));
}
