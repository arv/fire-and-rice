import {
  boundsOf,
  smoothLine,
  type Outline,
  type Point,
  type Rows,
} from '../../lib/outline.ts';
/**
 * Rice paddy (M, tier I): four plots dug by hand, that wind round each other
 * between low banks of earth, rough with grass, and a farmer's shed on a dry yard in the north-east corner. The shed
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
 * middle bank with a sluice board to each plot, let in through a timber
 * sluice gate at the north edge, fed by a bamboo pipe;
 * fertilising heaps ash on the yard; and the scribe's survey leaves marked
 * stakes at the corners.
 *
 * While it is built it is none of these: `dug` shows the plots marked out and
 * dug one by one, dry and bare (the recipe's own `parts` are the preview's
 * show of several seasons at once, and are never a site's).
 */
import {digging, pegged} from '../../recipes/earthwork.ts';
import {block, house, logStack, piece, pole} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part, PlantRows} from '../../recipes/types.ts';

/** The beds' height over the ground, the water's, and the yard's: the field
 * lies on the ground, the water a hand over it inside low bunds. */
const BED = 0.05;
/** The beds' height, for whoever stands in them. */
export const PADDY_BED = BED;
export const PADDY_WATER = 0.13;
const YARD = 0.04;

const plot = (points: readonly Point[], rows: Rows): PaddyPlot => ({
  outline: smoothLine(points, true),
  rows,
});

export interface PaddyPlot {
  outline: Outline;
  rows: Rows;
}

/** The plots, as dug by hand: each follows the bank of the one before it, as
 * terraces follow a hillside, and the rice follows the banks. Three lie one
 * south of another, and a fourth down the east side. */
export const PADDY_PLOTS: readonly PaddyPlot[] = [
  plot(
    [
      [-3.75, -2.3],
      [-3.45, -3.35],
      [-2.4, -3.72],
      [-0.9, -3.5],
      [0.45, -3.7],
      [0.72, -3.3],
      [0.68, -2.1],
      [0.35, -1.72],
      [-0.7, -1.45],
      [-2.0, -1.75],
      [-3.3, -1.42],
      [-3.7, -1.65],
    ],
    {x: -1.4, z: -2.35, turn: Math.PI / 2 + 0.04, bow: -0.035},
  ),
  plot(
    [
      [-3.6, -1.2],
      [-3.2, -1.05],
      [-1.95, -1.38],
      [-0.65, -1.08],
      [0.35, -1.36],
      [0.6, -1.0],
      [0.68, 0.1],
      [0.48, 0.62],
      [-0.7, 0.95],
      [-2.0, 0.55],
      [-3.2, 0.9],
      [-3.72, 0.65],
      [-3.85, -0.3],
    ],
    {x: -1.5, z: -0.1, turn: Math.PI / 2 - 0.05, bow: 0.03},
  ),
  plot(
    [
      [-3.7, 1.15],
      [-3.2, 1.26],
      [-2.0, 0.92],
      [-0.7, 1.32],
      [0.45, 1.0],
      [0.7, 1.3],
      [0.85, 2.3],
      [1.05, 3.3],
      [0.6, 3.72],
      [-0.9, 3.5],
      [-2.3, 3.8],
      [-3.4, 3.55],
      [-3.8, 2.6],
    ],
    {x: -1.4, z: 2.3, turn: Math.PI / 2 + 0.06, bow: -0.03},
  ),
  plot(
    [
      [1.28, -0.2],
      [1.5, -0.6],
      [2.5, -0.75],
      [3.4, -0.6],
      [3.75, -0.1],
      [3.8, 1.0],
      [3.55, 2.1],
      [3.8, 3.2],
      [3.4, 3.7],
      [2.2, 3.55],
      [1.75, 3.3],
      [1.52, 2.3],
      [1.28, 1.1],
    ],
    {x: 2.5, z: 1.5, turn: 0.12, bow: -0.045},
  ),
];

/** The weir's channel along the top of the middle bank: its line, how wide
 * it is to each side, and its water. */
export const PADDY_CHANNEL: readonly Point[] = smoothLine(
  [
    [0.98, -3.9],
    [0.98, -3.55],
    [1.0, -2.4],
    [0.9, -1.2],
    [1.0, 0],
    [0.98, 1.2],
    [1.22, 2.4],
    [1.42, 3.6],
  ],
  false,
);
export const PADDY_CHANNEL_HALF = 0.12;
export const PADDY_CHANNEL_WATER = 0.27;

/** Where the channel is at a distance south, and the way it runs there, in
 * degrees as a part is turned. */
function onChannel(z: number): {x: number; turn: number} {
  const line = PADDY_CHANNEL;
  let i = 1;
  while (i < line.length - 1 && line[i]![1] < z) i++;
  const [ax, az] = line[i - 1]!;
  const [bx, bz] = line[i]!;
  const t = (z - az) / (bz - az);
  return {
    x: ax + (bx - ax) * t,
    turn: (Math.atan2(bx - ax, bz - az) * 180) / Math.PI,
  };
}

const BANK = 0.22;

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
  water: {grass: 0x55662a, bed: 0x4a3d2b},
  seedlings: {grass: 0x55662a, bed: 0x4a3d2b},
  green: {grass: 0x526428, bed: 0x43392a},
  ripe: {grass: 0x66722c, bed: 0x5c4a33},
  stubble: {grass: 0x76743a, bed: 0x6b5a3f},
  frozen: {grass: 0x8a8676, bed: 0x5e5446},
};
const EARTH = 0x6b5236;
const TRODDEN = 0x8a7352;

/** The rice in one plot at a stage, or none. */
function rice(
  {outline, rows: lie}: PaddyPlot,
  {field, grown, standing}: PaddyStage,
): PlantRows | null {
  const rows = {
    plot: outline,
    rows: lie,
    floor: BED,
    margin: 0.2,
    spacing: [0.26, 0.22] as const,
  };
  switch (field) {
    case 'water':
      return null;
    case 'seedlings':
      // Bunches of three or four young shoots, bright against the water.
      return {
        ...rows,
        blades: 4,
        height: 0.2,
        lean: 30,
        arch: 25,
        width: 0.03,
        foot: 0x5d8a2c,
        tip: 0xa9d25a,
        share: standing,
      };
    case 'green':
      // Long leaves arching out and over, closing over the water.
      return {
        ...rows,
        blades: 7,
        height: 0.32 + 0.48 * grown,
        lean: 26 + 10 * grown,
        arch: 40 + 20 * grown,
        width: 0.035 + 0.015 * grown,
        foot: 0x3c6a1f,
        tip: 0x93c246,
        share: standing,
        stubble: 0x6f7a3c,
      };
    case 'ripe':
      // Heavy: the leaves bowed over and the ears hanging, all of it gold.
      return {
        ...rows,
        blades: 8,
        height: 0.66,
        lean: 30,
        arch: 70,
        width: 0.035,
        foot: 0x847a36,
        tip: 0xc4a246,
        ears: 0xd8b250,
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
  arch: 0,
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

/** The hasa racks' posts, along the bank between the first two plots. */
export const PADDY_RACK: readonly Point[] = [
  [-3.2, -1.24],
  [-1.97, -1.56],
  [-0.67, -1.26],
  [0.4, -1.54],
];

/** The hasa rack, a bar from post to post, with this many sheaves of the
 * twelve it holds. The plots are reaped from the north. */
function rack(sheaves: number): Part[] {
  const parts: Part[] = [];
  for (const [x, z] of PADDY_RACK) {
    parts.push(block('drum', 'wood', [x, 0.1, z], [0.08, 1.45, 0.08]));
  }
  for (let i = 1; i < PADDY_RACK.length; i++) {
    const [ax, az] = PADDY_RACK[i - 1]!;
    const [bx, bz] = PADDY_RACK[i]!;
    const turn = (Math.atan2(az - bz, bx - ax) * 180) / Math.PI;
    parts.push(
      block(
        'box',
        'wood',
        [(ax + bx) / 2, 1.4 + i * 0.01, (az + bz) / 2],
        [Math.hypot(bx - ax, bz - az) + 0.12, 0.06, 0.06],
        turn,
      ),
    );
    for (let k = 0; k < 4 && (i - 1) * 4 + k < sheaves; k++) {
      const t = (k + 0.8) / 4.6;
      parts.push(...sheaf(ax + (bx - ax) * t, 1.42, az + (bz - az) * t));
    }
  }
  return parts;
}

/** Where the winter's straw stacks stand, in the south-west plot, and half
 * their width. */
export const PADDY_STACKS: readonly {x: number; z: number; half: number}[] = [
  {x: -2.7, z: 2.1, half: 0.35},
  {x: -1.6, z: 2.6, half: 0.35},
];

/** A stack of straw, kept through the winter, capped with snow. */
function strawStack({x, z, half}: (typeof PADDY_STACKS)[number]): Part[] {
  return [
    block('drum', 'straw', [x, BED, z], [half * 2, 0.55, half * 2]),
    block('point', 'straw', [x, BED + 0.55, z], [0.82, 0.55, 0.82]),
    block('dome', 'cloth', [x, BED + 0.74, z], [0.48, 0.24, 0.48]),
  ];
}

/** The weir's channel: stones along the middle bank's top, a sluice board
 * to each plot, and the gate at its head. */
function weir(): Part[] {
  // The walls start south of the gate, which holds the channel's head: their
  // long stones would reach past the north edge.
  const north = GATE_Z + 0.15;
  const south = PADDY_CHANNEL[PADDY_CHANNEL.length - 1]![1];
  const parts: Part[] = [];
  // Dry-stone walls of field stones either side.
  const walls = Math.round((south - north) / 0.9);
  const step = (south - north) / walls;
  for (let i = 0; i < walls; i++) {
    const z = north + step * (i + 0.5);
    const {x, turn} = onChannel(z);
    for (const side of [-1, 1]) {
      const k = i + (side > 0 ? 1 : 0);
      parts.push(
        piece(
          `SM_Env_Wall_Rock_0${(k % 2) + 1}`,
          [x + side * (PADDY_CHANNEL_HALF + 0.06), 0.14, z],
          90 + (k % 2) * 180 + turn,
          [0.33, 0.3, 0.22],
        ),
      );
    }
  }
  // A board in a frame where the water goes into each plot.
  for (const [z, side] of [
    [-2.4, -1],
    [-0.2, -1],
    [2.0, -1],
    [0.9, 1],
  ] as const) {
    const x = onChannel(z).x + side * (PADDY_CHANNEL_HALF + 0.12);
    parts.push(
      block('box', 'cutwood', [x, 0.12, z - 0.16], [0.06, 0.36, 0.06]),
      block('box', 'cutwood', [x, 0.12, z + 0.16], [0.06, 0.36, 0.06]),
      block('box', 'wood', [x, 0.16, z], [0.04, 0.2, 0.3]),
    );
  }
  parts.push(...headGate());
  return parts;
}

/** Where the sluice gate stands across the channel's head, at the north
 * edge beside the shed: away from the way the farmer goes in from the door
 * to the plots and the racks. And how wide its opening is. */
const GATE_Z = -3.68;
const GATE_HALF = 0.26;
/** The gate's crossbeam, a little under a person's shoulder. */
const GATE_TOP = 1.15;
/** Below this the art's shader brings a vertex down to the ground
 * (FOOTING_BOTTOM in src/render/art/artMaterial.ts), so that a post planted
 * from here stands on a slope as the scaffold's poles do. */
const PLANTED = -2.2;

/** A place `east` and `south` of the gate's middle, square to the channel,
 * and the turn of what stands square to it there. */
function byGate(
  east: number,
  south: number,
  y = 0,
): {at: [number, number, number]; turn: number} {
  const {x, turn} = onChannel(GATE_Z);
  const r = (turn * Math.PI) / 180;
  return {
    at: [
      x + Math.cos(r) * east + Math.sin(r) * south,
      y,
      GATE_Z - Math.sin(r) * east + Math.cos(r) * south,
    ],
    turn,
  };
}

/** The sluice gate where the water comes in: two timber posts either side of
 * the channel, a beam across their tops, and boards slid down between them,
 * held a hand off the bed by the pole through the beam. A bamboo pipe brings
 * the water along the north bank from the west, on a prop, and pours it in
 * above the gate. */
function headGate(): Part[] {
  const parts: Part[] = [];
  for (const side of [-1, 1]) {
    const {at, turn} = byGate(side * GATE_HALF, 0, -0.12);
    const [px, , pz] = at;
    parts.push(
      piece('SM_Bld_Fence_End_01', at, turn, [0.9, 1.3, 0.9]),
      // Its foot, down to the ground however it lies.
      pole([px, PLANTED, pz], [px, 0, pz], 0.12, 'cutwood', 'box'),
    );
  }
  const beam = byGate(0, 0, GATE_TOP);
  const lift = byGate(0, 0.02, 0.55);
  const grip = byGate(0, 0.02, GATE_TOP + 0.35);
  const spout = byGate(-0.05, -0.16, 0.62).at;
  const inlet = byGate(-0.8, -0.2, 0.74).at;
  const [propX, , propZ] = byGate(-0.62, -0.2).at;
  parts.push(
    piece('SM_Gen_Prop_Plank_01', beam.at, beam.turn, [0.42, 1.3, 0.8]),
    // The boards, stood on edge across the channel.
    ...[0.26, 0.5].map((y): Part => {
      const board = byGate(0, 0, y);
      return {
        ...piece(
          'SM_Gen_Prop_Plank_02',
          board.at,
          board.turn,
          [0.28, 0.9, 0.9],
        ),
        tilt: [90, 0],
      };
    }),
    // The pole that lifts them, and its grip over the beam.
    block('box', 'cutwood', lift.at, [0.05, 0.95, 0.05], lift.turn),
    block('box', 'cutwood', grip.at, [0.3, 0.05, 0.05], grip.turn),
    // The pipe, on a prop.
    pole(inlet, spout, 0.09, 'cutwood'),
    pole([propX, PLANTED, propZ], [propX, 0.7, propZ], 0.06, 'cutwood', 'box'),
  );
  return parts;
}

/** The weir going in, on a field that stays as it was: the channel's line
 * pegged out down the middle bank, earth dug from it heaped along the bank,
 * field stones and boards waiting on the yard, and a frame of bamboo poles
 * round the gate, as a building rises in its scaffold. */
function weirWork(): Part[] {
  // Clear of the shed's west wall to the east.
  const corners = [
    byGate(-0.6, -0.3).at,
    byGate(0.32, -0.3).at,
    byGate(0.32, 0.3).at,
    byGate(-0.6, 0.3).at,
  ];
  const poles: Part[] = [];
  for (const [i, [px, , pz]] of corners.entries()) {
    poles.push(
      pole([px, PLANTED, pz], [px, 1.85 + (i % 2) * 0.15, pz], 0.07, 'bamboo'),
      block('box', 'rope', [px, 1.0, pz], [0.12, 0.1, 0.12]),
    );
  }
  for (const y of [1.0, 1.7]) {
    for (let i = 0; i < 4; i++) {
      const [ax, , az] = corners[i]!;
      const [bx, , bz] = corners[(i + 1) % 4]!;
      const lift = 0.06 * (i % 2 === 0 ? 1 : -1);
      poles.push(pole([ax, y + lift, az], [bx, y + lift, bz], 0.05, 'bamboo'));
    }
  }
  const deck = byGate(-0.14, 0.3, 1.0);
  const heap = onChannel(-2.4);
  return [
    ...pegged(PADDY_CHANNEL, 1.2, false),
    ...poles,
    // A plank to stand on, across the frame's south side.
    piece('SM_Gen_Prop_Plank_01', deck.at, deck.turn, [0.55, 1, 0.9]),
    // The earth dug out, heaped along the bank, and the spade in it.
    block('dome', 'earth', [heap.x, -0.03, -2.4], [0.34, 0.22, 0.9], heap.turn),
    {
      ...piece('SM_Gen_Wep_Spade_01', [heap.x, 0.05, -2.2], heap.turn + 30),
      tilt: [8, -6],
    },
    // Field stones for the channel's walls, boards for the gates and a
    // basket, by the shed's open front.
    piece('SM_Env_Wall_Rock_01', [3.3, YARD, -1.35], 80, [0.2, 0.3, 0.25]),
    piece('SM_Gen_Prop_Plank_02', [3.0, YARD + 0.06, -1.15], 0, [0.35, 1, 1]),
    piece('SM_Gen_Prop_Plank_02', [3.02, YARD + 0.16, -1.18], 4, [0.35, 1, 1]),
    piece('SM_Prop_Basket_01', [1.45, YARD, -1.25], 40, 0.75),
  ];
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
    [-3.62, -3.62],
    [-3.62, 3.62],
    [3.62, 3.62],
  ].flatMap(([x, z]) => [
    block('box', 'cutwood', [x!, -0.1, z!], [0.05, 0.8, 0.05], 20),
    block('box', 'cloth', [x! + 0.04, 0.52, z!], [0.02, 0.18, 0.08], 20),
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
function field(stages: readonly PaddyStage[], water: boolean): Part[] {
  const whole = stages[0]!;
  const ground = GROUND[whole.field];
  const parts: Part[] = [
    {
      field: {
        seed: 7,
        ground: {
          half: 4,
          bank: BANK,
          bed: BED,
          plots: PADDY_PLOTS.map(p => p.outline),
          yard: {rect: [1.2, 3.85, -3.85, -1.0], height: YARD},
        },
        grass: ground.grass,
        earth: EARTH,
        mud: ground.bed,
        trodden: TRODDEN,
        // They flower at the harvest, along the banks.
        ...((whole.field === 'ripe' || whole.field === 'stubble') && {
          flowers: 0xc22a1c,
        }),
        tufts: whole.field === 'frozen' ? 0.35 : 1,
        rows: PADDY_PLOTS.flatMap((p, i) => rice(p, stages[i]!) ?? []),
      },
    },
    ...shed(),
  ];
  if (water) {
    PADDY_PLOTS.forEach(({outline}, i) => {
      const [west, east, north, south] = boundsOf(outline);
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
    parts.push(...PADDY_STACKS.flatMap(strawStack));
  }
  if (whole.weir) parts.push(...weir());
  if (whole.ash) parts.push(...ash());
  if (whole.surveyed) parts.push(...survey());
  return parts;
}

/** Fresh-turned earth: the banks before grass has taken them, and the beds
 * before any water has stood in them. */
const DUG = {bank: 0x86714f, bed: 0x65533a};

/** The stages the paddy is dug in: the plots are marked out with pegs and
 * string, then dug one after another from the north, each inside its new
 * banks of bare earth, and the shed goes up while the last are dug. There is
 * no crop and no water in any of them: the field is flooded when it is
 * done. */
const PADDY_DUG: readonly Part[][] = Array.from({length: 5}, (_, step) => {
  const done = PADDY_PLOTS.slice(0, step);
  const marked = PADDY_PLOTS.slice(step);
  const next = marked[0];
  return [
    {
      field: {
        seed: 7,
        ground: {
          half: 4,
          bank: BANK,
          bed: BED,
          plots: done.map(p => p.outline),
          yard: {rect: [1.2, 3.85, -3.85, -1.0], height: YARD},
        },
        grass: DUG.bank,
        earth: EARTH,
        mud: DUG.bed,
        trodden: TRODDEN,
        tufts: 0,
        rows: [],
      },
    },
    ...marked.flatMap(p => pegged(p.outline, 1.5)),
    // The diggers are at the plot they dig next, or tidying the last bank.
    ...(next
      ? digging(next.rows.x, next.rows.z, step * 50)
      : digging(1.0, 2.6, 70)),
    // Timber for the shed waits on the yard until it is put up.
    ...(step < 3 ? logStack(SHED.x - 0.9, SHED.z + 0.2, 1.8, 1, 0.16) : shed()),
  ];
});

const ricePaddy: BuildingRecipe = {
  key: 'ricePaddy',
  name: 'Rice paddy',
  size: 2,
  tell: 'flooded plots in winding banks, rice in rows',
  dug: PADDY_DUG,
  parts: field(
    [
      {field: 'seedlings', grown: 0, standing: 1},
      {field: 'green', grown: 0.75, standing: 1},
      {field: 'ripe', grown: 1, standing: 1},
      {field: 'green', grown: 1, standing: 1},
    ],
    true,
  ),
};

/** The paddy with every plot at one stage, as the game draws it: without
 * the water, which it lays itself. */
export function paddyAt(stage: PaddyStage, water = false): Part[] {
  return field(
    PADDY_PLOTS.map(() => stage),
    water,
  );
}

/** What an upgrade or a survey adds to a paddy, on top of any stage. */
export const PADDY_EXTRAS: Readonly<
  Record<'weir' | 'ash' | 'surveyed', () => Part[]>
> = {weir, ash, surveyed: survey};

/** What stands on a paddy while an upgrade goes in, besides what the upgrade
 * adds, which rises as it is built. */
export const PADDY_WORK: Readonly<Record<'weir', () => Part[]>> = {
  weir: weirWork,
};

export default ricePaddy;
