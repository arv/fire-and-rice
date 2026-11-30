/**
 * Loads the art from the dev server's private folders. Only gameArt.ts
 * imports this, dynamically.
 */
import {
  loadArtLibrary,
  type ArtLibrary,
} from '../../../tools/art/lib/artLibrary.ts';

export interface GameArt {
  library: ArtLibrary;
  /** How long loading took, in milliseconds, for the console and tests. */
  loadMs: number;
}

export async function loadArt(): Promise<GameArt> {
  const start = performance.now();
  const library = await loadArtLibrary('/art/');
  const loadMs = performance.now() - start;
  console.info(`Art loaded in ${loadMs.toFixed(0)} ms.`);
  return {library, loadMs};
}
