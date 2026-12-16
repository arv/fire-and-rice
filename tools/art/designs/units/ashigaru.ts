/**
 * The ashigaru, a foot spearman. He stands a long straight yari on its butt,
 * wears a wide pale war hat, armour in his lord's colour over undyed cloth, and
 * a short sword at his hip.
 *
 * From the farthest zoom two things tell him from the musketeer: the spear
 * point standing over his head, and the wide pale hat against the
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

/**
 * The pack's straight spear is 2.5 m, and a yari of this kind was longer. Its
 * shaft is drawn out to this length and its head left the size it was: grown
 * whole to 4 m it had a blade a metre long on a shaft as thick as a post
 * (Erik, 2026-12-15, picked this from five side by side).
 *
 * The hands' places on the shaft are metres from the butt
 * (`SPEAR_BUTT_UNDER`), in src/render/art/toolSwing.ts and soldierClips.ts.
 */
const SPEAR_LENGTH = 3.6;
/** The pack's spear from its pivot: up to the tip, up to the collar under
 * the head, and down to the butt. */
const SPEAR_TIP = 1.517;
const SPEAR_COLLAR = 0.78;
const SPEAR_BUTT = 0.994;
/** How many times its own length the shaft is, under the collar. */
const SHAFT =
  (SPEAR_LENGTH - (SPEAR_TIP - SPEAR_COLLAR)) / (SPEAR_COLLAR + SPEAR_BUTT);

/** How far under its pivot the drawn-out spear's butt is. */
export const SPEAR_BUTT_UNDER =
  (SPEAR_COLLAR + SPEAR_BUTT) * SHAFT - SPEAR_COLLAR;

/** Butt on the ground, upright through the right hand. */
const SPEAR: Item = {
  piece: 'SM_Wep_Spear_02',
  on: 'hand_r',
  at: [-0.348 - WRIST[0], SPEAR_BUTT_UNDER - WRIST[1], 0.299 - WRIST[2]],
  // The flat of the blade shows from the front and from the side.
  rotate: [0, 45, 0],
  drawn: {below: SPEAR_COLLAR, times: SHAFT},
};

/** A war hat of pale lacquer, a little forward. */
const HAT: Item = {
  wear: {
    kind: 'jingasa',
    radius: 0.28,
    height: 0.12,
    colour: 0xd5dae0,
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

const OUTFIT: Outfit = {
  cloth: 0xbfc4ca,
  collar: 0x3a3330,
  trousers: 0x7b7a7a,
  sash: 0x4a4546,
  wraps: 0x65625f,
  bracers: 0x57504a,
  hem: 0.74,
  armour: {lacing: 0xdce2ea, hem: 0.7},
};

const items = [HAT, SPEAR, ...SHORT_SWORD];

const ashigaru: UnitRecipe = {
  key: 'ashigaru',
  name: 'Ashigaru',
  body: 'SK_Chr_Generic_Male_01',
  pose: POSE,
  outfit: OUTFIT,
  items,
  others: [
    {
      outfit: {
        ...OUTFIT,
        cloth: 0x9a9590,
        trousers: 0x80746a,
        skin: 0xb97a52,
        beard: 'chin',
      },
      items,
    },
    {
      outfit: {
        ...OUTFIT,
        cloth: 0xa8b2b8,
        trousers: 0x7c8482,
        skin: 0xc98c62,
        beard: 'moustache',
      },
      items,
    },
  ],
};

export default ashigaru;
