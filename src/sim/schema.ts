/**
 * One description of a value, from which cloning, hashing, saving and
 * loading are all derived. World state is declared with these (world.ts and
 * each system's slices), so a field cannot be in the save and missing from
 * the hash: there is nowhere to forget it. worldType.ts composes the whole
 * world; schema.test.ts holds the three together.
 *
 * Everything here is a factory returning a `Type<T>`, and `Infer<>` turns a
 * description back into its TypeScript type, so the state's shape is written
 * once.
 *
 * Two rules keep a save faithful: numbers are finite (JSON has no NaN or
 * Infinity — use -1 for "none"), and a record has exactly the fields it
 * declares (no optional properties; -1, 0 or an empty list say "absent").
 */
import {
  bytesFromBase64,
  bytesToBase64,
  float32FromBase64,
  float32ToBase64,
} from '../shared/base64.ts';

/** A 32-bit FNV-1a running digest. Not cryptographic: it compares worlds. */
export class Hasher {
  #h = 0x811c9dc5;
  #scratch = new DataView(new ArrayBuffer(8));

  byte(b: number): void {
    this.#h = Math.imul(this.#h ^ (b & 0xff), 0x01000193);
  }

  int32(v: number): void {
    this.byte(v);
    this.byte(v >>> 8);
    this.byte(v >>> 16);
    this.byte(v >>> 24);
  }

  /** The exact float64 bits: a world that differs in the last ulp differs. */
  num(v: number): void {
    // -0 and 0 are one number to JSON, so a save cannot keep them apart.
    this.cell(v === 0 ? 0 : v);
  }

  /** A float grid's cell. A grid is saved as its bytes, which do keep -0
   * apart from 0, so here the hash keeps them apart too. */
  cell(v: number): void {
    this.#scratch.setFloat64(0, v, true);
    this.int32(this.#scratch.getInt32(0, true));
    this.int32(this.#scratch.getInt32(4, true));
  }

  bytes(a: Uint8Array): void {
    this.int32(a.length);
    for (let i = 0; i < a.length; i++) this.byte(a[i]!);
  }

  text(s: string): void {
    this.int32(s.length);
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      this.byte(c);
      this.byte(c >>> 8);
    }
  }

  digest(): number {
    return this.#h >>> 0;
  }
}

/** A value that did not have the described shape. */
export class SchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SchemaError';
  }
}

export interface Type<T> {
  /** The shape in words. Equal signatures read each other's saves. */
  readonly sig: string;
  clone(v: T): T;
  hash(h: Hasher, v: T): void;
  /** To a JSON-safe value. */
  encode(v: T): unknown;
  /** From a JSON value; throws SchemaError on anything that is not a T. */
  decode(raw: unknown): T;
}

export type Infer<X> = X extends Type<infer T> ? T : never;

function expect(ok: boolean, what: string): asserts ok {
  if (!ok) throw new SchemaError(`expected ${what}`);
}

/** A grid's base64 text through `read`. The codec fails in its own words
 * (base64.ts); here that is one more value of the wrong shape. */
function fromBase64<T>(
  raw: unknown,
  what: string,
  read: (text: string) => T,
): T {
  expect(typeof raw === 'string', what);
  try {
    return read(raw);
  } catch {
    throw new SchemaError(`expected ${what}`);
  }
}

function primitive<T extends number | boolean | string>(
  sig: string,
  hash: (h: Hasher, v: T) => void,
  check: (raw: unknown) => boolean,
): Type<T> {
  return {
    sig,
    clone: v => v,
    hash,
    encode: v => v,
    decode(raw) {
      expect(check(raw), sig);
      return raw as T;
    },
  };
}

/** Any finite float64. */
export function num(): Type<number> {
  return primitive(
    'num',
    (h, v) => h.num(v),
    raw => Number.isFinite(raw),
  );
}

/** A safe integer, optionally bounded (the bounds screen untrusted input). */
export function int(
  min: number = Number.MIN_SAFE_INTEGER,
  max: number = Number.MAX_SAFE_INTEGER,
): Type<number> {
  return primitive(
    'int',
    (h, v) => h.num(v),
    raw =>
      Number.isSafeInteger(raw) &&
      (raw as number) >= min &&
      (raw as number) <= max,
  );
}

/** One of an enum's values. Pass them listed: Object.values on an enum
 * namespace would defeat inlining (shared/enum.ts). */
export function oneOf<const V extends number>(values: readonly V[]): Type<V> {
  const set = new Set<unknown>(values);
  // The values are part of the shape: a renumbered enum must not read an
  // old save as something else.
  return primitive<V>(
    `int(${[...values].sort((a, b) => a - b).join('|')})`,
    (h, v) => h.num(v),
    raw => set.has(raw),
  );
}

export function bool(): Type<boolean> {
  return primitive(
    'bool',
    (h, v) => h.byte(v ? 1 : 0),
    raw => typeof raw === 'boolean',
  );
}

export function str(maxLength = Number.MAX_SAFE_INTEGER): Type<string> {
  return primitive(
    'str',
    (h, v) => h.text(v),
    raw => typeof raw === 'string' && raw.length <= maxLength,
  );
}

export function u8Array(): Type<Uint8Array> {
  return {
    sig: 'u8[]',
    clone: v => v.slice(),
    hash: (h, v) => h.bytes(v),
    encode: v => bytesToBase64(v),
    decode: raw => fromBase64(raw, 'base64 bytes', bytesFromBase64),
  };
}

export function i32Array(): Type<Int32Array> {
  return {
    sig: 'i32[]',
    clone: v => v.slice(),
    hash(h, v) {
      h.int32(v.length);
      for (let i = 0; i < v.length; i++) h.int32(v[i]!);
    },
    encode(v) {
      const bytes = new Uint8Array(v.length * 4);
      const view = new DataView(bytes.buffer);
      for (let i = 0; i < v.length; i++) view.setInt32(i * 4, v[i]!, true);
      return bytesToBase64(bytes);
    },
    decode(raw) {
      const bytes = fromBase64(raw, 'base64 int32s', bytesFromBase64);
      expect(bytes.length % 4 === 0, 'whole int32s');
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
      const out = new Int32Array(bytes.length / 4);
      for (let i = 0; i < out.length; i++) out[i] = view.getInt32(i * 4, true);
      return out;
    },
  };
}

export function f32Array(): Type<Float32Array> {
  return {
    sig: 'f32[]',
    clone: v => v.slice(),
    hash(h, v) {
      h.int32(v.length);
      for (let i = 0; i < v.length; i++) h.cell(v[i]!);
    },
    encode: v => float32ToBase64(v),
    decode: raw => fromBase64(raw, 'base64 floats', float32FromBase64),
  };
}

export function list<T>(
  item: Type<T>,
  maxLength = Number.MAX_SAFE_INTEGER,
): Type<T[]> {
  return {
    sig: `${item.sig}[]`,
    clone: v => v.map(x => item.clone(x)),
    hash(h, v) {
      h.int32(v.length);
      for (const x of v) item.hash(h, x);
    },
    encode: v => v.map(x => item.encode(x)),
    decode(raw) {
      expect(Array.isArray(raw) && raw.length <= maxLength, 'a list');
      return (raw as unknown[]).map(x => item.decode(x));
    },
  };
}

/**
 * A Map keyed by an integer. Insertion order is part of the value: systems
 * iterate these, so two worlds that differ only in order tick differently.
 * It is cloned, saved and hashed in that order.
 */
export function dict<T>(item: Type<T>): Type<Map<number, T>> {
  return {
    sig: `map<${item.sig}>`,
    clone(v) {
      const out = new Map<number, T>();
      for (const [k, x] of v) out.set(k, item.clone(x));
      return out;
    },
    hash(h, v) {
      h.int32(v.size);
      for (const [k, x] of v) {
        h.num(k);
        item.hash(h, x);
      }
    },
    encode: v => [...v].map(([k, x]) => [k, item.encode(x)]),
    decode(raw) {
      expect(Array.isArray(raw), 'map entries');
      const out = new Map<number, T>();
      for (const entry of raw as unknown[]) {
        expect(Array.isArray(entry) && entry.length === 2, 'a map entry');
        const [k, x] = entry as [unknown, unknown];
        expect(Number.isSafeInteger(k), 'an integer key');
        out.set(k as number, item.decode(x));
      }
      return out;
    },
  };
}

/** A shape with a further rule, checked when decoding untrusted data.
 * `check` returns what is wrong, or null. */
export function refine<T>(
  type: Type<T>,
  check: (v: T) => string | null,
): Type<T> {
  return {
    sig: type.sig,
    clone: v => type.clone(v),
    hash: (h, v) => type.hash(h, v),
    encode: v => type.encode(v),
    decode(raw) {
      const v = type.decode(raw);
      const problem = check(v);
      if (problem !== null) throw new SchemaError(problem);
      return v;
    },
  };
}

/**
 * A field added after saves were in players' hands: a record without it reads
 * as `fallback`, and it is left out of the signature that refuses saves of
 * another shape. It is cloned, saved and hashed like any other.
 */
export function added<T>(type: Type<T>, fallback: T): Type<T> {
  return {
    ...type,
    sig: '',
    decode: raw => (raw === undefined ? fallback : type.decode(raw)),
  };
}

type Shape = Record<string, Type<unknown>>;
type RecordOf<S extends Shape> = {[K in keyof S]: Infer<S[K]>} & {};

export interface RecordType<S extends Shape> extends Type<RecordOf<S>> {
  readonly fields: S;
}

/**
 * An object with exactly these fields. Declaration order is the clone, save
 * and hash order. Decoding ignores properties it does not know, which is
 * what lets the command sanitizer reuse these (commands.ts).
 */
export function record<S extends Shape>(fields: S): RecordType<S> {
  const entries = Object.entries(fields);
  const sig = `{${entries
    .filter(([, t]) => t.sig !== '')
    .map(([k, t]) => `${k}:${t.sig}`)
    .join(',')}}`;
  type R = Record<string, unknown>;
  const walk = (each: (key: string, type: Type<unknown>) => unknown): R => {
    const out: R = {};
    for (const [key, type] of entries) out[key] = each(key, type);
    return out;
  };
  const type: Type<R> = {
    sig,
    clone: v => walk((k, t) => t.clone(v[k])),
    hash(h, v) {
      for (const [k, t] of entries) t.hash(h, v[k]);
    },
    encode: v => walk((k, t) => t.encode(v[k])),
    decode(raw) {
      expect(typeof raw === 'object' && raw !== null, 'an object');
      return walk((k, t) => {
        try {
          return t.decode((raw as R)[k]);
        } catch (err) {
          // Name the path: "expected int" alone is no help in a world.
          if (err instanceof SchemaError) {
            throw new SchemaError(`${k}: ${err.message}`);
          }
          throw err;
        }
      });
    },
  };
  return Object.assign(type as unknown as Type<RecordOf<S>>, {fields});
}

/**
 * Counts per integer id (goods, mostly). An absent key is zero; helpers in
 * defs/goods.ts delete a key that reaches zero, so equal amounts hash equal.
 */
export function counts<K extends number>(): Type<Partial<Record<K, number>>> {
  type C = Partial<Record<number, number>>;
  const type: Type<C> = {
    sig: 'counts',
    clone: v => ({...v}),
    hash(h, v) {
      // Integer keys enumerate in ascending order whatever order they were
      // written in, so this needs no sort.
      const keys = Object.keys(v);
      h.int32(keys.length);
      for (const k of keys) {
        h.num(Number(k));
        h.num(v[Number(k)]!);
      }
    },
    encode: v => ({...v}),
    decode(raw) {
      expect(typeof raw === 'object' && raw !== null, 'counts');
      const out: C = {};
      for (const [k, n] of Object.entries(raw as Record<string, unknown>)) {
        expect(/^\d+$/.test(k) && Number.isFinite(n), 'a count');
        out[Number(k)] = n as number;
      }
      return out;
    },
  };
  return type as Type<Partial<Record<K, number>>>;
}
