/**
 * The stand-in person: boxes on a small Mixamo-shaped skeleton, with the
 * clips the game needs made in code. Cut down from the crowd test's rig
 * (tools/crowd/rig.ts). Real characters replace the mesh and the clips; the
 * walker module (walker/) takes whatever three.js takes.
 */
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

/** The clip names the bake must hold. */
export type ClipName = 'walk' | 'haul' | 'idle' | 'work';

/** The model stands this many units tall and faces +z. */
export const RIG_HEIGHT = 1.85;
/** Tiles to one unit of the model at true scale: a person is 0.74 tall. */
export const RIG_SCALE = 0.4;

type BoneSpec = [name: string, parent: string | null, x: number, y: number];

const BONES: BoneSpec[] = [
  ['hips', null, 0, 0.95],
  ['spine', 'hips', 0, 1.06],
  ['chest', 'spine', 0, 1.3],
  ['head', 'chest', 0, 1.55],
];
for (const [s, x] of [
  ['L', 1],
  ['R', -1],
] as const) {
  BONES.push(
    [`upperArm${s}`, 'chest', x * 0.25, 1.43],
    [`foreArm${s}`, `upperArm${s}`, x * 0.27, 1.14],
    [`hand${s}`, `foreArm${s}`, x * 0.28, 0.87],
    [`upLeg${s}`, 'hips', x * 0.11, 0.93],
    [`leg${s}`, `upLeg${s}`, x * 0.12, 0.52],
  );
}

export function boneIndex(name: string): number {
  return BONES.findIndex(b => b[0] === name);
}

interface Limb {
  bone: string;
  size: [number, number, number];
  at: [number, number, number];
  colour: number;
  tint?: boolean;
}

const SKIN = 0xd2a079;
const CLOTH = 0xffffff; // the seat's colour multiplies this
const TROUSERS = 0x453b33;
const STRAW = 0xd9bf6a;
const DARK = 0x2e2620;
const IRON = 0x2a2d35;

/** A soldier wears an iron helmet where a civilian wears a straw hat. */
function limbs(soldier: boolean): Limb[] {
  const out: Limb[] = [
    {bone: 'hips', size: [0.36, 0.2, 0.22], at: [0, 0.97, 0], colour: TROUSERS},
    {
      bone: 'spine',
      size: [0.38, 0.24, 0.23],
      at: [0, 1.17, 0],
      colour: CLOTH,
      tint: true,
    },
    {
      bone: 'chest',
      size: [0.46, 0.26, 0.27],
      at: [0, 1.39, 0],
      colour: CLOTH,
      tint: true,
    },
    {bone: 'head', size: [0.27, 0.27, 0.26], at: [0, 1.66, 0], colour: SKIN},
  ];
  if (soldier) {
    // The crown in the seat's colour: from above it is what says whose.
    out.push(
      {bone: 'head', size: [0.38, 0.05, 0.38], at: [0, 1.78, 0], colour: IRON},
      {
        bone: 'head',
        size: [0.3, 0.12, 0.3],
        at: [0, 1.85, 0],
        colour: CLOTH,
        tint: true,
      },
    );
  } else {
    // A broad flat hat: most of what a person is from above.
    out.push({
      bone: 'head',
      size: [0.46, 0.08, 0.46],
      at: [0, 1.81, 0],
      colour: STRAW,
    });
  }
  for (const [s, x] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    out.push(
      {
        bone: `upperArm${s}`,
        size: [0.13, 0.3, 0.14],
        at: [x * 0.29, 1.29, 0],
        colour: CLOTH,
        tint: true,
      },
      {
        bone: `foreArm${s}`,
        size: [0.11, 0.27, 0.11],
        at: [x * 0.3, 1.01, 0],
        colour: SKIN,
      },
      {
        bone: `hand${s}`,
        size: [0.1, 0.12, 0.11],
        at: [x * 0.3, 0.82, 0],
        colour: SKIN,
      },
      {
        bone: `upLeg${s}`,
        size: [0.17, 0.44, 0.18],
        at: [x * 0.12, 0.72, 0],
        colour: TROUSERS,
      },
      {
        bone: `leg${s}`,
        size: [0.14, 0.5, 0.15],
        at: [x * 0.125, 0.27, 0],
        colour: TROUSERS,
      },
      {
        bone: `leg${s}`,
        size: [0.14, 0.09, 0.26],
        at: [x * 0.125, 0.045, 0.05],
        colour: DARK,
      },
    );
  }
  return out;
}

export interface BoxPerson {
  /** Holds the bone hierarchy; at the origin. */
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  /** The two bodies share the skeleton, so one bake serves both. */
  civilian: THREE.BufferGeometry;
  soldier: THREE.BufferGeometry;
  clips: THREE.AnimationClip[];
}

export function buildBoxPerson(): BoxPerson {
  const places = new Map<string, THREE.Vector3>();
  const byName = new Map<string, THREE.Bone>();
  const bones: THREE.Bone[] = [];
  const root = new THREE.Group();
  for (const [name, parent, x, y] of BONES) {
    const bone = new THREE.Bone();
    bone.name = name;
    const here = new THREE.Vector3(x, y, 0);
    places.set(name, here);
    if (parent === null) {
      bone.position.copy(here);
      root.add(bone);
    } else {
      bone.position.copy(here).sub(places.get(parent)!);
      byName.get(parent)!.add(bone);
    }
    byName.set(name, bone);
    bones.push(bone);
  }
  root.updateMatrixWorld(true);
  return {
    root,
    skeleton: new THREE.Skeleton(bones),
    civilian: buildGeometry(false),
    soldier: buildGeometry(true),
    clips: buildClips(),
  };
}

function buildGeometry(soldier: boolean): THREE.BufferGeometry {
  const parts = limbs(soldier).map(limb => {
    const g = new THREE.BoxGeometry(...limb.size).translate(...limb.at);
    g.deleteAttribute('uv');
    const bone = boneIndex(limb.bone);
    const n = g.getAttribute('position').count;
    const colour = new THREE.Color(limb.colour);
    const colours = new Float32Array(n * 3);
    const mask = new Float32Array(n).fill(limb.tint ? 1 : 0);
    const skinIndex = new Uint16Array(n * 4);
    const skinWeight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      colour.toArray(colours, i * 3);
      skinIndex[i * 4] = bone;
      skinWeight[i * 4] = 1;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    g.setAttribute('tintMask', new THREE.BufferAttribute(mask, 1));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
    return g;
  });
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/** Each bone's turn (radians) at `t` cycles into a clip. Facing +z, a
 * positive turn about x swings a hanging limb backwards. */
type Pose = (bone: string, t: number) => [x: number, y: number, z: number];

const TAU = Math.PI * 2;

function walkPose(bone: string, t: number): [number, number, number] {
  const a = (t + (bone.endsWith('L') ? 0 : 0.5)) * TAU;
  switch (bone.slice(0, -1)) {
    case 'upLeg':
      return [-0.52 * Math.sin(a), 0, 0];
    case 'leg':
      return [0.34 * (1 + Math.sin(a - 2)), 0, 0];
    case 'upperArm':
      return [0.6 * Math.sin(a), 0, 0];
    case 'foreArm':
      return [-0.35 - 0.25 * Math.sin(a), 0, 0];
  }
  if (bone === 'chest') return [0.05, 0.12 * Math.sin(t * TAU), 0];
  if (bone === 'spine') return [0.04, -0.06 * Math.sin(t * TAU), 0];
  return [0.015 * Math.sin(t * TAU * 2), 0, 0];
}

/** Walking under a load on the back: bent forward, hands at the straps. */
function haulPose(bone: string, t: number): [number, number, number] {
  const s = bone.slice(0, -1);
  if (s === 'upperArm') return [-0.45, 0, 0];
  if (s === 'foreArm') return [-1.7, 0, 0];
  if (bone === 'spine') return [0.2, -0.04 * Math.sin(t * TAU), 0];
  if (bone === 'chest') return [0.1, 0.05 * Math.sin(t * TAU), 0];
  if (bone === 'head') return [-0.25, 0, 0];
  return walkPose(bone, t);
}

function idlePose(bone: string, t: number): [number, number, number] {
  const breathe = Math.sin(t * TAU);
  if (bone === 'chest') return [0.03 * breathe, 0, 0];
  if (bone === 'head') return [0, 0.4 * Math.sin(t * TAU), 0];
  if (bone.startsWith('upperArm')) return [0.04 * breathe, 0, 0];
  return [0.008 * breathe, 0, 0];
}

/** Both arms up and down hard: chopping, hammering, hoeing. */
function workPose(bone: string, t: number): [number, number, number] {
  // Up slowly, down fast.
  const swing = t < 0.7 ? t / 0.7 : 1 - (t - 0.7) / 0.3;
  const s = bone.slice(0, -1);
  if (s === 'upperArm') return [-0.4 - 2.1 * swing, 0, 0];
  if (s === 'foreArm') return [-0.3 - 0.5 * swing, 0, 0];
  if (bone === 'spine') return [0.35 - 0.4 * swing, 0, 0];
  if (bone === 'chest') return [0.15 - 0.2 * swing, 0, 0];
  if (s === 'upLeg') return [bone.endsWith('L') ? -0.35 : 0.25, 0, 0];
  if (s === 'leg') return [bone.endsWith('L') ? 0.35 : 0.15, 0, 0];
  return [0, 0, 0];
}

function buildClips(): THREE.AnimationClip[] {
  const make = (
    name: ClipName,
    duration: number,
    pose: Pose,
    bob: number,
  ): THREE.AnimationClip => {
    const keys = Math.round(duration * 30) + 1;
    const times = Array.from(
      {length: keys},
      (_, k) => (k / (keys - 1)) * duration,
    );
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const tracks: THREE.KeyframeTrack[] = BONES.map(([bone]) => {
      const values: number[] = [];
      for (let k = 0; k < keys; k++) {
        e.set(...pose(bone, k / (keys - 1)));
        q.setFromEuler(e);
        values.push(q.x, q.y, q.z, q.w);
      }
      return new THREE.QuaternionKeyframeTrack(
        `${bone}.quaternion`,
        times,
        values,
      );
    });
    const hipY = BONES[0]![3];
    const positions: number[] = [];
    for (let k = 0; k < keys; k++) {
      const t = k / (keys - 1);
      positions.push(0, hipY + bob * Math.abs(Math.cos(t * TAU)), 0);
    }
    tracks.push(
      new THREE.VectorKeyframeTrack('hips.position', times, positions),
    );
    return new THREE.AnimationClip(name, duration, tracks);
  };
  return [
    make('walk', 1, walkPose, 0.07),
    make('haul', 1, haulPose, 0.05),
    make('idle', 2, idlePose, 0),
    make('work', 1.1, workPose, 0),
  ];
}
