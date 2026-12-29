/**
 * Fog of war as drawn. What a seat can see is the sim's rule
 * (sim/visibility.ts), asked here about the units and buildings the view has
 * been given. The result is one texel a tile, which every lit material looks
 * up by its position on the map: black where nothing has ever been seen,
 * dimmed where it has.
 */
import * as THREE from 'three';
import type {BuildingSnap} from '../protocol/messages.ts';
import {auxByte, type SlotCopy} from '../protocol/sabLayout.ts';
import {tileIdx} from '../shared/grid.ts';
import {footprintOf} from '../sim/footprint.ts';
import type {
  BuildingTypeId,
  EntityId,
  Owner,
  UnitTypeId,
} from '../sim/ids/types.ts';
import * as UnitAction from '../sim/ids/unitActionEnum.ts';
import {SeatVision} from '../sim/visibility.ts';
import type {World} from '../sim/world.ts';
import {
  occluded,
  occlusionUniforms,
  type OcclusionUniforms,
} from './ambientOcclusion.ts';
import {CLOUD_GLSL, cloudShaded, cloudUniforms} from './cloudShade.ts';
import {SCREEN_GRADE_APPLY, SCREEN_GRADE_HEAD} from './screenGrade.ts';
import {softShadows} from './shadowEdges.ts';
import {SHAFT_GLSL, shaftUniforms} from './sunShafts.ts';
import type {ViewFog} from './viewApi.ts';

/** Texel values. */
const DARK = 0;
const REMEMBERED = 128;
const SEEN = 255;

/** As much of a building as the fog asks after. */
interface Standing {
  owner: Owner;
  type: BuildingTypeId;
  x: number;
  y: number;
}

export class Fog {
  readonly #size: number;
  /** The seat seen as. */
  #viewer: Owner;
  #vision: SeatVision;
  readonly #texture: THREE.DataTexture;
  #open = false;
  /** Rises each time the grids are worked out again. */
  #revision = 0;
  readonly #texels: Uint8Array;
  readonly #raw: Uint8Array;
  /** Shared by every material the fog is applied to. */
  readonly uniforms: {
    uFogMap: THREE.IUniform<THREE.DataTexture>;
    uFogSize: THREE.IUniform<number>;
    uFogOn: THREE.IUniform<number>;
    /** 1 while the water's reflection is drawn (reflection.ts): what is out
     * of sight is not dimmed then, for the water's own fog dims it. */
    uFogMirror: THREE.IUniform<number>;
    /** How much of the grade's warm light is left: 1 in the year, less in
     * midwinter, so that snow stays white (seasonLook.ts, `winterLight`). */
    uGradeWarm: THREE.IUniform<number>;
    /** The drawing buffer's size in pixels, for the vignette; none while it
     * is 0 (the asset pages, which never set it). */
    uViewPixels: THREE.IUniform<THREE.Vector2>;
    /** 1 where the match's grade across the screen is drawn
     * (screenGrade.ts): a match, a replay and the editor, not the menu's
     * village, which has an evening of its own. */
    uScreenGrade: THREE.IUniform<number>;
    /** How near the sun the nearest thing stands (shadowEdges.ts); null
     * leaves every shadow's edge sharp (the asset pages). */
    uSunDepth: THREE.IUniform<THREE.Texture | null>;
  } & OcclusionUniforms;

  constructor(size: number, viewer: Owner, explored?: Uint8Array) {
    this.#size = size;
    this.#viewer = viewer;
    this.#vision = new SeatVision(size);
    if (explored) this.#vision.explored.set(explored);
    this.#texels = new Uint8Array(size * size);
    this.#raw = new Uint8Array(size * size);
    this.#texture = new THREE.DataTexture(
      this.#texels,
      size,
      size,
      THREE.RedFormat,
      THREE.UnsignedByteType,
    );
    this.#texture.magFilter = THREE.LinearFilter;
    this.#texture.minFilter = THREE.LinearFilter;
    this.#texture.unpackAlignment = 1;
    this.#texture.needsUpdate = true;
    this.uniforms = {
      uFogMap: {value: this.#texture},
      uFogSize: {value: size},
      uFogOn: {value: 0},
      uFogMirror: {value: 0},
      uGradeWarm: {value: 1},
      uViewPixels: {value: new THREE.Vector2(0, 0)},
      uScreenGrade: {value: 0},
      ...occlusionUniforms(),
      uSunDepth: {value: null},
    };
  }

  /** Whether fog is being drawn: not until units have been published, so a
   * screen with no sim behind it (the editor) shows everything. */
  get on(): boolean {
    return this.uniforms.uFogOn.value === 1;
  }

  /** Explored ground a resync brought along. */
  remember(explored: Uint8Array): void {
    const mine = this.#vision.explored;
    for (let i = 0; i < mine.length; i++) {
      if (explored[i]) mine[i] = 1;
    }
    this.#revision++;
  }

  /** Draw no fog, as for a seat that may see everything, or draw it again
   * from the next `update`. True if that is a change. */
  setOpen(open: boolean): boolean {
    if (this.#open === open) return false;
    this.#open = open;
    if (open) this.uniforms.uFogOn.value = 0;
    this.#revision++;
    return true;
  }

  /** See as another seat from the next `update`. It starts knowing nothing:
   * whoever holds that seat's memory says what it has explored (`remember`). */
  watch(viewer: Owner): void {
    this.#viewer = viewer;
    this.#vision = new SeatVision(this.#size);
  }

  /** Recompute from the newest units and the buildings. */
  update(units: SlotCopy, buildings: Iterable<BuildingSnap>): void {
    // An open fog has nothing to keep up with.
    if (units.publishSeq <= 0 || this.#open) return;
    this.#vision.recompute(
      sightOf(this.#viewer, units, buildings),
      this.#viewer,
    );
    const {visible, explored} = this.#vision;
    const raw = this.#raw;
    for (let i = 0; i < raw.length; i++) {
      raw[i] = visible[i] ? SEEN : explored[i] ? REMEMBERED : DARK;
    }
    soften(raw, this.#texels, this.#size);
    this.#texture.needsUpdate = true;
    this.uniforms.uFogOn.value = 1;
    this.#revision++;
  }

  /** The grids the fog is drawn by, for the minimap and a solo save; null
   * while none is drawn. */
  grids(): ViewFog | null {
    if (!this.on) return null;
    const {visible, explored} = this.#vision;
    return {visible, explored, revision: this.#revision};
  }

  canSee(x: number, y: number): boolean {
    return !this.on || this.#vision.canSee(x, y);
  }

  hasSeen(x: number, y: number): boolean {
    return !this.on || this.#vision.hasExplored(x, y);
  }

  /** Whether the seat sees a building now: its own, or one with any of its
   * ground in sight. What lies about a rival's shows only then. */
  sees(b: Standing): boolean {
    return this.#covers(b, this.#vision.visible);
  }

  #covers(b: Standing, lit: Uint8Array): boolean {
    return !this.on || b.owner === this.#viewer || covers(b, lit, this.#size);
  }

  dispose(): void {
    this.#texture.dispose();
  }
}

/** Whether any of a building's ground is lit. */
function covers(b: Standing, lit: Uint8Array, size: number): boolean {
  const {x, y, side} = footprintOf(b);
  // Held to the grid's columns: past a row's end lies the start of the
  // next. A row off the grid reads as unlit by itself.
  const x0 = Math.max(x, 0);
  const x1 = Math.min(x + side, size);
  for (let ty = y; ty < y + side; ty++) {
    for (let tx = x0; tx < x1; tx++) {
      if (lit[tileIdx(tx, ty, size)]) return true;
    }
  }
  return false;
}

/** The part of a World that SeatVision reads, made from what the view has:
 * the viewer's living units and its buildings. */
function sightOf(
  viewer: Owner,
  units: SlotCopy,
  buildings: Iterable<BuildingSnap>,
): World {
  const mine: {
    owner: Owner;
    kind: UnitTypeId;
    x: number;
    y: number;
    deadTick: number;
  }[] = [];
  for (let i = 0; i < units.count; i++) {
    if (auxByte(units, i, 'owner') !== viewer) continue;
    if (auxByte(units, i, 'action') === UnitAction.dead) continue;
    mine.push({
      owner: viewer,
      kind: auxByte(units, i, 'kind') as UnitTypeId,
      x: units.xs[i]!,
      y: units.ys[i]!,
      deadTick: -1,
    });
  }
  const own = new Map<EntityId, BuildingSnap & {dead: boolean}>();
  for (const b of buildings) {
    if (b.owner === viewer) own.set(b.id, {...b, dead: false});
  }
  return {
    units: new Map(mine.map((u, i) => [i, u])),
    buildings: own,
  } as unknown as World;
}

/** A 3×3 blur, so that the frontier is a soft edge and not a staircase. */
function soften(from: Uint8Array, to: Uint8Array, size: number): void {
  for (let y = 0; y < size; y++) {
    const up = y > 0 ? -size : 0;
    const down = y < size - 1 ? size : 0;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const l = x > 0 ? -1 : 0;
      const r = x < size - 1 ? 1 : 0;
      to[i] =
        (4 * from[i]! +
          2 * (from[i + l]! + from[i + r]! + from[i + up]! + from[i + down]!) +
          from[i + up + l]! +
          from[i + up + r]! +
          from[i + down + l]! +
          from[i + down + r]!) >>
        4;
    }
  }
}

/**
 * Make a material dim by the fog. Works on any lit or basic material,
 * instanced or not, including one that already patches its shader (the
 * walkers' bone skinning), whose patch it runs first. It also makes the
 * material read its shadows as the match view does (shadowEdges.ts):
 * everything there that a shadow falls on comes through here. And it dims
 * the sun under the clouds (cloudShade.ts), and the sky's light where the scene
 * closes in on itself (ambientOcclusion.ts), and lays the shafts of light
 * between the clouds over it all (sunShafts.ts). `over` is GLSL laid over the
 * graded colour, before the fog: the water's reflection, which is a graded
 * picture already.
 */
export function fogged<M extends THREE.Material>(
  material: M,
  fog: Fog,
  over = '',
): M {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, fog.uniforms, cloudUniforms, shaftUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFogAt;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 fogPoint = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  fogPoint = instanceMatrix * fogPoint;
#endif
  vFogAt = (modelMatrix * fogPoint).xyz;
}`,
      );
    shader.fragmentShader = cloudShaded(
      occluded(softShadows(shader.fragmentShader)),
      'sunFoot(vFogAt)',
    )
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFogAt;
uniform sampler2D uFogMap;
uniform float uFogSize;
uniform float uFogOn;
uniform float uFogMirror;
uniform float uGradeWarm;
${CLOUD_GLSL}
${SHAFT_GLSL}
${SCREEN_GRADE_HEAD}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
// Not in the water's reflection: the water lies under the shafts itself.
if (uFogMirror < 0.5) gl_FragColor.rgb += sunShafts(vFogAt);`,
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
{
  // The grade, in the picture's own colours: the shade goes cool and deep,
  // the light warm, a touch more colour and a gentle S in the contrast;
  // then the greens deepened, the darkest shade warmed and a vignette
  // (Battle Realms' painted look).
  vec3 c = gl_FragColor.rgb;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 1.07);
  c *= mix(vec3(0.88, 0.97, 1.03), mix(vec3(1.0), vec3(1.05, 1.0, 0.92), uGradeWarm), smoothstep(0.08, 0.7, l));
  // Softer in winter's light: the snow's shade stays open.
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.3 * mix(0.55, 1.0, uGradeWarm));
  // Grass and leaves (green above both red and blue, so not roofs, cloth or
  // skin) from yellow-green toward a deep, cool green.
  float green = smoothstep(0.0, 0.12, c.g - max(c.r * 0.92, c.b)) * smoothstep(0.02, 0.2, c.g - c.b);
  c.r *= 1.0 - 0.16 * green;
  c *= 1.0 - 0.07 * green;
  // The darkest shade lifted a little and warm, as in a painting: deep
  // umber, not black.
  c = mix(vec3(0.05, 0.035, 0.02) * uGradeWarm + c * 0.94, c, smoothstep(0.0, 0.3, l));
  // A soft, warm vignette that holds the eye in the middle; gone in winter,
  // so that snow stays white to the corners.
  vec2 v = gl_FragCoord.xy / max(uViewPixels, vec2(1.0)) - 0.5;
  float edge = smoothstep(0.45, 1.0, length(v * vec2(1.0, 0.8)) * 1.3) * step(1.0, uViewPixels.x);
  c *= mix(vec3(1.0), vec3(0.8, 0.75, 0.7), edge * uGradeWarm);
  gl_FragColor.rgb = clamp(c, 0.0, 1.0);
}
${over}
if (uFogOn > 0.5) {
  float seen = texture2D(uFogMap, vFogAt.xz / uFogSize).r;
  float known = smoothstep(0.0, 0.5, seen);
  float lit = smoothstep(0.5, 1.0, seen);
  float grey = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));
  vec3 dim = mix(gl_FragColor.rgb, vec3(grey), 0.45) * 0.52;
  dim = mix(dim, gl_FragColor.rgb, uFogMirror);
  vec3 dark = vec3(0.035, 0.045, 0.055);
  gl_FragColor.rgb = mix(mix(dark, dim, known), gl_FragColor.rgb, lit);
}
${SCREEN_GRADE_APPLY}`,
      );
  };
  material.customProgramCacheKey = () =>
    `${key()}|fogged|one-read|cloud|shafts`;
  return material;
}
