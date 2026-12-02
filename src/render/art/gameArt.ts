/**
 * The way in to the licensed art. A dev server serves it from the private art
 * folder (build/privateArtPlugin.ts), and a production build carries it as two
 * finished files (build/shipArtPlugin.ts). Tests, and builds made without the
 * art, get null, and the view draws its stand-in shapes.
 *
 * Everything that knows the art is behind the dynamic import below, so that a
 * build without it leaves all of that out too.
 */
import type {GameArt} from './loadArt.ts';
import {ART_POSSIBLE} from './shippedArt.ts';

export type {GameArt} from './loadArt.ts';

let loading: Promise<GameArt | null> | null = null;

/** Steps of loading the art in all, and done: what the loading screen's bar
 * reads. Without art there is nothing to wait for, so both are 0. */
export const ART_STEPS = 5;
let stepsDone = 0;
const watchers = new Set<(done: number) => void>();

function tellProgress(done: number): void {
  stepsDone = done;
  for (const watcher of watchers) watcher(done);
}

/** Told how far the art has come, at once and at every step. */
export function watchArtProgress(watcher: (done: number) => void): () => void {
  watchers.add(watcher);
  watcher(stepsDone);
  return () => watchers.delete(watcher);
}

/** `?art=0` in the address keeps the stand-ins, for comparing the two. */
function switchedOff(): boolean {
  return new URLSearchParams(location.search).get('art') === '0';
}

/**
 * The art, loaded once for the page; null where there is none. Calling it
 * early (at the menu) means a match finds it ready.
 */
export function loadGameArt(): Promise<GameArt | null> {
  if (!ART_POSSIBLE || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  loading ??= switchedOff()
    ? Promise.resolve(null)
    : import('./loadArt.ts')
        .then(module => module.loadArt(tellProgress))
        .catch((error: unknown) => {
          console.warn('No art, so the stand-in shapes are drawn:', error);
          return null;
        });
  return loading;
}
