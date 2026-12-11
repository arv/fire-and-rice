/**
 * The wild animals, ready for the instanced walkers (walker/): each one
 * skinned geometry, with the bone texture of the clips it plays
 * (wildlife/kinds.ts). The models are read from the private animals folder
 * (build/privateArtPlugin.ts) and, like all art, only the assembled result
 * is ever kept: in the pack a build carries (art/pack.ts).
 */
import * as THREE from 'three';
import {loadAnimal} from '../../../tools/art/lib/animals.ts';
import {bakeBones, type BoneBake} from '../walker/bakeBones.ts';
import {
  KIND,
  WILD_CLIPS,
  WILD_KINDS,
  type WildKind,
} from '../wildlife/kinds.ts';
import type {ArtAtlas} from './atlas.ts';
import {bakeMesh, merged} from './bake.ts';

/** Baked frames a second: a gallop is thirteen of them. */
const FPS = 24;

export interface WildlifeModel {
  geometry: THREE.BufferGeometry;
  bake: BoneBake;
  triangles: number;
}

/** A kind's model, for each kind there is art for. */
export type WildlifeKit = ReadonlyMap<WildKind, WildlifeModel>;

async function model(kind: WildKind, atlas: ArtAtlas): Promise<WildlifeModel> {
  const {model: root, clips} = await loadAnimal(KIND[kind].file);
  root.updateMatrixWorld(true);
  const meshes: THREE.SkinnedMesh[] = [];
  root.traverse(object => {
    if (object instanceof THREE.SkinnedMesh) meshes.push(object);
  });
  const skeleton = meshes[0]!.skeleton;
  const names = skeleton.bones.map(b => b.name);
  const parts: THREE.BufferGeometry[] = [];
  for (const mesh of meshes) {
    const own = mesh.skeleton.bones;
    for (const part of bakeMesh(mesh, mesh.bindMatrix, atlas)) {
      // Meshes of one animal may list the same bones in other orders.
      const index = part.getAttribute('skinIndex') as THREE.BufferAttribute;
      for (let i = 0; i < index.array.length; i++) {
        index.array[i] = Math.max(0, names.indexOf(own[index.array[i]!]!.name));
      }
      parts.push(part);
    }
  }
  const geometry = merged(parts);
  // Nobody's colour: they are not owned.
  geometry.setAttribute(
    'tintMask',
    new THREE.BufferAttribute(
      new Float32Array(geometry.getAttribute('aArt').count),
      1,
    ),
  );
  const wanted = WILD_CLIPS.map(name => {
    const clip = THREE.AnimationClip.findByName(
      clips as THREE.AnimationClip[],
      name,
    );
    if (!clip) throw new Error(`${kind} has no clip called ${name}`);
    return clip;
  });
  const bake = bakeBones(root, skeleton, wanted, FPS);
  return {geometry, bake, triangles: geometry.index!.count / 3};
}

/**
 * Every kind of wild animal the folder holds. A folder that is not there
 * (the animals are not part of the art checkout) gives a kit with fewer, or
 * none, and a map has no wildlife.
 */
export async function makeWildlifeKit(atlas: ArtAtlas): Promise<WildlifeKit> {
  const kit = new Map<WildKind, WildlifeModel>();
  for (const kind of WILD_KINDS) {
    try {
      kit.set(kind, await model(kind, atlas));
    } catch (error) {
      console.info(`No ${kind} in the art: ${String(error)}`);
    }
  }
  return kit;
}
