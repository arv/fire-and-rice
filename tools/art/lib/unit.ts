/**
 * Poses a character from its recipe and hands it its things. Items are
 * parented to bones, so they will follow once there are clips to play.
 */
import * as THREE from 'three';
import type {BoneName, Item, Pose, UnitRecipe} from '../recipes/unitTypes.ts';
import type {ArtLibrary} from './artLibrary.ts';
import {buildBlock, buildFlag} from './assemble.ts';
import {buildFish} from './fish.ts';
import {buildHorse, SADDLE_HEIGHT} from './horse.ts';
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

/** A unit in metres, standing at the origin and facing +z. */
export async function buildUnit(
  library: ArtLibrary,
  recipe: UnitRecipe,
  team: number,
): Promise<THREE.Group> {
  const body = await library.piece(recipe.body);
  applyPose(body, recipe.pose);
  // One at a time: each item is placed against the posed, unmoved body.
  for (const item of recipe.items) await give(library, body, item);
  if (recipe.banner) {
    const banner = buildFlag({flag: true, at: [0, 0, 0], height: 1.25}, team);
    const joint = bone(body, 'spine_03');
    joint.getWorldPosition(banner.position);
    banner.position.add(new THREE.Vector3(-0.1, -0.15, -0.24));
    banner.scale.setScalar(0.85);
    body.add(banner);
    banner.updateWorldMatrix(false, true);
    joint.attach(banner);
  }
  const unit = new THREE.Group();
  unit.name = recipe.key;
  if (recipe.mounted) {
    body.updateWorldMatrix(true, true);
    const seat = bone(body, 'pelvis').getWorldPosition(new THREE.Vector3());
    body.position.set(0, SADDLE_HEIGHT + 0.1 - seat.y, 0);
    unit.add(buildHorse());
  }
  unit.add(body);
  return unit;
}
