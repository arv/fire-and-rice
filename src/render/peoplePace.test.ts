/** The people stand still while the game is paused, and keep the game's pace. */
import * as THREE from 'three';
import {describe, expect, it} from 'vitest';
import {
  pileFlags,
  SAB_BYTES,
  SabReader,
  SabWriter,
} from '../protocol/sabLayout.ts';
import type {UnitRow} from '../protocol/sabLayout.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as PathLevel from '../sim/ids/pathLevelEnum.ts';
import * as Pile from '../sim/ids/pileIdEnum.ts';
import * as Action from '../sim/ids/unitActionEnum.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {blankMap} from '../sim/map.ts';
import type {PeopleLayer, UnitSeen} from './art/peopleLayer.ts';
import {Fog} from './fog.ts';
import type {GoodsLayer} from './goodsLayer.ts';
import {People} from './people.ts';
import type {Piles} from './pileSlot.ts';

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
  secondGood: 0,
  secondCount: 0,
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

/** One unit, or several, drawn at 60 frames a second while the sim, at 20
 * ticks a second, puts each where `at` says each tick; `seen` is told each
 * frame. The tiles of `worn` are trodden to a trail, and `piles` are the
 * buildings' piles. */
function drive(
  ticks: number,
  at: (tick: number) => Partial<UnitRow> | readonly Partial<UnitRow>[],
  seen: (people: People, frame: number) => void,
  worn: readonly (readonly [x: number, y: number])[] = [],
  piles?: Piles,
): void {
  const map = blankMap(64);
  for (const [x, y] of worn) map.pathLevel[y * map.size + x] = PathLevel.trail;
  const fog = new Fog(64, 0);
  const people = new People(map, fog, 0, layer());
  if (piles) people.usePiles(piles, () => 0.1);
  const buffer = new ArrayBuffer(SAB_BYTES);
  const writer = new SabWriter(buffer);
  const reader = new SabReader(buffer);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().makeOrthographic(-100, 100, 100, -100, -100, 100),
  );
  let now = 0;
  let frame = 0;
  for (let tick = 0; tick < ticks; tick++) {
    const rows = [at(tick)].flat();
    writer.publish(
      rows.map(unit => ({...row(20, Action.walk), ...unit})),
      tick + 1,
    );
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

describe('a person who walks where the ground is worn', () => {
  // A carrier's pace a tick.
  const step = 0.0675;
  type Walk = (tick: number) => Partial<UnitRow>;
  type Tiles = readonly (readonly [x: number, y: number])[];
  const east: Walk = tick => ({x: 10.5 + tick * step, y: 20.5});
  /** Diagonally to the middle of the tile (14, 20), and west from there. */
  const turning: Walk = tick =>
    tick < 40
      ? {
          x: 14.5 + (40 - tick) * step * Math.SQRT1_2,
          y: 20.5 + (40 - tick) * step * Math.SQRT1_2,
        }
      : {x: 14.5 - (tick - 40) * step, y: 20.5};
  const row = (from: number, to: number): Tiles =>
    Array.from({length: to - from + 1}, (_, n) => [from + n, 20] as const);

  /** Where it is drawn each frame, and how fast it is drawn going there as
   * a share of the pace the sim walks it at. */
  function walked(
    walk: Walk,
    worn: Tiles,
  ): {x: number; z: number; pace: number}[] {
    const out: {x: number; z: number; pace: number}[] = [];
    drive(
      120,
      walk,
      people => {
        const {x, z} = people.drawn[0]!;
        const last = out.at(-1);
        const pace = last
          ? (Math.hypot(x - last.x, z - last.z) * 60) / (step * 20)
          : 1;
        out.push({x, z, pace});
      },
      worn,
    );
    return out;
  }

  it('is not moved by a lone worn tile, nor by a track it crosses', () => {
    const column: Tiles = Array.from({length: 9}, (_, n) => [14, 16 + n]);
    for (const [walk, worn] of [
      [east, [[14, 20]]],
      [turning, [[14, 20]]],
      [east, column],
    ] as const) {
      const open = walked(walk, []);
      const over = walked(walk, worn);
      for (let i = 0; i < open.length; i++) {
        expect(over[i]!.x).toBeCloseTo(open[i]!.x, 6);
        expect(over[i]!.z).toBeCloseTo(open[i]!.z, 6);
      }
    }
  });

  it('goes steadily down a track, straight or slanting', () => {
    const slant: Tiles = Array.from({length: 14}, (_, n) => [8 + n, 18 + n]);
    const down: Walk = tick => ({
      x: 10.5 + tick * step * Math.SQRT1_2,
      y: 20.5 + tick * step * Math.SQRT1_2,
    });
    for (const [walk, worn] of [
      [east, row(8, 22)],
      [down, slant],
    ] as const) {
      const frames = walked(walk, worn).slice(60);
      for (let i = 1; i < frames.length; i++) {
        const {pace} = frames[i]!;
        expect(pace).toBeGreaterThan(0.9);
        expect(pace).toBeLessThan(1.1);
        // No quicker or slower from one frame to the next than a walker
        // gets in a tenth of a second.
        expect(Math.abs(pace - frames[i - 1]!.pace)).toBeLessThan(0.03);
      }
    }
  });

  it('is neither held back nor hurried where a track ends', () => {
    // Off the end of a track, and on to the end of one. The frames of
    // setting off are left out.
    for (const worn of [row(8, 14), row(14, 22)]) {
      for (const {pace} of walked(east, worn).slice(60)) {
        expect(pace).toBeGreaterThan(0.85);
        expect(pace).toBeLessThan(1.15);
      }
    }
  });
});

describe('a carrier on its way to a pile', () => {
  const step = 0.0675;
  /** A pile at the door on the tile (20, 20), with a place to stand at it. */
  const piles: Piles = {
    slot(
      doorX,
      doorY,
      _pile,
      _good,
      _index,
      _more,
      _fromX,
      _fromZ,
      _place,
      out,
    ) {
      out.x = doorX + 0.5;
      out.y = 0;
      out.z = doorY + 0.2;
      out.turn = 0;
      out.standX = doorX + 0.5;
      out.standZ = doorY + 0.6;
      out.heading = Math.PI;
      return true;
    },
    correct() {},
  };
  /** East along a row towards the door, and somebody coming the other way
   * whom it meets at tick 50, some two and a half tiles short of the door.
   * Its rows name the pile from four tiles off (PILE_APPROACH), if `sent`. */
  const meeting =
    (sent: boolean) =>
    (tick: number): Partial<UnitRow>[] => {
      const x = 14.5 + tick * step;
      const far = 20.5 - x;
      return [
        {
          x,
          y: 20.5,
          ...(sent && far <= 4
            ? {
                carryGood: Good.log,
                flags: pileFlags(Pile.outputs),
                facing: 64,
                targetDist: Math.round(far * 8),
              }
            : {}),
        },
        {id: 2, x: 14.5 + (100 - tick) * step, y: 20.5},
      ];
    };
  /** How fast it is drawn going each frame from four tiles off the door, as
   * a share of the pace the sim walks it at. */
  function paces(sent: boolean): number[] {
    const out: number[] = [];
    let last: {x: number; z: number} | undefined;
    drive(
      64,
      meeting(sent),
      (people, frame) => {
        const at = people.drawn.find(unit => unit.id === 1)!;
        if (last && frame >= 31 * 3) {
          out.push(
            (Math.hypot(at.x - last.x, at.z - last.z) * 60) / (step * 20),
          );
        }
        last = {x: at.x, z: at.z};
      },
      [],
      piles,
    );
    return out;
  }

  it('comes on to a slanting track by the pile no faster than elsewhere', () => {
    // Worn as a town's first carriers wear it: down a slant, a step north,
    // and west to the door on the tile (11, 18). The painted track cuts the
    // step's corner a third of a tile from where the sim walks.
    const worn = [
      [15, 20],
      [14, 19],
      [13, 19],
      [13, 18],
      [12, 18],
      [11, 18],
    ] as const;
    // Slanting to (14.5, 19.5), west a tile, slanting to (12.5, 18.5), west.
    const legs = [
      [16.5, 21.5],
      [14.5, 19.5],
      [13.5, 19.5],
      [12.5, 18.5],
      [11.5, 18.5],
    ] as const;
    const route: [number, number][] = [];
    for (let leg = 1; leg < legs.length; leg++) {
      const [fromX, fromY] = legs[leg - 1]!;
      const [toX, toY] = legs[leg]!;
      const steps = Math.round(Math.hypot(toX - fromX, toY - fromY) / step);
      for (let n = 0; n < steps; n++) {
        route.push([
          fromX + ((toX - fromX) * n) / steps,
          fromY + ((toY - fromY) * n) / steps,
        ]);
      }
    }
    const walk = (tick: number): Partial<UnitRow> => {
      const [x, y] = route[tick]!;
      const dx = 11.5 - x;
      const dy = 18.5 - y;
      const sent = Math.abs(dx) <= 4 && Math.abs(dy) <= 4;
      return {
        x,
        y,
        ...(sent
          ? {
              carryGood: Good.log,
              flags: pileFlags(Pile.outputs),
              facing:
                Math.round((Math.atan2(dx, dy) / (2 * Math.PI)) * 256) & 255,
              targetDist: Math.round(Math.hypot(dx, dy) * 8),
            }
          : {}),
      };
    };
    // With no pile named, and with one: no more of its pace made up than
    // anybody walking makes up (SHORE_CATCH_UP in people.ts).
    for (const named of [undefined, piles]) {
      let last: {x: number; z: number} | undefined;
      let fastest = 0;
      drive(
        route.length,
        walk,
        (people, frame) => {
          const at = people.drawn[0]!;
          if (last && frame > 60) {
            fastest = Math.max(
              fastest,
              (Math.hypot(at.x - last.x, at.z - last.z) * 60) / (step * 20),
            );
          }
          last = {x: at.x, z: at.z};
        },
        worn,
        named,
      );
      expect(fastest).toBeLessThan(1.41);
      // And still at the pile before the sim has it at the door.
      if (named) {
        expect(last!.x).toBeCloseTo(11.5, 2);
        expect(last!.z).toBeCloseTo(18.6, 2);
      }
    }
  });

  it('makes room for one it meets as any walker does, without a lurch', () => {
    // Stepping to the side at four tenths of its pace (SHORE_CATCH_UP)
    // makes it a twelfth quicker, and no more; nor is it held back.
    for (const sent of [false, true]) {
      const drawn = paces(sent);
      for (let i = 1; i < drawn.length; i++) {
        expect(drawn[i]).toBeGreaterThan(0.95);
        expect(drawn[i]).toBeLessThan(1.1);
        expect(Math.abs(drawn[i]! - drawn[i - 1]!)).toBeLessThan(0.1);
      }
    }
  });
});
