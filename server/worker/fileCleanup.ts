/**
 * The cleanup pass of the file routes (docs/login.md, "Uploads and quota"),
 * on the Worker's cron trigger. It repairs whatever a crash left between
 * the steps of an upload or a delete, expires old tombstones, and now and
 * then checks R2 against the rows:
 *
 * - an upload still `uploading` after an hour is finished where R2 holds
 *   exactly its bytes, and dropped, with its size given back, where not
 *   (the Worker gives up on an upload after half that, fileRoutes.ts, so no
 *   late write can land after);
 * - a row left `deleting` has its delete tried again;
 * - a tombstone 180 days old goes, and `purged_seq` rises past it;
 * - each run takes one sixteenth of the accounts, by the first digit of
 *   their id: every object under their prefix with no row is deleted, the
 *   sweep going on where the slice's last run stopped, and `used_bytes` is
 *   counted again from the rows.
 *
 * Every step is safe to run again after any failure: each acts only on
 * what it finds left, and one that fails leaves the rest to run.
 */
import {fileKey, type FileKind} from '../../src/protocol/files.ts';
import {
  finishDelete,
  settleUpload,
  storedAsDeclared,
  UPLOAD_MS,
  type FileBucket,
} from './fileRoutes.ts';

export const ABANDONED_MS = 2 * UPLOAD_MS;
export const TOMBSTONE_MS = 180 * 24 * 60 * 60_000;
/** How old an object with no row must be before the sweep deletes it. A
 * failed upload drops its object and row, and the device may send the
 * same id again: the sweep, between reading the keys and the rows, must
 * not take that new object for the old one. Only an object written long
 * before anything still running is an orphan for certain. */
export const ORPHAN_MS = 24 * 60 * 60_000;
/** Rows of one kind of repair taken per run; the rest wait for the next. */
const BATCH = 200;
/** R2 listing pages read per run, at most 1000 keys each. */
const PAGES = 20;

export interface CleanupEnv {
  DB: D1Database;
  FILES: FileBucket & Pick<R2Bucket, 'list'>;
}

const SLICES = '0123456789abcdef';

// The pending-rows index (0004) is partial, `state <> 'ready'`, and
// SQLite uses it only where a query says so in those words: each query of
// it below repeats the predicate.

async function step(name: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (err) {
    console.log(`[files] cleanup: ${name} failed: ${String(err)}`);
  }
}

export async function cleanFiles(env: CleanupEnv, now: number): Promise<void> {
  const db = env.DB;
  await step('abandoned uploads', async () => {
    const {results} = await db
      .prepare(
        "SELECT user_id AS user, kind, id, hash, size FROM files WHERE state = 'uploading' AND state <> 'ready' AND created_at < ? LIMIT ?",
      )
      .bind(now - ABANDONED_MS, BATCH)
      .all<{
        user: string;
        kind: FileKind;
        id: string;
        hash: string;
        size: number;
      }>();
    for (const row of results)
      await step(`upload ${row.id}`, async () => {
        const stored = await storedAsDeclared(
          env.FILES,
          row,
          row.hash,
          row.size,
        );
        await settleUpload(db, env.FILES, row, stored);
      });
  });
  await step('unfinished deletes', async () => {
    const {results} = await db
      .prepare(
        "SELECT user_id AS user, kind, id FROM files WHERE state = 'deleting' AND state <> 'ready' LIMIT ?",
      )
      .bind(BATCH)
      .all<{user: string; kind: FileKind; id: string}>();
    for (const row of results)
      await step(`delete ${row.id}`, () => finishDelete(db, env.FILES, row));
  });
  await step('old tombstones', async () => {
    // One batch, the same rows in both: the mark first, then the rows.
    const old = "state = 'deleted' AND state <> 'ready' AND deleted_at < ?1";
    await db.batch([
      db
        .prepare(
          `UPDATE users SET purged_seq = MAX(purged_seq,
             (SELECT MAX(seq) FROM files WHERE user_id = users.id AND ${old}))
           WHERE id IN (SELECT user_id FROM files WHERE ${old})`,
        )
        .bind(now - TOMBSTONE_MS),
      db.prepare(`DELETE FROM files WHERE ${old}`).bind(now - TOMBSTONE_MS),
    ]);
  });
  const slice = SLICES[new Date(now).getUTCHours() % SLICES.length]!;
  await step(`objects without a row, slice ${slice}`, () =>
    sweep(env, slice, now),
  );
  await step(`used bytes, slice ${slice}`, async () => {
    // One statement: no reservation or refund can land between the sum and
    // the write.
    await db
      .prepare(
        `UPDATE users SET used_bytes = (SELECT COALESCE(SUM(size), 0) FROM files
           WHERE user_id = users.id AND state IN ('uploading', 'ready', 'deleting'))
         WHERE id LIKE ?`,
      )
      .bind(`${slice}%`)
      .run();
  });
}

/** Delete every object under the accounts of `slice` that no row records
 * and that was written a day or more ago (ORPHAN_MS). A row is written
 * before its object and removed only after it, so an object with no row is
 * one nobody will ever ask for. A run reads at most PAGES pages, from
 * where the last run of the slice stopped (file_sweeps), so a slice of any
 * size is swept to its end over the runs that follow, and then again. */
async function sweep(
  env: CleanupEnv,
  slice: string,
  now: number,
): Promise<void> {
  const db = env.DB;
  let after = (
    await db
      .prepare('SELECT after FROM file_sweeps WHERE slice = ?')
      .bind(slice)
      .first<{after: string}>()
  )?.after;
  for (let page = 0; page < PAGES; page++) {
    const listing = await env.FILES.list({
      prefix: `u/${slice}`,
      ...(after === undefined ? {} : {startAfter: after}),
    });
    const byUser = new Map<string, string[]>();
    for (const {key, uploaded} of listing.objects) {
      if (uploaded.getTime() > now - ORPHAN_MS) continue;
      const user = key.split('/')[1] ?? '';
      byUser.set(user, [...(byUser.get(user) ?? []), key]);
    }
    for (const [user, keys] of byUser) {
      const {results} = await db
        .prepare('SELECT kind, id FROM files WHERE user_id = ?')
        .bind(user)
        .all<{kind: FileKind; id: string}>();
      const known = new Set(results.map(r => fileKey(user, r.kind, r.id)));
      const orphans = keys.filter(key => !known.has(key));
      if (orphans.length) await env.FILES.delete(orphans);
    }
    const lastKey = listing.objects.at(-1)?.key;
    if (!listing.truncated || lastKey === undefined) {
      // At the end: the next run of the slice starts from its beginning.
      await db
        .prepare('DELETE FROM file_sweeps WHERE slice = ?')
        .bind(slice)
        .run();
      return;
    }
    after = lastKey;
  }
  await db
    .prepare(
      'INSERT INTO file_sweeps (slice, after) VALUES (?1, ?2) ON CONFLICT (slice) DO UPDATE SET after = ?2',
    )
    .bind(slice, after)
    .run();
}
