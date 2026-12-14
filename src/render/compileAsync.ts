import type * as THREE from 'three';

/** How often a compile in progress is asked after, as three asks. */
const POLL_MS = 10;

/**
 * `renderer.compileAsync`, but done also when there is nothing left to wait
 * for. A material loses its program when a view hands the renderer on
 * (release in matchView.ts) and when a restored context makes three keep
 * its books anew: three's own poll reads that program regardless, so it
 * throws in a timer, where no caller can catch it, and never settles. And
 * while the context is lost a program cannot say it is ready (isReady
 * answers null): nothing will compile until it is back, so that is done too.
 */
export function compileAsync(
  renderer: THREE.WebGLRenderer,
  object: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene | null = null,
): Promise<void> {
  const waiting = renderer.compile(object, camera, scene);
  const done = (material: THREE.Material): boolean => {
    // Read anew each time: a restored context brings new books.
    // Three's own books, not its typed API (WebGLRenderer.compileAsync
    // reads the same): should a later three keep them otherwise, the
    // compile counts as done and the program is made at its first draw.
    const program = (
      renderer.properties.get(material) as
        | {currentProgram?: {isReady?: () => boolean | null}}
        | undefined
    )?.currentProgram;
    if (typeof program?.isReady !== 'function') return true;
    // Only a plain false is a compile still under way.
    return program.isReady() !== false;
  };
  return new Promise(resolve => {
    const check = (): void => {
      for (const material of waiting) {
        if (done(material)) waiting.delete(material);
      }
      if (waiting.size === 0) resolve();
      else setTimeout(check, POLL_MS);
    };
    check();
  });
}
