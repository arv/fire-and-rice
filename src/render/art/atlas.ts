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
  /** Layers made in an earlier run (restore), by the name of the texture. */
  #named = new Map<string, number>();

  /** The layer of a texture, giving it one if it has none yet. */
  layerOf(texture: THREE.Texture, cutout: boolean): number {
    let at = this.#index.get(texture);
    if (at === undefined && texture.name && this.#named.has(texture.name)) {
      at = this.#named.get(texture.name)!;
      this.#index.set(texture, at);
    }
    if (at === undefined) {
      at = this.#layers.length;
      this.#layers.push({texture, cutout});
      this.#index.set(texture, at);
    } else if (cutout) {
      this.#layers[at]!.cutout = true;
    }
    return at;
  }

  /** Resolves once every layer's pixels are in the array: at once for an
   * atlas made here, when the pack's pixels arrive for a restored one. */
  ready: Promise<void> = Promise.resolve();

  /** What the pack keeps of the atlas: which layers, and apart from them
   * their pixels (a file of their own, which can arrive while the rest is
   * set up). Call after commit. */
  snapshot(): {layers: AtlasLayers; data: Uint8Array} {
    this.commit();
    return {
      layers: {
        names: this.#layers.map(l => l.texture?.name ?? ''),
        cutout: this.#layers.map(l => l.cutout),
      },
      data: this.uniform.value!.image.data as Uint8Array,
    };
  }

  /**
   * An atlas as it was when snapshotted. Until `data` arrives the array is one
   * white texel a layer, so that what reads it can be set up and its shaders
   * compiled (they do not depend on the pixels); `ready` says when the real
   * ones are in.
   */
  static restore(
    layers: AtlasLayers,
    data: Uint8Array | Promise<Uint8Array>,
  ): ArtAtlas {
    const atlas = new ArtAtlas();
    atlas.#layers = layers.names.map((_, i) => ({
      texture: null,
      cutout: layers.cutout[i]!,
    }));
    layers.names.forEach((name, i) => {
      if (name) atlas.#named.set(name, i);
    });
    atlas.#built = atlas.#layers.length;
    if (data instanceof Uint8Array) {
      atlas.#upload(data, LAYER_SIZE);
    } else {
      atlas.#upload(new Uint8Array(4 * atlas.#layers.length).fill(255), 1);
      atlas.ready = data.then(pixels => atlas.#upload(pixels, LAYER_SIZE));
    }
    return atlas;
  }

  get layers(): number {
    return this.#layers.length;
  }

  /** Whether any triangle of a baked geometry reads a layer with holes in it,
   * and so needs the cut. Most designs read none. */
  needsCut(geometry: THREE.BufferGeometry): boolean {
    const art = geometry.getAttribute('aArt') as THREE.BufferAttribute;
    for (let i = 0; i < art.count; i++) {
      if (this.#layers[Math.round(art.getX(i))]!.cutout) return true;
    }
    return false;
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
    this.#upload(data, LAYER_SIZE);
    this.#built = this.#layers.length;
  }

  #upload(data: Uint8Array, size: number): void {
    const array = new THREE.DataArrayTexture(
      data,
      size,
      size,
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
  }
}

/** What a pack keeps of an atlas besides its pixels. */
export interface AtlasLayers {
  /** The texture each layer was made from, '' where it has no name. */
  names: string[];
  cutout: boolean[];
}

/** A texture's picture as a canvas can draw it. One that our paint made
 * (tools/art/paint) is bare bytes, and goes by way of a canvas of its own. */
function drawable(texture: THREE.Texture): CanvasImageSource | undefined {
  if (!(texture instanceof THREE.DataTexture)) {
    return texture.image as CanvasImageSource | undefined;
  }
  const {data, width, height} = texture.image;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const pixels = new ImageData(width, height);
  pixels.data.set(data as Uint8Array);
  canvas.getContext('2d')!.putImageData(pixels, 0, 0);
  return canvas;
}

/** A layer's pixels at the array's size, top row first as the UVs have it. */
function pixelsOf({texture, cutout}: Layer): Uint8Array {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = LAYER_SIZE;
  const g = canvas.getContext('2d', {willReadFrequently: true})!;
  const image = texture ? drawable(texture) : undefined;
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
  if (cutout) {
    bleed(data, LAYER_SIZE);
  } else {
    for (let i = 3; i < data.length; i += 4) data[i] = 255;
  }
  return new Uint8Array(data.buffer);
}

/** Below this alpha, the colour read back from a canvas is not to be trusted. */
const FAINT = 16;

/**
 * Give the see-through texels of a square RGBA image (a power of two across)
 * the colour of what is near them, leaving alpha alone. A canvas keeps its
 * pixels premultiplied, so it reads black under them, and filtering would pull
 * that black into the edge of every leaf.
 */
export function bleed(
  data: Uint8Array | Uint8ClampedArray,
  size: number,
): void {
  const known = new Uint8Array(size * size);
  for (let i = 0; i < known.length; i++) {
    known[i] = data[i * 4 + 3]! >= FAINT ? 1 : 0;
  }
  fillFromCoarser(data, known, size);
}

/** Fill the unknown texels from a half-size picture of the known ones, which
 * is filled the same way first. */
function fillFromCoarser(
  data: Uint8Array | Uint8ClampedArray,
  known: Uint8Array,
  size: number,
): void {
  if (size < 2 || known.every(k => k === 1)) return;
  const half = size >> 1;
  const small = new Uint8Array(half * half * 4);
  const smallKnown = new Uint8Array(half * half);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const at = y * 2 * size + x * 2;
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (const i of [at, at + 1, at + size, at + size + 1]) {
        if (!known[i]) continue;
        r += data[i * 4]!;
        g += data[i * 4 + 1]!;
        b += data[i * 4 + 2]!;
        n++;
      }
      if (n === 0) continue;
      const to = y * half + x;
      small.set([r / n, g / n, b / n, 255], to * 4);
      smallKnown[to] = 1;
    }
  }
  // Nothing to take a colour from.
  if (half === 1 && !smallKnown[0]) return;
  fillFromCoarser(small, smallKnown, half);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (known[i]) continue;
      const from = ((y >> 1) * half + (x >> 1)) * 4;
      data[i * 4] = small[from]!;
      data[i * 4 + 1] = small[from + 1]!;
      data[i * 4 + 2] = small[from + 2]!;
    }
  }
}
