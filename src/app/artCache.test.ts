import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  ART_CACHE,
  claimKeptArt,
  fetchKeptArt,
  pruneKeptArt,
  readKeptArt,
} from './artCache.ts';

/** The browser's caches, in memory: one store per name. */
function fakeCaches(): Map<string, Map<string, Response>> {
  const stores = new Map<string, Map<string, Response>>();
  const path = (r: RequestInfo | URL): string =>
    new URL(r instanceof Request ? r.url : String(r), 'https://game.test')
      .pathname;
  vi.stubGlobal('caches', {
    open: (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return Promise.resolve({
        match: (r: RequestInfo) => Promise.resolve(store.get(path(r))?.clone()),
        put: async (r: RequestInfo, response: Response) => {
          store.set(
            path(r),
            new Response(await response.arrayBuffer(), response),
          );
        },
        keys: () =>
          Promise.resolve(
            [...store.keys()].map(p => new Request(`https://game.test${p}`)),
          ),
        delete: (r: RequestInfo) => Promise.resolve(store.delete(path(r))),
      });
    },
  });
  return stores;
}

const FILE = '/art/9ca91730724eb97f91eb84f5.pack.bin';

describe('the kept art', () => {
  let stores: Map<string, Map<string, Response>>;
  let served: ReturnType<typeof vi.fn>;
  const serve = (answer: () => Response): void => {
    served = vi.fn(() => Promise.resolve(answer()));
    vi.stubGlobal('fetch', served);
  };
  beforeEach(() => {
    stores = fakeCaches();
    vi.stubGlobal('location', new URL('https://game.test/'));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('is fetched once, then read from the device', async () => {
    serve(() => new Response(new Uint8Array([1, 2, 3])));
    const first = await fetchKeptArt(FILE);
    expect([...new Uint8Array(await first.response.arrayBuffer())]).toEqual([
      1, 2, 3,
    ]);
    await first.kept;
    const again = await fetchKeptArt(FILE);
    expect([...new Uint8Array(await again.response.arrayBuffer())]).toEqual([
      1, 2, 3,
    ]);
    expect(served).toHaveBeenCalledTimes(1);
  });

  it('keeps no page the server answers a missing file with', async () => {
    serve(
      () =>
        new Response('<!doctype html>', {
          headers: {'content-type': 'text/html; charset=utf-8'},
        }),
    );
    await (
      await fetchKeptArt(FILE)
    ).kept;
    expect(stores.get(ART_CACHE)?.size ?? 0).toBe(0);
  });

  it('keeps no failed answer', async () => {
    serve(() => new Response('gone', {status: 404}));
    const {response, kept} = await fetchKeptArt(FILE);
    await kept;
    expect(response.status).toBe(404);
    expect(stores.get(ART_CACHE)?.size ?? 0).toBe(0);
  });

  it('is fetched as any file where the browser keeps no caches', async () => {
    vi.stubGlobal('caches', undefined);
    serve(() => new Response(new Uint8Array([7])));
    const {response, kept} = await fetchKeptArt(FILE);
    await kept;
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([7]);
  });

  describe('pruned by build', () => {
    const OLDER = '/art/0000.pack.bin';
    /** A build's tab: it claims, keeps its files, and prunes, each step on
     * its own so that two tabs can be interleaved. */
    const tab = (files: string[], built: number) => {
      let since = 0;
      return {
        claim: () => {
          since = Date.now();
          return claimKeptArt(files, built);
        },
        keep: async () => {
          for (const f of files) await (await fetchKeptArt(f)).kept;
        },
        prune: () => pruneKeptArt(files, built, since),
      };
    };
    const load = async (t: ReturnType<typeof tab>): Promise<void> => {
      await t.claim();
      await t.keep();
      await t.prune();
    };
    const left = (): string[] =>
      [...stores.get(ART_CACHE)!.keys()].filter(p => p.endsWith('.bin'));

    beforeEach(() => {
      serve(() => new Response(new Uint8Array([1])));
      // A clock that moves on each time it is read, as a real one does
      // between the steps of a load.
      let clock = 0;
      vi.spyOn(Date, 'now').mockImplementation(() => ++clock);
      // The browser's locks, one holder at a time.
      let queue: Promise<unknown> = Promise.resolve();
      vi.stubGlobal('navigator', {
        locks: {
          request: (_: string, run: () => Promise<unknown>) => {
            const turn = queue.then(run);
            queue = turn.catch(() => undefined);
            return turn;
          },
        },
      });
    });

    it('lets go of the files an earlier build named', async () => {
      await load(tab([OLDER], 1000));
      await load(tab([FILE], 2000));
      expect(left()).toEqual([FILE]);
    });

    it('lets an older build, still open in a tab, drop nothing of a newer one', async () => {
      await load(tab([FILE], 2000));
      await load(tab([OLDER], 1000));
      expect(left().sort()).toEqual([OLDER, FILE].sort());
      // Until the newer build looks again.
      await load(tab([FILE], 2000));
      expect(left()).toEqual([FILE]);
    });

    it('lets an older build that started first, and prunes last, drop nothing', async () => {
      const older = tab([OLDER], 1000);
      const newer = tab([FILE], 2000);
      await older.claim();
      await newer.claim();
      await Promise.all([older.keep(), newer.keep()]);
      await older.prune();
      expect(left().sort()).toEqual([OLDER, FILE].sort());
      await newer.prune();
      // The older kept its copy after the newer claimed: not the newer's to
      // let go this time, only on its next load.
      expect(left().sort()).toEqual([OLDER, FILE].sort());
      await load(tab([FILE], 2000));
      expect(left()).toEqual([FILE]);
    });

    it('lets an older build drop nothing a newer one kept before its claim', async () => {
      const now = vi.mocked(Date.now);
      const older = tab([OLDER], 1000);
      const newer = tab([FILE], 2000);
      now.mockReturnValue(100);
      await older.claim();
      await older.keep();
      // The newer build's worker keeps its file before its claim is made...
      now.mockReturnValue(200);
      await newer.keep();
      // ...and the older build prunes in between.
      await older.prune();
      expect(left().sort()).toEqual([OLDER, FILE].sort());
      now.mockReturnValue(300);
      await newer.claim();
      await newer.prune();
      expect(left()).toEqual([FILE]);
    });

    it('claims for a page that keeps only the interface’s file, as the guide’s', async () => {
      const UI = '/art/ui.0001.bin';
      vi.stubGlobal('__ART__', {pack: '0002.pack.bin'});
      vi.stubGlobal('__UI_ART__', 'ui.0001.bin');
      vi.stubGlobal('__BUILD_TIME__', 2000);
      vi.resetModules();
      const fresh = await import('./artCache.ts');
      const build = fresh.claimBuildArt()!;
      expect(fresh.claimBuildArt()).toBe(build);
      expect(build.own).toEqual(['/art/0002.pack.bin', UI]);
      await build.claimed;
      await (
        await fresh.fetchKeptArt(UI)
      ).kept;
      // An older build's tab opens later, and loads and prunes its own.
      await load(tab([OLDER], 1000));
      expect(left().sort()).toEqual([OLDER, UI].sort());
    });

    it('drops nothing when two builds with other art were made at once', async () => {
      const one = tab([OLDER], 2000);
      const other = tab([FILE], 2000);
      await one.claim();
      await other.claim();
      await Promise.all([one.keep(), other.keep()]);
      await one.prune();
      await other.prune();
      expect(left().sort()).toEqual([OLDER, FILE].sort());
    });

    it('prunes for the same build loaded twice', async () => {
      await load(tab([OLDER], 1000));
      await load(tab([FILE], 2000));
      await load(tab([FILE], 2000));
      expect(left()).toEqual([FILE]);
    });

    it('drops nothing for a build that does not know when it was made', async () => {
      await load(tab([OLDER], 1000));
      await load(tab([FILE], 0));
      expect(left().sort()).toEqual([OLDER, FILE].sort());
    });

    it('drops nothing where the browser has no locks', async () => {
      vi.stubGlobal('navigator', {});
      await load(tab([OLDER], 1000));
      await load(tab([FILE], 2000));
      expect(left().sort()).toEqual([OLDER, FILE].sort());
    });
  });

  it('lets go of a kept copy that will not read, and asks the server once', async () => {
    serve(() => new Response(new Uint8Array([1, 2, 3])));
    await (
      await fetchKeptArt(FILE)
    ).kept;
    // Spoilt on the device.
    stores.get(ART_CACHE)!.set(FILE, new Response(new Uint8Array([9])));
    const read = async ({
      response,
    }: {
      response: Response;
    }): Promise<number[]> => {
      const bytes = [...new Uint8Array(await response.arrayBuffer())];
      if (bytes.length !== 3) throw new Error('spoilt');
      return bytes;
    };
    expect(await readKeptArt(FILE, read)).toEqual([1, 2, 3]);
    expect(served).toHaveBeenCalledTimes(2);
    // And the server's copy is kept in its place.
    const again = await (await fetchKeptArt(FILE)).response.arrayBuffer();
    expect(again.byteLength).toBe(3);
  });

  it('does not ask again when the server’s own copy will not read', async () => {
    serve(() => new Response(new Uint8Array([9])));
    await expect(
      readKeptArt(FILE, () => Promise.reject(new Error('bad'))),
    ).rejects.toThrow('bad');
    expect(served).toHaveBeenCalledTimes(1);
  });

  it('is kept apart from the service worker, which clears its own serf- caches', () => {
    expect(ART_CACHE.startsWith('serf-')).toBe(false);
  });
});
