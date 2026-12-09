/**
 * Smithy, tier II: wide, low and open. A long shed of the pack's brown tiles
 * runs across the back, open to the south, with the workbench and the stock
 * in its shade and a raised smoke roof on its ridge. Along its front the work
 * stands in a row, left to right, where the game camera sees it under the
 * eaves: the box bellows and the forge fire, the anvil, the whetstone and a
 * rack of finished spears, with the quench pail in front of the fire.
 *
 * Still made by our code, because the pack has nothing for them: the forge's
 * clay hearth, the box bellows, and the water in the pails. The fire in the
 * hearth is the game's (src/render/art/forgeFire.ts).
 */
import {FIRE_WORK, fromPlace, placeFor} from '../../recipes/fireWork.ts';
import {bare, block, darkRoom, piece} from '../../recipes/kit.ts';
import {
  charcoal,
  charcoalBasket,
  ridgeY,
  tiledHouse,
  waterBucket,
} from '../../recipes/kitCrafts.ts';
import {tileGable} from '../../recipes/roofKit.ts';
import type {BuildingRecipe, Part, WorkPlace} from '../../recipes/types.ts';

/** The shed: its middle north to south, size and walls. */
const SHED_Z = -1.15;
const WIDTH = 3.7;
const DEPTH = 1.5;
const WALL = 2.1;

/** Where the forge's fire is. */
const FORGE: readonly [number, number] = [-0.85, 0.05];

/**
 * Where the smith works: one place, east of the fire, with all its work an
 * arm's reach round it, so that it only turns, and the game camera sees it
 * from the side at each: to the fire in the west to heat the bar, to the
 * anvil in the east to strike it, and to the pail in the south-west to
 * quench it.
 */
const HEATING: WorkPlace = placeFor(FORGE, 246, FIRE_WORK.forgeFire);
const STRIKING: WorkPlace = {...HEATING, face: 90};
const QUENCHING: WorkPlace = {...HEATING, face: 305};
const ANVIL = fromPlace(STRIKING, FIRE_WORK.anvil);
const PAIL = fromPlace(QUENCHING, FIRE_WORK.quench);

/** The shed's roof, and the raised smoke roof on its ridge over the forge. */
const RUN = 1.15;
const RISE = 1.0;
const RIDGE = ridgeY(WALL, DEPTH / 2, RUN, RISE);

/** The forge: a clay hearth full of burning charcoal, with its fire wall. */
function forge(x: number, z: number): Part[] {
  return [
    block('box', 'clay', [x, 0, z - 0.5], [1.3, 1, 0.2]),
    block('box', 'clay', [x, 0, z], [1.2, 0.45, 0.8]),
    // The rim that holds the fire in.
    block('box', 'clay', [x, 0.45, z - 0.33], [1.2, 0.1, 0.14]),
    block('box', 'clay', [x, 0.45, z + 0.33], [1.2, 0.1, 0.14]),
    block('box', 'clay', [x - 0.53, 0.45, z], [0.14, 0.1, 0.52]),
    block('box', 'clay', [x + 0.53, 0.45, z], [0.14, 0.1, 0.52]),
    block('box', 'charred', [x, 0.45, z], [0.92, 0.06, 0.52]),
    charcoal([x - 0.22, 0.38, z + 0.1], [0.22, 0.9, 0.2], 40),
    charcoal([x + 0.25, 0.38, z - 0.1], [0.2, 0.9, 0.2], -20),
  ];
}

/** The Japanese box bellows: a wooden chest worked by a push rod. */
function boxBellows(x: number, z: number): Part[] {
  return [
    block('box', 'wood', [x, 0, z], [0.44, 0.42, 0.86]),
    block('box', 'cutwood', [x, 0.42, z], [0.48, 0.05, 0.9]),
    // The air pipe into the side of the hearth.
    block('box', 'stone', [x + 0.27, 0.18, z - 0.1], [0.14, 0.12, 0.12]),
    block('box', 'wood', [x, 0.22, z + 0.58], [0.05, 0.05, 0.34]),
    block('box', 'cutwood', [x, 0.21, z + 0.77], [0.26, 0.07, 0.07]),
  ];
}

/**
 * The raised roof on the ridge that lets the forge's smoke out, with slatted
 * sides of the pack's dark planks.
 */
function smokeRoof(x: number): Part[] {
  const wide = 1.2;
  return [
    ...[-1, 1].map(side =>
      piece(
        'SM_Bld_Wall_Block_Window_Half_01',
        [x - (side * wide) / 2, RIDGE - 0.35, SHED_Z + side * 0.28],
        side === 1 ? 0 : 180,
        [wide / 1.243, 0.55, 0.4],
      ),
    ),
    ...tileGable({
      at: [x, RIDGE + 0.4, SHED_Z],
      length: wide + 0.4,
      run: 0.55,
      rise: 0.45,
      overhang: 0.3,
      // Its ends are seen edge on from the game camera: left open.
      ends: [false, false],
      colour: 'red',
    }),
  ];
}

function shed(): Part[] {
  return [
    ...tiledHouse(
      {
        at: [0, 0, SHED_Z],
        size: [WIDTH, DEPTH],
        height: WALL,
        front: [],
        back: ['plain', 'slats', 'plain'],
        left: ['plain'],
        right: ['plain'],
      },
      {run: RUN, rise: RISE, along: 0.15, overhang: 0.55},
    ),
    ...smokeRoof(FORGE[0]),
    darkRoom([0, 0.02, SHED_Z - 0.1], [WIDTH - 0.4, WALL - 0.3, DEPTH - 0.6]),
    // In its shade: the bench with the small tools, and the spare iron.
    ...bare([
      piece('SM_Prop_Workbench_01', [0.55, 0, SHED_Z + 0.1], 0, 0.9),
      piece('SM_Prop_Tool_Chisel_01', [0.4, 0.76, SHED_Z + 0.25], 80),
      piece('SM_Prop_Tool_Hammer_02', [0.85, 0.76, SHED_Z + 0.2], 100),
    ]),
  ];
}

const smithy: BuildingRecipe = {
  key: 'smithy',
  name: 'Smithy',
  size: 1,
  tell: 'long low brown-tiled shed, the forge under its hood and the anvil in a row before it',
  // Two heats and two turns at the anvil, then the quench. Its trade's
  // motions are strike, heat and quench, in that order.
  post: [
    {...STRIKING, work: 0, seconds: 4.8},
    {...HEATING, work: 1, seconds: 3.6},
    {...STRIKING, work: 0, seconds: 4.8},
    {...QUENCHING, work: 2, seconds: 3.8},
    {...HEATING, work: 1, seconds: 3.6},
  ],
  // In the gap under the raised ridge, so the smoke goes out at its two
  // open ends.
  smoke: [FORGE[0], RIDGE + 0.15, SHED_Z],
  hearth: {
    at: [FORGE[0], 0.51, FORGE[1]],
    size: [0.9, 0.5],
    flame: 0.32,
    tongues: 20,
    sparks: 4,
  },
  parts: [
    ...shed(),

    // All of the work, which the snow leaves bare.
    ...bare([
      // The forge at the front of the shed, its fire wall under the eaves.
      ...forge(FORGE[0], FORGE[1]),
      ...boxBellows(FORGE[0] - 0.9, FORGE[1]),
      piece('SM_Prop_Tool_Tongs_01', [FORGE[0] + 0.33, 0.58, FORGE[1] + 0.25]),

      // The anvil comes set in its own wooden block, low for a seated smith.
      // It stands end on to the smith, whose hammer is in its hand.
      piece('SM_Prop_Anvil_01', [ANVIL[0], 0.01, ANVIL[2]], 90, 1.5),
      piece('SM_Prop_Tool_Hammer_01', [0.95, 0.05, 1.2], 70),
      // Lumps of pig iron from the tatara, waiting by the anvil.
      piece('SM_Prop_Metal_Block_01', [0.75, 0, 1.6], 20, 1.15),
      piece('SM_Prop_Metal_Block_01', [0.99, 0, 1.65], -35, 1.15),

      // The quench pail and the whetstone.
      ...waterBucket(PAIL[0], PAIL[2]),
      piece('SM_Prop_Wet_Stone_01', [1.45, 0, 1.45], 30, 1.4),

      // Finished spears on the pack's rack, at the east end of the row.
      piece('SM_Prop_Rack_01', [1.4, 0, 0.45], 0, 0.9),
      piece('SM_Prop_Rack_01_Insert_06', [1.4, 0, 0.45], 0, 0.9),

      // Charcoal for the fire.
      ...charcoalBasket(-1.65, 1.55, 0.9),
    ]),
  ],
};

export default smithy;
