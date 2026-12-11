/**
 * The wild animals the view draws for company: what each is, how big, and
 * how fast the pack's clips carry it. View only; the sim never hears of them
 * (wander.ts is where they live, art/wildlifeKit.ts bakes them).
 *
 * The models are Quaternius's (docs/rebuild/art.md, "The other animals"): the
 * pack names them Deer, Stag and Fox, and they are read from the private art
 * folder, never committed.
 */
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';

export const WILD_KINDS = ['deer', 'stag', 'fox'] as const;
export type WildKind = (typeof WILD_KINDS)[number];

/** What the animal does. A pose is a clip, played at a rate of its own. */
export type Pose = 'stand' | 'graze' | 'walk' | 'run';

/** The clip each pose plays (the pack's names, shared by all three). */
export const CLIP_OF: Readonly<Record<Pose, string>> = {
  stand: 'Idle',
  graze: 'Eating',
  walk: 'Walk',
  run: 'Gallop',
};

/** The clips a kit bakes, in this order. */
export const WILD_CLIPS: readonly string[] = Object.values(CLIP_OF);

interface Kind {
  /** The pack's file, under /animals/. */
  file: 'Deer' | 'Stag' | 'Fox';
  /**
   * Metres to a unit of the model, so that the back stands as high as a real
   * one's: a sika or fallow deer's 0.95 m, a stag's 1.1 m, a fox's 0.40 m, of
   * the 2.99, 3.10 and 2.37 units that the models' backs measure (a ray down
   * through the model's origin, at rest).
   */
  metresPerUnit: number;
  /**
   * How fast the clip carries the model when played as it is, in units a
   * second: measured as the speed of the planted feet in the body's frame
   * (the feet's IK targets, where they are lowest).
   */
  clipSpeed: Readonly<Record<'walk' | 'run', number>>;
  /**
   * How much faster than made the clip is played. The pack's strides are
   * short for the pace the game is played at, where a person walks four
   * metres a second; legs turn quicker on a smaller animal, too.
   */
  rate: Readonly<Record<'walk' | 'run', number>>;
  /** Tiles a person may come within before it bolts. */
  startle: number;
}

export const KIND: Readonly<Record<WildKind, Kind>> = {
  deer: {
    file: 'Deer',
    metresPerUnit: 0.95 / 2.99,
    clipSpeed: {walk: 2.32, run: 10.41},
    rate: {walk: 1.4, run: 1.7},
    startle: 3.5,
  },
  stag: {
    file: 'Stag',
    metresPerUnit: 1.1 / 3.1,
    clipSpeed: {walk: 2.32, run: 10.41},
    rate: {walk: 1.4, run: 1.6},
    startle: 4,
  },
  fox: {
    file: 'Fox',
    metresPerUnit: 0.4 / 2.37,
    clipSpeed: {walk: 2.28, run: 8.56},
    rate: {walk: 2, run: 2.3},
    startle: 3,
  },
};

/** How much faster than the clip as made each pose plays. */
export function clipRate(kind: WildKind, pose: Pose): number {
  return pose === 'walk' || pose === 'run' ? KIND[kind].rate[pose] : 1;
}

/** Tiles a second it goes in a gait, with no sliding of the feet. */
export function gaitSpeed(kind: WildKind, gait: 'walk' | 'run'): number {
  const k = KIND[kind];
  return (k.clipSpeed[gait] * k.rate[gait] * k.metresPerUnit) / METRES_PER_TILE;
}

/** Model units to tiles, the scale the model is drawn at. */
export function tilesPerUnit(kind: WildKind): number {
  return KIND[kind].metresPerUnit / METRES_PER_TILE;
}
