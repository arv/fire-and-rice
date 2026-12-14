import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  ART_CACHE,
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
  afterEach(() => vi.unstubAllGlobals());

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

  it('lets go of the files an earlier build named', async () => {
    serve(() => new Response(new Uint8Array([1])));
    const old = '/art/0000.pack.bin';
    await (
      await fetchKeptArt(old)
    ).kept;
    await (
      await fetchKeptArt(FILE)
    ).kept;
    await pruneKeptArt([FILE], 2000);
    const left = [...stores.get(ART_CACHE)!.keys()];
    expect(left).toContain(FILE);
    expect(left).not.toContain(old);
  });

  it('lets an older build, still open in a tab, drop nothing of a newer one', async () => {
    serve(() => new Response(new Uint8Array([1])));
    const older = '/art/0000.pack.bin';
    // The newer build keeps its art and lets the older's go...
    await (
      await fetchKeptArt(FILE)
    ).kept;
    await pruneKeptArt([FILE], 2000);
    // ...then a tab still on the older build fetches its own again.
    await (
      await fetchKeptArt(older)
    ).kept;
    await pruneKeptArt([older], 1000);
    const left = [...stores.get(ART_CACHE)!.keys()];
    expect(left).toContain(FILE);
    expect(left).toContain(older);
    // Until the newer build looks again.
    await pruneKeptArt([FILE], 2000);
    expect([...stores.get(ART_CACHE)!.keys()]).not.toContain(older);
  });

  it('drops nothing for a build that does not know when it was made', async () => {
    serve(() => new Response(new Uint8Array([1])));
    const other = '/art/0000.pack.bin';
    await (
      await fetchKeptArt(other)
    ).kept;
    await pruneKeptArt([FILE], 0);
    expect([...stores.get(ART_CACHE)!.keys()]).toContain(other);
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
