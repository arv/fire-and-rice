/**
 * Rice paddy (M, tier I): three plots between low banks of earth, grassed on
 * top, and a farmer's shed on a dry yard in the north-east corner. The shed
 * is open to the south, and a wide bank leads from it to the south edge.
 *
 * The banks and the rice are built by code (lib/field.ts): the rice is hills
 * of a few leaves, in rows, that change with the year. Bright young shoots
 * stand in the water in spring; by late summer the leaves have closed over
 * it; in autumn the ears hang gold and, reaped, the sheaves dry on a rack;
 * in winter the stubble stands in the mud and the straw is stacked. In the
 * game the water is drawn over this by a shader of its own
 * (src/render/art/paddyWater.ts), still and catching the sky; the preview
 * shows it as a flat colour.
 *
 * Upgrades show: an irrigation weir runs a stone-lined channel along the
 * middle bank with a sluice board to each plot, fed by a bamboo pipe;
 * fertilising heaps ash on the yard; and the scribe's survey leaves marked
 * stakes at the corners.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {Part, PlantRows, Rect, Ridge} from '../../recipes/types.ts';
import type {BuildingRecipe} from '../../recipes/types.ts';

/** The beds' height, the water's, and the yard's top. */
const BED = 0.07;
export const PADDY_WATER = 0.17;
const YARD = 0.28;

/** The three plots' beds, as [west, east, north, south]: each runs to the
 * middle of the banks round it, which cover its edges. The water is laid
 * over the same rectangles. */
export const PADDY_PLOTS: readonly [Rect, Rect, Rect] = [
  [-3.6, 1.05, -3.6, -0.14],
  [-3.6, 1.05, -0.14, 3.6],
  [1.05, 3.6, -0.85, 3.6],
];

/** The weir's channel along the top of the middle bank, and its water. */
export const PADDY_CHANNEL: Rect = [0.93, 1.17, -3.35, 3.35];
export const PADDY_CHANNEL_WATER = 0.335;

const OUTER = 3.6;
const MIDDLE = 1.05;
const DIVIDE = -0.14;
const YARD_SOUTH = -0.85;

function bank(
  from: readonly [number, number],
  to: readonly [number, number],
  top: number,
  base: number,
  height: number,
): Ridge {
  return {from, to, top, base, height};
}

const RIDGES: readonly Ridge[] = [
  // Round the field.
  bank([-OUTER, -OUTER], [OUTER, -OUTER], 0.3, 0.8, 0.3),
  bank([-OUTER, OUTER], [OUTER, OUTER], 0.3, 0.8, 0.3),
  bank([-OUTER, -OUTER], [-OUTER, OUTER], 0.3, 0.8, 0.3),
  bank([OUTER, -OUTER], [OUTER, OUTER], 0.3, 0.8, 0.3),
  // The wide bank the farmer walks, and the low one between the western
  // plots.
  bank([MIDDLE, -OUTER], [MIDDLE, OUTER], 0.5, 1, 0.3),
  bank([-OUTER, DIVIDE], [MIDDLE, DIVIDE], 0.26, 0.7, 0.26),
  // The shed's dry yard: a bank so wide its top is a floor.
  bank([2.35, -OUTER], [2.35, YARD_SOUTH], 2.4, 3, YARD),
];

/** How a plot stands. */
export type FieldStage =
  | 'water'
  | 'seedlings'
  | 'green'
  | 'ripe'
  | 'stubble'
  | 'frozen';

/** How the whole field stands in the game's farming year (the game's
 * paddyLook says which, and when), and what has been done to it. */
export interface PaddyStage {
  field: FieldStage;
  /** How far the green rice has grown, 0..1. */
  grown: number;
  /** The share of the field's plants that stand, 0..1. */
  standing: number;
  /** An irrigation weir. */
  weir?: boolean;
  /** Fertilising: ash kept on the yard. */
  ash?: boolean;
  /** The scribe has surveyed it. */
  surveyed?: boolean;
}

/** Banks, beds and the mud's colour through the year. */
const GROUND: Record<FieldStage, {grass: number; bed: number}> = {
  water: {grass: 0x66713a, bed: 0x4a3d2b},
  seedlings: {grass: 0x66713a, bed: 0x4a3d2b},
  green: {grass: 0x5a6a32, bed: 0x43392a},
  ripe: {grass: 0x86793f, bed: 0x5c4a33},
  stubble: {grass: 0x8a7a48, bed: 0x6b5a3f},
  frozen: {grass: 0x8a8676, bed: 0x5e5446},
};
const EARTH = 0x6b5236;

/** The rice in one plot at a stage, or none. */
function rice(
  bed: Rect,
  {field, grown, standing}: PaddyStage,
): PlantRows | null {
  const rows = {bed, floor: BED, margin: 0.55, spacing: [0.3, 0.25] as const};
  switch (field) {
    case 'water':
      return null;
    case 'seedlings':
      return {
        ...rows,
        blades: 4,
        height: 0.22,
        lean: 26,
        width: 0.05,
        foot: 0x6f9638,
        tip: 0xa8d256,
        share: standing,
      };
    case 'green':
      return {
        ...rows,
        blades: 5,
        height: 0.3 + 0.5 * grown,
        lean: 16 + 12 * grown,
        width: 0.04 + 0.02 * grown,
        foot: 0x355f1f,
        tip: grown > 0.7 ? 0x86a83e : 0x77a838,
        share: standing,
        stubble: 0x6f7a3c,
      };
    case 'ripe':
      return {
        ...rows,
        blades: 5,
        height: 0.78,
        lean: 20,
        droop: 55,
        width: 0.05,
        foot: 0x7c7834,
        tip: 0xc9a54a,
        ears: 0xdcb44f,
        share: standing,
        reaped: true,
        stubble: 0xb59a5c,
      };
    case 'stubble':
      return {...rows, ...STUBBLE, stubble: 0xa88f55};
    case 'frozen':
      return {...rows, ...STUBBLE, stubble: 0x8c7d5c};
  }
}

const STUBBLE = {
  blades: 0,
  height: 0,
  lean: 0,
  width: 0,
  foot: 0,
  tip: 0,
  share: 0,
};

/** A sheaf hung over the rack's bar: two halves of straw. */
function sheaf(x: number, y: number, z: number): Part[] {
  return [-1, 1].map(side => ({
    ...block(
      'box',
      'straw',
      [x, y - 0.42, z + side * 0.07],
      [0.15, 0.46, 0.08],
    ),
    tilt: [side * 14, 0] as const,
  }));
}

/** The hasa rack along the bank between the western plots, with this many
 * sheaves of the twelve it holds. The north plot is reaped first. */
function rack(sheaves: number): Part[] {
  const z = DIVIDE;
  const parts: Part[] = [];
  for (const x of [-3.0, -1.85, -0.7, 0.45]) {
    parts.push(block('drum', 'wood', [x, 0.1, z], [0.08, 1.45, 0.08]));
  }
  parts.push(block('box', 'wood', [-1.27, 1.42, z], [3.7, 0.06, 0.06]));
  for (let i = 0; i < sheaves; i++) {
    parts.push(...sheaf(-2.9 + i * 0.3, 1.42, z));
  }
  return parts;
}

/** A stack of straw, kept through the winter, capped with snow. */
function strawStack(x: number, z: number): Part[] {
  return [
    block('drum', 'straw', [x, BED, z], [0.7, 0.55, 0.7]),
    block('point', 'straw', [x, BED + 0.55, z], [0.82, 0.55, 0.82]),
    block('dome', 'cloth', [x, BED + 0.74, z], [0.48, 0.24, 0.48]),
  ];
}

/** The weir's channel: stones along the middle bank's top, a sluice board
 * to each plot, and the bamboo pipe at its head. */
function weir(): Part[] {
  const [west, east, north, south] = PADDY_CHANNEL;
  const parts: Part[] = [];
  // Dry-stone walls of field stones either side.
  const walls = Math.round((south - north) / 1.3);
  const step = (south - north) / walls;
  for (let i = 0; i < walls; i++) {
    const z = north + step * (i + 0.5);
    for (const [x, k] of [
      [west - 0.06, i],
      [east + 0.06, i + 1],
    ] as const) {
      parts.push(
        piece(
          `SM_Env_Wall_Rock_0${(k % 2) + 1}`,
          [x, 0.2, z],
          90 + (k % 2) * 180,
          [0.45, 0.32, 0.22],
        ),
      );
    }
  }
  // A board in a frame where the water goes into each plot.
  for (const [x, z, turn] of [
    [west - 0.12, -1.9, 90],
    [west - 0.12, 1.7, 90],
    [east + 0.12, 1.4, 90],
  ] as const) {
    parts.push(
      block('box', 'cutwood', [x, 0.12, z - 0.16], [0.06, 0.36, 0.06], turn),
      block('box', 'cutwood', [x, 0.12, z + 0.16], [0.06, 0.36, 0.06], turn),
      block('box', 'wood', [x, 0.16, z], [0.04, 0.2, 0.3]),
    );
  }
  parts.push(
    // The pipe brings the water in over the north bank.
    {
      ...block('drum', 'cutwood', [MIDDLE, 0.36, -3.55], [0.09, 0.9, 0.09]),
      tilt: [80, 0] as const,
    },
    block('box', 'cutwood', [MIDDLE, 0, -3.95], [0.07, 0.42, 0.07]),
  );
  return parts;
}

/** Ash for the fields, heaped on the yard under a straw lid. */
function ash(): Part[] {
  return [
    block('dome', 'stone', [1.75, YARD - 0.02, -1.35], [0.9, 0.3, 0.7]),
    block('dome', 'charred', [1.8, YARD - 0.02, -1.3], [0.5, 0.18, 0.4]),
    piece('SM_Prop_Basket_01', [2.45, YARD, -1.15], 20, 0.9),
  ];
}

/** The scribe's stakes at the field's corners, each with its paper tag. */
function survey(): Part[] {
  return [
    [-3.35, -3.35],
    [-3.35, 3.35],
    [3.35, 3.35],
  ].flatMap(([x, z]) => [
    block('box', 'cutwood', [x!, 0.2, z!], [0.05, 0.7, 0.05], 20),
    block('box', 'cloth', [x! + 0.04, 0.72, z!], [0.02, 0.18, 0.08], 20),
  ]);
}

/** The shed: floor centre, and wall to wall, in metres. */
const SHED = {x: 2.45, z: -2.55, width: 2.2, depth: 1.8, height: 2.1};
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
    piece('SM_Prop_Basket_02', [SHED.x - 0.6, YARD, FRONT + 0.3], 15),
    piece('SM_Prop_Bucket_01', [SHED.x + 0.15, YARD, FRONT + 0.35], 30, 0.9),
  ];
}

/** Whether a stage has water standing in the plots. */
export function flooded(field: FieldStage): boolean {
  return field === 'water' || field === 'seedlings' || field === 'green';
}

/** The paddy with each plot at a stage of its own (the preview's), or all at
 * one. `water` lays a flat sheet of it where it stands, for the preview; the
 * game draws its own. */
function field(
  stages: readonly [PaddyStage, PaddyStage, PaddyStage],
  water: boolean,
): Part[] {
  const whole = stages[0];
  const ground = GROUND[whole.field];
  const parts: Part[] = [
    {
      field: {
        seed: 7,
        beds: PADDY_PLOTS.map((rect, i) => ({
          rect,
          height: BED,
          colour: GROUND[stages[i]!.field].bed,
        })),
        ridges: RIDGES,
        grass: ground.grass,
        earth: EARTH,
        tufts: whole.field === 'frozen' ? 0.15 : 0.45,
        // A terrace on a slope, as the game stands it on its highest corner.
        skirt: {half: 4, run: 1.1, depth: 2.4},
        rows: PADDY_PLOTS.flatMap((bed, i) => rice(bed, stages[i]!) ?? []),
      },
    },
    ...shed(),
  ];
  if (water) {
    PADDY_PLOTS.forEach(([west, east, north, south], i) => {
      if (!flooded(stages[i]!.field)) return;
      parts.push(
        block(
          'box',
          'water',
          [(west + east) / 2, BED, (north + south) / 2],
          [east - west, PADDY_WATER - BED, south - north],
        ),
      );
    });
  }
  if (whole.field === 'ripe' && whole.standing < 1) {
    parts.push(...rack(Math.round((1 - whole.standing) * 12)));
  }
  if (whole.field === 'stubble') parts.push(...rack(12));
  if (whole.field === 'frozen') {
    parts.push(...strawStack(-2.6, 1.9), ...strawStack(-1.5, 2.6));
  }
  if (whole.weir) parts.push(...weir());
  if (whole.ash) parts.push(...ash());
  if (whole.surveyed) parts.push(...survey());
  return parts;
}

const ricePaddy: BuildingRecipe = {
  key: 'ricePaddy',
  name: 'Rice paddy',
  size: 2,
  tell: 'flooded plots in grassy banks, rice in rows',
  parts: field(
    [
      {field: 'seedlings', grown: 0, standing: 1},
      {field: 'green', grown: 0.75, standing: 1},
      {field: 'ripe', grown: 1, standing: 1},
    ],
    true,
  ),
};

/** The paddy with every plot at one stage, as the game draws it: without
 * the water, which it lays itself. */
export function paddyAt(stage: PaddyStage, water = false): Part[] {
  return field([stage, stage, stage], water);
}

export default ricePaddy;
