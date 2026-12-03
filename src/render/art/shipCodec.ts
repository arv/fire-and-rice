/**
 * The form the art travels in (docs/rebuild/art.md, "Start-up, and the pack"):
 * the pack's numbers rewritten so that they compress, then zstd. A pack is
 * 164 MB and compresses to a quarter of that as it stands; rewritten, to a
 * twentieth.
 *
 * Two rewrites, each of one array of the pack and each leaving it the same
 * length:
 *
 * - `bytes`: the array's bytes gathered into lanes (every vertex's first byte,
 *   then every vertex's second), each lane as the steps between neighbours.
 *   Nothing is lost.
 * - `fixed`, for the floats that are nearly all noise: positions, normals,
 *   colours, the art's UVs and the baked bones. Each is rounded to a whole
 *   number of `step`s (an eighth of a millimetre, a sixteenth of a texel, far
 *   finer than the eye), then written as the step from the value `period`
 *   floats before it (the same axis of the vertex before; the same bone a
 *   frame before), in lanes as above.
 *
 * A packed file is: magic, the header's length, the header (JSON: the size
 * unpacked, and the rewrites), and one zstd frame. This file knows nothing of
 * zstd: node compresses it when a build is made (tools/art/shipArt.mjs), and a
 * worker decompresses it in the browser (artWorker.ts).
 */
import {PACK_MAGIC} from './pack.ts';

/** Bumped when the form changes. */
export const SHIP_MAGIC = 0x315a5253; // "SRZ1"

/** `[offset, bytes, stride]` for the lanes; `[offset, bytes, period, step]`
 * for the rounded floats. Offsets are from the start of the unpacked file. */
export type Rewrite =
  | [number, number, number]
  | [number, number, number, number];

export interface ShipHeader {
  size: number;
  rewrites: Rewrite[];
}

/** Steps for what is rounded, in the art's units (metres, and the texture's
 * own width for the UVs). */
const POSITION_STEP = 2 ** -13;
const UV_STEP = 2 ** -14;
const BONE_STEP = 2 ** -14;
const NORMAL_STEP = 2 ** -12;
const COLOUR_STEP = 2 ** -16;
/** A small thing is rounded finer: no step is more than this share of the
 * array's largest number. */
const FINEST = 2 ** -16;

interface Stored {
  o: number;
  n: number;
  k: string;
}

const WIDTHS: Record<string, number> = {
  Float32Array: 4,
  Uint32Array: 4,
  Int32Array: 4,
  Uint16Array: 2,
  Int16Array: 2,
  Uint8Array: 1,
  Int8Array: 1,
  Uint8ClampedArray: 1,
};

function floats(pack: Uint8Array, offset: number, bytes: number): Float32Array {
  return new Float32Array(pack.buffer, pack.byteOffset + offset, bytes / 4);
}

/** The rounding of one array, or null where it cannot be rounded. */
function fixedStep(values: Float32Array, wanted: number): number | null {
  let top = 0;
  for (const v of values) {
    if (!Number.isFinite(v)) return null;
    top = Math.max(top, Math.abs(v));
  }
  if (top === 0) return null;
  const step = Math.min(wanted, 2 ** Math.ceil(Math.log2(top)) * FINEST);
  return top / step < 2 ** 28 ? step : null;
}

/** The rewrites for a pack (pack.ts): which of its arrays, and how. */
export function planPack(pack: Uint8Array): Rewrite[] {
  const dv = new DataView(pack.buffer, pack.byteOffset, pack.byteLength);
  if (dv.getUint32(0, true) !== PACK_MAGIC) throw new Error('not a pack');
  const jsonLength = dv.getUint32(8, true);
  const bin = 16 + Math.ceil(jsonLength / 8) * 8;
  const tree = JSON.parse(
    new TextDecoder().decode(pack.subarray(16, 16 + jsonLength)),
  ) as unknown;
  const rewrites: Rewrite[] = [];
  const lanes = (a: Stored, items: number): void => {
    const width = WIDTHS[a.k]!;
    const bytes = a.n * width;
    if (bytes > 0) rewrites.push([bin + a.o, bytes, width * items]);
  };
  const rounded = (a: Stored, period: number, wanted: number): void => {
    const step =
      a.k === 'Float32Array'
        ? fixedStep(floats(pack, bin + a.o, a.n * 4), wanted)
        : null;
    if (step === null) lanes(a, period);
    else rewrites.push([bin + a.o, a.n * 4, period, step]);
  };
  const walk = (value: unknown): void => {
    if (value === null || typeof value !== 'object') return;
    const v = value as Record<string, unknown>;
    if (v['$'] === 'geo') {
      const attributes = v['attributes'] as Record<
        string,
        {a: Stored; s: number}
      >;
      for (const [name, {a, s}] of Object.entries(attributes)) {
        if (name === 'position') rounded(a, s, POSITION_STEP);
        else if (name === 'normal') rounded(a, s, NORMAL_STEP);
        else if (name === 'color') rounded(a, s, COLOUR_STEP);
        else if (name === 'aUv') rounded(a, s, UV_STEP);
        else lanes(a, s);
      }
      if (v['index']) lanes(v['index'] as Stored, 1);
      walk(v['userData']);
    } else if (v['$'] === 'tex') {
      const data = v['d'] as Stored;
      // A baked pose a row: the same texel a row up is the frame before.
      rounded(data, (v['w'] as number) * 4, BONE_STEP);
    } else if (v['$'] === 'ta') {
      lanes(v as unknown as Stored, 1);
    } else {
      for (const child of Object.values(v)) walk(child);
    }
  };
  walk(tree);
  return rewrites;
}

function gather(
  from: Uint8Array,
  to: Uint8Array,
  bytes: number,
  stride: number,
): void {
  const count = Math.floor(bytes / stride);
  let at = 0;
  for (let lane = 0; lane < stride; lane++) {
    let before = 0;
    for (let i = 0, j = lane; i < count; i++, j += stride) {
      const v = from[j]!;
      to[at++] = v - before;
      before = v;
    }
  }
  to.set(from.subarray(at, bytes), at);
}

function scatter(
  from: Uint8Array,
  to: Uint8Array,
  bytes: number,
  stride: number,
): void {
  const count = Math.floor(bytes / stride);
  let at = 0;
  for (let lane = 0; lane < stride; lane++) {
    let value = 0;
    for (let i = 0, j = lane; i < count; i++, j += stride) {
      value = (value + from[at++]!) & 255;
      to[j] = value;
    }
  }
  to.set(from.subarray(at, bytes), at);
}

/** Rewrites `data` in place, ready to compress. */
export function rewrite(data: Uint8Array, rewrites: Rewrite[]): void {
  let scratch = new Uint8Array(0);
  for (const r of rewrites) {
    const [offset, bytes] = r;
    if (scratch.length < bytes) scratch = new Uint8Array(bytes);
    const part = data.subarray(offset, offset + bytes);
    if (r.length === 3) {
      gather(part, scratch, bytes, r[2]);
    } else {
      const [, , period, step] = r;
      const values = floats(data, offset, bytes);
      const steps = new Uint32Array(values.length);
      const whole = new Int32Array(values.length);
      for (let i = 0; i < values.length; i++) {
        whole[i] = Math.round(values[i]! / step);
        const d = (whole[i]! - (i >= period ? whole[i - period]! : 0)) | 0;
        // Zigzag, so that a small step either way is a small number.
        steps[i] = (d << 1) ^ (d >> 31);
      }
      gather(new Uint8Array(steps.buffer), scratch, bytes, 4);
    }
    part.set(scratch.subarray(0, bytes));
  }
}

/** The rounded floats back from their four lanes, in one pass: this is most
 * of the work of unpacking. */
function unround(
  from: Uint8Array,
  values: Float32Array,
  period: number,
  step: number,
): void {
  const n = values.length;
  const whole = new Int32Array(n);
  let a = 0;
  let b = 0;
  let c = 0;
  let d = 0;
  for (let i = 0; i < n; i++) {
    a = (a + from[i]!) & 255;
    whole[i] = a;
  }
  for (let i = 0; i < n; i++) {
    b = (b + from[n + i]!) & 255;
    whole[i]! |= b << 8;
  }
  for (let i = 0; i < n; i++) {
    c = (c + from[2 * n + i]!) & 255;
    whole[i]! |= c << 16;
  }
  for (let i = 0; i < n; i++) {
    d = (d + from[3 * n + i]!) & 255;
    const z = whole[i]! | (d << 24);
    const w = ((z >>> 1) ^ -(z & 1)) + (i >= period ? whole[i - period]! : 0);
    whole[i] = w;
    values[i] = w * step;
  }
}

/** Undoes `rewrite`, in place. */
export function restore(data: Uint8Array, rewrites: Rewrite[]): void {
  let scratch = new Uint8Array(0);
  for (const r of rewrites) {
    const [offset, bytes] = r;
    if (scratch.length < bytes) scratch = new Uint8Array(bytes);
    const part = data.subarray(offset, offset + bytes);
    scratch.set(part);
    if (r.length === 3) scatter(scratch, part, bytes, r[2]);
    else unround(scratch, floats(data, offset, bytes), r[2], r[3]);
  }
}

/** A packed file's bytes, from its header and compressed frame. */
export function frame(header: ShipHeader, compressed: Uint8Array): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(8 + json.length + compressed.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, SHIP_MAGIC, true);
  dv.setUint32(4, json.length, true);
  out.set(json, 8);
  out.set(compressed, 8 + json.length);
  return out;
}

/** The two parts of a packed file. */
export function unframe(file: Uint8Array): {
  header: ShipHeader;
  compressed: Uint8Array;
} {
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (file.byteLength < 8 || dv.getUint32(0, true) !== SHIP_MAGIC) {
    throw new Error('not packed art');
  }
  const length = dv.getUint32(4, true);
  return {
    header: JSON.parse(
      new TextDecoder().decode(file.subarray(8, 8 + length)),
    ) as ShipHeader,
    compressed: file.subarray(8 + length),
  };
}

/** The atlas small, for a first picture while the whole of it is on its way:
 * each layer of `size` pixels square, RGBA, shrunk `times` to a side. */
export function smallAtlas(
  pixels: Uint8Array,
  size: number,
  times: number,
): Uint8Array {
  const small = size / times;
  const layers = pixels.length / (size * size * 4);
  const out = new Uint8Array(layers * small * small * 4);
  const sum = [0, 0, 0, 0];
  let to = 0;
  for (let layer = 0; layer < layers; layer++) {
    const base = layer * size * size * 4;
    for (let y = 0; y < small; y++) {
      for (let x = 0; x < small; x++) {
        sum.fill(0);
        for (let v = 0; v < times; v++) {
          let at = base + ((y * times + v) * size + x * times) * 4;
          for (let u = 0; u < times; u++) {
            for (let c = 0; c < 4; c++) sum[c]! += pixels[at++]!;
          }
        }
        for (let c = 0; c < 4; c++) out[to++] = sum[c]! / (times * times) + 0.5;
      }
    }
  }
  return out;
}
