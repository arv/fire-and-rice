/** The people stand still while the game is paused, and keep the game's pace. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {SAB_BYTES, SabReader, SabWriter} from '../protocol/sabLayout.ts';
import type {UnitRow} from '../protocol/sabLayout.ts';
import * as Action from '../sim/ids/unitActionEnum.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {blankMap} from '../sim/map.ts';
import type {PeopleLayer, UnitSeen} from './art/peopleLayer.ts';
import {Fog} from './fog.ts';
import type {GoodsLayer} from './goodsLayer.ts';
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

/** As much of the art's people as the frame needs, telling `seen` of each. */
function layer(
  seen: (unit: UnitSeen, dt: number) => void = () => {},
): PeopleLayer {
  return {
    group: new THREE.Group(),
    heights: () => ({bar: 0.6, middle: 0.24}),
    footing: () => null,
    begin: () => {},
    end: () => {},
    add: seen,
  } as Partial<PeopleLayer> as PeopleLayer;
}
/** Nobody here carries anything. */
const goods = {} as GoodsLayer;

/** One unit drawn for two seconds of wall time at `pace`. Over the second of
 * them: the tiles its feet are told to cover, or at work the time its clip is
 * told has passed. */
function after(pace: number, walking: boolean): number {
  const map = blankMap(64);
  const fog = new Fog(64, 0);
  let told = 0;
  const people = new People(
    map,
    fog,
    0,
    layer((unit, dt) => {
      told += unit.moving ? unit.speed * dt : dt;
    }),
  );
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
  // Measured once under way: how it sets off is the same at any pace.
  let start = told;
  for (let n = 1; n <= 40; n++) {
    now += 50;
    writer.publish([row(x(n), action)], 1 + n);
    reader.poll(now);
    people.frame(reader, now, frustum, goods, pace, now * pace);
    if (n === 20) start = told;
  }
  return told - start;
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

/** One unit drawn at 60 frames a second while the sim, at 20 ticks a
 * second, puts it where `at` says each tick; `seen` is told each frame. */
function drive(
  ticks: number,
  at: (tick: number) => Partial<UnitRow>,
  seen: (people: People, frame: number) => void,
): void {
  const map = blankMap(64);
  const fog = new Fog(64, 0);
  const people = new People(map, fog, 0, layer());
  const buffer = new ArrayBuffer(SAB_BYTES);
  const writer = new SabWriter(buffer);
  const reader = new SabReader(buffer);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().makeOrthographic(-100, 100, 100, -100, -100, 100),
  );
  let now = 0;
  let frame = 0;
  for (let tick = 0; tick < ticks; tick++) {
    writer.publish([{...row(20, Action.walk), ...at(tick)}], tick + 1);
    for (let f = 0; f < 3; f++) {
      now += 50 / 3;
      reader.poll(now);
      people.frame(reader, now, frustum, goods, 1, now);
      seen(people, frame++);
    }
  }
}

const angle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

describe('a person who changes direction', () => {
  // East along a row of tiles, a walker's pace a tick, and then round a
  // corner to the south (the sim's 90 degrees, at the middle of a tile).
  const step = 0.075;
  const corner = 60;
  const walk = (tick: number): Partial<UnitRow> =>
    tick < corner
      ? {x: 10.5 + tick * step, y: 20.5}
      : {x: 10.5 + corner * step, y: 20.5 + (tick - corner) * step};

  it('turns smoothly: eased in and out, never at a jerk', () => {
    const headings: number[] = [];
    drive(corner + 40, walk, people => headings.push(people.headingOf(1)!));
    const dt = 1 / 60;
    const east = Math.PI / 2;
    const south = 0;
    // Settled on the way east before the corner.
    expect(Math.abs(angle(headings[corner * 3 - 1]! - east))).toBeLessThan(
      0.02,
    );
    let fastest = 0;
    let sharpest = 0;
    let rate = 0;
    for (let i = corner * 3 - 30; i < headings.length; i++) {
      const now = angle(headings[i]! - headings[i - 1]!) / dt;
      fastest = Math.max(fastest, Math.abs(now));
      sharpest = Math.max(sharpest, Math.abs(now - rate) / dt);
      rate = now;
      // Never past the new way, the long way round.
      expect(angle(headings[i]! - south)).toBeGreaterThan(-0.05);
    }
    // A quarter turn over a good part of a second, not a snap: the old
    // easing turned at up to 22 radians a second, and gathered that pace in
    // a single frame (over 1000 radians a second each second).
    expect(fastest).toBeLessThan(5);
    expect(sharpest).toBeLessThan(45);
    // And it gets there.
    expect(Math.abs(angle(headings.at(-1)! - south))).toBeLessThan(0.02);
  });

  it('is drawn round the corner, not along both sides of it', () => {
    let nearest = Infinity;
    const cornerX = 10.5 + corner * step;
    drive(corner + 40, walk, people => {
      const at = people.drawn[0];
      if (at)
        nearest = Math.min(nearest, Math.hypot(at.x - cornerX, at.z - 20.5));
    });
    expect(nearest).toBeGreaterThan(0.03);
    expect(nearest).toBeLessThan(0.2);
  });

  it('does not turn or set off when its neighbours nudge it', () => {
    const headings: number[] = [];
    // A soldier standing in a crowd, pushed a little this way and that each
    // tick (sim/systems/separation.ts).
    drive(
      80,
      tick => ({
        kind: U.ashigaru,
        action: Action.idle,
        x: 20.5 + 0.04 * Math.sin(tick * 1.7),
        y: 20.5 + 0.04 * Math.cos(tick * 2.3),
      }),
      (people, frame) => {
        if (frame > 3) headings.push(people.headingOf(1)!);
      },
    );
    expect(Math.max(...headings) - Math.min(...headings)).toBeLessThan(1e-9);
  });
});
