/**
 * The local half of syncing saved games (docs/login.md, "Syncing"): the
 * account's sync index, beside its files. Each local file of an account
 * has a random id, given when it is written (or, for a file written
 * before, at the next sync) and kept when it is downloaded, and a state:
 *
 *   new      not in the account yet: the next sync uploads it
 *   synced   the account has it
 *   ask      a full listing did not have it: it may have been deleted
 *            elsewhere, and the player is asked whether to put it back
 *   refused  the server will never take it (too large, say)
 *
 * Beside them: the ids the player deleted here that the server has yet to
 * delete, the change number the last listing reached, and whether the
 * quota refused an upload. All in localStorage under the account's prefix,
 * a key each, so that two tabs never write over each other's marks. A
 * guest has none of it: nothing of a guest's is synced.
 *
 * No network here: the save store marks its writes and deletes through it.
 */
import {stashGet, stashSet} from '../app/stash';
import type {FileKind} from '../protocol/files';
import {accountKey, activeAccountId} from './activeAccount';
import {localChanged} from './syncStore';

/** One kind of file on this device, as the sync reads and changes it. */
export interface Shelf {
  kind: FileKind;
  /** Every file, with its name and its bytes (read lazily); null where
   * the files could not be read, which is not the same as none. */
  list(): Promise<{name: string; file: File}[] | null>;
  read(name: string): Promise<string | null>;
  /** Write under `name`, or a free variant of it; the name used, or null. */
  write(name: string, data: string): Promise<string | null>;
  /** Answers whether the file is gone (or was never there). */
  remove(name: string): Promise<boolean>;
  /** The head a row shows, from the file's first bytes; null for none. */
  meta(head: string): string | null;
}

export type EntryState = 'new' | 'synced' | 'ask' | 'refused';

export interface Entry {
  id: string;
  state: EntryState;
}

const ENTRY = 'file:';
const GONE = 'file-gone:';
const SEQ = 'files-seq';
const FULL = 'files-full';

/** Where there is no lock manager: one queue per lock, for this page. */
const queues = new Map<string, Promise<unknown>>();

/** Run `run` holding the account's lock on its files of `kind`. A delete
 * here holds it, and so does each step of a sync that reads or changes a
 * file here and what the index says of it, so that neither runs in the
 * middle of the other; no request to the server is made holding it. */
export function withFiles<T>(
  kind: FileKind,
  run: () => Promise<T>,
): Promise<T> {
  const name = `files:${accountKey(kind)}`;
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(name, run);
  const next = (queues.get(name) ?? Promise.resolve()).then(run, run);
  queues.set(
    name,
    next.catch(() => {}),
  );
  return next;
}

const entryKey = (kind: FileKind, name: string): string =>
  accountKey(`${ENTRY}${kind}:${name}`);

/** Every localStorage key that starts with `prefix`. */
function keysFrom(prefix: string): string[] {
  const out: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix)) out.push(key);
    }
  } catch {
    // Storage denied: nothing marked.
  }
  return out;
}

export function entryOf(kind: FileKind, name: string): Entry | null {
  const raw = stashGet('local', entryKey(kind, name));
  const [id, state] = raw?.split(' ') ?? [];
  return id && state ? {id, state: state as EntryState} : null;
}

/** Answers whether the mark was kept: where storage is full or denied it
 * is not. */
export function setEntry(
  kind: FileKind,
  name: string,
  entry: Entry | null,
): boolean {
  return stashSet(
    'local',
    entryKey(kind, name),
    entry && `${entry.id} ${entry.state}`,
  );
}

/** Every file of `kind` the index knows, by name. */
export function entries(kind: FileKind): Map<string, Entry> {
  const prefix = entryKey(kind, '');
  const out = new Map<string, Entry>();
  for (const key of keysFrom(prefix)) {
    const name = key.slice(prefix.length);
    const entry = entryOf(kind, name);
    if (entry) out.set(name, entry);
  }
  return out;
}

const watchers = new Set<() => void>();

/** Another tab changed the index: its files changed too, and a file it
 * wrote or deleted is owed by this tab as well, since that tab may close
 * before it syncs. */
function heard(e: StorageEvent): void {
  const prefix = accountKey(ENTRY.slice(0, -1));
  if (
    activeAccountId() === null ||
    (e.key !== null && !e.key.startsWith(prefix))
  )
    return;
  filesChanged();
  if (
    e.key === null ||
    e.key.startsWith(accountKey(GONE)) ||
    (e.newValue?.endsWith(' new') ?? false)
  )
    localChanged();
}
if (typeof addEventListener === 'function') addEventListener('storage', heard);

/** Hear of every change to the files on this device (a download, a delete
 * from elsewhere, another tab's save) or to what the sync has to say (the
 * quota, files to ask about). Returns what stops that. */
export function onFilesChanged(watch: () => void): () => void {
  watchers.add(watch);
  return () => watchers.delete(watch);
}

export function filesChanged(): void {
  for (const watch of watchers) watch();
}

/** The player wrote a file here: for an account, it gets its id (unless a
 * sync gave it one first) and is owed to the server. */
export function fileWritten(kind: FileKind, name: string): void {
  if (activeAccountId() === null) return;
  // A sync that listed the file before this ran has given it one already,
  // and may have sent it under that: kept, so it goes up once.
  if (!entryOf(kind, name))
    setEntry(kind, name, {id: crypto.randomUUID(), state: 'new'});
  localChanged();
  filesChanged();
}

/** The player is deleting a file here: where it has an id, the server is
 * owed its delete, so the account's other devices delete it too. Marked
 * before the file goes, so that no sync in between can forget it. Answers
 * whether the delete may go ahead: not where the mark could not be kept,
 * since the file would then come back from the account. An id the server
 * never had answers 404, and the mark goes. */
export function fileRemoving(kind: FileKind, name: string): boolean {
  if (activeAccountId() === null) return true;
  const entry = entryOf(kind, name);
  return (
    !entry || stashSet('local', accountKey(`${GONE}${kind}:${entry.id}`), '1')
  );
}

/** The delete fileRemoving began is done: the file is `gone`, or the
 * browser kept it, and then nothing is owed after all. A file that had no
 * id when the delete began may have been given one, and uploaded, by a
 * sync meanwhile: its delete is owed now. */
export function fileRemoved(kind: FileKind, name: string, gone: boolean): void {
  if (activeAccountId() === null) return;
  const entry = entryOf(kind, name);
  if (!gone) {
    if (entry) deleteTaken(kind, entry.id);
    return;
  }
  if (entry) {
    stashSet('local', accountKey(`${GONE}${kind}:${entry.id}`), '1');
    setEntry(kind, name, null);
  }
  localChanged();
}

/** Ids of `kind` deleted here that the server has yet to delete. */
export function owedDeletes(kind: FileKind): string[] {
  const prefix = accountKey(`${GONE}${kind}:`);
  return keysFrom(prefix).map(key => key.slice(prefix.length));
}

export function deleteOwed(kind: FileKind, id: string): boolean {
  return stashGet('local', accountKey(`${GONE}${kind}:${id}`)) !== null;
}

export function deleteTaken(kind: FileKind, id: string): void {
  stashSet('local', accountKey(`${GONE}${kind}:${id}`), null);
}

/** The change number the last listing of `kinds` reached. Kept per set of
 * kinds: a listing that skipped one kind's rows is no start for syncing
 * that kind too. */
export function lastSeq(kinds: readonly FileKind[]): number {
  return (
    Number(stashGet('local', accountKey(`${SEQ}:${kinds.join('+')}`))) || 0
  );
}

export function setLastSeq(kinds: readonly FileKind[], seq: number): boolean {
  return stashSet(
    'local',
    accountKey(`${SEQ}:${kinds.join('+')}`),
    String(seq),
  );
}

/** Why the server last refused an upload for want of room: 'full' (the
 * quota) or 'too-many' (files), or null where the last upload got in. */
export type Room = 'full' | 'too-many' | null;

export function roomRefused(): Room {
  return stashGet('local', accountKey(FULL)) as Room;
}

export function setRoomRefused(room: Room): void {
  if (roomRefused() === room) return;
  stashSet('local', accountKey(FULL), room);
  filesChanged();
}

/** The files a full listing found missing from the account, which wait on
 * the player: each name, newest first. */
export function filesToAsk(shelf: Shelf): string[] {
  return [...entries(shelf.kind)]
    .filter(([, e]) => e.state === 'ask')
    .map(([name]) => name)
    .sort()
    .reverse();
}

/** The player's answer for a file the account no longer lists: put back,
 * it is uploaded as a new file with a new id; not, it is deleted here. */
export async function answerAsked(
  shelf: Shelf,
  name: string,
  putBack: boolean,
): Promise<void> {
  if (entryOf(shelf.kind, name)?.state !== 'ask') return;
  if (putBack) {
    setEntry(shelf.kind, name, {id: crypto.randomUUID(), state: 'new'});
    localChanged();
  } else {
    // Not removed (the browser refused): asked again, never uploaded.
    if (!(await shelf.remove(name))) return;
    setEntry(shelf.kind, name, null);
  }
  filesChanged();
}
