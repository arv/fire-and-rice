/**
 * The packed form of the assembled art (docs/rebuild/art.md, "The pack"): a
 * tree of plain values, geometries, textures and matrices written as one file
 * that is read back without parsing.
 *
 * Layout: an 8-byte header (magic, format), the JSON of the tree, padding to
 * a multiple of 8, then every typed array end to end, each on an 8-byte
 * boundary. The tree names an array by its offset and length; reading makes
 * views into the one buffer, so nothing is copied and nothing is decoded: the
 * numbers go to the buffers and textures as they stand.
 *
 * Only what the kits hold is understood: plain objects and arrays, Maps,
 * typed arrays, BufferGeometry (plain attributes), Matrix4, Vector3 and
 * textures that are data or a canvas. Anything else throws, so a kit that
 * grows a new kind of value is told, rather than saved wrong.
 */
import * as THREE from 'three';

/** Bumped (with build/artPackPlugin.ts's) when this layout changes. */
export const PACK_MAGIC = 0x53524641; // "AFRS"
export const PACK_FORMAT = 1;

type Kind =
  | 'Float32Array'
  | 'Uint32Array'
  | 'Uint16Array'
  | 'Uint8Array'
  | 'Int32Array'
  | 'Int16Array'
  | 'Int8Array'
  | 'Uint8ClampedArray';

const VIEWS = {
  Float32Array,
  Uint32Array,
  Uint16Array,
  Uint8Array,
  Int32Array,
  Int16Array,
  Int8Array,
  Uint8ClampedArray,
} as const;

type View = InstanceType<(typeof VIEWS)[Kind]>;

type Tagged = {$: string; [key: string]: unknown};

/** Collects the binary side while the tree is made. */
class Sink {
  /** Geometries and textures met so far, so that one held twice is written
   * once and is one object again when read. */
  ids = new Map<object, number>();
  chunks: View[] = [];
  size = 0;
  add(view: View): {o: number; n: number; k: Kind} {
    const k = view.constructor.name as Kind;
    if (!(k in VIEWS)) throw new Error(`pack: cannot write a ${k}`);
    const o = this.size;
    this.chunks.push(view);
    this.size += Math.ceil(view.byteLength / 8) * 8;
    return {o, n: view.length, k};
  }
}

/** Attributes that hold whole numbers in a float array (an atlas layer, a bone,
 * a yes or no) are kept in the smallest whole-number array that holds them
 * exactly: the GPU reads both as the same floats, and a fifth of the pack
 * goes. */
// (`aFit`, how far a field's edge bends onto the ground, is 0 for all else.)
const WHOLE = new Set(['aArt', 'skinIndex', 'tintMask', 'aFit']);

function narrowed(name: string, array: View): View {
  if (!WHOLE.has(name) || !(array instanceof Float32Array)) return array;
  let top = 0;
  for (const v of array) {
    if (!Number.isInteger(v) || v < 0) return array;
    if (v > top) top = v;
  }
  if (top > 65535) return array;
  return top > 255 ? Uint16Array.from(array) : Uint8Array.from(array);
}

function attribute(sink: Sink, name: string, a: THREE.BufferAttribute) {
  if (
    (a as unknown as {isInterleavedBufferAttribute?: boolean})
      .isInterleavedBufferAttribute
  ) {
    throw new Error('pack: interleaved attributes are not supported');
  }
  return {
    a: sink.add(narrowed(name, a.array as View)),
    s: a.itemSize,
    n: a.normalized,
  };
}

function texture(sink: Sink, t: THREE.Texture, id: number): Tagged {
  let data: View;
  let width: number;
  let height: number;
  let type: number = THREE.UnsignedByteType;
  const format: number = t.format;
  const image = t.image as
    | {data?: View; width: number; height: number}
    | HTMLCanvasElement;
  if ((t as THREE.DataTexture).isDataTexture) {
    const d = image as {data: View; width: number; height: number};
    data = d.data;
    width = d.width;
    height = d.height;
    type = t.type;
  } else {
    // A canvas: its pixels as the browser would hand them to the GPU.
    const canvas = image as HTMLCanvasElement;
    width = canvas.width;
    height = canvas.height;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('pack: a texture from a canvas with no 2D context');
    data = new Uint8Array(g.getImageData(0, 0, width, height).data.buffer);
    if (t.format !== THREE.RGBAFormat) {
      throw new Error('pack: only RGBA canvas textures are supported');
    }
  }
  return {
    $: 'tex',
    i: id,
    w: width,
    h: height,
    ty: type,
    f: format,
    d: sink.add(data),
    mm: (t.mipmaps as {data: View; width: number; height: number}[]).map(m => ({
      d: sink.add(m.data),
      w: m.width,
      h: m.height,
    })),
    p: {
      name: t.name,
      colorSpace: t.colorSpace,
      flipY: t.flipY,
      wrapS: t.wrapS,
      wrapT: t.wrapT,
      magFilter: t.magFilter,
      minFilter: t.minFilter,
      generateMipmaps: t.generateMipmaps,
      anisotropy: t.anisotropy,
      premultiplyAlpha: t.premultiplyAlpha,
      unpackAlignment: t.unpackAlignment,
    },
  };
}

function encode(sink: Sink, value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'function' || typeof value === 'symbol') {
      throw new Error('pack: cannot write a function');
    }
    return value;
  }
  if (ArrayBuffer.isView(value)) return {$: 'ta', ...sink.add(value as View)};
  if (
    (value instanceof THREE.BufferGeometry || value instanceof THREE.Texture) &&
    sink.ids.has(value)
  ) {
    return {$: 'ref', i: sink.ids.get(value)!};
  }
  if (value instanceof THREE.BufferGeometry || value instanceof THREE.Texture) {
    sink.ids.set(value, sink.ids.size);
  }
  const id = sink.ids.get(value);
  if (value instanceof THREE.BufferGeometry) {
    const attributes: Record<string, unknown> = {};
    for (const [name, a] of Object.entries(value.attributes)) {
      attributes[name] = attribute(sink, name, a as THREE.BufferAttribute);
    }
    return {
      $: 'geo',
      i: id,
      attributes,
      index: value.index ? sink.add(value.index.array as View) : null,
      groups: value.groups,
      userData: encode(sink, value.userData),
      box: value.boundingBox
        ? [value.boundingBox.min.toArray(), value.boundingBox.max.toArray()]
        : null,
      sphere: value.boundingSphere
        ? [value.boundingSphere.center.toArray(), value.boundingSphere.radius]
        : null,
    } satisfies Tagged;
  }
  if (value instanceof THREE.Matrix4) {
    return {$: 'm4', e: value.elements.slice()};
  }
  if (value instanceof THREE.Vector3) return {$: 'v3', v: value.toArray()};
  if (value instanceof THREE.Texture) return texture(sink, value, id!);
  if (value instanceof Map) {
    return {
      $: 'map',
      e: [...value].map(([k, v]) => [encode(sink, k), encode(sink, v)]),
    };
  }
  if (Array.isArray(value)) return value.map(v => encode(sink, v));
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) {
    throw new Error(
      `pack: cannot write a ${(value as object).constructor.name}`,
    );
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    if (v !== undefined) out[k] = encode(sink, v);
  }
  return out;
}

/** The pack of a tree, as bytes. */
export function encodePack(tree: unknown): Uint8Array {
  const sink = new Sink();
  const json = new TextEncoder().encode(JSON.stringify(encode(sink, tree)));
  const head = 16;
  const jsonSpace = Math.ceil(json.length / 8) * 8;
  const out = new Uint8Array(head + jsonSpace + sink.size);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, PACK_MAGIC, true);
  dv.setUint32(4, PACK_FORMAT, true);
  dv.setUint32(8, json.length, true);
  out.set(json, head);
  let at = head + jsonSpace;
  for (const view of sink.chunks) {
    out.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength), at);
    at += Math.ceil(view.byteLength / 8) * 8;
  }
  return out;
}

/** Whether a buffer is a pack of this layout. */
export function isPack(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 16) return false;
  const dv = new DataView(buffer);
  return (
    dv.getUint32(0, true) === PACK_MAGIC &&
    dv.getUint32(4, true) === PACK_FORMAT
  );
}

/** The tree in a pack. Its typed arrays are views into `buffer`. */
export function decodePack(buffer: ArrayBuffer): unknown {
  if (!isPack(buffer)) throw new Error('pack: not a pack of this layout');
  const dv = new DataView(buffer);
  const jsonLength = dv.getUint32(8, true);
  const head = 16;
  const bin = head + Math.ceil(jsonLength / 8) * 8;
  const json = JSON.parse(
    new TextDecoder().decode(new Uint8Array(buffer, head, jsonLength)),
  ) as unknown;
  const view = (r: {o: number; n: number; k: Kind}): View =>
    new VIEWS[r.k](buffer, bin + r.o, r.n);
  const known: unknown[] = [];
  const decode = (value: unknown): unknown => {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map(decode);
    const tagged = value as Tagged;
    switch (tagged.$) {
      case undefined: {
        const out: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(value)) out[k] = decode(v);
        return out;
      }
      case 'ta':
        return view(tagged as unknown as {o: number; n: number; k: Kind});
      case 'geo': {
        const g = new THREE.BufferGeometry();
        const attributes = tagged['attributes'] as Record<
          string,
          {a: {o: number; n: number; k: Kind}; s: number; n: boolean}
        >;
        for (const [name, a] of Object.entries(attributes)) {
          g.setAttribute(
            name,
            new THREE.BufferAttribute(
              view(a.a) as unknown as THREE.TypedArray,
              a.s,
              a.n,
            ),
          );
        }
        if (tagged['index']) {
          g.setIndex(
            new THREE.BufferAttribute(
              view(
                tagged['index'] as {o: number; n: number; k: Kind},
              ) as unknown as THREE.TypedArray,
              1,
            ),
          );
        }
        known[tagged['i'] as number] = g;
        g.groups = tagged['groups'] as typeof g.groups;
        g.userData = decode(tagged['userData']) as typeof g.userData;
        const box = tagged['box'] as [number[], number[]] | null;
        if (box) {
          g.boundingBox = new THREE.Box3(
            new THREE.Vector3(...(box[0] as [number, number, number])),
            new THREE.Vector3(...(box[1] as [number, number, number])),
          );
        }
        const sphere = tagged['sphere'] as [number[], number] | null;
        if (sphere) {
          g.boundingSphere = new THREE.Sphere(
            new THREE.Vector3(...(sphere[0] as [number, number, number])),
            sphere[1],
          );
        }
        return g;
      }
      case 'ref':
        return known[tagged['i'] as number];
      case 'm4':
        return new THREE.Matrix4().fromArray(tagged['e'] as number[]);
      case 'v3':
        return new THREE.Vector3().fromArray(tagged['v'] as number[]);
      case 'map':
        return new Map(
          (tagged['e'] as [unknown, unknown][]).map(([k, v]) => [
            decode(k),
            decode(v),
          ]),
        );
      case 'tex': {
        const t = new THREE.DataTexture(
          view(tagged['d'] as {o: number; n: number; k: Kind}) as never,
          tagged['w'] as number,
          tagged['h'] as number,
          tagged['f'] as THREE.PixelFormat,
          tagged['ty'] as THREE.TextureDataType,
        );
        Object.assign(t, tagged['p']);
        t.mipmaps = (
          tagged['mm'] as {
            d: {o: number; n: number; k: Kind};
            w: number;
            h: number;
          }[]
        ).map(m => ({data: view(m.d) as never, width: m.w, height: m.h}));
        t.needsUpdate = true;
        known[tagged['i'] as number] = t;
        return t;
      }
      default:
        throw new Error(`pack: unknown tag ${String(tagged.$)}`);
    }
  };
  return decode(json);
}
