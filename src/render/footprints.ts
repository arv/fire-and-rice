/**
 * Footprints: the prints of those who walk and the hooves of their horses,
 * pressed into the ground and fading. The ground remembers everyone's
 * passing, and where an army marches the width and density of the trail says
 * how big it was. Purely a view thing: prints are stamped from the same
 * interpolated positions the people are drawn at, at the moments their
 * drawn feet come down (art/gait.ts): the left heel at each whole cycle of
 * the gait, the right half a cycle on, each hoof at its own beat; and where
 * the drawn foot is then, by the way the body is drawn facing, which is not
 * always the way it goes: one setting off or rounding a corner is still
 * turning.
 *
 * A print is a dent, not a stain. Its picture holds the dent's shape, and it
 * is laid over the ground by multiplying what is drawn there, so it is the
 * ground's own colour, deeper in its hollow, with the wall towards the sun
 * lit and the other in shade. How it shows depends on the ground: faint bent
 * grass, crisp in bare earth, deep and dark in mud after rain, and deep and
 * blue-shaded in snow, where it lasts longest and fills in again as more
 * snow falls (a clock of fallen snow, so a print never comes back). At the
 * edge of a trail the prints thin out into its packed earth, which takes
 * none; trodden snow and mud take them.
 *
 * All prints live in one instanced mesh, one draw call. A stamp writes a
 * slot's matrix and its birth once; the fade happens on the graphics chip, so
 * a print costs nothing after it is stamped. Slots are a ring reused
 * oldest-first, so the pool is a fixed size whatever the map. A stranger in
 * the fog leaves none, so the prints cannot be used to scout the dark, and
 * the fog map dims every print as it dims the ground.
 */
import * as THREE from 'three';
import {tileIdx, tileX, tileY} from '../shared/grid.ts';
import {hash2, smoothstep} from '../shared/math.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {MapView} from '../sim/map.ts';
import type {Fog} from './fog.ts';
import {heightAt, WATER_SURFACE} from './heights.ts';
import {soilShare} from './meadow.ts';
import {SUN_HEIGHT, TERRAIN_BARE} from './palette.ts';
import {ribbonCover} from './pathRibbon.ts';

/** How long a print lasts at most, in seconds the view has run: in deep
 * snow with none falling. On dry grass it is about a third of that. */
export const PRINT_LIFE_S = 90;
/** Seconds a print lasts, by what it is pressed into. */
const LIFE_GRASS = 26;
const LIFE_EARTH = 40;
const LIFE_MUD = 70;
const LIFE_SNOW = PRINT_LIFE_S;
/** Seconds of the heaviest snowfall that fill a print in. */
const SNOW_FILL_S = 24;
/** Footfalls caught up in one frame at most, when a unit covers many
 * strides at once (a fast game, a hitch): past it the trail goes sparse. */
export const MAX_PRINTS_PER_STEP = 6;
/** Seconds without a frame past which positions are fiction (a hidden
 * page): every unit is then re-seeded where it stands. */
const STALE_GAP_S = 5;
/** Tiles a gait cycle covers when the feet's own clock is not known (one
 * walking out of sight): a carrier's run at the sim's pace. */
export const GUESS_CYCLE = 0.75;
/** Each foot of one that was not drawn lands this far to its side of the
 * line of march, in tiles: a runner's feet fall nearly on one line. */
const FOOT_OFFSET = 0.026;
/** How much more of its gait than the ground it covered asks for a unit may
 * be found to have gone through and still have walked it: past that the
 * clock ran on without it (it stood, worked or fought), and only the ground
 * covered counts. */
const CLOCK_SLACK = 1.5;
/** The print quads, in tiles (4 m): a straw sandal (waraji) about 25 cm by
 * 10 cm, a horse's straw shoe about 14 cm round, each with a margin for the
 * earth pushed up round it. True to the size of the feet, as the people are
 * true to theirs. */
const SANDAL_W = 0.04;
const SANDAL_L = 0.085;
const HOOF_W = 0.05;
const HOOF_L = 0.054;
/** Above the ground, under everything that stands on it. */
const LIFT = 0.01;
/** A birth date that kills a print: the fade then holds it at nothing until
 * the ring reuses the slot. */
const FAR_PAST = -1e9;
/** Print slots. Busy valleys outrun it and the oldest prints fade early,
 * the graceful way to be over budget. */
const CAPACITY = 32768;
/** On a trail's packed earth only one footfall in this many is kept where
 * it takes prints at all (snow, mud): the rest add nothing to the mush. */
const ON_TRAIL_KEEP = 0.5;
/** Where the sun is, as in matchView.ts: a low sun from the west-south-west. */
const SUN = new THREE.Vector3(-0.8, SUN_HEIGHT, 0.55).normalize();

/** One foot or hoof: when in its cycle it comes down, and where the middle
 * of its print is then from the middle of the one it carries, in tiles:
 * ahead, and to the left, by the way the body faces. */
export interface Footfall {
  lands: number;
  ahead: number;
  left: number;
}

/**
 * How a unit's feet were drawn going this frame (art/peopleLayer.ts): the
 * clock its clip plays by, in cycles, what one cycle covers, the way its
 * body was drawn facing, and each foot's fall.
 */
export interface Footing {
  phase: number;
  /** Tiles one cycle covers. */
  cycle: number;
  /** The way the body faces, in radians from +y toward +x: what its feet
   * are ahead and to the left by, and the way they point. */
  heading: number;
  /** The left foot and the right, or a horse's hooves. */
  feet: readonly Footfall[];
  /** They are hooves. */
  hoof: boolean;
}

/** The feet of one that was not drawn: under it, either side of its way. */
const UNSEEN_FEET: readonly Footfall[] = [
  {lands: 0, ahead: 0, left: FOOT_OFFSET},
  {lands: 0.5, ahead: 0, left: -FOOT_OFFSET},
];

/** One print to place: centred at (x, y), heading `yaw`, `left` foot or not,
 * a hoof or not. */
export type StampFn = (
  x: number,
  y: number,
  yaw: number,
  left: boolean,
  hoof: boolean,
) => void;

/** A foot or hoof coming down hard enough to raise something: at (x, y, z),
 * heading `yaw`, on ground as bare as `earth`, 0..1. */
export type KickFn = (
  x: number,
  y: number,
  z: number,
  yaw: number,
  earth: number,
) => void;

interface Tracker {
  x: number;
  y: number;
  /** The gait's clock at (x, y), and whether it is the drawn one. */
  phase: number;
  drawn: boolean;
  cycle: number;
  /** It stood here: its next move starts its strides, and marks nothing. */
  stood: boolean;
  epoch: number;
}

/**
 * The stride bookkeeping, apart from three so it tests headless: per unit,
 * where it was and how far through its gait. Each pass: `begin`, `advance`
 * (or `shadow` for a move that leaves no mark) for every walking unit, then
 * `sweep` to forget the ones gone.
 */
export class FootprintPlanner {
  #trackers = new Map<number, Tracker>();
  #epoch = 0;

  begin(): void {
    this.#epoch++;
  }

  /**
   * March a unit to (x, y), stamping each footfall its gait crossed on the
   * way. With `footing` the feet are where they were drawn; without it (one
   * that was not drawn), they keep the last pace known.
   */
  advance(
    id: number,
    x: number,
    y: number,
    footing: Footing | null,
    stamp: StampFn,
  ): void {
    const t = this.#trackers.get(id);
    if (!t) {
      // First sighting is a position, not a footfall: no print at spawn.
      this.#trackers.set(id, {
        x,
        y,
        phase: footing?.phase ?? 0,
        drawn: !!footing,
        cycle: footing?.cycle ?? GUESS_CYCLE,
        stood: false,
        epoch: this.#epoch,
      });
      return;
    }
    t.epoch = this.#epoch;
    if (t.stood) {
      // Setting off: its feet were down already where it stood, whatever
      // its clip's clock says of this first moment.
      t.stood = false;
      t.x = x;
      t.y = y;
      if (footing) {
        t.phase = footing.phase;
        t.cycle = footing.cycle;
      }
      t.drawn = !!footing;
      return;
    }
    const dx = x - t.x;
    const dy = y - t.y;
    const dist = Math.hypot(dx, dy);
    const cycle = footing?.cycle ?? t.cycle;
    let from = t.phase;
    const to = footing ? footing.phase : from + dist / cycle;
    // The feet take the ground covered and no more. Coming into sight, the
    // drawn clock takes over from the guessed one as though it had run all
    // along; and a clock that ran on while its owner stood, worked or
    // fought has not walked those cycles.
    if (footing) {
      const walked = dist / cycle;
      from = t.drawn ? Math.max(from, to - walked * CLOCK_SLACK) : to - walked;
    }
    t.x = x;
    t.y = y;
    t.phase = to;
    t.drawn = !!footing;
    t.cycle = cycle;
    // A clip that jumped back (a fight's blow) or a step too small to aim.
    if (to <= from || dist < 1e-4) return;
    // The feet are where the body is drawn facing; one not drawn faces the
    // way it goes.
    const yaw = footing ? footing.heading : Math.atan2(dx, dy);
    const fx = Math.sin(yaw);
    const fy = Math.cos(yaw);
    const feet = footing?.feet ?? UNSEEN_FEET;
    const hoof = footing?.hoof === true;
    const most = MAX_PRINTS_PER_STEP * (hoof ? 2 : 1);
    let made = 0;
    // The latest first, so that a long hop drops the middle, not the end,
    // and keeps the prints nearest the one that made them.
    for (let n = Math.floor(to); n >= Math.floor(from) - 1; n--) {
      // Within a cycle the later footfall first.
      for (let i = feet.length - 1; i >= 0; i--) {
        const foot = feet[i]!;
        const beat = n + foot.lands;
        if (beat <= from || beat > to) continue;
        if (made++ >= most) return;
        // Where the body was as the foot came down, between the two frames.
        const back = 1 - (beat - from) / (to - from);
        stamp(
          x - dx * back + fx * foot.ahead + fy * foot.left,
          y - dy * back + fy * foot.ahead - fx * foot.left,
          yaw,
          foot.left > 0,
          hoof,
        );
      }
    }
  }

  /** Move a unit without marking, so strides start from here. */
  shadow(id: number, x: number, y: number): void {
    const t = this.#trackers.get(id);
    if (t) {
      t.x = x;
      t.y = y;
      t.stood = true;
      t.epoch = this.#epoch;
    } else {
      this.#trackers.set(id, {
        x,
        y,
        phase: 0,
        drawn: false,
        cycle: GUESS_CYCLE,
        stood: true,
        epoch: this.#epoch,
      });
    }
  }

  /** Forget every unit the pass since `begin` did not feed. */
  sweep(): void {
    for (const [id, t] of this.#trackers) {
      if (t.epoch !== this.#epoch) this.#trackers.delete(id);
    }
  }
}

/** Texels of the picture: a sandal in the left half, a hoof in the right. */
const TEX_W = 64;
const TEX_H = 64;

/**
 * The prints' picture, a dent's shape rather than its colour: red is its
 * height (0.5 the ground's own, less in the hollow, more on the earth pushed
 * up round it), green and blue its slope across and along, for the light.
 * The left half is a left straw sandal, toe at the top (v = 0), which the
 * quad lays toward the march: the foot's heel and ball press deepest, the
 * straw's weave ribs the sole, and the toes, which a waraji leaves bare,
 * press in past its front. The right half is a horse's straw shoe, deeper
 * at the toe. Made in code, so it needs no canvas.
 */
export function printTexture(): THREE.DataTexture {
  const half = TEX_W / 2;
  const height = new Float32Array(TEX_W * TEX_H);
  /** How far inside a rounded box, in texels: more than 0 inside. */
  const box = (
    x: number,
    y: number,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    round: number,
  ): number => {
    const qx = Math.abs(x - cx) - (rx - round);
    const qy = Math.abs(y - cy) - (ry - round);
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
    return round - outside - Math.min(Math.max(qx, qy), 0);
  };
  const pad = (x: number, y: number, cx: number, cy: number, r: number) =>
    Math.max(0, 1 - Math.hypot(x - cx, y - cy) / r) ** 1.5;
  for (let y = 0; y < TEX_H; y++) {
    for (let x = 0; x < TEX_W; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      let h: number;
      if (x < half) {
        // A left sandal: its inner edge (the big toe's, at -x in the
        // quad's own space, which is the left foot's right) straighter.
        const waist = 1 - 0.12 * Math.exp(-(((py - 38) / 9) ** 2));
        const inner = px < 16 ? 0.97 : 1;
        const sole = box(px, py, 16, 34, 9.6 * waist * inner, 24, 8.5);
        const inside = smoothstep(-0.5, 2.2, sole);
        const weave = 0.08 * Math.sin(py * 1.9) * smoothstep(1, 3, sole);
        const heel = pad(px, py, 16, 50, 7.5);
        const ball = pad(px, py, 14.5, 22, 8);
        // Toes past the front of the sole: the big one at the inner edge.
        let toes = pad(px, py, 12, 8.6, 3.4) * 0.8;
        toes += pad(px, py, 16.6, 8.2, 2.4) * 0.6;
        toes += pad(px, py, 19.8, 9.2, 2.2) * 0.5;
        toes += pad(px, py, 22.4, 11, 2) * 0.4;
        const dent = inside * (0.5 + weave + heel * 0.35 + ball * 0.25);
        // Earth pushed up round the sole, most where the toes push off.
        const lip =
          smoothstep(-4.5, -0.5, sole) *
          (1 - inside) *
          (0.16 + 0.14 * smoothstep(30, 10, py));
        h = lip - Math.max(dent, toes * 0.55);
      } else {
        // A horse's straw shoe, round with a flat heel, deepest at the toe.
        const hx = px - half;
        const shoe = box(hx, py, 16, 33, 13, 12, 9.5);
        const inside = smoothstep(-0.5, 2.5, shoe);
        const toe = smoothstep(44, 22, py);
        const weave =
          0.08 * Math.sin(hx * 1.7 + py * 0.6) * smoothstep(1, 3, shoe);
        const dent = inside * (0.55 + toe * 0.35 + weave);
        const lip =
          smoothstep(-5, -0.5, shoe) *
          (1 - inside) *
          (0.15 + 0.15 * smoothstep(30, 18, py));
        h = lip - dent;
      }
      height[y * TEX_W + x] = h;
    }
  }
  const data = new Uint8Array(TEX_W * TEX_H * 4);
  const hAt = (x: number, y: number): number => {
    // Each half is its own picture: its edges are the ground's level.
    const left = x < half;
    const cx = Math.min(
      left ? half - 1 : TEX_W - 1,
      Math.max(left ? 0 : half, x),
    );
    const cy = Math.min(TEX_H - 1, Math.max(0, y));
    return height[cy * TEX_W + cx]!;
  };
  for (let y = 0; y < TEX_H; y++) {
    for (let x = 0; x < TEX_W; x++) {
      const at = (y * TEX_W + x) * 4;
      // The slope in units of the dent's depth per texel: across (+x) and
      // along toward the toe (-y, which the quad turns forward).
      const sx = (hAt(x + 1, y) - hAt(x - 1, y)) / 2;
      const sz = (hAt(x, y - 1) - hAt(x, y + 1)) / 2;
      const byte = (v: number): number =>
        Math.round(Math.min(1, Math.max(0, v)) * 255);
      data[at] = byte(0.5 + hAt(x, y) * 0.5);
      data[at + 1] = byte(0.5 + sx * 1.5);
      data[at + 2] = byte(0.5 + sz * 1.5);
      data[at + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, TEX_W, TEX_H);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const VERTEX = /* glsl */ `
attribute vec4 aPrint;
uniform float uNow;
uniform float uSnowClock;
uniform float uSnow;
uniform float uWet;
uniform vec3 uSun;
varying vec2 vUv;
varying vec2 vAt;
varying vec3 vSun;
/* x: how strongly it shows, y: snow, z: earth, w: mud. */
varying vec4 vLook;
void main() {
  vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vAt = world.xz;
  float hoof = step(1.5, aPrint.z);
  float earth = aPrint.z - hoof * 2.0;
  vUv = vec2(uv.x * 0.5 + hoof * 0.5, uv.y);
  // The sun as the print's own picture sees it: across, up, and toward its
  // toe. A right foot is the left mirrored, its across turned about with it.
  vec3 across = normalize(instanceMatrix[0].xyz);
  vec3 up = normalize(instanceMatrix[1].xyz);
  vec3 along = normalize(instanceMatrix[2].xyz);
  vSun = vec3(dot(uSun, across), dot(uSun, up), dot(uSun, along));
  float snow = smoothstep(0.25, 0.6, uSnow);
  float mud = earth * smoothstep(0.1, 0.6, uWet);
  float life = mix(mix(${LIFE_GRASS.toFixed(1)}, ${LIFE_EARTH.toFixed(1)}, earth), ${LIFE_MUD.toFixed(1)}, mud);
  life = mix(life, ${LIFE_SNOW.toFixed(1)}, snow);
  float age = (uNow - aPrint.x) / life;
  // Full for the first third of its life, then a straight fade; in snow,
  // filled in as much as has fallen since.
  float fade = clamp(1.5 - age * 1.5, 0.0, 1.0);
  fade *= 1.0 - smoothstep(0.0, 1.0, (uSnowClock - aPrint.y) / ${SNOW_FILL_S.toFixed(1)}) * snow;
  vLook = vec4(aPrint.w * fade, snow, earth, mud);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uPrint;
uniform sampler2D uFogMap;
uniform float uFogSize;
uniform float uFogOn;
varying vec2 vUv;
varying vec2 vAt;
varying vec3 vSun;
varying vec4 vLook;
void main() {
  vec3 t = texture2D(uPrint, vUv).rgb;
  float h = t.r * 2.0 - 1.0;
  float dent = max(-h, 0.0);
  float snow = vLook.y;
  float earth = vLook.z;
  float mud = vLook.w;
  // How deep it is pressed: a whisper in turf, plain in earth, deep in mud
  // and snow; and so how steep its walls are to the light.
  float deep = mix(mix(0.6, 0.9, earth), 1.25, mud);
  deep = mix(deep, 1.6, snow);
  vec2 slope = (t.gb * 2.0 - 1.0) * 2.4 * deep;
  vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
  float lit = clamp(dot(n, vSun) / max(vSun.y, 0.2), 0.0, 1.8);
  // The light on its walls, darker in its hollow, and the colour of each
  // ground: turf bent and paler, earth darker, mud darker and wetter, snow
  // shaded blue.
  vec3 shade = vec3(mix(1.0, min(lit, 1.25), 0.55 + 0.25 * earth));
  shade *= 1.0 - dent * mix(0.4 * earth, 0.6, mud);
  // In turf the blades are pressed apart and the earth under them shows:
  // darker and browner than the grass, which is flecked dark already.
  shade *= mix(vec3(1.0), vec3(0.5, 0.41, 0.28), smoothstep(0.0, 0.4, dent) * (1.0 - earth));
  // In snow its floor lies in blue shade, the wall toward the sun darker
  // still, and the far rim only just catches the light.
  vec3 hollow = mix(vec3(1.0), vec3(0.62, 0.73, 0.95), smoothstep(0.0, 0.45, dent) * 0.85);
  shade = mix(shade, hollow * mix(1.0, min(lit, 1.06), 0.75), snow);
  float show = vLook.x;
  if (uFogOn > 0.5) show *= smoothstep(0.5, 1.0, texture2D(uFogMap, vAt / uFogSize).r);
  // Laid over the ground by multiplying it twice over: 0.5 is no change.
  gl_FragColor = vec4(mix(vec3(0.5), shade * 0.5, show), 1.0);
}
`;

const dummy = new THREE.Object3D();
const slope = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const normal = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);

/** The weather the prints are pressed in, which matchView.ts sets each
 * frame: snow lying and falling, and how wet the ground is, 0..1. */
export interface PrintWeather {
  snow: number;
  snowfall: number;
  wet: number;
}

export class Footprints {
  readonly mesh: THREE.InstancedMesh;
  #map: MapView;
  #fog: Fog;
  #planner = new FootprintPlanner();
  /** Per slot: its birth, the fallen-snow clock then, the ground it is in
   * (earth 0..1, plus 2 for a hoof) and how strongly it shows. */
  #print: THREE.InstancedBufferAttribute;
  /** Where each slot's print lies, for dropping it under a new building. */
  #printX = new Float32Array(CAPACITY);
  #printZ = new Float32Array(CAPACITY);
  #uNow = {value: 0};
  #uSnowClock = {value: 0};
  #uSnow = {value: 0};
  #uWet = {value: 0};
  #snowfall = 0;
  #cursor = 0;
  /** High-water mark of touched slots: what the mesh draws. */
  #high = 0;
  #lastMs = 0;
  #now = 0;
  #stale = false;
  #stamped = false;
  /** The current unit's prints obey the fog (it is someone else's). */
  #foreign = false;
  /** And what they raise, if anything. */
  #kick: KickFn | null = null;

  constructor(map: MapView, fog: Fog) {
    this.#map = map;
    this.#fog = fog;
    const geometry = new THREE.PlaneGeometry(SANDAL_W, SANDAL_L);
    geometry.rotateX(-Math.PI / 2);
    this.#print = new THREE.InstancedBufferAttribute(
      new Float32Array(CAPACITY * 4),
      4,
    );
    this.#print.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < CAPACITY; i++) this.#print.setX(i, FAR_PAST);
    geometry.setAttribute('aPrint', this.#print);

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uPrint: {value: printTexture()},
        uNow: this.#uNow,
        uSnowClock: this.#uSnowClock,
        uSnow: this.#uSnow,
        uWet: this.#uWet,
        uSun: {value: SUN},
        ...fog.uniforms,
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      // A right foot's print is the left's mirrored, which turns its face
      // about: drawn from one side only, no right foot left a print.
      side: THREE.DoubleSide,
      // The ground twice over, times the print: 0.5 leaves it as it was.
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      // A skin on the ground: tested against the world, never written.
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.mesh = new THREE.InstancedMesh(geometry, material, CAPACITY);
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // The bounds describe the geometry at the origin, not the instances.
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  /** The weather the next prints are pressed in, and the old ones fill. */
  setWeather({snow, snowfall, wet}: PrintWeather): void {
    this.#uSnow.value = snow;
    this.#snowfall = snowfall;
    this.#uWet.value = wet;
  }

  /** Start a frame: advance the fade clock. */
  begin(nowMs: number): void {
    const raw = this.#lastMs > 0 ? (nowMs - this.#lastMs) / 1000 : 0;
    this.#lastMs = nowMs;
    // The clamp smooths hitches and holds prints across a hidden stretch.
    const dt = Math.min(raw, 0.1);
    this.#now += dt;
    this.#uNow.value = this.#now;
    this.#uSnowClock.value += dt * this.#snowfall;
    if (raw > STALE_GAP_S) this.#stale = true;
    this.#stamped = false;
    this.#planner.begin();
  }

  /** A unit walking at (x, z) this frame; `own` if it is the viewer's, and
   * how its feet were drawn, if they were. `kick` hears of each footfall on
   * open ground the viewer sees, whether or not that takes a print: a dry
   * trail takes none, and is dustiest. */
  walk(
    id: number,
    x: number,
    z: number,
    own: boolean,
    footing: Footing | null = null,
    kick: KickFn | null = null,
  ): void {
    if (this.#stale) {
      this.#planner.shadow(id, x, z);
      return;
    }
    this.#foreign = !own;
    this.#kick = kick;
    this.#planner.advance(id, x, z, footing, this.#stamp);
  }

  /** A unit that is not walking: it leaves nothing and its stride resets. */
  stand(id: number, x: number, z: number): void {
    this.#planner.shadow(id, x, z);
  }

  /** End the frame; send what was stamped. */
  end(): void {
    this.#planner.sweep();
    this.#stale = false;
    if (this.#stamped) {
      this.mesh.count = this.#high;
      this.mesh.instanceMatrix.needsUpdate = true;
      this.#print.needsUpdate = true;
    }
  }

  /** Drop the prints on tiles that changed (all of them when null) and now
   * hold a building or water. */
  refresh(tiles: readonly number[] | null): void {
    if (this.#high === 0) return;
    const size = this.#map.size;
    let swept: Set<number> | null = null;
    if (tiles) {
      if (tiles.length === 0) return;
      swept = new Set();
      for (const t of tiles) {
        const tx = tileX(t, size);
        const ty = tileY(t, size);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = tx + dx;
            const ny = ty + dy;
            if (nx >= 0 && ny >= 0 && nx < size && ny < size) {
              swept.add(tileIdx(nx, ny, size));
            }
          }
        }
      }
    }
    let culled = false;
    for (let slot = 0; slot < this.#high; slot++) {
      if (this.#now - this.#print.getX(slot) >= PRINT_LIFE_S) continue;
      const x = this.#printX[slot]!;
      const z = this.#printZ[slot]!;
      if (swept && !swept.has(tileIdx(Math.floor(x), Math.floor(z), size)))
        continue;
      if (!this.#bare(x, z)) continue;
      this.#print.setX(slot, FAR_PAST);
      this.#print.addUpdateRange(slot * 4, 1);
      culled = true;
    }
    if (culled) this.#print.needsUpdate = true;
  }

  /** Is this ground one that takes no print? */
  #bare(x: number, z: number): boolean {
    const map = this.#map;
    const idx = tileIdx(Math.floor(x), Math.floor(z), map.size);
    return (
      map.terrain[idx] === Terrain.water ||
      map.buildingAt[idx]! >= 0 ||
      heightAt(map, x, z) < WATER_SURFACE + 0.02
    );
  }

  #stamp: StampFn = (px, pz, yaw, left, hoof) => {
    const map = this.#map;
    const {size} = map;
    if (px < 0 || pz < 0 || px >= size || pz >= size) return;
    if (this.#bare(px, pz)) return;
    // A stranger's footfall may land past where the fog test passed.
    if (this.#foreign && !this.#fog.canSee(px, pz)) return;
    // A trail's packed earth takes no print, so they thin out into it; but
    // trodden snow and mud take them, if not every one.
    const onTrail = smoothstep(0.05, 0.45, ribbonCover(map, px, pz));
    // Earth, by how bare the ground is: a trail, a patch the meadow wore
    // through, a hillside or a mountain.
    const idx = tileIdx(Math.floor(px), Math.floor(pz), size);
    const earth = Math.max(
      onTrail,
      TERRAIN_BARE[map.terrain[idx]!] ?? 0,
      smoothstep(0.3, 0.7, soilShare(map, px, pz)),
    );
    const h = heightAt(map, px, pz);
    this.#kick?.(px, h, pz, yaw, earth);
    const soft = Math.max(
      smoothstep(0.25, 0.6, this.#uSnow.value),
      smoothstep(0.1, 0.6, this.#uWet.value),
    );
    const strength = 1 - onTrail * (1 - soft);
    if (strength < 0.04) return;
    if (
      onTrail > 0.5 &&
      hash2(Math.floor(px * 97), Math.floor(pz * 89)) > ON_TRAIL_KEEP
    )
      return;
    const slot = this.#cursor;
    this.#cursor = (this.#cursor + 1) % CAPACITY;
    if (slot >= this.#high) this.#high = slot + 1;
    this.#printX[slot] = px;
    this.#printZ[slot] = pz;

    // Lie in the ground's plane: its slope from the heights round the foot.
    const e = 0.08;
    normal
      .set(
        heightAt(map, px - e, pz) - heightAt(map, px + e, pz),
        2 * e,
        heightAt(map, px, pz - e) - heightAt(map, px, pz + e),
      )
      .normalize();
    slope.setFromUnitVectors(UP, normal);
    // The way the foot points, a hair off, and its size, keyed to the slot,
    // so that a column reads as many feet rather than a stencilled line.
    const splay = hoof ? 0 : (hash2(slot, 611) - 0.5) * 0.1;
    turn.setFromAxisAngle(AXIS_Y, yaw + splay);
    dummy.position.set(px, h + LIFT, pz);
    dummy.quaternion.copy(slope).multiply(turn);
    const s = 0.9 + hash2(slot, 613) * 0.2;
    // The picture is a left sandal: a right one is it mirrored.
    if (hoof)
      dummy.scale.set((s * HOOF_W) / SANDAL_W, 1, (s * HOOF_L) / SANDAL_L);
    else dummy.scale.set(left ? s : -s, 1, s);
    dummy.updateMatrix();
    this.mesh.setMatrixAt(slot, dummy.matrix);
    this.mesh.instanceMatrix.addUpdateRange(slot * 16, 16);
    this.#print.setXYZW(
      slot,
      this.#now,
      this.#uSnowClock.value,
      earth + (hoof ? 2 : 0),
      strength,
    );
    this.#print.addUpdateRange(slot * 4, 4);
    this.#stamped = true;
  };

  dispose(): void {
    this.mesh.geometry.dispose();
    const material = this.mesh.material as THREE.ShaderMaterial;
    (material.uniforms['uPrint']!.value as THREE.Texture).dispose();
    material.dispose();
    this.mesh.dispose();
  }
}
