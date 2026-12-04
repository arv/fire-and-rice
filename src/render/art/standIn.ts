/**
 * A stand-in for one of the pack's people, for tests of the clips: its
 * skeleton with nothing on it, posed as a design poses it, with what the
 * design puts in its hands. The pieces themselves are licensed and are not
 * read here, so a thing in a hand is only where its pivot is.
 */
import * as THREE from 'three';
import {applyPose, closeFist} from '../../../tools/art/lib/unit.ts';
import type {UnitRecipe} from '../../../tools/art/recipes/unitTypes.ts';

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
      holder.add(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.02, 0.02)));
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
