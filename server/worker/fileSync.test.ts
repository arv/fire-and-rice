/**
 * Saved games and replays synced between devices of one account, end to
 * end: each
 * device has its own localStorage, OPFS and modules, and the server is the
 * Worker's own routes (fileRoutes.ts) over SQLite and an in-memory R2.
 */
import {createHash} from 'node:crypto';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {encodeFile} from '../../src/account/fileCodec.ts';
import {envelopeSave} from '../../src/account/saveEnvelope.ts';
import {installOpfs, type OpfsMock} from '../../src/platform/opfsMock.ts';
import {QUOTA_BYTES, fileKey} from '../../src/protocol/files.ts';
import {REPLAY_FORMAT, serializeReplay} from '../../src/protocol/replay.ts';
import {REPLAY_VERSION} from '../../src/shared/replayVersion.ts';
import * as K from '../../src/sim/ids/commandKindEnum.ts';
import * as PlayerKind from '../../src/sim/ids/playerKindEnum.ts';
import {accountRoute, type AccountEnv} from './accountRoutes.ts';
import {cleanFiles, TOMBSTONE_MS} from './fileCleanup.ts';
import {SESSION_COOKIE, createSession} from './session.ts';
import {TestD1} from './testD1.ts';
import {TestR2} from './testR2.ts';

const USER = 'a0000000-0000-4000-8000-000000000001';
const DIR = `u/${USER}/saves`;
const REPLAYS = `u/${USER}/replays`;

/** localStorage as the browser has it, keys and all. */
class MemoryStorage {
  readonly items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  key(i: number): string | null {
    return [...this.items.keys()][i] ?? null;
  }
  getItem(key: string): string | null {
    return this.items.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.items.set(key, value);
  }
  removeItem(key: string): void {
    this.items.delete(key);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The account's server: the Worker's routes. `down` fails every request
 * as a network failure does. */
async function server() {
  const db = new TestD1();
  const r2 = new TestR2();
  const env: AccountEnv = {
    DB: db.d1,
    GOOGLE_CLIENT_ID: 'client',
    NAME_LIMIT: {limit: async () => ({success: true})},
    FILES: r2.bucket,
    UPLOAD_LIMIT: {limit: async () => ({success: true})},
  };
  const now = Date.now();
  db.sqlite
    .prepare(
      'INSERT INTO users (id, created_at, display_name) VALUES (?, ?, ?)',
    )
    .run(USER, now, 'Kenji');
  const cookie = `${SESSION_COOKIE}=${await createSession(db.d1, USER, now)}`;
  const s = {
    db,
    r2,
    env,
    down: false,
    /** Fail every request whose path starts with this. */
    failing: null as string | null,
    /** Run after the server answers, before the device hears it. */
    answered: null as
      | null
      | ((url: string, init: RequestInit) => Promise<void>),
    fetch: async (url: string, init: RequestInit = {}): Promise<Response> => {
      if (s.down || (s.failing && url.startsWith(s.failing)))
        throw new TypeError('offline');
      const headers = new Headers(init.headers);
      headers.set('cookie', cookie);
      headers.set('origin', 'https://fireandrice.app');
      const res = await accountRoute(
        new Request(`https://fireandrice.app${url}`, {...init, headers}),
        env,
      );
      await s.answered?.(url, init);
      return res ?? new Response(null, {status: 404});
    },
    used: () =>
      (
        db.sqlite.prepare('SELECT used_bytes AS u FROM users').get() as {
          u: number;
        }
      ).u,
  };
  return s;
}

type Server = Awaited<ReturnType<typeof server>>;
type Device = Awaited<ReturnType<typeof device>>;

/** One device signed in as the account: its own storage, files and modules. */
async function device(
  srv: Server,
  guestSaves: Record<string, string> = {},
  guestReplays: Record<string, string> = {},
) {
  const local = new MemoryStorage();
  local.setItem('active-account', USER);
  const opfs: OpfsMock = installOpfs();
  for (const [name, text] of Object.entries(guestSaves))
    opfs.put('saves', `${name}.json`, text);
  for (const [name, text] of Object.entries(guestReplays))
    opfs.put('replays', `${name}.json`, text);
  const nav = globalThis.navigator;
  const use = (): void => {
    vi.stubGlobal('localStorage', local);
    vi.stubGlobal('navigator', nav);
    vi.stubGlobal('fetch', vi.fn(srv.fetch));
    vi.stubGlobal('location', {reload: vi.fn(), search: ''});
  };
  use();
  vi.resetModules();
  const mods = {
    sync: await import('../../src/account/sync.ts'),
    saves: await import('../../src/account/saveStore.ts'),
    replays: await import('../../src/account/replayStore.ts'),
    index: await import('../../src/account/fileIndex.ts'),
    guest: await import('../../src/account/guestData.ts'),
  };
  return {
    local,
    opfs,
    ...mods,
    /** Act as this device. */
    use,
    /** Sync as this device. */
    async syncNow() {
      use();
      return mods.sync.syncNow();
    },
    async save(name: string, text: string) {
      use();
      return mods.saves.saveGameFile(name, text);
    },
    async remove(name: string) {
      use();
      return mods.saves.deleteSaveFile(name);
    },
    files: () => opfs.dump(DIR),
    entry: (name: string) => {
      use();
      return mods.index.entryOf('save', name);
    },
    async saveReplay(name: string, text: string) {
      use();
      return mods.replays.saveReplayFile(name, text);
    },
    async removeReplay(name: string) {
      use();
      return mods.replays.deleteReplayFile(name);
    },
    replayFiles: () => opfs.dump(REPLAYS),
    replayEntry: (name: string) => {
      use();
      return mods.index.entryOf('replay', name);
    },
    /** The account's replays this device lists and lacks. */
    cloud() {
      use();
      return mods.replays.cloudReplays();
    },
    async fetchReplay(id: string) {
      use();
      return mods.replays.fetchReplay(id);
    },
    async removeCloud(id: string) {
      use();
      return mods.replays.deleteCloudReplay(id);
    },
  };
}

/** A replay as a match records one: its version first, then its log. */
function aReplay(seed: number, version = REPLAY_VERSION): string {
  return serializeReplay({
    format: REPLAY_FORMAT,
    replayVersion: version,
    config: {
      seed,
      players: [{kind: PlayerKind.human}, {kind: PlayerKind.ai}],
    },
    commands: Array.from({length: 200}, (_, i) => ({
      tick: i * 7,
      commands: [
        {
          playerId: i % 2,
          cmd: {kind: K.stopUnits, unitIds: [(i * seed) % 97, (i * 13) % 89]},
        },
      ],
    })),
    endTick: 1400 + seed,
  });
}

/** The requests for one file's bytes a device has made. */
function fetchesOf(kind: string): string[] {
  return vi
    .mocked(fetch)
    .mock.calls.map(([url]) => url)
    .filter(
      (url): url is string =>
        typeof url === 'string' && url.startsWith(`/api/files/${kind}/`),
    );
}

/** A save as the game writes one: its head, then a world that compresses
 * as a real one does. */
function aSave(seed: number, tiles = 4000): string {
  const world = JSON.stringify({
    version: 9,
    units: Array.from({length: tiles / 10}, (_, i) => ({
      id: i,
      kind: (i * seed) % 7,
      x: (i * 13) % 97,
      y: (i * seed) % 89,
    })),
  });
  return envelopeSave(world, new Uint8Array(tiles).fill(1, 0, seed * 10), {
    opponents: 1,
  });
}

describe('saves between two devices', () => {
  it('uploads a save compressed, counts the compressed bytes, and brings it to the other device', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    const text = aSave(3);
    expect(await a.save('2026-12-14 12.00.00', text)).toBe(
      '2026-12-14 12.00.00',
    );
    const {id} = a.entry('2026-12-14 12.00.00')!;
    expect(a.entry('2026-12-14 12.00.00')).toEqual({id, state: 'new'});
    expect(await a.syncNow()).toBe('done');
    expect(a.entry('2026-12-14 12.00.00')).toEqual({id, state: 'synced'});

    // R2 holds a zstd frame, far smaller than the save; the quota counts it.
    const stored = srv.r2.objects.get(fileKey(USER, 'save', id))!.bytes;
    expect(Array.from(stored.subarray(0, 4))).toEqual([0x28, 0xb5, 0x2f, 0xfd]);
    expect(stored.byteLength).toBeLessThan(text.length / 4);
    expect(srv.used()).toBe(stored.byteLength);
    const row = srv.db.sqlite
      .prepare('SELECT size, codec, meta FROM files')
      .get();
    expect(row).toEqual({
      size: stored.byteLength,
      codec: 'zstd',
      meta: JSON.stringify({
        world: JSON.parse(text).meta.world,
        opponents: 1,
      }),
    });

    // The device's own copy stays plain JSON, head first.
    expect(a.files()).toEqual({'2026-12-14 12.00.00.json': text});
    expect(await b.syncNow()).toBe('done');
    expect(b.files()).toEqual({'2026-12-14 12.00.00.json': text});
    expect(b.entry('2026-12-14 12.00.00')).toEqual({id, state: 'synced'});
    // Nothing goes back up.
    expect(
      srv.db.sqlite.prepare('SELECT COUNT(*) AS n FROM files').get(),
    ).toEqual({n: 1});
  });

  it('downloads under a free name where the device has the name already', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('2026-12-14 12.00.00', aSave(1));
    await b.save('2026-12-14 12.00.00', aSave(2));
    await a.syncNow();
    await b.syncNow();
    await a.syncNow();
    for (const d of [a, b])
      expect(Object.keys(d.files()).sort()).toEqual([
        '2026-12-14 12.00.00 (2).json',
        '2026-12-14 12.00.00.json',
      ]);
    // Two files, each with its own id.
    expect(b.entry('2026-12-14 12.00.00')!.id).not.toBe(
      b.entry('2026-12-14 12.00.00 (2)')!.id,
    );
  });

  it('deletes a save everywhere once it is deleted on one device, and for good', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('s', aSave(1));
    const {id} = a.entry('s')!;
    await a.syncNow();
    await b.syncNow();
    expect(Object.keys(b.files())).toEqual(['s.json']);
    // Deleted on A while offline: the delete is owed, and sent later.
    srv.down = true;
    await a.remove('s');
    expect(await a.syncNow()).toBe('failed');
    srv.down = false;
    expect(await a.syncNow()).toBe('done');
    expect(srv.used()).toBe(0);
    await b.syncNow();
    expect(b.files()).toEqual({});
    expect(b.entry('s')).toBeNull();
    // Nothing brings it back: not another sync, not an upload of its id.
    await a.syncNow();
    await b.syncNow();
    expect(a.files()).toEqual({});
    expect(b.files()).toEqual({});
    const res = await srv.fetch(`/api/files/save/${id}`, {
      method: 'PUT',
      headers: {
        'x-account': USER,
        'x-file-size': '1',
        'x-file-hash': '0'.repeat(64),
        'x-file-codec': 'zstd',
        'x-file-name': 's',
      },
      body: new Uint8Array(1),
    });
    expect(res.status).toBe(410);
  });

  it('tries a download that failed again, from where the listing stopped', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('one', aSave(1));
    await a.save('two', aSave(2));
    await a.syncNow();
    // The shelf lists newest name first, so 'two' went up first and 'one'
    // is the later row: the one that fails here.
    srv.failing = `/api/files/save/${a.entry('one')!.id}`;
    expect(await b.syncNow()).toBe('failed');
    expect(Object.keys(b.files())).toEqual(['two.json']);
    srv.failing = null;
    expect(await b.syncNow()).toBe('done');
    expect(Object.keys(b.files()).sort()).toEqual(['one.json', 'two.json']);
  });

  it('never keeps a download whose bytes are not the ones listed', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    const key = fileKey(USER, 'save', a.entry('s')!.id);
    const stored = srv.r2.objects.get(key)!;
    const damaged = stored.bytes.slice();
    damaged[10] = damaged[10]! ^ 0xff;
    srv.r2.objects.set(key, {...stored, bytes: damaged});
    expect(await b.syncNow()).toBe('failed');
    expect(b.files()).toEqual({});
  });

  it('moves past a save in a codec this build cannot read, and syncs the rest', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('old', aSave(1));
    await a.save('new', aSave(2));
    await a.syncNow();
    srv.db.sqlite
      .prepare("UPDATE files SET codec = 'zstd-dict-1' WHERE name = 'old'")
      .run();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await b.syncNow()).toBe('done');
    expect(Object.keys(b.files())).toEqual(['new.json']);
    // Nothing waits on it: the next sync is done too.
    expect(await b.syncNow()).toBe('done');
  });

  it('passes over a save whose bytes are the listed ones but no file, and syncs the rest', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('bad', aSave(1));
    await a.save('good', aSave(2));
    await a.syncNow();
    const junk = new TextEncoder().encode('not a zstd frame');
    const key = fileKey(USER, 'save', a.entry('bad')!.id);
    const hash = createHash('sha256').update(junk).digest('hex');
    srv.r2.objects.set(key, {bytes: junk, sha256: hash});
    srv.db.sqlite
      .prepare("UPDATE files SET hash = ?, size = ? WHERE name = 'bad'")
      .run(hash, junk.byteLength);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await b.syncNow()).toBe('done');
    expect(Object.keys(b.files())).toEqual(['good.json']);
  });

  it('uploads no save still being written, and the whole one once written', async () => {
    const srv = await server();
    const a = await device(srv);
    // As the browser shows a file between its creation and its close.
    a.use();
    let dir = await navigator.storage.getDirectory();
    for (const name of DIR.split('/'))
      dir = await dir.getDirectoryHandle(name, {create: true});
    a.opfs.put(DIR, 's.json', '');
    expect(await a.syncNow()).toBe('done');
    expect(srv.r2.objects.size).toBe(0);
    expect(a.entry('s')).toBeNull();
    const text = aSave(1);
    a.opfs.put(DIR, 's.json', text);
    a.index.fileWritten('save', 's');
    expect(await a.syncNow()).toBe('done');
    expect(a.entry('s')!.state).toBe('synced');
    const b = await device(srv);
    await b.syncNow();
    expect(b.files()).toEqual({'s.json': text});
  });

  it('deletes nothing where the delete cannot be kept owed to the account', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    const set = a.local.setItem.bind(a.local);
    a.local.setItem = (key, value) => {
      if (key.includes('file-gone:')) throw new DOMException('full');
      set(key, value);
    };
    await a.remove('s');
    expect(Object.keys(a.files())).toEqual(['s.json']);
    expect(a.entry('s')!.state).toBe('synced');
  });

  it('keeps a save made under a deleted save’s name while a tombstone for the old one lands', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    await b.syncNow();
    await a.remove('s');
    await a.syncNow();
    const other = aSave(2);
    srv.answered = async url => {
      if (!url.startsWith('/api/files?')) return;
      srv.answered = null;
      await b.remove('s');
      await b.save('s', other);
      b.use();
    };
    expect(await b.syncNow()).toBe('done');
    expect(b.files()).toEqual({'s.json': other});
  });

  it('uploads a save once where a sync gave it its id before the save marked it', async () => {
    const srv = await server();
    const a = await device(srv);
    a.use();
    const id = crypto.randomUUID();
    a.index.setEntry('save', 's', {id, state: 'new'});
    await a.save('s', aSave(1));
    expect(a.entry('s')).toEqual({id, state: 'new'});
    expect(await a.syncNow()).toBe('done');
    expect(srv.r2.objects.size).toBe(1);
  });

  it('applies no upload answer to a save deleted and saved again under its name meanwhile', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    const first = a.entry('s')!.id;
    srv.answered = async (url, init) => {
      if (init.method !== 'PUT') return;
      srv.answered = null;
      await a.remove('s');
      await a.save('s', aSave(2));
      a.use();
    };
    await a.syncNow();
    const second = a.entry('s')!.id;
    expect(second).not.toBe(first);
    expect(await a.syncNow()).toBe('done');
    expect(a.entry('s')).toEqual({id: second, state: 'synced'});
    const states = srv.db.sqlite
      .prepare('SELECT id, state FROM files ORDER BY seq')
      .all();
    expect(states).toEqual([
      {id: first, state: 'deleted'},
      {id: second, state: 'ready'},
    ]);
  });

  it('forgets nothing where the files here cannot be read for a moment', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    a.use();
    const busy = vi
      .spyOn(navigator.storage, 'getDirectory')
      .mockRejectedValue(new DOMException('busy', 'InvalidStateError'));
    expect(await a.syncNow()).toBe('failed');
    expect(a.entry('s')?.state).toBe('synced');
    busy.mockRestore();
    expect(await a.syncNow()).toBe('done');
    expect(Object.keys(a.files())).toEqual(['s.json']);
  });

  it('leaves no copy behind where a download cannot be marked, and brings it down once', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    const set = b.local.setItem.bind(b.local);
    b.local.setItem = (key, value) => {
      if (key.includes(':file:save:')) throw new DOMException('full');
      set(key, value);
    };
    expect(await b.syncNow()).toBe('failed');
    expect(b.files()).toEqual({});
    expect(await b.syncNow()).toBe('failed');
    b.local.setItem = set;
    expect(await b.syncNow()).toBe('done');
    expect(Object.keys(b.files())).toEqual(['s.json']);
  });

  it('keeps a save made under a listed save’s name, deleted here while it was listed', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    await b.syncNow();
    const old = b.entry('s')!.id;
    // Listed again from the start, as after a lost save: the save comes as
    // a live row.
    b.index.setLastSeq(['save'], 0);
    const other = aSave(2);
    srv.answered = async url => {
      if (!url.startsWith('/api/files?')) return;
      srv.answered = null;
      await b.remove('s');
      await b.save('s', other);
      b.use();
    };
    await b.syncNow();
    expect(b.entry('s')!.id).not.toBe(old);
    expect(await b.syncNow()).toBe('done');
    expect(await a.syncNow()).toBe('done');
    // The new save went up before the delete of the old: here it came down
    // beside the old one, whichever name it took.
    expect(Object.values(a.files())).toEqual([other]);
  });

  it('brings back a save the browser lost, which the player never deleted', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    // The file goes, but not through the shelf.
    a.use();
    await (
      await navigator.storage.getDirectory()
    )
      .getDirectoryHandle('u')
      .then(u => u.getDirectoryHandle(USER))
      .then(u => u.getDirectoryHandle('saves'))
      .then(d => d.removeEntry('s.json'));
    expect(await a.syncNow()).toBe('done');
    expect(Object.keys(a.files())).toEqual(['s.json']);
    expect(srv.used()).toBeGreaterThan(0);
  });

  it('brings back a lost save where the sync stopped as it began to', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    // Listed past its own upload.
    await a.syncNow();
    expect(a.index.lastSeq(['save', 'replay'])).toBeGreaterThan(0);
    a.use();
    await (
      await navigator.storage.getDirectory()
    )
      .getDirectoryHandle('u')
      .then(u => u.getDirectoryHandle(USER))
      .then(u => u.getDirectoryHandle('saves'))
      .then(d => d.removeEntry('s.json'));
    const set = a.local.setItem.bind(a.local);
    a.local.setItem = (key, value) => {
      if (key.includes(':files-seq:')) throw new DOMException('full');
      set(key, value);
    };
    expect(await a.syncNow()).toBe('failed');
    a.local.setItem = set;
    expect(await a.syncNow()).toBe('done');
    expect(Object.keys(a.files())).toEqual(['s.json']);
  });

  it('sends no delete while the save is still being removed, and none where the browser keeps it', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    a.use();
    // A sync runs between the two halves of a delete the browser refuses.
    expect(a.index.fileRemoving('save', 's')).toBe(true);
    expect(await a.syncNow()).toBe('done');
    a.use();
    a.index.fileRemoved('save', 's', false);
    expect(await a.syncNow()).toBe('done');
    expect(srv.r2.objects.size).toBe(1);
    expect(a.entry('s')!.state).toBe('synced');
  });
  it('deletes everywhere a save with no id yet that a sync uploaded while it was deleted', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    a.use();
    // Written before it could be given an id.
    a.index.setEntry('save', 's', null);
    // The delete begins with nothing to mark; a sync then gives the save
    // an id and uploads it; then the file goes.
    expect(a.index.fileRemoving('save', 's')).toBe(true);
    expect(await a.syncNow()).toBe('done');
    expect(srv.r2.objects.size).toBe(1);
    a.use();
    await (
      await navigator.storage.getDirectory()
    )
      .getDirectoryHandle('u')
      .then(u => u.getDirectoryHandle(USER))
      .then(u => u.getDirectoryHandle('saves'))
      .then(d => d.removeEntry('s.json'));
    a.index.fileRemoved('save', 's', true);
    expect(await a.syncNow()).toBe('done');
    expect(srv.r2.objects.size).toBe(0);
    expect(a.files()).toEqual({});
  });

  it('owes the delete of a save with no id that a sync was reading as it was deleted', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    a.use();
    // Written before it could be given an id.
    a.index.setEntry('save', 's', null);
    const read = a.saves.saveShelf.read.bind(a.saves.saveShelf);
    const removing: {done?: Promise<void>} = {};
    vi.spyOn(a.saves.saveShelf, 'read').mockImplementation(async name => {
      const text = await read(name);
      // The player deletes it while the sync has it in hand.
      removing.done ??= a.remove('s');
      await new Promise(resolve => setTimeout(resolve, 20));
      return text;
    });
    await a.syncNow();
    await removing.done;
    vi.restoreAllMocks();
    expect(await a.syncNow()).toBe('done');
    expect(await a.syncNow()).toBe('done');
    expect(a.files()).toEqual({});
    expect(srv.r2.objects.size).toBe(0);
  });

  it('forgets nothing where the browser denies the files here for a moment', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    a.use();
    const denied = vi
      .spyOn(navigator.storage, 'getDirectory')
      .mockRejectedValue(new DOMException('denied', 'SecurityError'));
    expect(await a.syncNow()).toBe('failed');
    expect(a.entry('s')?.state).toBe('synced');
    denied.mockRestore();
    expect(await a.syncNow()).toBe('done');
    expect(Object.keys(a.files())).toEqual(['s.json']);
    expect(srv.r2.objects.size).toBe(1);
  });

  it('still brings saves down and sends them up while a delete waits on an upload', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await b.save('theirs', aSave(1));
    await b.syncNow();
    // An upload of a save A deleted, still under way (or abandoned): its
    // delete is answered busy until the cleanup settles it.
    const busy = crypto.randomUUID();
    srv.db.sqlite
      .prepare(
        "INSERT INTO files (user_id, kind, id, hash, name, size, codec, state, seq, created_at) VALUES (?, 'save', ?, 'h', 'x', 1, 'zstd', 'uploading', 0, ?)",
      )
      .run(USER, busy, Date.now());
    a.local.setItem(`u:${USER}:file-gone:save:${busy}`, '1');
    await a.save('mine', aSave(2));
    expect(await a.syncNow()).toBe('failed');
    expect(Object.keys(a.files()).sort()).toEqual(['mine.json', 'theirs.json']);
    expect(a.entry('mine')!.state).toBe('synced');
  });

  it('keeps a save made under a deleted save’s name while an upload answered gone removes the old one', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    const id = a.entry('s')!.id;
    await b.syncNow();
    await b.remove('s');
    await b.syncNow();
    // A sends it again, not having heard of the delete.
    a.use();
    a.index.setEntry('save', 's', {id, state: 'new'});
    a.index.setLastSeq(['save'], 1e9);
    const other = aSave(2);
    const remove = a.saves.saveShelf.remove.bind(a.saves.saveShelf);
    const replacing: {done?: Promise<unknown>} = {};
    vi.spyOn(a.saves.saveShelf, 'remove').mockImplementation(async name => {
      // The player deletes it and saves another under its name meanwhile.
      replacing.done ??= a.remove('s').then(() => a.save('s', other));
      await new Promise(resolve => setTimeout(resolve, 20));
      return remove(name);
    });
    await a.syncNow();
    await replacing.done;
    vi.restoreAllMocks();
    expect(a.files()).toEqual({'s.json': other});
    expect(a.entry('s')!.id).not.toBe(id);
  });

  it('marks an uploaded save only once a delete here has let go of the files', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    const id = a.entry('s')!.id;
    // Another tab of A's takes the files as the upload is answered.
    let release = async (): Promise<void> => {};
    srv.answered = async url => {
      if (!url.startsWith('/api/files/save/')) return;
      srv.answered = null;
      release = await holdFiles(a);
      held = true;
    };
    let held = false;
    const syncing = a.syncNow();
    await vi.waitFor(() => expect(held).toBe(true));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(a.entry('s')).toEqual({id, state: 'new'});
    await release();
    expect(await syncing).toBe('done');
    expect(a.entry('s')).toEqual({id, state: 'synced'});
  });

  it('marks a save the listing names only once a delete here has let go of the files', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    const id = a.entry('s')!.id;
    // Its upload's answer was lost: the listing is the first word of it.
    a.use();
    a.index.setEntry('save', 's', {id, state: 'new'});
    a.index.setLastSeq(['save'], 0);
    const release = await holdFiles(a);
    const listed = answeredOnce(srv, '/api/files?');
    const syncing = a.syncNow();
    await listed;
    expect(a.entry('s')).toEqual({id, state: 'new'});
    await release();
    expect(await syncing).toBe('done');
    expect(a.entry('s')).toEqual({id, state: 'synced'});
  });

  it('asks for no lock for a save the account already has', async () => {
    const srv = await server();
    const a = await device(srv);
    await a.save('s', aSave(1));
    await a.syncNow();
    a.use();
    const request = vi.spyOn(navigator.locks, 'request');
    expect(await a.syncNow()).toBe('done');
    expect(
      request.mock.calls.filter(([name]) => String(name).startsWith('files:')),
    ).toEqual([]);
  });
});

describe('the quota', () => {
  it('keeps a save that does not fit on the device, says so, and uploads it once there is room', async () => {
    const srv = await server();
    const a = await device(srv);
    srv.db.sqlite
      .prepare('UPDATE users SET used_bytes = ?')
      .run(QUOTA_BYTES - 10);
    const seen = vi.fn();
    a.use();
    a.index.onFilesChanged(seen);
    await a.save('s', aSave(1));
    expect(await a.syncNow()).toBe('done');
    expect(a.entry('s')!.state).toBe('new');
    expect(a.index.roomRefused('save')).toBe('full');
    expect(seen).toHaveBeenCalled();
    expect(srv.r2.objects.size).toBe(0);
    // The save button says so too, from then on.
    expect(await a.saves.saveWithNotice(async () => aSave(2))).toMatch(
      /^Saved as .* on this device\. Your account is full, so it stays here\.$/,
    );
    srv.db.sqlite.prepare('UPDATE users SET used_bytes = 0').run();
    expect(await a.syncNow()).toBe('done');
    expect(a.entry('s')!.state).toBe('synced');
    expect(a.index.roomRefused('save')).toBeNull();
    expect(srv.r2.objects.size).toBe(2);
  });

  it('still uploads a smaller save where a larger one does not fit', async () => {
    const srv = await server();
    const a = await device(srv);
    const big = aSave(7, 40000);
    const small = aSave(1);
    const size = async (t: string) => (await encodeFile(t)).bytes.byteLength;
    // Room for the small one alone; the big one is listed first.
    srv.db.sqlite
      .prepare('UPDATE users SET used_bytes = ?')
      .run(QUOTA_BYTES - (await size(big)) + 1);
    expect(await size(small)).toBeLessThan((await size(big)) - 1);
    await a.save('a', small);
    await a.save('b', big);
    expect(await a.syncNow()).toBe('done');
    expect(a.entry('a')!.state).toBe('synced');
    expect(a.entry('b')!.state).toBe('new');
    expect(a.index.roomRefused('save')).toBe('full');
  });

  it('stops saying the account is full once nothing here waits for room', async () => {
    const srv = await server();
    const a = await device(srv);
    srv.db.sqlite
      .prepare('UPDATE users SET used_bytes = ?')
      .run(QUOTA_BYTES - 10);
    await a.save('s', aSave(1));
    expect(await a.syncNow()).toBe('done');
    expect(a.index.roomRefused('save')).toBe('full');
    await a.remove('s');
    expect(await a.syncNow()).toBe('done');
    expect(a.index.roomRefused('save')).toBeNull();
  });
});

/** Another tab of `dev`'s holding the files lock, as a delete does, until
 * the returned release is called. */
async function holdFiles(dev: Device): Promise<() => Promise<void>> {
  dev.use();
  let release = (): void => {};
  const held = new Promise<void>(resolve => (release = resolve));
  let holding = (): void => {};
  const taken = new Promise<void>(resolve => (holding = resolve));
  const other = dev.index.withFiles('save', () => (holding(), held));
  await taken;
  return async () => {
    release();
    await other;
  };
}

/** Once `url` is answered, a moment for the device to act on it. */
function answeredOnce(srv: Server, start: string): Promise<void> {
  return new Promise(resolve => {
    srv.answered = async url => {
      if (!url.startsWith(start)) return;
      srv.answered = null;
      setTimeout(resolve, 20);
    };
  });
}

describe('a full listing', () => {
  it('asks about a save the account no longer has, and uploads it only if put back', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('kept', aSave(1));
    await a.save('gone', aSave(2));
    await a.syncNow();
    await b.syncNow();
    const oldId = b.entry('gone')!.id;
    // A deletes one while B is away; 180 days on, the tombstone is gone.
    await a.remove('gone');
    await a.syncNow();
    await cleanFiles(
      {DB: srv.env.DB, FILES: srv.r2.bucket},
      Date.now() + TOMBSTONE_MS + 60_000,
    );
    expect(await b.syncNow()).toBe('done');
    // Neither uploaded nor deleted: B waits on the player.
    expect(Object.keys(b.files()).sort()).toEqual(['gone.json', 'kept.json']);
    expect(b.entry('gone')).toEqual({id: oldId, state: 'ask'});
    expect(b.entry('kept')!.state).toBe('synced');
    b.use();
    expect(b.index.filesToAsk('save')).toEqual(['gone']);
    expect(
      srv.db.sqlite
        .prepare("SELECT COUNT(*) AS n FROM files WHERE state = 'ready'")
        .get(),
    ).toEqual({n: 1});
    // Put back: a new file, with a new id, which A gets too.
    await b.index.answerAsked(b.saves.saveShelf, 'gone', true);
    expect(await b.syncNow()).toBe('done');
    const newId = b.entry('gone')!.id;
    expect(newId).not.toBe(oldId);
    expect(b.entry('gone')!.state).toBe('synced');
    await a.syncNow();
    expect(Object.keys(a.files()).sort()).toEqual(['gone.json', 'kept.json']);
  });

  it('marks a save to ask about only once a delete here has let go of the files', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('gone', aSave(2));
    await a.syncNow();
    await b.syncNow();
    const oldId = b.entry('gone')!.id;
    await a.remove('gone');
    await a.syncNow();
    await cleanFiles(
      {DB: srv.env.DB, FILES: srv.r2.bucket},
      Date.now() + TOMBSTONE_MS + 60_000,
    );
    // Another tab of B's holds the files, mid-delete, as the sync reaches
    // the save: nothing is marked until it lets go.
    const release = await holdFiles(b);
    const listed = answeredOnce(srv, '/api/files?');
    const syncing = b.syncNow();
    await listed;
    expect(b.entry('gone')).toEqual({id: oldId, state: 'synced'});
    await release();
    expect(await syncing).toBe('done');
    expect(b.entry('gone')).toEqual({id: oldId, state: 'ask'});
  });

  it('leaves a save the player is being asked about where a delete of it lands', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('gone', aSave(2));
    await a.syncNow();
    await b.syncNow();
    const oldId = b.entry('gone')!.id;
    await a.remove('gone');
    await a.syncNow();
    // B is asking the player about it when the delete reaches B.
    b.use();
    b.index.setEntry('save', 'gone', {id: oldId, state: 'ask'});
    expect(await b.syncNow()).toBe('done');
    expect(Object.keys(b.files())).toEqual(['gone.json']);
    expect(b.entry('gone')).toEqual({id: oldId, state: 'ask'});
    await b.index.answerAsked(b.saves.saveShelf, 'gone', true);
    expect(await b.syncNow()).toBe('done');
    await a.syncNow();
    expect(Object.keys(a.files())).toEqual(['gone.json']);
  });

  it('deletes the save here where the player says not to put it back', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('gone', aSave(2));
    await a.syncNow();
    await b.syncNow();
    await a.remove('gone');
    await a.syncNow();
    await cleanFiles(
      {DB: srv.env.DB, FILES: srv.r2.bucket},
      Date.now() + TOMBSTONE_MS + 60_000,
    );
    await b.syncNow();
    b.use();
    await b.index.answerAsked(b.saves.saveShelf, 'gone', false);
    expect(b.files()).toEqual({});
    expect(await b.syncNow()).toBe('done');
    expect(srv.r2.objects.size).toBe(0);
  });
});

describe('a guest’s saves at the first sign-in', () => {
  it('kept, are copied into the account as files of their own and uploaded', async () => {
    const srv = await server();
    const guest = {'2026-01-01 10.00.00': aSave(4)};
    const a = await device(srv, guest);
    a.use();
    const offer = await a.guest.guestDataOffered();
    expect(offer).toEqual({play: false, saves: true, replays: false});
    expect(await a.guest.answerGuestData(true, offer!)).toBe(true);
    expect(await a.guest.guestDataOffered()).toBeNull();
    expect(a.files()).toEqual({
      '2026-01-01 10.00.00.json': guest['2026-01-01 10.00.00'],
    });
    // The guest's own copy stays.
    expect(a.opfs.dump('saves')).toEqual({
      '2026-01-01 10.00.00.json': guest['2026-01-01 10.00.00'],
    });
    expect(await a.syncNow()).toBe('done');
    expect(srv.r2.objects.size).toBe(1);
  });

  it('kept, are copied once where a copy cut short is answered again', async () => {
    const srv = await server();
    const a = await device(srv, {g: aSave(4), h: aSave(5)});
    a.use();
    // The first copy got as far as one save, and its answer was never kept.
    await a.saves.saveGameFile('g', aSave(4));
    expect(
      await a.guest.answerGuestData(true, {
        play: false,
        saves: true,
        replays: false,
      }),
    ).toBe(true);
    expect(Object.keys(a.files()).sort()).toEqual(['g.json', 'h.json']);
  });

  it('kept, are copied beside an account save of the same name that is another save', async () => {
    const srv = await server();
    const mine = aSave(5);
    const a = await device(srv, {g: aSave(4)});
    await a.save('g', mine);
    a.use();
    expect(
      await a.guest.answerGuestData(true, {
        play: false,
        saves: true,
        replays: false,
      }),
    ).toBe(true);
    expect(a.files()).toEqual({'g.json': mine, 'g (2).json': aSave(4)});
  });

  it('kept but not copied, are offered again', async () => {
    const srv = await server();
    const a = await device(srv, {g: aSave(4)});
    a.use();
    a.opfs.failWrites('write');
    expect(
      await a.guest.answerGuestData(true, {
        play: false,
        saves: true,
        replays: false,
      }),
    ).toBe(true);
    a.opfs.failWrites(null);
    expect(await a.guest.guestDataOffered()).toEqual({
      play: false,
      saves: true,
      replays: false,
    });
  });

  it('kept, are offered again where the saves cannot be read for a moment', async () => {
    const srv = await server();
    const a = await device(srv, {g: aSave(4)});
    a.use();
    const busy = vi
      .spyOn(navigator.storage, 'getDirectory')
      .mockRejectedValue(new DOMException('busy', 'InvalidStateError'));
    expect(
      await a.guest.answerGuestData(true, {
        play: false,
        saves: true,
        replays: false,
      }),
    ).toBe(true);
    busy.mockRestore();
    expect(await a.guest.guestDataOffered()).toEqual({
      play: false,
      saves: true,
      replays: false,
    });
  });

  it('are copied under a name of their own where theirs and its free variants are taken', async () => {
    const srv = await server();
    // An import keeps the dropped file's name, up to the 64 a name may
    // have: no room for a " (2)".
    const long = 'x'.repeat(64);
    const a = await device(srv, {[long]: aSave(4)});
    await a.save(long, aSave(5));
    a.use();
    const offer = await a.guest.guestDataOffered();
    expect(offer).toEqual({play: false, saves: true, replays: false});
    expect(await a.guest.answerGuestData(true, offer!)).toBe(true);
    expect(await a.guest.guestDataOffered()).toBeNull();
    // Asked again (a copy cut short elsewhere): not copied twice.
    expect(await a.saves.copyGuestSaves()).toBe(0);
    expect(Object.values(a.files()).sort()).toEqual(
      [aSave(4), aSave(5)].sort(),
    );
  });

  it('are neither offered nor owed for a file this build cannot name', async () => {
    const srv = await server();
    // No build writes such a name: one put there by hand, say.
    const a = await device(srv, {café: aSave(4)});
    a.use();
    expect(await a.guest.guestDataOffered()).toBeNull();
    const b = await device(srv, {café: aSave(4), g: aSave(5)});
    b.use();
    const offer = await b.guest.guestDataOffered();
    expect(offer).toEqual({play: false, saves: true, replays: false});
    expect(await b.guest.answerGuestData(true, offer!)).toBe(true);
    expect(await b.guest.guestDataOffered()).toBeNull();
    expect(Object.values(b.files())).toEqual([aSave(5)]);
  });

  it('are not offered while the browser denies the files, nor answered by the rest of the offer', async () => {
    const srv = await server();
    const a = await device(srv, {g: aSave(4)});
    a.use();
    const denied = vi
      .spyOn(navigator.storage, 'getDirectory')
      .mockRejectedValue(new DOMException('denied', 'SecurityError'));
    expect(await a.guest.guestDataOffered()).toBeNull();
    // Settings and progress asked about meanwhile, and answered.
    expect(
      await a.guest.answerGuestData(true, {
        play: true,
        saves: false,
        replays: false,
      }),
    ).toBe(true);
    denied.mockRestore();
    expect(await a.guest.guestDataOffered()).toEqual({
      play: false,
      saves: true,
      replays: false,
    });
  });

  it('are not offered while one of them cannot be read', async () => {
    const srv = await server();
    const a = await device(srv, {g: aSave(4)});
    a.use();
    a.opfs.failReading('g.json');
    expect(await a.guest.guestDataOffered()).toBeNull();
    a.opfs.failReading(null);
    expect(await a.guest.guestDataOffered()).toEqual({
      play: false,
      saves: true,
      replays: false,
    });
  });

  it('are offered beside an empty guest file', async () => {
    const srv = await server();
    const a = await device(srv, {g: aSave(4), empty: ''});
    a.use();
    expect(await a.guest.guestDataOffered()).toEqual({
      play: false,
      saves: true,
      replays: false,
    });
  });

  it('declined, stay the guest’s', async () => {
    const srv = await server();
    const a = await device(srv, {g: aSave(4)});
    a.use();
    expect(
      await a.guest.answerGuestData(false, {
        play: false,
        saves: true,
        replays: false,
      }),
    ).toBe(true);
    expect(await a.guest.guestDataOffered()).toBeNull();
    expect(a.files()).toEqual({});
    await a.syncNow();
    expect(srv.r2.objects.size).toBe(0);
  });

  it('are asked about apart, where the account answered before saves were offered', async () => {
    const srv = await server();
    const a = await device(srv, {g: aSave(4)});
    a.local.setItem(`u:${USER}:guest-data-answered`, 'kept');
    a.use();
    expect(await a.guest.guestDataOffered()).toEqual({
      play: false,
      saves: true,
      replays: false,
    });
  });
});

describe('replays between two devices', () => {
  it('uploads a replay with its version, and lists it on the other device without fetching it', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    const text = aReplay(3);
    expect(await a.saveReplay('2026-12-14 12.00.00', text)).toBe(
      '2026-12-14 12.00.00',
    );
    const {id} = a.replayEntry('2026-12-14 12.00.00')!;
    expect(await a.syncNow()).toBe('done');
    expect(a.replayEntry('2026-12-14 12.00.00')).toEqual({id, state: 'synced'});
    const stored = srv.r2.objects.get(fileKey(USER, 'replay', id))!.bytes;
    expect(stored.byteLength).toBeLessThan(text.length / 4);
    expect(srv.used()).toBe(stored.byteLength);
    expect(srv.db.sqlite.prepare('SELECT kind, meta FROM files').get()).toEqual(
      {
        kind: 'replay',
        meta: JSON.stringify({replayVersion: REPLAY_VERSION}),
      },
    );

    expect(await b.syncNow()).toBe('done');
    expect(fetchesOf('replay')).toEqual([]);
    expect(b.replayFiles()).toEqual({});
    expect(b.cloud()).toEqual([
      {id, name: '2026-12-14 12.00.00', replayVersion: REPLAY_VERSION},
    ]);
    // Opened: fetched, kept here, and no longer the account's to fetch.
    expect(await b.fetchReplay(id)).toEqual({name: '2026-12-14 12.00.00'});
    expect(b.replayFiles()).toEqual({'2026-12-14 12.00.00.json': text});
    expect(b.replayEntry('2026-12-14 12.00.00')).toEqual({id, state: 'synced'});
    expect(b.cloud()).toEqual([]);
    expect(b.index.cloudIds('replay')).toEqual([]);
    // Nothing goes back up, and nothing is listed twice.
    expect(await b.syncNow()).toBe('done');
    expect(b.cloud()).toEqual([]);
    expect(
      srv.db.sqlite.prepare('SELECT COUNT(*) AS n FROM files').get(),
    ).toEqual({n: 1});
  });

  it('keeps saves and replays apart, in one listing', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.save('same', aSave(1));
    await a.saveReplay('same', aReplay(1));
    await a.syncNow();
    await b.syncNow();
    // One listing for both.
    expect(
      vi
        .mocked(fetch)
        .mock.calls.filter(
          ([url]) => typeof url === 'string' && url.startsWith('/api/files?'),
        ),
    ).toHaveLength(1);
    expect(b.files()).toEqual({'same.json': aSave(1)});
    expect(b.cloud().map(r => r.name)).toEqual(['same']);
  });

  it('fetches under a free name where the device has the name already', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('r', aReplay(1));
    await b.saveReplay('r', aReplay(2));
    await a.syncNow();
    await b.syncNow();
    const [theirs] = b.cloud();
    expect(theirs!.name).toBe('r');
    expect(await b.fetchReplay(theirs!.id)).toEqual({name: 'r (2)'});
    expect(b.replayFiles()).toEqual({
      'r.json': aReplay(2),
      'r (2).json': aReplay(1),
    });
  });

  it('deletes a replay everywhere, whether the other device fetched it or not', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    const c = await device(srv);
    await a.saveReplay('r', aReplay(1));
    await a.syncNow();
    await b.syncNow();
    await c.syncNow();
    await c.fetchReplay(c.cloud()[0]!.id);
    await a.removeReplay('r');
    expect(await a.syncNow()).toBe('done');
    expect(srv.db.sqlite.prepare('SELECT state FROM files').get()).toEqual({
      state: 'deleted',
    });
    await b.syncNow();
    await c.syncNow();
    expect(b.cloud()).toEqual([]);
    expect(c.replayFiles()).toEqual({});
  });

  it('deletes a replay only in the account from a device that never fetched it', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('r', aReplay(1));
    await a.syncNow();
    await b.syncNow();
    const {id} = b.cloud()[0]!;
    await b.removeCloud(id);
    // Gone from the shelf at once, and not listed back before it is taken.
    expect(b.cloud()).toEqual([]);
    expect(await b.syncNow()).toBe('done');
    expect(b.cloud()).toEqual([]);
    expect(srv.r2.objects.size).toBe(0);
    expect(srv.used()).toBe(0);
    await a.syncNow();
    expect(a.replayFiles()).toEqual({});
  });

  it('keeps a replay deleted here out of the shelf while a listing that began before lands', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('r', aReplay(1));
    await a.syncNow();
    const {id} = a.replayEntry('r')!;
    // B noted it once; the note is lost, and B deletes the replay as a
    // listing that names it is on its way.
    await b.syncNow();
    b.use();
    b.index.setCloudFile('replay', id, null);
    b.index.setLastSeq(['save', 'replay'], 0);
    srv.answered = async url => {
      if (url.startsWith('/api/files?')) {
        srv.answered = null;
        await b.removeCloud(id);
      }
    };
    await b.syncNow();
    expect(b.cloud()).toEqual([]);
    await b.syncNow();
    expect(b.cloud()).toEqual([]);
    expect(srv.r2.objects.size).toBe(0);
  });

  it('lists a replay once where a listing that names it lands as it is fetched', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('r', aReplay(1));
    await a.syncNow();
    await b.syncNow();
    const {id} = b.cloud()[0]!;
    // The listing starts over, and the replay is opened while it is on its
    // way: it lands naming a replay that is here by then.
    b.use();
    b.index.setLastSeq(['save', 'replay'], 0);
    srv.answered = async url => {
      if (url.startsWith('/api/files?')) {
        srv.answered = null;
        expect(await b.fetchReplay(id)).toEqual({name: 'r'});
      }
    };
    await b.syncNow();
    expect(b.cloud()).toEqual([]);
    expect(b.replayFiles()).toEqual({'r.json': aReplay(1)});
    // And the note it left is forgotten.
    await b.syncNow();
    b.use();
    expect(b.index.cloudIds('replay')).toEqual([]);
  });

  it('keeps a replay deleted here out of the shelf where the delete takes the lock just before the note', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('r', aReplay(1));
    await a.syncNow();
    const {id} = a.replayEntry('r')!;
    b.use();
    // The listing has named it and the sync has looked for a delete of it:
    // the player's delete asks for the lock just before the note does.
    const locks = navigator.locks;
    const request = locks.request.bind(locks);
    let asked = false;
    let deleting: Promise<boolean> | undefined;
    const spy = vi.spyOn(locks, 'request').mockImplementation(((
      name: string,
      run: () => Promise<unknown>,
    ) => {
      if (name === `files:u:${USER}:replay` && !asked) {
        asked = true;
        deleting = b.index.deleteCloudFile('replay', id);
      }
      return request(name, run);
    }) as never);
    await b.syncNow();
    expect(await deleting).toBe(true);
    expect(b.cloud()).toEqual([]);
    spy.mockRestore();
    expect(await b.syncNow()).toBe('done');
    expect(srv.r2.objects.size).toBe(0);
  });

  it('answers gone for a replay deleted since it was listed, and forgets it', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('r', aReplay(1));
    await a.syncNow();
    await b.syncNow();
    const {id} = b.cloud()[0]!;
    await a.removeReplay('r');
    await a.syncNow();
    expect(await b.fetchReplay(id)).toEqual({fault: 'gone'});
    expect(b.cloud()).toEqual([]);
    expect(b.replayFiles()).toEqual({});
  });

  it('fails a fetch offline, and keeps the replay listed for the next try', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('r', aReplay(1));
    await a.syncNow();
    await b.syncNow();
    const {id} = b.cloud()[0]!;
    srv.down = true;
    expect(await b.fetchReplay(id)).toEqual({fault: 'failed'});
    expect(b.cloud().map(r => r.id)).toEqual([id]);
    srv.down = false;
    expect(await b.fetchReplay(id)).toEqual({name: 'r'});
  });

  it('never keeps a fetched replay whose bytes are not the ones listed', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('r', aReplay(1));
    await a.syncNow();
    await b.syncNow();
    const {id} = b.cloud()[0]!;
    const key = fileKey(USER, 'replay', id);
    const stored = srv.r2.objects.get(key)!;
    const damaged = stored.bytes.slice();
    damaged[10] = damaged[10]! ^ 0xff;
    srv.r2.objects.set(key, {...stored, bytes: damaged});
    expect(await b.fetchReplay(id)).toEqual({fault: 'failed'});
    expect(b.replayFiles()).toEqual({});
    expect(b.cloud().map(r => r.id)).toEqual([id]);
    srv.r2.objects.set(key, stored);
    expect(await b.fetchReplay(id)).toEqual({name: 'r'});
  });

  it('lists a replay from another build with its version, which says it cannot be watched', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('old', aReplay(1, REPLAY_VERSION - 1));
    await a.syncNow();
    await b.syncNow();
    expect(b.cloud()).toEqual([
      {id: expect.any(String), name: 'old', replayVersion: REPLAY_VERSION - 1},
    ]);
  });

  it('notes the account’s replays again where the browser lost a fetched one', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('r', aReplay(1));
    await a.syncNow();
    await b.syncNow();
    const {id} = b.cloud()[0]!;
    await b.fetchReplay(id);
    // The file goes, but not through the shelf.
    await (
      await navigator.storage.getDirectory()
    )
      .getDirectoryHandle('u')
      .then(u => u.getDirectoryHandle(USER))
      .then(u => u.getDirectoryHandle('replays'))
      .then(d => d.removeEntry('r.json'));
    expect(await b.syncNow()).toBe('done');
    expect(b.cloud().map(r => r.id)).toEqual([id]);
  });

  it('forgets a replay the account no longer lists in full, and asks about one fetched here', async () => {
    const srv = await server();
    const a = await device(srv);
    const b = await device(srv);
    await a.saveReplay('noted', aReplay(1));
    await a.saveReplay('fetched', aReplay(2));
    await a.syncNow();
    await b.syncNow();
    const fetched = b.cloud().find(r => r.name === 'fetched')!;
    await b.fetchReplay(fetched.id);
    // A deletes both while B is away; 180 days on, the tombstones are gone.
    await a.removeReplay('noted');
    await a.removeReplay('fetched');
    await a.syncNow();
    await cleanFiles(
      {DB: srv.env.DB, FILES: srv.r2.bucket},
      Date.now() + TOMBSTONE_MS + 60_000,
    );
    expect(await b.syncNow()).toBe('done');
    expect(b.cloud()).toEqual([]);
    expect(b.replayEntry('fetched')).toEqual({id: fetched.id, state: 'ask'});
    b.use();
    expect(b.index.filesToAsk('replay')).toEqual(['fetched']);
    await b.index.answerAsked(b.replays.replayShelf, 'fetched', false);
    expect(b.replayFiles()).toEqual({});
  });

  it('says the account holds as many replays as it can for replays alone', async () => {
    const srv = await server();
    const a = await device(srv);
    const insert = srv.db.sqlite.prepare(
      `INSERT INTO files (user_id, kind, id, hash, name, size, codec, state, seq, created_at, deleted_at)
       VALUES (?, 'replay', ?, ?, 'x', 1, 'zstd', 'deleted', 0, 0, 0)`,
    );
    for (let i = 0; i < 2000; i++)
      insert.run(USER, crypto.randomUUID(), 'a'.repeat(64));
    await a.saveReplay('r', aReplay(1));
    await a.save('s', aSave(1));
    expect(await a.syncNow()).toBe('done');
    a.use();
    expect(a.index.roomRefused('replay')).toBe('too-many');
    expect(a.index.roomRefused('save')).toBeNull();
    expect(a.entry('s')!.state).toBe('synced');
    expect(a.replayEntry('r')!.state).toBe('new');
  });
});

describe('a guest’s replays at the first sign-in', () => {
  it('kept, are copied into the account and uploaded, apart from saves', async () => {
    const srv = await server();
    const replay = aReplay(4);
    const a = await device(srv, {}, {'2026-01-01 10.00.00': replay});
    a.use();
    const offer = await a.guest.guestDataOffered();
    expect(offer).toEqual({play: false, saves: false, replays: true});
    expect(await a.guest.answerGuestData(true, offer!)).toBe(true);
    expect(await a.guest.guestDataOffered()).toBeNull();
    expect(a.replayFiles()).toEqual({'2026-01-01 10.00.00.json': replay});
    // The guest's own copy stays.
    expect(a.opfs.dump('replays')).toEqual({
      '2026-01-01 10.00.00.json': replay,
    });
    expect(await a.syncNow()).toBe('done');
    expect(a.replayEntry('2026-01-01 10.00.00')!.state).toBe('synced');
  });

  it('are asked about apart, where the account answered before replays were offered', async () => {
    const srv = await server();
    const a = await device(srv, {g: aSave(1)}, {r: aReplay(1)});
    a.use();
    a.local.setItem(`u:${USER}:guest-data-answered`, 'kept');
    a.local.setItem(`u:${USER}:guest-saves-answered`, 'kept');
    expect(await a.guest.guestDataOffered()).toEqual({
      play: false,
      saves: false,
      replays: true,
    });
  });

  it('declined, stay the guest’s', async () => {
    const srv = await server();
    const a = await device(srv, {}, {r: aReplay(1)});
    a.use();
    expect(
      await a.guest.answerGuestData(false, {
        play: false,
        saves: false,
        replays: true,
      }),
    ).toBe(true);
    expect(await a.guest.guestDataOffered()).toBeNull();
    expect(a.replayFiles()).toEqual({});
  });
});
