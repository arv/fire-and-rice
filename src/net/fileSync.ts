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
  withFiles,
  setLastSeq,
  setRoomRefused,
  type Entry,
  type Room,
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

/** Send the deletes owed. Answers whether one waits on an upload still
 * under way: it is tried again, but nothing else need wait for it. */
async function sendDeletes(ask: Ask, kind: FileKind): Promise<boolean> {
  // A file still marked here is still being removed (deleteSaveFile): its
  // delete is not owed until the browser has let it go.
  const here = new Set(Array.from(entries(kind).values(), e => e.id));
  let busy = false;
  for (const id of owedDeletes(kind)) {
    if (here.has(id)) continue;
    const res = await ask(path(kind, id), {method: 'DELETE'}, DELETE_ANSWERS);
    // An upload of it still under way: its delete waits for it.
    if (res.status === 423) busy = true;
    else deleteTaken(kind, id);
  }
  return busy;
}

/** Mark `name`, or stop the sync where the mark cannot be kept (storage
 * full or denied): going on without it would upload or download the same
 * file again under a new id. */
function keep(kind: FileKind, name: string, entry: Entry | null): void {
  if (!setEntry(kind, name, entry)) throw new Later();
}

function keepSeq(kinds: readonly FileKind[], seq: number): void {
  if (!setLastSeq(kinds, seq)) throw new Later();
}

/** Remove a file here, or stop where the browser refuses: its mark stays,
 * so it is neither forgotten nor sent up again. */
async function removeHere(shelf: Shelf, name: string): Promise<void> {
  if (!(await shelf.remove(name))) throw new Later();
  keep(shelf.kind, name, null);
  filesChanged();
}

/** Mark `name` with `entry` if it is still the file `id` once the lock is
 * held: one deleted here meanwhile, and maybe another saved under its
 * name, is not the file the answer is about. */
function markIfStill(
  kind: FileKind,
  name: string,
  id: string,
  entry: Entry,
): Promise<void> {
  return withFiles(kind, async () => {
    if (entryOf(kind, name)?.id === id) keep(kind, name, entry);
  });
}

/** Remove `name` for the account, if it is still the file `id` once the
 * lock is held: one deleted here meanwhile, and maybe another saved under
 * its name, is not the file the account deleted. One the player is being
 * asked about stays, for the answer to decide. */
function removeIfStill(shelf: Shelf, name: string, id: string): Promise<void> {
  return withFiles(shelf.kind, async () => {
    const entry = entryOf(shelf.kind, name);
    if (entry?.id === id && entry.state !== 'ask')
      await removeHere(shelf, name);
  });
}

/** This device's files, or stop where they cannot be read: an empty list
 * from a failure would read as every file gone. */
async function listHere(shelf: Shelf): Promise<{name: string; file: File}[]> {
  const files = await shelf.list();
  if (files === null) throw new Later();
  return files;
}

/** Where each id of this device's files is, by id; kept current by the
 * pull that reads it. */
type Ids = Map<string, string>;

function byId(shelf: Shelf): Ids {
  const out: Ids = new Map();
  for (const [name, entry] of entries(shelf.kind)) out.set(entry.id, name);
  return out;
}

/** Bring one file of the account's onto this device. */
async function download(
  ask: Ask,
  shelf: Shelf,
  ids: Ids,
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
  const decoded = await decodeFile(
    new Uint8Array(await res.arrayBuffer()),
    row.codec,
    row.hash,
  );
  // Damaged on the way: never kept, and fetched again next time.
  if ('fault' in decoded) {
    if (decoded.fault === 'damaged') throw new Later();
    // The bytes the account holds, and no text: passed over, as above.
    console.warn(`[files] ${row.id}: not a file this build can read`);
    return;
  }
  const text = decoded.text;
  // Where the name and its free variants are taken (or too long to take a
  // suffix), a name of its own, from its id.
  const name = await withFiles(shelf.kind, async () => {
    const name =
      (await shelf.write(row.name, text)) ??
      (await shelf.write(
        `${row.name.slice(0, 51)} ${row.id.slice(0, 8)}`,
        text,
      ));
    if (name === null) throw new Later();
    // Unmarked, the copy would come down again beside itself next time,
    // and go up as a save of its own: taken back instead.
    if (!setEntry(shelf.kind, name, {id: row.id, state: 'synced'})) {
      await shelf.remove(name);
      throw new Later();
    }
    return name;
  });
  ids.set(row.id, name);
  filesChanged();
}

async function apply(
  ask: Ask,
  shelf: Shelf,
  ids: Ids,
  row: FileRow,
): Promise<void> {
  let here = ids.get(row.id);
  // Deleted here meanwhile, and maybe another save made under its name:
  // that one is not this file.
  if (here !== undefined && entryOf(shelf.kind, here)?.id !== row.id) {
    ids.delete(row.id);
    here = undefined;
  }
  if (row.state === 'deleted') {
    if (here === undefined) return;
    ids.delete(row.id);
    await removeIfStill(shelf, here, row.id);
    return;
  }
  if (here !== undefined) {
    if (entryOf(shelf.kind, here)?.state !== 'synced')
      await markIfStill(shelf.kind, here, row.id, {
        id: row.id,
        state: 'synced',
      });
    return;
  }
  // Deleted here, and the delete not taken yet: not to be brought back.
  if (deleteOwed(shelf.kind, row.id)) return;
  await download(ask, shelf, ids, row);
}

/** The account's changes since the last listing, applied here. */
async function pull(ask: Ask, shelf: Shelf): Promise<void> {
  const kinds = [shelf.kind];
  const ids = byId(shelf);
  for (;;) {
    const since = lastSeq(kinds);
    const res = await ask(`/api/files?since=${since}`);
    const body = (await res.json()) as FilesBody;
    const rows = body.rows.filter(r => r.kind === shelf.kind);
    if (body.full) {
      await reconcile(ask, shelf, ids, rows);
      keepSeq(kinds, body.seq);
      return;
    }
    for (const row of rows) {
      await apply(ask, shelf, ids, row);
      keepSeq(kinds, row.seq);
    }
    keepSeq(kinds, body.seq);
    if (!body.more) return;
  }
}

/** Every live file of the account, against this device's: whatever it
 * lacks comes down; a file the account had and no longer lists is asked
 * about, never uploaded unasked. */
async function reconcile(
  ask: Ask,
  shelf: Shelf,
  ids: Ids,
  rows: FileRow[],
): Promise<void> {
  const live = new Set(rows.map(r => r.id));
  const gone = (entry: Entry | null): entry is Entry =>
    entry?.state === 'synced' && !live.has(entry.id);
  if (Array.from(entries(shelf.kind).values()).some(gone))
    // Read again once the lock is held: a delete here, and a save under the
    // name, may have come first.
    await withFiles(shelf.kind, async () => {
      for (const [name, entry] of entries(shelf.kind))
        if (gone(entry)) keep(shelf.kind, name, {id: entry.id, state: 'ask'});
      filesChanged();
    });
  for (const row of rows) await apply(ask, shelf, ids, row);
}

/** Every file here the account lacks, uploaded. */
async function push(ask: Ask, shelf: Shelf): Promise<void> {
  const kind = shelf.kind;
  let later = false;
  /** Why an upload was refused for want of room, if one was. */
  let room: Room = null;
  for (const {name, file} of await listHere(shelf)) {
    // The account has it: no lock asked for (and asked again below).
    const known = entryOf(kind, name);
    if (known && known.state !== 'new') continue;
    // Read and given its id in one step, so that a delete comes before
    // (and the file is not read) or after (and the id is owed a delete).
    const taken = await withFiles(kind, async () => {
      const entry = entryOf(kind, name);
      if (entry && entry.state !== 'new') return null;
      const text = await shelf.read(name);
      // Empty: a save still being written, which the browser shows empty
      // until it is closed. Its write marks it once it is whole.
      if (!text) return null;
      if (entry) return {entry, text};
      // Written before it could be given an id (or by a build before
      // syncing): one now.
      const given: Entry = {id: crypto.randomUUID(), state: 'new'};
      keep(kind, name, given);
      return {entry: given, text};
    });
    if (!taken) continue;
    const {entry, text} = taken;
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
    // Deleted here while it went up, and maybe a new file saved under its
    // name: the answer is about a file that is no longer this one (and is
    // asked again under the lock before anything is marked).
    if (entryOf(kind, name)?.id !== entry.id) continue;
    switch (res.status) {
      case 201:
      case 200:
        await markIfStill(kind, name, entry.id, {
          id: entry.id,
          state: 'synced',
        });
        break;
      case 412:
        // The id is taken by other bytes: this file is a file of its own.
        await markIfStill(kind, name, entry.id, {
          id: crypto.randomUUID(),
          state: 'new',
        });
        later = true;
        break;
      case 410:
        // Deleted in the account, from another device: deleted here too.
        await removeIfStill(shelf, name, entry.id);
        break;
      case 507:
        // No room for this one: it stays here, and the player is told. A
        // smaller one may still fit, but where the account holds as many
        // files as it can, none will. The next change tries again.
        room =
          ((await res.json()) as FileAnswerBody).status === 'too-many'
            ? 'too-many'
            : 'full';
        break;
      case 400:
      case 404:
      case 413:
        await markIfStill(kind, name, entry.id, {
          id: entry.id,
          state: 'refused',
        });
        break;
      default:
        // 422 (the bytes did not arrive whole), 423 (busy).
        later = true;
    }
    if (room === 'too-many') break;
  }
  // The last word on room: none refused, nothing here waits on it.
  setRoomRefused(room);
  if (later) throw new Later();
}

/** Forget what the index holds of files that are no longer here, deleted
 * by no player (cleared by the browser, say). A file the account had is
 * then listed again from the start, so that it comes back down. */
async function prune(shelf: Shelf): Promise<void> {
  const here = new Set((await listHere(shelf)).map(f => f.name));
  for (const [name, entry] of entries(shelf.kind)) {
    if (here.has(name)) continue;
    // The listing restarted first: forgotten before that, the file would
    // not be listed again.
    if (entry.state === 'synced') keepSeq([shelf.kind], 0);
    keep(shelf.kind, name, null);
  }
}

/** One sync of `shelf`'s files with the account. */
export async function syncFiles(ask: Ask, shelf: Shelf): Promise<void> {
  await prune(shelf);
  const busy = await sendDeletes(ask, shelf.kind);
  await pull(ask, shelf);
  await push(ask, shelf);
  if (busy) throw new Later();
}
