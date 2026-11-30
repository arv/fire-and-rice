/**
 * The horse from Quaternius's "Ultimate Animated Animal Pack" (CC0 by its
 * page), read from a private folder beside the pack's art. It is rigged,
 * with idle, walk, gallop, kick and death clips among others. This sizes it
 * to the rider, holds one moment of a clip, and fits a saddle to its back.
 */
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import type {Horse} from './horse.ts';
import {saddle, SADDLE_HEIGHT} from './horse.ts';

const FILE = '/horse/Horse.gltf';

/** The top of the back under the saddle, in metres. */
const BACK_HEIGHT = SADDLE_HEIGHT - 0.07;

/**
 * Where along the horse the saddle goes, in the model's own units: a little
 * ahead of half way between the fore and hind hooves.
 */
const SADDLE_AT = 0;

let loaded: ReturnType<GLTFLoader['loadAsync']> | null = null;

export interface HorseMoment {
  clip: string;
  /** Seconds into the clip. */
  time: number;
}

export const STANDING: HorseMoment = {clip: 'Idle', time: 0};

/** The posed horse as plain triangles in the world, for measuring. */
function bake(root: THREE.Object3D): THREE.Mesh[] {
  // Not updateWorldMatrix: only this also refreshes a skin's bind inverse.
  root.updateMatrixWorld(true);
  const baked: THREE.Mesh[] = [];
  root.traverse(object => {
    if (!(object instanceof THREE.SkinnedMesh)) return;
    object.skeleton.update();
    const source = object.geometry as THREE.BufferGeometry;
    const geometry = source.clone();
    const position = geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(source.getAttribute('position'), i);
      object.applyBoneTransform(i, point);
      point.applyMatrix4(object.matrixWorld);
      position.setXYZ(i, point.x, point.y, point.z);
    }
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshBasicMaterial({side: THREE.DoubleSide}),
    );
    mesh.name = (object.material as THREE.Material).name;
    baked.push(mesh);
  });
  return baked;
}

/**
 * The first surface met coming in toward `middle` from direction `out`,
 * starting `reach` away: further than anything measured is wide.
 */
function surface(
  meshes: THREE.Mesh[],
  middle: THREE.Vector3,
  out: THREE.Vector3,
  reach: number,
): THREE.Vector3 | null {
  const from = middle.clone().addScaledVector(out, reach);
  const ray = new THREE.Raycaster(from, out.clone().negate(), 0, reach);
  return ray.intersectObjects(meshes, false)[0]?.point ?? null;
}

export async function buildRiggedHorse(moment: HorseMoment): Promise<Horse> {
  loaded ??= new GLTFLoader().loadAsync(FILE);
  const gltf = await loaded;
  const model = clone(gltf.scene);
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const old = object.material as THREE.MeshStandardMaterial;
    // Flat facets and the same lighting as everything beside it.
    object.material = new THREE.MeshLambertMaterial({
      name: old.name,
      color: old.color,
      flatShading: true,
    });
    object.castShadow = true;
    object.receiveShadow = true;
    // The bind pose's bounds do not cover a gallop.
    object.frustumCulled = false;
  });
  const clip = THREE.AnimationClip.findByName(gltf.animations, moment.clip);
  if (!clip) throw new Error(`the horse has no clip called ${moment.clip}`);

  // Sized and placed from how it stands, whatever it is doing now.
  const idle = THREE.AnimationClip.findByName(gltf.animations, STANDING.clip)!;
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(idle).play();
  mixer.setTime(0);
  const standing = bake(model);
  const up = new THREE.Vector3(0, 1, 0);
  // The model is a few units tall before it is sized.
  const back = surface(standing, new THREE.Vector3(0, 0, SADDLE_AT), up, 20)!;
  const ground = Math.min(...standing.map(m => m.geometry.boundingBox!.min.y));
  const scale = BACK_HEIGHT / (back.y - ground);
  model.scale.setScalar(scale);
  model.position.set(0, -ground * scale, -SADDLE_AT * scale);

  mixer.stopAllAction();
  mixer.clipAction(clip).play();
  mixer.setTime(moment.time);
  const posed = bake(model);

  const object = new THREE.Group();
  object.add(model);

  // The back, measured at stations under the saddle, so the cloth and the
  // seat lie on it. `turn` 0.25 is straight up.
  const heart = surface(posed, new THREE.Vector3(), up, 4)!.y - 0.25;
  const over = (z: number, turn: number): THREE.Vector3 => {
    const angle = turn * Math.PI * 2;
    const out = new THREE.Vector3(Math.cos(angle), Math.sin(angle), 0);
    // From close in, so a hanging tail or a lowered head is not met first.
    const hit = surface(posed, new THREE.Vector3(0, heart, z), out, 0.7);
    return (hit ?? new THREE.Vector3(0, heart, z)).addScaledVector(out, 0.018);
  };
  object.add(saddle(over));

  // The reins meet the sides of the muzzle.
  const muzzle = new THREE.Box3();
  for (const mesh of posed) {
    if (mesh.name === 'Muzzle') muzzle.union(mesh.geometry.boundingBox!);
  }
  const bit = new THREE.Vector3(
    muzzle.max.x * 0.9,
    (muzzle.min.y + muzzle.max.y) / 2,
    THREE.MathUtils.lerp(muzzle.min.z, muzzle.max.z, 0.45),
  );
  return {object, bit};
}
