/**
 * The mounted samurai: a helmet with a tall gilt crest, of which there are
 * three, an iron half mask, broad shoulder plates and a cloak full of wind, the long sword drawn
 * and held out clear of the head, and at the left hip its empty scabbard
 * beside the short sword.
 *
 * The seat is fitted to the horse as it stands: the legs, and the left hand
 * that takes the reins, are where the saddle and stirrups expect them.
 */
import type {Outfit} from '../../lib/dress.ts';
import type {Crest} from '../../lib/headwear.ts';
import type {Vec3} from '../../recipes/types.ts';
import type {Item, UnitRecipe} from '../../recipes/unitTypes.ts';

/**
 * A blade through the sash, edge up: it points back and a little down, and a
 * negative last angle swings its tip out to the left.
 */
function worn(piece: string, at: Vec3, rotate: Vec3, scale = 1): Item {
  return {piece, on: 'pelvis', at, rotate, scale};
}

/** The short sword and its sheath share this, its hilt before the belly. */
const SHORT_AT: Vec3 = [0.058, 0.113, 0.19];
const SHORT_ROTATE: Vec3 = [-97, 0, -22];

const crest = (shape: Crest['shape']): Item => ({
  wear: {kind: 'crest', shape},
  on: 'head',
  at: [0, 0, 0],
});

const OUTFIT: Outfit = {
  cloth: 0x4a3f38,
  collar: 0xd6dce6,
  trousers: 0xb4b8be,
  sash: 0xd6dce6,
  wraps: 0x3c3733,
  bracers: 0x4b443f,
  hem: 0.8,
  armour: {lacing: 0xdce2ea, shoulders: 0.27, hem: 0.72},
  cloak: true,
};

const ITEMS: readonly Item[] = [
  {
    piece: 'SM_Chr_Attach_Helmet_02',
    on: 'head',
    at: [0, 0.05, 0.01],
    // Without the small crest on its crown.
    below: 0.29,
  },
  {
    piece: 'SM_Chr_Attach_Mask_02',
    on: 'head',
    at: [0, -0.005, 0.015],
  },
  // Up and forward, clear of the head, edge leading. The fist closes just
  // under the guard; the angles come from the posed hand.
  {
    piece: 'SM_Wep_Sword_01',
    on: 'hand_r',
    at: [-0.028, -0.069, 0.027],
    rotate: [44.4, -47.2, 4.2],
  },
  // The long sword's empty scabbard, and the short sword sheathed.
  worn('SM_Wep_Sword_Sheath_01', [0.19, 0.1, 0.27], [-103, 0, -7]),
  worn('SM_Wep_Sword_02', SHORT_AT, SHORT_ROTATE, 0.8),
  worn('SM_Wep_Sword_Sheath_02', SHORT_AT, SHORT_ROTATE, 0.8),
  // A lacquered socket like the foot soldiers', which holds the foot of the
  // banner's pole to the armour; deeper, as this back lies further off.
  {
    block: 'box',
    surface: 'charred',
    on: 'spine_03',
    at: [-0.1, -0.267, -0.22],
    size: [0.13, 0.09, 0.15],
  },
];

const samurai: UnitRecipe = {
  key: 'samurai',
  name: 'Mounted samurai',
  body: 'SK_Chr_Generic_Male_01',
  pose: {
    thigh_l: [0.55, -0.55, 0.65],
    calf_l: [0.05, -1, -0.2],
    thigh_r: [-0.55, -0.55, 0.65],
    calf_r: [-0.05, -1, -0.2],
    // Reins, low over the withers.
    upperarm_l: [0.2, -0.9, 0.4],
    lowerarm_l: [-0.3, -0.15, 0.95],
    // Sword arm: elbow low, the forearm out to the side. This path from the
    // shoulder rolls the hand thumb up, round the grip.
    upperarm_r: [-0.35, -0.93, 0.05],
    lowerarm_r: [-0.5, 0.2, 0.84],
  },
  // The pose already turns each hand to the sword and the reins.
  hands: {hand_l: 'bar', hand_r: 'bar'},
  banner: true,
  mounted: true,
  outfit: OUTFIT,
  items: [...ITEMS, crest('moon')],
  others: [
    {
      outfit: {...OUTFIT, cloth: 0x3d3a44, trousers: 0x8f8f98},
      items: [...ITEMS, crest('antlers')],
    },
    {
      outfit: {...OUTFIT, cloth: 0x6a5a44, trousers: 0xa39f9c},
      items: [...ITEMS, crest('rays')],
    },
  ],
};

export default samurai;
