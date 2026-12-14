/**
 * The finished art kept on the device, so that a match draws with it offline.
 *
 * The page keeps it, not the service worker: a worker that answered for the
 * art would hold its download as an event in flight, and a new version told
 * to take over would wait on it (sw.js says so). Every file is named by the
 * hash of its bytes (build/shipArtPlugin.ts), so a kept one never goes stale:
 * a new build names new files, and the old ones are let go (pruneKeptArt).
 *
 * Small and free of imports: it runs in the art's workers (artWorker.ts) and
 * in the page's first script (shippedArt.ts).
 */

/** Not `serf-`: the service worker deletes those as its own when it updates. */
export const ART_CACHE = 'fire-and-rice-art';

/** The store, or null where the browser keeps none (no secure context, some
 * private windows). */
async function store(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null;
  try {
    return await caches.open(ART_CACHE);
  } catch {
    return null;
  }
}

/** Worth keeping: a whole file, not an error, nor the page the server answers
 * a missing file with. */
function keepable(response: Response): boolean {
  const type = response.headers.get('content-type') ?? '';
  return response.status === 200 && !type.includes('text/html');
}

/** One file of the art, and where it came from. */
export interface KeptArt {
  response: Response;
  /** Settles once the copy is stored (or will not be): a worker must not be
   * ended before then, or the copy is lost with it. */
  kept: Promise<void>;
  /** Read from the device: a copy that will not unpack is to be let go
   * (forgetKeptArt) and the server asked, or it would be read every time. */
  fromKept: boolean;
}

/** One file of the art: the kept copy if there is one, else the server's,
 * kept as it is read. */
export async function fetchKeptArt(url: string): Promise<KeptArt> {
  const kept = await store();
  const hit = await kept?.match(url).catch(() => undefined);
  if (hit) return {response: hit, kept: Promise.resolve(), fromKept: true};
  const response = await fetch(url);
  if (!kept || !keepable(response)) {
    return {response, kept: Promise.resolve(), fromKept: false};
  }
  // A full disk or a lost quota costs only the copy, never the file.
  const putting = kept.put(url, response.clone()).catch(() => undefined);
  return {response, kept: putting, fromKept: false};
}

/** Let go of one kept file, that the next fetch asks the server. */
export async function forgetKeptArt(url: string): Promise<void> {
  await (await store())?.delete(url).catch(() => false);
}

/** `read` over one file of the art; if a kept copy will not be read, it is
 * let go and the server asked, once. */
export async function readKeptArt<T>(
  url: string,
  read: (art: KeptArt) => Promise<T>,
): Promise<T> {
  const art = await fetchKeptArt(url);
  try {
    return await read(art);
  } catch (error) {
    if (!art.fromKept) throw error;
    await forgetKeptArt(url);
    return read(await fetchKeptArt(url));
  }
}

/** When the newest build to look here was made. A tab can stay on an older
 * build after a newer one has kept its art (one reloaded past the service
 * worker, say), and that one must not let the newer art go. */
const NEWEST = '/art/.newest-build';

/** Let go of every kept file but these (a build's own, by path), unless a
 * newer build than this one (`built`, ms; 0 if not known) has looked. */
export async function pruneKeptArt(
  wanted: readonly string[],
  built: number,
): Promise<void> {
  const kept = await store();
  if (!kept || !(built > 0)) return;
  const stamp = await kept.match(NEWEST).catch(() => undefined);
  const newest = Number((await stamp?.text().catch(() => '')) ?? 0) || 0;
  if (newest > built) return;
  if (newest < built) await kept.put(NEWEST, new Response(String(built)));
  const keep = new Set(
    [...wanted, NEWEST].map(u => new URL(u, location.href).pathname),
  );
  for (const request of await kept.keys()) {
    if (!keep.has(new URL(request.url).pathname)) await kept.delete(request);
  }
}
