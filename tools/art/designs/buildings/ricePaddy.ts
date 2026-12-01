/**
 * Rice paddy (M, tier I): three flooded plots in earth banks, planted in
 * rows, and a farmer's shed on a dry yard in the north-east corner. The shed
 * is open to the south, and a wide bank leads from it to the south edge.
 *
 * The tell is the patchwork: each plot is at its own stage, so the water, the
 * green rows and the ripening heads all show from the game camera.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, Surface} from '../../recipes/types.ts';

/** West, east, north and south limits, in metres. */
type Rect = readonly [number, number, number, number];

/** Height of the banks, and of the shed's yard just under them. */
const BANK = 0.22;
const YARD = 0.21;

/** A box of one surface that fills a rectangle from the ground up. */
function slab(
  surface: 'earth' | 'mud' | 'water' | 'ice',
  [west, east, north, south]: Rect,
  height: number,
): Part {
  return block(
    'box',
    surface,
    [(west + east) / 2, 0, (north + south) / 2],
    [east - west, height, south - north],
  );
}

interface Crop {
  piece: string;
  scale: number;
  /** Plants east to west, and rows north to south. */
  across: number;
  rows: number;
  /** In place of the plant's own materials. */
  surface?: Surface;
  /** The share of the plants that stand, all where left out. A reaped field
   * goes row by row from the north; one that a storm thinned, all over. */
  share?: number;
  reaped?: boolean;
}

/** A plot: a rim of wet mud, the water (or ice, or bare earth), and its
 * crop in rows. */
function plot(
  bed: Rect,
  crop: Crop | null,
  flood: 'water' | 'earth' | 'ice',
): Part[] {
  const [west, east, north, south] = bed;
  const rim = 0.1;
  const margin = 0.34;
  const parts: Part[] = [
    slab('mud', bed, 0.05),
    slab(flood, [west + rim, east - rim, north + rim, south - rim], 0.07),
  ];
  if (!crop) return parts;
  const dx = (east - west - margin * 2) / (crop.across - 1);
  const dz = (south - north - margin * 2) / (crop.rows - 1);
  const all = crop.across * crop.rows;
  const stand = Math.round(all * (crop.share ?? 1));
  for (let row = 0; row < crop.rows; row++) {
    for (let i = 0; i < crop.across; i++) {
      const n = row * crop.across + i;
      if (crop.reaped ? n < all - stand : (n * 17) % all >= stand) continue;
      // A steady scatter, so the rows look planted by hand.
      const jitter = (row * 7 + i * 13) % 5;
      parts.push({
        ...piece(
          crop.piece,
          [
            west + margin + dx * i + (jitter - 2) * 0.02,
            0.03,
            north + margin + dz * row,
          ],
          // Nearly aligned, so that the rows hold from far off.
          (jitter - 2) * 12,
          crop.scale * (0.9 + jitter * 0.05),
        ),
        ...(crop.surface && {surface: crop.surface}),
      });
    }
  }
  return parts;
}

/** The shed: floor centre, and wall to wall, in metres. */
const SHED = {x: 2.45, z: -2.5, width: 2.2, depth: 1.8, height: 2.1};
const FRONT = SHED.z + SHED.depth / 2;

function shed(): Part[] {
  return [
    // Walls at the back and sides; the whole south front is the door.
    ...house({
      at: [SHED.x, YARD, SHED.z],
      size: [SHED.width, SHED.depth],
      height: SHED.height,
      front: [],
      back: ['plain'],
      left: ['plain'],
      right: ['plain'],
      rise: 1.15,
      eaves: [0.3, 0.35],
    }),
    // The beam over the opening.
    block(
      'box',
      'wood',
      [SHED.x, YARD + SHED.height - 0.2, FRONT],
      [SHED.width, 0.16, 0.14],
    ),
    // Last year's rice in straw bales, a seedling basket and a bucket.
    piece(
      'SM_Prop_StrawBag_Pile_01',
      [SHED.x + 0.45, YARD + 0.03, SHED.z + 0.25],
      0,
      0.6,
    ),
    piece('SM_Prop_Basket_01', [SHED.x - 0.65, YARD, FRONT - 0.3]),
    piece('SM_Prop_Basket_02', [SHED.x - 0.6, YARD, FRONT + 0.35], 15),
    piece('SM_Prop_Bucket_01', [SHED.x - 0.05, YARD, FRONT + 0.3], 30, 0.9),
  ];
}

/** The three plots, as [west, east, north, south]. */
const PLOTS: readonly [Rect, Rect, Rect] = [
  [-3.56, 0.75, -3.56, -0.3],
  [-3.56, 0.75, 0.02, 3.56],
  [1.35, 3.56, -0.85, 3.56],
];

/** What each plot grows, or nothing but water. */
type Crops = readonly [Crop | null, Crop | null, Crop | null];

function field(crops: Crops, flood: 'water' | 'earth' | 'ice'): Part[] {
  return [
    // The banks round the field.
    slab('earth', [-3.98, 3.98, -3.98, -3.56], BANK),
    slab('earth', [-3.98, 3.98, 3.56, 3.98], BANK),
    slab('earth', [-3.98, -3.56, -3.56, 3.56], BANK),
    slab('earth', [3.56, 3.98, -3.56, 3.56], BANK),
    // The wide bank the farmer walks, and one between the western plots.
    slab('earth', [0.75, 1.35, -3.56, 3.56], BANK),
    slab('earth', [-3.56, 0.75, -0.3, 0.02], BANK - 0.02),
    // The shed's dry yard.
    slab('earth', [1.35, 3.56, -3.56, -0.85], YARD),
    ...PLOTS.flatMap((bed, i) => plot(bed, crops[i]!, flood)),
    ...shed(),
  ];
}

const ricePaddy: BuildingRecipe = {
  key: 'ricePaddy',
  name: 'Rice paddy',
  size: 2,
  tell: 'flooded plots in banks, rice in rows',
  parts: field(
    [
      // Just planted: mostly water.
      {piece: 'SM_Env_Grass_Clump_01', scale: 0.24, across: 11, rows: 5},
      // Grown thick and green.
      {piece: 'SM_Env_Grass_Clump_01', scale: 0.55, across: 11, rows: 6},
      // Coming into ear.
      {piece: 'SM_Env_Rice_01', scale: 0.5, across: 4, rows: 9},
    ],
    'water',
  ),
};

/** How the whole field stands in the game's farming year (the game's
 * paddyLook says which, and when). */
export interface PaddyStage {
  field: 'water' | 'seedlings' | 'green' | 'ripe' | 'stubble' | 'frozen';
  /** How far the green rice has grown, 0..1. */
  grown: number;
  /** The share of the field's plants that stand, 0..1. */
  standing: number;
}

/** The paddy with every plot at one stage. The design above, each plot at its
 * own, is what the preview shows. */
export function paddyAt({field: at, grown, standing}: PaddyStage): Part[] {
  const crop = ((): Crop | null => {
    switch (at) {
      case 'water':
        return null;
      case 'seedlings':
        return {
          piece: 'SM_Env_Grass_Clump_01',
          scale: 0.2,
          across: 11,
          rows: 5,
        };
      case 'green':
        return {
          piece: 'SM_Env_Grass_Clump_01',
          scale: 0.28 + 0.3 * grown,
          across: 11,
          rows: 6,
        };
      case 'ripe':
        return {piece: 'SM_Env_Rice_01', scale: 0.52, across: 9, rows: 7};
      default:
        // Stubble, and the same under the winter's ice.
        return {
          piece: 'SM_Env_Grass_Clump_01',
          scale: 0.13,
          across: 11,
          rows: 6,
          surface: 'straw',
        };
    }
  })();
  const narrow = crop && at === 'ripe' ? {...crop, across: 4, rows: 9} : crop;
  const share = at === 'water' ? 0 : at === 'frozen' ? 1 : standing;
  const thinned = [crop, crop, narrow].map(
    c => c && {...c, share, reaped: at === 'ripe'},
  ) as [Crop | null, Crop | null, Crop | null];
  return field(
    thinned,
    at === 'frozen' ? 'ice' : at === 'stubble' ? 'earth' : 'water',
  );
}

export default ricePaddy;
