/**
 * Draws the wandering wild animals (wildlife/wander.ts says where they are
 * and what they do): one instanced crowd for each kind, as the people are.
 * Only those in view, and on ground the viewer has seen, cost anything.
 */
import * as THREE from 'three';
import type {MapSnapshot} from '../../protocol/messages.ts';
import {fogged, type Fog} from '../fog.ts';
import {heightAt} from '../heights.ts';
import {frameAt} from '../walker/bakeBones.ts';
import {WalkerCrowd} from '../walker/walkerCrowd.ts';
import {
  CLIP_OF,
  tilesPerUnit,
  WILD_KINDS,
  type WildKind,
} from '../wildlife/kinds.ts';
import type {Wild} from '../wildlife/wander.ts';
import {patchArt} from './artMaterial.ts';
import type {ArtAtlas} from './atlas.ts';
import type {WildlifeKit} from './wildlifeKit.ts';

/** Most of a kind there can be at once. */
const CAPACITY = 24;
/** Dulls the pack's bright coats a little, to sit with the ground's earth
 * and grass (linear light). */
const COAT = new THREE.Color().setRGB(
  0.76,
  0.68,
  0.62,
  THREE.LinearSRGBColorSpace,
);
/** A bound round one, in tiles: a stag with its head up is two tiles long. */
const REACH = 1.3;

export class WildlifeLayer {
  readonly group = new THREE.Group();
  #crowds = new Map<WildKind, WalkerCrowd>();
  #matrix = new THREE.Matrix4();
  #at = new THREE.Vector3();
  #turn = new THREE.Quaternion();
  #scale = new THREE.Vector3();
  #sphere = new THREE.Sphere(new THREE.Vector3(), REACH);
  #white = new THREE.Color(1, 1, 1);

  constructor(kit: WildlifeKit | undefined, atlas: ArtAtlas, fog: Fog) {
    for (const kind of WILD_KINDS) {
      const model = kit?.get(kind);
      if (!model) continue;
      const material = new THREE.MeshLambertMaterial({
        vertexColors: true,
        color: COAT,
      });
      const crowd = new WalkerCrowd({
        geometry: model.geometry,
        bake: model.bake,
        capacity: CAPACITY,
        material,
      });
      // After the crowd, which sets the shader's patch rather than adding
      // to it.
      patchArt(material, atlas);
      fogged(material, fog);
      crowd.mesh.visible = false;
      this.group.add(crowd.mesh);
      this.#crowds.set(kind, crowd);
    }
  }

  /** Whether any kind has art: with none, nothing need be stepped. */
  get any(): boolean {
    return this.#crowds.size > 0;
  }

  frame(
    animals: readonly Wild[],
    map: MapSnapshot,
    fog: Fog,
    frustum: THREE.Frustum,
  ): void {
    for (const crowd of this.#crowds.values()) crowd.begin();
    for (const a of animals) {
      const crowd = this.#crowds.get(a.kind);
      if (!crowd) continue;
      // Not where the viewer has never been.
      if (!fog.hasSeen(a.x | 0, a.z | 0)) continue;
      const y = heightAt(map, a.x, a.z);
      this.#sphere.center.set(a.x, y + 0.3, a.z);
      if (!frustum.intersectsSphere(this.#sphere)) continue;
      const clip = crowd.clip(CLIP_OF[a.pose]);
      const row = frameAt(clip, a.poseTime / clip.duration);
      let fadeRow = 0;
      if (a.fade > 0) {
        const old = crowd.clip(CLIP_OF[a.before]);
        fadeRow = Math.floor(frameAt(old, a.beforeTime / old.duration));
      }
      this.#matrix.compose(
        this.#at.set(a.x, y, a.z),
        this.#turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, a.yaw),
        this.#scale.setScalar(tilesPerUnit(a.kind)),
      );
      crowd.add(this.#matrix, this.#white, row, fadeRow, a.fade);
    }
    for (const crowd of this.#crowds.values()) {
      crowd.end();
      crowd.mesh.visible = crowd.mesh.count > 0;
    }
  }

  dispose(): void {
    for (const crowd of this.#crowds.values()) crowd.dispose();
  }
}
