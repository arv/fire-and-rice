/**
 * Saved games: one JSON file per save under the OPFS directory /saves,
 * named by the datetime it was written — the same shape the replay shelf
 * has, and for the same reasons. A save used to be one localStorage key,
 * so saving overwrote the only slot there was and a big village could
 * blow the quota outright (a whole map plus every unit, well past the few
 * megabytes localStorage shares between all its keys). Here each save is
 * its own file: keep as many as you like, load any of them, delete the
 * ones you are done with.
 *
 * Storage mechanics live in fileStore; what lives here is what makes a
 * file a *save* — the metadata head a row shows, and the screening an
 * imported file has to pass.
 */

import {accountDir} from '../net/activeAccount';
import {
  fileRemoved,
  fileRemoving,
  withFiles,
  fileWritten,
  roomRefused,
  type Shelf,
} from '../net/fileIndex';
import {
  createFileStore,
  nameOfItsOwn,
  stampName,
  HEAD_BYTES,
  type ImportResult,
  type StoredFileInfo,
} from './fileStore';
import {
  looksLikeSave,
  readSaveMeta,
  readSaveWorldVersion,
  type SaveMeta,
} from './saveEnvelope';

/** This page's saves: the account's own, or the guest's (docs/login.md,
 * "Each account has its own local copy"). */
const store = createFileStore(accountDir('saves'));

export interface SaveFileInfo extends StoredFileInfo {
  /** What the file's head says about the village; undefined for a save
   * from before the metadata head (or a truncated file). */
  meta?: SaveMeta;
  /** Which world format wrote it — the number this build has to match to
   * open it. Read whether or not there is a metadata head, because a save
   * from an older build has no head and is exactly the one a row must be
   * able to refuse. Undefined only when the file says nothing at all. */
  world?: number;
}

export type {ImportResult};

/**
 * Write one save under `name`, or under "name (2)" and so on when that
 * name is taken. Returns the name actually used, or null when OPFS is
 * unavailable.
 */
export async function saveGameFile(
  name: string,
  data: string,
): Promise<string | null> {
  const saved = await store.write(name, data);
  // For an account: its id, and owed to the server.
  if (saved !== null) fileWritten('save', saved);
  return saved;
}

/** Write a save under the current datetime — what every save button does. */
export function saveGameNow(data: string): Promise<string | null> {
  return saveGameFile(stampName(new Date()), data);
}

/**
 * What the save button tells the player: the name it landed under, or why
 * it did not. Never silent and never a throw — the world coming back from
 * the worker can fail as well as the write, and either way nothing already
 * on the shelf was touched (writes only ever make new files).
 */
export async function saveWithNotice(
  produce: () => Promise<string>,
): Promise<string> {
  let data: string;
  try {
    data = await produce();
  } catch {
    return 'Could not save: the game could not be captured. Try again.';
  }
  const name = await saveGameNow(data);
  if (!name)
    return 'Could not save: this browser refused the file or has no room. Your other saves are untouched.';
  // The account's last word on room: this save will not get in either.
  const room = roomRefused();
  return room === 'full'
    ? `Saved as ${name} on this device. Your account is full, so it stays here.`
    : room === 'too-many'
      ? `Saved as ${name} on this device. Your account holds as many saved games as it can (deleted ones count for six months), so it stays here.`
      : `Saved as ${name}`;
}

/** Every saved game, newest first. */
export async function listSaveFiles(): Promise<SaveFileInfo[]> {
  const files = await store.list();
  return Promise.all(
    files.map(async info => {
      const head = await info.file.slice(0, HEAD_BYTES).text();
      const meta = readSaveMeta(head);
      const world = readSaveWorldVersion(head);
      return {
        ...info,
        ...(meta !== undefined ? {meta} : {}),
        ...(world !== undefined ? {world} : {}),
      };
    }),
  );
}

/** The newest save's name, or null when there is nothing saved. */
export async function latestSaveName(): Promise<string | null> {
  const files = await store.list();
  return files[0]?.name ?? null;
}

/** One save's JSON, or null when it isn't there. */
export function readSaveFile(name: string): Promise<string | null> {
  return store.read(name);
}

export function deleteSaveFile(name: string): Promise<void> {
  // For an account: owed to its other devices first, so that the delete
  // is never lost; where that cannot be kept, nothing is deleted. Never in
  // the middle of a sync's step on the files (withFiles).
  return withFiles('save', async () => {
    if (!fileRemoving('save', name)) return;
    fileRemoved('save', name, await store.remove(name));
  });
}

/** The saves as the sync sees them (net/fileSync.ts): what it writes and
 * deletes on the account's behalf is no change of the player's to send
 * back. */
export const saveShelf: Shelf = {
  kind: 'save',
  list: () => store.scan(),
  read: name => store.read(name),
  write: (name, data) => store.write(name, data),
  remove: name => store.remove(name),
  meta: head => {
    const meta = readSaveMeta(head);
    return meta ? JSON.stringify(meta) : null;
  },
};

/** The guest's saves on this device (net/guestData.ts). */
const guestStore = createFileStore(['saves']);

/** The guest's saves on this device, or null where they cannot be listed.
 * A file under a name no build writes (put there by hand, say) is left
 * out: this build can never read it, so it is neither offered nor owed. */
async function guestSaves(): Promise<StoredFileInfo[] | null> {
  const saves = await guestStore.scan();
  return saves && saves.filter(({name}) => guestStore.validName(name));
}

/** Whether the guest has saves on this device; null where they cannot be
 * read (storage denied, a failure of the moment, or one the browser will
 * not open, which a listing shows empty, as it does an empty file), which
 * neither offers them nor answers for them. */
export async function guestHasSaves(): Promise<boolean | null> {
  const saves = await guestSaves();
  if (!saves) return null;
  for (const {name, size} of saves)
    if (size === 0 && (await guestStore.read(name)) === null) return null;
  return saves.length > 0;
}

/** Copy every guest save into this page's account, each as a new file of
 * its own, owed to the server. One the account already holds, the same
 * bytes under its name or a variant of it (a copy cut short and asked
 * again), is not copied twice; a different save of the same name is.
 * Answers how many could not be copied, or 1 where the saves on
 * either side could not be read. */
export async function copyGuestSaves(): Promise<number> {
  const mine = await store.scan();
  const theirs = await guestSaves();
  // Unread, either side: none copied, so the question stays open.
  if (!mine || !theirs) return 1;
  let failed = 0;
  const have = mine.map(f => f.name);
  for (const {name} of theirs) {
    const data = await guestStore.read(name);
    if (data === null) {
      failed++;
      continue;
    }
    // Under its name, a variant of it, or a name of its own (below).
    const own = nameOfItsOwn(name, '');
    const copies = have.filter(
      n => n === name || n.startsWith(`${name} (`) || n.startsWith(own),
    );
    let copied = false;
    for (const n of copies)
      if ((await store.read(n)) === data) {
        copied = true;
        break;
      }
    // Where its name and the free variants are taken, or it is too long
    // to take a suffix: a name of its own, as a download gets.
    if (
      !copied &&
      (await saveGameFile(name, data)) === null &&
      (await saveGameFile(nameOfItsOwn(name, crypto.randomUUID()), data)) ===
        null
    )
      failed++;
  }
  return failed;
}

/**
 * File a save brought in from outside — dragging a row out of the shelf
 * being the sending half. Screened before a byte lands in OPFS, the same
 * way an imported replay is; a save whose world is too old for this build
 * still gets a place on the shelf, which marks it rather than refusing it.
 */
export async function importSaveFile(file: File): Promise<ImportResult> {
  let raw: string;
  try {
    raw = await file.text();
  } catch {
    return {ok: false, reason: 'storage'};
  }
  if (!looksLikeSave(raw)) return {ok: false, reason: 'unrecognized'};
  // .json comes off a dragged-out row, .txt off one that rode the share
  // sheet — the same two wrappers the replay import strips.
  const base = file.name.replace(/\.(json|txt)$/i, '').trim();
  const name = store.validName(base) ? base : stampName(new Date());
  const saved = await saveGameFile(name, raw);
  return saved !== null
    ? {ok: true, name: saved}
    : {ok: false, reason: 'storage'};
}
