/**
 * Poses a character from its recipe and hands it its things. Items are
 * parented to bones, so they will follow once there are clips to play.
 */
import * as THREE from 'three';
import type {Vec3} from '../recipes/types.ts';
import type {
  BoneName,
  Grip,
  Item,
  Pose,
  UnitRecipe,
} from '../recipes/unitTypes.ts';
import type {Moment} from './animals.ts';
import {STANDING} from './animals.ts';
import type {ArtLibrary} from './artLibrary.ts';
import {buildBlock} from './assemble.ts';
import {buildBackFlag} from './backFlag.ts';
import {BOW, buildBow} from './bow.ts';
import {buildCastNet, CAST_NET} from './castNet.ts';
import {dress, HEAD} from './dress.ts';
import {buildFish} from './fish.ts';
import {buildHeadwear} from './headwear.ts';
import type {Horse} from './horse.ts';
import {buildHorse} from './horse.ts';
import {surfaceMaterial} from './surfaces.ts';
import {SADDLE_HEIGHT, stirrup, strap} from './tack.ts';
import {partsWithin} from './trim.ts';

const RADIANS = Math.PI / 180;

/** The next joint down each limb that a pose can aim. */
const NEXT: Partial<Record<BoneName, string>> = {
  upperarm_l: 'lowerarm_l',
  upperarm_r: 'lowerarm_r',
  lowerarm_l: 'hand_l',
  lowerarm_r: 'hand_r',
  thigh_l: 'calf_l',
  thigh_r: 'calf_r',
  calf_l: 'foot_l',
  calf_r: 'foot_r',
};

/** Shoulders and hips before elbows and knees. */
const ORDER = Object.keys(NEXT) as BoneName[];

function bone(root: THREE.Object3D, name: string): THREE.Object3D {
  const found = root.getObjectByName(name);
  if (!found) throw new Error(`no bone called ${name}`);
  return found;
}

/** Turns one joint, and all below it, by a turn in the scene's space. */
function turn(joint: THREE.Object3D, swing: THREE.Quaternion): void {
  const world = joint.getWorldQuaternion(new THREE.Quaternion());
  const parent = joint.parent!.getWorldQuaternion(new THREE.Quaternion());
  joint.quaternion.copy(parent.invert().multiply(swing).multiply(world));
  joint.updateWorldMatrix(false, true);
}

/** Turns one joint until its limb points the way the pose says. */
function aim(
  joint: THREE.Object3D,
  next: THREE.Object3D,
  direction: THREE.Vector3,
): void {
  const from = joint.getWorldPosition(new THREE.Vector3());
  const now = next.getWorldPosition(new THREE.Vector3()).sub(from).normalize();
  turn(joint, new THREE.Quaternion().setFromUnitVectors(now, direction));
}

export function applyPose(root: THREE.Object3D, pose: Pose): void {
  root.updateWorldMatrix(true, true);
  for (const name of ORDER) {
    const direction = pose[name];
    if (!direction) continue;
    aim(
      bone(root, name),
      bone(root, NEXT[name]!),
      new THREE.Vector3(...direction).normalize(),
    );
  }
}

interface Closing {
  /** Degrees each finger joint bends, from the knuckle out. */
  fingers: readonly [number, number, number];
  /**
   * Where the thumb's first two bones point, as [along the fingers, out of
   * the palm, towards the thumb's side].
   */
  thumb: readonly [Vec3, Vec3];
}

/** Round a handle about 5 cm thick, the thumb over the fingertips. */
const CLOSED: Closing = {
  fingers: [50, 75, 60],
  thumb: [
    [0.55, 0.65, 0.5],
    [0.85, 0.45, -0.25],
  ],
};

const CUPPED: Closing = {
  fingers: [15, 25, 20],
  thumb: [
    [0.75, 0.4, 0.55],
    [0.9, 0.4, 0.15],
  ],
};

/** An empty hand at rest. */
const AT_REST: Closing = {
  fingers: [22, 34, 24],
  thumb: [
    [0.8, 0.25, 0.5],
    [0.95, 0.25, 0.15],
  ],
};

type Side = 'l' | 'r';

const GRIPS: Record<
  Exclude<Grip, 'open'>,
  {shape: Closing; turn?: 'thumbUp' | 'palmUp'}
> = {
  fist: {shape: CLOSED, turn: 'thumbUp'},
  bar: {shape: CLOSED},
  clasp: {shape: CUPPED, turn: 'thumbUp'},
  under: {shape: CUPPED, turn: 'palmUp'},
};

function gripOf(recipe: UnitRecipe, side: Side): Grip {
  const hand = `hand_${side}` as const;
  const holds = recipe.items.some(item => item.on === hand);
  return recipe.hands?.[hand] ?? (holds ? 'fist' : 'open');
}

function jointAt(
  body: THREE.Object3D,
  side: Side,
  name: string,
): THREE.Vector3 {
  return bone(body, `${name}_${side}`).getWorldPosition(new THREE.Vector3());
}

/** Which way a hand's fingers, thumb side and palm face. */
function handAxes(
  body: THREE.Object3D,
  side: Side,
): {along: THREE.Vector3; across: THREE.Vector3; out: THREE.Vector3} {
  const where = (name: string) => jointAt(body, side, name);
  const along = where('middle_01').sub(where('hand')).normalize();
  // The line of the knuckles, towards the thumb's side.
  const across = where('index_01').sub(where('middle_01'));
  across.addScaledVector(along, -across.dot(along)).normalize();
  // Out of the palm: the two hands mirror each other.
  const out = new THREE.Vector3()
    .crossVectors(along, across)
    .multiplyScalar(side === 'l' ? 1 : -1);
  return {along, across, out};
}

/**
 * Bends one hand's fingers. The pack's hand has an index finger, a second
 * one that carries the other three, and a thumb.
 */
function bendFingers(
  body: THREE.Object3D,
  side: Side,
  {fingers, thumb}: Closing,
): void {
  body.updateWorldMatrix(true, true);
  const {along, across, out} = handAxes(body, side);
  // The turn about this line takes the fingers towards the palm.
  const hinge = new THREE.Vector3().crossVectors(along, out).normalize();
  for (const finger of ['index', 'middle']) {
    for (const [i, degrees] of fingers.entries()) {
      turn(
        bone(body, `${finger}_0${i + 1}_${side}`),
        new THREE.Quaternion().setFromAxisAngle(hinge, degrees * RADIANS),
      );
    }
  }
  for (const [i, [f, o, a]] of thumb.entries()) {
    const direction = new THREE.Vector3()
      .addScaledVector(along, f)
      .addScaledVector(out, o)
      .addScaledVector(across, a)
      .normalize();
    aim(
      bone(body, `thumb_0${i + 1}_${side}`),
      bone(body, `thumb_0${i + 2}_${side}`),
      direction,
    );
  }
}

/** The middle of what a hand holds: inside the curl, or against the palm. */
function holdPoint(
  body: THREE.Object3D,
  side: Side,
  shape: Closing,
): THREE.Vector3 {
  const knuckle = jointAt(body, side, 'middle_01');
  if (shape === CUPPED) {
    return jointAt(body, side, 'hand')
      .lerp(knuckle, 0.8)
      .addScaledVector(handAxes(body, side).out, 0.03);
  }
  // The middle of the circle through the curled finger's three joints.
  const a = jointAt(body, side, 'middle_02').sub(knuckle);
  const b = jointAt(body, side, 'middle_03').sub(knuckle);
  const normal = new THREE.Vector3().crossVectors(a, b);
  const centre = new THREE.Vector3()
    .crossVectors(normal, a)
    .multiplyScalar(b.lengthSq())
    .addScaledVector(new THREE.Vector3().crossVectors(b, normal), a.lengthSq())
    .multiplyScalar(1 / (2 * normal.lengthSq()))
    .add(knuckle);
  // And over towards the index finger, to the middle of the fist.
  return centre.add(
    jointAt(body, side, 'index_01').sub(knuckle).multiplyScalar(0.3),
  );
}

/** Closes a hand round a handle. */
export function closeFist(body: THREE.Object3D, side: Side): void {
  bendFingers(body, side, CLOSED);
}

/** The middle of what a closed fist holds, as the hand now stands. */
export function fistCentre(body: THREE.Object3D, side: Side): THREE.Vector3 {
  body.updateWorldMatrix(true, true);
  return holdPoint(body, side, CLOSED);
}

/** Which way a hand's fingers and thumb side face, as it now stands. */
export function fistAxes(
  body: THREE.Object3D,
  side: Side,
): {along: THREE.Vector3; across: THREE.Vector3} {
  body.updateWorldMatrix(true, true);
  return handAxes(body, side);
}

/**
 * Where recipes put what a fist holds: against the middle of the pack's flat
 * palm, this far from the wrist along the hand and out of the palm.
 */
const HANDLE = {along: 0.055, out: 0.012};

/**
 * Bends the elbow and swings the arm until what `point` finds on the hand is
 * at `spot`. The elbow stays out on the side it was.
 */
function reach(
  body: THREE.Object3D,
  side: Side,
  point: () => THREE.Vector3,
  spot: THREE.Vector3,
): void {
  const upper = bone(body, `upperarm_${side}`);
  const fore = bone(body, `lowerarm_${side}`);
  const swing = (
    joint: THREE.Object3D,
    from: THREE.Vector3,
    to: THREE.Vector3,
  ): void =>
    turn(
      joint,
      new THREE.Quaternion().setFromUnitVectors(
        from.normalize(),
        to.normalize(),
      ),
    );
  // The hand turns a little with the arm, so the aim is taken again.
  for (let pass = 0; pass < 4; pass++) {
    const shoulder = jointAt(body, side, 'upperarm');
    const elbow = jointAt(body, side, 'lowerarm');
    const wrist = jointAt(body, side, 'hand');
    const goal = wrist.clone().add(spot).sub(point());
    const a = elbow.distanceTo(shoulder);
    const b = wrist.distanceTo(elbow);
    const line = goal.clone().sub(shoulder);
    const d = Math.min(line.length(), (a + b) * 0.999);
    line.normalize();
    const bend = elbow.clone().sub(shoulder);
    bend.addScaledVector(line, -bend.dot(line)).normalize();
    const cos = (a * a + d * d - b * b) / (2 * a * d);
    const turned = line
      .clone()
      .multiplyScalar(cos)
      .addScaledVector(bend, Math.sqrt(Math.max(0, 1 - cos * cos)));
    swing(upper, elbow.sub(shoulder), turned);
    swing(
      fore,
      jointAt(body, side, 'hand').sub(jointAt(body, side, 'lowerarm')),
      goal.sub(jointAt(body, side, 'lowerarm')),
    );
  }
}

/**
 * Rolls the forearm until the thumb or the palm is on top, then moves the arm
 * so that the closed hand is round the place its recipe put the handle, and a
 * cupped one under the same spot as before. Things are placed before this, so
 * they stay exactly where their recipe puts them.
 */
function turnWrist(
  body: THREE.Object3D,
  side: Side,
  shape: Closing,
  way: 'thumbUp' | 'palmUp',
): void {
  body.updateWorldMatrix(true, true);
  const forearm = bone(body, `lowerarm_${side}`);
  const elbow = jointAt(body, side, 'lowerarm');
  const wrist = jointAt(body, side, 'hand');
  const axes = handAxes(body, side);
  const spot =
    shape === CUPPED
      ? holdPoint(body, side, shape)
      : wrist
          .clone()
          .addScaledVector(axes.along, HANDLE.along)
          .addScaledVector(axes.out, HANDLE.out);
  const axis = wrist.sub(elbow).normalize();
  const flat = (v: THREE.Vector3): THREE.Vector3 =>
    v.addScaledVector(axis, -v.dot(axis)).normalize();
  const from = flat(way === 'thumbUp' ? axes.across : axes.out);
  const to = flat(new THREE.Vector3(0, 1, 0));
  const angle = Math.atan2(
    axis.dot(new THREE.Vector3().crossVectors(from, to)),
    from.dot(to),
  );
  // Shared between elbow and wrist, so that neither is wrung.
  const half = new THREE.Quaternion().setFromAxisAngle(axis, angle / 2);
  turn(forearm, half);
  turn(bone(body, `hand_${side}`), half);
  reach(body, side, () => holdPoint(body, side, shape), spot);
}

/** Closes each hand as far as what it holds calls for. */
function closeHands(body: THREE.Object3D, recipe: UnitRecipe): void {
  for (const side of ['l', 'r'] as const) {
    const grip = gripOf(recipe, side);
    if (grip !== 'open') bendFingers(body, side, GRIPS[grip].shape);
    else if (recipe.outfit && !recipe.hands?.[`hand_${side}`]) {
      bendFingers(body, side, AT_REST);
    }
  }
}

/** Turns each wrist the way its grip wants, round what is already placed. */
function turnWrists(body: THREE.Object3D, recipe: UnitRecipe): void {
  for (const side of ['l', 'r'] as const) {
    const grip = gripOf(recipe, side);
    if (grip === 'open') continue;
    const {shape, turn: way} = GRIPS[grip];
    if (way) turnWrist(body, side, shape, way);
  }
}

/** A copy of the geometry with all that is below a height `times` as far
 * under it: the library's own geometry is everyone's. */
function drawnOut(
  geometry: THREE.BufferGeometry,
  below: number,
  times: number,
): THREE.BufferGeometry {
  const drawn = geometry.clone();
  const position = drawn.getAttribute('position');
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (y < below) position.setY(i, below + (y - below) * times);
  }
  drawn.computeBoundingBox();
  drawn.computeBoundingSphere();
  return drawn;
}

/** Places a thing, and returns what hands it to its bone. */
async function place(
  library: ArtLibrary,
  body: THREE.Object3D,
  item: Item,
  /** How much bigger than the pack's the head is. */
  head: number,
  team: number,
): Promise<() => void> {
  const object = item.piece
    ? await library.piece(item.piece)
    : item.fish
      ? buildFish(item.fish)
      : item.net
        ? buildCastNet()
        : item.bow
          ? await buildBow()
          : item.wear
            ? buildHeadwear(item.wear, team)
            : buildBlock({
                block: item.block!,
                surface: item.surface!,
                at: [0, 0, 0],
                size: item.size!,
              });
  if (item.above !== undefined || item.below !== undefined) {
    object.updateMatrixWorld(true);
    object.traverse(child => {
      if (child instanceof THREE.Mesh) {
        // A copy: the library's own geometry is everyone's.
        child.geometry = partsWithin(child.geometry, item);
      }
    });
  }
  if (item.drawn) {
    const {below, times} = item.drawn;
    object.traverse(child => {
      if (child instanceof THREE.Mesh) {
        child.geometry = drawnOut(child.geometry, below, times);
      }
    });
  }
  if (item.piece && item.surface) {
    const material = surfaceMaterial(item.surface);
    object.traverse(child => {
      if (child instanceof THREE.Mesh) child.material = material;
    });
  }
  const joint = bone(body, item.on);
  const holder = new THREE.Group();
  // So that clips can find a tool (render/art/toolSwing.ts).
  holder.name = item.piece ?? (item.net ? CAST_NET : item.bow ? BOW : '');
  holder.add(object);
  const grown = item.on === 'head' ? head : 1;
  joint
    .getWorldPosition(holder.position)
    .addScaledVector(new THREE.Vector3(...item.at), grown);
  const [x, y, z] = item.rotate ?? [0, 0, 0];
  holder.rotation.set(x * RADIANS, y * RADIANS, z * RADIANS);
  holder.scale.setScalar((item.scale ?? 1) * grown);
  holder.scale.x *= item.squeeze ?? 1;
  body.add(holder);
  holder.updateWorldMatrix(false, true);
  return () => joint.attach(holder);
}

/** The stirrups hung from the saddle under each of a rider's feet. */
export function stirrups(body: THREE.Object3D): THREE.Group {
  const group = new THREE.Group();
  const where = (name: string): THREE.Vector3 =>
    bone(body, name).getWorldPosition(new THREE.Vector3());
  for (const [foot, ball, side] of [
    ['foot_l', 'ball_l', 1],
    ['foot_r', 'ball_r', -1],
  ] as const) {
    const sole = where(foot).lerp(where(ball), 0.7);
    sole.y -= 0.06;
    group.add(
      stirrup(sole),
      strap(
        new THREE.Vector3(0.2 * side, SADDLE_HEIGHT - 0.1, 0.02),
        new THREE.Vector3(sole.x, sole.y + 0.04, sole.z - 0.1),
        0.03,
      ),
    );
  }
  return group;
}

/** How high a rider's hips sit over the ground, in metres. */
export const SEAT_HEIGHT = SADDLE_HEIGHT + 0.1;

/** Raises a posed rider so that its hips are on the saddle. */
export function seat(body: THREE.Object3D): void {
  body.updateWorldMatrix(true, true);
  const hips = bone(body, 'pelvis').getWorldPosition(new THREE.Vector3());
  body.position.y += SEAT_HEIGHT - hips.y;
  body.updateWorldMatrix(true, true);
}

/**
 * What ties a rider to the horse: reins from the bit to the left hand, and
 * stirrups hung from the saddle under each foot.
 */
function tack(
  unit: THREE.Object3D,
  body: THREE.Object3D,
  bit: THREE.Vector3,
): THREE.Group {
  unit.updateWorldMatrix(true, true);
  const group = new THREE.Group();
  const hand = bone(body, 'hand_l').getWorldPosition(new THREE.Vector3());
  for (const side of [1, -1]) {
    group.add(strap(new THREE.Vector3(bit.x * side, bit.y, bit.z), hand));
  }
  group.add(stirrups(body));
  return group;
}

export interface MountOptions {
  /** What the horse is doing. */
  moment?: Moment;
}

/** A unit in metres, standing at the origin and facing +z. */
export async function buildUnit(
  library: ArtLibrary,
  recipe: UnitRecipe,
  team: number,
  mount: MountOptions = {},
): Promise<THREE.Group> {
  const body = await library.piece(recipe.body);
  if (recipe.outfit) dress(body, recipe.outfit, team);
  applyPose(body, recipe.pose);
  closeHands(body, recipe);
  // One at a time: each item is placed against the posed, unmoved body.
  const handOver: (() => void)[] = [];
  for (const item of recipe.items) {
    handOver.push(
      await place(library, body, item, recipe.outfit ? HEAD : 1, team),
    );
  }
  turnWrists(body, recipe);
  body.updateWorldMatrix(true, true);
  for (const give of handOver) give();
  if (recipe.banner) {
    const banner = await buildBackFlag(library, team);
    const joint = bone(body, 'spine_03');
    joint.getWorldPosition(banner.position);
    // Clear of the armour and of the helmet.
    banner.position.add(new THREE.Vector3(-0.1, -0.28, -0.27));
    // Leaning back a little, with the wind of the ride.
    banner.rotation.x = -0.07;
    body.add(banner);
    banner.updateWorldMatrix(false, true);
    joint.attach(banner);
  }
  const unit = new THREE.Group();
  unit.name = recipe.key;
  let horse: Horse | null = null;
  if (recipe.mounted) {
    seat(body);
    horse = await buildHorse(mount.moment ?? STANDING);
    unit.add(horse.object);
  }
  unit.add(body);
  if (horse) unit.add(tack(unit, body, horse.bit));
  return unit;
}
