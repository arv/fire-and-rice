/**
 * Every texture the art uses, as the layers of one texture array, so that all
 * of it draws with one material: the pack's own, the roofs drawn by code and
 * the painted skin. A layer repeats by itself, which the walls, gables and
 * roofs need and a single packed sheet could not give.
 */
import * as THREE from 'three';

/** Every layer is this many pixels square. */
export const LAYER_SIZE = 1024;

/** The first layer is plain white, for what is coloured by vertex alone. */
export const WHITE_LAYER = 0;

interface Layer {
  /** Null for the white one. */
  texture: THREE.Texture | null;
  /** Whether its see-through parts are cut out. Else it is made solid. */
  cutout: boolean;
}

export class ArtAtlas {
  /** Shared by every material that reads the array. */
  readonly uniform: THREE.IUniform<THREE.DataArrayTexture | null> = {
    value: null,
  };
  #layers: Layer[] = [{texture: null, cutout: false}];
  #index = new Map<THREE.Texture, number>();
  #built = 0;

  /** The layer of a texture, giving it one if it has none yet. */
  layerOf(texture: THREE.Texture, cutout: boolean): number {
    let at = this.#index.get(texture);
    if (at === undefined) {
      at = this.#layers.length;
      this.#layers.push({texture, cutout});
      this.#index.set(texture, at);
    } else if (cutout) {
      this.#layers[at]!.cutout = true;
    }
    return at;
  }

  get layers(): number {
    return this.#layers.length;
  }

  /**
   * Make the array hold every layer asked for. The textures must have their
   * images by now (ArtLibrary.texturesReady).
   */
  commit(): void {
    if (this.#built === this.#layers.length) return;
    const bytes = LAYER_SIZE * LAYER_SIZE * 4;
    const data = new Uint8Array(bytes * this.#layers.length);
    // What was made before is kept in the array alone, not twice.
    const before = this.uniform.value?.image.data as Uint8Array | undefined;
    if (before) data.set(before);
    for (let i = this.#built; i < this.#layers.length; i++) {
      data.set(pixelsOf(this.#layers[i]!), i * bytes);
    }
    const array = new THREE.DataArrayTexture(
      data,
      LAYER_SIZE,
      LAYER_SIZE,
      this.#layers.length,
    );
    array.colorSpace = THREE.SRGBColorSpace;
    array.wrapS = array.wrapT = THREE.RepeatWrapping;
    array.magFilter = THREE.LinearFilter;
    array.minFilter = THREE.LinearMipmapLinearFilter;
    array.generateMipmaps = true;
    array.anisotropy = 4;
    array.needsUpdate = true;
    this.uniform.value?.dispose();
    this.uniform.value = array;
    this.#built = this.#layers.length;
  }
}

/** A layer's pixels at the array's size, top row first as the UVs have it. */
function pixelsOf({texture, cutout}: Layer): Uint8Array {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = LAYER_SIZE;
  const g = canvas.getContext('2d', {willReadFrequently: true})!;
  const image = texture?.image as CanvasImageSource | undefined;
  if (!image) {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, LAYER_SIZE, LAYER_SIZE);
  } else {
    // A texture that is flipped as it uploads (a canvas of ours) is flipped
    // here instead: an array is not.
    if (texture!.flipY) {
      g.translate(0, LAYER_SIZE);
      g.scale(1, -1);
    }
    g.drawImage(image, 0, 0, LAYER_SIZE, LAYER_SIZE);
  }
  const {data} = g.getImageData(0, 0, LAYER_SIZE, LAYER_SIZE);
  if (!cutout) {
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
  }
  return new Uint8Array(data.buffer);
}
