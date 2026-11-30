/**
 * Unit recipes are plain data too: a body from the pack, a pose, and what it
 * wears and holds. Lengths are metres in the character's own space: it
 * faces +z, +y is up, and its left hand is on the +x side.
 */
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

export interface Item {
  /** A piece of the pack, a code-built block with its size, or a fish of
   * this length held by the tail. */
  fish?: number;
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
  surface?: Surface;
}

export interface UnitRecipe {
  key: string;
  name: string;
  body: string;
  pose: Pose;
  items: readonly Item[];
  /** A small owner's banner on the back, for soldiers. */
  banner?: boolean;
  /** Rides a horse. */
  mounted?: boolean;
}
