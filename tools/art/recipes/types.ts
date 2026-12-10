/**
 * Building and unit recipes are plain data: piece names from the pack and
 * where to put them. No geometry. Lengths are metres, measured from the
 * middle of the footprint at ground level; x is east, z is south (towards
 * the camera, and the side the door is on) and y is up. `turn` is degrees
 * about the up axis.
 */
import type {Outline, Rows} from '../lib/outline.ts';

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
  /**
   * Multiply the piece's own textures by this colour (red, green and blue
   * factors, in linear light, which may pass 1). The pack's shading and
   * texture stay; only the hue and the lightness move.
   */
  tint?: readonly [number, number, number];
  /** Cover the tiled roof of a ready-made structure in this instead, to
   * suit a lower tier. */
  roofing?: RoofKind;
  /** Work is done at this: snow does not lie on it (kit.ts `bare`). */
  bare?: true;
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
  | 'bamboo'
  | 'rope'
  | 'vermilion'
  | 'cloth'
  | 'ice';

/** The few shapes the pack has no piece for. `at` is the middle of the base. */
export interface BlockPart {
  block: 'box' | 'drum' | 'dome' | 'point' | 'skirt';
  at: Vec3;
  turn?: number;
  /** Degrees about the block's own x and z axes; for logs lying down. */
  tilt?: readonly [number, number];
  /** Width, height, depth. */
  size: Vec3;
  surface: Surface;
  /** A room's dark inside (kit.ts darkRoom). */
  darkRoom?: boolean;
  /** Work is done at this: snow does not lie on it (kit.ts `bare`). */
  bare?: true;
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
  /** Work is done at this: snow does not lie on it (kit.ts `bare`). */
  bare?: true;
}

/** West, east, north and south limits, in metres. */
export type Rect = readonly [number, number, number, number];

/** Plants in rows, one hill to a place, standing on a bed. */
export interface PlantRows {
  plot: Outline;
  /** How the rows run in it. */
  rows: Rows;
  /** The bed's height, where the plants stand. */
  floor: number;
  /** Hill to hill across the rows, and along them. */
  spacing: readonly [number, number];
  /** How far in from the plot's edge the first hills stand. */
  margin: number;
  /** Leaves to a hill, their length, and how far they lean out, in
   * degrees from upright. */
  blades: number;
  height: number;
  lean: number;
  /** How wide a leaf is at its foot. */
  width: number;
  /** Colour at the foot of a leaf, and at its tip. */
  foot: number;
  tip: number;
  /** How far each leaf arches over along its length, in degrees. */
  arch: number;
  /** Ears of grain that hang from each hill, in this colour. */
  ears?: number;
  /** The share of hills that stand; the rest is stubble. A reaped field goes
   * row by row from one bank, a thinned one all over. */
  share?: number;
  reaped?: boolean;
  /** The colour of what is left where the hills are gone. */
  stubble?: number;
}

/** A field's ground and crop, built by code (lib/field.ts): one sheet of
 * earth laid on the ground, a bed in each plot inside low bunds, and plants in
 * rows, or tea hedges. */
export interface FieldPart {
  field: {
    seed: number;
    ground: {
      /** Half the footprint's side. */
      half: number;
      /** The bunds' top and the beds' floor, over the ground, in metres. */
      bank: number;
      bed: number;
      /** The plots, as dug: their edges wander a little. */
      plots: readonly Outline[];
      /** A dry yard, or tilled soil, at its height over the ground. */
      yard?: {rect: Rect; height: number};
    };
    /** The banks' grass, their earth sides, the beds' mud and the yard's
     * trodden earth. */
    grass: number;
    earth: number;
    mud: number;
    trodden: number;
    /** Grass tufts on the banks, as a share of the places that could have
     * one. */
    tufts: number;
    /** Spider lilies in flower among the tufts, in this colour. */
    flowers?: number;
    rows: readonly PlantRows[];
    /** Clipped hedges along lines of points, as tea is grown: their width
     * and height in metres, the body's colour, the leaves' and the new
     * leaves' on top, and how many leaves to each 12 cm of hedge. */
    hedges?: {
      lines: readonly (readonly (readonly [number, number])[])[];
      width: number;
      height: number;
      dark: number;
      light: number;
      flush: number;
      leaves: number;
    };
  };
}

export type Part =
  | PiecePart
  | RoofPart
  | BlockPart
  | FlagPart
  | FishPart
  | FieldPart;

/** One place a building's worker works at (`BuildingRecipe.post`). */
export interface WorkPlace {
  x: number;
  z: number;
  /** Degrees: 0 south, 90 east, 180 north. */
  face: number;
  /** How high its floor is there, in metres. */
  up?: number;
  /** Which of its trade's motions it makes here, from 0 (`workStyles` in
   * src/render/art/clips.ts). */
  work?: number;
  /** How long it stays in a round, the walk there included: 12 if left
   * out. */
  seconds?: number;
}

export interface BuildingRecipe {
  key: string;
  name: string;
  /** Footprint side in tiles: S 1, M 2, L 3. */
  size: 1 | 2 | 3;
  /** The one thing that tells this building apart. */
  tell: string;
  /** It stands on piles the game drives, or on stone of its own: no
   * footing of earth is put under it. */
  noFooting?: true;
  /** Where the smoke leaves it while it works, in metres. */
  smoke?: Vec3;
  /**
   * The fire the game draws while it works (src/render/art/forgeFire.ts), in
   * metres: the middle of the top of its bed of charcoal, the bed's length
   * east to west and width, how high its tallest flames reach, and how many
   * tongues of flame and sparks it has. The model holds only the charcoal.
   */
  hearth?: {
    at: Vec3;
    size: readonly [number, number];
    flame: number;
    tongues: number;
    sparks?: number;
  };
  /**
   * Where the worker stands while it works, in metres about the middle (east,
   * south), and the way it faces in degrees (0 south, 180 north). The sim
   * keeps it at the door; the view walks it in to here. Several are a round:
   * it works at each in turn, walking straight from one to the next, so leave
   * nothing in the way.
   */
  post?: WorkPlace | readonly WorkPlace[];
  /**
   * Where those at a watchtower's bows stand, one place each: on its deck at
   * the rail, facing out. The sim keeps them inside; the view stands them
   * here (src/render/lookouts.ts).
   */
  lookouts?: readonly WorkPlace[];
  /** The way up to them: where a climber stands at the ladder's foot and
   * where at its top, facing it (src/render/climbs.ts). */
  ladder?: readonly [WorkPlace, WorkPlace];
  /**
   * A field is dug, not raised: how it looks at each stage of that work, from
   * the plot marked out to the last before it is done. The game shows these in
   * place of the design rising inside a scaffold, and every design with a
   * field has them.
   */
  dug?: readonly (readonly Part[])[];
  parts: readonly Part[];
}
