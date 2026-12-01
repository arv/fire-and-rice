/**
 * Tea plantation: long, rounded tea hedges in rows that climb three terraces
 * of a hillside, with a small tile-roofed shed on the top step and a path up
 * to its door. The rows run north to south, so the soil between them shows
 * from the game camera.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** Ground level, then each step of the hillside going north. */
const LOW = 0.05;
const MIDDLE = 0.4;
const TOP = 0.75;

/** The terraces' front edges. */
const LOW_EDGE = 1.4;
const MIDDLE_EDGE = -0.8;

/** Where the rows stand, west to east. The path runs between the last two. */
const ROWS_PAST_THE_SHED = [-3.3, -1.95, -0.6];
const ROWS_BELOW_THE_SHED = [0.75, 3.35];
const PATH = 2.15;

/**
 * The pack's lighter leafy bush, 848 triangles, and how it is built: it
 * reaches 1.48 m one way along z and 1.36 m the other.
 */
const BUSH = 'SM_Env_Bush_02';
const BUSH_LENGTH = 2.84;
const BUSH_OFF_CENTRE = 0.06;

/**
 * One hedge from its north end to its south end: a single bush, narrowed,
 * lowered and drawn out along the row. One a hedge keeps the field light.
 * Every other one is turned round, so neighbours differ.
 */
function hedge(
  x: number,
  y: number,
  north: number,
  south: number,
  turned: boolean,
): Part {
  const long = (south - north) / BUSH_LENGTH;
  const shift = (turned ? -1 : 1) * BUSH_OFF_CENTRE * long;
  // Sunk a little, so no row shows a gap under it.
  return piece(
    BUSH,
    [x, y - 0.06, (north + south) / 2 + shift],
    turned ? 180 : 0,
    [0.31, turned ? 0.37 : 0.35, long],
  );
}

const rows: Part[] = [
  ...[...ROWS_PAST_THE_SHED, ...ROWS_BELOW_THE_SHED].flatMap((x, i) => [
    hedge(x, LOW, 1.55, 3.9, i % 2 === 0),
    hedge(x, MIDDLE, -0.65, 1.28, i % 2 === 1),
  ]),
  ...ROWS_PAST_THE_SHED.map((x, i) => hedge(x, TOP, -3.85, -0.92, i % 2 === 0)),
];

/** Two timber steps up a terrace's bank, on the path. */
function steps(edge: number, y: number): Part[] {
  return [
    block('box', 'wood', [PATH, y, edge + 0.42], [0.95, 0.12, 0.3]),
    block('box', 'wood', [PATH, y, edge + 0.16], [0.95, 0.24, 0.3]),
  ];
}

const teaPlantation: BuildingRecipe = {
  key: 'teaPlantation',
  name: 'Tea plantation',
  size: 2,
  tell: 'rows of rounded tea hedges up a terraced hillside',
  parts: [
    // Tilled soil, then the two steps of the hillside, each with a darker
    // bank along its front.
    block('box', 'earth', [0, 0, 0], [7.9, LOW, 7.9]),
    block('box', 'earth', [0, LOW, -1.275], [7.9, 0.35, 5.35]),
    block('box', 'mud', [0, LOW, LOW_EDGE + 0.02], [7.9, 0.3, 0.06]),
    block('box', 'earth', [0, MIDDLE, -2.375], [7.9, 0.35, 3.15]),
    block('box', 'mud', [0, MIDDLE, MIDDLE_EDGE + 0.02], [7.9, 0.3, 0.06]),
    ...rows,
    ...steps(LOW_EDGE, LOW),
    ...steps(MIDDLE_EDGE, MIDDLE),
    // The shed on the top step, door to the south.
    ...house({
      at: [2.2, TOP, -2.55],
      size: [2.5, 1.9],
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
    piece('SM_Prop_Basket_01', [1.1, TOP, -1.2], 20),
    piece('SM_Prop_Basket_01', [3.4, TOP, -1.22], 140, 0.85),
  ],
};

export default teaPlantation;
