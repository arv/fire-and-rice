import {withDesigns} from './designs.ts';
import type {Surface, Vec3} from './types.ts';
/**
 * Tier I people. Every worker is the same body, told apart by hat and tool;
 * the soldiers share the pack's one skeleton, so they can share clips.
 */
import type {Item, Pose, UnitRecipe} from './unitTypes.ts';

export const WORKER = 'SK_Chr_Generic_Male_01';
export const SOLDIER = 'SK_Chr_Soldier_Male_01';
export const SAMURAI = 'SK_Chr_Samurai_Male_01';

export const STAND: Pose = {
  upperarm_l: [0.28, -1, 0],
  lowerarm_l: [0.12, -1, 0.15],
  upperarm_r: [-0.28, -1, 0],
  lowerarm_r: [-0.12, -1, 0.15],
};

/** A tool held out in the right hand. */
export const WORK: Pose = {
  ...STAND,
  upperarm_r: [-0.35, -1, 0.15],
  lowerarm_r: [-0.15, -0.25, 1],
};

/** Both hands up, steadying a yoke on the shoulders. */
export const YOKE: Pose = {
  upperarm_l: [0.55, -0.8, 0.15],
  lowerarm_l: [0.35, 0.75, 0.45],
  upperarm_r: [-0.55, -0.8, 0.15],
  lowerarm_r: [-0.35, 0.75, 0.45],
};

export const SPEAR: Pose = {
  ...STAND,
  upperarm_r: [-0.4, -1, 0.1],
  lowerarm_r: [-0.1, -0.1, 1],
};

export const AIM: Pose = {
  upperarm_r: [-0.5, -0.75, 0.2],
  lowerarm_r: [0.5, 0.25, 0.85],
  upperarm_l: [0.05, -0.55, 0.85],
  lowerarm_l: [-0.45, 0.3, 0.85],
};

export const RIDE: Pose = {
  thigh_l: [0.55, -0.55, 0.65],
  calf_l: [0.05, -1, -0.2],
  thigh_r: [-0.55, -0.55, 0.65],
  calf_r: [-0.05, -1, -0.2],
  upperarm_l: [0.2, -0.9, 0.4],
  lowerarm_l: [-0.3, -0.15, 0.95],
  upperarm_r: [-0.45, -0.85, 0.15],
  lowerarm_r: [-0.15, 0.05, 1],
};

/**
 * `y` is where the hat's pivot goes above the head joint. The top of the
 * head is 0.22 m above that joint, and each hat's pivot sits differently in
 * it, so every one is set by its own shape: the crown must come down over
 * the skull.
 */
export function hat(
  piece: string,
  surface: Surface | undefined,
  y: number,
  scale = 1,
): Item {
  return {
    piece,
    on: 'head',
    at: [0, y, 0.01],
    scale,
    ...(surface && {surface}),
  };
}

export function held(
  piece: string,
  rotate: Vec3 = [0, 0, 0],
  scale = 1,
  at: Vec3 = [0, -0.02, 0.09],
  on: 'hand_l' | 'hand_r' = 'hand_r',
): Item {
  return {piece, on, at, rotate, scale};
}

export function worker(
  key: string,
  name: string,
  pose: Pose,
  items: Item[],
): UnitRecipe {
  return {key, name, body: WORKER, pose, items};
}

const BASE_WORKERS: readonly UnitRecipe[] = [
  worker('carrier', 'Carrier', YOKE, [
    {piece: 'SM_Prop_Bucket_Carrying_01', on: 'spine_03', at: [0, -0.95, -0.1]},
    hat('SM_Prop_Hat_03', 'straw', 0.12),
  ]),
  worker('builder', 'Builder', WORK, [
    hat('SM_Chr_Attach_Hat_04', 'vermilion', 0.065, 0.75),
    held('SM_Prop_Tool_Hammer_01', [-55, 0, 0], 1, [0, 0.1, 0.18]),
  ]),
  worker('woodcutter', 'Woodcutter', WORK, [
    hat('SM_Chr_Attach_Hat_04', 'wood', 0.04),
    held('SM_Gen_Wep_Axe_01', [55, 90, 0]),
  ]),
  worker('charcoalBurner', 'Charcoal burner', STAND, [
    hat('SM_Chr_Attach_Hat_04', 'charred', 0.07, 0.7),
    {
      piece: 'SM_Prop_StrawBag_01',
      on: 'spine_03',
      at: [0, -0.35, -0.3],
      rotate: [0, 90, 0],
      scale: 0.5,
      surface: 'charred',
    },
  ]),
  worker('quarryWorker', 'Quarry worker', WORK, [
    hat('SM_Chr_Attach_Hat_04', 'cloth', 0.07, 0.68),
    held('SM_Gen_Wep_Pickaxe_01', [55, 90, 0], 1.1),
  ]),
  worker('farmer', 'Rice farmer', WORK, [
    hat('SM_Chr_Attach_Hat_02', 'straw', 0.02, 1.15),
    held('SM_Wep_Sickle_01', [40, 0, 0]),
  ]),
  worker('fisher', 'Fisher', WORK, [
    hat('SM_Prop_Hat_01', 'wood', 0.135),
    // A split fish held by the tail.
    {fish: 0.55, on: 'hand_r', at: [0, 0.03, 0.1], rotate: [0, 70, 0]},
    {
      piece: 'SM_Prop_Basket_01',
      on: 'pelvis',
      at: [0.28, -0.3, -0.05],
      scale: 0.65,
    },
  ]),
  worker('merchant', 'Merchant', STAND, [
    {piece: 'SM_Chr_Attach_Backpack_01', on: 'spine_03', at: [0, 0, 0.02]},
  ]),
  worker('priest', 'Priest', WORK, [
    // The priest's tall cap, which the pack has no piece for.
    {
      block: 'drum',
      surface: 'cloth',
      at: [0, 0.17, 0],
      size: [0.2, 0.25, 0.22],
      on: 'head',
    },
    held('SM_Wep_Staff_02', [0, 0, 0], 0.8, [0, 0, 0.09]),
  ]),
];

const BASE_SOLDIERS: readonly UnitRecipe[] = [
  {
    key: 'ashigaru',
    name: 'Ashigaru',
    body: SOLDIER,
    pose: SPEAR,
    banner: true,
    items: [
      hat('SM_Prop_Hat_01', 'charred', 0.138),
      held('SM_Wep_Spear_02', [0, 0, 0], 1.25, [0, 0.1, 0.09]),
    ],
  },
  {
    key: 'musketeer',
    name: 'Musketeer',
    body: SOLDIER,
    pose: AIM,
    banner: true,
    items: [
      hat('SM_Prop_Hat_01', 'charred', 0.138),
      held('SM_Wep_Rifle_02', [0, 0, 0], 1.15, [0.02, 0.07, -0.02]),
    ],
  },
  {
    key: 'samurai',
    name: 'Mounted samurai',
    body: SAMURAI,
    pose: RIDE,
    banner: true,
    mounted: true,
    items: [
      hat('SM_Chr_Attach_Helmet_02', undefined, 0.05),
      held('SM_Wep_Sword_01', [35, 0, -20], 1),
    ],
  },
];

const DESIGNS = import.meta.glob('../designs/units/*.ts', {eager: true});
const ALL = withDesigns([...BASE_WORKERS, ...BASE_SOLDIERS], DESIGNS);
const SOLDIER_KEYS = new Set(BASE_SOLDIERS.map(r => r.key));

export const SOLDIER_RECIPES: readonly UnitRecipe[] = ALL.filter(r =>
  SOLDIER_KEYS.has(r.key),
);
export const WORKER_RECIPES: readonly UnitRecipe[] = ALL.filter(
  r => !SOLDIER_KEYS.has(r.key),
);

export const UNIT_RECIPES: readonly UnitRecipe[] = [
  ...WORKER_RECIPES,
  ...SOLDIER_RECIPES,
];
