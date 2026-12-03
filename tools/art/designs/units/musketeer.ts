/**
 * The musketeer, matchlock levelled at the cheek. From the game camera what is
 * on the head is most of a person, so he goes in a dark hood with a pale band,
 * against the ashigaru's wide pale hat: keep the two different. He wears a
 * shorter armour over brown cloth, and his powder in tubes on a strap. The
 * level gun is only a thin line at the farthest zoom.
 */
import type {Outfit} from '../../lib/dress.ts';
import type {Item, UnitRecipe} from '../../recipes/unitTypes.ts';

const HOOD: Item = {
  wear: {kind: 'hood', colour: 0x5b6166, band: 0xe6dcc0},
  on: 'head',
  at: [0, 0, 0],
};

const OUTFIT: Outfit = {
  cloth: 0x8a6a48,
  collar: 0x33291f,
  trousers: 0xa8926c,
  sash: 0xd9c9a0,
  wraps: 0x7d6a52,
  bracers: 0x5a4636,
  hem: 0.66,
  beard: 'moustache',
  armour: {lacing: 0xe0cfa2, hem: 0.76, tubes: 0xc79a58},
};

const ITEMS: readonly Item[] = [
  HOOD,
  // A lacquered socket that holds the foot of the banner's pole to the
  // armour.
  {
    block: 'box',
    surface: 'charred',
    on: 'spine_03',
    at: [-0.1, -0.267, -0.22],
    size: [0.13, 0.09, 0.15],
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
];

const musketeer: UnitRecipe = {
  key: 'musketeer',
  name: 'Musketeer',
  body: 'SK_Chr_Generic_Male_01',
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
  outfit: OUTFIT,
  items: ITEMS,
  others: [
    {
      outfit: {
        ...OUTFIT,
        cloth: 0x7b6a52,
        trousers: 0x8c8474,
        skin: 0xb97a52,
        beard: 'full',
      },
      items: ITEMS,
    },
    {
      outfit: {...OUTFIT, cloth: 0x6f6d66, trousers: 0x8a7a5e, beard: 'none'},
      items: ITEMS,
    },
  ],
};

export default musketeer;
