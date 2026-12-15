/**
 * Saved games, mirrored to a signed-in player's account (docs/login.md,
 * "Syncing"): the part of each sync (sync.ts) that copies files. Files are
 * never edited, so there is nothing to merge: each side gets what it lacks,
 * matched by the id the sync index keeps (fileIndex.ts).
 *
 * A sync of files:
 *
 * 1. sends every delete the player made here;
 * 2. lists the account's changes since the last listing, a page at a time,
 *    deleting here every file tombstoned there and downloading every file
 *    this device lacks; the place reached is kept after each row, so a
 *    download that fails is tried again from there;
 * 3. uploads every file here the account lacks, compressed (fileCodec.ts).
 *
 * Where the server has forgotten tombstones the last listing did not see,
 * it lists every live file instead (`full`), and a file here that the
 * account had and no longer lists may have been deleted elsewhere: it is
 * neither uploaded nor deleted, and the player is asked whether to put it
 * back. One put back is a new file with a new id.
 *
 * A failure that may pass (offline, a busy file, too many uploads at once)
 * throws, and sync.ts tries the whole sync again later.
 */
import {HEAD_BYTES} from '../app/fileStore';
import {
  FILE_HEADERS,
  type FileAnswerBody,
  type FileKind,
  type FileRow,
  type FilesBody,
} from '../protocol/files';
import {CODEC, decodeFile, encodeFile} from './fileCodec';
import {
  deleteOwed,
  deleteTaken,
  entries,
  entryOf,
  filesChanged,
  lastSeq,
  owedDeletes,
  setEntry,
  setLastSeq,
  setRoomRefused,
  type Shelf,
} from './fileIndex';

/** One request as this page's account; any status in `accept` is answered
 * rather than thrown (sync.ts). */
export type Ask = (
  url: string,
  init?: RequestInit,
  accept?: ReadonlySet<number>,
) => Promise<Response>;

/** Try again later. */
class Later extends Error {}

const DELETE_ANSWERS = new Set([404, 423]);
/** Every answer an upload can have but a failure of the moment. */
const UPLOAD_ANSWERS = new Set([400, 404, 410, 412, 413, 422, 423, 507]);

const path = (kind: FileKind, id: string): string => `/api/files/${kind}/${id}`;

async function sendDeletes(ask: Ask, kind: FileKind): Promise<void> {
  let busy = false;
  for (const id of owedDeletes(kind)) {
    const res = await ask(path(kind, id), {method: 'DELETE'}, DELETE_ANSWERS);
    // An upload of it still under way: its delete waits for it.
    if (res.status === 423) busy = true;
    else deleteTaken(kind, id);
  }
  if (busy) throw new Later();
}

/** Bring one file of the account's onto this device. */
async function download(
  ask: Ask,
  shelf: Shelf,
  row: Extract<FileRow, {state: 'ready'}>,
): Promise<void> {
  // A codec this build cannot read: no retry will read it either, so the
  // listing moves past it rather than stop there for good.
  // (Typed as this build's codecs; a newer server can name another.)
  const codec: string = row.codec;
  if (codec !== CODEC) {
    console.warn(`[files] ${row.id}: codec ${codec} unknown here`);
    return;
  }
  const res = await ask(path(shelf.kind, row.id), {}, new Set([404]));
  // Deleted since it was listed: its tombstone is in the next listing.
  if (res.status === 404) return;
  const text = await decodeFile(
    new Uint8Array(await res.arrayBuffer()),
    row.codec,
    row.hash,
  );
  // Damaged on the way: never kept, and fetched again next time.
  if (text === null) throw new Later();
  const name = await shelf.write(row.name, text);
  if (name === null) throw new Later();
  setEntry(shelf.kind, name, {id: row.id, state: 'synced'});
  filesChanged();
}

/** Where each id of this device's files is, by id. */
function byId(shelf: Shelf): Map<string, string> {
  const out = new Map<string, string>();
  for (const [name, entry] of entries(shelf.kind)) out.set(entry.id, name);
  return out;
}

async function apply(ask: Ask, shelf: Shelf, row: FileRow): Promise<void> {
  const here = byId(shelf).get(row.id);
  if (row.state === 'deleted') {
    if (here === undefined) return;
    await shelf.remove(here);
    setEntry(shelf.kind, here, null);
    filesChanged();
    return;
  }
  if (here !== undefined) {
    setEntry(shelf.kind, here, {id: row.id, state: 'synced'});
    return;
  }
  // Deleted here, and the delete not taken yet: not to be brought back.
  if (deleteOwed(shelf.kind, row.id)) return;
  await download(ask, shelf, row);
}

/** The account's changes since the last listing, applied here. */
async function pull(ask: Ask, shelf: Shelf): Promise<void> {
  const kinds = [shelf.kind];
  for (;;) {
    const since = lastSeq(kinds);
    const res = await ask(`/api/files?since=${since}`);
    if (!res.ok) throw new Later();
    const body = (await res.json()) as FilesBody;
    const rows = body.rows.filter(r => r.kind === shelf.kind);
    if (body.full) {
      await reconcile(ask, shelf, rows);
      setLastSeq(kinds, body.seq);
      return;
    }
    for (const row of rows) {
      await apply(ask, shelf, row);
      setLastSeq(kinds, row.seq);
    }
    setLastSeq(kinds, body.seq);
    if (!body.more) return;
  }
}

/** Every live file of the account, against this device's: whatever it
 * lacks comes down; a file the account had and no longer lists is asked
 * about, never uploaded unasked. */
async function reconcile(
  ask: Ask,
  shelf: Shelf,
  rows: FileRow[],
): Promise<void> {
  const live = new Set(rows.map(r => r.id));
  for (const [name, entry] of entries(shelf.kind))
    if (entry.state === 'synced' && !live.has(entry.id)) {
      setEntry(shelf.kind, name, {id: entry.id, state: 'ask'});
      filesChanged();
    }
  for (const row of rows) await apply(ask, shelf, row);
}

/** Every file here the account lacks, uploaded. */
async function push(ask: Ask, shelf: Shelf): Promise<void> {
  const kind = shelf.kind;
  let later = false;
  for (const {name, file} of await shelf.list()) {
    let entry = entryOf(kind, name);
    if (!entry) {
      // Written before it could be given an id (or by a build before
      // syncing): one now.
      entry = {id: crypto.randomUUID(), state: 'new'};
      setEntry(kind, name, entry);
    }
    if (entry.state !== 'new') continue;
    const text = await shelf.read(name);
    if (text === null) continue;
    const {bytes, hash} = await encodeFile(text);
    const meta = shelf.meta(await file.slice(0, HEAD_BYTES).text());
    const headers: Record<string, string> = {
      [FILE_HEADERS.name]: encodeURIComponent(name),
      [FILE_HEADERS.hash]: hash,
      [FILE_HEADERS.size]: String(bytes.byteLength),
      [FILE_HEADERS.codec]: CODEC,
      'content-type': 'application/octet-stream',
    };
    if (meta !== null) headers[FILE_HEADERS.meta] = encodeURIComponent(meta);
    const res = await ask(
      path(kind, entry.id),
      {method: 'PUT', headers, body: bytes as BodyInit},
      UPLOAD_ANSWERS,
    );
    switch (res.status) {
      case 201:
      case 200:
        setEntry(kind, name, {id: entry.id, state: 'synced'});
        break;
      case 412:
        // The id is taken by other bytes: this file is a file of its own.
        setEntry(kind, name, {id: crypto.randomUUID(), state: 'new'});
        later = true;
        break;
      case 410:
        // Deleted in the account, from another device: deleted here too.
        await shelf.remove(name);
        setEntry(kind, name, null);
        filesChanged();
        break;
      case 507:
        // No room: the file stays here, and the player is told. The next
        // change tries again; nothing is retried on a timer meanwhile.
        setRoomRefused(
          ((await res.json()) as FileAnswerBody).status === 'too-many'
            ? 'too-many'
            : 'full',
        );
        return;
      case 400:
      case 404:
      case 413:
        setEntry(kind, name, {id: entry.id, state: 'refused'});
        break;
      default:
        // 422 (the bytes did not arrive whole), 423 (busy).
        later = true;
    }
  }
  // Nothing here was refused for want of room: nothing waits on it.
  setRoomRefused(null);
  if (later) throw new Later();
}

/** Forget what the index holds of files that are no longer here, deleted
 * by no player (cleared by the browser, say). A file the account had is
 * then listed again from the start, so that it comes back down. */
async function prune(shelf: Shelf): Promise<void> {
  const here = new Set((await shelf.list()).map(f => f.name));
  for (const [name, entry] of entries(shelf.kind)) {
    if (here.has(name)) continue;
    setEntry(shelf.kind, name, null);
    if (entry.state === 'synced') setLastSeq([shelf.kind], 0);
  }
}

/** One sync of `shelf`'s files with the account. */
export async function syncFiles(ask: Ask, shelf: Shelf): Promise<void> {
  await prune(shelf);
  await sendDeletes(ask, shelf.kind);
  await pull(ask, shelf);
  await push(ask, shelf);
}
