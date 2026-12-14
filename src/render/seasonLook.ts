/**
 * The look of the year on the land, as numbers: what colour each kind of tree
 * wears, how much of its foliage it keeps, how thick the petals and leaves lie
 * and fall, how the grass and reeds are tinted and how many flowers are open.
 * A function of the game tick alone, so that a saved game, a replay scrubbed
 * to any moment and the game at four times the pace all show the same year,
 * and a paused game stands still. Nothing here is the sim's: it never reaches
 * `src/sim` but for the length of a season.
 *
 * The year opens at the start of spring (`phase` 0) and comes back to it
 * (`phase` 1): the first and last keys of every curve are the same, and the
 * curves ease between their keys, so that nothing jumps at the turn of the
 * year. The shaders read the curves from a small table (`seasonTable`) rather
 * than each carrying a copy.
 */
import {YEAR_TICKS} from '../sim/defs/seasons.ts';

/** What a tree is, as a look: its wood is the same to the woodcutter. */
export const Kind = {
  cherry: 0,
  maple: 1,
  ginkgo: 2,
  evergreen: 3,
  other: 4,
  /** Ferns and the like: low growth that browns rather than falls. */
  fern: 5,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];
export const KINDS = 6;

/** Where in spring a match's first one opens, as a share of the year: the
 * snow is gone and the cherries are out (Erik: no snow on the first screen).
 * Later springs come in from winter, with the snow that lingers. */
export const FIRST_SPRING = 0.125;
const SPRING = 0.25;

/** Where in the year a tick is: 0 at the start of spring, towards 1. A
 * match's first spring is drawn from `FIRST_SPRING` on, a little slower, so
 * that it meets summer when the sim's does. */
export function yearPhase(tick: number): number {
  const into = tick % YEAR_TICKS;
  const phase = (into < 0 ? into + YEAR_TICKS : into) / YEAR_TICKS;
  return tick >= 0 && tick < YEAR_TICKS * SPRING
    ? FIRST_SPRING + phase * (1 - FIRST_SPRING / SPRING)
    : phase;
}

/**
 * How far apart in the year two trees of one kind may turn, as a share of it:
 * a tree's own moment is its `offset` of this (±half), from where it stands.
 * 0.07 of a year is about 34 seconds, a third of a season.
 */
export const SPREAD = 0.07;

/** A tree's shift in the year, from its seed (0..1, from its position). */
export function treeOffset(seed: number): number {
  return (seed - 0.5) * SPREAD;
}

export function wrapPhase(phase: number): number {
  return phase - Math.floor(phase);
}

// --- Curves ---------------------------------------------------------------

/** A curve of numbers through keys at phases 0..1, eased between them. */
type Keys = readonly (readonly [at: number, ...values: number[]])[];

function ease(t: number): number {
  return t * t * (3 - 2 * t);
}

/** The values of `keys` at `phase` (any real: it wraps). */
function through(keys: Keys, phase: number, out: number[]): number[] {
  const p = wrapPhase(phase);
  let i = 0;
  while (i + 2 < keys.length && keys[i + 1]![0] <= p) i++;
  const a = keys[i]!;
  const b = keys[i + 1]!;
  const t = ease(Math.min(1, Math.max(0, (p - a[0]) / (b[0] - a[0]))));
  for (let k = 1; k < a.length; k++) {
    out[k - 1] = a[k]! + (b[k]! - a[k]!) * t;
  }
  return out;
}

/** An sRGB hex colour as linear red, green, blue: what a shader mixes in. */
export function linear(hex: number): [number, number, number] {
  const c = (v: number): number => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [c((hex >> 16) & 255), c((hex >> 8) & 255), c(hex & 255)];
}

// --- Trees ----------------------------------------------------------------

/** One key of a kind's year: its colour (and a second that some of its cards
 * take instead), how far its foliage is there, how far the colour replaces the
 * painted green, and how thickly its petals or leaves lie and fall. */
interface Key {
  at: number;
  colour: number;
  second?: number;
  /** The share of cards in the second colour. */
  mix?: number;
  /** The share of cards that are there: 0 bare, 1 in full leaf. */
  cover?: number;
  /** 0 keeps the painted green as it is, 1 wears the colour wholly. */
  recolour?: number;
  /** How much lies under the tree, and how much falls from it. */
  litter?: number;
  fall?: number;
}

const BLOSSOM = 0xffcfdc;
const WHITE = 0xfff4f4;
const FRESH = 0x9fd05a;

/** Cherries: bare until the snow that lingers into spring is all but gone
 * (`groundSnow`), then in blossom within days, the petals falling by the
 * middle of spring and the tree green by summer's start; early to turn, to
 * a dull orange, and bare by winter. */
const CHERRY: Key[] = [
  {at: 0, colour: BLOSSOM, cover: 0, recolour: 1},
  {at: 0.095, colour: BLOSSOM, cover: 0, recolour: 1},
  {
    at: 0.125,
    colour: BLOSSOM,
    second: WHITE,
    mix: 0.45,
    cover: 0.94,
    recolour: 1,
    litter: 0.4,
    fall: 0.35,
  },
  {
    at: 0.15,
    colour: BLOSSOM,
    second: WHITE,
    mix: 0.5,
    cover: 1,
    recolour: 1,
    litter: 0.85,
    fall: 0.75,
  },
  {
    at: 0.185,
    colour: BLOSSOM,
    second: WHITE,
    mix: 0.5,
    cover: 0.96,
    recolour: 1,
    litter: 1,
    fall: 1,
  },
  {
    at: 0.215,
    colour: 0xd8e28c,
    second: BLOSSOM,
    mix: 0.22,
    cover: 0.92,
    recolour: 0.85,
    litter: 0.9,
    fall: 0.55,
  },
  {
    at: 0.255,
    colour: FRESH,
    second: BLOSSOM,
    mix: 0.04,
    cover: 1,
    recolour: 0.6,
    litter: 0.45,
    fall: 0.1,
  },
  {at: 0.3, colour: 0x4f7a30, cover: 1, recolour: 0, litter: 0.1},
  {at: 0.34, colour: 0x4f7a30, cover: 1, recolour: 0},
  {at: 0.5, colour: 0x4f7a30, cover: 1, recolour: 0},
  {at: 0.57, colour: 0xc9a030, cover: 1, recolour: 0.45},
  {
    at: 0.63,
    colour: 0xe0702a,
    second: 0xc03a2a,
    mix: 0.4,
    cover: 0.95,
    recolour: 0.85,
    fall: 0.3,
  },
  {at: 0.7, colour: 0xb85a2a, cover: 0.6, recolour: 0.85, fall: 0.35},
  {at: 0.77, colour: 0x8a4a2a, cover: 0.06, recolour: 0.8, fall: 0.1},
  {at: 0.83, colour: 0x8a4a2a, cover: 0, recolour: 0.8},
  {at: 0.9, colour: BLOSSOM, cover: 0, recolour: 1},
  // The same as the first.
  {at: 1, colour: BLOSSOM, cover: 0, recolour: 1},
];

/** Maples: bare through the winter and until the snow that lingers into
 * spring has gone, then new leaves a young yellow-green touched with red, the
 * deep green of summer, then yellow, orange and red, the reds at their
 * deepest in the middle of autumn, and bare again by winter. */
const MAPLE: Key[] = [
  {at: 0, colour: 0xc4d86a, cover: 0, recolour: 1},
  {at: 0.095, colour: 0xc4d86a, cover: 0, recolour: 1},
  {
    at: 0.13,
    colour: 0xc4d86a,
    second: 0xe08a4a,
    mix: 0.15,
    cover: 0.5,
    recolour: 0.85,
  },
  {at: 0.165, colour: 0xa6d65c, cover: 0.92, recolour: 0.75},
  {at: 0.21, colour: 0x84c050, cover: 1, recolour: 0.55},
  {at: 0.29, colour: 0x3f6a2a, cover: 1, recolour: 0},
  {at: 0.5, colour: 0x3f6a2a, cover: 1, recolour: 0},
  {
    at: 0.55,
    colour: 0xd8b020,
    second: 0xe8801a,
    mix: 0.35,
    cover: 1,
    recolour: 0.6,
  },
  {
    at: 0.6,
    colour: 0xf0801a,
    second: 0xe0401a,
    mix: 0.5,
    cover: 1,
    recolour: 0.95,
    litter: 0.2,
    fall: 0.2,
  },
  {
    at: 0.65,
    colour: 0xd8321a,
    second: 0xff7a20,
    mix: 0.4,
    cover: 1,
    recolour: 1,
    litter: 0.45,
    fall: 0.4,
  },
  {
    at: 0.7,
    colour: 0xc02a18,
    second: 0xe85a1a,
    mix: 0.4,
    cover: 0.85,
    recolour: 1,
    litter: 0.8,
    fall: 0.8,
  },
  {at: 0.75, colour: 0xa82a18, cover: 0.35, recolour: 1, litter: 1, fall: 0.7},
  {at: 0.8, colour: 0xa82a18, cover: 0, recolour: 1, litter: 0.5, fall: 0.1},
  {at: 0.85, colour: 0xa82a18, cover: 0, recolour: 1, litter: 0},
  {at: 0.92, colour: 0xc4d86a, cover: 0, recolour: 1},
  {at: 1, colour: 0xc4d86a, cover: 0, recolour: 1},
];

/** Ginkgos: in leaf once the lingering snow has gone, gold in autumn, and
 * the whole crown comes down within days. */
const GINKGO: Key[] = [
  {at: 0, colour: 0xc8e060, cover: 0, recolour: 1},
  {at: 0.095, colour: 0xc8e060, cover: 0, recolour: 1},
  {at: 0.135, colour: 0xc8e060, cover: 0.45, recolour: 0.9},
  {at: 0.175, colour: 0xa8d850, cover: 0.97, recolour: 0.75},
  {at: 0.22, colour: 0x8cc84c, cover: 1, recolour: 0.5},
  {at: 0.3, colour: 0x4f7a30, cover: 1, recolour: 0},
  {at: 0.5, colour: 0x4f7a30, cover: 1, recolour: 0},
  {at: 0.56, colour: 0xcfc830, cover: 1, recolour: 0.75},
  {
    at: 0.62,
    colour: 0xffd21a,
    second: 0xf0b410,
    mix: 0.4,
    cover: 1,
    recolour: 1,
    litter: 0.2,
    fall: 0.15,
  },
  {
    at: 0.68,
    colour: 0xffd21a,
    second: 0xf0b410,
    mix: 0.4,
    cover: 1,
    recolour: 1,
    litter: 0.55,
    fall: 0.35,
  },
  {at: 0.72, colour: 0xffd21a, cover: 0.85, recolour: 1, litter: 1, fall: 1},
  {at: 0.76, colour: 0xf0c418, cover: 0.12, recolour: 1, litter: 1, fall: 0.8},
  {at: 0.8, colour: 0xf0c418, cover: 0, recolour: 1, litter: 0.45},
  {at: 0.85, colour: 0xf0c418, cover: 0, recolour: 1, litter: 0},
  {at: 0.92, colour: 0xc8e060, cover: 0, recolour: 1},
  {at: 1, colour: 0xc8e060, cover: 0, recolour: 1},
];

/** The rest of the broadleaves: in leaf once the lingering snow has gone,
 * olive and russet in autumn, and bare through the winter. */
const OTHER: Key[] = [
  {at: 0, colour: 0x6a5a48, cover: 0, recolour: 1},
  {at: 0.095, colour: 0x6a5a48, cover: 0, recolour: 1},
  {at: 0.125, colour: 0x9ec04c, cover: 0.3, recolour: 0.9},
  {at: 0.15, colour: 0xb2d860, cover: 0.85, recolour: 0.8},
  {at: 0.18, colour: 0xa0d058, cover: 1, recolour: 0.7},
  {at: 0.23, colour: 0x84bc4c, cover: 1, recolour: 0.45},
  {at: 0.3, colour: 0x4f7a30, cover: 1, recolour: 0},
  {at: 0.5, colour: 0x4f7a30, cover: 1, recolour: 0},
  {
    at: 0.56,
    colour: 0x8c9a3a,
    second: 0x6a8030,
    mix: 0.5,
    cover: 1,
    recolour: 0.45,
  },
  {
    at: 0.63,
    colour: 0xa87a30,
    second: 0x7a8a34,
    mix: 0.45,
    cover: 1,
    recolour: 0.75,
    fall: 0.1,
  },
  {
    at: 0.7,
    colour: 0x9a6a2a,
    second: 0x7a7a30,
    mix: 0.4,
    cover: 0.8,
    recolour: 0.8,
    fall: 0.25,
  },
  {at: 0.75, colour: 0x7a5228, cover: 0.4, recolour: 0.9, fall: 0.2},
  {at: 0.78, colour: 0x6a5a48, cover: 0.06, recolour: 1},
  {at: 0.82, colour: 0x6a5a48, cover: 0, recolour: 1},
  {at: 0.9, colour: 0x6a5a48, cover: 0, recolour: 1},
  {at: 1, colour: 0x6a5a48, cover: 0, recolour: 1},
];

/** Pine, cedar and bamboo stay green: fresher at the tips in spring, a little
 * deeper in autumn and cold and dark in winter. */
const EVERGREEN: Key[] = [
  {at: 0, colour: 0x2a4636, cover: 1, recolour: 0.8},
  {at: 0.1, colour: 0x7ab048, cover: 1, recolour: 0.4},
  {at: 0.2, colour: 0x5f9040, cover: 1, recolour: 0.28},
  {at: 0.3, colour: 0x4f7a30, cover: 1, recolour: 0},
  {at: 0.5, colour: 0x4f7a30, cover: 1, recolour: 0},
  {at: 0.62, colour: 0x2a4a2a, cover: 1, recolour: 0.15},
  {at: 0.75, colour: 0x2a4636, cover: 1, recolour: 0.6},
  {at: 0.9, colour: 0x2a4636, cover: 1, recolour: 0.8},
  {at: 1, colour: 0x2a4636, cover: 1, recolour: 0.8},
];

/** Ferns: bright in spring, rust in autumn, dull straw through the winter. */
const FERN: Key[] = [
  {at: 0, colour: 0x7a6a44, cover: 1, recolour: 0.9},
  {at: 0.1, colour: 0x9ccf4a, cover: 1, recolour: 0.7},
  {at: 0.18, colour: 0x80b848, cover: 1, recolour: 0.5},
  {at: 0.27, colour: 0x4f7a30, cover: 1, recolour: 0},
  {at: 0.5, colour: 0x4f7a30, cover: 1, recolour: 0},
  {at: 0.56, colour: 0xa89a30, cover: 1, recolour: 0.55},
  {
    at: 0.64,
    colour: 0xa5642a,
    second: 0xc08030,
    mix: 0.4,
    cover: 1,
    recolour: 0.9,
  },
  {at: 0.72, colour: 0x8a5a2a, cover: 1, recolour: 0.95},
  {at: 0.8, colour: 0x70603c, cover: 1, recolour: 0.95},
  {at: 0.9, colour: 0x7a6a44, cover: 1, recolour: 0.9},
  {at: 1, colour: 0x7a6a44, cover: 1, recolour: 0.9},
];

const YEAR_OF: readonly Key[][] = [
  CHERRY,
  MAPLE,
  GINKGO,
  EVERGREEN,
  OTHER,
  FERN,
];

/** How far frost takes a crown, by kind, in full winter: the evergreens
 * wholly; what a broadleaf has left of its leaves, and the ferns, less. */
const GRIP = [0.6, 0.6, 0.6, 1, 0.65, 0.75] as const;

/** What a kind of tree looks like at a moment of the year. */
export interface LeafLook {
  /** Linear colour, and the colour of the cards that take the second. */
  colour: [number, number, number];
  second: [number, number, number];
  mix: number;
  cover: number;
  recolour: number;
  litter: number;
  fall: number;
}

const KEY_TABLES: readonly Keys[] = YEAR_OF.map(keys =>
  keys.map(key => [
    key.at,
    ...linear(key.colour),
    ...linear(key.second ?? key.colour),
    key.mix ?? 0,
    key.cover ?? 1,
    key.recolour ?? 0,
    key.litter ?? 0,
    key.fall ?? 0,
  ]),
);

const scratch: number[] = [];

/** A kind's look at `phase` of the year (already shifted by the tree's
 * own offset, if it has one). */
export function leafAt(kind: Kind, phase: number): LeafLook {
  const v = through(KEY_TABLES[kind]!, phase, scratch);
  return {
    colour: [v[0]!, v[1]!, v[2]!],
    second: [v[3]!, v[4]!, v[5]!],
    mix: v[6]!,
    cover: v[7]!,
    recolour: v[8]!,
    litter: v[9]!,
    fall: v[10]!,
  };
}

/** How the table is laid out for the shaders: this many samples round the
 * year, and for each kind three rows of them. */
export const TABLE_WIDTH = 96;
export const TABLE_ROWS = KINDS * 3;

/**
 * The curves sampled round the year, RGBA floats, TABLE_WIDTH across and
 * TABLE_ROWS down. Kind k's rows are 3k, 3k+1 and 3k+2:
 * colour and cover; second colour and mix; recolour, litter, fall, grip.
 * The last column is the first again, so that a read just past the end of the
 * year wraps without a seam.
 */
export function seasonTable(): Float32Array {
  const out = new Float32Array(TABLE_WIDTH * TABLE_ROWS * 4);
  for (let kind = 0; kind < KINDS; kind++) {
    for (let x = 0; x < TABLE_WIDTH; x++) {
      const look = leafAt(kind as Kind, x / TABLE_WIDTH);
      const row = (r: number): number => ((kind * 3 + r) * TABLE_WIDTH + x) * 4;
      out.set([...look.colour, look.cover], row(0));
      out.set([...look.second, look.mix], row(1));
      out.set([look.recolour, look.litter, look.fall, GRIP[kind]!], row(2));
    }
  }
  return out;
}

// --- Other things that follow the year -------------------------------------

/** How much snow sits on the crowns, 0..1: it comes in the first days of
 * winter and is gone just before spring, before the roofs' and the ground's
 * (as it falls off a bough at the first thaw). */
export function crownSnow(phase: number): number {
  const p = wrapPhase(phase);
  if (p < 0.75) return 0;
  if (p < 0.79) return ease((p - 0.75) / 0.04);
  if (p < 0.96) return 1;
  if (p < 0.995) return 1 - ease((p - 0.96) / 0.035);
  return 0;
}

/**
 * How much snow lies on the ground, 0..1, which the ground's shader turns
 * into where it lies: at 1 everything but a thawed ring round the buildings
 * and along the paths and shores, and as it falls it goes from those places
 * outward in ragged patches. It settles over the first days of winter, starts
 * to thaw late in it, and lingers in patches into the first days of spring
 * (Erik liked the snow that lingers in spring).
 */
/** When the last of the snow that lingers into spring is gone from the
 * ground, and so when the flowers start to open and the butterflies come out:
 * not through it (Erik: the flowers came before the snow was gone). */
const THAWED = 0.08;

const GROUND_SNOW: Keys = [
  [0, 0.42],
  [0.035, 0.2],
  [THAWED, 0],
  [0.748, 0],
  [0.785, 1],
  [0.95, 1],
  [1, 0.42],
];

export function groundSnow(phase: number): number {
  return through(GROUND_SNOW, phase, [])[0]!;
}

/** And on the roofs, props and rocks: it slides off and melts before the
 * ground's, and is gone by spring. */
const ROOF_SNOW: Keys = [
  [0, 0],
  [0.75, 0],
  [0.785, 1],
  [0.945, 1],
  [0.992, 0],
  [1, 0],
];

export function roofSnow(phase: number): number {
  return through(ROOF_SNOW, phase, [])[0]!;
}

/** How hard it snows, 0..1: from the eve of winter, lighter for a while in
 * the middle of it, and over before the thaw. */
const SNOWFALL: Keys = [
  [0, 0],
  [0.737, 0],
  [0.765, 1],
  [0.84, 1],
  [0.87, 0.45],
  [0.9, 0.9],
  [0.935, 0.9],
  [0.965, 0],
  [1, 0],
];

export function snowfall(phase: number): number {
  return through(SNOWFALL, phase, [])[0]!;
}

export interface Tint {
  /** Linear colour. */
  colour: [number, number, number];
  /** How far the grass or reed takes it, 0..1. */
  amount: number;
}

/** The grass: fresh and light in spring, as it is in summer, golden and
 * dry in autumn, muted and pale through the winter. */
const GRASS: Keys = [
  [0, ...linear(0x86b84c), 0.22],
  [0.12, ...linear(0x86b84c), 0.22],
  [0.26, ...linear(0x86b84c), 0],
  [0.5, ...linear(0x9a8a3c), 0],
  [0.58, ...linear(0x8a7e3a), 0.38],
  [0.66, ...linear(0x857a38), 0.55],
  [0.76, ...linear(0x8f8350), 0.58],
  [0.84, ...linear(0x8a8366), 0.5],
  [0.93, ...linear(0x8a8366), 0.5],
  [1, ...linear(0x86b84c), 0.22],
];

/** Reeds and tall grass: pale new green, then dry from autumn on. */
const REED: Keys = [
  [0, ...linear(0xb8c878), 0.35],
  [0.12, ...linear(0xb8c878), 0.35],
  [0.26, ...linear(0xb8c878), 0],
  [0.5, ...linear(0xb08a3a), 0],
  [0.6, ...linear(0xb08a3a), 0.7],
  [0.7, ...linear(0xb89a50), 0.9],
  [0.8, ...linear(0xc2ae7a), 0.95],
  [0.93, ...linear(0xc2ae7a), 0.95],
  [1, ...linear(0xb8c878), 0.35],
];

function tintOf(keys: Keys, phase: number): Tint {
  const v = through(keys, phase, []);
  return {colour: [v[0]!, v[1]!, v[2]!], amount: v[3]!};
}

export function grassTint(phase: number): Tint {
  return tintOf(GRASS, phase);
}

export function reedTint(phase: number): Tint {
  return tintOf(REED, phase);
}

/** The share of the meadow's flowers that are open: all of them by the time
 * the cherries are out, a few in summer. */
const BLOOM: Keys = [
  [0, 0],
  [THAWED, 0],
  [0.125, 1],
  [0.2, 0.9],
  [0.3, 0.5],
  [0.42, 0.35],
  [0.52, 0.2],
  [0.62, 0.04],
  [0.7, 0],
  [1, 0],
];

/** And the share of the spring flowers, which come on top of those and are
 * gone by summer. */
const SPRING_BLOOM: Keys = [
  [0, 0],
  [THAWED, 0],
  [0.12, 1],
  [0.18, 1],
  [0.27, 0],
  [1, 0],
];

export function meadowBloom(phase: number): number {
  return through(BLOOM, phase, [])[0]!;
}

export function springBloom(phase: number): number {
  return through(SPRING_BLOOM, phase, [])[0]!;
}

/** The share of the butterflies on the wing: none in the snow. */
const WINGS: Keys = [
  [0, 0],
  [THAWED, 0],
  [0.13, 0.9],
  [0.2, 1],
  [0.45, 1],
  [0.56, 0.5],
  [0.66, 0],
  [1, 0],
];

export function butterflyShare(phase: number): number {
  return through(WINGS, phase, [])[0]!;
}

/**
 * How far the light has turned to winter's, 0..1: paler and cooler, so that
 * snow in the sun comes out white and not the colour of the low warm sun. It
 * comes in over the first days of winter and goes before spring, as the snow
 * does, and is nothing in the other seasons.
 */
export function winterLight(phase: number): number {
  const p = wrapPhase(phase);
  if (p < 0.75) return 0;
  if (p < 0.8) return ease((p - 0.75) / 0.05);
  if (p < 0.96) return 1;
  return 1 - ease((p - 0.96) / 0.04);
}

/** Everything the shaders and layers need at a tick, in one place. */
export interface YearLook {
  phase: number;
  crownSnow: number;
  /** How much snow lies on the ground, and on the roofs, 0..1. */
  groundSnow: number;
  roofSnow: number;
  /** How hard it snows, 0..1. */
  snowfall: number;
  winterLight: number;
  grass: Tint;
  reed: Tint;
  bloom: number;
  springBloom: number;
  butterflies: number;
  /** Whether any kind is shedding petals or leaves at all just now: spring's
   * first part and most of autumn. */
  sheds: boolean;
}

export function yearLook(tick: number): YearLook {
  const phase = yearPhase(tick);
  return {
    phase,
    crownSnow: crownSnow(phase),
    groundSnow: groundSnow(phase),
    roofSnow: roofSnow(phase),
    snowfall: snowfall(phase),
    winterLight: winterLight(phase),
    grass: grassTint(phase),
    reed: reedTint(phase),
    bloom: meadowBloom(phase),
    springBloom: springBloom(phase),
    butterflies: butterflyShare(phase),
    sheds: phase < 0.3 || (phase > 0.55 && phase < 0.82),
  };
}
