/**
 * Firelight from the workshops that burn something: the smithy, the
 * swordsmith, the tatara and the charcoal kiln (the buildings whose design
 * has a chimney). While one works, a warm pool of light lies on the ground
 * at its door and round its hearth, flickering; when the work stops, the
 * fire banks and the light goes with it, slowly, as its smoke does. A
 * workshop that stands idle has no fire.
 *
 * Light painted onto the ground, not lights: each pool is a flat quad added
 * over what is under it, so no other material pays for it. One instanced
 * mesh holds every pool in view, filled again each frame. Nothing is asked
 * after a building out of sight (buildings.ts), and a pool shows only on
 * ground in sight now, so no fire shows where the fog of war hides it.
 */
import * as THREE from 'three';
import {hash2} from '../shared/math.ts';
import {hearthSide, hearthWarmth, roofSnow} from './art/seasonShader.ts';
import type {Fog} from './fog.ts';

/** How fast the light comes up as a fire lights, and goes as it banks, as
 * shares of what is left, a second: the smoke's (art/smoke.ts), and the
 * flames' (art/forgeFire.ts). */
export const LIGHTS = 1.6;
export const BANKS = 0.55;
export const COLD = 0.02;
/** The most pools drawn at once: two a workshop. */
const MOST = 256;
const LONGEST_STEP = 0.1;
/** Pools lie this far over the ground, so as not to flicker into it. */
const LIFT = 0.03;

/** The colour the firelight adds at its middle, before the flicker: low, so
 * that by day it warms the ground rather than lights it. */
const EMBER = new THREE.Color(0.42, 0.13, 0.02);
/** Radii, in tiles, of the pool at the door and the one round the hearth. */
const DOOR_REACH = 0.85;
const HEARTH_REACH = 0.7;

interface Fire {
  level: number;
  frame: number;
}

/** How fast a roof over a hearth warms as the fire is lit, and cools after
 * it banks, as shares a second: slowly, as snow melts and settles again. */
const WARMS = 1 / 20;
const COOLS = 1 / 60;

/** A hearth's warmth on the roof over it (seasonShader.ts, `hearthWarmth`). */
interface Warmth {
  tile: number;
  level: number;
  frame: number;
}

export class FireGlow {
  readonly mesh: THREE.InstancedMesh;
  #fade: THREE.InstancedBufferAttribute;
  #fires = new Map<number, Fire>();
  #count = 0;
  #frame = 0;
  #seconds = 0;
  #step = 0;
  #last: number | null = null;
  #view: THREE.Frustum | null = null;
  #sphere = new THREE.Sphere();
  #matrix = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #flat = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(1, 0, 0),
    -Math.PI / 2,
  );
  #scale = new THREE.Vector3();
  /** The roofs' warmth, a texel a tile, and the hearths that warm them. */
  #warmth: THREE.DataTexture;
  #warm = new Map<number, Warmth>();
  #painted: number[] = [];
  #side: number;

  constructor(fog: Fog) {
    const side = fog.uniforms.uFogSize.value;
    this.#side = side;
    this.#warmth = new THREE.DataTexture(
      new Uint8Array(side * side),
      side,
      side,
      THREE.RedFormat,
    );
    this.#warmth.magFilter = THREE.LinearFilter;
    this.#warmth.minFilter = THREE.LinearFilter;
    this.#warmth.needsUpdate = true;
    hearthWarmth.value = this.#warmth;
    hearthSide.value = side;
    const geometry = new THREE.PlaneGeometry(2, 2);
    this.#fade = new THREE.InstancedBufferAttribute(new Float32Array(MOST), 1);
    this.#fade.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aFade', this.#fade);
    const material = new THREE.MeshBasicMaterial({
      color: EMBER,
      transparent: true,
      depthWrite: false,
      // Added to what is under it, less what its alpha takes away first.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
      // The haze is the ground's: on the pool it would show as a square.
      fog: false,
    });
    // Light shows only on ground in sight now: not even remembered ground
    // keeps it, as a fire there is not known to burn.
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, fog.uniforms, {uSnow: roofSnow});
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aFade;\nvarying float vFade;\nvarying vec2 vGlowAt;\nvarying vec2 vGlowMap;',
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvFade = aFade;\nvGlowAt = position.xy;\nvGlowMap = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xz;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
varying float vFade;
varying vec2 vGlowAt;
varying vec2 vGlowMap;
uniform sampler2D uFogMap;
uniform float uFogSize;
uniform float uFogOn;
uniform float uSnow;`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
{
  // Bright in the middle, falling off softly to nothing at the rim; warmer
  // and redder as it fades.
  float r = min(1.0, length(vGlowAt));
  float fall = (1.0 - r * r);
  fall *= fall * fall;
  diffuseColor.rgb *= vec3(1.0, 0.85 + 0.15 * fall, 0.6 + 0.4 * fall) * fall * vFade;
  // Snow is white already, and more light on it only burns out: there some of
  // what is under the light goes, so that it turns warm instead.
  diffuseColor.a = 0.75 * uSnow * fall * vFade;
  if (uFogOn > 0.5) {
    diffuseColor *= smoothstep(0.5, 1.0, texture2D(uFogMap, vGlowMap / uFogSize).r);
  }
}`,
        );
    };
    material.customProgramCacheKey = () => 'fire-glow';
    this.mesh = new THREE.InstancedMesh(geometry, material, MOST);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Start a frame, at the game's time; pools outside `view` are not
   * drawn. */
  begin(nowMs: number, view: THREE.Frustum | null): void {
    this.#step =
      this.#last === null
        ? 0
        : Math.max(0, Math.min(LONGEST_STEP, (nowMs - this.#last) / 1000));
    this.#last = nowMs;
    this.#seconds = nowMs / 1000;
    this.#view = view;
    this.#frame++;
    this.#count = 0;
  }

  /**
   * A workshop's fire, lit or not: asked once a frame for each one in sight,
   * so that its light can die down. `door` is the middle of the ground just
   * outside its door, `hearth` the point under its flue, both at `floor`.
   */
  fire(
    id: number,
    door: {x: number; z: number},
    hearth: {x: number; z: number},
    floor: number,
    lit: boolean,
  ): void {
    this.#warmHearth(id, hearth, lit);
    let fire = this.#fires.get(id);
    if (!fire) {
      if (!lit) return;
      fire = {level: 0, frame: this.#frame};
      this.#fires.set(id, fire);
    }
    fire.frame = this.#frame;
    const rate = lit ? LIGHTS : BANKS;
    fire.level += ((lit ? 1 : 0) - fire.level) * Math.min(1, this.#step * rate);
    if (!lit && fire.level < COLD) {
      this.#fires.delete(id);
      return;
    }
    const level = fire.level * flicker(this.#seconds, id);
    this.#pool(door.x, floor, door.z, DOOR_REACH, level);
    this.#pool(hearth.x, floor, hearth.z, HEARTH_REACH, level * 0.8);
  }

  end(): void {
    for (const [id, fire] of this.#fires) {
      if (fire.frame !== this.#frame) this.#fires.delete(id);
    }
    this.#paintWarmth();
    const n = this.#count;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    for (const a of [this.mesh.instanceMatrix, this.#fade]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    if (hearthWarmth.value === this.#warmth) {
      hearthWarmth.value = new THREE.DataTexture(new Uint8Array(4), 1, 1);
      hearthSide.value = 1;
    }
    this.#warmth.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }

  /** A hearth in sight seen this frame: one lit when first seen is warm
   * already, as it has burned while no one looked. */
  #warmHearth(id: number, hearth: {x: number; z: number}, lit: boolean): void {
    const x = Math.floor(hearth.x);
    const y = Math.floor(hearth.z);
    if (x < 0 || y < 0 || x >= this.#side || y >= this.#side) return;
    let warm = this.#warm.get(id);
    if (!warm) {
      if (!lit) return;
      warm = {tile: y * this.#side + x, level: 1, frame: this.#frame};
      this.#warm.set(id, warm);
    }
    warm.frame = this.#frame;
    warm.level = lit
      ? Math.min(1, warm.level + this.#step * WARMS)
      : Math.max(0, warm.level - this.#step * COOLS);
  }

  /** Write the hearths' warmth into its picture, sent again only when a
   * texel has changed by a step worth seeing. */
  #paintWarmth(): void {
    const pixels = this.#warmth.image.data as Uint8Array;
    const next = new Map<number, number>();
    for (const [id, warm] of this.#warm) {
      if (warm.frame !== this.#frame || warm.level <= 0) {
        this.#warm.delete(id);
        continue;
      }
      const value = Math.round(warm.level * 15) * 17;
      next.set(warm.tile, Math.max(next.get(warm.tile) ?? 0, value));
    }
    let changed = false;
    for (const [tile, value] of next) {
      if (pixels[tile] !== value) {
        pixels[tile] = value;
        changed = true;
      }
    }
    for (const tile of this.#painted) {
      if (!next.has(tile) && pixels[tile] !== 0) {
        pixels[tile] = 0;
        changed = true;
      }
    }
    this.#painted = [...next.keys()];
    if (changed) this.#warmth.needsUpdate = true;
  }

  #pool(x: number, y: number, z: number, reach: number, level: number): void {
    if (this.#count >= MOST) return;
    if (this.#view) {
      this.#sphere.center.set(x, y, z);
      this.#sphere.radius = reach;
      if (!this.#view.intersectsSphere(this.#sphere)) return;
    }
    this.#at.set(x, y + LIFT, z);
    this.#scale.set(reach, reach, 1);
    this.mesh.setMatrixAt(
      this.#count,
      this.#matrix.compose(this.#at, this.#flat, this.#scale),
    );
    this.#fade.array[this.#count] = level;
    this.#count++;
  }
}

/** A fire's flicker, 0.7..1: a slow breath and two quicker licks, each fire
 * its own. */
export function flicker(seconds: number, id: number): number {
  const seed = hash2(id, 59) * 40;
  const t = seconds + seed;
  return (
    0.85 +
    0.07 * Math.sin(t * 1.7) +
    0.05 * Math.sin(t * 7.3 + seed) +
    0.03 * Math.sin(t * 13.1 + seed * 2.1)
  );
}
