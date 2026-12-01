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
import {house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe} from '../../recipes/types.ts';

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

const lines = ROWS.map(({z, west, east}, k) => contour(z, west, east, k));

const teaPlantation: BuildingRecipe = {
  key: 'teaPlantation',
  name: 'Tea plantation',
  size: 2,
  tell: 'rows of rounded, clipped tea hedges curving across the slope',
  parts: [
    {
      field: {
        seed: 23,
        ground: {
          half: 4,
          bank: 0,
          bed: 0,
          plots: [],
          round: 0,
          yard: {rect: [-3.4, 2.9, -3.5, 3.5], height: SOIL},
        },
        grass: 0x5c8a2a,
        earth: 0x6b5236,
        mud: 0x5a4430,
        trodden: 0x7a6446,
        tufts: 0.5,
        rows: [],
        hedges: {
          lines,
          width: 0.95,
          height: 0.7,
          dark: 0x1d3816,
          light: 0x34622a,
          flush: 0x8aac44,
          leaves: 38,
        },
      },
    },
    // The shed in the north-east corner, door to the south.
    ...house({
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
    }),
    // The pickers' baskets by the door.
    piece('SM_Prop_Basket_01', [1.35, SOIL, -1.3], 20),
    piece('SM_Prop_Basket_01', [3.35, SOIL, -1.25], 140, 0.85),
  ],
};

export default teaPlantation;
