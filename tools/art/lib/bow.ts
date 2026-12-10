/**
 * The watchtower's longbow and its arrow, which the pack has not: modelled in
 * Blender (tools/art/blender/bowAndArrow.py, which says how each lies) and
 * coloured by vertex, so that they are baked as the cast net is.
 *
 * The bow comes with a bone at its nocking point, from which the nocked arrow
 * hangs. The string's middle goes with that bone and its ends with the bow,
 * so that a clip that takes the bone back with the drawing hand draws the
 * string, and takes the arrow with it (src/render/art/archerClips.ts).
 */
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

// By address, as Vite serves and builds them; plain Node (tools/art/
// shipArt.mjs reaches this file) only makes the address.
const yaUrl = new URL('../models/ya.glb', import.meta.url).href;
const yumiUrl = new URL('../models/yumi.glb', import.meta.url).href;

/** The bow's name, by which the clips find it in the hand. */
export const BOW = 'Bow';
/** The bone at the nocking point, and the string's mesh. */
export const NOCK = 'nock';
export const BOW_STRING = 'String';
/** The nocked arrow lies on the right of the stave, as a yumi is shot. */
const ARROW_ASIDE = -0.022;

const material = new THREE.MeshLambertMaterial({
  vertexColors: true,
  flatShading: true,
  side: THREE.DoubleSide,
});

const loaded = new Map<string, Promise<THREE.Object3D>>();

function load(url: string): Promise<THREE.Object3D> {
  let scene = loaded.get(url);
  if (!scene) {
    scene = new GLTFLoader().loadAsync(url).then(gltf => {
      gltf.scene.traverse(child => {
        if (!(child instanceof THREE.Mesh)) return;
        child.material = material;
        child.castShadow = true;
        child.receiveShadow = true;
      });
      return gltf.scene;
    });
    loaded.set(url, scene);
  }
  return scene;
}

/** The ya, its pivot at the nock and its head to +z. */
export async function buildArrow(): Promise<THREE.Object3D> {
  return (await load(yaUrl)).clone();
}

/** Of the string, the vertices at its nocking point: those away from both
 * tips. */
export function atNock(y: number): boolean {
  return y > -0.4 && y < 0.9;
}

/** The yumi, strung, its pivot at the grip, with the nock's bone and the
 * arrow on it. */
export async function buildBow(): Promise<THREE.Object3D> {
  const bow = (await load(yumiUrl)).clone();
  const string = bow.getObjectByName(BOW_STRING) as THREE.Mesh;
  const position = string.geometry.getAttribute('position');
  const nock = new THREE.Vector3();
  let n = 0;
  for (let i = 0; i < position.count; i++) {
    if (!atNock(position.getY(i))) continue;
    nock.x += position.getX(i);
    nock.y += position.getY(i);
    nock.z += position.getZ(i);
    n++;
  }
  const bone = new THREE.Bone();
  bone.name = NOCK;
  bone.position.copy(nock.divideScalar(n)).applyMatrix4(string.matrix);
  const arrow = await buildArrow();
  arrow.position.x = ARROW_ASIDE;
  bone.add(arrow);
  bow.add(bone);
  return bow;
}
