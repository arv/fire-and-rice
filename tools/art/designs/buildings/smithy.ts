/**
 * Smithy, tier II: a shingle workshop across the back with a smoke roof on
 * its ridge, and the forge out in the front yard. At the game's pitch the
 * eaves would hide a forge indoors, so the fire, the box bellows, the anvil
 * and the finished spears all stand under the open sky.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The raised, louvred roof on the ridge that lets the forge smoke out. */
function smokeRoof(x: number, z: number): Part[] {
  return [
    // Sunk into the main roof, so only its sides show above the shingles.
    block('box', 'charred', [x, 2.6, z], [1.2, 0.8, 0.56]),
    // Slats on the front and the back.
    ...[-0.29, 0.29].flatMap(dz => [
      ...[-0.6, -0.2, 0.2, 0.6].map(dx =>
        block('box', 'wood', [x + dx, 2.6, z + dz], [0.08, 0.8, 0.06]),
      ),
      block('box', 'wood', [x, 3.12, z + dz], [1.2, 0.06, 0.05]),
    ]),
    {
      roof: 'shingle',
      at: [x, 3.36, z],
      size: [1.65, 1.05, 0.38],
      gable: 'MI_Wall_Planks_01',
    },
  ];
}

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
    block('box', 'charred', [x, 0.45, z], [0.92, 0.04, 0.52]),
    // Glowing coals, black ones on top, and a few small flames.
    block('box', 'vermilion', [x - 0.02, 0.47, z], [0.52, 0.07, 0.34], 12),
    block('box', 'vermilion', [x - 0.3, 0.47, z - 0.1], [0.2, 0.08, 0.18], 35),
    block(
      'box',
      'vermilion',
      [x + 0.27, 0.47, z + 0.09],
      [0.2, 0.07, 0.2],
      -20,
    ),
    block('dome', 'charred', [x - 0.24, 0.5, z + 0.12], [0.18, 0.09, 0.16]),
    block('dome', 'charred', [x + 0.2, 0.5, z - 0.13], [0.2, 0.1, 0.16]),
    block('point', 'vermilion', [x - 0.08, 0.52, z - 0.04], [0.2, 0.34, 0.16]),
    block('point', 'straw', [x - 0.04, 0.53, z + 0.04], [0.11, 0.22, 0.09]),
    block('point', 'vermilion', [x + 0.1, 0.52, z - 0.02], [0.14, 0.24, 0.12]),
    block('point', 'vermilion', [x - 0.25, 0.52, z - 0.02], [0.11, 0.17, 0.1]),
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

/** Finished spears standing against a rail, butts on the ground. */
function spearRack(x: number, z: number): Part[] {
  return [
    block('box', 'wood', [x - 0.42, 0, z], [0.09, 1.3, 0.09]),
    block('box', 'wood', [x + 0.42, 0, z], [0.09, 1.3, 0.09]),
    block('box', 'wood', [x, 1.14, z], [0.96, 0.09, 0.09]),
    // The pack's spear has its pivot at the grip, 0.82 m above the butt.
    ...[-0.27, -0.09, 0.09, 0.27].map(dx =>
      piece('SM_Wep_Spear_01', [x + dx, 0.82, z + 0.08]),
    ),
  ];
}

const smithy: BuildingRecipe = {
  key: 'smithy',
  name: 'Smithy',
  size: 1,
  tell: 'open-air forge fire and box bellows under a smoke-vent roof',
  post: {x: 0.3, z: 1.85, face: 180},
  smoke: [-0.35, 3.75, -0.85],
  parts: [
    // The workshop, kept to the back to leave the yard for the forge.
    ...house({
      at: [0, 0, -0.85],
      size: [3, 1.6],
      height: 2,
      front: ['door', 'slats'],
      back: ['plain', 'plain'],
      left: ['plain'],
      right: ['slats'],
      roof: 'shingle',
      rise: 1.2,
      eaves: [0.35, 0.35],
    }),
    ...smokeRoof(-0.35, -0.85),

    ...forge(-0.75, 0.95),
    ...boxBellows(-1.67, 0.95),
    // Tongs resting on the rim with their jaws in the fire.
    piece('SM_Prop_Tool_Tongs_01', [-0.42, 0.58, 1.2]),

    // The anvil comes set in its own wooden block, low for a seated smith.
    piece('SM_Prop_Anvil_01', [0.3, 0.01, 1.35], 0, 1.5),
    piece('SM_Prop_Tool_Hammer_02', [0.32, 0.575, 1.35], 90, 1.2),
    piece('SM_Prop_Tool_Hammer_01', [0.8, 0.05, 1.78], 70),
    // Lumps of pig iron from the tatara, waiting by the anvil.
    piece('SM_Prop_Metal_Block_01', [-0.2, 0, 1.75], 20, 1.15),
    piece('SM_Prop_Metal_Block_01', [0.04, 0, 1.78], -35, 1.15),
    piece('SM_Prop_Metal_Block_01', [-0.08, 0, 1.6], 75, 1.15),

    // The quench tub.
    piece('SM_Prop_Bucket_01', [0.8, 0.01, 0.9]),
    block('drum', 'water', [0.8, 0.3, 0.9], [0.42, 0.03, 0.42]),

    // Clear of the eaves, so the blades stand in the open.
    ...spearRack(1.3, 0.46),

    // Charcoal for the fire.
    piece('SM_Prop_Basket_01', [1.55, 0.01, 1.4]),
    block('dome', 'charred', [1.5, 0.57, 1.36], [0.26, 0.14, 0.24], 20),
    block('dome', 'charred', [1.64, 0.57, 1.41], [0.22, 0.12, 0.2], -30),
    block('dome', 'charred', [1.52, 0.57, 1.5], [0.22, 0.11, 0.18], 60),
    block('box', 'charred', [1.56, 0.62, 1.42], [0.26, 0.07, 0.08], 35),
    // A little spilled at its foot.
    block('dome', 'charred', [1.22, 0, 1.55], [0.17, 0.09, 0.14], 25),
    block('dome', 'charred', [1.34, 0, 1.68], [0.12, 0.07, 0.11], -40),
    block('dome', 'charred', [1.17, 0, 1.72], [0.1, 0.05, 0.09]),
  ],
};

export default smithy;
