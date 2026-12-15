/** Footprints as the people are drawn: asked of whoever was drawn, whatever
 * design they were drawn in a moment before. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {NO_GOOD} from '../../sim/defs/goods.ts';
import * as Job from '../../sim/ids/professionIdEnum.ts';
import * as Action from '../../sim/ids/unitActionEnum.ts';
import * as U from '../../sim/ids/unitTypeIdEnum.ts';
import type {Fog} from '../fog.ts';
import type {GoodsLayer} from '../goodsLayer.ts';
import type {BakedClip, BoneBake} from '../walker/bakeBones.ts';
import type {ArtAtlas} from './atlas.ts';
import {PeopleLayer, type UnitSeen} from './peopleLayer.ts';
import type {PersonModel, UnitKit} from './unitKit.ts';

const BONES = 2;
const FRAMES = 8;

/** A bake of these clips, each a second of standing still. */
function bake(names: readonly string[]): BoneBake {
  const clips: BakedClip[] = names.map((name, i) => ({
    name,
    start: i * (FRAMES + 1),
    frames: FRAMES,
    duration: 1,
  }));
  const rows = names.length * (FRAMES + 1);
  const data = new Float32Array(BONES * 3 * 4 * rows);
  // Every bone at rest: the identity's top three rows.
  for (let at = 0; at < data.length; at += 12) {
    data[at] = 1;
    data[at + 5] = 1;
    data[at + 10] = 1;
  }
  const texture = new THREE.DataTexture(data, BONES * 3, rows);
  return {texture, clips, bones: BONES};
}

/** The gaits each kind has, both strides of each, as clips.ts bakes them. */
const strides = (...gaits: string[]): string[] =>
  gaits.flatMap(g => [g, `${g}+`]);

function person(key: string, clips: readonly string[]): PersonModel {
  const sole = (x: number, bone: number) => ({
    bone,
    at: new THREE.Vector3(x, 0, 0),
  });
  return {
    key,
    geometry: new THREE.BufferGeometry(),
    others: [],
    bake: bake(clips),
    chest: 0,
    hand: 0,
    handAt: new THREE.Vector3(),
    hold: {bone: 0, at: new THREE.Vector3(), aside: 0},
    feet: [sole(0.1, 0), sole(-0.1, 1)],
    anchors: {} as PersonModel['anchors'],
    triangles: 0,
  };
}

/** The ashigaru with every stride baked. */
const ARMED = [...strides('walk', 'run', 'charge'), 'idle'];

function layer(armed: readonly string[] = ARMED): PeopleLayer {
  const people = new Map<string, PersonModel>([
    [
      'carrier',
      person('carrier', [...strides('walk', 'run', 'haul', 'haulRun'), 'idle']),
    ],
    ['ashigaru', person('ashigaru', armed)],
  ]);
  const kit = {
    people,
    horses: {coats: [], bake: bake(['walk']), back: 0},
    boat: new THREE.BufferGeometry(),
    rein: new THREE.BufferGeometry(),
    arrow: new THREE.BufferGeometry(),
  } as unknown as UnitKit;
  const atlas = {needsCut: () => false} as unknown as ArtAtlas;
  return new PeopleLayer(kit, atlas, {uniforms: {}} as unknown as Fog);
}

const seen = (more: Partial<UnitSeen>): UnitSeen => ({
  id: 7,
  kind: U.settler,
  profession: Job.none,
  tint: new THREE.Color(),
  x: 0,
  floor: 0,
  z: 0,
  heading: 0,
  moving: true,
  speed: 3,
  action: Action.walk,
  ability: false,
  cooling: false,
  attacking: false,
  health: 255,
  good: NO_GOOD,
  count: 0,
  ...more,
});

const goods = {} as GoodsLayer;
const DT = 1 / 30;

describe('footing', () => {
  it('follows one whose design changes in the middle of a long stride', () => {
    const art = layer();
    // A settler running with a load, at its longest stride…
    for (let i = 0; i < 60; i++) {
      art.begin();
      art.add(seen({clip: 'haul'}), DT, goods);
      expect(art.footing(7, false, 0)).not.toBeNull();
    }
    // …is armed, and runs on as a spearman while the haul fades out.
    for (let i = 0; i < 10; i++) {
      art.begin();
      art.add(seen({kind: U.ashigaru}), DT, goods);
      const footing = art.footing(7, false, 0);
      expect(footing).not.toBeNull();
      for (const foot of footing!.feet) {
        expect(Number.isFinite(foot.ahead)).toBe(true);
        expect(Number.isFinite(foot.left)).toBe(true);
      }
    }
  });

  it('asks no long stride of a design that has not got one', () => {
    // A spearman baked with only the short run.
    const art = layer(['walk', 'walk+', 'run', 'charge', 'idle']);
    for (let i = 0; i < 60; i++) {
      art.begin();
      art.add(seen({clip: 'haul'}), DT, goods);
      art.footing(7, false, 0);
    }
    // Long past the fade out of the haul, still at a run.
    for (let i = 0; i < 30; i++) {
      art.begin();
      art.add(seen({kind: U.ashigaru}), DT, goods);
      expect(art.footing(7, false, 0)).not.toBeNull();
    }
  });
});
