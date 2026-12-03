/**
 * The ashigaru, a foot spearman. He stands a long straight yari on its butt,
 * wears a wide pale war hat, armour in his lord's colour over undyed cloth, and
 * a short sword at his hip.
 *
 * From the farthest zoom two things tell him from the musketeer: the spear
 * point standing above his banner, and the wide pale hat against the
 * musketeer's dark hood. The shaft alone is thinner than a pixel out there.
 */
import type {Outfit} from '../../lib/dress.ts';
import type {Vec3} from '../../recipes/types.ts';
import type {Item, Pose, UnitRecipe} from '../../recipes/unitTypes.ts';

const POSE: Pose = {
  upperarm_l: [0.28, -1, 0],
  lowerarm_l: [0.12, -1, 0.15],
  // Elbow a little out, forearm forward: the shaft clears hip and hat.
  upperarm_r: [-0.45, -1, 0.1],
  lowerarm_r: [-0.1, -0.1, 1],
};

/** Where that pose puts the right wrist. Retune the spear if POSE changes. */
const WRIST: Vec3 = [-0.343, 1.05, 0.251];

const SPEAR_SCALE = 1.6;
/** From the straight spear's pivot down to its butt, before scaling. */
const SPEAR_BUTT = 0.994;

/** About 4 m, butt on the ground, upright through the right hand. */
const SPEAR: Item = {
  piece: 'SM_Wep_Spear_02',
  on: 'hand_r',
  at: [
    -0.348 - WRIST[0],
    SPEAR_BUTT * SPEAR_SCALE - WRIST[1],
    0.299 - WRIST[2],
  ],
  // The flat of the blade shows from the front and from the side.
  rotate: [0, 45, 0],
  scale: SPEAR_SCALE,
};

/** A war hat of pale lacquer, a little forward, clear of the banner's pole. */
const HAT: Item = {
  wear: {
    kind: 'jingasa',
    radius: 0.28,
    height: 0.12,
    colour: 0xe6d6ac,
  },
  on: 'head',
  at: [0, 0.005, 0.02],
};

/** The short sword and its sheath share a pivot: hilt forward, on the left. */
const SHORT_SWORD: readonly Item[] = [
  'SM_Wep_Sword_02',
  'SM_Wep_Sword_Sheath_02',
].map(piece => ({
  piece,
  on: 'pelvis',
  at: [0.2, 0.08, 0.14],
  rotate: [-115, 8, 0],
}));

/** A lacquered socket that holds the banner's pole to the armour. */
const BANNER_SOCKET: Item = {
  block: 'box',
  surface: 'charred',
  on: 'spine_03',
  at: [-0.1, -0.267, -0.22],
  size: [0.13, 0.09, 0.15],
};

const OUTFIT: Outfit = {
  cloth: 0xd8ccb0,
  collar: 0x3a3330,
  trousers: 0x968b76,
  sash: 0xe6dcc0,
  wraps: 0x7a6f60,
  bracers: 0x57504a,
  hem: 0.74,
  armour: {lacing: 0xeadfc2, hem: 0.7},
};

const items = [HAT, SPEAR, ...SHORT_SWORD, BANNER_SOCKET];

const ashigaru: UnitRecipe = {
  key: 'ashigaru',
  name: 'Ashigaru',
  body: 'SK_Chr_Generic_Male_01',
  pose: POSE,
  banner: true,
  outfit: OUTFIT,
  items,
  others: [
    {
      outfit: {
        ...OUTFIT,
        cloth: 0xb9a684,
        trousers: 0xa08a68,
        skin: 0xb97a52,
        beard: 'chin',
      },
      items,
    },
    {
      outfit: {
        ...OUTFIT,
        cloth: 0xc4c2b8,
        trousers: 0x7c8482,
        skin: 0xc98c62,
        beard: 'moustache',
      },
      items,
    },
  ],
};

export default ashigaru;
