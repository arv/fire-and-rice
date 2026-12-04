/**
 * The way in to the licensed art, without which there is nothing to draw. A
 * dev server serves it from the private art folder (build/privateArtPlugin.ts),
 * and a production build carries it as finished files (build/shipArtPlugin.ts).
 */
import type {GameArt} from './loadArt.ts';

export type {GameArt} from './loadArt.ts';

let loading: Promise<GameArt> | null = null;

/** Steps of loading the art in all, and done: what the loading screen's bar
 * reads. */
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

/**
 * The art, loaded once for the page. Calling it early (at the menu) means a
 * match finds it ready. Rejects if it cannot be had, which only loading the
 * page again may mend.
 */
export function loadGameArt(): Promise<GameArt> {
  loading ??= import('./loadArt.ts').then(module =>
    module.loadArt(tellProgress),
  );
  return loading;
}

/** The same with every design in it, as a match and the editor need. */
export async function loadWholeArt(): Promise<GameArt> {
  const art = await loadGameArt();
  await art.complete;
  return art;
}
