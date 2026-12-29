/**
 * Trees side by side, from the game's pitch, for judging their looks: the
 * art's own models by name. Dev server only, with the art:
 * /src/render/dev/trees.html. Options in the address:
 *
 *   keys=SM_Env_Tree_Pine_01,...   models under /art/PolygonSamuraiEmpire/Models/ENV/
 *   columns=6&gap=9                the sheet, the gap in metres
 *   pitch=45&distance=40           the camera, in metres
 *   turn=150                       degrees round the trees; the sun is behind
 *                                  the camera's left shoulder at 0, and the
 *                                  trees stand against it at about 125
 *   painted=1                      the game's own painted trees instead, 7 m tall
 */
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {leafMaterial, makePaintedWoods} from '../art/paintedTrees.ts';
import {
  GROUND_BOUNCE,
  SKY,
  SKY_LIGHT,
  SKY_STRENGTH,
  SUN_LIGHT,
  SUN_STRENGTH,
} from '../palette.ts';

const query = new URLSearchParams(location.search);
const KEYS = [
  'SM_Env_Tree_Pine_01',
  'SM_Env_Tree_Pine_02',
  'SM_Env_Tree_Pine_03',
  'SM_Env_Tree_Cherry_Blossom_01',
  'SM_Env_Tree_Cherry_Blossom_02',
  'SM_Env_Tree_Cherry_Blossom_03',
  'SM_Env_Tree_Maple_01',
  'SM_Env_Tree_Maple_02',
  'SM_Env_Tree_Ginko_01',
  'SM_Env_Bamboo_01',
  'SM_Env_Bamboo_03',
  'SM_Env_Bush_01',
];
const keys = query.get('keys')?.split(',') ?? KEYS;
const columns = Number(query.get('columns') ?? 6);
const painted = query.has('painted');
/** The game's painted woods, in the order makePaintedWoods gives them. */
const NAMES = [
  'broad 0',
  'broad 1',
  'broad 2',
  'black pine',
  'cedar',
  'bamboo',
];
const rows = Math.ceil((painted ? NAMES.length : keys.length) / columns);
const gap = Number(query.get('gap') ?? 9);

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.34;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);

const sun = new THREE.DirectionalLight(SUN_LIGHT, SUN_STRENGTH);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.position.set(-40, 75, 27);
const reach = sun.shadow.camera;
reach.left = reach.bottom = -40;
reach.right = reach.top = 40;
reach.far = 200;
scene.add(new THREE.HemisphereLight(SKY_LIGHT, GROUND_BOUNCE, SKY_STRENGTH));
scene.add(sun);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(300, 300).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({color: 0x6f8c45}),
);
ground.receiveShadow = true;
scene.add(ground);

const pitch = THREE.MathUtils.degToRad(Number(query.get('pitch') ?? 45));
const distance = Number(query.get('distance') ?? columns * gap * 1.3);
const turn = THREE.MathUtils.degToRad(Number(query.get('turn') ?? 0));
const camera = new THREE.PerspectiveCamera(35, 1, 0.5, 1000);
camera.position.set(
  Math.sin(turn) * Math.cos(pitch) * distance,
  3 + Math.sin(pitch) * distance,
  Math.cos(turn) * Math.cos(pitch) * distance,
);
camera.lookAt(0, 3, 0);
const resize = (): void => {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  camera.updateProjectionMatrix();
};
window.addEventListener('resize', resize);
resize();

/** The art's foliage and bark textures, by the material that wears them. */
const TEXTURE_OF: Record<string, string> = {
  MI_Pine_01: 'T_Pine_01',
  MI_Branches_01: 'T_Branches_01',
  MI_CherryBlossom_01: 'T_Cherry_Blossom_Cutout_01_TGA',
  MI_Maple_Red_01: 'T_Maple_Leaves_Heavy_01',
  MI_Maple_Leaf_01: 'T_Maple_Sparse_01_TGA',
  MI_Ginko_01: 'T_Ginko_01_TGA',
  Mi_BambooLeaf_01: 'T_Bamboo_Leaf_01',
};
const textures = new THREE.TextureLoader();
const loaded = new Map<string, THREE.Texture>();
function texture(name: string): THREE.Texture {
  let t = loaded.get(name);
  if (!t) {
    t = textures.load(`/art/textures/${name}.png`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    loaded.set(name, t);
  }
  return t;
}

const loader = new GLTFLoader();
const facts: Record<string, unknown>[] = [];
const labels: [HTMLElement, THREE.Vector3][] = [];
await Promise.all(
  (painted ? [] : keys).map(async (key, i) => {
    const gltf = await loader.loadAsync(
      `/art/PolygonSamuraiEmpire/Models/ENV/${key}.glb`,
    );
    const model = gltf.scene;
    let triangles = 0;
    const materials = new Set<string>();
    model.traverse(child => {
      if (child instanceof THREE.Mesh) {
        child.castShadow = child.receiveShadow = true;
        const geo = child.geometry as THREE.BufferGeometry;
        triangles +=
          (geo.index?.count ?? geo.getAttribute('position').count) / 3;
        for (const m of [child.material].flat() as THREE.Material[]) {
          materials.add(m.name);
          const name = TEXTURE_OF[m.name];
          if (name) {
            const lit = m as THREE.MeshStandardMaterial;
            lit.map = texture(name);
            lit.color.set(0xffffff);
            lit.alphaTest = 0.5;
            lit.side = THREE.DoubleSide;
            lit.needsUpdate = true;
          }
        }
      }
    });
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const at = new THREE.Vector3(
      ((i % columns) - (columns - 1) / 2) * gap,
      0,
      (Math.floor(i / columns) - (rows - 1) / 2) * gap,
    );
    model.position.copy(at);
    scene.add(model);
    facts.push({
      key,
      triangles,
      size: size.toArray().map(v => +v.toFixed(2)),
      materials: [...materials],
    });
    const element = document.createElement('div');
    element.className = 'label';
    element.textContent = key.replace('SM_Env_', '');
    document.body.append(element);
    labels.push([element, at.clone().setZ(at.z + gap * 0.4)]);
  }),
);

if (painted) {
  const woods = makePaintedWoods();
  const material = leafMaterial(woods.sheet);
  for (const [i, geometry] of woods.trees.entries()) {
    const tree = new THREE.Mesh(geometry, material);
    // As the game has them: a plainer shape throws the shadow, and the tree
    // takes none (art/chunked.ts).
    const caster = new THREE.Mesh(
      geometry.userData['shadow'] as THREE.BufferGeometry,
      new THREE.MeshBasicMaterial({colorWrite: false, depthWrite: false}),
    );
    caster.castShadow = true;
    tree.add(caster);
    tree.scale.setScalar(7);
    const at = new THREE.Vector3(
      ((i % columns) - (columns - 1) / 2) * gap,
      0,
      (Math.floor(i / columns) - (rows - 1) / 2) * gap,
    );
    tree.position.copy(at);
    scene.add(tree);
    const element = document.createElement('div');
    element.className = 'label';
    element.textContent = NAMES[i]!;
    document.body.append(element);
    labels.push([element, at.clone().setZ(at.z + gap * 0.4)]);
  }
}

let drawn = 0;
const loop = (): void => {
  renderer.render(scene, camera);
  for (const [element, at] of labels) {
    const p = at.clone().project(camera);
    element.style.left = `${((p.x + 1) / 2) * window.innerWidth}px`;
    element.style.top = `${((1 - p.y) / 2) * window.innerHeight}px`;
  }
  drawn++;
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
Object.assign(window, {trees: {facts, ready: () => drawn > 3}});
