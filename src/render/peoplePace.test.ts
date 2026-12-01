/** The people stand still while the game is paused, and keep the game's pace. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {SAB_BYTES, SabReader, SabWriter} from '../protocol/sabLayout.ts';
import type {UnitRow} from '../protocol/sabLayout.ts';
import * as Action from '../sim/ids/unitActionEnum.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {blankMap} from '../sim/map.ts';
import {Fog} from './fog.ts';
import {GoodsLayer} from './goodsLayer.ts';
import {People} from './people.ts';

const row = (x: number, action: number): UnitRow => ({
  id: 1,
  x,
  y: 20,
  maxHp: 40,
  kind: U.settler,
  owner: 0,
  hpPct: 255,
  action,
  order: 0,
  profession: 0,
  carryGood: 0,
  carryCount: 0,
  rank: 0,
  ammo: 0,
  facing: 0,
  targetDist: 0,
  flags: 0,
});

/** One unit drawn for a second of wall time at `pace`; its phase after. */
function after(pace: number, walking: boolean): number {
  const map = blankMap(64);
  const fog = new Fog(64, 0);
  const people = new People(map, fog, 0);
  const goods = new GoodsLayer(fog);
  const buffer = new ArrayBuffer(SAB_BYTES);
  const writer = new SabWriter(buffer);
  const reader = new SabReader(buffer);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().makeOrthographic(-100, 100, 100, -100, -100, 100),
  );
  const action = walking ? Action.walk : Action.work;
  writer.publish([row(20, action)], 1);
  let now = 0;
  reader.poll(now);
  // A snapshot every 50 ms of wall time, as the sim sends them: a walker
  // covers a tile in that time at normal speed, and `pace` times as far
  // when the game runs faster.
  const x = (n: number): number => 20 + (walking ? pace : 0) * n * 0.1;
  people.frame(reader, now, frustum, goods, pace, now);
  const start = people.phaseOf(1)!;
  for (let n = 1; n <= 20; n++) {
    now += 50;
    writer.publish([row(x(n), action)], 1 + n);
    reader.poll(now);
    people.frame(reader, now, frustum, goods, pace, now * pace);
  }
  return people.phaseOf(1)! - start;
}

describe('people at the game’s pace', () => {
  it('stand frozen mid-stride while the game is paused', () => {
    expect(after(0, true)).toBe(0);
    expect(after(0, false)).toBe(0);
  });

  it('work twice as fast at twice the speed', () => {
    const normal = after(1, false);
    expect(normal).toBeGreaterThan(0);
    expect(after(2, false)).toBeCloseTo(2 * normal, 5);
  });

  it('take the same strides per tile however fast the game runs', () => {
    const normal = after(1, true);
    expect(normal).toBeGreaterThan(0);
    // Twice the ground in the same wall time: twice the strides.
    expect(after(2, true)).toBeCloseTo(2 * normal, 1);
  });
});
