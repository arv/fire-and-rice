/**
 * Poses a character from its recipe and hands it its things. Items are
 * parented to bones, so they will follow once there are clips to play.
 */
import * as THREE from 'three';
import type {BoneName, Item, Pose, UnitRecipe} from '../recipes/unitTypes.ts';
import type {Moment} from './animals.ts';
import {STANDING} from './animals.ts';
import type {ArtLibrary} from './artLibrary.ts';
import {buildBlock, buildFlag} from './assemble.ts';
import {buildFish} from './fish.ts';
import type {Horse} from './horse.ts';
import {buildHorse, SADDLE_HEIGHT, stirrup, strap} from './horse.ts';
import {buildRiggedHorse} from './riggedHorse.ts';
import {surfaceMaterial} from './surfaces.ts';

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

/** Turns one joint until its limb points the way the pose says. */
function aim(
  joint: THREE.Object3D,
  next: THREE.Object3D,
  direction: THREE.Vector3,
): void {
  const from = joint.getWorldPosition(new THREE.Vector3());
  const now = next.getWorldPosition(new THREE.Vector3()).sub(from).normalize();
  const swing = new THREE.Quaternion().setFromUnitVectors(now, direction);
  const world = joint.getWorldQuaternion(new THREE.Quaternion());
  const parent = joint.parent!.getWorldQuaternion(new THREE.Quaternion());
  joint.quaternion.copy(parent.invert().multiply(swing).multiply(world));
  joint.updateWorldMatrix(false, true);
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

async function give(
  library: ArtLibrary,
  body: THREE.Object3D,
  item: Item,
): Promise<void> {
  const object = item.piece
    ? await library.piece(item.piece)
    : item.fish
      ? buildFish(item.fish)
      : buildBlock({
          block: item.block!,
          surface: item.surface!,
          at: [0, 0, 0],
          size: item.size!,
        });
  if (item.piece && item.surface) {
    const material = surfaceMaterial(item.surface);
    object.traverse(child => {
      if (child instanceof THREE.Mesh) child.material = material;
    });
  }
  const joint = bone(body, item.on);
  const holder = new THREE.Group();
  holder.add(object);
  joint.getWorldPosition(holder.position).add(new THREE.Vector3(...item.at));
  const [x, y, z] = item.rotate ?? [0, 0, 0];
  holder.rotation.set(x * RADIANS, y * RADIANS, z * RADIANS);
  holder.scale.setScalar(item.scale ?? 1);
  body.add(holder);
  holder.updateWorldMatrix(false, true);
  joint.attach(holder);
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
  const where = (name: string): THREE.Vector3 =>
    bone(body, name).getWorldPosition(new THREE.Vector3());
  const hand = where('hand_l');
  for (const side of [1, -1]) {
    group.add(strap(new THREE.Vector3(bit.x * side, bit.y, bit.z), hand));
  }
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

export interface MountOptions {
  /** The code-built horse in place of the rigged one, to compare them. */
  codeHorse?: boolean;
  /** What the rigged horse is doing. */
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
  applyPose(body, recipe.pose);
  // One at a time: each item is placed against the posed, unmoved body.
  for (const item of recipe.items) await give(library, body, item);
  if (recipe.banner) {
    const banner = buildFlag({flag: true, at: [0, 0, 0], height: 1.25}, team);
    const joint = bone(body, 'spine_03');
    joint.getWorldPosition(banner.position);
    banner.position.add(new THREE.Vector3(-0.1, -0.28, -0.17));
    banner.scale.setScalar(0.85);
    body.add(banner);
    banner.updateWorldMatrix(false, true);
    joint.attach(banner);
  }
  const unit = new THREE.Group();
  unit.name = recipe.key;
  let horse: Horse | null = null;
  if (recipe.mounted) {
    body.updateWorldMatrix(true, true);
    const seat = bone(body, 'pelvis').getWorldPosition(new THREE.Vector3());
    body.position.set(0, SADDLE_HEIGHT + 0.1 - seat.y, 0);
    horse = mount.codeHorse
      ? buildHorse()
      : await buildRiggedHorse(mount.moment ?? STANDING);
    unit.add(horse.object);
  }
  unit.add(body);
  if (horse) unit.add(tack(unit, body, horse.bit));
  return unit;
}
