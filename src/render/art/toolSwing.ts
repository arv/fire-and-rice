/**
 * Tools and weapons that a clip moves for itself. A design holds its tool in
 * the right hand, as it is carried, and it stays so while its owner walks or
 * stands. To work or fight with it, it is taken along a path of its own, and
 * the hands take hold of it where it goes; the dead let it fall. For that it
 * has a bone to itself, which hangs from the right hand.
 */
import * as THREE from 'three';
import {SPEAR_BUTT_UNDER} from '../../../tools/art/designs/units/ashigaru.ts';
import {CAST_NET} from '../../../tools/art/lib/castNet.ts';
import {closeFist, fistAxes, fistCentre} from '../../../tools/art/lib/unit.ts';
import type {Rig} from './rig.ts';

type Triple = readonly [number, number, number];

/** What a piece is as a tool, in its own space. */
interface Shape {
  /** Along the handle towards the working end. */
  toHead: Triple;
  /** The way the edge, point or face of the blade looks. */
  edge: Triple;
  /** Where on the handle each hand takes it to work. A one-handed thing has
   * no place for the left. */
  holds: {r: Triple; l?: Triple};
  /** The face, edge or point that meets the work, for what is aimed by
   * it. */
  head?: Triple;
}

const SHAPES: Readonly<Record<string, Shape>> = {
  // The left hand by the butt, the right one above it.
  SM_Gen_Wep_Axe_01: {
    toHead: [0, 1, 0],
    edge: [-1, 0, 0],
    holds: {r: [0.004, -0.035, 0], l: [-0.01, -0.125, 0]},
    // The middle of the edge.
    head: [-0.19, 0.47, 0],
  },
  SM_Gen_Wep_Pickaxe_01: {
    toHead: [0, 1, 0],
    edge: [1, 0, 0],
    holds: {r: [0, -0.055, 0], l: [0, -0.145, 0]},
    // The point.
    head: [0.27, 0.52, 0],
  },
  // The right hand on the grip at its top, the left down the shaft.
  SM_Gen_Wep_Spade_01: {
    toHead: [0, -1, 0],
    edge: [0, 0, 1],
    holds: {r: [0, 0.73, 0], l: [0, 0.46, 0]},
    // The tip of the blade.
    head: [0, -0.33, 0],
  },
  // The right hand near the butt, the left a pace up the shaft: measured
  // from the butt, which the ashigaru's design draws out under the pivot.
  SM_Wep_Spear_02: {
    toHead: [0, 1, 0],
    edge: [0, 0, 1],
    holds: {
      r: [0, 0.55 - SPEAR_BUTT_UNDER, 0],
      l: [0, 1.094 - SPEAR_BUTT_UNDER, 0],
    },
  },
  // The right hand at the lock, the left under the fore-end. Its "edge" is
  // its top, where the barrel lies.
  SM_Wep_Rifle_02: {
    toHead: [0, 0, 1],
    edge: [0, 1, 0],
    holds: {r: [0, -0.01, 0], l: [0, 0.03, 0.36]},
  },
  SM_Wep_Sword_01: {
    toHead: [0, 1, 0],
    edge: [0, 0, 1],
    holds: {r: [0, 0.07, 0]},
  },
  SM_Prop_Tool_Hammer_02: {
    toHead: [0, 0, -1],
    edge: [1, 0, 0],
    holds: {r: [0, 0, 0.06]},
    head: [0.1, 0, -0.17],
  },
  SM_Prop_Mallet_01: {
    toHead: [0, 0, -1],
    edge: [1, 0, 0],
    holds: {r: [0, 0, 0.36]},
    head: [0.18, 0, -0.47],
  },
  SM_Prop_Tool_Sickle_01: {
    toHead: [0, 0, -1],
    edge: [1, 0, 0],
    holds: {r: [0, 0, 0.22]},
  },
  // Held by its middle, the mouth hanging below.
  [CAST_NET]: {toHead: [0, -1, 0], edge: [1, 0, 0], holds: {r: [0, 0, 0]}},
  // The charcoal burner's log, held by its middle.
  SM_Gen_Env_Log_02: {
    toHead: [0, 0, 1],
    edge: [0, 1, 0],
    holds: {r: [0, 0, 0]},
  },
  // The powder miller's sieve, held by its near rim: its "edge" is its open
  // top.
  SM_Prop_Winnowing_Basket_01: {
    toHead: [0, 0, 1],
    edge: [0, 1, 0],
    holds: {r: [0, 0.2, -0.32]},
  },
  // The brewer's stirring pole: its foot is the working end. The right hand
  // above, the left a forearm's length below it.
  SM_Wep_Staff_01: {
    toHead: [0, -1, 0],
    edge: [0, 0, 1],
    holds: {r: [0, -0.28, 0], l: [0, -0.66, 0]},
    head: [0, -1.158, 0],
  },
  // The groom's rake: the edge is the way its teeth point, the head the
  // middle of their tips. The right hand a third of the way down the handle,
  // the left below it.
  SM_Prop_Rake_01: {
    toHead: [0, -1, 0],
    edge: [0, 0, -1],
    holds: {r: [0, 0.1, 0], l: [0, -0.35, 0]},
    head: [0, -1.03, -0.1],
  },
  // The cup is its head, and its mouth its edge.
  SM_Prop_Ladle_01: {
    toHead: [0.845, -0.22, 0.49],
    edge: [0, 1, 0],
    holds: {r: [-0.54, 0.26, -0.32]},
    head: [0, 0.09, 0],
  },
  // The tip of the hairs is its head.
  SM_Prop_Brush_01: {
    toHead: [0, 0, -1],
    edge: [0, 1, 0],
    holds: {r: [0, 0, 0.04]},
    head: [0, 0, -0.124],
  },
  // The right hand at the top of the handle, the left a forearm's length
  // below it; the ends of the bristles are its head.
  SM_Prop_Broom_01: {
    toHead: [0, -1, 0],
    edge: [0, 0, 1],
    holds: {r: [0, 0.1, 0], l: [0, -0.22, 0]},
    head: [0, -1.3, 0],
  },
};

/** A tool as the design has put it in the right hand. */
export interface HeldTool {
  /** The piece's name in the pack. */
  piece: string;
  shape: Shape;
  /** The tool's own bone, which the skeleton must be given. */
  bone: THREE.Bone;
  /** From the piece's space to that of its bone. */
  inBone: THREE.Matrix4;
  /** The corners of the box round the piece, in its own space. */
  corners: readonly THREE.Vector3[];
}

function cornersOf(piece: THREE.Object3D): THREE.Vector3[] {
  const box = new THREE.Box3();
  const toPiece = piece.matrixWorld.clone().invert();
  piece.traverse(child => {
    if (!(child instanceof THREE.Mesh)) return;
    const geometry = child.geometry as THREE.BufferGeometry;
    geometry.computeBoundingBox();
    box.union(
      geometry
        .boundingBox!.clone()
        .applyMatrix4(toPiece.clone().multiply(child.matrixWorld)),
    );
  });
  if (box.isEmpty()) return [];
  return [box.min.x, box.max.x].flatMap(x =>
    [box.min.y, box.max.y].flatMap(y =>
      [box.min.z, box.max.z].map(z => new THREE.Vector3(x, y, z)),
    ),
  );
}

/**
 * Finds the tool or weapon in the right hand of a posed person, if it has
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
    // The bone stands as the piece does, so that a clip may also stretch
    // the piece along its own axes (the cast net).
    held.matrix.decompose(bone.position, bone.quaternion, bone.scale);
    bone.updateWorldMatrix(false, false);
    bone.attach(held);
    held.updateMatrix();
    return {
      piece: name,
      shape,
      bone,
      inBone: held.matrix.clone(),
      corners: cornersOf(held),
    };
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
  /** The musket's stock brought down on a head. */
  club: {
    down: {
      at: [-0.06, -0.26, 0.34],
      toHead: [0.2, -0.3, 0.93],
      edge: [0, 1, 0],
    },
    up: {at: [-0.2, 0.12, 0.18], toHead: [-0.3, 0.75, -0.6], edge: [0, 1, 1]},
    bow: [-0.04, 0.02, 0.1],
  },
} as const satisfies Record<string, Stroke>;

const vector = (v: Triple): THREE.Vector3 => new THREE.Vector3(...v);

/** The turn that stands for two directions: `first` exactly, and `second`
 * as near as a right angle to it allows. */
export function turnFacing(
  first: THREE.Vector3,
  second: THREE.Vector3,
): THREE.Quaternion {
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
export function takeHold(
  rig: Rig,
  side: 'l' | 'r',
  spot: THREE.Vector3,
  shaft: THREE.Vector3,
  elbow = ELBOW[side],
): void {
  const hand = `hand_${side}` as const;
  const arm = `lowerarm_${side}`;
  const reach = (target: THREE.Vector3): void =>
    rig.reach(`upperarm_${side}`, arm, hand, target, elbow);
  reach(spot);
  // The hand turns with the arm and the arm's aim moves with the hand, so
  // the two are settled in turns.
  for (let pass = 0; pass < 4; pass++) {
    const fingers = spot.clone().sub(rig.where(arm));
    const now = fistAxes(rig.root, side);
    const wanted = turnFacing(shaft, fingers).multiply(
      turnFacing(now.across, now.along).invert(),
    );
    rig.orient(hand, wanted.multiply(rig.quaternion(hand)));
    const offset = fistCentre(rig.root, side).sub(rig.where(hand));
    reach(spot.clone().sub(offset));
  }
}

/** Where a tool is: the spot its right hand's hold is at, and how it is
 * turned. */
export interface Placement {
  at: THREE.Vector3;
  turned: THREE.Quaternion;
}

/** A placement with the working end pointing `toHead` and the edge looking
 * `edge`, in the character's space. */
export function placement(
  tool: HeldTool,
  at: THREE.Vector3,
  toHead: Triple,
  edge: Triple,
): Placement {
  const {shape} = tool;
  return {
    at,
    turned: turnFacing(vector(toHead), vector(edge)).multiply(
      turnFacing(vector(shape.toHead), vector(shape.edge)).invert(),
    ),
  };
}

/** A placement that has the tool's working end (its `head`) at `spot`,
 * pointing `toHead`. */
export function headAt(
  rig: Rig,
  tool: HeldTool,
  spot: THREE.Vector3,
  toHead: Triple,
  edge: Triple,
): Placement {
  const where = placement(tool, new THREE.Vector3(), toHead, edge);
  where.at = spot.clone().sub(spotOn(rig, tool, where, tool.shape.head!));
  return where;
}

/**
 * The same, pointing there from `grip`. For a long handle, which goes
 * through whoever has it if only its head is said: the handle lies on the
 * line from `spot` through `grip`, and the right hand's hold is on that line
 * as far from `spot` as the tool is long. So `grip` says which side of the
 * body the hands are on, and is where the right hand is only if it is put
 * that far from `spot`; `wield` can bring the hands along the handle to it.
 */
export function headFrom(
  rig: Rig,
  tool: HeldTool,
  grip: THREE.Vector3,
  spot: THREE.Vector3,
  edge: Triple,
): Placement {
  const toHead = spot.clone().sub(grip).normalize();
  return headAt(rig, tool, spot, [toHead.x, toHead.y, toHead.z], edge);
}

/** `u` of the way from one placement to another. */
export function between(a: Placement, b: Placement, u: number): Placement {
  return {
    at: a.at.clone().lerp(b.at, u),
    turned: a.turned.clone().slerp(b.turned, u),
  };
}

/** The piece's size in the world, which turning it leaves alone. */
function scaleOf(rig: Rig, {inBone}: HeldTool): number {
  return new THREE.Vector3().setFromMatrixScale(
    rig.matrix('tool').multiply(inBone),
  ).x;
}

/** Where the tool is as the rig now stands. */
export function placementNow(rig: Rig, tool: HeldTool): Placement {
  const at = new THREE.Vector3();
  const turned = new THREE.Quaternion();
  const size = new THREE.Vector3();
  const piece = rig.matrix('tool').multiply(tool.inBone);
  piece.decompose(at, turned, size);
  return {at: vector(tool.shape.holds.r).applyMatrix4(piece), turned};
}

/** The spot on a placed tool that `hold`, in the piece's space, has come
 * to. */
export function spotOn(
  rig: Rig,
  tool: HeldTool,
  {at, turned}: Placement,
  hold: Triple,
): THREE.Vector3 {
  return vector(hold)
    .sub(vector(tool.shape.holds.r))
    .multiplyScalar(scaleOf(rig, tool))
    .applyQuaternion(turned)
    .add(at);
}

/** Puts the tool somewhere and leaves the arms as they are. Call it after
 * the arms are posed, since its bone hangs from the right hand. */
export function putTool(
  rig: Rig,
  tool: HeldTool,
  {at, turned}: Placement,
): void {
  const scale = scaleOf(rig, tool);
  const piece = new THREE.Matrix4().compose(
    vector(tool.shape.holds.r)
      .multiplyScalar(-scale)
      .applyQuaternion(turned)
      .add(at),
    turned,
    new THREE.Vector3(scale, scale, scale),
  );
  rig.place('tool', piece.multiply(tool.inBone.clone().invert()));
}

/** The same placement, raised if need be so that no part of the tool is
 * under the ground. */
export function aboveGround(
  rig: Rig,
  tool: HeldTool,
  where: Placement,
): Placement {
  const low = Math.min(
    0,
    ...tool.corners.map(c => spotOn(rig, tool, where, [c.x, c.y, c.z]).y),
  );
  if (low >= 0) return where;
  return {
    at: where.at.clone().setY(where.at.y - low),
    turned: where.turned,
  };
}

/** How near either end of a tool the fist that carries it may come, in the
 * piece's own measure. */
const FIST_FROM_END = 0.08;

/** How steep a carried tool must stand to be slid all the way out of the
 * ground along itself: the share of its length that is height. */
const STEEP = 0.5;

/**
 * Keeps a tool that is only carried out of the ground: it slides along its
 * own length in the fist that has it, as a staff's foot stays on the ground
 * while the hand on it comes down, and no further than leaves the fist on
 * it. One that lies too flat for that, or has no more length to give, is
 * lifted the rest of the way with the hand that has it. Call it after the
 * arms are posed.
 */
export function carryAboveGround(rig: Rig, tool: HeldTool): void {
  const held = placementNow(rig, tool);
  const ys = tool.corners.map(c => spotOn(rig, tool, held, [c.x, c.y, c.z]).y);
  const low = Math.min(0, ...ys);
  if (low >= 0) return;
  const along = vector(tool.shape.toHead).normalize();
  const shaft = along.clone().applyQuaternion(held.turned);
  // How far along itself the tool may go, in the world's measure: until
  // the fist is at its lower end, which comes up to it.
  const hold = vector(tool.shape.holds.r).dot(along);
  const ends = tool.corners.map(c => c.dot(along) - hold);
  const lower = shaft.y > 0 ? -Math.min(...ends) : Math.max(...ends);
  const room = Math.max(0, lower - FIST_FROM_END) * scaleOf(rig, tool);
  // Along the shaft, towards its head or away: all the way out for a steep
  // one, and less and less for a flatter, which would go far sideways for
  // little height.
  const wanted = (-low * shaft.y) / Math.max(shaft.y ** 2, STEEP ** 2);
  const slide = Math.min(Math.max(wanted, -room), room);
  const slid = {
    at: held.at.clone().addScaledVector(shaft, slide),
    turned: held.turned,
  };
  const clear = aboveGround(rig, tool, slid);
  if (clear === slid) putTool(rig, tool, clear);
  // The fist is where it was on the handle, and goes up with it.
  else wield(rig, tool, clear, false, -slide);
}

/** How far down its handle from their holds the hands are to be for the
 * right one to be at `grip`, with the tool at `where`: `wield`'s `choked`,
 * for work nearer than the tool is long. Never above the holds. */
export function chokedTo(
  tool: HeldTool,
  where: Placement,
  grip: THREE.Vector3,
): number {
  const shaft = vector(tool.shape.toHead)
    .normalize()
    .applyQuaternion(where.turned);
  return Math.max(0, grip.clone().sub(where.at).dot(shaft));
}

/** Puts the tool somewhere with the right hand round it, and the left too if
 * the tool has a place for it and `both` is asked. Both are `choked` metres
 * nearer its head than their holds, for work closer than the tool is long. */
export function wield(
  rig: Rig,
  tool: HeldTool,
  where: Placement,
  both: boolean,
  choked = 0,
): void {
  const {l} = tool.shape.holds;
  const shaft = vector(tool.shape.toHead)
    .normalize()
    .applyQuaternion(where.turned);
  const down = shaft.clone().multiplyScalar(choked);
  const second = both && l ? spotOn(rig, tool, where, l).add(down) : undefined;
  takeHold(rig, 'r', where.at.clone().add(down), shaft);
  if (second) {
    closeFist(rig.root, 'l');
    takeHold(rig, 'l', second, shaft);
  }
  // Last, since it hangs from the right hand: its grip in the right fist.
  putTool(rig, tool, {
    at: fistCentre(rig.root, 'r').sub(down),
    turned: where.turned,
  });
}

/** Puts the tool `up` of the way from the end of its blow to the top of the
 * backswing, with both hands on its handle. */
export function swingTool(
  rig: Rig,
  tool: HeldTool,
  stroke: Stroke,
  up: number,
): void {
  wield(rig, tool, strokePlacement(rig, tool, stroke, up), true);
}

/** Where a stroke has the tool `up` of the way from its end to the top of
 * its backswing, from the chest as the rig now stands. */
export function strokePlacement(
  rig: Rig,
  tool: HeldTool,
  stroke: Stroke,
  up: number,
): Placement {
  const {down} = stroke;
  const chest = rig.where('upperarm_l').lerp(rig.where('upperarm_r'), 0.5);
  const fist = vector(down.at)
    .lerp(vector(stroke.up.at), up)
    .addScaledVector(vector(stroke.bow), Math.sin(up * Math.PI))
    .add(chest);
  const turned = between(
    placement(tool, fist, down.toHead, down.edge),
    placement(tool, fist, stroke.up.toHead, stroke.up.edge),
    up,
  ).turned;
  return {at: fist, turned};
}

/** One blow of the hammer in the right hand: `up` of the way from its face
 * on `work` to raised beside the ear, clear of the face. */
export function hammerAt(
  rig: Rig,
  tool: HeldTool,
  work: THREE.Vector3,
  up: number,
): void {
  if (!tool.shape.head) return;
  const shoulder = rig.where('upperarm_r');
  const down = placement(
    tool,
    new THREE.Vector3(),
    [0.2, -0.45, 0.87],
    [0, -1, -0.5],
  );
  // The hand goes where that puts the face on the work.
  down.at = work.clone().sub(spotOn(rig, tool, down, tool.shape.head));
  const raised = placement(
    tool,
    shoulder.add(new THREE.Vector3(-0.19, 0.05, 0.12)),
    [-0.3, 0.86, -0.4],
    [0, 0.4, 0.9],
  );
  wield(rig, tool, between(down, raised, up), false);
}
