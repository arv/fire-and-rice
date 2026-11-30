/**
 * The carrier: a plain settler hauling on a shoulder yoke. The tell is the
 * long bar with a bucket hanging from each end, under a flat straw hat.
 *
 * The numbers are measured on the pack's pieces. The shoulders top out about
 * 1.47 m up, and the middle of the yoke's bar is 1.18 m above its own pivot
 * (the bottom of its buckets). The skull reaches 0.22 m above the head joint.
 */
import type {Pose, UnitRecipe} from '../../recipes/unitTypes.ts';

const WORKER = 'SK_Chr_Generic_Male_01';

/**
 * Elbows forward and a little out, forearms back up to the bar, so that each
 * open hand lies over it just outside the shoulder.
 */
const YOKE: Pose = {
  upperarm_l: [0.182, -0.099, 0.283],
  lowerarm_l: [0.1, 0.55, -0.83],
  upperarm_r: [-0.182, -0.099, 0.283],
  lowerarm_r: [-0.1, 0.55, -0.83],
};

const recipe: UnitRecipe = {
  key: 'carrier',
  name: 'Carrier',
  body: WORKER,
  pose: YOKE,
  // Both close over the bar, which hangs from the spine, not from them.
  hands: {hand_l: 'bar', hand_r: 'bar'},
  items: [
    // Bar, cords and both buckets are one piece. At full size it is 1.93 m
    // across; at 0.85 it is 1.64 m, and the buckets start at knee height. The
    // bar rests on the shoulders, behind the neck.
    {
      piece: 'SM_Prop_Bucket_Carrying_01',
      on: 'spine_03',
      at: [0, -0.865, -0.055],
      scale: 0.85,
    },
    // High enough that the skull stays inside the crown, and the brim clears
    // the face.
    {
      piece: 'SM_Prop_Hat_03',
      on: 'head',
      at: [0, 0.175, 0.01],
      scale: 0.85,
      surface: 'straw',
    },
  ],
};

export default recipe;
