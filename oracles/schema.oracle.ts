import {
  differs,
  oracleProperty,
  pass,
  violation,
  type GeneratedHistories,
  type Observation,
  type Verdict,
} from '@tanstack/oracles';
/**
 * This oracle owns what the schema's field types promise about a value:
 * that a save loads back as its clone, that a clone shares nothing, and that
 * the hash tells apart exactly what a save tells apart. It is checked on what
 * `clone`, `hash`, `encode` and `decode` return. It owns `src/sim/schema.ts`.
 *
 * ```ts
 * decode(JSON.parse(JSON.stringify(encode(v)))) // → equal to clone(v), exactly
 * clone(v)                                      // → equal to v, sharing nothing with it
 * hash(a) === hash(b)                           // → exactly when a and b save to the same text
 * hash({1: 2, 7: 1}) === hash({7: 1, 1: 2})     // → true: equal piles hash equal
 * decode(damaged)                               // → a value, or SchemaError naming the field
 * ```
 *
 * The obvious copy of a world is `JSON.parse(JSON.stringify(world))`, and it
 * is wrong here: a Map comes back as an object with no order, a tile grid as
 * a plain object of digits, and a pile of goods keeps whatever order its
 * keys were written in. The schema exists so that one description of a
 * field answers all four questions, and a field cannot be saved and left out
 * of the hash. What can still go wrong is one answer drifting from the
 * others for one kind of field: a grid whose hash folds two values its save
 * keeps apart, a clone that hands back the original's array, a loader that
 * fails in its own words.
 *
 * Three parts carry the laws. The *shape* is a field type built from the
 * factories: a number, a grid, a list of something, a Map, a pile, a record.
 * The *value* is one thing of that shape. The *pair* is that value beside a
 * second of the same shape, equal to it or differing in one place.
 *
 * Round trip. For every shape and every value of it with finite numbers,
 * saving and loading gives a value equal to the value itself, as its clone
 * is, and saving that again gives the same text. "Two rules keep a save
 * faithful: numbers are finite [...] and a record has exactly the fields it
 * declares" (schema.ts); "a loaded world ticks like the original"
 * (docs/rebuild/contracts.md). A Map's order is part of the value.
 *
 * Clone shares nothing. For every value, the clone equals it, no array, Map,
 * grid or object is in both, and changing every part of the clone leaves the
 * original and its hash as they were. "A deep copy of the world, sharing
 * nothing with the original" (clone.ts).
 *
 * The hash follows the save. For every pair, the hashes are equal exactly
 * when the two save texts are equal, and both are equal exactly when the
 * values are. "A field cannot be in the save and missing from the hash"
 * (schema.ts). A caller sees a break as two worlds that hash alike and play
 * differently, or the reverse.
 *
 * Equal piles hash equal. For every two piles of goods holding the same
 * whole, positive amount of every good, the hashes and the save texts are
 * equal whatever order the piles were filled in. "An absent key is zero
 * [...] so equal amounts hash equal" (schema.ts).
 *
 * Load answers with a value or a SchemaError. For every save with one part
 * replaced by other JSON, `decode` returns a value or throws `SchemaError`,
 * and the error names every record field on the way to the replaced part.
 * "Throws SchemaError on anything that is not a T"; "Name the path:
 * 'expected int' alone is no help in a world" (schema.ts).
 *
 * No throw on valid values. For every value in the domain, `clone`, `hash`,
 * `encode` and the load of its own save return.
 *
 * A refined type is its base type with a rule on load. For every base shape,
 * value and rule, `refine` clones, hashes and saves as the base type does,
 * and loading a save returns the value when the rule accepts it and throws
 * `SchemaError` with the rule's own words when it does not, under the field's
 * name inside a record. "A shape with a further rule, checked when decoding
 * untrusted data. `check` returns what is wrong, or null" (schema.ts).
 * Decision by Erik Arvidsson (GitHub arv), 2026-12-04: the rule's words are
 * the error's message, and nothing but load consults the rule; a refined
 * type keeps its base type's `sig`, so a save from before the rule still
 * loads ("Equal signatures read each other's saves"); and an error the rule
 * itself throws is the rule's mistake, not a bad save, so it comes out as
 * thrown, with no field's name before it.
 *
 * The model never runs the schema. It reads the shape and a list of drawn
 * numbers and writes the value down as plain data: a pile as its amounts by
 * good, a Map as its entries in order, a grid as its numbers. The driver
 * builds the real value from that description, calls the four operations,
 * and describes what comes back in the same plain form, so the check
 * compares description with description. Two values are equal when their
 * descriptions are. The damage is applied to the text `encode` wrote, by
 * walking it; which record fields the walk passed is recorded as an input.
 *
 * Limits. A minus zero in a number field is left out: a clone keeps it and a
 * save cannot. A float grid keeps that a cell is not a number, but not which
 * NaN it is: every NaN is one value here, and its exact bits are the
 * engine's business (decision by Erik Arvidsson, 2026-12-04). What `decode`
 * accepts beyond what `encode` writes is not
 * judged: a zero, negative or fractional amount in a pile, a key written
 * twice, stray bytes after a float grid. Piles are filled with goods ids
 * below 41, so ids from 4,294,967,295 up, which no longer list in ascending
 * order, are not reached. The `sig` of the other types and the fallback
 * `added` gives a record without the field are outside these laws.
 */
import fc from 'fast-check';
import {
  Hasher,
  added,
  bool,
  counts,
  dict,
  f32Array,
  i32Array,
  int,
  list,
  num,
  refine,
  oneOf,
  record,
  str,
  u8Array,
  type Type,
} from '../src/sim/schema.ts';

// ---------------------------------------------------------------------------
// Histories: a shape, the numbers its values are drawn from, where the
// pair's second value differs, and one replacement in the saved text.
// ---------------------------------------------------------------------------

type Shape =
  | {k: 'num'}
  | {k: 'int'; bounded: boolean; min: number; span: number}
  | {k: 'oneOf'; values: number[]}
  | {k: 'bool'}
  /** `cap` is the longest it may be, or -1 for any length. */
  | {k: 'str'; cap: number}
  | {k: 'u8'}
  | {k: 'i32'}
  | {k: 'f32'}
  | {k: 'counts'}
  | {k: 'list'; of: Shape; cap: number}
  | {k: 'dict'; of: Shape}
  | {k: 'record'; fields: {of: Shape; added: boolean}[]};

type Json = null | boolean | number | string | Json[] | {[key: string]: Json};

interface History {
  shape: Shape;
  /** At least one; read in order and reused, shifted, when they run out. */
  draws: number[];
  /** The draw that the pair's second value reads differently, or null for an
   * equal pair. */
  tweak: {at: number; to: number} | null;
  /** Steps down into the saved text, and what is put there. */
  damage: {path: number[]; junk: Json};
}

const draw = fc.integer({min: 0, max: 0xffffffff});

const shapeArb: fc.Arbitrary<Shape> = fc.letrec<{shape: Shape}>(tie => ({
  shape: fc.oneof(
    {maxDepth: 3, depthIdentifier: 'shape'},
    fc.record({k: fc.constant('num')}),
    fc.record({
      k: fc.constant('int'),
      bounded: fc.boolean(),
      min: fc.integer({min: -1000, max: 0}),
      span: fc.integer({min: 0, max: 1000}),
    }),
    fc.record({
      k: fc.constant('oneOf'),
      values: fc.uniqueArray(fc.integer({min: -5, max: 300}), {
        minLength: 1,
        maxLength: 5,
      }),
    }),
    fc.record({k: fc.constant('bool')}),
    fc.record({k: fc.constant('str'), cap: fc.integer({min: -1, max: 4})}),
    fc.record({k: fc.constant('u8')}),
    fc.record({k: fc.constant('i32')}),
    fc.record({k: fc.constant('f32')}),
    fc.record({k: fc.constant('counts')}),
    fc.record({
      k: fc.constant('list'),
      of: tie('shape'),
      cap: fc.integer({min: -1, max: 3}),
    }),
    fc.record({k: fc.constant('dict'), of: tie('shape')}),
    fc.record({
      k: fc.constant('record'),
      fields: fc.array(fc.record({of: tie('shape'), added: fc.boolean()}), {
        minLength: 1,
        maxLength: 4,
      }),
    }),
  ) as fc.Arbitrary<Shape>,
})).shape;

const junkArb: fc.Arbitrary<Json> = fc.oneof(
  fc.constant(null),
  fc.boolean(),
  fc.integer(),
  fc.double({noNaN: true, noDefaultInfinity: true}),
  fc.string({maxLength: 6}),
  fc.array(fc.integer(), {maxLength: 3}),
  fc.dictionary(fc.string({maxLength: 3}), fc.integer(), {maxKeys: 2}),
);

const historyArb: fc.Arbitrary<History> = fc.record({
  shape: shapeArb,
  draws: fc.array(draw, {minLength: 1, maxLength: 24}),
  tweak: fc.option(fc.record({at: fc.nat(63), to: draw}), {nil: null}),
  damage: fc.record({
    path: fc.array(fc.nat(7), {maxLength: 6}),
    junk: junkArb,
  }),
});

// ---------------------------------------------------------------------------
// The model: a value written down as plain data, from the shape and the
// draws alone. Nothing here calls the schema.
// ---------------------------------------------------------------------------

/**
 * A value as plain data. A number or grid cell that is NaN is the text
 * 'NaN'; a grid is `{t, items}`; a Map is `{t: 'dict', entries}` in its
 * order; a pile is `{t: 'counts', amounts}` by ascending good, because a
 * pile is its amounts and nothing else; a record is `{t: 'record', fields}`.
 */
type Plain = number | string | boolean | Plain[] | {[key: string]: Plain};

interface Plan {
  shape: Shape;
  a: Plain;
  b: Plain;
  /** Where filling a pile starts; the refilled pile starts one further on. */
  turn: number;
  damage: History['damage'];
}

const NUMS = [
  0, 1, -1, 0.5, 0.1, 1e21, 5e-324, 9007199254740991, -2147483648, 4294967296,
  1e-7, 1.7976931348623157e308,
];
const INTS = [
  0, 1, -1, 255, 256, 2147483648, -2147483648, 4294967296, 9007199254740991,
  -9007199254740991,
];
const FLOATS = [
  0,
  -0,
  NaN,
  Infinity,
  -Infinity,
  1.5,
  -1.5,
  3.4028234663852886e38,
];
// Half a character that takes two units is in here, alone and paired.
const UNITS = [
  'a',
  'é',
  '\u0000',
  '"',
  '\\',
  '\ud83d',
  '\ude00',
  '\ud800',
  '_',
];

/** The draws in order; past the end they come round again, shifted. */
function reader(draws: readonly number[]): () => number {
  let i = 0;
  return () => {
    const lap = Math.floor(i / draws.length);
    const d = (draws[i % draws.length]! + lap * 0x9e3779b1) >>> 0;
    i++;
    return d;
  };
}

function anInt(d: number): number {
  const pick = d % 16;
  return pick < INTS.length ? INTS[pick]! : (d >>> 4) - 2 ** 27;
}

function plainOf(shape: Shape, next: () => number): Plain {
  switch (shape.k) {
    case 'num': {
      const d = next();
      const pick = d % 16;
      // Schema rule one: numbers are finite. No minus zero: see the limits.
      return pick < NUMS.length ? NUMS[pick]! : ((d >>> 4) - 2 ** 27) / 64;
    }
    case 'int':
      return shape.bounded
        ? shape.min + (next() % (shape.span + 1))
        : anInt(next());
    case 'oneOf':
      return shape.values[next() % shape.values.length]!;
    case 'bool':
      return (next() & 1) === 1;
    case 'str': {
      let text = '';
      // Up to the cap and no further: a text at its cap is still a value.
      for (let n = upTo(next(), shape.cap, 4); n > 0; n--) {
        const d = next();
        const pick = d % 16;
        text +=
          pick < UNITS.length
            ? UNITS[pick]!
            : String.fromCharCode((d >>> 8) & 0xffff);
      }
      return text;
    }
    case 'u8':
      return {t: 'u8', items: several(next, 5, d => d & 0xff)};
    case 'i32':
      return {t: 'i32', items: several(next, 5, d => d | 0)};
    case 'f32':
      return {
        t: 'f32',
        items: several(next, 5, d => {
          const pick = d % 16;
          const cell =
            pick < FLOATS.length
              ? FLOATS[pick]!
              : Math.fround(((d >>> 4) - 2 ** 27) / 1024);
          return Number.isNaN(cell) ? 'NaN' : cell;
        }),
      };
    case 'counts': {
      // A pile as the goods helpers leave it: whole, positive amounts.
      const amounts = new Map<number, number>();
      for (let n = next() % 4; n > 0; n--) {
        amounts.set(next() % 41, 1 + (next() % 1000));
      }
      return {
        t: 'counts',
        amounts: [...amounts].sort((x, y) => x[0] - y[0]),
      };
    }
    case 'list':
      return Array.from({length: upTo(next(), shape.cap, 3)}, () =>
        plainOf(shape.of, next),
      );
    case 'dict': {
      // "Insertion order is part of the value": entries stay as drawn.
      const entries = new Map<number, Plain>();
      for (let n = next() % 4; n > 0; n--) {
        const key = anInt(next());
        const value = plainOf(shape.of, next);
        if (!entries.has(key)) entries.set(key, value);
      }
      return {t: 'dict', entries: [...entries].map(([k, v]) => [k, v])};
    }
    case 'record': {
      const fields: {[key: string]: Plain} = {};
      shape.fields.forEach((field, i) => {
        fields[`f${i}`] = plainOf(field.of, next);
      });
      return {t: 'record', fields};
    }
  }
}

/** A length from nothing up to the cap, or up to `free` where there is none. */
function upTo(d: number, cap: number, free: number): number {
  return d % ((cap < 0 ? free : cap) + 1);
}

function several<T>(
  next: () => number,
  below: number,
  each: (d: number) => T,
): T[] {
  const out: T[] = [];
  for (let n = next() % below; n > 0; n--) out.push(each(next()));
  return out;
}

/** Two descriptions are the same value. Minus zero in a grid is not zero. */
function samePlain(a: Plain, b: Plain): boolean {
  if (typeof a === 'number' || typeof b === 'number') return Object.is(a, b);
  if (Array.isArray(a)) {
    return (
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((x, i) => samePlain(x, b[i]!))
    );
  }
  if (typeof a === 'object') {
    if (typeof b !== 'object' || Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every(k => k in b && samePlain(a[k]!, b[k]!))
    );
  }
  return a === b;
}

function holds(
  shape: Shape,
  test: (s: Shape, p: Plain) => boolean,
  p: Plain,
): boolean {
  if (test(shape, p)) return true;
  if (shape.k === 'list') {
    return (p as Plain[]).some(x => holds(shape.of, test, x));
  }
  if (shape.k === 'dict') {
    const entries = (p as {entries: [number, Plain][]}).entries;
    return entries.some(([, x]) => holds(shape.of, test, x));
  }
  if (shape.k === 'record') {
    const fields = (p as {fields: {[key: string]: Plain}}).fields;
    return shape.fields.some((f, i) => holds(f.of, test, fields[`f${i}`]!));
  }
  return false;
}

function resolve(history: History): Plan {
  const {shape, draws, tweak, damage} = history;
  const other = tweak
    ? draws.map((d, i) => (i === tweak.at % draws.length ? tweak.to : d))
    : draws;
  return {
    shape,
    a: plainOf(shape, reader(draws)),
    b: plainOf(shape, reader(other)),
    turn: draws[draws.length - 1]!,
    damage,
  };
}

interface Expected {
  value: Plain;
  pairEqual: boolean;
}

/** What every law reads: the value itself, and whether the pair is equal. */
function model(plan: Plan): Expected {
  return {value: plan.a, pairEqual: samePlain(plan.a, plan.b)};
}

const SEVERAL_GOODS = 'a pile of several goods';
const EQUAL_PAIR = 'an equal pair';
const UNEQUAL_PAIR = 'an unequal pair';
const GRID_GIVEN_TEXT = 'a grid given other text';
const FIELD_GIVEN_TEXT = 'a number field given text';
const NESTED = 'a record inside a list or Map';

function reached(plan: Plan): string[] {
  const out: string[] = [];
  const severalGoods = (s: Shape, p: Plain): boolean =>
    s.k === 'counts' && (p as {amounts: Plain[]}).amounts.length >= 2;
  if (holds(plan.shape, severalGoods, plan.a)) out.push(SEVERAL_GOODS);
  out.push(samePlain(plan.a, plan.b) ? EQUAL_PAIR : UNEQUAL_PAIR);
  const {path, junk} = plan.damage;
  const grid = ['u8', 'i32', 'f32'].includes(plan.shape.k);
  if (grid && path.length === 0 && typeof junk === 'string') {
    out.push(GRID_GIVEN_TEXT);
  }
  if (
    plan.shape.k === 'record' &&
    plan.shape.fields[0]!.of.k === 'int' &&
    path.length === 1 &&
    path[0]! % plan.shape.fields.length === 0 &&
    typeof junk === 'string'
  ) {
    out.push(FIELD_GIVEN_TEXT);
  }
  const nested = (s: Shape): boolean =>
    (s.k === 'list' || s.k === 'dict') && s.of.k === 'record';
  if (holds(plan.shape, nested, plan.a)) out.push(NESTED);
  return out;
}

// ---------------------------------------------------------------------------
// The driver: build the real value, run the schema on it, and describe what
// comes back in the model's plain form.
// ---------------------------------------------------------------------------

function typeOf(shape: Shape): Type<unknown> {
  switch (shape.k) {
    case 'num':
      return num();
    case 'int':
      return shape.bounded ? int(shape.min, shape.min + shape.span) : int();
    case 'oneOf':
      return oneOf(shape.values);
    case 'bool':
      return bool();
    case 'str':
      return shape.cap < 0 ? str() : str(shape.cap);
    case 'u8':
      return u8Array();
    case 'i32':
      return i32Array();
    case 'f32':
      return f32Array();
    case 'counts':
      return counts();
    case 'list':
      return shape.cap < 0
        ? list(typeOf(shape.of))
        : list(typeOf(shape.of), shape.cap);
    case 'dict':
      return dict(typeOf(shape.of));
    case 'record':
      return record(
        Object.fromEntries(
          shape.fields.map((field, i) => {
            const type = typeOf(field.of);
            const fallback = build(field.of, plainOf(field.of, reader([0])), 0);
            return [`f${i}`, field.added ? added(type, fallback) : type];
          }),
        ),
      );
  }
}

const cell = (x: Plain): number => (x === 'NaN' ? NaN : (x as number));

function build(shape: Shape, plain: Plain, turn: number): unknown {
  switch (shape.k) {
    case 'u8':
      return Uint8Array.from((plain as {items: number[]}).items);
    case 'i32':
      return Int32Array.from((plain as {items: number[]}).items);
    case 'f32':
      return Float32Array.from((plain as {items: Plain[]}).items.map(cell));
    case 'counts': {
      const amounts = (plain as {amounts: [number, number][]}).amounts;
      const pile: Record<number, number> = {};
      for (let i = 0; i < amounts.length; i++) {
        const [good, n] = amounts[(i + turn) % amounts.length]!;
        pile[good] = n;
      }
      return pile;
    }
    case 'list':
      return (plain as Plain[]).map(x => build(shape.of, x, turn));
    case 'dict':
      return new Map(
        (plain as {entries: [number, Plain][]}).entries.map(([k, x]) => [
          k,
          build(shape.of, x, turn),
        ]),
      );
    case 'record': {
      const fields = (plain as {fields: {[key: string]: Plain}}).fields;
      return Object.fromEntries(
        shape.fields.map((f, i) => [
          `f${i}`,
          build(f.of, fields[`f${i}`]!, turn),
        ]),
      );
    }
    default:
      return plain;
  }
}

const other = (v: unknown): Plain => ({
  t: 'something else',
  got: Object.prototype.toString.call(v),
});
const cellOf = (x: number): Plain => (Number.isNaN(x) ? 'NaN' : x);
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function describe(shape: Shape, v: unknown): Plain {
  switch (shape.k) {
    case 'num':
    case 'int':
    case 'oneOf':
      return typeof v === 'number' ? cellOf(v) : other(v);
    case 'bool':
      return typeof v === 'boolean' ? v : other(v);
    case 'str':
      return typeof v === 'string' ? v : other(v);
    case 'u8':
      return v instanceof Uint8Array ? {t: 'u8', items: [...v]} : other(v);
    case 'i32':
      return v instanceof Int32Array ? {t: 'i32', items: [...v]} : other(v);
    case 'f32':
      return v instanceof Float32Array
        ? {t: 'f32', items: [...v].map(cellOf)}
        : other(v);
    case 'counts':
      if (!isObject(v) || v instanceof Map) return other(v);
      return {
        t: 'counts',
        amounts: Object.entries(v)
          .map(([good, n]): Plain[] => [
            Number(good),
            typeof n === 'number' ? cellOf(n) : other(n),
          ])
          .sort((x, y) => (x[0] as number) - (y[0] as number)),
      };
    case 'list':
      return Array.isArray(v) ? v.map(x => describe(shape.of, x)) : other(v);
    case 'dict':
      return v instanceof Map
        ? {
            t: 'dict',
            entries: [...v].map(([k, x]): Plain[] => [
              typeof k === 'number' ? cellOf(k) : other(k),
              describe(shape.of, x),
            ]),
          }
        : other(v);
    case 'record': {
      if (!isObject(v) || v instanceof Map) return other(v);
      const fields: {[key: string]: Plain} = {};
      for (const key of Object.keys(v)) {
        const i = /^f\d+$/.test(key) ? Number(key.slice(1)) : -1;
        const field = shape.fields[i];
        fields[key] = field ? describe(field.of, v[key]) : other(v[key]);
      }
      return {t: 'record', fields};
    }
  }
}

/** How many arrays, Maps, grids and objects are one and the same in both. */
function sharedParts(shape: Shape, a: unknown, b: unknown): number {
  const own = typeof a === 'object' && a !== null && a === b ? 1 : 0;
  if (shape.k === 'list' && Array.isArray(a) && Array.isArray(b)) {
    return a.reduce<number>(
      (n, x, i) => n + sharedParts(shape.of, x, b[i]),
      own,
    );
  }
  if (shape.k === 'dict' && a instanceof Map && b instanceof Map) {
    let n = own;
    for (const [k, x] of a) n += sharedParts(shape.of, x, b.get(k));
    return n;
  }
  if (shape.k === 'record' && isObject(a) && isObject(b)) {
    return shape.fields.reduce(
      (n, f, i) => n + sharedParts(f.of, a[`f${i}`], b[`f${i}`]),
      own,
    );
  }
  return own;
}

/** Change every part of a value in place, as far down as it goes. */
function scribble(shape: Shape, v: unknown): void {
  if (v instanceof Uint8Array || v instanceof Int32Array) {
    for (let i = 0; i < v.length; i++) v[i] = v[i]! + 1;
  } else if (v instanceof Float32Array) {
    v.fill(7.25);
  } else if (shape.k === 'list' && Array.isArray(v)) {
    for (const x of v) scribble(shape.of, x);
    v.push(v[0]);
  } else if (shape.k === 'dict' && v instanceof Map) {
    for (const x of v.values()) scribble(shape.of, x);
    v.set(123456789, [...v.values()][0]);
    v.delete([...v.keys()][0]);
  } else if (shape.k === 'counts' && isObject(v)) {
    for (const good of Object.keys(v)) v[good] = (v[good] as number) + 1;
    v['4000'] = 1;
  } else if (shape.k === 'record' && isObject(v)) {
    shape.fields.forEach((f, i) => {
      scribble(f.of, v[`f${i}`]);
      if (typeof v[`f${i}`] !== 'object') v[`f${i}`] = 'scribbled';
    });
  }
}

/** Put the junk where the path leads in the saved text, and say which
 * record fields the way there passed. */
function damaged(
  raw: Json,
  path: readonly number[],
  junk: Json,
): {raw: Json; fields: string[]} {
  const fields: string[] = [];
  let at: Json = raw;
  let slot: {in: Json[] | {[key: string]: Json}; key: number | string} | null =
    null;
  for (const step of path) {
    if (Array.isArray(at) && at.length > 0) {
      slot = {in: at, key: step % at.length};
      at = at[slot.key as number]!;
    } else if (isObject(at) && Object.keys(at).length > 0) {
      const keys = Object.keys(at);
      const key = keys[step % keys.length]!;
      if (/^f\d+$/.test(key)) fields.push(key);
      slot = {in: at as {[key: string]: Json}, key};
      at = (at as {[key: string]: Json})[key]!;
    } else break;
  }
  if (!slot) return {raw: junk, fields};
  (slot.in as Record<number | string, Json>)[slot.key] = junk;
  return {raw, fields};
}

const THREW = 'threw';
const FAILED = Symbol('failed');

function driver(
  plan: Plan,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  // A throw from the schema is a recorded fact, for the check to judge.
  const call = <T>(what: string, run: () => T): T | typeof FAILED => {
    try {
      return run();
    } catch (err) {
      const e = err as Error;
      observe(THREW, {in: what, error: `${e?.name}: ${e?.message}`});
      return FAILED;
    }
  };
  const {shape} = plan;
  const type = call('building the type', () => typeOf(shape));
  if (type === FAILED) return;
  const hashOf = (what: string, v: unknown): number | typeof FAILED =>
    call(what, () => {
      const h = new Hasher();
      type.hash(h, v);
      return h.digest();
    });
  const textOf = (what: string, v: unknown): string | typeof FAILED =>
    call(what, () => JSON.stringify(type.encode(v)));

  const a = build(shape, plan.a, plan.turn);
  const hashA = hashOf('hash', a);
  const textA = textOf('encode', a);

  // Round trip.
  if (textA !== FAILED) {
    const loaded = call('decode of its own save', () =>
      type.decode(JSON.parse(textA)),
    );
    if (loaded !== FAILED) {
      observe('loaded', describe(shape, loaded));
      const again = textOf('encode of the loaded value', loaded);
      if (again !== FAILED) observe('saved again', again === textA);
      const hashLoaded = hashOf('hash of the loaded value', loaded);
      if (hashLoaded !== FAILED && hashA !== FAILED) {
        observe('loaded hash', hashLoaded === hashA);
      }
    }
  }

  // Clone, then every part of the clone changed.
  const cloned = call('clone', () => type.clone(a));
  if (cloned !== FAILED) {
    const described = describe(shape, cloned);
    observe('clone', described);
    observe('shared parts', sharedParts(shape, a, cloned));
    if (samePlain(described, plan.a)) scribble(shape, cloned);
    observe('original after its clone changed', describe(shape, a));
    const after = hashOf('hash after the clone changed', a);
    if (after !== FAILED && hashA !== FAILED) {
      observe('original hash after its clone changed', after === hashA);
    }
  }

  // The pair.
  const b = build(shape, plan.b, plan.turn);
  const hashB = hashOf('hash of the second', b);
  const textB = textOf('encode of the second', b);
  if (hashA !== FAILED && hashB !== FAILED) {
    observe('pair hashes equal', hashA === hashB);
  }
  if (textA !== FAILED && textB !== FAILED) {
    observe('pair saves equal', textA === textB);
  }

  // The same value with every pile filled from another good on.
  const refilled = build(shape, plan.a, plan.turn + 1);
  const hashR = hashOf('hash of the refilled', refilled);
  const textR = textOf('encode of the refilled', refilled);
  if (hashA !== FAILED && hashR !== FAILED) {
    observe('refilled hash equal', hashA === hashR);
  }
  if (textA !== FAILED && textR !== FAILED) {
    observe('refilled save equal', textA === textR);
  }

  // One part of the saved text replaced.
  if (textA !== FAILED) {
    const hurt = damaged(
      JSON.parse(textA) as Json,
      plan.damage.path,
      plan.damage.junk,
    );
    observe('damage under', hurt.fields);
    try {
      type.decode(hurt.raw);
      observe('damaged load', {outcome: 'a value', named: []});
    } catch (err) {
      const e = err as Error;
      const words = String(e?.message).split(': ');
      const stop = words.findIndex(w => !/^f\d+$/.test(w));
      observe('damaged load', {
        outcome: String(e?.name),
        named: words.slice(0, stop < 0 ? words.length : stop),
      });
    }
  }
}

// ---------------------------------------------------------------------------
// The checks, one law each.
// ---------------------------------------------------------------------------

const MISSING = 'nothing was observed';

function seen(trace: readonly Observation[], checkpoint: string): unknown {
  const found = trace.find(o => o.checkpoint === checkpoint);
  return found ? found.value : MISSING;
}

const ROUND_TRIP = 'round trip';
const CLONE = 'clone shares nothing';
const HASH = 'the hash follows the save';
const PILES = 'equal piles hash equal';
const LOAD = 'load answers with a value or a SchemaError';
const NO_THROW = 'no throw on valid values';

const histories: GeneratedHistories<History> = {
  arbitrary: historyArb,
  states: [
    SEVERAL_GOODS,
    EQUAL_PAIR,
    UNEQUAL_PAIR,
    GRID_GIVEN_TEXT,
    FIELD_GIVEN_TEXT,
  ],
  measured: [NESTED],
  runs: 100,
  fixedSeeds: [20261204],
  constructed: [
    {
      name: 'two goods in one pile',
      enters: [SEVERAL_GOODS],
      // Two goods, 9 and 20; the last draw turns the filling by one.
      build: (g): History => ({
        ...g,
        shape: {k: 'counts'},
        draws: [2, 9, 6, 20, 3, 1],
        tweak: null,
      }),
    },
    {
      name: 'the same value twice',
      enters: [EQUAL_PAIR],
      build: (g): History => ({...g, tweak: null}),
    },
    {
      name: 'zero beside one',
      enters: [UNEQUAL_PAIR],
      build: (g): History => ({
        ...g,
        shape: {k: 'int', bounded: false, min: 0, span: 0},
        draws: [0],
        tweak: {at: 0, to: 1},
      }),
    },
    {
      name: 'minus zero beside zero in a float grid',
      enters: [UNEQUAL_PAIR],
      // One cell: FLOATS[0] is 0 and FLOATS[1] is -0.
      build: (g): History => ({
        ...g,
        shape: {k: 'f32'},
        draws: [1, 0],
        tweak: {at: 1, to: 1},
      }),
    },
    {
      name: 'a byte grid whose text is not base64',
      enters: [GRID_GIVEN_TEXT],
      build: (g): History => ({
        ...g,
        shape: {k: 'u8'},
        damage: {path: [], junk: '!!!'},
      }),
    },
    {
      name: 'text where a record wants a number',
      enters: [FIELD_GIVEN_TEXT],
      build: (g): History => ({
        ...g,
        shape: {
          k: 'record',
          fields: [
            {of: {k: 'int', bounded: false, min: 0, span: 0}, added: false},
          ],
        },
        damage: {path: [0], junk: 'x'},
      }),
    },
  ],
};

const swap =
  (checkpoint: string, value: unknown) =>
  (trace: readonly Observation[]): Observation[] =>
    trace.map(o => (o.checkpoint === checkpoint ? {checkpoint, value} : o));

oracleProperty<History, Expected, Plan>({
  id: 'schema.roundTrip',
  owns: ['src/sim/schema.ts'],
  law: {
    statement:
      'For every shape and every value of it with finite numbers, saving and loading gives a value equal to the value itself, and saving that again gives the same text.',
    authority:
      'src/sim/schema.ts, header: "Two rules keep a save faithful"; docs/rebuild/contracts.md, the three-way test: "a loaded world ticks like the original".',
    limits:
      'Number fields never hold minus zero here: a clone keeps it and a save cannot. Every NaN in a float grid is one value: its exact bits are not promised. Goods ids are below 41.',
  },
  histories,
  resolve,
  model,
  reached,
  driver,
  check(_plan, trace, expected): Verdict {
    return (
      differs('loaded', ROUND_TRIP, seen(trace, 'loaded'), expected.value) ??
      differs('saved again', ROUND_TRIP, seen(trace, 'saved again'), true) ??
      pass
    );
  },
  calibrations: [
    {
      name: 'a load that comes back as something else',
      law: ROUND_TRIP,
      history: {constructed: 'two goods in one pile'},
      corrupt: swap('loaded', {t: 'counts', amounts: []}),
    },
  ],
});

oracleProperty<History, Expected, Plan>({
  id: 'schema.cloneSharesNothing',
  owns: ['src/sim/schema.ts'],
  law: {
    statement:
      'For every value, the clone equals it, no array, Map, grid or object is in both, and changing every part of the clone leaves the original and its hash as they were.',
    authority:
      'src/sim/clone.ts: "A deep copy of the world, sharing nothing with the original."',
    limits:
      'A number field holding minus zero is not generated. Sharing between two decoded records through one `added` fallback is not judged.',
  },
  histories,
  resolve,
  model,
  reached,
  driver,
  check(_plan, trace, expected): Verdict {
    const after = 'original after its clone changed';
    const hash = 'original hash after its clone changed';
    return (
      differs('clone', CLONE, seen(trace, 'clone'), expected.value) ??
      differs('shared parts', CLONE, seen(trace, 'shared parts'), 0) ??
      differs(after, CLONE, seen(trace, after), expected.value) ??
      differs(hash, CLONE, seen(trace, hash), true) ??
      pass
    );
  },
  calibrations: [
    {
      name: 'a clone that hands back one of the original parts',
      law: CLONE,
      history: {constructed: 'two goods in one pile'},
      corrupt: swap('shared parts', 1),
    },
  ],
});

oracleProperty<History, Expected, Plan>({
  id: 'schema.hashFollowsSave',
  owns: ['src/sim/schema.ts'],
  law: {
    statement:
      'For every two values of one shape, the hashes are equal exactly when the two save texts are equal, and both are equal exactly when the values are; a loaded value hashes as the value it was saved from.',
    authority:
      'src/sim/schema.ts, header: "a field cannot be in the save and missing from the hash"; Hasher.num: "-0 and 0 are one number to JSON, so a save cannot keep them apart."',
    limits:
      'Two different values that collide in the 32-bit digest would fail this by chance, about once in four billion pairs. Number fields never hold minus zero. Every NaN in a float grid is one value: two grids that differ only in which NaN a cell holds are not generated.',
  },
  histories,
  resolve,
  model,
  reached,
  driver,
  check(_plan, trace, expected): Verdict {
    const hashes = 'pair hashes equal';
    const saves = 'pair saves equal';
    return (
      differs(saves, HASH, seen(trace, saves), expected.pairEqual) ??
      differs(hashes, HASH, seen(trace, hashes), expected.pairEqual) ??
      differs('loaded hash', HASH, seen(trace, 'loaded hash'), true) ??
      pass
    );
  },
  calibrations: [
    {
      name: 'a hash that misses the difference between zero and one',
      law: HASH,
      history: {constructed: 'zero beside one'},
      corrupt: swap('pair hashes equal', true),
    },
  ],
});

oracleProperty<History, Expected, Plan>({
  id: 'schema.equalPilesHashEqual',
  owns: ['src/sim/schema.ts'],
  law: {
    statement:
      'For every two piles of goods holding the same whole, positive amount of every good, the hashes and the save texts are equal whatever order the piles were filled in.',
    authority:
      'src/sim/schema.ts, counts: "An absent key is zero; helpers in defs/goods.ts delete a key that reaches zero, so equal amounts hash equal."',
    limits:
      'Goods ids are below 41. A pile read from a save with a zero, negative or fractional amount is not judged.',
  },
  histories,
  resolve,
  model,
  reached,
  driver,
  check(_plan, trace): Verdict {
    const hash = 'refilled hash equal';
    const save = 'refilled save equal';
    return (
      differs(hash, PILES, seen(trace, hash), true) ??
      differs(save, PILES, seen(trace, save), true) ??
      pass
    );
  },
  calibrations: [
    {
      name: 'a hash that depends on which good went in first',
      law: PILES,
      history: {constructed: 'two goods in one pile'},
      corrupt: swap('refilled hash equal', false),
    },
  ],
});

oracleProperty<History, Expected, Plan>({
  id: 'schema.loadAnswers',
  owns: ['src/sim/schema.ts'],
  law: {
    statement:
      'For every save with one part replaced by other JSON, decode returns a value or throws SchemaError, and the error names every record field on the way to the replaced part.',
    authority:
      'src/sim/schema.ts, Type.decode: "throws SchemaError on anything that is not a T"; record: "Name the path: \'expected int\' alone is no help in a world."',
    limits:
      'Which replacements are refused is not predicted: what decode accepts beyond what encode writes is undecided. A value it returns is not examined.',
  },
  histories,
  resolve,
  model,
  reached,
  driver,
  check(_plan, trace): Verdict {
    const at = 'damaged load';
    const load = seen(trace, at) as {outcome: string; named: string[]} | string;
    if (typeof load === 'string') {
      return violation(at, MISSING, LOAD);
    }
    if (load.outcome === 'a value') return pass;
    const under = seen(trace, 'damage under') as string[];
    const owed = {outcome: 'SchemaError', named: under};
    if (load.outcome !== 'SchemaError') {
      return violation(at, 'decode threw something else', LOAD, {
        actual: load,
        expected: owed,
      });
    }
    return under.every((field, i) => load.named[i] === field)
      ? pass
      : violation(at, 'the error does not name the way to the field', LOAD, {
          actual: load,
          expected: owed,
        });
  },
  calibrations: [
    {
      name: 'a refusal that forgets which field it was reading',
      law: LOAD,
      history: {constructed: 'text where a record wants a number'},
      corrupt: swap('damaged load', {outcome: 'SchemaError', named: []}),
    },
  ],
});

oracleProperty<History, Expected, Plan>({
  id: 'schema.noThrow',
  owns: ['src/sim/schema.ts'],
  law: {
    statement:
      'For every value in the domain, clone, hash, encode and the load of its own save return.',
    authority:
      'src/sim/schema.ts, header: world state is declared with these types, and cloning, hashing, saving and loading "are all derived" from one description.',
    limits: 'Number fields never hold minus zero. Goods ids are below 41.',
  },
  histories,
  resolve,
  model,
  reached,
  driver,
  check(_plan, trace): Verdict {
    return differs(THREW, NO_THROW, seen(trace, THREW), MISSING) ?? pass;
  },
  calibrations: [
    {
      name: 'a clone that throws',
      law: NO_THROW,
      history: {constructed: 'the same value twice'},
      corrupt: trace => [
        ...trace,
        {checkpoint: THREW, value: {in: 'clone', error: 'TypeError: no'}},
      ],
    },
  ],
});

// ---------------------------------------------------------------------------
// refine: a base shape, a value, and a rule that the model can read.
// ---------------------------------------------------------------------------

interface RuleHistory {
  base: Shape;
  draws: number[];
  /** The rule refuses a value whose weight is a multiple of this. */
  every: number;
  /** Whether the refined type is a record's field, `f0`. */
  inRecord: boolean;
  /** Whether the rule throws where it would have refused. */
  breaks: boolean;
}

const RULE = 'its weight is not allowed';
const BROKE = 'the rule broke';
const BREAKS = 'a rule that throws inside a record';
const REFUSED = 'a value the rule refuses';
const ACCEPTED = 'a value the rule accepts';

/** How many parts a described value has, itself included: what the rule
 * goes by. It exists only here; any rule that some values pass and others
 * fail would serve. */
function weight(plain: Plain): number {
  if (typeof plain !== 'object') return 1;
  const parts = Array.isArray(plain) ? plain : Object.values(plain);
  return parts.reduce<number>((n, part) => n + weight(part), 1);
}

interface RulePlan {
  /** The base shape, or a record holding it as `f0`. */
  shape: Shape;
  base: Shape;
  value: Plain;
  every: number;
  inRecord: boolean;
  breaks: boolean;
  refuses: boolean;
}

function resolveRule(history: RuleHistory): RulePlan {
  const {base, draws, every, inRecord, breaks} = history;
  const inner = plainOf(base, reader(draws));
  return {
    shape: inRecord ? {k: 'record', fields: [{of: base, added: false}]} : base,
    base,
    value: inRecord ? {t: 'record', fields: {f0: inner}} : inner,
    every,
    inRecord,
    breaks,
    refuses: weight(inner) % every === 0,
  };
}

interface RuleExpected {
  value: Plain;
  load: {loaded: Plain} | {refused: string};
}

/** The rule decides the load and nothing else. */
function ruleModel(plan: RulePlan): RuleExpected {
  // A rule that throws is a mistake in the rule, not a bad save: its error
  // comes out as it was thrown, with no field's name put before it.
  const words = plan.breaks
    ? `TypeError: ${BROKE}`
    : `SchemaError: ${plan.inRecord ? 'f0: ' : ''}${RULE}`;
  return {
    value: plan.value,
    load: plan.refuses ? {refused: words} : {loaded: plan.value},
  };
}

function ruleDriver(
  plan: RulePlan,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const call = <T>(what: string, run: () => T): T | typeof FAILED => {
    try {
      return run();
    } catch (err) {
      const e = err as Error;
      observe(THREW, {in: what, error: `${e?.name}: ${e?.message}`});
      return FAILED;
    }
  };
  const base = typeOf(plan.base);
  const refined = call('refine', () =>
    refine(base, v => {
      if (weight(describe(plan.base, v)) % plan.every !== 0) return null;
      if (plan.breaks) throw new TypeError(BROKE);
      return RULE;
    }),
  );
  if (refined === FAILED) return;
  const [plainType, ruledType] = plan.inRecord
    ? [record({f0: base}), record({f0: refined})]
    : [base, refined];
  const value = build(plan.shape, plan.value, 0);
  const digest = (type: Type<unknown>): number => {
    const h = new Hasher();
    type.hash(h, value);
    return h.digest();
  };

  const cloned = call('clone', () => ruledType.clone(value));
  if (cloned !== FAILED) observe('clone', describe(plan.shape, cloned));
  observe('sig as the base type', ruledType.sig === plainType.sig);
  const hashed = call('hash', () => digest(ruledType));
  if (hashed !== FAILED) {
    observe('hash as the base type', hashed === digest(plainType));
  }
  const text = call('encode', () => JSON.stringify(ruledType.encode(value)));
  if (text === FAILED) return;
  observe(
    'save as the base type',
    text === JSON.stringify(plainType.encode(value)),
  );
  try {
    const loaded = ruledType.decode(JSON.parse(text));
    observe('load', {loaded: describe(plan.shape, loaded)});
  } catch (err) {
    const e = err as Error;
    observe('load', {refused: `${e?.name}: ${e?.message}`});
  }
}

const REFINE = 'a refined type is its base type with a rule on load';

oracleProperty<RuleHistory, RuleExpected, RulePlan>({
  id: 'schema.refine',
  owns: ['src/sim/schema.ts'],
  law: {
    statement:
      "For every base shape, value and rule, refine clones, hashes and saves as the base type does, and loading a save returns the value when the rule accepts it and throws SchemaError with the rule's own words when it does not, under the field's name inside a record; its sig is the base type's; and an error the rule itself throws comes out as thrown, with no field's name.",
    authority:
      'src/sim/schema.ts, refine: "A shape with a further rule, checked when decoding untrusted data. `check` returns what is wrong, or null." Decision by Erik Arvidsson (GitHub arv), 2026-12-04: the rule\'s words are the error\'s message, and nothing but load consults the rule; a refined type keeps its base type\'s sig ("Equal signatures read each other\'s saves"); a rule that throws passes its error through untouched.',
    limits:
      'The refined type sits at the top or one record down, not deeper. A rule that throws is tried with a TypeError only.',
  },
  histories: {
    arbitrary: fc.record({
      base: shapeArb,
      draws: fc.array(draw, {minLength: 1, maxLength: 24}),
      every: fc.integer({min: 1, max: 4}),
      inRecord: fc.boolean(),
      breaks: fc.boolean(),
    }),
    states: [REFUSED, ACCEPTED, BREAKS],
    runs: 100,
    fixedSeeds: [20261204],
    constructed: [
      {
        name: 'a rule that refuses everything',
        enters: [REFUSED],
        build: (g): RuleHistory => ({...g, every: 1, breaks: false}),
      },
      {
        name: 'a rule that throws at everything, in a record',
        enters: [REFUSED, BREAKS],
        build: (g): RuleHistory => ({
          ...g,
          every: 1,
          inRecord: true,
          breaks: true,
        }),
      },
      {
        name: 'a flag under a rule that wants two parts',
        enters: [ACCEPTED],
        build: (g): RuleHistory => ({...g, base: {k: 'bool'}, every: 2}),
      },
    ],
  },
  resolve: resolveRule,
  model: ruleModel,
  reached: plan => [
    plan.refuses ? REFUSED : ACCEPTED,
    ...(plan.refuses && plan.breaks && plan.inRecord ? [BREAKS] : []),
  ],
  driver: ruleDriver,
  check(_plan, trace, expected): Verdict {
    const hash = 'hash as the base type';
    const save = 'save as the base type';
    const sig = 'sig as the base type';
    return (
      differs(THREW, REFINE, seen(trace, THREW), MISSING) ??
      differs('clone', REFINE, seen(trace, 'clone'), expected.value) ??
      differs(hash, REFINE, seen(trace, hash), true) ??
      differs(save, REFINE, seen(trace, save), true) ??
      differs(sig, REFINE, seen(trace, sig), true) ??
      differs('load', REFINE, seen(trace, 'load'), expected.load) ??
      pass
    );
  },
  calibrations: [
    {
      name: 'a load that lets a refused value through',
      law: REFINE,
      history: {constructed: 'a rule that refuses everything'},
      corrupt: (trace, plan) => swap('load', {loaded: plan.value})(trace),
    },
  ],
});
