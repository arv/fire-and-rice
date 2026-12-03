/**
 * Bakes skeletal clips into a bone animation texture.
 *
 * Every frame of every clip is one row; every bone is three RGBA texels in
 * that row — the top three rows of `bone.matrixWorld * boneInverse`, which
 * is the whole of what skinning needs. The texture depends on the skeleton
 * and the clips only, never on a mesh, so every character that shares a
 * skeleton (as one asset pack's do) shares one texture.
 *
 * Each clip is followed by one extra row repeating its first, so the row
 * after any frame is always the right one to blend towards: the shader needs
 * to know nothing about clips, however many there are.
 */
import * as THREE from 'three';

export interface BakedClip {
  name: string;
  /** First row of this clip in the texture. */
  start: number;
  /** Frames in its loop. The row at `start + frames` repeats the first. */
  frames: number;
  /** Seconds. */
  duration: number;
}

export interface BoneBake {
  texture: THREE.DataTexture;
  clips: BakedClip[];
  bones: number;
}

export const BAKE_FPS = 30;

/** A clip made by posing the skeleton by hand, a frame at a time. */
export interface PosedClip {
  name: string;
  /** Seconds. */
  duration: number;
  /** Frames a second it is baked at, if not BAKE_FPS: more for a clip that
   * is blended in unsmoothed (the shader steps the second of two rows). */
  fps?: number;
  /** Pose the skeleton at `t` cycles into the clip, 0..1. */
  pose: (t: number) => void;
}

/**
 * `root` holds the bone hierarchy and must sit at the origin with no
 * transform of its own; `skeleton.bones` give the texture its column order,
 * which has to match the mesh's `skinIndex` attribute. Clips may be the
 * model's own or posed by hand. The skeleton is left posed on the last baked
 * frame.
 */
export function bakeBones(
  root: THREE.Object3D,
  skeleton: THREE.Skeleton,
  clips: readonly (THREE.AnimationClip | PosedClip)[],
  fps = BAKE_FPS,
): BoneBake {
  const mixer = new THREE.AnimationMixer(root);
  const bake = bakePoses(
    root,
    skeleton,
    clips.map(clip => {
      if (!(clip instanceof THREE.AnimationClip)) return clip;
      return {
        name: clip.name,
        duration: clip.duration,
        pose: (t: number) => {
          // Played afresh each frame: a clip posed by hand in between may
          // have moved any bone.
          mixer.stopAllAction();
          mixer.clipAction(clip).play();
          mixer.setTime(t * clip.duration);
        },
      };
    }),
    fps,
  );
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  return bake;
}

/** The same for clips posed by hand. */
export function bakePoses(
  root: THREE.Object3D,
  skeleton: THREE.Skeleton,
  clips: readonly PosedClip[],
  fps = BAKE_FPS,
): BoneBake {
  const bones = skeleton.bones.length;
  const baked: BakedClip[] = [];
  let rows = 0;
  for (const clip of clips) {
    const frames = Math.max(1, Math.round(clip.duration * (clip.fps ?? fps)));
    baked.push({
      name: clip.name,
      start: rows,
      frames,
      duration: clip.duration,
    });
    rows += frames + 1;
  }

  const width = bones * 3;
  const data = new Float32Array(width * rows * 4);
  const m = new THREE.Matrix4();
  clips.forEach((clip, c) => {
    const {start, frames} = baked[c]!;
    for (let f = 0; f <= frames; f++) {
      clip.pose((f % frames) / frames);
      root.updateMatrixWorld(true);
      for (let b = 0; b < bones; b++) {
        m.multiplyMatrices(
          skeleton.bones[b]!.matrixWorld,
          skeleton.boneInverses[b]!,
        );
        const e = m.elements; // column-major
        const at = ((start + f) * width + b * 3) * 4;
        for (let r = 0; r < 3; r++) {
          data[at + r * 4] = e[r]!;
          data[at + r * 4 + 1] = e[r + 4]!;
          data[at + r * 4 + 2] = e[r + 8]!;
          data[at + r * 4 + 3] = e[r + 12]!;
        }
      }
    }
  });

  const texture = new THREE.DataTexture(
    data,
    width,
    rows,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  texture.needsUpdate = true;
  return {texture, clips: baked, bones};
}

/**
 * Reads one bone's skinning matrix back out of the bake (nearest row below
 * `frame`). This is how things held by a person follow the animation
 * without a skeleton existing at run time: multiply the person's matrix by
 * this, then by the item's transform in the mesh's bind space.
 */
export function boneMatrixAt(
  bake: BoneBake,
  bone: number,
  frame: number,
  out: THREE.Matrix4,
): THREE.Matrix4 {
  const d = bake.texture.image.data as Float32Array;
  const at = (Math.floor(frame) * bake.bones * 3 + bone * 3) * 4;
  return out.set(
    d[at]!,
    d[at + 1]!,
    d[at + 2]!,
    d[at + 3]!,
    d[at + 4]!,
    d[at + 5]!,
    d[at + 6]!,
    d[at + 7]!,
    d[at + 8]!,
    d[at + 9]!,
    d[at + 10]!,
    d[at + 11]!,
    0,
    0,
    0,
    1,
  );
}

/** The (fractional) texture row for a clip at `phase` cycles. */
export function frameAt(clip: BakedClip, phase: number): number {
  return clip.start + (phase - Math.floor(phase)) * clip.frames;
}
