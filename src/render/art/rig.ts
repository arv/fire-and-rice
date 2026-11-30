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
      const joint = bone(name);
      swing.setFromAxisAngle(AXES[axis], THREE.MathUtils.degToRad(degrees));
      joint.getWorldQuaternion(world);
      joint.parent!.getWorldQuaternion(parent);
      joint.quaternion.copy(parent.invert().multiply(swing).multiply(world));
      joint.updateWorldMatrix(false, true);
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
