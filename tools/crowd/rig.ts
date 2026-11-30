/**
 * A stand-in for a Synty character with Mixamo clips: a Mixamo-shaped
 * skeleton, a skinned mesh made of boxes, and walk / carry / idle clips with
 * a track on every bone. The boxes can be subdivided so the mesh costs as
 * much to draw as a real low-poly character.
 */
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

/** 'box' is the placeholder person; 'synty' is the same shape cut into about
 * 3,000 triangles, standing in for a Synty character. */
export type Detail = 'box' | 'synty';

type BoneSpec = [name: string, parent: string | null, x: number, y: number];

/** Joint positions in the bind pose, a person 1.8 tall facing +z. */
const BODY_BONES: BoneSpec[] = [
  ['hips', null, 0, 0.95],
  ['spine', 'hips', 0, 1.06],
  ['spine1', 'spine', 0, 1.18],
  ['chest', 'spine1', 0, 1.3],
  ['neck', 'chest', 0, 1.5],
  ['head', 'neck', 0, 1.58],
];

for (const [s, x] of [
  ['L', 1],
  ['R', -1],
] as const) {
  BODY_BONES.push(
    [`shoulder${s}`, 'chest', x * 0.1, 1.44],
    [`upperArm${s}`, `shoulder${s}`, x * 0.25, 1.43],
    [`foreArm${s}`, `upperArm${s}`, x * 0.27, 1.14],
    [`hand${s}`, `foreArm${s}`, x * 0.28, 0.87],
    [`upLeg${s}`, 'hips', x * 0.11, 0.93],
    [`leg${s}`, `upLeg${s}`, x * 0.12, 0.52],
    [`foot${s}`, `leg${s}`, x * 0.12, 0.1],
    [`toe${s}`, `foot${s}`, x * 0.12, 0.04],
  );
}

/** A full Mixamo skeleton adds fifteen finger joints to each hand. No box
 * hangs on them; they cost what bones cost. */
function fingerBones(): BoneSpec[] {
  const out: BoneSpec[] = [];
  for (const [s, x] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    for (let finger = 0; finger < 5; finger++) {
      let parent = `hand${s}`;
      for (let joint = 0; joint < 3; joint++) {
        const name = `finger${s}${finger}_${joint}`;
        out.push([
          name,
          parent,
          x * (0.25 + finger * 0.015),
          0.82 - joint * 0.03,
        ]);
        parent = name;
      }
    }
  }
  return out;
}

interface Limb {
  bone: string;
  size: [number, number, number];
  at: [number, number, number];
  color: number;
  tint?: boolean;
}

const SKIN = 0xc99a72;
const CLOTH = 0xffffff; // team colour multiplies this
const TROUSERS = 0x4a4038;
const STRAW = 0xc2a860;
const DARK = 0x2e2620;

function limbs(): Limb[] {
  const out: Limb[] = [
    {
      bone: 'hips',
      size: [0.34, 0.18, 0.2],
      at: [0, 0.97, 0],
      color: TROUSERS,
    },
    {
      bone: 'spine1',
      size: [0.34, 0.22, 0.2],
      at: [0, 1.16, 0],
      color: CLOTH,
      tint: true,
    },
    {
      bone: 'chest',
      size: [0.42, 0.24, 0.23],
      at: [0, 1.37, 0],
      color: CLOTH,
      tint: true,
    },
    {bone: 'head', size: [0.25, 0.25, 0.24], at: [0, 1.65, 0], color: SKIN},
    // A broad flat hat: most of what a person is from above.
    {bone: 'head', size: [0.52, 0.07, 0.52], at: [0, 1.81, 0], color: STRAW},
  ];
  for (const [s, x] of [
    ['L', 1],
    ['R', -1],
  ] as const) {
    out.push(
      {
        bone: `upperArm${s}`,
        size: [0.12, 0.3, 0.13],
        at: [x * 0.26, 1.29, 0],
        color: CLOTH,
        tint: true,
      },
      {
        bone: `foreArm${s}`,
        size: [0.1, 0.27, 0.1],
        at: [x * 0.275, 1.01, 0],
        color: SKIN,
      },
      {
        bone: `hand${s}`,
        size: [0.09, 0.11, 0.1],
        at: [x * 0.28, 0.82, 0],
        color: SKIN,
      },
      {
        bone: `upLeg${s}`,
        size: [0.16, 0.42, 0.17],
        at: [x * 0.115, 0.72, 0],
        color: TROUSERS,
      },
      {
        bone: `leg${s}`,
        size: [0.13, 0.42, 0.14],
        at: [x * 0.12, 0.31, 0],
        color: TROUSERS,
      },
      {
        bone: `foot${s}`,
        size: [0.13, 0.1, 0.24],
        at: [x * 0.12, 0.05, 0.05],
        color: DARK,
      },
    );
  }
  return out;
}

export interface Rig {
  /** Holds the bone hierarchy; at the origin. */
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  geometry: THREE.BufferGeometry;
  clips: THREE.AnimationClip[];
  triangles: number;
  vertices: number;
}

export function buildRig(detail: Detail, fingers: boolean): Rig {
  const specs = fingers ? [...BODY_BONES, ...fingerBones()] : BODY_BONES;
  const world = new Map<string, THREE.Vector3>();
  const byName = new Map<string, THREE.Bone>();
  const bones: THREE.Bone[] = [];
  const root = new THREE.Group();
  for (const [name, parent, x, y] of specs) {
    const bone = new THREE.Bone();
    bone.name = name;
    const here = new THREE.Vector3(x, y, 0);
    world.set(name, here);
    if (parent === null) {
      bone.position.copy(here);
      root.add(bone);
    } else {
      bone.position.copy(here).sub(world.get(parent)!);
      byName.get(parent)!.add(bone);
    }
    byName.set(name, bone);
    bones.push(bone);
  }
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  const geometry = buildGeometry(detail, specs);
  return {
    root,
    skeleton,
    geometry,
    clips: buildClips(specs),
    triangles: geometry.index!.count / 3,
    vertices: geometry.getAttribute('position').count,
  };
}

function buildGeometry(
  detail: Detail,
  specs: BoneSpec[],
): THREE.BufferGeometry {
  const index = new Map(specs.map((s, i) => [s[0], i]));
  const cuts = detail === 'box' ? 1 : 4;
  const parts = limbs().map(limb => {
    const [w, h, d] = limb.size;
    const g = new THREE.BoxGeometry(w, h, d, cuts, cuts, cuts);
    g.translate(...limb.at);
    g.deleteAttribute('uv');
    const bone = index.get(limb.bone)!;
    const parentName = specs[bone]![1];
    const parent = parentName === null ? bone : index.get(parentName)!;
    const pos = g.getAttribute('position');
    const n = pos.count;
    const color = new THREE.Color(limb.color);
    const colors = new Float32Array(n * 3);
    const mask = new Float32Array(n).fill(limb.tint ? 1 : 0);
    const skinIndex = new Uint16Array(n * 4);
    const skinWeight = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      color.toArray(colors, i * 3);
      // The top of a limb shares itself with the joint above, as a skinned
      // character's vertices do around every joint.
      const down = (limb.at[1] + h / 2 - pos.getY(i)) / h;
      const own = parent === bone ? 1 : 0.55 + 0.45 * Math.min(1, down * 2);
      skinIndex[i * 4] = bone;
      skinIndex[i * 4 + 1] = parent;
      skinWeight[i * 4] = own;
      skinWeight[i * 4 + 1] = 1 - own;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.setAttribute('tintMask', new THREE.BufferAttribute(mask, 1));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(skinWeight, 4));
    return g;
  });
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

type Pose = (bone: string, t: number) => [x: number, y: number, z: number];

const TAU = Math.PI * 2;

/** Rotations in radians. Facing +z, a positive x rotation swings a hanging
 * limb backwards. */
function walkPose(bone: string, t: number): [number, number, number] {
  const side = bone.endsWith('L') ? 0 : 0.5;
  const a = (t + side) * TAU;
  const s = bone.slice(0, -1);
  switch (s) {
    case 'upLeg':
      return [-0.62 * Math.sin(a), 0, 0];
    case 'leg':
      return [0.55 * (1 + Math.sin(a - 2)), 0, 0];
    case 'foot':
      return [0.2 * Math.sin(a + 1), 0, 0];
    case 'upperArm':
      return [0.5 * Math.sin(a), 0, 0];
    case 'foreArm':
      return [-0.35 - 0.25 * Math.sin(a), 0, 0];
  }
  if (bone === 'chest') return [0.05, 0.12 * Math.sin(t * TAU), 0];
  if (bone === 'spine') return [0.04, -0.06 * Math.sin(t * TAU), 0];
  return [0.015 * Math.sin(t * TAU * 2), 0, 0];
}

function carryPose(bone: string, t: number): [number, number, number] {
  const s = bone.slice(0, -1);
  if (s === 'upperArm') return [-0.75, 0, 0];
  if (s === 'foreArm') return [-0.95, 0, 0];
  if (bone === 'spine') return [-0.08, 0, 0];
  if (bone === 'chest') return [-0.04, 0.03 * Math.sin(t * TAU), 0];
  return walkPose(bone, t);
}

function idlePose(bone: string, t: number): [number, number, number] {
  const breathe = Math.sin(t * TAU);
  if (bone === 'chest') return [0.03 * breathe, 0, 0];
  if (bone === 'head') return [0, 0.35 * Math.sin(t * TAU), 0];
  if (bone.startsWith('upperArm')) return [0.04 * breathe, 0, 0];
  return [0.008 * breathe, 0, 0];
}

function buildClips(specs: BoneSpec[]): THREE.AnimationClip[] {
  const make = (
    name: string,
    duration: number,
    pose: Pose,
    bob: number,
  ): THREE.AnimationClip => {
    const keys = Math.round(duration * 30) + 1;
    const times = Float32Array.from(
      {length: keys},
      (_, k) => (k / (keys - 1)) * duration,
    );
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const tracks: THREE.KeyframeTrack[] = specs.map(([bone]) => {
      const values = new Float32Array(keys * 4);
      for (let k = 0; k < keys; k++) {
        e.set(...pose(bone, k / (keys - 1)));
        q.setFromEuler(e).toArray(values, k * 4);
      }
      return new THREE.QuaternionKeyframeTrack(
        `${bone}.quaternion`,
        times as unknown as number[],
        values as unknown as number[],
      );
    });
    const hipY = specs[0]![3];
    const positions = new Float32Array(keys * 3);
    for (let k = 0; k < keys; k++) {
      const t = k / (keys - 1);
      positions[k * 3 + 1] = hipY + bob * Math.abs(Math.cos(t * TAU));
    }
    tracks.push(
      new THREE.VectorKeyframeTrack(
        'hips.position',
        times as unknown as number[],
        positions as unknown as number[],
      ),
    );
    return new THREE.AnimationClip(name, duration, tracks);
  };
  return [
    make('walk', 1, walkPose, 0.06),
    make('carry', 1, carryPose, 0.05),
    make('idle', 2, idlePose, 0),
  ];
}
