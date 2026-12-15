/**
 * Unit recipes are plain data too: a body from the pack, a pose, and what it
 * wears and holds. Lengths are metres in the character's own space: it
 * faces +z, +y is up, and its left hand is on the +x side.
 */
import type {Outfit} from '../lib/dress.ts';
import type {Headwear} from '../lib/headwear.ts';
import type {Surface, Vec3} from './types.ts';

export type BoneName =
  | 'head'
  | 'spine_03'
  | 'pelvis'
  | 'hand_l'
  | 'hand_r'
  | 'upperarm_l'
  | 'upperarm_r'
  | 'lowerarm_l'
  | 'lowerarm_r'
  | 'thigh_l'
  | 'thigh_r'
  | 'calf_l'
  | 'calf_r';

/** Where each limb points, from its joint to the next one down. */
export type Pose = Partial<Record<BoneName, Vec3>>;

/**
 * What a hand does.
 * - `fist` closes round a handle that stands or slopes, the thumb on top.
 * - `bar` closes with the wrist as the pose has it, palm down: over a level
 *   bar, or where the pose was made to fit what it holds.
 * - `clasp` bends against the side of a load, thumb on top.
 * - `under` bends under a load, palm up.
 * - `open` stays flat, as the pack has it.
 */
export type Grip = 'fist' | 'bar' | 'clasp' | 'under' | 'open';

export interface Item {
  /** A piece of the pack, a code-built block with its size, or a fish of
   * this length held by the tail. */
  fish?: number;
  /** The fisher's cast net, gathered (lib/castNet.ts). */
  net?: true;
  /** A watchtower's longbow, strung (lib/bow.ts). */
  bow?: true;
  /** A hat or a head cloth made by code (lib/headwear.ts), which sits on the
   * skull by itself: `at` is usually nothing. */
  wear?: Headwear;
  piece?: string;
  block?: 'box' | 'drum' | 'dome' | 'point';
  size?: Vec3;
  /** The bone it goes with. */
  on: BoneName;
  /** The piece's pivot, measured from the bone's joint once posed. */
  at: Vec3;
  /** Degrees about x, y and z, in the character's space. */
  rotate?: Vec3;
  scale?: number;
  /** How much of its width it keeps along its own x, which is from side to
   * side for a piece that is not turned (`rotate`): what the pack made for
   * its own wide head, drawn in to the one a villager has (lib/head.ts). */
  squeeze?: number;
  surface?: Surface;
  /** Draws out what of the piece lies below a height, in the piece's own
   * metres, this many times as far from that height: a longer shaft under a
   * head that stays the size it was, where `scale` would grow both. */
  drawn?: {below: number; times: number};
  /** Cuts off the piece's loose parts that nowhere reach above this height,
   * in the piece's own metres (lib/trim.ts). */
  above?: number;
  /** The same for parts that are nowhere below this height. */
  below?: number;
}

export interface UnitRecipe {
  key: string;
  name: string;
  body: string;
  pose: Pose;
  /** Dresses the pack's villager (lib/dress.ts). */
  outfit?: Outfit;
  items: readonly Item[];
  /** A hand with something on it makes a fist, and an empty one stays open,
   * unless this says otherwise. */
  hands?: Partial<Record<'hand_l' | 'hand_r', Grip>>;
  /** The owner's flag on the back (lib/backFlag.ts), for samurai. */
  banner?: boolean;
  /** Rides a horse. */
  mounted?: boolean;
  /** Other clothes that some of these people wear instead, with all they
   * have on them. They move alike, so the pose and the hands are the same. */
  others?: readonly Pick<UnitRecipe, 'outfit' | 'items'>[];
}
