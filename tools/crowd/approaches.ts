/**
 * Four ways of drawing the same animated crowd.
 *
 * - `skinned`: three.js as it comes. Every person is a SkinnedMesh with its
 *   own skeleton and AnimationMixer.
 * - `bones`: one InstancedMesh, skinned in the vertex shader from a baked
 *   bone texture (the walker module).
 * - `vat`: one InstancedMesh, whole vertex positions and normals read from
 *   baked vertex animation textures.
 * - `shader`: one InstancedMesh, limbs swung by arithmetic in the vertex
 *   shader. No clips at all; the floor for what animation can cost.
 */
import * as THREE from 'three';
import {
  boneMatrixAt,
  frameAt,
  type BoneBake,
} from '../../src/render/walker/bakeBones.ts';
import type {PoseShader} from '../../src/render/walker/instancedAnimation.ts';
import {WalkerCrowd} from '../../src/render/walker/walkerCrowd.ts';
import type {Rig} from './rig.ts';
import {
  CLIP_CARRY,
  CLIP_IDLE,
  CLIP_NAMES,
  TINTS,
  type Person,
} from './world.ts';

export const APPROACHES = ['skinned', 'bones', 'vat', 'shader'] as const;
export type ApproachName = (typeof APPROACHES)[number];

/** Scale from the rig's 1.8 units of height to tiles. */
export const PERSON_SCALE = 0.4;

export interface Approach {
  object: THREE.Object3D;
  /** Poses and places the people listed in `visible`; all others are not
   * drawn. */
  update(people: Person[], visible: Int32Array, count: number): void;
  /**
   * For the `slot`th visible person of the last update: writes to `out` the
   * world transform that carries bind-space points held at the chest.
   */
  carryMatrix(slot: number, out: THREE.Matrix4): THREE.Matrix4;
  /** Bytes of animation texture. */
  textureBytes: number;
}

const tints = TINTS.map(hex => new THREE.Color(hex));
const position = new THREE.Vector3();
const scale = new THREE.Vector3(PERSON_SCALE, PERSON_SCALE, PERSON_SCALE);
const turn = new THREE.Quaternion();
const up = new THREE.Vector3(0, 1, 0);

function personMatrix(p: Person, out: THREE.Matrix4): THREE.Matrix4 {
  position.set(p.x, p.y, p.z);
  turn.setFromAxisAngle(up, p.yaw);
  return out.compose(position, turn, scale);
}

export function createInstanced(
  kind: 'bones' | 'vat' | 'shader',
  rig: Rig,
  bake: BoneBake,
  capacity: number,
  interpolate: boolean,
): Approach {
  let pose: PoseShader | undefined;
  let textureBytes = bake.texture.image.data!.byteLength;
  if (kind === 'vat') {
    const vat = bakeVertices(rig, bake);
    textureBytes = vat.bytes;
    pose = vatPose(vat, interpolate);
  }
  const geometry = kind === 'shader' ? withParts(rig) : rig.geometry;
  if (kind === 'shader') {
    textureBytes = 0;
    pose = proceduralPose();
  }
  const crowd = new WalkerCrowd({
    geometry,
    bake,
    capacity,
    interpolate,
    pose,
  });
  const clips = CLIP_NAMES.map(name => crowd.clip(name));
  const chest = rig.skeleton.bones.findIndex(b => b.name === 'chest');
  const matrix = new THREE.Matrix4();
  const held = new THREE.Matrix4();
  const carried: THREE.Matrix4[] = Array.from(
    {length: capacity},
    () => new THREE.Matrix4(),
  );

  return {
    object: crowd.mesh,
    textureBytes,
    update(people, visible, count) {
      crowd.begin();
      for (let slot = 0; slot < count; slot++) {
        const p = people[visible[slot]!]!;
        personMatrix(p, matrix);
        const frame = frameAt(clips[p.clip]!, p.phase);
        if (kind === 'shader') {
          // x: stride angle. y: how much the legs swing. z: arms forward.
          crowd.add(
            matrix,
            tints[p.tint]!,
            p.phase * Math.PI * 2,
            p.clip === CLIP_IDLE ? p.fade : 1 - p.fade,
            p.good >= 0 ? 1 : 0,
          );
        } else if (p.fade > 0) {
          crowd.add(
            matrix,
            tints[p.tint]!,
            frame,
            frameAt(clips[p.fadeClip]!, p.fadePhase),
            p.fade,
          );
        } else {
          crowd.add(matrix, tints[p.tint]!, frame);
        }
        if (p.good >= 0) {
          carried[slot]!.copy(matrix);
          if (kind !== 'shader') {
            carried[slot]!.multiply(boneMatrixAt(bake, chest, frame, held));
          }
        }
      }
      crowd.end();
    },
    carryMatrix: (slot, out) => out.copy(carried[slot]!),
  };
}

// --- Vertex animation textures -------------------------------------------

const VAT_WIDTH = 2048;

interface VertexBake {
  positions: THREE.DataTexture;
  normals: THREE.DataTexture;
  vertices: number;
  bytes: number;
}

/** Skins every vertex of one mesh on every baked frame, ahead of time. */
function bakeVertices(rig: Rig, bake: BoneBake): VertexBake {
  const g = rig.geometry;
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const index = g.getAttribute('skinIndex');
  const weight = g.getAttribute('skinWeight');
  const vertices = pos.count;
  const rows = bake.texture.image.height;
  const height = Math.ceil((vertices * rows) / VAT_WIDTH);
  const positions = new Float32Array(VAT_WIDTH * height * 4);
  const normals = new Float32Array(VAT_WIDTH * height * 4);
  const bones = Array.from({length: bake.bones}, () => new THREE.Matrix4());
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const sum = new THREE.Vector3();
  const sumNormal = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  for (let row = 0; row < rows; row++) {
    bones.forEach((m, b) => boneMatrixAt(bake, b, row, m));
    for (let i = 0; i < vertices; i++) {
      sum.set(0, 0, 0);
      sumNormal.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const w = weight.getComponent(i, k);
        if (w === 0) continue;
        const m = bones[index.getComponent(i, k)]!;
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        sum.addScaledVector(v, w);
        n.fromBufferAttribute(nor, i);
        tmp.copy(n).transformDirection(m);
        sumNormal.addScaledVector(tmp, w);
      }
      const at = (row * vertices + i) * 4;
      sum.toArray(positions, at);
      sumNormal.normalize().toArray(normals, at);
    }
  }
  const texture = (data: Float32Array): THREE.DataTexture => {
    const t = new THREE.DataTexture(
      data,
      VAT_WIDTH,
      height,
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    t.needsUpdate = true;
    return t;
  };
  return {
    positions: texture(positions),
    normals: texture(normals),
    vertices,
    bytes: positions.byteLength + normals.byteLength,
  };
}

function vatPose(vat: VertexBake, interpolate: boolean): PoseShader {
  const sample = (name: string, texture: string): string => /* glsl */ `
vec3 ${name}Row(int row) {
  int i = row * ${vat.vertices} + gl_VertexID;
  return texelFetch(${texture}, ivec2(i % ${VAT_WIDTH}, i / ${VAT_WIDTH}), 0).xyz;
}
vec3 ${name}() {
  int row = int(aFrames.x);
  vec3 v = ${
    interpolate
      ? `mix(${name}Row(row), ${name}Row(row + 1), fract(aFrames.x))`
      : `${name}Row(row)`
  };
  if (aFrames.z > 0.0) v = mix(v, ${name}Row(int(aFrames.y)), aFrames.z);
  return v;
}`;
  return {
    key: `vat:${vat.vertices}:${interpolate}`,
    uniforms: {
      uVatPosition: {value: vat.positions},
      uVatNormal: {value: vat.normals},
    },
    normal: 'crowdNormal()',
    position: 'crowdPosition()',
    glsl: /* glsl */ `
attribute vec3 aFrames;
uniform highp sampler2D uVatPosition;
uniform highp sampler2D uVatNormal;
mat4 crowdPose() { return mat4(1.0); }
${sample('crowdPosition', 'uVatPosition')}
${sample('crowdNormal', 'uVatNormal')}
`,
  };
}

// --- Arithmetic in the shader --------------------------------------------

/** Which swinging limb each vertex belongs to: 0 none, 1 and 2 the legs,
 * 3 and 4 the arms (left first). */
function withParts(rig: Rig): THREE.BufferGeometry {
  const g = rig.geometry.clone();
  const index = g.getAttribute('skinIndex');
  const parts = new Float32Array(index.count);
  for (let i = 0; i < index.count; i++) {
    const name = rig.skeleton.bones[index.getX(i)]!.name;
    const right = name.endsWith('R') ? 1 : 0;
    if (/^(upLeg|leg|foot|toe)/.test(name)) parts[i] = 1 + right;
    else if (/^(upperArm|foreArm|hand)/.test(name)) parts[i] = 3 + right;
  }
  g.setAttribute('part', new THREE.BufferAttribute(parts, 1));
  return g;
}

function proceduralPose(): PoseShader {
  return {
    key: 'procedural',
    uniforms: {},
    glsl: /* glsl */ `
attribute float part;
attribute vec3 aFrames;
mat4 crowdPose() {
  float angle = 0.0;
  float pivot = 0.0;
  float bob = 0.05 * abs(cos(aFrames.x)) * aFrames.y;
  float side = mod(part, 2.0) > 0.5 ? 1.0 : -1.0;
  if (part > 2.5) {
    pivot = 1.43;
    angle = mix(0.5 * side * sin(aFrames.x) * aFrames.y, -1.1, aFrames.z);
  } else if (part > 0.5) {
    pivot = 0.93;
    angle = -0.62 * side * sin(aFrames.x) * aFrames.y;
  }
  float c = cos(angle);
  float s = sin(angle);
  // A turn about the x axis through (0, pivot, 0).
  return mat4(
    1.0, 0.0, 0.0, 0.0,
    0.0, c, s, 0.0,
    0.0, -s, c, 0.0,
    0.0, pivot - c * pivot + bob, -s * pivot, 1.0);
}
`,
  };
}

// --- One SkinnedMesh each ------------------------------------------------

interface Body {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  actions: THREE.AnimationAction[];
  chest: THREE.Bone;
  chestInverse: THREE.Matrix4;
}

function tintedMaterial(color: THREE.Color): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({vertexColors: true});
  m.onBeforeCompile = shader => {
    shader.uniforms.uTint = {value: color};
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uTint;\nattribute float tintMask;',
      )
      .replace(
        '#include <color_vertex>',
        '#include <color_vertex>\nvColor.rgb *= mix(vec3(1.0), uTint, tintMask);',
      );
  };
  m.customProgramCacheKey = () => 'crowd:skinned';
  return m;
}

export function createSkinned(rig: Rig, capacity: number): Approach {
  const group = new THREE.Group();
  // update() refreshes the matrices of the people it poses, once each. Left
  // alone, the renderer would walk every bone again, hidden people included.
  group.updateMatrixWorld = () => {};
  const materials = tints.map(tintedMaterial);
  const chestIndex = rig.skeleton.bones.findIndex(b => b.name === 'chest');
  const bodies: Body[] = Array.from({length: capacity}, (_, i) => {
    const root = new THREE.Group();
    const bones = cloneBones(rig.skeleton.bones);
    root.add(bones[0]!);
    const mesh = new THREE.SkinnedMesh(
      rig.geometry,
      materials[i % materials.length]!,
    );
    mesh.bind(
      new THREE.Skeleton(bones, rig.skeleton.boneInverses),
      new THREE.Matrix4(),
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Culled by the caller, as every approach here is.
    mesh.frustumCulled = false;
    root.add(mesh);
    root.visible = false;
    group.add(root);
    const mixer = new THREE.AnimationMixer(root);
    const actions = CLIP_NAMES.map(name => {
      const action = mixer.clipAction(rig.clips.find(c => c.name === name)!);
      action.play();
      action.setEffectiveWeight(0);
      return action;
    });
    return {
      root,
      mixer,
      actions,
      chest: bones[chestIndex]!,
      chestInverse: rig.skeleton.boneInverses[chestIndex]!,
    };
  });
  const shown: Body[] = [];
  let live: Body[] = [];

  return {
    object: group,
    textureBytes: 0,
    update(people, visible, count) {
      for (const body of live) body.root.visible = false;
      shown.length = 0;
      for (let slot = 0; slot < count; slot++) {
        const i = visible[slot]!;
        const p = people[i]!;
        const body = bodies[i]!;
        for (let c = 0; c < body.actions.length; c++) {
          const action = body.actions[c]!;
          const weight =
            c === p.clip ? 1 - p.fade : c === p.fadeClip ? p.fade : 0;
          action.enabled = weight > 0;
          action.setEffectiveWeight(weight);
          const phase = c === p.clip ? p.phase : p.fadePhase;
          action.time = phase * action.getClip().duration;
        }
        body.mixer.update(0);
        body.root.position.set(p.x, p.y, p.z);
        body.root.rotation.y = p.yaw;
        body.root.scale.setScalar(PERSON_SCALE);
        body.root.visible = true;
        body.root.updateMatrixWorld(true);
        shown.push(body);
      }
      live = shown.slice();
    },
    carryMatrix: (slot, out) => {
      const body = shown[slot]!;
      return out.multiplyMatrices(body.chest.matrixWorld, body.chestInverse);
    },
  };
}

function cloneBones(source: THREE.Bone[]): THREE.Bone[] {
  const copies = source.map(b => {
    const c = new THREE.Bone();
    c.name = b.name;
    c.position.copy(b.position);
    c.quaternion.copy(b.quaternion);
    return c;
  });
  source.forEach((b, i) => {
    const parent = source.indexOf(b.parent as THREE.Bone);
    if (parent >= 0) copies[parent]!.add(copies[i]!);
  });
  return copies;
}

// --- What people carry ----------------------------------------------------

/** One instanced mesh per kind of good, held out in front of the chest. */
export function createGoods(capacity: number): {
  object: THREE.Group;
  update(
    approach: Approach,
    people: Person[],
    visible: Int32Array,
    count: number,
  ): void;
} {
  // In the rig's bind space: in front of the chest, at forearm height.
  const hold = (g: THREE.BufferGeometry) => g.translate(0, 1.18, 0.4);
  const kinds: [THREE.BufferGeometry, number][] = [
    // log
    [
      new THREE.CylinderGeometry(0.11, 0.11, 0.85, 8).rotateZ(Math.PI / 2),
      0x8a5a34,
    ],
    // rice bale
    [
      new THREE.CylinderGeometry(0.2, 0.2, 0.5, 10).rotateZ(Math.PI / 2),
      0xe3cc78,
    ],
    // stone
    [new THREE.DodecahedronGeometry(0.2), 0xb9bcc0],
    // charcoal
    [new THREE.BoxGeometry(0.42, 0.3, 0.3), 0x26262a],
    // plank
    [new THREE.BoxGeometry(0.9, 0.08, 0.24), 0xd9a766],
  ];
  const object = new THREE.Group();
  const meshes = kinds.map(([geometry, color]) => {
    const mesh = new THREE.InstancedMesh(
      hold(geometry),
      new THREE.MeshLambertMaterial({color}),
      capacity,
    );
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    object.add(mesh);
    return mesh;
  });
  const m = new THREE.Matrix4();
  const used = new Int32Array(meshes.length);
  return {
    object,
    update(approach, people, visible, count) {
      used.fill(0);
      for (let slot = 0; slot < count; slot++) {
        const p = people[visible[slot]!]!;
        if (p.good < 0 || p.clip !== CLIP_CARRY) continue;
        approach.carryMatrix(slot, m);
        meshes[p.good]!.setMatrixAt(used[p.good]!++, m);
      }
      meshes.forEach((mesh, k) => {
        const n = used[k]!;
        mesh.count = n;
        mesh.instanceMatrix.clearUpdateRanges();
        if (n === 0) return;
        mesh.instanceMatrix.addUpdateRange(0, n * 16);
        mesh.instanceMatrix.needsUpdate = true;
      });
    },
  };
}
