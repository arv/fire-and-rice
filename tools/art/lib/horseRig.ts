/**
 * The horse's skeleton: where every joint is as it stands, in metres, facing
 * +z with its hooves on the ground and the saddle over the origin.
 *
 * A small Japanese horse like the Kiso, drawn larger than life so that it
 * carries its rider (tack.ts, SADDLE_HEIGHT): a deep barrel, short sturdy
 * legs, a strong arched neck and a big head.
 *
 * Every bone is bound with no turn of its own, and all hang side by side from
 * the model, not from one another. A pose is therefore each bone's whole
 * place in the horse (src/render/art/horseGait.ts).
 */
import * as THREE from 'three';

export type Vec = readonly [number, number, number];

/** The legs, fore and hind, left (+x) and right. */
export const LEGS = ['FrontL', 'FrontR', 'BackL', 'BackR'] as const;
export type Leg = (typeof LEGS)[number];

export const isFront = (leg: Leg): boolean => leg.startsWith('Front');
export const sideOf = (leg: Leg): 1 | -1 => (leg.endsWith('L') ? 1 : -1);

/** A leg's joints from the pivot down, as it stands: on the +x side. */
export interface LegJoints {
  /** Where the whole leg swings from: high on the shoulder blade, or the
   * point of the pelvis. */
  pivot: Vec;
  /** The point of the shoulder, or the hip joint: a bulge in the upper leg,
   * which moves as one with the pivot. */
  point: Vec;
  /** The elbow, or the stifle. */
  mid: Vec;
  /** The knee, or the hock. */
  low: Vec;
  fetlock: Vec;
  /** The top of the hoof. */
  coronet: Vec;
}

export const FRONT: LegJoints = {
  pivot: [0.17, 1.36, 0.4],
  point: [0.2, 1.08, 0.58],
  mid: [0.19, 0.86, 0.415],
  low: [0.18, 0.485, 0.465],
  fetlock: [0.18, 0.185, 0.455],
  coronet: [0.18, 0.085, 0.505],
};

export const BACK: LegJoints = {
  pivot: [0.17, 1.38, -0.5],
  point: [0.2, 1.2, -0.65],
  mid: [0.215, 0.93, -0.425],
  low: [0.19, 0.585, -0.78],
  fetlock: [0.19, 0.185, -0.69],
  coronet: [0.19, 0.085, -0.64],
};

export function jointsOf(leg: Leg): LegJoints {
  const base = isFront(leg) ? FRONT : BACK;
  const s = sideOf(leg);
  const m = ([x, y, z]: Vec): Vec => [x * s, y, z];
  return {
    pivot: m(base.pivot),
    point: m(base.point),
    mid: m(base.mid),
    low: m(base.low),
    fetlock: m(base.fetlock),
    coronet: m(base.coronet),
  };
}

/** The bones of a leg, from the pivot down. */
export interface LegBoneNames {
  upper: string;
  mid: string;
  cannon: string;
  pastern: string;
  hoof: string;
}

export function legBoneNames(leg: Leg): LegBoneNames {
  const kind = isFront(leg) ? 'Front' : 'Back';
  const side = leg.slice(-1);
  return {
    upper: `${kind}Upper${side}`,
    mid: `${kind}Mid${side}`,
    cannon: `${kind}Cannon${side}`,
    pastern: `${kind}Pastern${side}`,
    hoof: `${kind}Hoof${side}`,
  };
}

/** Where the bones of the body turn. */
export const JOINT = {
  /** The middle of the barrel, which the rider and the packs go with. */
  Body: [0, 1.18, -0.08],
  /** The hindquarters, which swing under the saddle's back. */
  Hips: [0, 1.32, -0.42],
  /** The forehand. */
  Chest: [0, 1.28, 0.34],
  Neck1: [0, 1.32, 0.5],
  Neck2: [0, 1.62, 0.76],
  Head: [0, 1.9, 0.98],
  /** The standing mane along the crest, which sways after the neck. */
  Mane1: [0, 1.62, 0.55],
  Mane2: [0, 1.88, 0.76],
  Forelock: [0, 2.02, 1.07],
  EarL: [0.07, 2.01, 1.0],
  EarR: [-0.07, 2.01, 1.0],
  Tail1: [0, 1.43, -0.83],
  Tail2: [0, 1.28, -0.98],
  Tail3: [0, 0.94, -1.02],
} as const satisfies Record<string, Vec>;

/** The head has its own axes, from the poll between the ears: `s` metres down
 * the face towards the lips, and `h` out from its front. */
const POLL: Vec = [0, 1.965, 1.005];
const DOWN_FACE: Vec = [0, -0.78, 0.6258];
const OFF_FACE: Vec = [0, 0.6258, 0.78];

/** The head is drawn this much over the size it is given in: big, to go with
 * the strong neck. */
export const HEAD_SIZE = 1.12;

/** A spot on or in the head. */
export function onFace(x: number, s: number, h: number): Vec {
  return [
    x * HEAD_SIZE,
    POLL[1] + (DOWN_FACE[1] * s + OFF_FACE[1] * h) * HEAD_SIZE,
    POLL[2] + (DOWN_FACE[2] * s + OFF_FACE[2] * h) * HEAD_SIZE,
  ];
}

/** How far down the face a spot is, and how far out from it. */
export function faceOf(y: number, z: number): [s: number, h: number] {
  const dy = (y - POLL[1]) / HEAD_SIZE;
  const dz = (z - POLL[2]) / HEAD_SIZE;
  return [
    dy * DOWN_FACE[1] + dz * DOWN_FACE[2],
    dy * OFF_FACE[1] + dz * OFF_FACE[2],
  ];
}

export type BodyBone = keyof typeof JOINT;

/** Where the bit lies in the mouth, on the +x side, as it stands. */
export const BIT: Vec = onFace(0.078, 0.468, -0.062);

export const BONE_NAMES: readonly string[] = [
  ...Object.keys(JOINT),
  ...LEGS.flatMap(leg => Object.values(legBoneNames(leg))),
];

/** Where a bone is bound. */
export function restOf(name: string): Vec {
  if (name in JOINT) return JOINT[name as BodyBone];
  for (const leg of LEGS) {
    const names = legBoneNames(leg);
    const j = jointsOf(leg);
    if (name === names.upper) return j.pivot;
    if (name === names.mid) return j.mid;
    if (name === names.cannon) return j.low;
    if (name === names.pastern) return j.fetlock;
    if (name === names.hoof) return j.coronet;
  }
  throw new Error(`the horse has no bone called ${name}`);
}

/** A new skeleton standing, its bones in `BONE_NAMES`' order and all the
 * model's own children. */
export function buildSkeleton(model: THREE.Object3D): THREE.Skeleton {
  const bones = BONE_NAMES.map(name => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.set(...restOf(name));
    model.add(bone);
    return bone;
  });
  model.updateMatrixWorld(true);
  return new THREE.Skeleton(bones);
}
