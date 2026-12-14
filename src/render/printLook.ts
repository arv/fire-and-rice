/**
 * The menu's village as an Edo woodblock print (`?look=print`), made the way
 * Breath of the Wild makes 3D look painted: from the materials and the scene,
 * not from a pass over the finished frame.
 *
 *  - Every lit material takes its light in three flat steps (indigo shade,
 *    straw mid, warm lit) instead of smoothly, and its colours are pulled to
 *    earthy print inks.
 *  - Foliage and grass lose their per-leaf shading: each is a mass of two flat
 *    tones.
 *  - Buildings, goods and people get a thin ink line, as an inverted hull of
 *    their own mesh pushed out a screen-constant width along welded normals.
 *    Trees, grass and the ground get none.
 *  - The sky is a painted bokashi gradient with flat hard-edged clouds and two
 *    ridges of hills, drawn as one quad behind the scene.
 *  - A last quad multiplies in washi fibre and a little edge wear: paper, not
 *    a redrawing of the picture.
 *
 * The view's own materials are patched in place, after whatever they were
 * taught before, and only when a view is made with `look: 'print'`: with it
 * off none of this runs and no shader differs.
 */
import * as THREE from 'three';
import {
  SCREEN_GRADE_APPLY,
  SCREEN_GRADE_HEAD,
  type ScreenGradeUniforms,
} from './screenGrade.ts';

/** Print inks, in sRGB. */
const INK = {
  /** Where the ground ends, and what the far air is. */
  haze: 0xa59aa4,
  ridgeFar: 0x56649a,
  ridgeMid: 0x5d69a0,
  ridgeNear: 0x7a7fa6,
  skyTop: 0x1f3a66,
  skyUpper: 0x3d5f91,
  skyMauve: 0xa08a9c,
  skyOrange: 0xe0894f,
  skyHorizon: 0xf0b070,
  cloudLit: 0xf1dcb4,
  cloudUnder: 0xd99a83,
  line: 0x16162a,
};

/** The same print by day, as a match is played in: a pale morning sky, and
 * the far air a warm paper white that the ground fades into. */
const DAYLIGHT = {
  haze: 0xd9ccb8,
  ridgeFar: 0x8a9ac0,
  ridgeMid: 0x9aa7c6,
  ridgeNear: 0xb9bfd0,
  skyTop: 0x3c6aa6,
  skyUpper: 0x6c98c6,
  skyMauve: 0xb8c8d8,
  skyOrange: 0xeadcc4,
  skyHorizon: 0xefe0c6,
  cloudLit: 0xfaf2e2,
  cloudUnder: 0xe4c4b0,
};

/** How far up the sky's colours run by day, as the sine of the elevation. */
const SKY_SPAN = 0.5;
/** The camera distance, in tiles, within which a crowd gets its lines. */
const CROWD_RANGE = 12;

export type PrintMode = 'menu' | 'game';

export const PRINT_SKY = INK.skyHorizon;
export const PRINT_HAZE = INK.haze;
export const PRINT_DAY_SKY = DAYLIGHT.skyHorizon;
export const PRINT_DAY_HAZE = DAYLIGHT.haze;

const linear = (hex: number): THREE.Color => new THREE.Color(hex);

/** The numbers the look is tuned by: shared by every patched shader, and on
 * the dev server reachable as `window.__print` to try values live. */
function makeUniforms(mode: PrintMode) {
  const game = mode === 'game';
  return {
    /** Where the light's steps fall, in units of the lamp-lit albedo. */
    uPrintBands: {
      value: game ? new THREE.Vector2(0.48, 1.12) : new THREE.Vector2(0.3, 0.7),
    },
    /** The light a flat, lit surface gets, so that the steps fall in the
     * same places in any season and weather (a match's light moves; the
     * menu's does not). */
    uPrintRef: {value: 1},
    uPrintShade: {
      value: game
        ? new THREE.Color(0.72, 0.78, 1.1)
        : new THREE.Color(0.5, 0.56, 0.9),
    },
    uPrintMid: {
      value: game
        ? new THREE.Color(2.0, 1.85, 1.4)
        : new THREE.Color(1.5, 1.25, 0.82),
    },
    uPrintLit: {
      value: game
        ? new THREE.Color(2.2, 1.95, 1.45)
        : new THREE.Color(1.15, 0.9, 0.62),
    },
    uPrintSat: {value: game ? 0.92 : 0.8},
    /** Foliage's two flat lights, and where one turns to the other. */
    uLeafTones: {value: new THREE.Vector3(0.034, 0.085, 0.05)},
    /** A crown's three flat masses, shade to light, in linear light. */
    uMassShade: {value: new THREE.Color(0.03, 0.055, 0.12)},
    uMassMid: {value: new THREE.Color(0.06, 0.12, 0.14)},
    uMassLit: {value: new THREE.Color(0.2, 0.27, 0.1)},
    uGrassTones: {value: new THREE.Vector3(0.06, 0.26, 0.14)},
    uGroundTint: {
      value: game
        ? new THREE.Vector3(1.5, 1.25, 0.85)
        : new THREE.Vector3(2.1, 1.65, 0.78),
    },
    /** How far the ground is turned to straw: a match's fields, paths and
     * paddies are told apart by their colours, so only a little. */
    uGroundMix: {value: game ? 0.3 : 0.6},
    /** How far a tuft is turned to straw, and how much of a leaf's own
     * colour is kept (a match has red maples and snow to read). */
    uPrintFloor: {
      value: game
        ? new THREE.Vector3(0.11, 0.115, 0.17)
        : new THREE.Vector3(0.085, 0.08, 0.11),
    },
    uGrassPop: {value: game ? 0.45 : 1},
    uPrintCap: {value: game ? 1 : 0},
    uGroundStroke: {value: game ? 0.25 : 1},
    uLeafOwn: {value: game ? 1 : 0},
    uInkColour: {value: linear(INK.line)},
    /** A line's width in NDC, per axis. */
    uInkWidth: {value: new THREE.Vector2(0.002, 0.002)},
    uInkPixels: {value: game ? 2 : 3},
    /** How much of the haze a line takes: a menu's keep their colour, a
     * match's fade with what they bound. */
    uInkFog: {value: game ? 1 : 0.3},
    /** A crowd's lines, finer than a building's. */
    uInkFine: {value: new THREE.Vector2(0.001, 0.001)},
    /** Where the sky's gradient starts, in NDC down from the middle. */
    uSkyBase: {value: 0.54},
  };
}
type Uniforms = ReturnType<typeof makeUniforms>;

const LUMA = 'vec3(0.2126, 0.7152, 0.0722)';

/** Light in steps, taken after three has added it up: what the surface is
 * lit with, as a multiple of its own colour, is judged and handed back as one
 * of three flat tints. The colour it is lit on is the print's too: foliage
 * and grass take two flat tones of their own hue, and the ground is turned
 * towards straw and cut with the strokes of the block. */
const BAND = /* glsl */ `
#include <lights_fragment_end>
{
  vec3 pl = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
  // Ink is never black: what is darker than this takes the paper's blue.
  vec3 alb = max(diffuseColor.rgb, uPrintFloor);
  if (uPrintCap > 0.5) {
    // By day only what is nearly black is lifted: a dark green stays green.
    float p0 = dot(diffuseColor.rgb, ${LUMA});
    alb = diffuseColor.rgb + uPrintFloor * (1.0 - smoothstep(0.01, 0.07, p0));
  }
  float pa = max(dot(alb, ${LUMA}), 0.04);
  float ps = dot(pl, ${LUMA}) / pa / uPrintRef;
  float pw = fwidth(ps) * 0.7 + 0.012;
  float b1 = smoothstep(uPrintBands.x - pw, uPrintBands.x + pw, ps);
  float b2 = smoothstep(uPrintBands.y - pw, uPrintBands.y + pw, ps);
  vec3 ramp = mix(uPrintShade, uPrintMid, b1);
  ramp = mix(ramp, uPrintLit, b2);
  #if defined( PRINT_LEAF ) || defined( PRINT_GRASS ) || defined( PRINT_ART_LEAF )
  {
    #ifdef PRINT_ART_LEAF
    bool pleaf = artKind > 0.5 && artKind < 1.5;
    #else
    bool pleaf = true;
    #endif
    if ( pleaf ) {
      vec3 phue = alb / pa;
      #ifdef PRINT_GRASS
      vec3 tones = uGrassTones;
      #else
      vec3 tones = uLeafTones;
      #endif
      float pk = smoothstep(tones.z * 0.6, tones.z * 1.4, pa);
      float pt = mix(tones.x, tones.y, pk);
      #ifdef PRINT_GRASS
      // Straw in the light and teal in the shade of the tuft.
      alb = mix(alb, phue * pt * mix(vec3(0.55, 0.9, 1.0), vec3(1.9, 1.3, 0.45), pk), uGrassPop);
      #else
      // A crown is three flat masses by the light on it, each a colour of
      // the block; the card's own darker strokes are kept as brush ticks and
      // its rim is cut darker, a scallop round every cluster. Autumn leaves
      // keep their own red.
      vec3 mass = mix(uMassShade, uMassMid, b1);
      mass = mix(mass, uMassLit, b2);
      float tick = 1.0 - 0.4 * (1.0 - pk);
      float red = smoothstep(1.15, 1.8, phue.r / max(phue.g, 0.01));
      vec3 own = alb;
      alb = mix(mass * tick, mix(phue * pt * 1.6, own, uLeafOwn), red);
      float rim = 1.0 - smoothstep(0.42, 0.78, diffuseColor.a);
      alb *= 1.0 - 0.55 * rim;
      ramp = vec3(1.0);
      // Frost and snow on a crown stay white: they are not a mass of ink.
      float pwhite = smoothstep(0.8, 0.95, min(phue.r, phue.b) / max(phue.g, 0.01)) * smoothstep(0.3, 0.45, pa);
      alb = mix(alb, own, pwhite);
      ramp = mix(ramp, mix(uPrintShade, uPrintMid, b1), pwhite);
      #endif
    }
  }
  #endif
  #ifdef PRINT_GROUND
  {
    float pgm = uGroundMix * (1.0 - clamp(uSnow * 1.5, 0.0, 1.0));
        alb = mix(alb, vec3(pa) * uGroundTint, pgm);
    // The block's strokes: broken diagonal lines, deeper in the shade, and
    // gone where they would be finer than a pixel.
    vec2 hp = vGroundAt;
    float ph = dot(hp, vec2(0.94, 0.34)) * 11.0 + 3.0 * vnoise2(hp * 1.7);
    float stroke = smoothstep(0.55, 0.8, sin(ph)) * smoothstep(0.35, 0.6, vnoise2(hp * vec2(2.0, 9.0)));
    stroke *= 1.0 - smoothstep(0.35, 0.9, fwidth(ph));
    alb = mix(alb, alb * vec3(0.4, 0.55, 0.8), stroke * mix(0.85, 0.5, b1) * uGroundStroke);
  }
  #endif
  if (uPrintCap > 0.5) {
    // A pale surface (snow, a banner's white) is lit to no more than white,
    // and keeps the step between its mid and its light.
    vec3 pcap = vec3(1.0) / max(alb, vec3(0.02));
    ramp = min(ramp, mix(pcap * 0.9, pcap, b2));
  }
  reflectedLight.directDiffuse = alb * ramp;
  #ifdef PRINT_CREASE
  {
    // A cut line along each hard edge of a building, a person, a load.
    float crease = smoothstep(0.45, 0.9, length(fwidth(normal)));
    reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, uInkColour, crease * 0.75);
  }
  #endif
  reflectedLight.indirectDiffuse = vec3( 0.0 );
}`;

/** The ink of the whole print: a little less colour, and the dark kept off
 * black, as a block's ink never is. */
const GRADE = /* glsl */ `
#include <opaque_fragment>
{
  float pg = dot(gl_FragColor.rgb, ${LUMA});
  gl_FragColor.rgb = mix(vec3(pg), gl_FragColor.rgb, uPrintSat);
  gl_FragColor.rgb = max(gl_FragColor.rgb, vec3(0.03, 0.034, 0.07));
}`;

const PRINT_PARS = /* glsl */ `
float vnoise2( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  vec2 q = vec2( 12.9898, 78.233 );
  float a = fract( sin( dot( i, q ) ) * 43758.5453 ), b = fract( sin( dot( i + vec2( 1.0, 0.0 ), q ) ) * 43758.5453 );
  float c = fract( sin( dot( i + vec2( 0.0, 1.0 ), q ) ) * 43758.5453 ), d = fract( sin( dot( i + vec2( 1.0, 1.0 ), q ) ) * 43758.5453 );
  return mix( mix( a, b, f.x ), mix( c, d, f.x ), f.y );
}
uniform vec2 uPrintBands;
uniform vec3 uPrintShade;
uniform vec3 uPrintMid;
uniform vec3 uPrintLit;
uniform float uPrintSat;
uniform vec3 uLeafTones;
uniform vec3 uGroundTint;
uniform float uGroundMix;
uniform float uGrassPop;
uniform float uPrintCap;
uniform float uGroundStroke;
uniform vec3 uPrintFloor;
uniform float uLeafOwn;
uniform float uPrintRef;
uniform vec3 uGrassTones;
uniform vec3 uMassShade;
uniform vec3 uMassMid;
uniform vec3 uMassLit;
uniform vec3 uInkColour;`;

/** What a material is to the look. */
type Kind =
  | 'plain'
  | 'leaf'
  | 'grass'
  | 'ground'
  | 'glow'
  | 'fire'
  | 'smoke'
  | 'skip';

function kindOf(material: THREE.Material, key: string): Kind {
  if (key.includes('fire-glow')) return 'glow';
  const shaded = material as THREE.ShaderMaterial;
  if (shaded.isShaderMaterial && shaded.fragmentShader.includes('uPuff')) {
    return 'smoke';
  }
  if (shaded.isShaderMaterial && shaded.fragmentShader.includes('fireColour')) {
    return 'fire';
  }
  if (!(material as THREE.MeshLambertMaterial).isMeshLambertMaterial) {
    return 'skip';
  }
  // Water keeps its own look, and a ghost or a soft bed is read through.
  if (/-water/.test(key)) return 'skip';
  if (key.includes('meadow-clumps')) return 'grass';
  if (key.includes('painted-ground')) return 'ground';
  if (/painted-leaves|season-leaves/.test(key)) return 'leaf';
  // Ghosts, soft beds and puffs of dust are read through: not banded.
  return material.transparent ? 'skip' : 'plain';
}

/** A material as it was before a print look taught it, and the look that
 * did. The art kit's materials outlive a view: the menu's is handed on to
 * the match, which may be printed with its own uniforms or not at all. */
interface Untaught {
  /** The material's own hooks, if it had any: else its class's are used. */
  onBeforeCompile: PropertyDescriptor | undefined;
  customProgramCacheKey: PropertyDescriptor | undefined;
  by: object;
}
const UNTAUGHT = new WeakMap<THREE.Material, Untaught>();

/** Give a material back as it was, if the look `by` is the one that taught
 * it last. */
function unteach(material: THREE.Material, by: object): void {
  const was = UNTAUGHT.get(material);
  if (!was || was.by !== by) return;
  restore(material, was);
  material.needsUpdate = true;
  UNTAUGHT.delete(material);
}

/** Put a material's own hooks back as they were, the very functions: the
 * default program key is made of the hook's source. */
function restore(material: THREE.Material, was: Untaught): void {
  for (const name of ['onBeforeCompile', 'customProgramCacheKey'] as const) {
    const own = was[name];
    if (own) Object.defineProperty(material, name, own);
    else Reflect.deleteProperty(material, name);
  }
}

/** Teach a material the look `by`, after whatever it was taught before but
 * in place of another print look's lesson. Returns what it was before, for
 * the ink line's twin to be made of. */
function printed(
  material: THREE.Material,
  uniforms: Uniforms,
  creased: boolean,
  by: object,
): {chain: THREE.Material['onBeforeCompile']; key: string; kind: Kind} {
  const was = UNTAUGHT.get(material);
  if (was) restore(material, was);
  const chain = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  const kind = kindOf(material, key);
  if (kind === 'skip') {
    UNTAUGHT.delete(material);
    return {chain, key, kind};
  }
  UNTAUGHT.set(material, {
    onBeforeCompile: Object.getOwnPropertyDescriptor(
      material,
      'onBeforeCompile',
    ),
    customProgramCacheKey: Object.getOwnPropertyDescriptor(
      material,
      'customProgramCacheKey',
    ),
    by,
  });
  material.onBeforeCompile = (shader, renderer) => {
    chain(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    if (kind === 'smoke') {
      // Cream billows with a flat edge and a darker rim, as the print cuts
      // them: one hard step of the puff's own density, two flat tones.
      shader.fragmentShader = shader.fragmentShader.replace(
        'gl_FragColor = vec4( colour, a );',
        `float pe = smoothstep( 0.1, 0.13, a );
  float prim = 1.0 - smoothstep( 0.17, 0.26, a );
  float pup = smoothstep( -0.2, 0.5, n.y + 0.3 * n.x );
  vec3 pc = mix( vec3( 0.46, 0.4, 0.42 ), vec3( 0.92, 0.82, 0.64 ), pup );
  pc = mix( pc, vec3( 0.3, 0.26, 0.32 ), prim * 0.55 );
  gl_FragColor = vec4( pc, pe * clamp( vAlpha * 3.0, 0.0, 0.94 ) );`,
      );
      return;
    }
    if (kind === 'fire') {
      // The hearth's flames, quieter: on the print's flat tones the full
      // fire burns out to white and glares through the smoke.
      shader.fragmentShader = shader.fragmentShader.replace(
        'float strength = 1.0;',
        'float strength = 0.6;',
      );
      return;
    }
    if (kind === 'glow') {
      // A pool of firelight in steps too: a hot heart and a warm ring.
      shader.fragmentShader = shader.fragmentShader.replace(
        'fall *= fall * fall;',
        `fall *= fall * fall;
  fall = 0.5 * smoothstep(0.04, 0.09, fall) + 0.5 * smoothstep(0.42, 0.5, fall);`,
      );
      return;
    }
    const art = shader.fragmentShader.includes('float artKind');
    // A leaf card of the pack's atlas is a kind 1 of its vertices.
    const leaf =
      kind === 'leaf'
        ? '#define PRINT_LEAF'
        : art
          ? '#define PRINT_ART_LEAF'
          : '';
    const flags =
      kind === 'grass'
        ? '#define PRINT_GRASS'
        : kind === 'ground'
          ? '#define PRINT_GROUND'
          : leaf;
    const crease = creased ? '\n#define PRINT_CREASE' : '';
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>${PRINT_PARS}\n${flags}${crease}`,
      )
      .replace('#include <lights_fragment_end>', BAND)
      .replace('#include <opaque_fragment>', GRADE);
  };
  material.customProgramCacheKey = () => `${key}|print`;
  material.needsUpdate = true;
  return {chain, key, kind};
}

/** Each vertex's normal, averaged with every other at the same place, so that
 * a hull pushed along them stays whole at the corners of flat-shaded models.
 * The source geometry is not touched: the rest of its attributes are shared. */
const smoothed = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function smoothHull(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const have = smoothed.get(source);
  if (have) return have;
  const hull = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    hull.setAttribute(name, attribute);
  }
  hull.setIndex(source.getIndex());
  const position = source.getAttribute('position');
  const normal = source.getAttribute('normal');
  if (normal) {
    const sums = new Map<string, number>();
    const total = new Float32Array(position.count * 3);
    const slot = new Int32Array(position.count);
    const key = (i: number): string =>
      `${Math.round(position.getX(i) * 400)},${Math.round(position.getY(i) * 400)},${Math.round(position.getZ(i) * 400)}`;
    let next = 0;
    for (let i = 0; i < position.count; i++) {
      const k = key(i);
      let s = sums.get(k);
      if (s === undefined) sums.set(k, (s = next++));
      slot[i] = s;
      total[s * 3] = (total[s * 3] ?? 0) + normal.getX(i);
      total[s * 3 + 1] = (total[s * 3 + 1] ?? 0) + normal.getY(i);
      total[s * 3 + 2] = (total[s * 3 + 2] ?? 0) + normal.getZ(i);
    }
    const out = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      const s = slot[i]! * 3;
      const length = Math.hypot(total[s]!, total[s + 1]!, total[s + 2]!) || 1;
      out[i * 3] = total[s]! / length;
      out[i * 3 + 1] = total[s + 1]! / length;
      out[i * 3 + 2] = total[s + 2]! / length;
    }
    hull.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  }
  smoothed.set(source, hull);
  return hull;
}

const INK_VERTEX = /* glsl */ `
#include <project_vertex>
{
  vec2 inkDir = ( projectionMatrix * vec4( normalize( transformedNormal ), 0.0 ) ).xy;
  inkDir = normalize( inkDir * 0.5 / uInkWidth + vec2( 1e-5 ) );
  // The cutter's hand: the line swells and thins along a model.
  float inkHand = 0.6 + 0.8 * fract( sin( dot( floor( position * 3.0 ), vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
  gl_Position.xy += inkDir * uInkWidth * inkHand * gl_Position.w;
}`;

interface Line {
  from: THREE.Mesh;
  hull: THREE.Mesh;
  /** Drawn only while the eye is near (a crowd's lines are cut first). */
  crowd: boolean;
  /** Settles once its program is compiled: three asks after a material until
   * then, and one disposed before would throw. */
  compiled: Promise<unknown>;
}

/** Let a line's material go, once three has stopped asking after it. */
function free({hull, compiled}: Line): void {
  void compiled.then(() => (hull.material as THREE.Material).dispose());
}

/** The scene's materials, taught the look, and the lines drawn round the
 * chosen groups' meshes. */
export interface PrintLook {
  /** Once a frame, before drawing. */
  frame(nowMs: number): void;
  /** Teach any material and ink any mesh not yet (a layer adds its meshes
   * as they are first needed). */
  scan(): void;
  dispose(): void;
}

export interface PrintLookInit {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  /** The menu's backdrop (the dusk, a stream, heavy paper) or a match (a
   * day, and every other mark left readable). */
  mode?: PrintMode;
  /** What is drawn with an ink line round each of its meshes. */
  inked: readonly THREE.Object3D[];
  /** More that is inked, but only while the camera is closer than
   * `crowdRange`: people, loads and animals, by the thousand. */
  crowd?: readonly THREE.Object3D[];
  /** The camera's distance from what it looks at, in tiles. */
  distance?: () => number;
  /** The lights, so that the steps fall alike in any season and weather. */
  lights?: {sun: THREE.DirectionalLight; sky: THREE.HemisphereLight};
  /** The ground's height at a point, in tiles, for the stream laid on it. */
  height(x: number, z: number): number;
  /** The match's grade across the screen (screenGrade.ts), for the sky,
   * which no lit material draws. The paper is left out: it only multiplies,
   * by nearly 1. */
  grade?: ScreenGradeUniforms;
}

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  gl_Position = vec4( position.xy, 1.0, 1.0 );
  vec3 v = vec3( ( position.x + projectionMatrix[2][0] ) / projectionMatrix[0][0],
                 ( position.y + projectionMatrix[2][1] ) / projectionMatrix[1][1], -1.0 );
  vDir = transpose( mat3( viewMatrix ) ) * v;
}`;

const NOISE = /* glsl */ `
float hash21( vec2 p ) {
  p = fract( p * vec2( 123.34, 456.21 ) );
  p += dot( p, p + 45.32 );
  return fract( p.x * p.y );
}
float vnoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash21( i ), hash21( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( hash21( i + vec2( 0.0, 1.0 ) ), hash21( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float fbm( vec2 p ) {
  float a = 0.5, s = 0.0;
  for ( int i = 0; i < 4; i ++ ) { s += a * vnoise( p ); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}`;

/** Sky: a gradient in bands that wander a little, as a bokashi's do, drifts
 * of flat cloud in two tones, and two ridges of hills. `t` is 0 at the
 * horizon and 1 at the top of the screen, so the sky has all its colours
 * whatever the window. */
const SKY_FRAGMENT = /* glsl */ `
uniform vec3 uTop; uniform vec3 uUpper; uniform vec3 uMauve; uniform vec3 uOrange; uniform vec3 uHorizon;
uniform vec3 uHaze; uniform vec3 uCloudLit; uniform vec3 uCloudUnder; uniform vec3 uRidgeFar; uniform vec3 uRidgeNear; uniform vec3 uRidgeMid;
uniform float uTopE; uniform float uBaseE; uniform float uTime; uniform float uRidgeScale;
varying vec3 vDir;
${SCREEN_GRADE_HEAD}
${NOISE}
float cloud( float t, float az, float c, float seed, float lean ) {
  float run = vnoise( vec2( az * 2.4 + seed * 7.0, seed ) );
  float h = 0.075 * smoothstep( 0.36, 0.72, run ) * ( 0.6 + 0.8 * vnoise( vec2( az * 5.0, seed + 3.0 ) ) );
  float wob = 0.018 * sin( az * 11.0 + seed * 5.0 ) + lean * ( vnoise( vec2( az * 3.0, seed ) ) - 0.5 );
  return h < 0.006 ? 9.0 : ( t - c - wob ) / h;
}
void main() {
  vec3 d = normalize( vDir );
  float az = atan( d.x, -d.z );
  float t = ( d.y - uBaseE ) / ( uTopE - uBaseE );
  float tw = t + 0.014 * ( vnoise( vec2( az * 9.0, 4.0 ) ) - 0.5 );
  vec3 col = mix( uHorizon, uOrange, smoothstep( 0.1, 0.42, tw ) );
  col = mix( col, uMauve, smoothstep( 0.34, 0.7, tw ) );
  col = mix( col, uUpper, smoothstep( 0.55, 0.9, tw ) );
  col = mix( col, uTop, smoothstep( 0.82, 1.25, tw ) );
  // Clouds: long flat bars, cream on top and a rose underside, with a hard
  // edge as a carved block gives them.
  for ( int i = 0; i < 3; i ++ ) {
    float fi = float( i );
    float k = cloud( t, az + uTime * 0.004 * ( 1.0 + fi * 0.4 ), 0.42 + fi * 0.2, 1.3 + fi * 2.7, 0.05 );
    if ( abs( k ) < 1.0 ) col = k < -0.2 ? uCloudUnder : uCloudLit;
  }
  // Hills in three strips, each paler and lower than the one behind it, so
  // that the land goes on to the mountains: a cone like the print's, and two
  // ridges of broken tops, the nearest melting into the haze at its foot.
  float rf2 = fbm( vec2( az * 6.0 + 2.0, 8.5 ) );
  float cone = 0.36 * exp( -pow( abs( az + 0.34 ) / 0.17, 1.35 ) ) + 0.2 * exp( -pow( abs( az - 0.5 ) / 0.13, 1.3 ) );
  float far = 0.08 + 0.34 * pow( fbm( vec2( az * 2.6 + 4.0, 1.5 ) ), 1.6 ) * 2.0 + 0.1 * rf2 + cone * ( 1.0 - 0.15 * rf2 );
  float rm = fbm( vec2( az * 4.0 + 20.0, 4.5 ) );
  float mid = 0.04 + 0.13 * rm * 2.0;
  float rn = fbm( vec2( az * 8.0 + 11.0, 2.5 ) );
  float nearR = 0.03 + 0.1 * rn;
  float tr = t / uRidgeScale;
  if ( tr < far ) col = mix( uRidgeFar, uHaze, 0.8 * smoothstep( far, 0.0, tr ) );
  if ( tr < mid ) col = mix( uRidgeMid, uHaze, 0.7 * smoothstep( mid, 0.0, tr ) );
  if ( tr < nearR ) col = mix( uHaze, uRidgeNear, smoothstep( 0.0, 0.1, tr ) );
  // A far tree-line along the foot of it all, ragged-topped and misted.
  float tl = 0.05 + 0.05 * vnoise( vec2( az * 55.0, 3.0 ) ) + 0.02 * vnoise( vec2( az * 12.0, 9.0 ) );
  if ( tr < tl ) col = mix( vec3( 0.07, 0.09, 0.2 ), uHaze, 0.55 - 0.4 * smoothstep( tl, 0.0, tr ) );
  gl_FragColor = vec4( col, 1.0 );
  #include <colorspace_fragment>
  ${SCREEN_GRADE_APPLY}
}`;

/** Paper laid over the whole frame: its fibres, the grain of the block, and
 * its edges a little worn. It multiplies; it draws nothing of its own. */
const PAPER_FRAGMENT = /* glsl */ `
uniform vec2 uView;
uniform float uPaperAmount;
${NOISE}
void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 uv = p / uView;
  // Fibres run both ways, short and fine; the block's grain runs long.
  float fibre = vnoise( p * vec2( 0.9, 0.07 ) ) * 0.5 + vnoise( p * vec2( 0.06, 0.9 ) ) * 0.5;
  float grain = vnoise( p * vec2( 0.012, 0.55 ) );
  float speck = hash21( floor( p * 0.7 ) );
  float m = 1.0 - uPaperAmount * ( 0.07 * ( fibre - 0.5 ) + 0.09 * ( grain - 0.5 ) + 0.035 * speck );
  vec2 e = min( uv, 1.0 - uv );
  float edge = smoothstep( 0.0, 0.06, min( e.x, e.y ) + 0.02 * ( vnoise( p * 0.03 ) - 0.5 ) );
  m *= mix( 1.0 - 0.2 * uPaperAmount, 1.0, edge );
  vec3 paper = vec3( 1.0, 0.975, 0.93 ) * m;
  gl_FragColor = vec4( paper, 1.0 );
}`;

/** A stream across the foreground: a view-only ribbon laid on the ground,
 * not part of any map. Deep indigo, paler at the banks, with ripple lines
 * drawn along it and an ink line on each bank. */
const STREAM_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;
const STREAM_FRAGMENT = /* glsl */ `
varying vec2 vUv;
${NOISE}
void main() {
  float side = abs( vUv.x - 0.5 ) * 2.0;
  float v = vUv.y;
  vec3 deep = vec3( 0.025, 0.07, 0.2 );
  vec3 shallow = vec3( 0.1, 0.24, 0.45 );
  vec3 col = mix( deep, shallow, smoothstep( 0.05, 0.95, side + 0.25 * ( vnoise( vec2( v * 0.8, vUv.x * 3.0 ) ) - 0.5 ) ) );
  float w = sin( v * 8.0 + 2.6 * sin( vUv.x * 7.0 + v * 1.1 ) + 4.0 * vnoise( vec2( v * 0.5, 1.0 ) ) );
  float line = smoothstep( 0.78, 0.84, w ) * ( 1.0 - smoothstep( 0.72, 0.92, side ) ) * smoothstep( 0.35, 0.6, vnoise( vec2( v * 1.7, vUv.x * 5.0 ) ) );
  col = mix( col, vec3( 0.75, 0.72, 0.6 ), line );
  col = mix( col, vec3( 0.012, 0.012, 0.04 ), smoothstep( 0.84, 0.9, side ) );
  gl_FragColor = vec4( col, 1.0 - smoothstep( 0.95, 1.0, side ) );
  #include <colorspace_fragment>
}`;

/** Where the stream goes: points on the screen, in NDC, from far to near. */
const STREAM_WAY: readonly [number, number][] = [
  [-1.25, -0.4],
  [-0.95, -0.47],
  [-0.7, -0.58],
  [-0.62, -0.72],
  [-0.72, -0.86],
  [-0.66, -1.05],
  [-0.55, -1.4],
];

export function printLook(init: PrintLookInit): PrintLook {
  const {scene, renderer, camera, inked} = init;
  const game = init.mode === 'game';
  const palette = game ? {...INK, ...DAYLIGHT} : INK;
  const crowd = init.crowd ?? [];
  const height = (x: number, z: number): number => init.height(x, z);
  const u = makeUniforms(game ? 'game' : 'menu');
  if (import.meta.env.DEV) Object.assign(globalThis, {__print: u});
  const taught = new Map<THREE.Material, ReturnType<typeof printed>>();
  /** Who this look is, to the materials it teaches. */
  const self = {};
  const lines: Line[] = [];
  if (import.meta.env.DEV) Object.assign(globalThis, {__printLines: lines});
  const lined = new WeakSet<THREE.Object3D>();
  const lineGroup = new THREE.Group();
  scene.add(lineGroup);

  const inkHull = (
    from: THREE.Mesh,
    chain: THREE.Material['onBeforeCompile'],
    key: string,
    far: boolean,
  ): void => {
    const material = from.material as THREE.Material;
    if (
      Array.isArray(from.material) ||
      !(material as THREE.MeshLambertMaterial).isMeshLambertMaterial
    ) {
      return;
    }
    const hull = material.clone() as THREE.MeshLambertMaterial;
    hull.side = THREE.BackSide;
    if (material.clippingPlanes?.length) {
      // A site, cut where the work has reached: its line is cut by the very
      // planes, which a clone would only copy and leave where they were.
      hull.clippingPlanes = material.clippingPlanes;
      // The cut opens the mesh, and through it shows its hollow inside, at
      // about the depth of the line's own inside: the mesh's is to win.
      hull.polygonOffset = true;
      hull.polygonOffsetFactor = 2;
      hull.polygonOffsetUnits = 2;
    }
    hull.onBeforeCompile = (shader, r) => {
      chain(shader, r);
      Object.assign(shader.uniforms, {
        uInkWidth: far ? u.uInkFine : u.uInkWidth,
        uInkColour: u.uInkColour,
        uInkFog: u.uInkFog,
      });
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec2 uInkWidth;',
        )
        .replace('#include <project_vertex>', INK_VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec3 uInkColour;\nuniform float uInkFog;',
        )
        .replace(
          '#include <opaque_fragment>',
          'gl_FragColor = vec4( uInkColour, diffuseColor.a );',
        )
        // A line stays a line in the haze: it fades only a little.
        .replace(
          '#include <fog_fragment>',
          '#ifdef USE_FOG\ngl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, smoothstep( fogNear, fogFar, vFogDepth ) * uInkFog );\n#endif',
        );
    };
    hull.customProgramCacheKey = () => `${key}|print-line`;
    const geometry = smoothHull(from.geometry);
    const mesh = (from as THREE.InstancedMesh).isInstancedMesh
      ? new THREE.InstancedMesh(
          geometry,
          hull,
          (from as THREE.InstancedMesh).instanceMatrix.count,
        )
      : new THREE.Mesh(geometry, hull);
    if ((from as THREE.InstancedMesh).isInstancedMesh) {
      (mesh as THREE.InstancedMesh).instanceMatrix = (
        from as THREE.InstancedMesh
      ).instanceMatrix;
    }
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.matrixWorldAutoUpdate = false;
    lineGroup.add(mesh);
    lines.push({
      from,
      hull: mesh,
      crowd: far,
      // Compiled as it appears, side by side, not at its first frame.
      compiled: renderer.compileAsync(mesh, camera, scene).catch(() => {}),
    });
  };

  const under = (
    object: THREE.Object3D,
    groups: readonly THREE.Object3D[],
  ): boolean => {
    for (const group of groups) {
      for (let o: THREE.Object3D | null = object; o; o = o.parent) {
        if (o === group) return true;
      }
    }
    return false;
  };
  const inkedUnder = (object: THREE.Object3D): boolean =>
    under(object, inked) || under(object, crowd);

  /** Teach every material not yet taught, and ink the chosen meshes. */
  const scan = (): void => {
    scene.traverse(object => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh || object.parent === lineGroup) return;
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      for (const material of materials) {
        let before = taught.get(material);
        if (!before) {
          before = printed(material, u, inkedUnder(mesh), self);
          taught.set(material, before);
        }
        if (
          before.kind === 'plain' &&
          !lined.has(mesh) &&
          inkedUnder(mesh) &&
          mesh.geometry.getAttribute('normal')
        ) {
          lined.add(mesh);
          inkHull(mesh, before.chain, before.key, under(mesh, crowd));
        }
      }
    });
  };

  // The sky, behind everything: one quad on the far plane.
  const topE = {value: 0.25};
  const baseE = {value: -0.1};
  const clock = {value: 0};
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      uniforms: {
        uTop: {value: linear(palette.skyTop)},
        uUpper: {value: linear(palette.skyUpper)},
        uMauve: {value: linear(palette.skyMauve)},
        uOrange: {value: linear(palette.skyOrange)},
        uHorizon: {value: linear(palette.skyHorizon)},
        uCloudLit: {value: linear(palette.cloudLit)},
        uCloudUnder: {value: linear(palette.cloudUnder)},
        uHaze: {value: linear(palette.haze)},
        uRidgeMid: {value: linear(palette.ridgeMid)},
        uRidgeFar: {value: linear(palette.ridgeFar)},
        uRidgeNear: {value: linear(palette.ridgeNear)},
        uTopE: topE,
        uBaseE: baseE,
        uTime: clock,
        uRidgeScale: {value: game ? 0.5 : 1},
        uViewPixels: init.grade?.uViewPixels ?? {value: new THREE.Vector2()},
        uScreenGrade: init.grade?.uScreenGrade ?? {value: 0},
      },
      depthWrite: false,
      fog: false,
      toneMapped: false,
    }),
  );
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  scene.add(sky);

  // The paper, over everything: it multiplies what is drawn.
  const view = {value: new THREE.Vector2(1, 1)};
  const paper = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      vertexShader:
        'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: PAPER_FRAGMENT,
      uniforms: {uView: view, uPaperAmount: {value: game ? 0.5 : 1}},
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
    }),
  );
  paper.frustumCulled = false;
  paper.renderOrder = 1000;
  scene.add(paper);

  // The stream: its shader is compiled with the rest; its ribbon is laid on
  // the ground under the screen's own points whenever the window's shape
  // changes.
  const stream = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.ShaderMaterial({
      vertexShader: STREAM_VERTEX,
      fragmentShader: STREAM_FRAGMENT,
      transparent: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  stream.frustumCulled = false;
  stream.renderOrder = 1;
  // Only the menu's village has a stream laid across it.
  if (!game) scene.add(stream);
  let streamAspect = 0;
  const layStream = (): void => {
    camera.updateMatrixWorld();
    const hit = new THREE.Vector3();
    const way = new THREE.Vector3();
    let level: number | null = null;
    const points = STREAM_WAY.map(([x, y]) => {
      hit.set(x, y, 0.5).unproject(camera);
      way.copy(hit).sub(camera.position).normalize();
      // Over the ground a little under the eye's own level.
      level ??= height(
        camera.position.x + way.x * 8,
        camera.position.z + way.z * 8,
      );
      const t = (level - camera.position.y) / way.y;
      return new THREE.Vector3(
        camera.position.x + way.x * t,
        level,
        camera.position.z + way.z * t,
      );
    });
    const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5);
    const rows = 90;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    let along = 0;
    let last: THREE.Vector3 | null = null;
    for (let i = 0; i <= rows; i++) {
      const at = curve.getPoint(i / rows);
      const tangent = curve.getTangent(i / rows);
      if (last) along += at.distanceTo(last);
      last = at;
      // Wider as it nears the eye, as the print draws it.
      const half = 0.2 + 0.28 * (i / rows);
      for (const side of [-1, 1]) {
        const x = at.x + -tangent.z * half * side;
        const z = at.z + tangent.x * half * side;
        position.push(x, height(x, z) + 0.05, z);
        uv.push(side < 0 ? 0 : 1, along);
      }
      if (i < rows) {
        const k = i * 2;
        index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    stream.geometry.dispose();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(position, 3),
    );
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    stream.geometry = geometry;
  };

  const corner = new THREE.Vector3();
  let frames = 0;
  scan();
  return {
    scan,
    frame(nowMs) {
      if (!game && Math.abs(camera.aspect - streamAspect) > 0.01) {
        streamAspect = camera.aspect;
        layStream();
      }
      // Materials made since: a view may add a layer's meshes late.
      if (frames++ % (game ? 12 : 2) === 1) scan();
      clock.value = nowMs / 1000;
      renderer.getDrawingBufferSize(view.value);
      if (game) {
        // A line a hair finer on a small canvas, a little bolder on a big one.
        // and thinner the further out the eye is, where a building is small.
        const out = Math.min(
          1,
          Math.max(0.3, 1.3 - (init.distance?.() ?? 0) / 36),
        );
        u.uInkPixels.value =
          Math.min(2.6, Math.max(1.4, view.value.y / 560)) * out;
      }
      u.uInkWidth.value.set(
        (2 * u.uInkPixels.value) / view.value.x,
        (2 * u.uInkPixels.value) / view.value.y,
      );
      u.uInkFine.value.copy(u.uInkWidth.value).multiplyScalar(0.5);
      if (game) {
        // The sky sits on the real horizon, whatever the pitch and the zoom.
        topE.value = SKY_SPAN;
        baseE.value = 0;
        const {sun, sky: hemi} = init.lights ?? {};
        if (sun && hemi) {
          // What a flat, lit patch of ground is given, as the shader will add
          // it up: the sun by its slant, and the sky overhead.
          const slant = Math.max(
            0.2,
            (sun.position.y - sun.target.position.y) /
              Math.max(1e-3, sun.position.distanceTo(sun.target.position)),
          );
          const lum = (c: THREE.Color): number =>
            0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
          u.uPrintRef.value = Math.max(
            0.05,
            (lum(sun.color) * sun.intensity * slant +
              lum(hemi.color) * hemi.intensity) /
              Math.PI,
          );
        }
      } else {
        // How high the top of the screen looks, for the sky's gradient.
        corner.set(0, 1, 1).unproject(camera).sub(camera.position).normalize();
        topE.value = corner.y;
        // Where the ground's far edge is: the sky's colours begin there, not
        // at a horizon far above it.
        baseE.value = corner
          .set(0, u.uSkyBase.value, 1)
          .unproject(camera)
          .sub(camera.position)
          .normalize().y;
      }
      const near = !init.distance || init.distance() < CROWD_RANGE;
      // A line goes with its mesh: a finished site's, or a pool's outgrown
      // for a bigger one, would stay drawn where it last stood.
      let dropped = false;
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i]!;
        let o: THREE.Object3D | null = line.from;
        while (o && o !== scene) o = o.parent;
        if (o) continue;
        lineGroup.remove(line.hull);
        free(line);
        lined.delete(line.from);
        lines.splice(i, 1);
        dropped = true;
      }
      // What took its place, a pool's bigger mesh, is inked now, not a dozen
      // frames on.
      if (dropped) scan();
      for (const {from, hull, crowd: far} of lines) {
        let seen = from.visible && (near || !far);
        for (let o = from.parent; seen && o; o = o.parent) seen = o.visible;
        hull.visible = seen;
        hull.matrixWorld.copy(from.matrixWorld);
        hull.frustumCulled = from.frustumCulled;
        hull.renderOrder = from.renderOrder;
        const instanced = from as THREE.InstancedMesh;
        if (instanced.isInstancedMesh) {
          const twin = hull as THREE.InstancedMesh;
          twin.count = instanced.count;
          twin.instanceMatrix = instanced.instanceMatrix;
          if (instanced.instanceColor && !twin.instanceColor) {
            twin.instanceColor = instanced.instanceColor;
          }
          twin.boundingSphere = instanced.boundingSphere;
        }
      }
    },
    dispose() {
      for (const material of taught.keys()) unteach(material, self);
      taught.clear();
      for (const line of lines) free(line);
      scene.remove(lineGroup, sky, paper, stream);
      stream.geometry.dispose();
      (stream.material as THREE.Material).dispose();
      sky.geometry.dispose();
      (sky.material as THREE.Material).dispose();
      paper.geometry.dispose();
      (paper.material as THREE.Material).dispose();
    },
  };
}
