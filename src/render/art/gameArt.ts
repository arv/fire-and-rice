/**
 * The way in to the licensed art. It is there only on a dev server on a
 * machine that has the private art folder (build/privateArtPlugin.ts). Tests,
 * CI and production builds get null, and the view draws its stand-in shapes.
 *
 * Everything that knows the art is behind the dynamic import below, so that a
 * production build leaves it out altogether: how the art is shipped to
 * players is not settled (docs/rebuild/asset-licence.md).
 */
import type {GameArt} from './loadArt.ts';

export type {GameArt} from './loadArt.ts';

let loading: Promise<GameArt | null> | null = null;

/** `?art=0` in the address keeps the stand-ins, for comparing the two. */
function switchedOff(): boolean {
  return new URLSearchParams(location.search).get('art') === '0';
}

/**
 * The art, loaded once for the page; null where there is none. Calling it
 * early (at the menu) means a match finds it ready.
 */
export function loadGameArt(): Promise<GameArt | null> {
  if (!import.meta.env.DEV || typeof document === 'undefined') {
    return Promise.resolve(null);
  }
  loading ??= switchedOff()
    ? Promise.resolve(null)
    : import('./loadArt.ts')
        .then(module => module.loadArt())
        .catch((error: unknown) => {
          console.warn('No art, so the stand-in shapes are drawn:', error);
          return null;
        });
  return loading;
}
