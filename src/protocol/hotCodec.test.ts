import {describe, expect, it} from 'vitest';
import {Rng} from '../shared/rng';
import {createWorld} from '../sim/create';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import {tickWorld, type PlayerCommand} from '../sim/tick';
import {spawnUnit, walkableTilesNear, type World} from '../sim/world';
import {HotDecoder, HotEncoder} from './hotCodec';
import type {UnitRow} from './sabLayout';
import {unitRows} from './snapshot';
import {decodeState} from './state';

/** The tolerance the codec promises, and a hair for float rounding. */
const TOLERANCE = 1 / 32 + 1 / 1024;

function row(id: number, patch: Partial<UnitRow> = {}): UnitRow {
  return {
    id,
    x: 1,
    y: 2,
    maxHp: 480,
    kind: 7,
    owner: 3,
    hpPct: 200,
    action: 1,
    order: 4,
    profession: 2,
    carryGood: 27,
    carryCount: 10,
    secondGood: 0,
    secondCount: 0,
    rank: 4,
    ammo: 3,
    facing: 255,
    targetDist: 12,
    flags: 1,
    ...patch,
  };
}

/** Every unit, every byte, and positions within tolerance. */
function expectSame(got: UnitRow[], want: UnitRow[]): void {
  const byId = new Map(got.map(u => [u.id, u]));
  expect(got.length).toBe(want.length);
  for (const w of want) {
    const g = byId.get(w.id)!;
    expect({...g, x: 0, y: 0}).toEqual({...w, x: 0, y: 0});
    expect(Math.abs(g.x - w.x)).toBeLessThanOrEqual(TOLERANCE);
    expect(Math.abs(g.y - w.y)).toBeLessThanOrEqual(TOLERANCE);
  }
}

function link(): (tick: number, rows: UnitRow[]) => UnitRow[] {
  const encoder = new HotEncoder();
  const decoder = new HotDecoder();
  return (tick, rows) => decoder.decode(encoder.encode(tick, rows))!.units;
}

describe('the hot frame', () => {
  it('carries every field, 32-bit ids and 16-bit hit points', () => {
    const send = link();
    const rows = [
      row(1, {x: 12.5, y: 0.25}),
      row(100_000, {x: 300.75, y: 31.5, maxHp: 65535, owner: 0, flags: 0}),
    ];
    expectSame(send(7, rows), rows);
  });

  it('follows changes, arrivals and departures', () => {
    const send = link();
    send(1, [row(1), row(2), row(3)]);
    const next = [
      row(1, {hpPct: 90, maxHp: 500, carryGood: 0, carryCount: 0, rank: 1}),
      row(3, {x: 9.5, y: 40.25, action: 2, facing: 4, owner: 1}),
      row(8),
    ];
    expectSame(send(2, next), next);
    expectSame(send(3, []), []);
    expectSame(send(4, next), next);
  });

  it('says nothing about a straight walk or a standing unit', () => {
    const encoder = new HotEncoder();
    const decoder = new HotDecoder();
    let largest = 0;
    for (let tick = 0; tick < 100; tick++) {
      const rows = [row(1, {x: 1 + tick * 0.075}), row(2)];
      const frame = encoder.encode(tick, rows);
      if (tick > 2) largest = Math.max(largest, frame.length);
      expectSame(decoder.decode(frame)!.units, rows);
    }
    // Header and two empty lists, but for the odd velocity correction.
    expect(largest).toBeLessThan(20);
  });

  it('puts a stopped unit exactly where it stands', () => {
    const send = link();
    send(0, [row(1, {x: 1})]);
    send(1, [row(1, {x: 1.075})]);
    const [still] = send(2, [row(1, {x: 1.075})]);
    const [later] = send(40, [row(1, {x: 1.075})]);
    expect(still!.x).toBeCloseTo(1.075, 2);
    expect(later!.x).toBe(still!.x);
  });

  it('reckons across skipped ticks', () => {
    const send = link();
    for (const tick of [0, 1, 2, 9, 10, 30]) {
      const rows = [row(1, {x: 1 + tick * 0.075})];
      expectSame(send(tick, rows), rows);
    }
  });

  it('will not apply a delta it has no base for, nor a torn frame', () => {
    const encoder = new HotEncoder();
    const first = encoder.encode(0, [row(1)]);
    const second = encoder.encode(1, [row(1, {hpPct: 5})]);
    expect(new HotDecoder().decode(second)).toBeNull();
    const decoder = new HotDecoder();
    expect(decoder.decode(first.subarray(0, first.length - 3))).toBeNull();
    expect(decoder.decode(first)).not.toBeNull();
    expect(decoder.decode(second)!.units[0]!.hpPct).toBe(5);
  });

  it('arrives through decodeState', () => {
    const frame = decodeState(new HotEncoder().encode(7, [row(1)]));
    expect(frame?.kind).toBe('hot');
    if (frame?.kind !== 'hot') return;
    expect(new HotDecoder().decode(frame.data)?.tick).toBe(7);
  });
});

/** Walkers on a real map with real paths, sent somewhere new as they
 * arrive. `walking` is the share of them kept on the move. */
function crowd(people: number, walking: number): {bytesPerSecond: number} {
  const world: World = createWorld({
    seed: 7,
    players: [{kind: PlayerKind.human}],
  });
  const {size} = world.map;
  const start = world.starts[0]!;
  const spots = walkableTilesNear(world.map, start.x, start.y, 1200, 30);
  const rng = new Rng(1);
  world.units.clear();
  for (let i = 0; i < people; i++) {
    const at = spots[rng.int(spots.length)]!;
    spawnUnit(
      world,
      UnitTypeId.settler,
      0,
      (at % size) + 0.5,
      Math.floor(at / size) + 0.5,
    );
  }
  const movers = [...world.units.values()].slice(0, people * walking);
  const orders = (): PlayerCommand[] =>
    movers
      .filter(u => u.pathIdx >= u.path.length)
      .map(u => {
        const to = spots[rng.int(spots.length)]!;
        return {
          playerId: 0,
          cmd: {
            kind: CommandKind.moveUnits,
            unitIds: [u.id],
            x: to % size,
            y: Math.floor(to / size),
            queue: false,
          },
        };
      });
  const encoder = new HotEncoder();
  const decoder = new HotDecoder();
  // Past the keyframe and the setting off.
  const WARM_UP = 40;
  const TICKS = 600;
  let bytes = 0;
  for (let t = 0; t < WARM_UP + TICKS; t++) {
    tickWorld(world, orders());
    const rows = unitRows(world);
    const frame = encoder.encode(world.tick, rows);
    expectEvery(decoder.decode(frame)!.units, rows);
    if (t >= WARM_UP) bytes += frame.length;
  }
  return {bytesPerSecond: bytes / (TICKS / 20)};
}

/** expectSame without an assertion per field per unit per tick. */
function expectEvery(got: UnitRow[], want: UnitRow[]): void {
  const byId = new Map(got.map(u => [u.id, u]));
  const wrong = want.filter(w => {
    const g = byId.get(w.id);
    return (
      !g ||
      Math.abs(g.x - w.x) > TOLERANCE ||
      Math.abs(g.y - w.y) > TOLERANCE ||
      JSON.stringify({...g, x: 0, y: 0}) !== JSON.stringify({...w, x: 0, y: 0})
    );
  });
  if (wrong.length > 0 || got.length !== want.length) expectSame(got, want);
}

describe('the wire cost of 500 people', () => {
  // The old fixed row was 27 bytes: 270 KB/s at 20 Hz.
  it('is a small fraction of a fixed row each, everyone walking', () => {
    const {bytesPerSecond} = crowd(500, 1);
    console.info(
      `[wire] 500 walking: ${(bytesPerSecond / 1000).toFixed(1)} KB/s`,
    );
    expect(bytesPerSecond).toBeLessThan(60_000);
  });

  // A crowded town, harsher than the open map: everyone turns at every
  // tile (a different one of eight ways), and picks up or sets down a load
  // as they do.
  it('stays small when everyone turns at every tile', () => {
    const rng = new Rng(3);
    const SPEED = 1.5 / 20;
    const walkers = Array.from({length: 500}, (_, i) => ({
      row: row(i + 1, {x: 40 + rng.int(40), y: 40 + rng.int(40)}),
      dx: SPEED,
      dy: 0,
      left: rng.int(13),
    }));
    const encoder = new HotEncoder();
    const decoder = new HotDecoder();
    let bytes = 0;
    for (let tick = 0; tick < 620; tick++) {
      for (const w of walkers) {
        if (w.left-- <= 0) {
          const angle = rng.int(8) * (Math.PI / 4);
          w.dx = Math.cos(angle) * SPEED;
          w.dy = Math.sin(angle) * SPEED;
          w.left = 13;
          w.row.carryCount = 1 - Math.min(1, w.row.carryCount);
        }
        w.row.x += w.dx;
        w.row.y += w.dy;
      }
      const rows = walkers.map(w => w.row);
      const frame = encoder.encode(tick, rows);
      expectEvery(decoder.decode(frame)!.units, rows);
      if (tick >= 20) bytes += frame.length;
    }
    const bytesPerSecond = bytes / 30;
    console.info(
      `[wire] 500 turning at every tile: ${(bytesPerSecond / 1000).toFixed(1)} KB/s`,
    );
    expect(bytesPerSecond).toBeLessThan(25_000);
  });

  it('costs less with half of them standing', () => {
    const {bytesPerSecond} = crowd(500, 0.5);
    console.info(
      `[wire] 500, half walking: ${(bytesPerSecond / 1000).toFixed(1)} KB/s`,
    );
    expect(bytesPerSecond).toBeLessThan(35_000);
  });
});
