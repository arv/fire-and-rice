import {describe, expect, it} from 'vitest';
import {createWorld} from '../create.ts';
import {HISTORY_EVERY_TICKS, MAX_HISTORY_SAMPLES} from '../defs/history.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Command from '../ids/commandKindEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PlayerKind from '../ids/playerKindEnum.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {tickWorld} from '../tick.ts';
import {killUnit, spawnUnit, type World} from '../world.ts';
import {hurtUnit} from './damage.ts';
import {historyOf} from './history.ts';
import {consume, produce, recover} from './logisticsLedger.ts';
import {populationOf} from './population.ts';
import {decide} from './victory.ts';

function newWorld(): World {
  return createWorld({
    seed: 7,
    players: [{kind: PlayerKind.human}, {kind: PlayerKind.human}],
  });
}

function run(world: World, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    tickWorld(world, []);
    world.pendingDeltas.length = 0;
  }
}

describe('the match history', () => {
  it("samples each seat's stores and army from the first tick", () => {
    const world = newWorld();
    // A seat opens with no soldiers: give each three to count.
    for (const [owner, start] of world.starts.entries()) {
      for (let i = 0; i < 3; i++) {
        spawnUnit(world, UnitTypeId.ashigaru, owner, start.x + i, start.y + 8);
      }
    }
    run(world, HISTORY_EVERY_TICKS + 1);
    const {samples} = historyOf(world);
    expect(samples.map(s => s.tick % HISTORY_EVERY_TICKS)).toEqual(
      samples.map(() => 0),
    );
    expect(samples.length).toBeGreaterThanOrEqual(1);
    for (const seat of samples[0]!.seats) {
      expect(seat.stock[Good.rice]).toBeGreaterThan(0);
      expect(seat.army).toBeCloseTo(3, 0);
    }
  });

  it('counts what each seat made and used, and no salvage', () => {
    const world = newWorld();
    produce(world, 1, Good.sword, 3);
    consume(world, 1, Good.sword, 1);
    recover(world, Good.sword, 5);
    run(world, HISTORY_EVERY_TICKS + 1);
    const last = historyOf(world).samples.at(-1)!;
    expect(last.seats[1]!.made[Good.sword]).toBe(3);
    expect(last.seats[1]!.used[Good.sword]).toBe(1);
    expect(last.seats[0]!.made[Good.sword]).toBeUndefined();
  });

  it('counts the soldiers that fall in battle, and who felled them', () => {
    const world = newWorld();
    const soldier = spawnUnit(world, UnitTypeId.ashigaru, 1, 5.5, 5.5);
    const settler = spawnUnit(world, UnitTypeId.settler, 1, 5.5, 5.5);
    expect(hurtUnit(world, soldier, 1, 0)).toBe(false);
    expect(hurtUnit(world, soldier, 1e6, 0)).toBe(true);
    // Struck again where he lies, and a settler: neither counts.
    hurtUnit(world, soldier, 1e6, 0);
    hurtUnit(world, settler, 1e6, 0);
    run(world, 1);
    const [first, second] = historyOf(world).samples.at(-1)!.seats;
    expect(first).toMatchObject({lost: 0, killed: 1});
    expect(second).toMatchObject({lost: 1, killed: 0});
  });

  it('keeps the most people a seat has had, between samples too', () => {
    const world = newWorld();
    run(world, 100);
    const people = populationOf(world, 1);
    const guest = spawnUnit(world, UnitTypeId.settler, 1, 5.5, 5.5);
    run(world, 1);
    killUnit(world, guest);
    spawnUnit(world, UnitTypeId.packHorse, 1, 5.5, 5.5);
    run(world, HISTORY_EVERY_TICKS);
    const seat = historyOf(world).samples.at(-1)!.seats[1]!;
    // At least: the headquarters may have taken in another by then.
    expect(seat.peakPopulation).toBeGreaterThanOrEqual(people + 1);
  });

  it('counts no one lost who goes with a seat that gives up', () => {
    const world = newWorld();
    spawnUnit(world, UnitTypeId.ashigaru, 1, 5.5, 5.5);
    run(world, 1);
    tickWorld(world, [{playerId: 1, cmd: {kind: Command.surrender}}]);
    const last = historyOf(world).samples.at(-1)!;
    expect(world.outcome.winner).toBe(0);
    expect(last.seats[1]).toMatchObject({lost: 0});
    expect(last.seats[0]).toMatchObject({killed: 0});
    expect(last.seats[1]!.peakPopulation).toBeGreaterThan(0);
  });

  it('thins itself rather than grow without end', () => {
    const world = newWorld();
    const history = historyOf(world);
    const blank = {
      made: {},
      used: {},
      stock: {},
      army: 0,
      prestige: 0,
      lost: 0,
      killed: 0,
      peakPopulation: 0,
    };
    history.samples = Array.from({length: MAX_HISTORY_SAMPLES}, (_, i) => ({
      tick: i * HISTORY_EVERY_TICKS,
      seats: [blank, blank],
    }));
    world.tick = MAX_HISTORY_SAMPLES * HISTORY_EVERY_TICKS;
    run(world, 1);
    expect(history.every).toBe(HISTORY_EVERY_TICKS * 2);
    expect(history.samples.length).toBeLessThanOrEqual(
      MAX_HISTORY_SAMPLES / 2 + 1,
    );
    expect(history.samples.every(s => s.tick % history.every === 0)).toBe(true);
  });

  it('takes a last sample as the match is decided, and no more', () => {
    const world = newWorld();
    run(world, 100);
    const before = historyOf(world).samples.length;
    decide(world, 0);
    run(world, HISTORY_EVERY_TICKS * 2);
    const {samples} = historyOf(world);
    expect(samples.length).toBe(before + 1);
    expect(samples.at(-1)!.tick).toBe(100);
  });

  it('survives a save and a load', () => {
    const world = newWorld();
    run(world, HISTORY_EVERY_TICKS * 2 + 1);
    const loaded = deserializeWorld(serializeWorld(world));
    expect(historyOf(loaded)).toEqual(historyOf(world));
  });
});

describe('the famine alert', () => {
  const famines = (world: World): number =>
    world.pendingEvents
      .splice(0)
      .filter(e => e.kind === Event.famine && e.playerId === 0).length;

  it('is told once when the headquarters runs out of rice', () => {
    const world = newWorld();
    const hq = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === BuildingTypeId.headquarters,
    )!;
    run(world, 40);
    expect(famines(world)).toBe(0);
    delete hq.stock[Good.rice];
    run(world, 200);
    expect(famines(world)).toBe(1);
    // One grain does not end it.
    hq.stock[Good.rice] = 1;
    run(world, 40);
    delete hq.stock[Good.rice];
    run(world, 40);
    expect(famines(world)).toBe(0);
  });
});
