/**
 * A stand-in for one of the pack's people, for tests of the clips: its
 * skeleton with nothing on it, posed as a design poses it, with what the
 * design puts in its hands. The pieces themselves are licensed and are not
 * read here, so a thing in a hand is only where its pivot is, and the box
 * round it where that has been measured (`BOXES`).
 */
import * as THREE from 'three';
import {applyPose, closeFist} from '../../../tools/art/lib/unit.ts';
import type {UnitRecipe} from '../../../tools/art/recipes/unitTypes.ts';
import type {Rig} from './rig.ts';

type Triple = readonly [number, number, number];

/** The long tools, measured from the pack's pieces: the two far corners of
 * the box round each, in its own space. Such a piece's stand-in is that box. */
const BOXES: Readonly<Record<string, readonly [Triple, Triple]>> = {
  SM_Gen_Wep_Axe_01: [
    [-0.21, -0.18, -0.04],
    [0.06, 0.56, 0.04],
  ],
  SM_Gen_Wep_Pickaxe_01: [
    [-0.28, -0.17, -0.04],
    [0.25, 0.56, 0.04],
  ],
  SM_Gen_Wep_Spade_01: [
    [-0.11, -0.34, -0.05],
    [0.11, 0.78, 0.03],
  ],
  SM_Wep_Staff_01: [
    [-0.03, -1.16, -0.03],
    [0.03, 1.16, 0.02],
  ],
  SM_Prop_Rake_01: [
    [-0.32, -1.04, -0.16],
    [0.32, 0.42, 0.03],
  ],
  SM_Prop_Broom_01: [
    [-0.25, -1.32, -0.26],
    [0.27, 0.28, 0.26],
  ],
};

/** Their handles, which lie along the pieces' own y: where the two ends of
 * each are. A handle is as long as its piece, but for the broom's, which
 * stops where the bristles begin. */
export const HANDLES: Readonly<Record<string, readonly [number, number]>> = {
  ...Object.fromEntries(
    Object.entries(BOXES).map(([piece, [min, max]]) => [
      piece,
      [min[1], max[1]],
    ]),
  ),
  SM_Prop_Broom_01: [-0.9, 0.28],
};

/** The pack's villager as it comes (metres, facing +z, arms straight out):
 * each joint, what it hangs from, and where it is. */
const JOINTS: readonly [string, string | null, number, number, number][] = [
  ['pelvis', null, 0, 0.876, 0],
  ['spine_01', 'pelvis', 0, 0.979, -0.016],
  ['spine_02', 'spine_01', 0, 1.16, -0.007],
  ['spine_03', 'spine_02', 0, 1.337, -0.033],
  ['neck_01', 'spine_03', 0, 1.449, -0.024],
  ['head', 'neck_01', 0, 1.569, -0.005],
  ['thigh_l', 'pelvis', 0.099, 0.832, -0.02],
  ['calf_l', 'thigh_l', 0.112, 0.432, -0.02],
  ['foot_l', 'calf_l', 0.114, 0.056, -0.037],
  ['ball_l', 'foot_l', 0.114, -0.003, 0.06],
  ['clavicle_l', 'spine_03', 0.074, 1.392, 0.014],
  ['upperarm_l', 'clavicle_l', 0.191, 1.39, -0.048],
  ['lowerarm_l', 'upperarm_l', 0.529, 1.361, -0.053],
  ['hand_l', 'lowerarm_l', 0.8, 1.361, -0.034],
  ['index_01_l', 'hand_l', 0.904, 1.365, -0.007],
  ['index_02_l', 'index_01_l', 0.944, 1.365, -0.002],
  ['index_03_l', 'index_02_l', 0.981, 1.357, 0.002],
  ['middle_01_l', 'hand_l', 0.899, 1.36, -0.067],
  ['middle_02_l', 'middle_01_l', 0.942, 1.355, -0.071],
  ['middle_03_l', 'middle_02_l', 0.976, 1.35, -0.072],
  ['thumb_01_l', 'hand_l', 0.839, 1.349, 0.011],
  ['thumb_02_l', 'thumb_01_l', 0.892, 1.338, 0.044],
  ['thumb_03_l', 'thumb_02_l', 0.94, 1.312, 0.06],
];

/** A stand-in for a design as the game poses it: the skeleton in the
 * design's pose, fists closed, with what it holds in its hands. */
export function standIn(recipe: UnitRecipe): THREE.Group {
  const root = new THREE.Group();
  const placed = new Map<string, {bone: THREE.Bone; at: THREE.Vector3}>();
  const mirrored = JOINTS.filter(([name]) => name.endsWith('_l')).map(
    ([name, parent, x, y, z]) =>
      [
        name.replace(/_l$/, '_r'),
        parent!.replace(/_l$/, '_r'),
        -x,
        y,
        z,
      ] as const,
  );
  for (const [name, parent, x, y, z] of [...JOINTS, ...mirrored]) {
    const bone = new THREE.Bone();
    bone.name = name;
    const at = new THREE.Vector3(x, y, z);
    const above = parent ? placed.get(parent) : undefined;
    bone.position.copy(at).sub(above?.at ?? new THREE.Vector3());
    (above?.bone ?? root).add(bone);
    placed.set(name, {bone, at});
  }
  applyPose(root, recipe.pose);
  const give: (() => void)[] = [];
  for (const side of ['l', 'r'] as const) {
    const hand = placed.get(`hand_${side}`)!.bone;
    const held = recipe.items.filter(item => item.on === `hand_${side}`);
    if (held.length > 0) closeFist(root, side);
    for (const item of held) {
      const holder = new THREE.Group();
      holder.name = item.piece ?? '';
      const [min, max] = BOXES[holder.name] ?? [
        [-0.01, -0.01, -0.01],
        [0.01, 0.01, 0.01],
      ];
      const box = new THREE.Box3(
        new THREE.Vector3(...min),
        new THREE.Vector3(...max),
      );
      // Drawn out as the piece is (tools/art/lib/unit.ts).
      if (item.drawn) {
        const {below, times} = item.drawn;
        for (const end of [box.min, box.max]) {
          if (end.y < below) end.y = below + (end.y - below) * times;
        }
      }
      const size = box.getSize(new THREE.Vector3());
      const middle = box.getCenter(new THREE.Vector3());
      holder.add(
        new THREE.Mesh(
          new THREE.BoxGeometry(size.x, size.y, size.z).translate(
            middle.x,
            middle.y,
            middle.z,
          ),
        ),
      );
      hand.getWorldPosition(holder.position).add(new THREE.Vector3(...item.at));
      const [x, y, z] = (item.rotate ?? [0, 0, 0]).map(
        THREE.MathUtils.degToRad,
      );
      holder.rotation.set(x!, y!, z!);
      holder.scale.setScalar(item.scale ?? 1);
      root.add(holder);
      holder.updateWorldMatrix(false, true);
      give.push(() => hand.attach(holder));
    }
  }
  for (const hand of give) hand();
  return root;
}

/** Every joint of the stand-in. */
export const BONES: readonly string[] = JOINTS.flatMap(([name]) =>
  name.endsWith('_l') ? [name, name.replace(/_l$/, '_r')] : [name],
);

/** How thick the body is taken to be about its joints, since the stand-in has
 * no flesh: metres from the middle of each part to its skin. */
const GIRTH = {trunk: 0.13, head: 0.12, thigh: 0.08, calf: 0.06, arm: 0.05};

/** The points looked at along a straight thing, from one end to the other. */
const ALONG = Array.from({length: 101}, (_, i) => i / 100);

/**
 * How far a straight thing, from `from` to `to`, is from the trunk of the
 * body it belongs to, which goes from shoulder to shoulder and down to the
 * hips: less than 0 where it goes through it.
 */
export function clearOfTrunk(
  rig: Rig,
  from: THREE.Vector3,
  to: THREE.Vector3,
): number {
  const at = (name: string): THREE.Vector3 => rig.where(name);
  const trunk = [
    new THREE.Triangle(at('upperarm_l'), at('upperarm_r'), at('thigh_r')),
    new THREE.Triangle(at('upperarm_l'), at('thigh_r'), at('thigh_l')),
  ];
  const near = new THREE.Vector3();
  let clear = Infinity;
  for (const u of ALONG) {
    const on = from.clone().lerp(to, u);
    for (const part of trunk) {
      part.closestPointToPoint(on, near);
      clear = Math.min(clear, near.distanceTo(on) - GIRTH.trunk);
    }
  }
  return clear;
}

/**
 * How far a straight thing, from `from` to `to`, is from the body it belongs
 * to: less than 0 where it goes through the trunk, the head, a leg or an
 * upper arm. The forearms are left out, for a hand is on what it holds.
 */
export function clearOfBody(
  rig: Rig,
  from: THREE.Vector3,
  to: THREE.Vector3,
): number {
  const at = (name: string): THREE.Vector3 => rig.where(name);
  const sides = ['l', 'r'] as const;
  // The head's bone is at the foot of the skull.
  const crown = at('head').multiplyScalar(2).sub(at('neck_01'));
  const bones: [THREE.Line3, number][] = [
    [new THREE.Line3(at('neck_01'), crown), GIRTH.head],
    ...sides.flatMap((side): [THREE.Line3, number][] => [
      [new THREE.Line3(at(`thigh_${side}`), at(`calf_${side}`)), GIRTH.thigh],
      [new THREE.Line3(at(`calf_${side}`), at(`foot_${side}`)), GIRTH.calf],
      [
        new THREE.Line3(at(`upperarm_${side}`), at(`lowerarm_${side}`)),
        GIRTH.arm,
      ],
    ]),
  ];
  const near = new THREE.Vector3();
  let clear = clearOfTrunk(rig, from, to);
  for (const u of ALONG) {
    const on = from.clone().lerp(to, u);
    for (const [bone, girth] of bones) {
      bone.closestPointToPoint(on, true, near);
      clear = Math.min(clear, near.distanceTo(on) - girth);
    }
  }
  return clear;
}
