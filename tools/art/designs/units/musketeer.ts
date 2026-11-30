/**
 * The musketeer, matchlock levelled at the cheek. From the game camera a hat
 * is most of a person, so this war hat is black, to go with a tan one on the
 * ashigaru: keep the two hats different. Facing away, the banners hide both
 * hats, and the spear standing tall is what is left to tell them apart. The
 * level gun is only a thin line at the farthest zoom.
 */
import type {UnitRecipe} from '../../recipes/unitTypes.ts';

const musketeer: UnitRecipe = {
  key: 'musketeer',
  name: 'Musketeer',
  body: 'SK_Chr_Soldier_Male_01',
  // Solved for where the hands go: the right wrist beside the grip with that
  // elbow out level, the left hand under the fore-end with its elbow below.
  // Moving either arm means moving the gun with it.
  pose: {
    upperarm_r: [-0.67, -0.05, 0.74],
    lowerarm_r: [0.97, 0.23, 0.08],
    upperarm_l: [-0.26, -0.22, 0.94],
    lowerarm_l: [-0.45, 0.42, 0.79],
  },
  // The pose already fits the right hand to the grip; the left goes under
  // the fore-end, palm up.
  hands: {hand_l: 'under', hand_r: 'bar'},
  banner: true,
  items: [
    // Smaller, higher, further forward and a little tipped, so the brim
    // just clears the banner's pole. Any lower and the skull shows through.
    {
      piece: 'SM_Prop_Hat_01',
      on: 'head',
      at: [0, 0.19, 0.09],
      rotate: [6, 0, 0],
      scale: 0.8,
      surface: 'charred',
    },
    // A lacquered socket that holds the foot of the banner's pole to the
    // armour.
    {
      block: 'box',
      surface: 'charred',
      on: 'spine_03',
      at: [-0.1, -0.267, -0.142],
      size: [0.13, 0.09, 0.11],
    },
    // At the pack's own size, 1.5 m. It has no shoulder stock: the short butt
    // lies along the right cheek.
    {piece: 'SM_Wep_Rifle_02', on: 'hand_r', at: [0.07, 0.035, 0.03]},
    // Powder flask, flat against the right hip.
    {
      piece: 'SM_Wep_Rifle_Flask_01',
      on: 'pelvis',
      at: [-0.235, 0.02, 0.04],
      rotate: [0, 90, 0],
      scale: 0.85,
    },
  ],
};

export default musketeer;
