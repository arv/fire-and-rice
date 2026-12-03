/**
 * The horse: its shape and paint (horseShape.ts) on its skeleton
 * (horseRig.ts), posed at one moment of one of its clips (the game's own
 * horseGait.ts), alone or saddled for its rider (horseTack.ts).
 */
import * as THREE from 'three';
import {
  HORSE_SECONDS,
  poseHorse,
  type HorseClipName,
} from '../../../src/render/art/horseGait.ts';
import type {Moment} from './animals.ts';
import {BIT, buildSkeleton} from './horseRig.ts';
import {horseGeometry, type Coat} from './horseShape.ts';
import {ridingTack} from './horseTack.ts';

export interface Horse {
  /** Faces +z, hooves on the ground, the saddle over the origin. */
  object: THREE.Group;
  /** The horse itself, its first child, with its bones. */
  model: THREE.Group;
  skeleton: THREE.Skeleton;
  /** Where the reins meet the bit, on the +x side, as posed. */
  bit: THREE.Vector3;
}

/** A horse standing as it was bound, with nothing on it. */
export function bareHorse(coat: Coat = 'bay'): Horse {
  const model = new THREE.Group();
  model.name = 'horse';
  const skeleton = buildSkeleton(model);
  const mesh = new THREE.SkinnedMesh(
    horseGeometry(coat),
    new THREE.MeshLambertMaterial({name: coat, vertexColors: true}),
  );
  mesh.name = 'Horse';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // The bound bounds do not cover a gallop.
  mesh.frustumCulled = false;
  model.add(mesh);
  mesh.bind(skeleton, new THREE.Matrix4());
  const object = new THREE.Group();
  object.add(model);
  return {object, model, skeleton, bit: new THREE.Vector3(...BIT)};
}

/** Holds a horse at one moment of a clip, and moves its bit with its head. */
export function holdHorse(horse: Horse, {clip, time}: Moment): void {
  if (!(clip in HORSE_SECONDS)) {
    throw new Error(`the horse has no clip called ${clip}`);
  }
  const name = clip as HorseClipName;
  poseHorse(horse.skeleton, name, time / HORSE_SECONDS[name]);
  horse.model.updateWorldMatrix(true, true);
  const head = horse.skeleton.bones.findIndex(b => b.name === 'Head');
  horse.bit
    .set(...BIT)
    .applyMatrix4(horse.skeleton.boneInverses[head]!)
    .applyMatrix4(horse.skeleton.bones[head]!.matrixWorld);
}

/** The samurai's horse. */
export async function buildHorse(
  moment: Moment,
  coat: Coat = 'bay',
): Promise<Horse> {
  const horse = bareHorse(coat);
  ridingTack(horse);
  holdHorse(horse, moment);
  return horse;
}
