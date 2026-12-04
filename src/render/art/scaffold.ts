/**
 * The scaffold round a building going up: bamboo poles between timber corner
 * posts, lashed with dark rope, with planks to stand on, braces and ladders.
 *
 * It is fitted to the building's own bulk (massing.ts), not to its footprint:
 * the poles stand a step outside the widest the walls and eaves get, and stop
 * where the roof begins to close. A tower over a wider hall gets a tier of its
 * own, whose poles stand on the roof below. A lift is a person and a little
 * high, so the frame is sized to the people who climb it.
 */
import {block, piece, pole} from '../../../tools/art/recipes/kit.ts';
import type {Part, Vec3} from '../../../tools/art/recipes/types.ts';
import {massOver, type Heights, type Mass} from './massing.ts';

/** Deck to deck, in metres. */
export const LIFT = 1.8;
/** Poles stand this far from what they are put up round. */
const CLEAR = 0.35;
/** The most between two poles. */
const BAY = 1.8;
/** The bulk is asked for at heights this far apart. */
const STEP = 0.2;
/** A tier ends where the bulk has drawn in by more than this on a side. */
const DRAWN_IN = 0.7;
/** A tier lower than this is not put up. */
const LEAST = 1.6;
/** The poles may stand this far past the footprint, no more. */
const PAST = 0.15;
/** Below this the art's shader sets a vertex on the ground, wherever that is
 * (FOOTING_BOTTOM in artMaterial.ts): a pole from here stands on a slope. */
const PLANTED = -2.2;

const LADDER = {piece: 'SM_Prop_Ladder_01', long: 3};

/** One ring of poles: its lines, in metres about the middle, where it starts
 * (0 on the ground) and the height of its last tie. */
export interface Tier {
  west: number;
  east: number;
  north: number;
  south: number;
  foot: number;
  top: number;
}

/** The rings a building of these heights is put up in, lowest first, on a
 * footprint `half` metres to each side. */
export function scaffoldTiers(heights: Heights, half: number): Tier[] {
  const whole = massOver(heights, 0.6);
  if (!whole) return [];
  const most = half + PAST;
  const round = (mass: Mass, foot: number, top: number): Tier => ({
    west: Math.max(-most, mass.west - CLEAR),
    east: Math.min(most, mass.east + CLEAR),
    north: Math.max(-most, mass.north - CLEAR),
    south: Math.min(most, mass.south + CLEAR),
    foot,
    top,
  });
  const keeps = (mass: Mass, higher: Mass | null): boolean =>
    higher !== null &&
    higher.west - mass.west <= DRAWN_IN &&
    mass.east - higher.east <= DRAWN_IN &&
    higher.north - mass.north <= DRAWN_IN &&
    mass.south - higher.south <= DRAWN_IN;
  const tiers: Tier[] = [];
  // Over a person's head, or over half of something lower: what stands in a
  // yard is not scaffolded.
  let from = Math.min(LIFT, whole.top * 0.55);
  let foot = 0;
  for (;;) {
    const mass = massOver(heights, from);
    if (!mass) break;
    let top = from;
    while (keeps(mass, massOver(heights, top + STEP))) top += STEP;
    if (top - foot >= LEAST) tiers.push(round(mass, foot, top));
    // Up past the roof, to where walls stand straight again for most of a
    // lift, if they do.
    let next = top + STEP;
    for (;;) {
      const here = massOver(heights, next);
      if (!here) return tiers.length > 0 ? tiers : [round(whole, 0, LEAST)];
      if (keeps(here, massOver(heights, next + LIFT * 0.8))) break;
      next += STEP;
    }
    foot = from = next;
  }
  return tiers.length > 0 ? tiers : [round(whole, 0, LEAST)];
}

/** How high the scaffold of these tiers stands, pole tops and all. */
export function scaffoldTop(tiers: readonly Tier[]): number {
  return Math.max(0, ...tiers.map(t => t.top)) + 0.9;
}

/** Numbers that look random, the same each time for a seed. */
function random(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One side of a ring: from a corner, along a unit direction, and the way
 * out from the building. */
interface Side {
  from: readonly [number, number];
  along: readonly [number, number];
  out: readonly [number, number];
  length: number;
}

function sidesOf({west, east, north, south}: Tier): Side[] {
  return [
    // South first: it faces the camera, and takes the ladders.
    {from: [west, south], along: [1, 0], out: [0, 1], length: east - west},
    {from: [east, south], along: [0, -1], out: [1, 0], length: south - north},
    {from: [east, north], along: [-1, 0], out: [0, -1], length: east - west},
    {from: [west, north], along: [0, 1], out: [-1, 0], length: south - north},
  ];
}

/** The scaffold of a building with these heights, as parts. */
export function scaffoldParts(
  heights: Heights,
  half: number,
  seed: number,
): Part[] {
  const rnd = random(seed);
  const parts: Part[] = [];
  const under = (x: number, z: number): number => {
    const column = Math.floor((x + half) / heights.cell);
    const row = Math.floor((z + half) / heights.cell);
    if (
      column < 0 ||
      row < 0 ||
      column >= heights.side ||
      row >= heights.side
    ) {
      return 0;
    }
    return heights.top[row * heights.side + column]!;
  };
  for (const tier of scaffoldTiers(heights, half)) {
    // Where the planks lie, and a last tie where the poles go on past them.
    const decks: number[] = [];
    for (let y = tier.foot + LIFT; y <= tier.top + 0.25; y += LIFT) {
      decks.push(y);
    }
    const ties = [...decks];
    if (tier.top - (decks.at(-1) ?? tier.foot) > 0.9) ties.push(tier.top);
    // A ring that stands on a roof is tied at its foot too.
    if (tier.foot > 0) ties.unshift(tier.foot + 0.3);
    const sides = sidesOf(tier);
    for (const [s, side] of sides.entries()) {
      const {from, along, out, length} = side;
      const at = (far: number, off = 0, y = 0): Vec3 => [
        from[0] + along[0] * far + out[0] * off,
        y,
        from[1] + along[1] * far + out[1] * off,
      ];
      const bays = Math.max(1, Math.ceil(length / BAY));
      const bay = length / bays;
      // Each side sets its first corner's post; the next side sets its last.
      for (let i = 0; i < bays; i++) {
        const [x, , z] = at(i * bay);
        const stands = under(x, z);
        // On the ground, or on the roof below; not on a finial.
        const foot =
          tier.foot === 0 || stands < 0.05
            ? PLANTED
            : Math.min(stands, tier.foot + 0.4) - 0.15;
        const top = tier.top + 0.35 + rnd() * 0.5;
        parts.push(
          i === 0
            ? pole([x, foot, z], [x, top, z], 0.13, 'wood')
            : pole([x, foot, z], [x, top, z], 0.08 + rnd() * 0.02, 'bamboo'),
        );
        for (const y of ties) {
          parts.push(
            block(
              'box',
              'rope',
              at(i * bay, 0.04, y - 0.07),
              [0.17, 0.12, 0.17],
            ),
          );
        }
      }
      // The ledgers, lashed outside the poles and run on past the corners;
      // those of the sides next to each other lie one on the other.
      for (const y of ties) {
        const level = y + (s % 2 === 0 ? 0.04 : -0.04);
        parts.push(
          pole(
            at(-0.15 - rnd() * 0.15, 0.09, level),
            at(length + 0.15 + rnd() * 0.15, 0.09, level),
            0.07,
            'bamboo',
          ),
        );
      }
      // Planks on most bays of each deck, between the poles and the wall.
      for (const y of decks) {
        for (let i = 0; i < bays; i++) {
          if (rnd() > 0.65) continue;
          const turn = along[0] === 0 ? 90 : 0;
          parts.push(
            block(
              'box',
              'wood',
              at((i + 0.5) * bay, -0.19, y + 0.04),
              [bay + 0.15, 0.04, 0.26],
              turn,
            ),
          );
        }
      }
      // A brace across the side, leaning the other way on the next.
      const rise = tier.top - tier.foot - 0.3;
      const run = Math.min(length, rise);
      const low = tier.foot === 0 ? 0.15 : tier.foot + 0.3;
      const [a, b] = s % 2 === 0 ? [0, run] : [length, length - run];
      parts.push(
        pole(at(a, 0.16, low), at(b, 0.16, low + rise), 0.07, 'bamboo'),
      );
    }
    // Ladders up the south side, lift by lift, each leaning the other way.
    const south = sides[0]!;
    const climbs = [tier.foot === 0 ? -0.1 : tier.foot - 0.3, ...decks];
    for (let k = 0; k + 1 < climbs.length; k++) {
      const lean = k % 2 === 0 ? 14 : -14;
      const high = climbs[k + 1]! + 0.45 - climbs[k]!;
      const far = south.length * (k % 2 === 0 ? 0.62 : 0.74);
      parts.push({
        ...piece(
          LADDER.piece,
          [south.from[0] + far, climbs[k]!, south.from[1] + 0.2],
          0,
          [1, high / LADDER.long / Math.cos((lean * Math.PI) / 180), 1],
        ),
        tilt: [0, lean],
      });
    }
  }
  return parts;
}
