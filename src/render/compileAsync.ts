import type * as THREE from 'three';

/** How often a compile in progress is asked after, as three asks. */
const POLL_MS = 10;

/**
 * `renderer.compileAsync`, but done also when a material it waits on loses
 * its program: disposed by a view handing the renderer on (release in
 * matchView.ts), or every program gone with a lost context, three keeping
 * its books anew once it is back. Three's own poll reads that program
 * regardless, so it throws in a timer, where no caller can catch it, and
 * never settles.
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
    const kept = renderer.properties.get(material) as {
      currentProgram?: {isReady(): boolean};
    };
    return kept.currentProgram?.isReady() ?? true;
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
