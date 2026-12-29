/**
 * What stands over the water, seen in it. The water is one level sheet
 * (WATER_SURFACE), so its reflection is the scene as seen by the camera's
 * mirror image under the surface: drawn first, to a picture of its own, and
 * looked up by the water's shader (art/water.ts).
 *
 * It is a second drawing of all that is in view, so it is kept cheap: at half
 * the picture's resolution, with the shadows as last drawn, and only when
 * water is in view and the camera near enough for it to show.
 */
import * as THREE from 'three';
import type {Fog} from './fog.ts';
import {WATER_SURFACE} from './heights.ts';

/** The picture's resolution, as a share of the canvas's. */
const SHARE = 0.5;
/** Camera distances, in tiles, over which the reflection fades away. Further
 * off it is a few pixels of what is by then a great many triangles. */
const FADE_FROM = 17;
const FADE_TO = 23;
/** How far under the surface what is mirrored begins: a little, so that no
 * gap shows at the waterline when a ripple bends the picture. */
const UNDER = 0.02;

/** What the water's shader reads, shared by every view (only one draws at a
 * time), as the water's winter is. */
export const reflectionUniforms = {
  /** Premultiplied, and clear where only the sky is mirrored (sky.ts). */
  uMirror: {value: null as THREE.Texture | null},
  /** From the world to a place in that picture. */
  uMirrorAt: {value: new THREE.Matrix4()},
  /** How much of it shows, 0..1. */
  uMirrorShare: {value: 0},
};

/** How much of the reflection shows from this far. */
export function reflectionShare(distance: number): number {
  return 1 - THREE.MathUtils.smoothstep(distance, FADE_FROM, FADE_TO);
}

const OVER = new THREE.Matrix4()
  .makeTranslation(0, 2 * WATER_SURFACE, 0)
  .scale(new THREE.Vector3(1, -1, 1));
const FLIP = new THREE.Matrix4().makeScale(-1, 1, 1);
const TO_PICTURE = new THREE.Matrix4()
  .makeTranslation(0.5, 0.5, 0.5)
  .scale(new THREE.Vector3(0.5, 0.5, 0.5));

const surface = new THREE.Plane();
const clip = new THREE.Vector4();
const corner = new THREE.Vector4();

/**
 * Make `mirror` the image of `camera` under the water, and `at` the way from
 * the world to its picture. The picture is flipped left to right: a true
 * mirror image would turn every triangle's face about.
 */
export function mirrorCamera(
  camera: THREE.PerspectiveCamera,
  mirror: THREE.PerspectiveCamera,
  at: THREE.Matrix4,
): void {
  mirror.matrixWorld.multiplyMatrices(OVER, camera.matrixWorld).multiply(FLIP);
  mirror.matrixWorldInverse.copy(mirror.matrixWorld).invert();
  const projection = mirror.projectionMatrix.copy(camera.projectionMatrix);
  const e = projection.elements;
  // A view set off to one side is off to the other in the flipped picture.
  e[8] = -e[8]!;
  at.multiplyMatrices(TO_PICTURE, projection).multiply(
    mirror.matrixWorldInverse,
  );
  // The near plane laid along the water, so that nothing under it is drawn
  // (Lengyel, "Oblique View Frustum Depth Projection and Clipping"). Unlike
  // a clipping plane it leaves every shader program as it is.
  surface.normal.set(0, 1, 0);
  surface.constant = UNDER - WATER_SURFACE;
  surface.applyMatrix4(mirror.matrixWorldInverse);
  const {normal, constant} = surface;
  corner.set(
    (Math.sign(normal.x) + e[8]) / e[0]!,
    (Math.sign(normal.y) + e[9]!) / e[5]!,
    -1,
    (1 + e[10]!) / e[14]!,
  );
  clip.set(normal.x, normal.y, normal.z, constant);
  clip.multiplyScalar(2 / clip.dot(corner));
  e[2] = clip.x;
  e[6] = clip.y;
  e[10] = clip.z + 1;
  e[14] = clip.w;
  mirror.projectionMatrixInverse.copy(projection).invert();
}

export class Reflection {
  readonly #target: THREE.WebGLRenderTarget;
  readonly #camera = new THREE.PerspectiveCamera();
  readonly #size = new THREE.Vector2();

  constructor() {
    this.#camera.matrixWorldAutoUpdate = false;
    this.#target = new THREE.WebGLRenderTarget(1, 1);
    this.#target.texture.colorSpace = THREE.SRGBColorSpace;
    // three draws to a target of its own in linear light with no tone
    // mapping, which would be a second program for every material in the
    // game, compiled in the first frame that shows water. A headset's target
    // is drawn to as the canvas is, with the same programs.
    Object.assign(this.#target, {isXRRenderTarget: true});
  }

  /**
   * Draw the reflection for a picture from `camera`, `distance` from what it
   * looks at. `hidden` is what the water does not show: the water itself,
   * and what is not worth it. `shadows` has it draw the shadow map first,
   * for when there is none yet.
   */
  draw(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    distance: number,
    {uViewPixels, uFogMirror, uOccluding}: Fog['uniforms'],
    hidden: readonly THREE.Object3D[],
    shadows: boolean,
  ): void {
    const {uMirror, uMirrorAt, uMirrorShare} = reflectionUniforms;
    uMirrorShare.value = reflectionShare(distance);
    // A camera under the surface, down in a dry hollow, sees none of it.
    if (
      uMirrorShare.value === 0 ||
      camera.matrixWorld.elements[13]! <= WATER_SURFACE
    ) {
      uMirrorShare.value = 0;
      return;
    }
    mirrorCamera(camera, this.#camera, uMirrorAt.value);
    renderer.getDrawingBufferSize(this.#size).multiplyScalar(SHARE).ceil();
    this.#target.setSize(this.#size.x, this.#size.y);
    uMirror.value = this.#target.texture;

    const shown = hidden.filter(thing => thing.visible);
    const {background} = scene;
    const clearAlpha = renderer.getClearAlpha();
    const pixels = uViewPixels.value.clone();
    const occluding = uOccluding.value;
    for (const thing of shown) thing.visible = false;
    scene.background = null;
    renderer.setClearAlpha(0);
    // The grade across the screen goes on with the water, not twice.
    uViewPixels.value.set(0, 0);
    // Nor is what is out of sight dimmed twice.
    uFogMirror.value = 1;
    // The occlusion is worked out for the picture, not for this one.
    uOccluding.value = 0;
    renderer.shadowMap.autoUpdate = shadows;
    renderer.setRenderTarget(this.#target);
    try {
      renderer.render(scene, this.#camera);
    } finally {
      renderer.setRenderTarget(null);
      renderer.shadowMap.autoUpdate = true;
      uOccluding.value = occluding;
      uFogMirror.value = 0;
      uViewPixels.value.copy(pixels);
      renderer.setClearAlpha(clearAlpha);
      scene.background = background;
      for (const thing of shown) thing.visible = true;
    }
  }

  /** No water in view, or no reflections wanted. */
  skip(): void {
    reflectionUniforms.uMirrorShare.value = 0;
  }

  dispose(): void {
    const {uMirror} = reflectionUniforms;
    if (uMirror.value === this.#target.texture) uMirror.value = null;
    this.#target.dispose();
  }
}
