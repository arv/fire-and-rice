/**
 * Every texture the art uses, as the layers of one texture array, so that all
 * of it draws with one material: the pack's own, the roofs drawn by code and
 * the painted skin. A layer repeats by itself, which the walls, gables and
 * roofs need and a single packed sheet could not give.
 *
 * A layer's alpha is its cover where it has holes, and its roughness
 * (roughness.ts) where it has none.
 *
 * Beside it is the relief of the same layers, from the pack's normal maps: a
 * second array, layer for layer, flat where a texture has none.
 */
import * as THREE from 'three';
import {writeRoughness} from './roughness.ts';

/** Every layer is this many pixels square. */
export const LAYER_SIZE = 1024;

/** And every layer of the relief: the strokes of a wall or a roof are broad,
 * and at the closest the camera comes this holds them. */
export const RELIEF_SIZE = 512;

/** No tilt, in a byte of the relief. */
const LEVEL = 128;

/** The first layer is plain white, for what is coloured by vertex alone. */
export const WHITE_LAYER = 0;

interface Layer {
  /** Null for the white one. */
  texture: THREE.Texture | null;
  /** Whether its see-through parts are cut out. Else it is solid, and its
   * alpha says how rough it is. */
  cutout: boolean;
  /** Its normal map, green up, if it has one. */
  normals?: THREE.Texture | undefined;
}

export class ArtAtlas {
  /** Shared by every material that reads the array. */
  readonly uniform: THREE.IUniform<THREE.DataArrayTexture | null> = {
    value: null,
  };
  /** The relief: how far each texel's normal leans to the right and up its
   * picture, in red and green. One level texel until there is any, which
   * every layer then reads. */
  readonly relief: THREE.IUniform<THREE.DataArrayTexture> = {
    value: reliefArray(new Uint8Array([LEVEL, LEVEL]), 1, 1),
  };
  #layers: Layer[] = [{texture: null, cutout: false}];
  #index = new Map<THREE.Texture, number>();
  #built = 0;
  /** Layers made in an earlier run (restore), by the name of the texture. */
  #named = new Map<string, number>();

  /** The layer of a texture, giving it one if it has none yet. */
  layerOf(
    texture: THREE.Texture,
    cutout: boolean,
    normals?: THREE.Texture | null,
  ): number {
    let at = this.#index.get(texture);
    if (at === undefined && texture.name && this.#named.has(texture.name)) {
      at = this.#named.get(texture.name)!;
      this.#index.set(texture, at);
    }
    if (at === undefined) {
      at = this.#layers.length;
      this.#layers.push({texture, cutout, normals: normals ?? undefined});
      this.#index.set(texture, at);
    } else {
      const layer = this.#layers[at]!;
      if (cutout) layer.cutout = true;
      layer.normals ??= normals ?? undefined;
    }
    return at;
  }

  /** Resolves once every layer has pixels in the array: at once for an
   * atlas made here, when the pack's pixels arrive for a restored one, which
   * may be small ones first. */
  ready: Promise<void> = Promise.resolve();

  /** And once they are the whole ones. */
  whole: Promise<void> = Promise.resolve();

  /** The whole pixels, here but not yet in the array, where small ones are. */
  #waiting: Uint8Array | null = null;
  /** The renderer that is to be given them, and what settles when done. */
  #sharpening: {renderer: THREE.WebGLRenderer; done: Promise<void>} | null =
    null;

  /** What the pack keeps of the atlas: which layers, their relief, and apart
   * from them their pixels (a file of their own, which can arrive while the
   * rest is set up). Call after commit. */
  snapshot(): {layers: AtlasLayers; relief: Uint8Array; data: Uint8Array} {
    this.commit();
    return {
      layers: {
        names: this.#layers.map(l => l.texture?.name ?? ''),
        cutout: this.#layers.map(l => l.cutout),
      },
      relief: this.relief.value.image.data as Uint8Array,
      data: this.uniform.value!.image.data as Uint8Array,
    };
  }

  /** Gives a restored atlas the relief it was snapshotted with, all at once:
   * before anything draws with it (else `raise`). */
  giveRelief(data: Uint8Array): void {
    this.#layRelief(data, RELIEF_SIZE);
  }

  /**
   * An atlas as it was when snapshotted. Until pixels arrive the array is one
   * white texel a layer, so that what reads it can be set up and its shaders
   * compiled (they do not depend on the pixels); `ready` says when there are
   * pictures to draw. With `small` ones as well, those are drawn first, and
   * the whole ones take their place when asked to (`sharpen`).
   */
  static restore(
    layers: AtlasLayers,
    data: Uint8Array | Promise<Uint8Array>,
    small?: Promise<Uint8Array>,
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
      return atlas;
    }
    atlas.#upload(new Uint8Array(4 * atlas.#layers.length).fill(255), 1);
    const first = small?.then(pixels => {
      const count = pixels.length / (4 * atlas.#layers.length);
      atlas.#upload(pixels, Math.sqrt(count));
    });
    // The whole ones wait to be asked for (`sharpen`) where the small ones
    // came: handing the chip all of them takes a quarter of a second, which
    // the first picture need not wait for.
    const drawn = first?.then(
      () => true,
      () => false,
    );
    atlas.whole = Promise.all([data, drawn]).then(([pixels, haveSmall]) => {
      if (haveSmall) atlas.#waiting = pixels;
      else atlas.#upload(pixels, LAYER_SIZE);
    });
    // Without the small ones, the whole ones are the first.
    atlas.ready = first ? first.catch(() => atlas.whole) : atlas.whole;
    return atlas;
  }

  /**
   * Gives `renderer` the whole pixels in place of the small ones, when they are
   * here: at once if it holds nothing of the small ones, and else a
   * layer a frame, so that the picture on show never stops for it. Resolves
   * once they are what is drawn.
   */
  sharpen(renderer: THREE.WebGLRenderer): Promise<void> {
    if (this.#sharpening?.renderer === renderer) return this.#sharpening.done;
    const done = this.whole.then(() => this.#swapIn(renderer));
    this.#sharpening = {renderer, done};
    return done;
  }

  async #swapIn(renderer: THREE.WebGLRenderer): Promise<void> {
    const pixels = this.#waiting;
    const small = this.uniform.value!;
    if (!pixels || this.#sharpening?.renderer !== renderer) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!uploadedTo(renderer, small)) {
      this.#waiting = null;
      this.#upload(pixels, LAYER_SIZE);
      return;
    }
    const sharp = this.#array(pixels, LAYER_SIZE);
    const wanted = (): boolean => this.#sharpening?.renderer === renderer;
    if (!(await layByLayer(renderer, sharp, gl.RGBA, wanted))) return;
    this.#waiting = null;
    this.uniform.value = sharp;
    small.dispose();
  }

  /** The relief on its way in, and to whom. */
  #raising: {renderer: THREE.WebGLRenderer; done: Promise<void>} | null = null;

  /**
   * Gives a restored atlas its relief while `renderer` may be drawing with it:
   * at once if it has drawn nothing with it yet, and else a layer a frame, as
   * `sharpen` does the pixels. Resolves once it is what is drawn.
   */
  raise(renderer: THREE.WebGLRenderer, data: Uint8Array): Promise<void> {
    if (this.#raising?.renderer === renderer) return this.#raising.done;
    const done = this.#raiseIn(renderer, data);
    this.#raising = {renderer, done};
    return done;
  }

  async #raiseIn(
    renderer: THREE.WebGLRenderer,
    data: Uint8Array,
  ): Promise<void> {
    const level = this.relief.value;
    // Another renderer's turn put it there already.
    if (level.image.data === data) return;
    if (!uploadedTo(renderer, level)) {
      this.giveRelief(data);
      return;
    }
    const {RG} = renderer.getContext() as WebGL2RenderingContext;
    const raised = reliefArray(data, RELIEF_SIZE, this.#layers.length);
    const wanted = (): boolean => this.#raising?.renderer === renderer;
    if (!(await layByLayer(renderer, raised, RG, wanted))) return;
    this.relief.value = raised;
    level.dispose();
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
    // What was made before is kept in the arrays alone, not twice.
    const grown = (
      before: Uint8Array | undefined,
      bytes: number,
      make: (layer: Layer) => Uint8Array,
    ): Uint8Array => {
      const data = new Uint8Array(bytes * this.#layers.length);
      if (before) data.set(before);
      for (let i = this.#built; i < this.#layers.length; i++) {
        data.set(make(this.#layers[i]!), i * bytes);
      }
      return data;
    };
    this.#upload(
      grown(
        this.uniform.value?.image.data as Uint8Array | undefined,
        LAYER_SIZE * LAYER_SIZE * 4,
        pixelsOf,
      ),
      LAYER_SIZE,
    );
    this.#layRelief(
      grown(
        this.#built > 0
          ? (this.relief.value.image.data as Uint8Array)
          : undefined,
        RELIEF_SIZE * RELIEF_SIZE * 2,
        reliefOf,
      ),
      RELIEF_SIZE,
    );
    this.#built = this.#layers.length;
  }

  #layRelief(data: Uint8Array, size: number): void {
    this.relief.value.dispose();
    this.relief.value = reliefArray(data, size, this.#layers.length);
  }

  #upload(data: Uint8Array, size: number): void {
    const array = this.#array(data, size);
    this.uniform.value?.dispose();
    this.uniform.value = array;
  }

  #array(data: Uint8Array, size: number): THREE.DataArrayTexture {
    const array = repeating(data, size, this.#layers.length);
    array.colorSpace = THREE.SRGBColorSpace;
    return array;
  }
}

/** A texture array whose layers repeat, with its mipmaps to be made. */
function repeating(
  data: Uint8Array,
  size: number,
  layers: number,
): THREE.DataArrayTexture {
  const array = new THREE.DataArrayTexture(data, size, size, layers);
  array.wrapS = array.wrapT = THREE.RepeatWrapping;
  array.magFilter = THREE.LinearFilter;
  array.minFilter = THREE.LinearMipmapLinearFilter;
  array.generateMipmaps = true;
  array.anisotropy = 4;
  array.needsUpdate = true;
  return array;
}

function reliefArray(
  data: Uint8Array,
  size: number,
  layers: number,
): THREE.DataArrayTexture {
  const array = repeating(data, size, layers);
  array.format = THREE.RGFormat;
  return array;
}

/**
 * Hands `renderer` an array it does not draw with yet, a layer a frame and
 * then its mipmaps, so that the picture on show never stops for it. `format`
 * is WebGL's name for the array's. False, and the array disposed of, if the
 * context is lost or it is no longer `wanted` on the way.
 */
async function layByLayer(
  renderer: THREE.WebGLRenderer,
  array: THREE.DataArrayTexture,
  format: number,
  wanted: () => boolean,
): Promise<boolean> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const {width, height, depth} = array.image;
  const pixels = array.image.data as Uint8Array;
  const bytes = pixels.length / depth;
  // The storage, every level of it, and nothing in it yet.
  array.source.dataReady = false;
  renderer.initTexture(array);
  const to = (renderer.properties.get(array) as {__webglTexture: WebGLTexture})
    .__webglTexture;
  const write = (work: () => void): void => {
    renderer.resetState();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, to);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    work();
    renderer.resetState();
  };
  for (let layer = 0; layer <= depth; layer++) {
    await new Promise(resolve => requestAnimationFrame(resolve));
    // Given away, or lost: another may take it up.
    if (gl.isContextLost() || !wanted()) {
      array.dispose();
      return false;
    }
    write(() => {
      if (layer === depth) {
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
        return;
      }
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        0,
        0,
        layer,
        width,
        height,
        1,
        format,
        gl.UNSIGNED_BYTE,
        pixels,
        layer * bytes,
      );
    });
  }
  // Any other renderer uploads it the usual way.
  array.source.dataReady = true;
  return true;
}

/** Whether `renderer` holds a copy of `texture`. */
function uploadedTo(
  renderer: THREE.WebGLRenderer,
  texture: THREE.Texture,
): boolean {
  return (
    (renderer.properties.get(texture) as {__webglTexture?: WebGLTexture})
      .__webglTexture !== undefined
  );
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
    writeRoughness(data, LAYER_SIZE, texture?.name ?? '');
  }
  return new Uint8Array(data.buffer);
}

/** A layer's relief at its array's size, top row first. */
function reliefOf({normals}: Layer): Uint8Array {
  const out = new Uint8Array(RELIEF_SIZE * RELIEF_SIZE * 2).fill(LEVEL);
  const image = normals ? drawable(normals) : undefined;
  if (!image) return out;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = RELIEF_SIZE;
  const g = canvas.getContext('2d', {willReadFrequently: true})!;
  // Some of the pack's are see-through, and black, where their sheet is
  // empty: that is level, not a normal leaning hard down and left.
  g.fillStyle = `rgb(${LEVEL}, ${LEVEL}, 255)`;
  g.fillRect(0, 0, RELIEF_SIZE, RELIEF_SIZE);
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, RELIEF_SIZE, RELIEF_SIZE);
  const {data} = g.getImageData(0, 0, RELIEF_SIZE, RELIEF_SIZE);
  for (let i = 0; i < out.length; i += 2) {
    out[i] = data[i * 2]!;
    out[i + 1] = data[i * 2 + 1]!;
  }
  return out;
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
