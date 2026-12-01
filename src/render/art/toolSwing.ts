/**
 * Swinging a long tool with both hands. A design holds its tool in the right
 * hand alone, as it is carried, and it stays so while its owner walks or
 * stands. To work with it the tool is taken along a path of its own, and
 * both hands take hold of its handle where it goes. For that it has a bone
 * to itself, which hangs from the right hand.
 */
import * as THREE from 'three';
import {closeFist, fistAxes, fistCentre} from '../../../tools/art/lib/unit.ts';
import type {Rig} from './rig.ts';

type Triple = readonly [number, number, number];

/** What a piece is as a tool, in its own space. */
interface Shape {
  /** Along the handle towards the working end. */
  toHead: Triple;
  /** The way the edge, point or face of the blade looks. */
  edge: Triple;
  /** Where on the handle each hand takes it to work. */
  holds: {r: Triple; l: Triple};
}

const SHAPES: Readonly<Record<string, Shape>> = {
  // The left hand by the butt, the right one above it.
  SM_Gen_Wep_Axe_01: {
    toHead: [0, 1, 0],
    edge: [-1, 0, 0],
    holds: {r: [0.004, -0.035, 0], l: [-0.01, -0.125, 0]},
  },
  SM_Gen_Wep_Pickaxe_01: {
    toHead: [0, 1, 0],
    edge: [1, 0, 0],
    holds: {r: [0, -0.055, 0], l: [0, -0.145, 0]},
  },
  // The right hand on the grip at its top, the left down the shaft.
  SM_Gen_Wep_Spade_01: {
    toHead: [0, -1, 0],
    edge: [0, 0, 1],
    holds: {r: [0, 0.73, 0], l: [0, 0.46, 0]},
  },
};

/** A tool as the design has put it in the right hand. */
export interface HeldTool {
  shape: Shape;
  /** The tool's own bone, which the skeleton must be given. */
  bone: THREE.Bone;
  /** From the piece's space to that of its bone. */
  inBone: THREE.Matrix4;
}

/**
 * Finds the two-handed tool in the right hand of a posed person, if it has
 * one, and hangs it from a bone of its own. `root` stands as the design
 * poses it.
 */
export function heldTool(root: THREE.Object3D): HeldTool | undefined {
  root.updateMatrixWorld(true);
  const hand = root.getObjectByName('hand_r');
  if (!hand) return undefined;
  for (const [name, shape] of Object.entries(SHAPES)) {
    const held = hand.children.find(child => child.name === name);
    if (!held) continue;
    const bone = new THREE.Bone();
    bone.name = 'tool';
    hand.add(bone);
    bone.updateWorldMatrix(false, false);
    bone.attach(held);
    held.updateMatrix();
    return {shape, bone, inBone: held.matrix.clone()};
  }
  return undefined;
}

/** Where a tool is at one end of its stroke. */
interface End {
  /** The right fist, from midway between the shoulders. */
  at: Triple;
  toHead: Triple;
  edge: Triple;
}

export interface Stroke {
  /** The end of the blow, and the top of the backswing. */
  down: End;
  up: End;
  /** How far the fist bows out on its way between them. */
  bow: Triple;
}

/** The character faces +z and its right hand is on the -x side. */
export const STROKES = {
  /** Over the right shoulder, and down across into the trunk. */
  chop: {
    down: {
      at: [-0.04, -0.4, 0.31],
      toHead: [0.3, -0.2, 0.93],
      edge: [1, -1, 0],
    },
    up: {at: [-0.23, 0.02, 0.2], toHead: [-0.4, 0.75, -0.53], edge: [0, 1, 1]},
    bow: [-0.04, 0, 0.08],
  },
  /** Over the head, and down in front. */
  pick: {
    down: {at: [-0.04, -0.43, 0.31], toHead: [0, -0.6, 0.8], edge: [0, -1, 0]},
    up: {at: [-0.19, 0.15, 0.3], toHead: [-0.32, 0.84, -0.43], edge: [0, 1, 1]},
    bow: [0, 0, 0.1],
  },
  /** The blade driven into the ground, then lifted with its load. */
  dig: {
    down: {
      at: [-0.13, -0.34, 0.2],
      toHead: [0.2, -0.82, 0.54],
      edge: [0, 1, 1],
    },
    up: {at: [-0.14, -0.26, 0.16], toHead: [0.25, -0.35, 0.9], edge: [0, 1, 0]},
    bow: [0, 0, 0],
  },
} as const satisfies Record<string, Stroke>;

const vector = (v: Triple): THREE.Vector3 => new THREE.Vector3(...v);

/** The turn that stands for two directions: `first` exactly, and `second`
 * as near as a right angle to it allows. */
function facing(first: THREE.Vector3, second: THREE.Vector3): THREE.Quaternion {
  const x = first.clone().normalize();
  const y = second.clone().addScaledVector(x, -second.dot(x)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)),
  );
}

/** Which way each elbow is held out. */
const ELBOW = {
  l: new THREE.Vector3(1, -0.9, -0.2),
  r: new THREE.Vector3(-1, -0.7, -0.3),
};

/** Brings a closed hand round a handle at `spot`, which runs along `shaft`,
 * the thumb towards the working end. */
function takeHold(
  rig: Rig,
  side: 'l' | 'r',
  spot: THREE.Vector3,
  shaft: THREE.Vector3,
): void {
  const hand = `hand_${side}` as const;
  const arm = `lowerarm_${side}`;
  const reach = (target: THREE.Vector3): void =>
    rig.reach(`upperarm_${side}`, arm, hand, target, ELBOW[side]);
  reach(spot);
  // The hand turns with the arm and the arm's aim moves with the hand, so
  // the two are settled in turns.
  for (let pass = 0; pass < 4; pass++) {
    const fingers = spot.clone().sub(rig.where(arm));
    const now = fistAxes(rig.root, side);
    const wanted = facing(shaft, fingers).multiply(
      facing(now.across, now.along).invert(),
    );
    rig.orient(hand, wanted.multiply(rig.quaternion(hand)));
    const offset = fistCentre(rig.root, side).sub(rig.where(hand));
    reach(spot.clone().sub(offset));
  }
}

/** Puts the tool `up` of the way from the end of its blow to the top of the
 * backswing, with both hands on its handle. */
export function swingTool(
  rig: Rig,
  tool: HeldTool,
  stroke: Stroke,
  up: number,
): void {
  const {shape, inBone} = tool;
  const {down} = stroke;
  const chest = rig.where('upperarm_l').lerp(rig.where('upperarm_r'), 0.5);
  const fist = vector(down.at)
    .lerp(vector(stroke.up.at), up)
    .addScaledVector(vector(stroke.bow), Math.sin(up * Math.PI))
    .add(chest);
  const turned = facing(vector(down.toHead), vector(down.edge))
    .slerp(facing(vector(stroke.up.toHead), vector(stroke.up.edge)), up)
    .multiply(facing(vector(shape.toHead), vector(shape.edge)).invert());
  const shaft = vector(shape.toHead).applyQuaternion(turned);
  // The piece's size in the world, which turning it leaves alone.
  const scale = new THREE.Vector3().setFromMatrixScale(
    rig.matrix('tool').multiply(inBone),
  ).x;
  closeFist(rig.root, 'l');
  const {r, l} = shape.holds;
  const second = vector(l)
    .sub(vector(r))
    .multiplyScalar(scale)
    .applyQuaternion(turned)
    .add(fist);
  takeHold(rig, 'r', fist, shaft);
  takeHold(rig, 'l', second, shaft);
  // Last, since it hangs from the right hand: its grip in the right fist.
  const piece = new THREE.Matrix4().compose(
    fistCentre(rig.root, 'r').sub(
      vector(r).multiplyScalar(scale).applyQuaternion(turned),
    ),
    turned,
    new THREE.Vector3(scale, scale, scale),
  );
  rig.place('tool', piece.multiply(inBone.clone().invert()));
}
