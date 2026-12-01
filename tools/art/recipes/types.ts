/**
 * Building and unit recipes are plain data: piece names from the pack and
 * where to put them. No geometry. Lengths are metres, measured from the
 * middle of the footprint at ground level; x is east, z is south (towards
 * the camera, and the side the door is on) and y is up. `turn` is degrees
 * about the up axis.
 */

/** One tile of the game's grid, in the pack's metres. */
export const METRES_PER_TILE = 4;

export type Vec3 = readonly [number, number, number];

export interface PiecePart {
  piece: string;
  at: Vec3;
  turn?: number;
  /** Degrees about the piece's own x and z axes, after the turn. */
  tilt?: readonly [number, number];
  scale?: number | Vec3;
  /** Cover the piece in a plain surface in place of its own materials. */
  surface?: Surface;
  /** Cover the tiled roof of a ready-made structure in this instead, to
   * suit a lower tier. */
  roofing?: RoofKind;
}

/** Tier I is thatch, II wooden shingles, III ceramic tile. */
export type RoofKind = 'thatch' | 'shingle' | 'tile';

/**
 * A gabled roof, built by code. Its ridge runs along x before the turn;
 * `at` is the middle of the eaves line.
 */
export interface RoofPart {
  roof: RoofKind;
  at: Vec3;
  turn?: number;
  /** Along the ridge, eave to eave across, and eaves to ridge. */
  size: Vec3;
  /**
   * The painted style's roof: deep thatch, a ridge beam that sweeps up at
   * both ends, ragged eaves and crossed timbers at the gables.
   */
  swept?: boolean;
  /** Pack material that closes the two gable triangles. */
  gable?: string;
}

/** What a code-built block is covered in. */
export type Surface =
  | 'earth'
  | 'mud'
  | 'clay'
  | 'charred'
  | 'water'
  | 'straw'
  | 'wood'
  | 'stone'
  | 'cutwood'
  | 'vermilion'
  | 'cloth'
  | 'ice';

/** The few shapes the pack has no piece for. `at` is the middle of the base. */
export interface BlockPart {
  block: 'box' | 'drum' | 'dome' | 'point';
  at: Vec3;
  turn?: number;
  /** Degrees about the block's own x and z axes; for logs lying down. */
  tilt?: readonly [number, number];
  /** Width, height, depth. */
  size: Vec3;
  surface: Surface;
  /** A room's dark inside (kit.ts darkRoom). */
  darkRoom?: boolean;
}

/** A blue banner takes the owner's colour in the game. */
export interface FlagPart {
  flag: true;
  at: Vec3;
  turn?: number;
  height: number;
}

/**
 * A fish, built by code. `at` is the top of its tail; it hangs head down
 * with its side to the south. `tilt` lays it down.
 */
export interface FishPart {
  /** Nose to tail. */
  fish: number;
  at: Vec3;
  turn?: number;
  /** Degrees about its own x and z axes, after the turn. */
  tilt?: readonly [number, number];
}

export type Part = PiecePart | RoofPart | BlockPart | FlagPart | FishPart;

export interface BuildingRecipe {
  key: string;
  name: string;
  /** Footprint side in tiles: S 1, M 2, L 3. */
  size: 1 | 2 | 3;
  /** The one thing that tells this building apart. */
  tell: string;
  /** It stands on piles the game drives, with no footing of earth under
   * it and no pad while it is built. */
  onPiles?: true;
  /** Where the smoke leaves it while it works, in metres. */
  smoke?: Vec3;
  parts: readonly Part[];
}
