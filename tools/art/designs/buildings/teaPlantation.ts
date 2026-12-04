/**
 * Tea plantation: long, rounded hedges of tea, clipped, glossy and dark,
 * with the new leaves bright on top, in rows that curve across the ground as
 * they follow a hillside's contours, narrow paths of tilled earth between
 * them. A small tile-roofed shed stands in the north-east corner, the pickers'
 * baskets by its door, and a path runs from it to the south edge along the
 * rows' ends.
 *
 * The ground and the hedges are built by code (lib/field.ts) and laid on the
 * ground wherever it lies: there is no terrace or slab, and the landscape's
 * grass runs up to the field's ragged edge.
 */
import {pegged} from '../../recipes/earthwork.ts';
import {house, logStack, piece} from '../../recipes/kit.ts';
import type {
  BuildingRecipe,
  FieldPart,
  Part,
  WorkPlace,
} from '../../recipes/types.ts';

/** The tilled soil, a little over the ground. */
const SOIL = 0.04;

/** The rows, north to south: where each crosses the middle, and how far
 * east it runs. The northern ones stop short of the shed; the rest at the
 * path from its door to the south edge. */
const ROWS: readonly {z: number; west: number; east: number}[] = [
  {z: -3.0, west: -3.55, east: 0.55},
  {z: -1.45, west: -3.6, east: 0.8},
  {z: 0.1, west: -3.6, east: 1.75},
  {z: 1.65, west: -3.55, east: 1.75},
  {z: 3.15, west: -3.45, east: 1.7},
];

/** A row's line across the field: bowed, as a contour bends round the
 * shoulder of a hill, a little more from row to row. */
function contour(
  z: number,
  west: number,
  east: number,
  k: number,
): [number, number][] {
  const points: [number, number][] = [];
  const n = Math.ceil((east - west) / 0.3);
  for (let i = 0; i <= n; i++) {
    const x = west + ((east - west) * i) / n;
    const t = (x + 1) / 3;
    points.push([x, z - (0.55 + 0.06 * k) * (1 - t * t) + 0.3]);
  }
  return points;
}

/** How far south row `k` lies where it is `x` east. */
function rowAt(k: number, x: number): number {
  const t = (x + 1) / 3;
  return ROWS[k]!.z - (0.55 + 0.06 * k) * (1 - t * t) + 0.3;
}

/** The hedges' middle lines, north to south. */
export const TEA_ROWS = ROWS.map(({z, west, east}, k) =>
  contour(z, west, east, k),
);

/** The hedges' width and height. */
export const TEA_HEDGE = {width: 0.95, height: 0.7} as const;

/** How far from the middle of the path the picker stands, toward the hedge
 * picked from. */
const TOWARD = 0.05;

/** A place in the earth path south of row `k`, `x` east, picking from the
 * hedge to the south or the one to the north. */
function picking(k: number, x: number, from: 'south' | 'north'): WorkPlace {
  const middle = (rowAt(k, x) + rowAt(k + 1, x)) / 2;
  const south = from === 'south';
  return {
    x,
    z: middle + (south ? TOWARD : -TOWARD),
    face: south ? 0 : 180,
    up: SOIL,
    seconds: 11,
  };
}

/** The picker's round. It comes in from the door by the path along the rows'
 * ends, picks from the end of the last hedge at the mouth of the path between
 * the fourth and fifth rows, and goes along that path and back, picking from
 * one hedge and then the other. The way between two places is walked
 * straight, so each leg keeps to the earth. */
export const TEA_ROUND: readonly WorkPlace[] = [
  {x: 2.1, z: 2.8, face: 304, up: SOIL, seconds: 9},
  picking(3, 0.7, 'south'),
  picking(3, -0.4, 'north'),
  picking(3, -1.5, 'south'),
  picking(3, -2.6, 'north'),
  picking(3, -1.5, 'north'),
  picking(3, -0.4, 'south'),
  picking(3, 0.7, 'north'),
];

/** The tilled soil's limits: west, east, north and south. */
const TILLED = [-3.4, 2.9, -3.5, 3.5] as const;

const HEDGES = {
  ...TEA_HEDGE,
  dark: 0x1d3816,
  light: 0x34622a,
  flush: 0x8aac44,
  leaves: 38,
};

const FIELD: FieldPart['field'] = {
  seed: 23,
  ground: {
    half: 4,
    bank: 0,
    bed: 0,
    plots: [],
    yard: {rect: TILLED, height: SOIL},
  },
  grass: 0x5c8a2a,
  earth: 0x6b5236,
  mud: 0x5a4430,
  trodden: 0x7a6446,
  tufts: 0.5,
  rows: [],
  hedges: {lines: TEA_ROWS, ...HEDGES},
};

/** The shed in the north-east corner, door to the south. */
function shed(): Part[] {
  return house({
    at: [2.4, SOIL, -2.55],
    size: [2.4, 1.8],
    height: 1.85,
    front: ['door'],
    back: ['plain'],
    left: ['plain'],
    right: ['slats'],
    roof: 'tile',
    rise: 1.1,
    eaves: [0.3, 0.4],
  });
}

/** The stages the field is made in: the rows are marked out with pegs and
 * string, the soil is tilled from the north a strip at a time, and young tea,
 * knee high, is set along each row a stage after its soil is turned. The
 * shed goes up while the last rows are tilled. The clipped hedges are the
 * finished field's. */
const TEA_DUG: readonly Part[][] = Array.from({length: 5}, (_, step) => {
  const [west, east, north, south] = TILLED;
  const reach = north + ((south - north) * step) / 4;
  const tilled = (to: number): number =>
    ROWS.filter(row => row.z + 0.6 < to).length;
  const turned = tilled(reach);
  const planted = tilled(reach - (south - north) / 4);
  // The hoe and a basket of young plants, at the edge of the turned soil.
  const front = Math.min(reach + 0.4, south - 0.5);
  return [
    {
      field: {
        ...FIELD,
        ground: {
          ...FIELD.ground,
          // Before any soil is turned, only the trodden place the shed will
          // stand on.
          yard:
            step === 0
              ? {rect: [1.0, 3.7, -3.7, -1.2], height: SOIL}
              : {rect: [west, east, north, reach], height: SOIL},
        },
        tufts: 0,
        hedges:
          planted > 0
            ? {
                lines: TEA_ROWS.slice(0, planted),
                ...HEDGES,
                width: 0.4,
                height: 0.3,
                leaves: 16,
              }
            : undefined,
      },
    },
    ...TEA_ROWS.slice(turned).flatMap(line => pegged(line, 1.6, false)),
    {
      ...piece('SM_Prop_Rake_01', [-0.6, 0.02, front], 60),
      tilt: [82, 0],
    },
    piece('SM_Prop_Basket_01', [0.5, 0, front - 0.2], 20, 0.8),
    piece('SM_Prop_Basket_02', [-1.9, 0, front + 0.1], 70, 0.9),
    ...(step < 3 ? logStack(1.6, -2.4, 1.8, 1, 0.16) : shed()),
  ];
});

const teaPlantation: BuildingRecipe = {
  key: 'teaPlantation',
  name: 'Tea plantation',
  size: 2,
  tell: 'rows of rounded, clipped tea hedges curving across the slope',
  post: TEA_ROUND,
  dug: TEA_DUG,
  parts: [
    {field: FIELD},
    ...shed(),
    // The pickers' baskets by the door.
    piece('SM_Prop_Basket_01', [1.35, SOIL, -1.3], 20),
    piece('SM_Prop_Basket_01', [3.35, SOIL, -1.25], 140, 0.85),
  ],
};

export default teaPlantation;
