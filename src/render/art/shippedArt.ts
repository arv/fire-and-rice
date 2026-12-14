/**
 * The art a production build carries (build/shipArtPlugin.ts): the names of
 * its files under /art/, and the way to have them. The dev server has none of
 * these (null) and serves the art its own way.
 *
 * This is in the page's first script, so that the download starts with the
 * page and not after the match's code; it must stay small.
 */
import {claimKeptArt, pruneKeptArt} from '../../app/artCache.ts';
import type {ArtMessage} from './artWorker.ts';

type Part = 'pack' | 'low' | 'rest' | 'atlas';

declare const __ART__: Record<Part, string>;
declare const __UI_ART__: string;
declare const __BUILD_TIME__: number;

/** Each file's name: the hash of its bytes, so one that has not changed is
 * the browser's to keep from build to build. */
export const SHIPPED_ART: Record<Part, string> | null =
  typeof __ART__ === 'object' ? __ART__ : null;

/** A build's files, unpacked, each as it comes. */
export interface ArrivingArt {
  /** Everything but the textures' pixels (pack.ts) that the village behind
   * the menu shows (artSplit.ts). */
  pack: Promise<ArrayBuffer>;
  /** Every other building and person. Asked for once the first is here. */
  rest: Promise<ArrayBuffer>;
  /** The atlas's layers at a quarter of their size, for a first picture. */
  small: Promise<ArrayBuffer>;
  /** And whole. Asked for last, so as not to slow the others. */
  whole: Promise<ArrayBuffer>;
}

/** One file, fetched and unpacked on a thread of its own. */
function unpacked(
  name: string,
  fetched: () => void = () => {},
): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./artWorker.ts', import.meta.url), {
      type: 'module',
    });
    const fail = (why: string): void => {
      worker.terminate();
      fetched();
      reject(new Error(why));
    };
    worker.onerror = event => fail(`the art's worker failed: ${event.message}`);
    worker.onmessage = (event: MessageEvent<ArtMessage>) => {
      const message = event.data;
      if ('fetched' in message) fetched();
      else if ('error' in message) fail(message.error);
      else {
        worker.terminate();
        resolve(message.buffer);
      }
    };
    worker.postMessage(new URL(`/art/${name}`, location.href).href);
  });
}

let arriving: ArrivingArt | null = null;

/** A promise, and what settles it. */
function told(): {fetched: Promise<void>; tell: () => void} {
  let tell = (): void => {};
  const fetched = new Promise<void>(resolve => {
    tell = resolve;
  });
  return {fetched, tell};
}

/** Starts the download of a build's art, once for the page. `whole` for a page
 * that opens on a match, which needs both parts of the pack: they come side by
 * side, and not one after the other. */
export function fetchShippedArt(whole = false): ArrivingArt {
  if (arriving) return arriving;
  const names = SHIPPED_ART;
  if (!names) throw new Error('only a build carries finished art');
  /** A file asked for once `after` is fetched, and when it is itself. */
  const next = (
    part: 'rest' | 'atlas',
    after: Promise<void>,
  ): [Promise<ArrayBuffer>, Promise<void>] => {
    const {fetched, tell} = told();
    return [after.then(() => unpacked(names[part], tell)), fetched];
  };
  // This build's art, and its claim on the kept copies. A copy kept after
  // `since`, by any build, is not this build's to let go (artCache.ts).
  const own = [...Object.values(names), __UI_ART__].map(name => `/art/${name}`);
  const since = Date.now();
  const claimed = claimKeptArt(own, __BUILD_TIME__).catch(() => undefined);
  const first = told();
  const pack = unpacked(names.pack, first.tell);
  const small = unpacked(names.low);
  const [rest, restFetched] = next(
    'rest',
    whole ? Promise.resolve() : first.fetched,
  );
  const [atlas] = next(
    'atlas',
    Promise.all([first.fetched, restFetched]).then(() => undefined),
  );
  // Each may fail before anyone asks for it; who does is told then.
  for (const file of [pack, small, rest, atlas]) file.catch(() => undefined);
  // Once this build's art is all kept, an earlier build's is let go (never
  // a later one's). The interface's file (uiArt.ts) is this build's too.
  void Promise.all([pack, small, rest, atlas, claimed])
    .then(() => pruneKeptArt(own, __BUILD_TIME__, since))
    .catch(() => undefined);
  arriving = {pack, small, rest, whole: atlas};
  return arriving;
}
