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

/** When a copy was kept, in ms: a build lets go only of copies kept before
 * it claimed the art (pruneKeptArt), never of one a newer build has kept
 * since, claimed or not yet. */
const KEPT_AT = 'x-kept-at';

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
  const copy = response.clone();
  const headers = new Headers(copy.headers);
  headers.set(KEPT_AT, String(Date.now()));
  const putting = kept
    .put(url, new Response(copy.body, {status: copy.status, headers}))
    .catch(() => undefined);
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

/** The newest build to have looked here: when it was made, and its art. A
 * tab can stay on an older build after a newer one has started (one
 * reloaded past the service worker, say), and that one must not let the
 * newer art go. */
const NEWEST = '/art/.newest-build';

interface Stamp {
  built: number;
  /** Its files, sorted; '' when two builds made at once with different art
   * have both looked, and which is newer cannot be told. */
  art: string;
}

const artOf = (wanted: readonly string[]): string =>
  wanted
    .map(u => new URL(u, location.href).pathname)
    .sort()
    .join(' ');

async function stampOf(kept: Cache): Promise<Stamp | null> {
  const stamp = await kept.match(NEWEST).catch(() => undefined);
  const read = (await stamp?.json().catch(() => null)) as Stamp | null;
  return typeof read?.built === 'number' && typeof read.art === 'string'
    ? read
    : null;
}

/** `run` with the kept art to itself: no other tab reads or changes the
 * stamp, or lets files go, until it is done. Nothing runs where the
 * browser has no locks, and nothing is let go there. */
async function alone(run: (kept: Cache) => Promise<void>): Promise<void> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (!locks) return;
  await locks.request(ART_CACHE, async () => {
    const kept = await store();
    if (kept) await run(kept);
  });
}

/** Say that this build (`built`, ms; 0 if not known) is here, before its
 * art is kept: a build that started earlier and prunes later then sees it
 * is not the newest. */
export function claimKeptArt(
  wanted: readonly string[],
  built: number,
): Promise<void> {
  if (!(built > 0)) return Promise.resolve();
  const art = artOf(wanted);
  return alone(async kept => {
    const stamp = await stampOf(kept);
    let next: Stamp | null = null;
    if (!stamp || built > stamp.built) next = {built, art};
    else if (built === stamp.built && stamp.art !== art)
      next = {built, art: ''};
    if (next) await kept.put(NEWEST, Response.json(next));
  });
}

declare const __ART__: Record<string, string> | undefined;
declare const __UI_ART__: string | undefined;
declare const __BUILD_TIME__: number | undefined;

/** A build's claim on the kept art, for its page. */
export interface BuildClaim {
  /** Its files, by path: the 3D art's and the interface's. */
  own: string[];
  built: number;
  /** When it was made: copies kept since are not this build's to let go. */
  since: number;
  /** Settles once it is made (or will not be). */
  claimed: Promise<void>;
}

let buildClaim: BuildClaim | null = null;

/** This build's claim on the kept art, made once for the page, by whichever
 * keeps art first: the 3D art (shippedArt.ts) or the interface's file
 * (uiArt.ts, alone on a page such as the guide's). Each waits for it
 * before keeping anything, so no build keeps art it has not claimed. Null
 * where there is no build's art (the dev server). */
export function claimBuildArt(): BuildClaim | null {
  if (buildClaim) return buildClaim;
  if (
    typeof __ART__ !== 'object' ||
    typeof __UI_ART__ !== 'string' ||
    typeof __BUILD_TIME__ !== 'number'
  ) {
    return null;
  }
  const own = [...Object.values(__ART__), __UI_ART__].map(n => `/art/${n}`);
  const since = Date.now();
  buildClaim = {
    own,
    built: __BUILD_TIME__,
    since,
    claimed: claimKeptArt(own, __BUILD_TIME__).catch(() => undefined),
  };
  return buildClaim;
}

/** Let go of every kept file but these (a build's own, by path) that was
 * kept before `since` (when this build claimed the art), only if this build
 * claimed it last and no other was made at the same time. */
export function pruneKeptArt(
  wanted: readonly string[],
  built: number,
  since: number,
): Promise<void> {
  if (!(built > 0)) return Promise.resolve();
  const art = artOf(wanted);
  return alone(async kept => {
    const stamp = await stampOf(kept);
    if (stamp?.built !== built || stamp.art !== art) return;
    const keep = new Set([...art.split(' '), NEWEST]);
    for (const request of await kept.keys()) {
      if (keep.has(new URL(request.url).pathname)) continue;
      const copy = await kept.match(request).catch(() => undefined);
      const at = Number(copy?.headers.get(KEPT_AT)) || 0;
      if (at < since) await kept.delete(request);
    }
  });
}
