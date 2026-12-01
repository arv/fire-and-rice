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
  /** Back to the design's pose. */
  reset(): void;
  /** Turn a joint, and all below it, about an axis through it. */
  turn(joint: string, axis: Axis, degrees: number): void;
  /** Move the hips, and so the whole body, in metres. */
  shift(x: number, y: number, z: number): void;
  /** Where a joint is now. */
  where(joint: string): THREE.Vector3;
  /**
   * Bend and aim a limb of two bones so that `end` comes to `target`, or as
   * near as it can reach. The middle joint keeps to the side it is bent to.
   */
  reach(root: string, middle: string, end: string, target: THREE.Vector3): void;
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
  return {
    reset() {
      for (const was of base) {
        was.bone.quaternion.copy(was.quaternion);
        was.bone.position.copy(was.position);
      }
      root.updateMatrixWorld(true);
    },
    turn(name, axis, degrees) {
      if (degrees === 0) return;
      swing.setFromAxisAngle(AXES[axis], THREE.MathUtils.degToRad(degrees));
      apply(bone(name), swing);
    },
    where,
    reach(rootName, middleName, endName, target) {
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
