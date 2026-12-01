/**
 * Posing a character by hand. The pack's people come with no clips, so a clip
 * is a function that starts from the design's own pose, where everything in
 * the hands was placed, and turns joints from there.
 *
 * Turns are about the axes of the character as it stands: it faces +z, +y is
 * up and its left hand is on the +x side. About x, a positive turn tips an
 * upright limb forward and swings a hanging one back.
 */
import * as THREE from 'three';

export type Axis = 'x' | 'y' | 'z';

export interface Rig {
  /** Holds the posed character. */
  readonly root: THREE.Object3D;
  /** Back to the design's pose. */
  reset(): void;
  /** Turn a joint, and all below it, about an axis through it. */
  turn(joint: string, axis: Axis, degrees: number): void;
  /** Turn a joint to face a given way in the world. */
  face(joint: string, facing: THREE.Quaternion): void;
  /** Put a joint exactly here, whatever it hangs from is doing. */
  place(joint: string, matrix: THREE.Matrix4): void;
  /** Move the hips, and so the whole body, in metres. */
  shift(x: number, y: number, z: number): void;
  /** Where a joint is now, which way it is turned, and both as a matrix. */
  where(joint: string): THREE.Vector3;
  quaternion(joint: string): THREE.Quaternion;
  matrix(joint: string): THREE.Matrix4;
  /**
   * Turn a hand to face a given way, whatever its arm does. The forearm
   * takes half of the roll, so that the wrist is not wrung.
   */
  orient(hand: 'hand_l' | 'hand_r', facing: THREE.Quaternion): void;
  /**
   * Bend and aim a limb of two bones so that `end` comes to `target`, or as
   * near as it can reach. The middle joint keeps to the side it is bent to,
   * or is swung round towards `pole` if that is given.
   */
  reach(
    root: string,
    middle: string,
    end: string,
    target: THREE.Vector3,
    pole?: THREE.Vector3,
  ): void;
}

const AXES = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
};

/** `root` holds the posed character and stands at the origin. */
export function rigOf(root: THREE.Object3D): Rig {
  root.updateMatrixWorld(true);
  const bones = new Map<string, THREE.Object3D>();
  root.traverse(object => {
    if (object instanceof THREE.Bone) bones.set(object.name, object);
  });
  const bone = (name: string): THREE.Object3D => {
    const found = bones.get(name);
    if (!found) throw new Error(`no bone called ${name}`);
    return found;
  };
  const base = [...bones.values()].map(b => ({
    bone: b,
    quaternion: b.quaternion.clone(),
    position: b.position.clone(),
    scale: b.scale.clone(),
  }));
  const swing = new THREE.Quaternion();
  const world = new THREE.Quaternion();
  const parent = new THREE.Quaternion();
  const at = new THREE.Vector3();
  /** Turn a joint by a rotation given in the world's axes. */
  const apply = (joint: THREE.Object3D, rotation: THREE.Quaternion): void => {
    joint.getWorldQuaternion(world);
    joint.parent!.getWorldQuaternion(parent);
    joint.quaternion.copy(parent.invert().multiply(rotation).multiply(world));
    joint.updateWorldMatrix(false, true);
  };
  const where = (name: string): THREE.Vector3 =>
    bone(name).getWorldPosition(new THREE.Vector3());
  const quaternionOf = (name: string): THREE.Quaternion =>
    bone(name).getWorldQuaternion(new THREE.Quaternion());
  /** Turn a joint to face a given way in the world. */
  const face = (joint: THREE.Object3D, facing: THREE.Quaternion): void => {
    joint.parent!.getWorldQuaternion(parent);
    joint.quaternion.copy(parent.invert().multiply(facing));
    joint.updateWorldMatrix(false, true);
  };
  return {
    root,
    reset() {
      for (const was of base) {
        was.bone.quaternion.copy(was.quaternion);
        was.bone.position.copy(was.position);
        was.bone.scale.copy(was.scale);
      }
      root.updateMatrixWorld(true);
    },
    turn(name, axis, degrees) {
      if (degrees === 0) return;
      swing.setFromAxisAngle(AXES[axis], THREE.MathUtils.degToRad(degrees));
      apply(bone(name), swing);
    },
    where,
    face(name, facing) {
      face(bone(name), facing);
    },
    place(name, matrix) {
      const joint = bone(name);
      new THREE.Matrix4()
        .copy(joint.parent!.matrixWorld)
        .invert()
        .multiply(matrix)
        .decompose(joint.position, joint.quaternion, joint.scale);
      joint.updateWorldMatrix(false, true);
    },
    quaternion: quaternionOf,
    matrix(name) {
      return bone(name).matrixWorld.clone();
    },
    orient(name, facing) {
      const hand = bone(name);
      const fore = hand.parent!;
      const before = base.find(was => was.bone === hand)!.quaternion;
      face(hand, facing);
      // How far the wrist has rolled about the forearm since the design.
      const axis = hand.position.clone().normalize();
      const rolled = hand.quaternion.clone().multiply(before.clone().invert());
      const along = axis.dot(new THREE.Vector3(rolled.x, rolled.y, rolled.z));
      let angle = 2 * Math.atan2(along, rolled.w);
      if (angle > Math.PI) angle -= 2 * Math.PI;
      if (angle < -Math.PI) angle += 2 * Math.PI;
      fore.quaternion.multiply(
        new THREE.Quaternion().setFromAxisAngle(axis, angle / 2),
      );
      fore.updateWorldMatrix(false, true);
      face(hand, facing);
    },
    reach(rootName, middleName, endName, target, pole) {
      let a = where(rootName);
      let b = where(middleName);
      let c = where(endName);
      const upper = a.distanceTo(b);
      const lower = b.distanceTo(c);
      // How far apart the ends must be: no further than the limb is long.
      const span = THREE.MathUtils.clamp(
        a.distanceTo(target),
        Math.abs(upper - lower) + 1e-4,
        upper + lower - 1e-4,
      );
      const angle = (x: number, y: number, far: number): number =>
        Math.acos(
          THREE.MathUtils.clamp(
            (x * x + y * y - far * far) / (2 * x * y),
            -1,
            1,
          ),
        );
      // Open or close the middle joint in the plane it is bent in.
      const toRoot = a.clone().sub(b).normalize();
      const toEnd = c.clone().sub(b).normalize();
      const axis = toRoot.clone().cross(toEnd);
      if (axis.lengthSq() < 1e-8) axis.set(1, 0, 0);
      swing.setFromAxisAngle(
        axis.normalize(),
        angle(upper, lower, span) - toRoot.angleTo(toEnd),
      );
      apply(bone(middleName), swing);
      // Then aim the whole limb.
      a = where(rootName);
      b = where(middleName);
      c = where(endName);
      swing.setFromUnitVectors(
        c.sub(a).normalize(),
        target.clone().sub(a).normalize(),
      );
      apply(bone(rootName), swing);
      if (!pole) return;
      // Round the line from the shoulder to the hand, which leaves both ends
      // where they are, until the elbow is on the side asked for.
      a = where(rootName);
      const line = where(endName).sub(a).normalize();
      const flat = (v: THREE.Vector3): THREE.Vector3 =>
        v.addScaledVector(line, -v.dot(line)).normalize();
      const from = flat(where(middleName).sub(a));
      const to = flat(pole.clone());
      swing.setFromAxisAngle(
        line,
        Math.atan2(
          line.dot(new THREE.Vector3().crossVectors(from, to)),
          from.dot(to),
        ),
      );
      apply(bone(rootName), swing);
    },
    shift(x, y, z) {
      const hips = bone('pelvis');
      hips.getWorldPosition(at);
      at.x += x;
      at.y += y;
      at.z += z;
      hips.position.copy(hips.parent!.worldToLocal(at));
      hips.updateWorldMatrix(false, true);
    },
  };
}
