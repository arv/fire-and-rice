/**
 * Ambient occlusion: light is held back where the scene closes in on itself,
 * under eaves, between bales and at the foot of a wall. The sky's light loses
 * all of it, the sun's a part (`SUN_SHARE`), as the sun has its shadows.
 *
 * The usual way is a pass over the finished picture. Here that picture would
 * have to be drawn into a buffer of its own and copied across the whole
 * screen, which is the cost screenGrade.ts was written to be rid of; and it
 * would darken what is not lit by the sky: smoke, badges, the fog's grade. So
 * it goes first instead, at half the size each way:
 *
 * 1. The solid things' depths, drawn with their own materials, so that what
 *    bends or is cut in a shader (walkers, leaves in the wind) is where the
 *    picture has it. The materials stop short of any light (`uOccluding`).
 * 2. How closed in each point is, from the depths round it.
 * 3. That, blurred along surfaces.
 *
 * Then the picture is drawn, and each lit material (fog.ts, `fogged`) takes
 * its share off its light. The shadow map is made in the first of these
 * and kept for the picture.
 */
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';

/** The buffers' share of the picture, each way. */
const SCALE = 0.5;
/** How far off a thing can close a point in, in tiles. */
const RADIUS = 0.8;
/** The furthest that may reach across the screen, as a share of its height:
 * near to, reads far apart miss the chip's cache. */
const MAX_REACH = 0.09;
const TAPS = 12;
/** How dark a closed corner comes out. */
const STRENGTH = 7;
/** The share of it the sun loses too. By rights it would lose none, but the
 * sun here is so much the stronger that the sky's loss alone hardly shows. */
const SUN_SHARE = 0.4;

/** `uOccluding`: no occlusion, the picture with it, or depths alone. */
const OFF = 0;
const PICTURE = 1;
const DEPTHS = 2;

/** Shared by every lit material (Fog.uniforms). */
export interface OcclusionUniforms {
  /** Red: the share of the sky's light let through. Green: how deep into the
   * view the surface it was worked out for lies, in tiles. */
  uOcclusion: THREE.IUniform<THREE.Texture | null>;
  uOccluding: THREE.IUniform<number>;
}

export function occlusionUniforms(): OcclusionUniforms {
  return {uOcclusion: {value: null}, uOccluding: {value: OFF}};
}

/** A point past the cuts (the holes in leaves), short of the lights. */
const BEFORE_LIGHT = '#include <specularmap_fragment>';
/** Where three takes a baked occlusion map off the sky's light. */
const AFTER_LIGHT = '#include <aomap_fragment>';

/** A lit fragment shader, its includes not yet put in and `uViewPixels`
 * declared, made to take the occlusion. One with no lights is left alone. */
export function occluded(source: string): string {
  if (!source.includes('#include <lights_fragment_begin>')) return source;
  for (const anchor of [BEFORE_LIGHT, AFTER_LIGHT]) {
    if (!source.includes(anchor)) {
      throw new Error(`no ${anchor} in a lit shader to take the occlusion`);
    }
  }
  return source
    .replace(
      'void main() {',
      `uniform sampler2D uOcclusion;
uniform float uOccluding;
void main() {`,
    )
    .replace(
      BEFORE_LIGHT,
      `if (uOccluding > ${DEPTHS - 0.5}) {
  gl_FragColor = vec4(0.0);
  return;
}
${BEFORE_LIGHT}`,
    )
    .replace(
      AFTER_LIGHT,
      `${AFTER_LIGHT}
if (uOccluding > ${PICTURE - 0.5}) {
  vec2 open = texture2D(uOcclusion, gl_FragCoord.xy / uViewPixels).rg;
  // Only what lies where the occlusion was worked out: not water over its
  // bed, nor a ghost before a wall, nor a roof's edge against the ground.
  float apart = abs(vViewPosition.z - open.g);
  float share = mix(open.r, 1.0, smoothstep(0.2, 0.6, apart));
  reflectedLight.indirectDiffuse *= share;
  reflectedLight.directDiffuse *= mix(1.0, share, ${SUN_SHARE});
}`,
    );
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/**
 * Each tap that stands above the surface closes it in, by how squarely it is
 * overhead and how near ("Scalable Ambient Obscurance", McGuire and others,
 * 2012). The taps wind outward, turned at each pixel by one of sixteen steps
 * that repeat every four pixels, which the blur's four by four evens out.
 */
const OCCLUDE = /* glsl */ `
uniform sampler2D uDepth;
uniform mat4 uProjection;
uniform mat4 uUnproject;
varying vec2 vUv;

vec3 viewAt(vec2 uv) {
  vec4 p = uUnproject * vec4(vec3(uv, texture2D(uDepth, uv).r) * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
// The surface's slope along one way of the screen: from whichever neighbour
// lies nearer in depth, so that it does not lean over an edge.
vec3 slope(vec3 p, vec2 by) {
  vec3 ahead = viewAt(vUv + by) - p;
  vec3 behind = p - viewAt(vUv - by);
  return abs(ahead.z) < abs(behind.z) ? ahead : behind;
}
void main() {
  vec3 p = viewAt(vUv);
  // Nothing drawn here.
  if (texture2D(uDepth, vUv).r >= 1.0) {
    gl_FragColor = vec4(1.0, -p.z, 0.0, 1.0);
    return;
  }
  vec2 size = vec2(textureSize(uDepth, 0));
  vec3 n = normalize(cross(slope(p, vec2(1.0 / size.x, 0.0)), slope(p, vec2(0.0, 1.0 / size.y))));
  float reach = min(${RADIUS} * uProjection[1][1] * 0.5 / -p.z, ${MAX_REACH});
  float radius = reach * -p.z / (uProjection[1][1] * 0.5);
  ivec2 at = ivec2(gl_FragCoord.xy) & 3;
  float step16 = float(((at.x ^ at.y) << 2) + at.y);
  float turn = step16 * ${((Math.PI * 2) / 16).toFixed(5)};
  float closed = 0.0;
  for (int i = 0; i < ${TAPS}; i++) {
    float out01 = (float(i) + (step16 + 0.5) / 16.0) / ${TAPS}.0;
    // Seven turns of the spiral, which has no factor in common with the taps.
    float a = out01 * ${(Math.PI * 2 * 7).toFixed(5)} + turn;
    vec2 off = vec2(cos(a) * size.y / size.x, sin(a)) * out01 * reach;
    // Held to the picture: past its edge there are no depths to read.
    vec3 v = viewAt(clamp(vUv + off, 0.5 / size, 1.0 - 0.5 / size)) - p;
    float vv = dot(v, v);
    float near = max(0.0, 1.0 - vv / (radius * radius));
    // Less than the depths can tell counts for nothing.
    closed += near * near * max(0.0, dot(v, n) - 0.002 * -p.z) / (sqrt(vv) + 0.02);
  }
  float open = max(0.0, 1.0 - ${STRENGTH.toFixed(1)} * closed / ${TAPS}.0);
  gl_FragColor = vec4(open, -p.z, 0.0, 1.0);
}`;

const BLUR = /* glsl */ `
uniform sampler2D uRaw;
varying vec2 vUv;
void main() {
  vec2 texel = 1.0 / vec2(textureSize(uRaw, 0));
  float depth = texture2D(uRaw, vUv).g;
  float sum = 0.0;
  float weight = 0.0;
  for (int y = -2; y < 2; y++) {
    for (int x = -2; x < 2; x++) {
      vec2 there = texture2D(uRaw, vUv + vec2(x, y) * texel).rg;
      float w = max(0.001, 1.0 - abs(there.g - depth) * 4.0);
      sum += there.r * w;
      weight += w;
    }
  }
  gl_FragColor = vec4(sum / weight, depth, 0.0, 1.0);
}`;

function pass(
  fragmentShader: string,
  uniforms: Record<string, THREE.IUniform>,
): FullScreenQuad {
  return new FullScreenQuad(
    new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }),
  );
}

/** Depths into the view need more than a byte. */
function shareTarget(filter: THREE.MagnificationTextureFilter) {
  return new THREE.WebGLRenderTarget(1, 1, {
    format: THREE.RGFormat,
    type: THREE.HalfFloatType,
    minFilter: filter,
    magFilter: filter,
    depthBuffer: false,
  });
}

export class AmbientOcclusion {
  readonly #renderer: THREE.WebGLRenderer;
  readonly #uniforms: OcclusionUniforms;
  readonly #solid: ReadonlySet<THREE.Object3D>;
  readonly #airy: readonly THREE.Object3D[];
  readonly #depths = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    colorSpace: THREE.SRGBColorSpace,
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
  });
  readonly #raw = shareTarget(THREE.NearestFilter);
  readonly #smooth = shareTarget(THREE.LinearFilter);
  readonly #projection = {value: new THREE.Matrix4()};
  readonly #unproject = {value: new THREE.Matrix4()};
  readonly #occlude = pass(OCCLUDE, {
    uDepth: {value: this.#depths.depthTexture},
    uProjection: this.#projection,
    uUnproject: this.#unproject,
  });
  readonly #blur = pass(BLUR, {uRaw: {value: this.#raw.texture}});

  /** Whether the chip can draw into the buffers this needs. */
  static supported(renderer: THREE.WebGLRenderer): boolean {
    return (
      renderer.extensions.has('EXT_color_buffer_float') ||
      renderer.extensions.has('EXT_color_buffer_half_float')
    );
  }

  /** `solid` is what closes things in, of the scene's own children: the rest
   * (grass, rain, marks) is left out of the depths. So is what is `airy`
   * within them: a flame gives light and closes nothing in, though it writes
   * its depth for the smoke's sake. */
  constructor(
    renderer: THREE.WebGLRenderer,
    uniforms: OcclusionUniforms,
    solid: readonly THREE.Object3D[],
    airy: readonly THREE.Object3D[],
  ) {
    this.#renderer = renderer;
    this.#uniforms = uniforms;
    this.#solid = new Set(solid);
    this.#airy = airy;
    // three makes a material another program for a buffer than for the
    // screen, untoned, and would look each one up anew twice a frame. A
    // headset's buffer is the one it treats as the screen.
    Object.assign(this.#depths, {isXRRenderTarget: true});
    uniforms.uOcclusion.value = this.#smooth.texture;
  }

  /** The picture's size, in pixels. */
  setSize({x, y}: THREE.Vector2): void {
    const width = Math.max(1, Math.ceil(x * SCALE));
    const height = Math.max(1, Math.ceil(y * SCALE));
    for (const target of [this.#depths, this.#raw, this.#smooth]) {
      target.setSize(width, height);
    }
  }

  /** Draw the scene to the screen, with the occlusion in it. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera): void {
    const renderer = this.#renderer;
    const {shadowMap, info} = renderer;
    // Count all of the frame's draws as one frame's.
    info.autoReset = false;
    info.reset();
    this.#drawDepths(scene, camera);
    this.#projection.value.copy(camera.projectionMatrix);
    this.#unproject.value.copy(camera.projectionMatrixInverse);
    renderer.setRenderTarget(this.#raw);
    this.#occlude.render(renderer);
    renderer.setRenderTarget(this.#smooth);
    this.#blur.render(renderer);
    renderer.setRenderTarget(null);
    this.#uniforms.uOccluding.value = PICTURE;
    shadowMap.autoUpdate = false;
    renderer.render(scene, camera);
    shadowMap.autoUpdate = true;
    info.autoReset = true;
  }

  #drawDepths(scene: THREE.Scene, camera: THREE.Camera): void {
    const hidden = [
      ...scene.children.filter(
        thing => !this.#solid.has(thing) && !isLight(thing),
      ),
      ...this.#airy,
    ].filter(thing => thing.visible);
    for (const thing of hidden) thing.visible = false;
    this.#uniforms.uOccluding.value = DEPTHS;
    this.#renderer.setRenderTarget(this.#depths);
    this.#renderer.render(scene, camera);
    for (const thing of hidden) thing.visible = true;
  }

  dispose(): void {
    this.#depths.depthTexture?.dispose();
    for (const target of [this.#depths, this.#raw, this.#smooth]) {
      target.dispose();
    }
    for (const quad of [this.#occlude, this.#blur]) {
      (quad.material as THREE.Material).dispose();
    }
    this.#uniforms.uOcclusion.value = null;
    this.#uniforms.uOccluding.value = OFF;
  }
}

/** The lights stay on: with fewer of them, every material would be another
 * program. */
function isLight(thing: THREE.Object3D): boolean {
  return (thing as Partial<THREE.Light>).isLight === true;
}
