/**
 * Every good as the game draws it, close up, for judging looks and sizes. Dev
 * server only, with the art: /src/render/dev/goods.html. Options in the
 * address:
 *
 *   keys=log,rice         which goods (all if left out)
 *   count=1               how many of each, laid out as at a door
 *   tubs=1                as in a carrying pole's tubs
 *   columns=7&gap=1.5     the sheet, the gap in metres
 *   pitch=40&distance=14  the camera, in metres (the game's pitch is 45)
 *   man=1                 a carrier beside each, for size
 *   labels=0
 */
import * as THREE from 'three';
import {METRES_PER_TILE} from '../../../tools/art/recipes/types.ts';
import {SEAT_COLOURS} from '../../shared/seatColours.ts';
import {GOOD_DEFS, NO_GOOD} from '../../sim/defs/goods.ts';
import type {ProfessionId} from '../../sim/ids/types.ts';
import * as Action from '../../sim/ids/unitActionEnum.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import {loadGameArt} from '../art/gameArt.ts';
import {Fog} from '../fog.ts';
import {GoodsLayer} from '../goodsLayer.ts';
import {
  GROUND_BOUNCE,
  SKY,
  SKY_LIGHT,
  SKY_STRENGTH,
  SUN_LIGHT,
  SUN_STRENGTH,
} from '../palette.ts';
import {layPile, OUTPUT_PILE} from '../piles.ts';

const query = new URLSearchParams(location.search);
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

const art = await loadGameArt();
if (!art) throw new Error('this sheet needs the art');
await art.ready;
const fog = new Fog(64, 0);
const goods = new GoodsLayer(fog);
goods.useArt(art.goods(fog));
const people = art.peopleLayer(fog);
scene.add(goods.group, people.group);

const asked = query.get('keys')?.split(',');
const chosen = asked
  ? asked.flatMap(k => GOOD_DEFS.filter(d => d.key === k))
  : GOOD_DEFS;
const columns = Number(query.get('columns') ?? 7);
const rows = Math.ceil(chosen.length / columns);
// The scene's unit is a tile.
const metre = 1 / METRES_PER_TILE;
const gap = Number(query.get('gap') ?? 1.7) * metre;
const count = Number(query.get('count') ?? 1);
const man = query.has('man');

const sun = new THREE.DirectionalLight(SUN_LIGHT, SUN_STRENGTH);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.normalBias = 0.002;
sun.position.set(-4, 7.5, 2.75);
const reach = sun.shadow.camera;
reach.left = reach.bottom = -3;
reach.right = reach.top = 3;
scene.add(new THREE.HemisphereLight(SKY_LIGHT, GROUND_BOUNCE, SKY_STRENGTH));
scene.add(sun);
const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2),
  new THREE.MeshLambertMaterial({color: 0x6f8c45}),
);
ground.receiveShadow = true;
scene.add(ground);

const pitch = THREE.MathUtils.degToRad(Number(query.get('pitch') ?? 40));
const distance =
  Number(query.get('distance') ?? Math.max(columns * 1.9, rows * 2.6)) * metre;
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
camera.position.set(
  0,
  0.2 * metre + Math.sin(pitch) * distance,
  Math.cos(pitch) * distance,
);
camera.lookAt(0, 0.2 * metre, 0);
const resize = (): void => {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  camera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  camera.updateProjectionMatrix();
};
window.addEventListener('resize', resize);
resize();

const spots = chosen.map((def, i) => ({
  def,
  x: ((i % columns) - (columns - 1) / 2) * gap,
  z: (Math.floor(i / columns) - (rows - 1) / 2) * gap,
}));
const labels =
  query.get('labels') === '0'
    ? []
    : spots.map(s => {
        const element = document.createElement('div');
        element.className = 'label';
        element.textContent = s.def.key;
        document.body.append(element);
        return element;
      });

const tint = new THREE.Color(SEAT_COLOURS[0]);
const matrix = new THREE.Matrix4();
function draw(): void {
  goods.begin();
  people.begin();
  for (const [i, {def, x, z}] of spots.entries()) {
    if (query.has('tubs')) {
      goods.addInTub(def.id, matrix.makeTranslation(x, 0, z));
    } else {
      const items = layPile({[def.id]: count}, OUTPUT_PILE, id =>
        goods.pile(id),
      );
      for (const item of items) {
        matrix.makeTranslation(
          x + item.along,
          item.level * goods.pile(item.good).step,
          z + item.out,
        );
        goods.add(item.good, matrix);
      }
    }
    if (man) {
      people.add(
        {
          id: i + 1,
          kind: U.settler,
          profession: 0 as ProfessionId,
          tint,
          x: x - gap * 0.38,
          floor: 0,
          z: z - 0.4 * metre,
          heading: 0.35,
          moving: false,
          speed: 0,
          action: Action.idle,
          ability: false,
          cooling: false,
          attacking: false,
          health: 255,
          good: NO_GOOD,
          count: 0,
        },
        0,
        goods,
      );
    }
  }
  people.end(spots.length);
  goods.end();
  renderer.render(scene, camera);
  const at = new THREE.Vector3();
  for (const [i, element] of labels.entries()) {
    const s = spots[i]!;
    at.set(s.x, 0, s.z + gap * 0.34).project(camera);
    element.style.left = `${((at.x + 1) / 2) * window.innerWidth}px`;
    element.style.top = `${((1 - at.y) / 2) * window.innerHeight}px`;
  }
}

let drawn = 0;
let wanted: ((url: string) => void) | null = null;
const loop = (): void => {
  draw();
  // What tools/art/bench.ts counts frames by.
  renderer.getContext().flush();
  drawn++;
  wanted?.(canvas.toDataURL('image/jpeg', 0.92));
  wanted = null;
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
Object.assign(window, {
  scene: {
    view: {stats: () => ({})},
    ready: () => drawn > 3,
    reset: () => {},
    measured: () => ({}),
    snapshot: () => new Promise<string>(done => (wanted = done)),
  },
});
