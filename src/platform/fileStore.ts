/**
 * The origin-private file system as this game uses it: one directory per
 * kind of document (replays, saved games), one JSON file per document,
 * named by the datetime it was written ("2026-08-12 14.03.05.json").
 *
 * OPFS rather than localStorage on purpose: a long match's command log —
 * or a saved world, which is the whole map plus every unit — is far past
 * the quota a few strings share, and files can be listed, streamed and
 * deleted individually.
 *
 * Every function here tolerates the API being absent (older browsers,
 * non-secure contexts): writing reports failure, listing answers empty —
 * the menu then simply has no documents to offer.
 */

const EXT = '.json';

export interface StoredFileInfo {
  /** The display name — the filename without its extension. */
  name: string;
  size: number;
  lastModified: number;
  /** The OPFS-backed File itself. Lazy — holding it reads nothing — and
   * carried because dragging a row out of the menu must hand the payload
   * over synchronously at dragstart, with no room for an async OPFS
   * round-trip. */
  file: File;
}

/** What became of one file offered to a store's import. */
export type ImportResult =
  | {ok: true; name: string}
  | {ok: false; reason: 'unrecognized' | 'storage'};

export interface FileStore {
  /**
   * Write one document under `name`, or under "name (2)" and so on when
   * that file already exists — the datetime names carry seconds only, so
   * two writes in one second (a double-click on a menu button, or two
   * tabs) must land as two files rather than the second silently
   * overwriting the first. Returns the name actually used, or null when
   * OPFS is unavailable.
   */
  write(name: string, data: string): Promise<string | null>;
  /**
   * Write one document under `name`, overwriting whatever is already
   * there — the one-slot counterpart of write's suffixing, for a file the
   * store holds exactly one of (the replay scratch slot). Clearing and
   * writing as two steps is what a second tab interleaves with, so this
   * is one step under the same lock: the truncating open and the write
   * happen with nobody else in the directory. Returns whether it landed;
   * false where OPFS is unavailable or refused.
   */
  replace(name: string, data: string): Promise<boolean>;
  /** Every document in the directory, newest first. */
  list(): Promise<StoredFileInfo[]>;
  /** As list, but null where the directory could not be read, so that a
   * failure is not taken for an empty directory. */
  scan(): Promise<StoredFileInfo[] | null>;
  /** One document's text, or null when it isn't there. */
  read(name: string): Promise<string | null>;
  /** Remove one document. Answers whether it is gone: true also where it
   * was not there, false where the browser refused. */
  remove(name: string): Promise<boolean>;
  /** Whether a display name can name a file in this store. */
  validName(name: string): boolean;
}

/**
 * The datetime a stored document is named by. Sorts chronologically as a
 * string, and carries no character a filename (or a `DownloadURL` drag
 * triple, which is colon-delimited) would object to.
 */
export function stampName(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}.${pad(date.getMinutes())}.${pad(date.getSeconds())}`
  );
}

/** A name of its own for a file whose name and its free variants are taken,
 * or too long to take a suffix: its first 51 characters and a tag, which
 * leaves room for a suffix still. */
export function nameOfItsOwn(name: string, tag: string): string {
  return `${name.slice(0, 51)} ${tag.slice(0, 8)}`;
}

/** Keep names to what stampName() mints — plus the collision suffix below
 * — since a filename also arrives as user-adjacent input (the ?replay= and
 * ?load= URL params). */
function fileNameFor(name: string): string | null {
  if (name.length === 0 || name.length > 64) return null;
  if (!/^[\w .()-]+$/.test(name)) return null;
  return name + EXT;
}

/**
 * One directory of documents. `dir` is its path under the OPFS root (a
 * name, or the names down to it: an account's saves are under
 * u/<userId>/saves) and also scopes the write lock, so replays and saves,
 * and two accounts, never wait on each other.
 */
export function createFileStore(dir: string | readonly string[]): FileStore {
  const path = typeof dir === 'string' ? [dir] : dir;
  /** The directory; 'missing' where it cannot hold anything (not there
   * yet, or no OPFS in this browser at all), null where opening it
   * failed. */
  const opened = async (
    create: boolean,
  ): Promise<FileSystemDirectoryHandle | 'missing' | null> => {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory)
      return 'missing';
    try {
      let handle = await navigator.storage.getDirectory();
      for (const name of path)
        handle = await handle.getDirectoryHandle(name, {create});
      return handle;
    } catch (err) {
      // A SecurityError (storage denied) is a failure, not an empty
      // folder: read as one, every file here would seem gone.
      return (err as {name?: unknown})?.name === 'NotFoundError'
        ? 'missing'
        : null;
    }
  };
  const open = async (
    create: boolean,
  ): Promise<FileSystemDirectoryHandle | null> => {
    const handle = await opened(create);
    return handle === 'missing' ? null : handle;
  };

  /**
   * Name of the lock that serializes writes. OPFS has no exclusive-create
   * — `getFileHandle({create:true})` opens whatever is there — so picking
   * a free name and writing it are two steps that a second write can
   * interleave with, both seeing the same name free and the later write
   * winning. Web Locks closes that across every tab of this origin, which
   * is the whole surface OPFS is shared over.
   */
  const lock = `serf-${path.join('/')}-write`;

  /** Run under the lock; a lock that cannot be had (denied, or a context
   * with none) is a failed write, never a throw into the caller. */
  const locked = async <T>(
    attempt: () => Promise<T>,
    failed: T,
  ): Promise<T> => {
    try {
      return await navigator.locks.request(lock, attempt);
    } catch {
      return failed;
    }
  };

  const store: FileStore = {
    validName: name => fileNameFor(name) !== null,

    async write(name, data) {
      const handle = await open(true);
      if (!handle) return null;
      const attempt = async (): Promise<string | null> => {
        for (let n = 1; n <= 9; n++) {
          const candidate = n === 1 ? name : `${name} (${n})`;
          const fileName = fileNameFor(candidate);
          if (!fileName) return null;
          try {
            await handle.getFileHandle(fileName);
            continue; // taken — try the next suffix
          } catch {
            // Not there: this name is free.
          }
          try {
            const entry = await handle.getFileHandle(fileName, {create: true});
            const writable = await entry.createWritable();
            await writable.write(data);
            await writable.close();
            return candidate;
          } catch {
            // Creating the handle created an empty file, and an empty file
            // on the shelf reads as a damaged save. This name was free a
            // moment ago, so the file is ours to take back out.
            await handle.removeEntry(fileName).catch(() => {});
            return null;
          }
        }
        return null; // nine writes in one second is not a hand on a button
      };
      return locked(attempt, null);
    },

    async replace(name, data) {
      const fileName = fileNameFor(name);
      if (!fileName) return false;
      const handle = await open(true);
      if (!handle) return false;
      const attempt = async (): Promise<boolean> => {
        let existed = true;
        try {
          await handle.getFileHandle(fileName);
        } catch {
          existed = false;
        }
        try {
          // create: true opens whatever is there, and a writable starts
          // empty unless asked to keep the old bytes — so this is the
          // overwrite, with no separate removeEntry for another tab to
          // slip between. The lock is write's, so the two cannot race
          // each other either.
          const entry = await handle.getFileHandle(fileName, {create: true});
          const writable = await entry.createWritable();
          await writable.write(data);
          await writable.close();
          return true;
        } catch {
          // A failed write keeps the old bytes (the browser commits on
          // close); a file this call made is only an empty husk.
          if (!existed) await handle.removeEntry(fileName).catch(() => {});
          return false;
        }
      };
      return locked(attempt, false);
    },

    async list() {
      return (await store.scan()) ?? [];
    },

    async scan() {
      const handle = await opened(false);
      if (handle === 'missing') return [];
      if (!handle) return null;
      const out: StoredFileInfo[] = [];
      try {
        for await (const entry of handle.values()) {
          if (entry.kind !== 'file' || !entry.name.endsWith(EXT)) continue;
          const name = entry.name.slice(0, -EXT.length);
          let file: File;
          try {
            file = await (entry as FileSystemFileHandle).getFile();
          } catch {
            // One entry the browser will not open must not hide the rest —
            // it is listed with nothing in it, which a row calls damaged,
            // and the player can still delete it.
            file = new File([], entry.name);
          }
          out.push({
            name,
            size: file.size,
            lastModified: file.lastModified,
            file,
          });
        }
      } catch {
        return null;
      }
      // The names are datetimes, so this is also chronological — but the
      // file clock is the tiebreak for any hand-copied file that isn't one.
      out.sort(
        (a, b) =>
          b.name.localeCompare(a.name) || b.lastModified - a.lastModified,
      );
      return out;
    },

    async read(name) {
      const fileName = fileNameFor(name);
      if (!fileName) return null;
      const handle = await open(false);
      if (!handle) return null;
      try {
        const entry = await handle.getFileHandle(fileName);
        const file = await entry.getFile();
        return await file.text();
      } catch {
        return null;
      }
    },

    async remove(name) {
      const fileName = fileNameFor(name);
      if (!fileName) return true;
      const handle = await opened(false);
      if (handle === 'missing') return true;
      if (!handle) return false;
      try {
        await handle.removeEntry(fileName);
        return true;
      } catch (err) {
        // Already gone is gone; anything else the browser refused.
        return (err as {name?: unknown})?.name === 'NotFoundError';
      }
    },
  };
  return store;
}

/** How much of a file's head a listing reads to find its stamp: the
 * documents here put their version and metadata first by construction, and
 * half a KB per row keeps the listing cheap however long the bodies get. */
export const HEAD_BYTES = 512;
