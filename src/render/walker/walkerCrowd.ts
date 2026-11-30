/**
 * The crowd: any number of people sharing one mesh, one skeleton and one
 * bone animation texture, drawn in one call (plus one in the shadow pass).
 *
 * Per frame the owner calls `begin()`, then `add()` once for each person to
 * be drawn, then `end()`. Culling is the owner's job: whoever is not added
 * costs nothing at all. One crowd is one mesh, so several character models
 * are several crowds that share one `BoneBake`.
 *
 * Depends on three.js and the two files beside it, and nothing else. The
 * crowd test (tools/crowd) imports it from here too.
 */
import * as THREE from 'three';
import type {BakedClip, BoneBake} from './bakeBones.ts';
import {patchMaterial, type PoseShader} from './instancedAnimation.ts';

export interface WalkerCrowdOptions {
  /** Skinned geometry: position, normal, skinIndex, skinWeight, and
   * tintMask (1 where the team colour applies). `color` or `uv` as the
   * material wants them. Bind-space, with the bind matrix baked in. */
  geometry: THREE.BufferGeometry;
  bake: BoneBake;
  capacity: number;
  /** Defaults to a vertex-coloured Lambert. A textured material works too
   * (Synty ships one atlas per pack): set `map` and `vertexColors: false`. */
  material?: THREE.MeshLambertMaterial;
  /** Blend between neighbouring baked frames. Twice the texture reads. */
  interpolate?: boolean;
  /** Replaces bone-texture skinning with another way of posing a vertex.
   * The crowd test uses it to compare approaches; the game should not. */
  pose?: PoseShader;
}

export class WalkerCrowd {
  readonly mesh: THREE.InstancedMesh;
  readonly bake: BoneBake;
  readonly capacity: number;
  #frames: THREE.InstancedBufferAttribute;
  #tints: THREE.InstancedBufferAttribute;
  #depth: THREE.MeshDepthMaterial;
  #material: THREE.MeshLambertMaterial;
  #count = 0;

  constructor(options: WalkerCrowdOptions) {
    const {bake, capacity, interpolate = true} = options;
    this.bake = bake;
    this.capacity = capacity;
    const geometry = options.geometry.clone();
    // x: row to show. y: row being faded from. z: how much of y is left.
    this.#frames = instanced(capacity, 3);
    this.#tints = instanced(capacity, 3);
    geometry.setAttribute('aFrames', this.#frames);
    geometry.setAttribute('aTint', this.#tints);

    const pose = options.pose ?? boneTexturePose(bake, interpolate);
    this.#material =
      options.material ?? new THREE.MeshLambertMaterial({vertexColors: true});
    patchMaterial(this.#material, pose);
    this.#depth = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
    });
    patchMaterial(this.#depth, pose, {lit: false});

    const mesh = new THREE.InstancedMesh(geometry, this.#material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.customDepthMaterial = this.#depth;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // The bounds of an InstancedMesh are not kept up to date as its
    // instances move; the owner culls person by person instead.
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.mesh = mesh;
  }

  clip(name: string): BakedClip {
    const clip = this.bake.clips.find(c => c.name === name);
    if (!clip) throw new Error(`no baked clip "${name}"`);
    return clip;
  }

  begin(): void {
    this.#count = 0;
  }

  /**
   * One person this frame. `frame` and `fadeFrame` are texture rows (see
   * `frameAt`); `fade` is the weight left on `fadeFrame`, 0 outside a
   * transition between clips.
   */
  add(
    matrix: THREE.Matrix4,
    tint: THREE.Color,
    frame: number,
    fadeFrame = 0,
    fade = 0,
  ): void {
    const i = this.#count;
    if (i >= this.capacity) return;
    matrix.toArray(this.mesh.instanceMatrix.array, i * 16);
    const f = this.#frames.array;
    f[i * 3] = frame;
    f[i * 3 + 1] = fadeFrame;
    f[i * 3 + 2] = fade;
    const t = this.#tints.array;
    t[i * 3] = tint.r;
    t[i * 3 + 1] = tint.g;
    t[i * 3 + 2] = tint.b;
    this.#count = i + 1;
  }

  end(): void {
    const n = this.#count;
    this.mesh.count = n;
    upload(this.mesh.instanceMatrix, n);
    upload(this.#frames, n);
    upload(this.#tints, n);
  }

  /** The bake is shared and stays the caller's to dispose of. */
  dispose(): void {
    this.mesh.geometry.dispose();
    this.#material.dispose();
    this.#depth.dispose();
    this.mesh.dispose();
  }
}

/**
 * The geometry of a loaded `SkinnedMesh` as `WalkerCrowd` wants it: with the
 * mesh's bind matrix applied, so the bone texture alone poses it. Loaders
 * often give a mesh a bind matrix that is not the identity (a scale from
 * centimetres, a turn from z-up). Expects float positions and normals.
 */
export function bindSpaceGeometry(
  mesh: THREE.SkinnedMesh,
): THREE.BufferGeometry {
  return mesh.geometry.clone().applyMatrix4(mesh.bindMatrix);
}

function instanced(
  count: number,
  size: number,
): THREE.InstancedBufferAttribute {
  const a = new THREE.InstancedBufferAttribute(
    new Float32Array(count * size),
    size,
  );
  a.setUsage(THREE.DynamicDrawUsage);
  return a;
}

/** Sends only the live part of an instance buffer to the GPU. */
function upload(a: THREE.InstancedBufferAttribute, count: number): void {
  a.clearUpdateRanges();
  if (count === 0) return;
  a.addUpdateRange(0, count * a.itemSize);
  a.needsUpdate = true;
}

function boneTexturePose(bake: BoneBake, interpolate: boolean): PoseShader {
  return {
    key: `bone:${interpolate}`,
    uniforms: {uBones: {value: bake.texture}},
    glsl: /* glsl */ `
attribute vec4 skinIndex;
attribute vec4 skinWeight;
attribute vec3 aFrames;
uniform highp sampler2D uBones;

mat4 crowdBone(int bone, int row) {
  int x = bone * 3;
  return transpose(mat4(
    texelFetch(uBones, ivec2(x, row), 0),
    texelFetch(uBones, ivec2(x + 1, row), 0),
    texelFetch(uBones, ivec2(x + 2, row), 0),
    vec4(0.0, 0.0, 0.0, 1.0)));
}

mat4 crowdRow(int row) {
  mat4 m = crowdBone(int(skinIndex.x), row) * skinWeight.x;
  if (skinWeight.y > 0.0) m += crowdBone(int(skinIndex.y), row) * skinWeight.y;
  if (skinWeight.z > 0.0) m += crowdBone(int(skinIndex.z), row) * skinWeight.z;
  if (skinWeight.w > 0.0) m += crowdBone(int(skinIndex.w), row) * skinWeight.w;
  return m;
}

mat4 crowdFrame(float frame) {
  int row = int(frame);
  ${
    interpolate
      ? `float t = fract(frame);
  return crowdRow(row) * (1.0 - t) + crowdRow(row + 1) * t;`
      : 'return crowdRow(row);'
  }
}

mat4 crowdPose() {
  mat4 m = crowdFrame(aFrames.x);
  if (aFrames.z > 0.0) {
    m = m * (1.0 - aFrames.z) + crowdRow(int(aFrames.y)) * aFrames.z;
  }
  return m;
}
`,
  };
}
