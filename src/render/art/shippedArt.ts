/**
 * The art a production build carries (build/shipArtPlugin.ts): the name of its
 * files under /art/, or '' in a build made without it, and the way to have
 * them. The dev server has none of these and serves the art its own way.
 *
 * This is in the page's first script, so that the download starts with the
 * page and not after the match's code; it must stay small.
 */
import type {ArtMessage} from './artWorker.ts';

declare const __ART_KEY__: string;

export const SHIPPED_ART: string =
  typeof __ART_KEY__ === 'string' ? __ART_KEY__ : '';

/** Whether this page can have the art at all. */
export const ART_POSSIBLE: boolean = import.meta.env?.DEV || SHIPPED_ART !== '';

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
  part: 'pack' | 'low' | 'rest' | 'atlas',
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
    worker.postMessage(
      new URL(`/art/${SHIPPED_ART}.${part}.bin`, location.href).href,
    );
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
  /** A file asked for once `after` is fetched, and when it is itself. */
  const next = (
    part: 'rest' | 'atlas',
    after: Promise<void>,
  ): [Promise<ArrayBuffer>, Promise<void>] => {
    const {fetched, tell} = told();
    return [after.then(() => unpacked(part, tell)), fetched];
  };
  const first = told();
  const pack = unpacked('pack', first.tell);
  const small = unpacked('low');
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
  arriving = {pack, small, rest, whole: atlas};
  return arriving;
}
