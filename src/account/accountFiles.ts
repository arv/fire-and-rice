/**
 * One kind of file the player keeps (saved games, replays), as an account
 * syncs it (docs/login.md, "Syncing"): this page's directory of them, the
 * account's or the guest's ("Each account has its own local copy"), with
 * every write and delete marked in the sync index (account/fileIndex.ts), the
 * shelf the sync reads and writes through, and the guest's files on this
 * device, which a first sign-in may copy in (account/guestData.ts).
 *
 * What makes a file a save or a replay (its head, the screening of an
 * import) stays in saveStore.ts and replayStore.ts.
 */
import {
  createFileStore,
  nameOfItsOwn,
  type FileStore,
  type StoredFileInfo,
} from '../platform/fileStore';
import type {FileKind} from '../protocol/files';
import {accountDir} from './activeAccount';
import {
  fileRemoved,
  fileRemoving,
  fileWritten,
  withFiles,
  type Shelf,
} from './fileIndex';

export interface AccountFiles {
  /** This page's files: the account's own, or the guest's. */
  store: FileStore;
  /** The files as the sync sees them (account/fileSync.ts): what it writes and
   * deletes on the account's behalf is no change of the player's to send
   * back. */
  shelf: Shelf;
  /** Write under `name`, or "name (2)" and so on; for an account, the file
   * gets its id and is owed to the server. The name used, or null. */
  write: (name: string, data: string) => Promise<string | null>;
  /** Delete for good: for an account, owed to its other devices first, so
   * that the delete is never lost; where that cannot be kept, nothing is
   * deleted. Never in the middle of a sync's step on the files. */
  remove: (name: string) => Promise<void>;
  /** Whether the guest has files of this kind here; null where they cannot
   * be read. */
  guestHas: () => Promise<boolean | null>;
  /** Copy every guest file into this page's account. Answers how many
   * could not be copied, or 1 where either side could not be read. */
  copyGuest: () => Promise<number>;
}

export function accountFiles(
  kind: FileKind,
  dir: string,
  shelf: Pick<Shelf, 'meta' | 'lazy'>,
): AccountFiles {
  const store = createFileStore(accountDir(dir));
  const guestStore = createFileStore([dir]);

  const write = async (name: string, data: string): Promise<string | null> => {
    const saved = await store.write(name, data);
    if (saved !== null) fileWritten(kind, saved);
    return saved;
  };

  /** The guest's files, or null where they cannot be listed. A file under a
   * name no build writes (put there by hand, say) is left out: this build
   * can never read it, so it is neither offered nor owed. */
  const guestFiles = async (): Promise<StoredFileInfo[] | null> => {
    const files = await guestStore.scan();
    return files && files.filter(({name}) => guestStore.validName(name));
  };

  return {
    store,
    shelf: {
      kind,
      ...shelf,
      list: () => store.scan(),
      read: name => store.read(name),
      write: (name, data) => store.write(name, data),
      remove: name => store.remove(name),
    },
    write,
    remove: name =>
      withFiles(kind, async () => {
        if (!fileRemoving(kind, name)) return;
        fileRemoved(kind, name, await store.remove(name));
      }),
    // One the browser will not open, which a listing shows empty as it does
    // an empty file, is no answer: neither offered nor answered for.
    async guestHas() {
      const files = await guestFiles();
      if (!files) return null;
      for (const {name, size} of files)
        if (size === 0 && (await guestStore.read(name)) === null) return null;
      return files.length > 0;
    },
    // Each a new file of its own. One the account already holds, the same
    // bytes under its name or a variant of it (a copy cut short and asked
    // again), is not copied twice; a different file of the same name is.
    async copyGuest() {
      const mine = await store.scan();
      const theirs = await guestFiles();
      if (!mine || !theirs) return 1;
      let failed = 0;
      const have = mine.map(f => f.name);
      for (const {name} of theirs) {
        const data = await guestStore.read(name);
        if (data === null) {
          failed++;
          continue;
        }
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
          (await write(name, data)) === null &&
          (await write(nameOfItsOwn(name, crypto.randomUUID()), data)) === null
        )
          failed++;
      }
      return failed;
    },
  };
}
