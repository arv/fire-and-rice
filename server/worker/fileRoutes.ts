/**
 * Saved games and replays, kept in the cloud (docs/login.md, "Syncing" and
 * "Uploads and quota"; step 3 syncs saves, step 4 replays):
 *
 *   GET    /api/files?since=<seq>   the account's files changed since then
 *   GET    /api/files/:kind/:id     one file's bytes
 *   PUT    /api/files/:kind/:id     store one: reserve, stream, finish
 *   DELETE /api/files/:kind/:id     delete one, for good
 *
 * What is asked for is checked first, since it needs nothing stored: a kind
 * or an id that is not one is no route (404), and an upload that declares
 * no proper size, hash, codec or name is refused (400), before D1 or R2 is
 * touched. Then who asks, as for settings (syncRoutes.ts): a session, and
 * the X-Account header naming its account (409 otherwise).
 *
 * The bytes are compressed by the client (src/account/fileCodec.ts) and stored
 * as they come. The size, the hash and the quota all count those bytes;
 * the server never decompresses a file.
 *
 * The `files` row is the record of every byte in R2 and is written before
 * them. Every change to a row takes the account's next change number in the
 * same D1 batch, so a device listing by number never misses one.
 */
import {
  FILE_HEADERS,
  FILE_MAX_BYTES,
  FILE_META_MAX_BYTES,
  FILE_NAME,
  FILE_PAGE,
  FILE_ROW_LIMIT,
  QUOTA_BYTES,
  fileKey,
  isFileCodec,
  isFileId,
  isFileKind,
  type FileAnswerBody,
  type FileCodec,
  type FileKind,
  type FileRow,
  type FilesBody,
} from '../../src/protocol/files.ts';
import {replyHeaders, syncAccount} from './syncRoutes.ts';

/** What the routes need of R2: the bucket's own API, as much of it as is
 * used. */
export type FileBucket = Pick<R2Bucket, 'put' | 'get' | 'head' | 'delete'>;

export interface FileEnv {
  DB: D1Database;
  FILES: FileBucket;
  /** Uploads, per account. */
  UPLOAD_LIMIT: RateLimit;
}

/** How long an upload may stream before it fails as a whole. The cleanup
 * pass waits twice as long before it judges an upload abandoned. */
export const UPLOAD_MS = 30 * 60_000;

const FILE_PATH = /^\/api\/files\/([^/]+)\/([^/]+)$/;
const HASH = /^[0-9a-f]{64}$/;

type State = 'uploading' | 'ready' | 'deleting' | 'deleted';

/** One file, by its key in D1. */
interface Ref {
  user: string;
  kind: FileKind;
  id: string;
}

/** The declared file of an upload, or null where any of it is malformed. */
interface Declared {
  hash: string;
  size: number;
  codec: FileCodec;
  name: string;
  meta: string | null;
}

function decoded(raw: string | null): string | null {
  if (raw === null) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

function declared(headers: Headers): Declared | null {
  const size = Number(headers.get(FILE_HEADERS.size) ?? '');
  const hash = headers.get(FILE_HEADERS.hash) ?? '';
  const codec = headers.get(FILE_HEADERS.codec) ?? '';
  const name = decoded(headers.get(FILE_HEADERS.name));
  const rawMeta = headers.get(FILE_HEADERS.meta);
  const meta = rawMeta === null ? null : decoded(rawMeta);
  if (
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > FILE_MAX_BYTES ||
    !HASH.test(hash) ||
    !isFileCodec(codec) ||
    name === null ||
    !FILE_NAME.test(name) ||
    (rawMeta !== null &&
      (meta === null ||
        new TextEncoder().encode(meta).byteLength > FILE_META_MAX_BYTES))
  )
    return null;
  return {hash, size, codec, name, meta};
}

function hex(bytes: ArrayBuffer | undefined): string {
  return bytes
    ? Array.from(new Uint8Array(bytes), b =>
        b.toString(16).padStart(2, '0'),
      ).join('')
    : '';
}

/** `body` as a stream of exactly `size` bytes, within `ms`: one that runs
 * past the size, ends short of it or is still running at the end errors,
 * and so fails the R2 write it feeds, which then keeps nothing. On the
 * Workers runtime it ends in a FixedLengthStream, which R2 needs to take a
 * stream at all. */
export function exactly(
  body: ReadableStream<Uint8Array>,
  size: number,
  ms: number,
): ReadableStream<Uint8Array> {
  let seen = 0;
  const count = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, out) {
      seen += chunk.byteLength;
      if (seen > size) throw new Error('longer than declared');
      out.enqueue(chunk);
    },
    flush() {
      if (seen !== size) throw new Error('shorter than declared');
    },
  });
  const out: TransformStream<Uint8Array, Uint8Array> =
    typeof FixedLengthStream === 'function'
      ? new FixedLengthStream(size)
      : new TransformStream();
  // Errors travel on to `out` and so to whoever reads it; this promise is
  // only the pipe's own account of them.
  body
    .pipeThrough(count)
    .pipeTo(out.writable, {signal: AbortSignal.timeout(ms)})
    .catch(() => {});
  return out.readable;
}

/** The statements that move a row from `from` to `to`, taking the next
 * change number: the account's number first, then the row, both only where
 * the row is in `from`, so the batch changes both or neither. `refund`
 * gives the row's size back to the quota in the same step. */
function move(
  db: D1Database,
  {user, kind, id}: Ref,
  from: State,
  to: State,
  opts: {refund?: boolean; deletedAt?: number} = {},
): D1PreparedStatement[] {
  const row =
    'SELECT %s FROM files WHERE user_id = ?1 AND kind = ?2 AND id = ?3 AND state = ?4';
  return [
    db
      .prepare(
        `UPDATE users SET file_seq = file_seq + 1${
          opts.refund
            ? `, used_bytes = used_bytes - (${row.replace('%s', 'size')})`
            : ''
        } WHERE id = ?1 AND EXISTS (${row.replace('%s', '1')})`,
      )
      .bind(user, kind, id, from),
    db
      .prepare(
        `UPDATE files SET state = ?5, seq = (SELECT file_seq FROM users WHERE id = ?1),
           deleted_at = COALESCE(deleted_at, ?6)
         WHERE user_id = ?1 AND kind = ?2 AND id = ?3 AND state = ?4`,
      )
      .bind(user, kind, id, from, to, opts.deletedAt ?? null),
  ];
}

/** An upload that is done with: `ready` where its bytes are stored, or
 * otherwise gone, with its size given back. Answers whether it is ready. */
export async function settleUpload(
  db: D1Database,
  bucket: FileBucket,
  ref: Ref,
  stored: boolean,
): Promise<boolean> {
  if (stored) {
    await db.batch(move(db, ref, 'uploading', 'ready'));
    return true;
  }
  // The bytes first: a row is the record of what R2 holds, and goes last.
  await bucket.delete(fileKey(ref.user, ref.kind, ref.id));
  const where = 'user_id = ?1 AND kind = ?2 AND id = ?3 AND state = ?4';
  await db.batch([
    db
      .prepare(
        `UPDATE users SET used_bytes = used_bytes - (SELECT size FROM files WHERE ${where})
         WHERE id = ?1 AND EXISTS (SELECT 1 FROM files WHERE ${where})`,
      )
      .bind(ref.user, ref.kind, ref.id, 'uploading'),
    db
      .prepare(`DELETE FROM files WHERE ${where}`)
      .bind(ref.user, ref.kind, ref.id, 'uploading'),
  ]);
  return false;
}

/** Whether R2 holds exactly the bytes a row declares. */
export async function storedAsDeclared(
  bucket: FileBucket,
  ref: Ref,
  hash: string,
  size: number,
): Promise<boolean> {
  const object = await bucket.head(fileKey(ref.user, ref.kind, ref.id));
  return (
    object !== null &&
    object.size === size &&
    hex(object.checksums.sha256) === hash
  );
}

/** A row that is `deleting`: its bytes go, then it becomes `deleted` and
 * its size is given back. A failure of R2 leaves it `deleting`, to be tried
 * again. */
export async function finishDelete(
  db: D1Database,
  bucket: FileBucket,
  ref: Ref,
): Promise<void> {
  await bucket.delete(fileKey(ref.user, ref.kind, ref.id));
  await db.batch(move(db, ref, 'deleting', 'deleted', {refund: true}));
}

async function rowOf(
  db: D1Database,
  {user, kind, id}: Ref,
): Promise<{state: State; hash: string; size: number} | null> {
  return db
    .prepare(
      'SELECT state, hash, size FROM files WHERE user_id = ? AND kind = ? AND id = ?',
    )
    .bind(user, kind, id)
    .first();
}

interface ListedRow {
  kind: FileKind;
  id: string;
  state: State;
  seq: number;
  name: string;
  hash: string;
  size: number;
  codec: FileCodec;
  meta: string | null;
}

function listed(row: ListedRow): FileRow | null {
  const {kind, id, seq} = row;
  switch (row.state) {
    case 'uploading':
      return null;
    case 'ready':
      return {
        kind,
        id,
        state: 'ready',
        seq,
        name: row.name,
        hash: row.hash,
        size: row.size,
        codec: row.codec,
        meta: row.meta,
      };
    default:
      return {kind, id, state: 'deleted', seq};
  }
}

const COLUMNS = 'kind, id, state, seq, name, hash, size, codec, meta';

async function list(
  db: D1Database,
  user: string,
  since: number,
): Promise<FilesBody> {
  // One batch, so one moment: the account's numbers and its rows agree.
  const [account, page, live] = await db.batch<unknown>([
    db
      .prepare(
        'SELECT file_seq AS seq, purged_seq AS purged FROM users WHERE id = ?',
      )
      .bind(user),
    db
      .prepare(
        `SELECT ${COLUMNS} FROM files WHERE user_id = ? AND seq > ? ORDER BY seq LIMIT ?`,
      )
      .bind(user, since, FILE_PAGE),
    // Every live file, read only where it is the answer.
    db
      .prepare(
        `SELECT ${COLUMNS} FROM files WHERE user_id = ?1 AND state = 'ready'
           AND ?2 < (SELECT purged_seq FROM users WHERE id = ?1) ORDER BY seq`,
      )
      .bind(user, since),
  ]);
  const {seq, purged} = (
    account!.results as {seq: number; purged: number}[]
  )[0]!;
  if (since < purged) {
    // Tombstones after `since` are forgotten: no list of changes can be
    // trusted to show every delete, so here is every live file.
    const rows = (live!.results as ListedRow[]).flatMap(r => listed(r) ?? []);
    return {rows, seq, more: false, full: true};
  }
  const examined = page!.results as ListedRow[];
  return {
    rows: examined.flatMap(r => listed(r) ?? []),
    // Where the next page starts: past every row looked at, uploads
    // included. An upload that finishes takes a new number, and one that
    // fails leaves no row, so nothing skipped here is ever missed.
    seq: examined.at(-1)?.seq ?? since,
    more: examined.length === FILE_PAGE,
  };
}

async function download(
  db: D1Database,
  bucket: FileBucket,
  ref: Ref,
  json: (status: number, body?: unknown) => Response,
  headers: Headers,
): Promise<Response> {
  const row = await db
    .prepare(
      "SELECT hash, size, codec FROM files WHERE user_id = ? AND kind = ? AND id = ? AND state = 'ready'",
    )
    .bind(ref.user, ref.kind, ref.id)
    .first<{hash: string; size: number; codec: string}>();
  const object = row && (await bucket.get(fileKey(ref.user, ref.kind, ref.id)));
  if (!row || !object) return json(404, {error: 'no such file'});
  headers.set('content-type', 'application/octet-stream');
  headers.set('content-length', String(row.size));
  headers.set(FILE_HEADERS.hash, row.hash);
  headers.set(FILE_HEADERS.codec, row.codec);
  return new Response(object.body, {headers});
}

async function upload(
  env: FileEnv,
  ref: Ref,
  file: Declared,
  body: ReadableStream<Uint8Array> | null,
  now: number,
  json: (status: number, body?: unknown) => Response,
): Promise<Response> {
  const db = env.DB;
  const answer = (status: number, a: FileAnswerBody): Response =>
    json(status, a);
  // 1. Reserve: the row, as uploading, and its size on the quota, both or
  // neither. The row takes the number after the account's, and the account
  // moves on only where that row is now there: a row that was there before
  // has an older number, so only this insert can match.
  const [inserted] = await db.batch([
    db
      .prepare(
        `INSERT INTO files (user_id, kind, id, hash, name, size, codec, meta, state, seq, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'uploading', u.file_seq + 1, ?9 FROM users u
         WHERE u.id = ?1 AND u.deleted_at IS NULL AND u.used_bytes + ?6 <= ?10
           AND (SELECT COUNT(*) FROM files WHERE user_id = ?1 AND kind = ?2) < ?11
         ON CONFLICT DO NOTHING`,
      )
      .bind(
        ref.user,
        ref.kind,
        ref.id,
        file.hash,
        file.name,
        file.size,
        file.codec,
        file.meta,
        now,
        QUOTA_BYTES,
        FILE_ROW_LIMIT,
      ),
    db
      .prepare(
        `UPDATE users SET file_seq = file_seq + 1, used_bytes = used_bytes + ?2
         WHERE id = ?1 AND EXISTS (SELECT 1 FROM files
           WHERE user_id = ?1 AND kind = ?3 AND id = ?4 AND seq = users.file_seq + 1)`,
      )
      .bind(ref.user, file.size, ref.kind, ref.id),
  ]);
  if (inserted!.meta.changes !== 1) {
    // Nothing reserved: say why.
    if (body) await body.cancel().catch(() => {});
    const row = await rowOf(db, ref);
    if (row?.state === 'ready')
      return row.hash === file.hash && row.size === file.size
        ? answer(200, {status: 'have'})
        : answer(412, {status: 'conflict'});
    if (row?.state === 'uploading') return answer(423, {status: 'busy'});
    if (row) return answer(410, {status: 'deleted'});
    const account = await db
      .prepare(
        `SELECT used_bytes AS used,
           (SELECT COUNT(*) FROM files WHERE user_id = ?1 AND kind = ?2) AS rows
         FROM users WHERE id = ?1`,
      )
      .bind(ref.user, ref.kind)
      .first<{used: number; rows: number}>();
    if ((account?.rows ?? 0) >= FILE_ROW_LIMIT)
      return answer(507, {status: 'too-many'});
    return answer(507, {
      status: 'full',
      used: account?.used ?? 0,
      quota: QUOTA_BYTES,
    });
  }
  // 2. Stream, exactly the declared bytes, and R2 checks their hash.
  let stored = false;
  try {
    if (body) {
      await env.FILES.put(
        fileKey(ref.user, ref.kind, ref.id),
        exactly(body, file.size, UPLOAD_MS),
        {sha256: file.hash},
      );
      // 3. Finish: what R2 says it holds, not what was meant to arrive.
      stored = await storedAsDeclared(env.FILES, ref, file.hash, file.size);
    }
  } catch {
    stored = false;
  }
  try {
    return (await settleUpload(db, env.FILES, ref, stored))
      ? answer(201, {status: 'stored'})
      : answer(422, {status: 'mismatch'});
  } catch {
    // Left uploading: the cleanup pass settles it.
    return json(503, {error: 'try again'});
  }
}

async function remove(
  env: FileEnv,
  ref: Ref,
  now: number,
  json: (status: number, body?: unknown) => Response,
): Promise<Response> {
  const db = env.DB;
  const row = await rowOf(db, ref);
  if (!row) return json(404, {error: 'no such file'});
  if (row.state === 'uploading')
    return json(423, {status: 'busy'} satisfies FileAnswerBody);
  if (row.state === 'deleted') return json(204);
  // The tombstone first, which the other devices see; a row already
  // `deleting` only needs its bytes gone.
  if (row.state === 'ready')
    await db.batch(move(db, ref, 'ready', 'deleting', {deletedAt: now}));
  try {
    await finishDelete(db, env.FILES, ref);
  } catch {
    // Tombstoned, not yet deleted: the cleanup pass tries again.
    return json(503, {error: 'try again'});
  }
  return json(204);
}

/** One of the file routes, or null when the path is not one. */
export async function fileRoute(
  request: Request,
  env: FileEnv,
  now: number,
): Promise<Response | null> {
  const url = new URL(request.url);
  const method = request.method;
  if (url.pathname === '/api/files') {
    if (method !== 'GET') return null;
    const raw = url.searchParams.get('since') ?? '0';
    const since = /^\d{1,15}$/.test(raw) ? Number(raw) : NaN;
    if (!Number.isSafeInteger(since))
      return Response.json({error: 'bad since'}, {status: 400});
    const asker = await syncAccount(request, env.DB, now);
    if (asker instanceof Response) return asker;
    return asker.json(200, await list(env.DB, asker.session.userId, since));
  }
  const match = FILE_PATH.exec(url.pathname);
  if (!match || !['GET', 'PUT', 'DELETE'].includes(method)) return null;
  const [, kind, id] = match;
  if (!isFileKind(kind!) || !isFileId(id!))
    return Response.json(
      {error: 'no such file'},
      {status: 404, headers: {'cache-control': 'no-store'}},
    );
  const file = method === 'PUT' ? declared(request.headers) : null;
  if (method === 'PUT' && !file)
    return Response.json(
      {error: 'a file is declared by its size, hash, codec and name'},
      {status: 400, headers: {'cache-control': 'no-store'}},
    );
  const asker = await syncAccount(request, env.DB, now);
  if (asker instanceof Response) return asker;
  const {session, json} = asker;
  const ref: Ref = {user: session.userId, kind, id: id!};
  if (method === 'GET')
    return download(
      env.DB,
      env.FILES,
      ref,
      json,
      replyHeaders(request, session),
    );
  if (method === 'DELETE') return remove(env, ref, now, json);
  if (!(await env.UPLOAD_LIMIT.limit({key: session.userId})).success)
    return json(429, {error: 'too many uploads; wait a moment'});
  return upload(env, ref, file!, request.body, now, json);
}
