/**
 * The crowd test page. Everything is chosen in the URL, so that a
 * measurement can be repeated:
 *
 *   ?approach=skinned|bones|vat|shader  &count=500  &detail=box|synty
 *   &view=far|mid|near  &shadows=0  &cull=0  &lerp=0  &fingers=1
 *
 * Drag or WASD to pan, wheel to zoom.
 */
import * as THREE from 'three';
import {bakeBones} from '../../src/render/walker/bakeBones.ts';
import {
  APPROACHES,
  createGoods,
  createInstanced,
  createSkinned,
  PERSON_SCALE,
  type Approach,
  type ApproachName,
} from './approaches.ts';
import {createFramePacer} from './frameLoop.ts';
import {buildRig, type Detail} from './rig.ts';
import {
  buildTerrain,
  createPeople,
  heightAt,
  MAP,
  stepPeople,
  TOWNS,
} from './world.ts';

const params = new URLSearchParams(location.search);
const choice = <T extends string>(
  name: string,
  allowed: readonly T[],
  fallback: T,
): T => {
  const v = params.get(name) as T;
  return allowed.includes(v) ? v : fallback;
};
const flag = (name: string, fallback: boolean): boolean => {
  const v = params.get(name);
  return v === null ? fallback : v !== '0';
};

const approachName = choice<ApproachName>('approach', APPROACHES, 'bones');
const detail = choice<Detail>('detail', ['box', 'synty'], 'synty');
const view = choice('view', ['far', 'mid', 'near'], 'far');
const count = Math.max(0, Math.min(5000, Number(params.get('count') ?? 500)));
const shadows = flag('shadows', true);
const cull = flag('cull', true);
const interpolate = flag('lerp', true);
const fingers = flag('fingers', false);

/** World units from the top of the screen to the bottom. */
const VIEW_HEIGHTS: Record<string, number> = {far: 128, mid: 48, near: 14};
const PITCH = (35 * Math.PI) / 180;
const YAW = Math.PI / 6;

const canvas = document.querySelector('canvas')!;
const renderer = new THREE.WebGLRenderer({canvas, antialias: true});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.34;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa8bfcf);
scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x6b5a40, 1.1));
const sun = new THREE.DirectionalLight(0xfff0d8, 1.6);
sun.castShadow = shadows;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.025;
scene.add(sun, sun.target);
scene.add(buildTerrain());

const built = performance.now();
const rig = buildRig(detail, fingers);
const bake = bakeBones(rig.root, rig.skeleton, rig.clips);
const approach: Approach =
  approachName === 'skinned'
    ? createSkinned(rig, count)
    : createInstanced(approachName, rig, bake, Math.max(1, count), interpolate);
const setupMs = performance.now() - built;
scene.add(approach.object);
const goods = createGoods(Math.max(1, count));
scene.add(goods.object);
const people = createPeople(count);

// --- Camera ----------------------------------------------------------------

const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 800);
const target =
  view === 'far'
    ? new THREE.Vector3(MAP / 2, 0, MAP / 2)
    : new THREE.Vector3(TOWNS[0]![0], 0, TOWNS[0]![1]);
let viewHeight = VIEW_HEIGHTS[view]!;
const frustum = new THREE.Frustum();
const viewProjection = new THREE.Matrix4();

function placeCamera(): void {
  const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
  camera.top = viewHeight / 2;
  camera.bottom = -viewHeight / 2;
  camera.left = -camera.top * aspect;
  camera.right = camera.top * aspect;
  camera.updateProjectionMatrix();
  target.y = heightAt(target.x, target.z);
  camera.position
    .set(
      Math.sin(YAW) * Math.cos(PITCH),
      Math.sin(PITCH),
      Math.cos(YAW) * Math.cos(PITCH),
    )
    .multiplyScalar(320)
    .add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  viewProjection.multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  );
  frustum.setFromProjectionMatrix(viewProjection);

  // The shadow map covers what is on screen, and no more than the map.
  const half = Math.min(MAP * 0.75, viewHeight * Math.max(1, aspect) * 0.7);
  sun.target.position.copy(target);
  sun.position.set(target.x - 60, target.y + 110, target.z + 40);
  const s = sun.shadow.camera;
  s.left = s.bottom = -half;
  s.right = s.top = half;
  s.near = 1;
  s.far = 400;
  s.updateProjectionMatrix();
}

function resize(): void {
  renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
  placeCamera();
}
new ResizeObserver(resize).observe(canvas);

canvas.addEventListener(
  'wheel',
  e => {
    e.preventDefault();
    viewHeight = Math.min(
      150,
      Math.max(6, viewHeight * Math.exp(e.deltaY * 0.0012)),
    );
    placeCamera();
  },
  {passive: false},
);

function pan(right: number, down: number): void {
  const x = Math.cos(YAW) * right + Math.sin(YAW) * (down / Math.sin(PITCH));
  const z = -Math.sin(YAW) * right + Math.cos(YAW) * (down / Math.sin(PITCH));
  target.x = Math.min(MAP, Math.max(0, target.x + x));
  target.z = Math.min(MAP, Math.max(0, target.z + z));
  placeCamera();
}
canvas.addEventListener('pointerdown', e =>
  canvas.setPointerCapture(e.pointerId),
);
canvas.addEventListener('pointermove', e => {
  if (!canvas.hasPointerCapture(e.pointerId)) return;
  const perPixel = viewHeight / canvas.clientHeight;
  pan(-e.movementX * perPixel, -e.movementY * perPixel);
});
const keys = new Set<string>();
addEventListener('keydown', e => keys.add(e.code));
addEventListener('keyup', e => keys.delete(e.code));

// --- Frame loop ------------------------------------------------------------

const visible = new Int32Array(Math.max(1, count));
const sphere = new THREE.Sphere(new THREE.Vector3(), 2.2 * PERSON_SCALE);

function cullPeople(): number {
  let n = 0;
  for (let i = 0; i < people.length; i++) {
    const p = people[i]!;
    if (cull) {
      sphere.center.set(p.x, p.y + 0.9 * PERSON_SCALE, p.z);
      if (!frustum.intersectsSphere(sphere)) continue;
    }
    visible[n++] = i;
  }
  return n;
}

interface Sample {
  gap: number;
  /** Moving people about: the stand-in for the game's own simulation. */
  sim: number;
  /** Culling, posing and filling instance buffers. */
  pose: number;
  /** renderer.render: draw submission, and three's skeleton uploads. */
  render: number;
}

let samples: Sample[] = [];
let shown = 0;
const pacer = createFramePacer(renderer.getContext() as WebGL2RenderingContext);
let last = performance.now();
let panelAt = last;

function frame(now: number): void {
  requestAnimationFrame(frame);
  // A refresh the GPU is not ready for draws nothing, and is not counted.
  if (!pacer.ready()) return;
  const gap = now - last;
  last = now;
  const dt = Math.min(0.1, gap / 1000);
  if (keys.size > 0) {
    const step = viewHeight * dt * 0.8;
    pan(
      (Number(keys.has('KeyD')) - Number(keys.has('KeyA'))) * step,
      (Number(keys.has('KeyS')) - Number(keys.has('KeyW'))) * step,
    );
  }
  const t0 = performance.now();
  stepPeople(people, dt);
  const t1 = performance.now();
  shown = cullPeople();
  approach.update(people, visible, shown);
  goods.update(approach, people, visible, shown);
  const t2 = performance.now();
  renderer.render(scene, camera);
  pacer.drawn();
  const t3 = performance.now();
  samples.push({gap, sim: t1 - t0, pose: t2 - t1, render: t3 - t2});
  if (samples.length > 3000) samples.shift();
  if (now - panelAt > 500) {
    panelAt = now;
    showStats();
  }
}

function stats() {
  const n = samples.length;
  const total = samples.reduce((s, x) => s + x.gap, 0);
  const mean = (key: keyof Sample) =>
    samples.reduce((s, x) => s + x[key], 0) / Math.max(1, n);
  const gaps = samples.map(s => s.gap).sort((a, b) => a - b);
  const at = (q: number) => gaps[Math.min(n - 1, Math.floor(n * q))] ?? 0;
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    approach: approachName,
    detail,
    view,
    count,
    shown,
    frames: n,
    seconds: total / 1000,
    fps: total > 0 ? (n * 1000) / total : 0,
    p95: at(0.95),
    worst: at(1),
    sim: mean('sim'),
    pose: mean('pose'),
    render: mean('render'),
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    bones: bake.bones,
    personTriangles: rig.triangles,
    personVertices: rig.vertices,
    textureKB: approach.textureBytes / 1024,
    setupMs,
    width: canvas.width,
    height: canvas.height,
    gpu: String(
      gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
    ),
  };
}

export type CrowdStats = ReturnType<typeof stats>;

declare global {
  interface Window {
    crowd: {stats: typeof stats; reset(): void};
  }
}
window.crowd = {
  stats,
  reset: () => {
    samples = [];
  },
};

// --- Panel ---------------------------------------------------------------

const panel = document.querySelector('#panel')!;
const readout = document.querySelector('#readout')!;

function addPicker(
  name: string,
  values: readonly (string | number)[],
  current: string | number,
): void {
  const label = document.createElement('label');
  label.textContent = name;
  const select = document.createElement('select');
  for (const v of values) select.add(new Option(String(v), String(v)));
  select.value = String(current);
  select.addEventListener('change', () => {
    params.set(name, select.value);
    location.search = params.toString();
  });
  label.append(select);
  panel.insertBefore(label, readout);
}
addPicker('approach', APPROACHES, approachName);
addPicker('count', [0, 300, 500, 1000, 2000], count);
addPicker('detail', ['box', 'synty'], detail);
addPicker('view', ['far', 'mid', 'near'], view);
addPicker('shadows', [1, 0], Number(shadows));

function showStats(): void {
  const recent = samples.slice(-60);
  const avg = (f: (s: Sample) => number) =>
    recent.reduce((s, x) => s + f(x), 0) / Math.max(1, recent.length);
  const s = stats();
  readout.textContent = [
    `${(1000 / avg(x => x.gap)).toFixed(0)} frames drawn per second`,
    `CPU ${avg(x => x.pose + x.render).toFixed(2)} ms` +
      ` (pose ${avg(x => x.pose).toFixed(2)}, render ${avg(x => x.render).toFixed(2)})`,
    `${s.calls} draw calls, ${(s.triangles / 1e6).toFixed(2)} M triangles`,
    `${s.shown} of ${s.count} people drawn`,
    `${s.personTriangles} triangles, ${s.bones} bones a person`,
  ].join('\n');
}

resize();
requestAnimationFrame(frame);
