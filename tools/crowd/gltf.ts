/**
 * Checks the walker module against a real glTF character: textured, in
 * several parts, with its clips in another file. It stands in for the Synty
 * and Mixamo route and is the example to copy.
 *
 * Left: three.js's own SkinnedMesh. Right: the same character and moment
 * through WalkerCrowd. The two should look the same. Behind them, a crowd.
 *
 * Needs the dev server. The two KayKit models (CC0) sit in models/:
 *   /tools/crowd/gltf.html?t=0.3
 */
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {bakeBones, frameAt} from '../../src/render/walker/bakeBones.ts';
import {
  bindSpaceGeometry,
  WalkerCrowd,
} from '../../src/render/walker/walkerCrowd.ts';

const frozen = new URLSearchParams(location.search).get('t');
const loader = new GLTFLoader();
const [character, moves] = await Promise.all([
  loader.loadAsync('/tools/crowd/models/Knight.glb'),
  loader.loadAsync('/tools/crowd/models/Rig_Medium_MovementBasic.glb'),
]);
const clip = moves.animations.find(a => a.name === 'Walking_A')!;

const parts: THREE.SkinnedMesh[] = [];
character.scene.traverse(o => {
  if (o instanceof THREE.SkinnedMesh) parts.push(o);
});
// One skin, so every part indexes the same joints in the same order.
const skeleton = parts[0]!.skeleton;
const geometry = mergeGeometries(parts.map(bindSpaceGeometry));
const map = (parts[0]!.material as THREE.MeshStandardMaterial).map;

const canvas = document.querySelector('canvas')!;
const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa8bfcf);
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x6b5a40, 1.4));
const sun = new THREE.DirectionalLight(0xfff0d8, 1.6);
sun.position.set(-4, 10, 6);
sun.castShadow = true;
sun.shadow.camera.left = sun.shadow.camera.bottom = -12;
sun.shadow.camera.right = sun.shadow.camera.top = 12;
scene.add(sun);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 60).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({color: 0x7d9a52}),
);
ground.receiveShadow = true;
scene.add(ground);

// The reference, drawn by three.js itself.
const reference = character.scene;
reference.position.set(-1.4, 0, 4);
reference.traverse(o => {
  o.castShadow = true;
  o.receiveShadow = true;
  if (o instanceof THREE.SkinnedMesh) {
    o.material = new THREE.MeshLambertMaterial({map});
    o.frustumCulled = false;
  }
});

// Baked from a second copy of the skeleton at the origin, before the
// reference is moved into the scene.
const forBake = (await loader.loadAsync('/tools/crowd/models/Knight.glb'))
  .scene;
let bakeSkeleton: THREE.Skeleton | undefined;
forBake.traverse(o => {
  if (o instanceof THREE.SkinnedMesh) bakeSkeleton ??= o.skeleton;
});
const bake = bakeBones(forBake, bakeSkeleton!, [clip]);
scene.add(reference);

const crowd = new WalkerCrowd({
  geometry,
  bake,
  capacity: 100,
  material: new THREE.MeshLambertMaterial({map}),
});
scene.add(crowd.mesh);

const mixer = new THREE.AnimationMixer(reference);
mixer.clipAction(clip).play();

const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
camera.position.set(0, 6.5, 17);
camera.lookAt(0, 1, 0);

const matrix = new THREE.Matrix4();
const white = new THREE.Color(1, 1, 1);
const started = performance.now();

renderer.setAnimationLoop(() => {
  const phase =
    frozen === null
      ? (performance.now() - started) / 1000 / clip.duration
      : Number(frozen);
  mixer.setTime((phase % 1) * clip.duration);
  crowd.begin();
  const walk = crowd.clip(clip.name);
  crowd.add(matrix.makeTranslation(1.4, 0, 4), white, frameAt(walk, phase));
  for (let i = 0; i < 99; i++) {
    matrix.makeTranslation(((i % 11) - 5) * 1.6, 0, 1 - Math.floor(i / 11) * 2);
    crowd.add(matrix, white, frameAt(walk, phase + i * 0.137));
  }
  crowd.end();
  const {clientWidth, clientHeight} = canvas;
  renderer.setSize(clientWidth, clientHeight, false);
  camera.aspect = clientWidth / clientHeight;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
});

document.title = `glTF walker check (${skeleton.bones.length} bones)`;
