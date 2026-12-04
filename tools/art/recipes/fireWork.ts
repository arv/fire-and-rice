/**
 * Where the trades of the fire have their work, from where each worker stands:
 * the charcoal burner, the smelter, the smith, the swordsmith and the powder
 * miller. Their motions (src/render/art/workClipsFire.ts) reach for these
 * spots, and their buildings' designs put the real things there, so that a
 * hammer lands on its anvil and a rake in the kiln's mouth.
 *
 * A spot is in metres from the worker's feet: to its left, up, and ahead.
 */
import type {Vec3, WorkPlace} from './types.ts';

export const FIRE_WORK = {
  /** The foot of the kiln's mouth, and the middle of its opening. */
  kilnFoot: [0, 0, 1.25],
  kilnMouth: [0, 0.36, 1.25],
  /** The top of the split wood stacked beside the one who feeds it. */
  kilnWood: [-0.55, 0.36, 0.3],
  /** The top of the furnace's charge, and of the heap that feeds it. */
  furnaceTop: [0, 1.42, 1.25],
  furnaceHeap: [-0.72, 0.3, 0.42],
  /** The middle of the forge's coals. */
  forgeFire: [0, 0.52, 0.98],
  /** The middle of the anvil's face. */
  anvil: [0, 0.54, 0.56],
  /** The middle of the water in the quench pail. */
  quench: [0, 0.3, 0.58],
  /** The swordsmith's anvil, at which he kneels, and his polishing stone. */
  bladeAnvil: [0, 0.54, 0.6],
  bladeStone: [0, 0.32, 0.5],
  /** The hollow of the mortar, and the tray the powder is sieved on to. */
  mortar: [0, 0.7, 0.52],
  tray: [0, 0.62, 0.56],
} as const satisfies Record<string, Vec3>;

const RADIANS = Math.PI / 180;

/** A spot given from where a worker stands, in its building's own space. */
export function fromPlace(place: WorkPlace, [left, up, ahead]: Vec3): Vec3 {
  const c = Math.cos(place.face * RADIANS);
  const s = Math.sin(place.face * RADIANS);
  return [
    place.x + left * c + ahead * s,
    (place.up ?? 0) + up,
    place.z - left * s + ahead * c,
  ];
}

/** Where to stand, facing `face`, to have a thing at (x, z) of the building at
 * `spot`. */
export function placeFor(
  [x, z]: readonly [number, number],
  face: number,
  [left, , ahead]: Vec3,
  rest: Omit<WorkPlace, 'x' | 'z' | 'face'> = {},
): WorkPlace {
  const c = Math.cos(face * RADIANS);
  const s = Math.sin(face * RADIANS);
  return {
    x: x - left * c - ahead * s,
    z: z + left * s - ahead * c,
    face,
    ...rest,
  };
}
