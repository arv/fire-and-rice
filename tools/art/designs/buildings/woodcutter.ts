/**
 * The woodcutter's yard: a narrow thatched hut that shows its gable to the
 * front, and beside it a tall stack of logs held between stakes, their pale
 * cut ends toward the door side. In front of the stack are a chopping stump
 * with the axe in it and a heap of split firewood.
 */
import {block, house, piece} from '../../recipes/kit.ts';
import type {BuildingRecipe, Part} from '../../recipes/types.ts';

/** The stack: the middle of it, where its logs end, and one log's width. */
const STACK_X = 1.05;
const STACK_BACK = -1.55;
const STACK_FRONT = 0.05;
const LOG = 0.35;
/** Logs in each row, from the ground up. A short row sits in the hollows. */
const ROWS = [4, 3, 4, 3];

/** Round logs lying north to south, with a pale disc on both cut ends. */
function timberStack(): Part[] {
  const parts: Part[] = [];
  ROWS.forEach((count, row) => {
    for (let i = 0; i < count; i++) {
      const x = STACK_X + (i - (count - 1) / 2) * LOG;
      const y = LOG / 2 + row * LOG * 0.866;
      // Uneven ends, the same every time.
      const slip = ((row * 3 + i * 5) % 4) * 0.035;
      const back = STACK_BACK + slip;
      const front = STACK_FRONT - 0.1 + slip;
      // A drum stands on its base, so tipped forward it runs south from it.
      parts.push({
        block: 'drum',
        surface: (row + i) % 3 === 0 ? 'earth' : 'wood',
        at: [x, y, back],
        tilt: [90, 0],
        size: [LOG, front - back, LOG],
      });
      for (const z of [back - 0.015, front - 0.005]) {
        parts.push({
          block: 'drum',
          surface: 'cutwood',
          at: [x, y, z],
          tilt: [90, 0],
          size: [LOG * 0.8, 0.02, LOG * 0.8],
        });
      }
    }
  });
  // Two stakes a side keep it from rolling.
  const reach = (Math.max(...ROWS) * LOG) / 2 + 0.05;
  for (const x of [STACK_X - reach, STACK_X + reach]) {
    for (const z of [-1.2, -0.35]) {
      parts.push(
        block('drum', 'wood', [x, 0, z], [0.11, 1.2, 0.11]),
        block('point', 'cutwood', [x, 1.2, z], [0.11, 0.12, 0.11]),
      );
    }
  }
  return parts;
}

/** Where the chopping stump stands. */
const STUMP_X = 0.3;
const STUMP_Z = 1.2;

const woodcutter: BuildingRecipe = {
  key: 'woodcutter',
  name: 'Woodcutter',
  size: 1,
  tell: 'staked log stack with pale ends, axe in a chopping stump',
  parts: [
    ...house({
      at: [-0.95, 0, -0.75],
      size: [1.5, 2],
      height: 1.9,
      front: ['door'],
      back: ['plain'],
      left: ['plain'],
      right: ['slats'],
      rise: 1.15,
      eaves: [0.2, 0.25],
      ridge: 'z',
    }),
    ...timberStack(),
    piece('SM_Gen_Env_Stump_03', [STUMP_X, 0, STUMP_Z], 0, 0.75),
    // Struck into the stump: the edge is down and its lower corner is in the
    // wood, the handle rising out to the east.
    {
      piece: 'SM_Gen_Wep_Axe_01',
      at: [STUMP_X + 0.39, 0.8, STUMP_Z],
      tilt: [0, 115],
      scale: 1.15,
    },
    piece('SM_Prop_Wood_01', [1.38, 0, 1.25], 15, 1.25),
  ],
};

export default woodcutter;
