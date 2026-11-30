/**
 * Animals from Quaternius's "Ultimate Animated Animal Pack" (CC0 by its
 * page), read from a private folder beside the pack's art. All are rigged
 * and flat-coloured, with idle, walk, gallop and death clips among others.
 */
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';

export const ANIMALS = [
  'Horse',
  'Horse_White',
  'Donkey',
  'Cow',
  'Bull',
  'Deer',
  'Stag',
  'Alpaca',
  'Fox',
  'Wolf',
  'Husky',
  'ShibaInu',
] as const;

export type AnimalName = (typeof ANIMALS)[number];

/**
 * The models are not to one scale: the fox comes nearly as tall as the deer.
 * Each is this much of the scale that fits the horse to its rider, judged by
 * eye beside a person.
 */
export const ANIMAL_SIZE: Record<AnimalName, number> = {
  Horse: 1,
  Horse_White: 1,
  Donkey: 0.85,
  Cow: 0.8,
  Bull: 0.82,
  Deer: 0.76,
  Stag: 0.8,
  Alpaca: 0.76,
  Fox: 0.38,
  Wolf: 0.58,
  Husky: 0.52,
  ShibaInu: 0.38,
};

/** A moment to hold: which clip, and how many seconds into it. */
export interface Moment {
  clip: string;
  time: number;
}

export const STANDING: Moment = {clip: 'Idle', time: 0};

const loaded = new Map<AnimalName, ReturnType<GLTFLoader['loadAsync']>>();

export interface Animal {
  /** In the model's own units, a few to a metre. */
  model: THREE.Object3D;
  /** Hold one moment of one clip. */
  pose: (moment: Moment) => void;
  clips: readonly THREE.AnimationClip[];
}

export async function loadAnimal(name: AnimalName): Promise<Animal> {
  let file = loaded.get(name);
  if (!file) {
    file = new GLTFLoader().loadAsync(`/animals/${name}.gltf`);
    loaded.set(name, file);
  }
  const gltf = await file;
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
  const mixer = new THREE.AnimationMixer(model);
  return {
    model,
    clips: gltf.animations,
    pose({clip, time}) {
      const found = THREE.AnimationClip.findByName(gltf.animations, clip);
      if (!found) throw new Error(`${name} has no clip called ${clip}`);
      mixer.stopAllAction();
      mixer.clipAction(found).play();
      mixer.setTime(time);
    },
  };
}
