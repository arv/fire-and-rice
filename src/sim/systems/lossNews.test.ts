/**
 * The town tells its owner what it lost: food that went bad at doors,
 * stipends that fell into arrears, and as spring comes the year's rice.
 * Each is told in one piece, not a grain or a tick at a time.
 */
import {describe, expect, it} from 'vitest';
import {village, type Village} from '../debug/scenario.ts';
import {SPOIL_NEWS_GAP_TICKS, SPOIL_TICKS} from '../defs/economy.ts';
import {goodCount} from '../defs/goods.ts';
import {STIPEND_NEWS_GAP_TICKS} from '../defs/policies.ts';
import {
  PADDY_LOAD,
  PADDY_LOADS,
  PADDY_PLANT_TICKS,
  SEASON_TICKS,
  YEAR_TICKS,
} from '../defs/seasons.ts';
import {minutes, TICKS_PER_SECOND} from '../defs/time.ts';
import type {GameEvent} from '../events.ts';
import {doorTile, footprintCentre, footprintOf} from '../footprint.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as PolicyId from '../ids/policyIdEnum.ts';
import type {BuildingTypeId, EventKind} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../save.ts';
import {bareWorld} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {placeBuilding, spawnUnit, type Building, type World} from '../world.ts';
import {checkLedger, markLedger} from './logisticsLedger.ts';
import {takeUpPost} from './staffing.ts';
import {stipendOwed} from './stipendArrears.ts';

type Told<K extends EventKind> = Extract<GameEvent, {kind: K}> & {
  tick: number;
};

/** Run `ticks`, and keep the news of one kind with the tick it came. */
function listen<K extends EventKind>(
  world: World,
  kind: K,
  ticks: number,
  told: Told<K>[] = [],
): Told<K>[] {
  for (let t = 0; t < ticks; t++) {
    tickWorld(world, []);
    for (const e of world.pendingEvents.splice(0)) {
      if (e.kind === kind) {
        told.push({...(e as Extract<GameEvent, {kind: K}>), tick: world.tick});
      }
    }
  }
  return told;
}

function built(v: Village, type: BuildingTypeId, dx: number, dy: number) {
  return placeBuilding(v.world, type, 0, v.at.x + dx, v.at.y + dy, {
    built: true,
  });
}

/** A village with nobody to carry: what is put out stays out. */
function noCarriers(): Village {
  const v = village(0);
  v.hq.paused = true;
  return v;
}

function centre(b: Building): {x: number; y: number} {
  return footprintCentre(footprintOf(b));
}

describe('news of food gone bad', () => {
  it('tells each food once, all that went bad, at a door it went bad at', () => {
    const v = noCarriers();
    const a = built(v, B.ricePaddy, 8, 6);
    const b = built(v, B.ricePaddy, -12, 8);
    const fishery = built(v, B.fishery, 8, -12);
    a.outputs = {[Good.rice]: 4};
    b.outputs = {[Good.rice]: 3};
    fishery.outputs = {[Good.fish]: 2, [Good.log]: 1};
    const mark = markLedger(v.world);
    const told = listen(v.world, Event.foodSpoiled, SPOIL_TICKS + 40);
    expect(told.map(e => [e.playerId, e.good, e.n])).toEqual([
      [0, Good.rice, 7],
      [0, Good.fish, 2],
    ]);
    // Each at a door it went bad at.
    const [rice, fish] = told;
    expect([a.id, b.id]).toContain(rice!.buildingId);
    const paddy = rice!.buildingId === a.id ? a : b;
    expect({x: rice!.x, y: rice!.y}).toEqual(centre(paddy));
    expect(fish!.buildingId).toBe(fishery.id);
    expect({x: fish!.x, y: fish!.y}).toEqual(centre(fishery));
    expect(fishery.outputs).toEqual({[Good.log]: 1});
    expect(checkLedger(v.world, mark)).toEqual([]);
  });

  it('holds what goes bad soon after, and tells it in one piece', () => {
    const v = noCarriers();
    const paddy = built(v, B.ricePaddy, 8, 6);
    // Loads put out ten seconds apart go bad ten seconds apart.
    const told = listen(v.world, Event.foodSpoiled, 0);
    for (const n of [2, 3, 4]) {
      paddy.outputs[Good.rice] = n;
      listen(v.world, Event.foodSpoiled, 10 * TICKS_PER_SECOND, told);
    }
    listen(
      v.world,
      Event.foodSpoiled,
      SPOIL_TICKS + SPOIL_NEWS_GAP_TICKS,
      told,
    );
    expect(goodCount(paddy.outputs, Good.rice)).toBe(0);
    expect(told.map(e => e.n)).toEqual([2, 2]);
    expect(told[1]!.tick).toBe(told[0]!.tick + SPOIL_NEWS_GAP_TICKS);
  });

  it('leads each food to the door it last went bad at', () => {
    const v = noCarriers();
    const paddy = built(v, B.ricePaddy, 8, 6);
    const fishery = built(v, B.fishery, 8, -12);
    // Rice and fish go bad a few seconds apart, both within the gap after
    // a first loss, so they are told together.
    paddy.outputs = {[Good.rice]: 1};
    const told = listen(v.world, Event.foodSpoiled, 10 * TICKS_PER_SECOND);
    paddy.outputs[Good.rice] = 2;
    listen(v.world, Event.foodSpoiled, 5 * TICKS_PER_SECOND, told);
    fishery.outputs = {[Good.fish]: 1};
    listen(
      v.world,
      Event.foodSpoiled,
      SPOIL_TICKS + SPOIL_NEWS_GAP_TICKS,
      told,
    );
    expect(told.map(e => [e.good, e.n, e.buildingId])).toEqual([
      [Good.rice, 1, paddy.id],
      [Good.rice, 1, paddy.id],
      [Good.fish, 1, fishery.id],
    ]);
    expect({x: told[1]!.x, y: told[1]!.y}).toEqual(centre(paddy));
  });

  it('tells a seat that is out of the match nothing', () => {
    const v = noCarriers();
    const paddy = built(v, B.ricePaddy, 8, 6);
    // A first loss, then a second held for the gap.
    paddy.outputs = {[Good.rice]: 1};
    const told = listen(v.world, Event.foodSpoiled, 10 * TICKS_PER_SECOND);
    paddy.outputs[Good.rice] = 2;
    listen(v.world, Event.foodSpoiled, SPOIL_TICKS, told);
    expect(told.map(e => e.n)).toEqual([1]);
    v.world.players[0]!.alive = false;
    listen(v.world, Event.foodSpoiled, SPOIL_NEWS_GAP_TICKS, told);
    expect(told.map(e => e.n)).toEqual([1]);
  });

  it('tells nobody when nothing went bad', () => {
    const v = village(4);
    const paddy = built(v, B.ricePaddy, 8, 6);
    paddy.outputs = {[Good.rice]: 2};
    expect(listen(v.world, Event.foodSpoiled, SPOIL_TICKS + 40)).toEqual([]);
    expect(goodCount(paddy.outputs, Good.rice)).toBe(0);
  });
});

/** A warrior class with no rice to pay its two ashigaru from: they come to
 * owe a whole rice in a minute. */
function unpaidArmy(seats = 1): {world: World; granary: Building} {
  const world = bareWorld(seats);
  const granary = placeBuilding(world, B.granary, 0, 30, 30, {built: true});
  world.players[0]!.warriorPolicy = PolicyId.warriorClass;
  for (let i = 0; i < 2; i++) {
    spawnUnit(world, UnitTypeId.ashigaru, 0, 36.5 + i, 36.5);
  }
  return {world, granary};
}

describe('news of stipends unpaid', () => {
  it('is told once as the army starts to owe, with what it owes', () => {
    const {world} = unpaidArmy(2);
    const told = listen(world, Event.stipendsUnpaid, minutes(4));
    expect(told.map(e => [e.playerId, e.owed])).toEqual([[0, 1]]);
    expect(told[0]!.tick).toBe(minutes(1));
    expect(stipendOwed(world, 0)).toBe(4);
  });

  it('is told again when paid and owed anew, but not within the gap', () => {
    const {world, granary} = unpaidArmy();
    const first = listen(world, Event.stipendsUnpaid, minutes(1));
    expect(first.length).toBe(1);
    granary.stock[Good.rice] = 1;
    const later = listen(world, Event.stipendsUnpaid, 1);
    expect(stipendOwed(world, 0)).toBe(0);
    // Owed again a minute on, which is inside the gap.
    listen(world, Event.stipendsUnpaid, minutes(1), later);
    expect(stipendOwed(world, 0)).toBe(1);
    expect(later).toEqual([]);
    listen(world, Event.stipendsUnpaid, STIPEND_NEWS_GAP_TICKS, later);
    // Told as the gap ends, with what is owed by then.
    expect(later.map(e => e.tick)).toEqual([
      first[0]!.tick + STIPEND_NEWS_GAP_TICKS,
    ]);
    expect(later[0]!.owed).toBe(2);
  });
});

describe('the year’s rice', () => {
  /** A manned paddy planted this spring, and the world at autumn. */
  function harvestYear(v: Village): Building {
    const paddy = built(v, B.ricePaddy, 8, 6);
    const door = doorTile(footprintOf(paddy), paddy.facing);
    const farmer = spawnUnit(
      v.world,
      UnitTypeId.settler,
      0,
      door.x + 0.5,
      door.y + 0.5,
    );
    takeUpPost(v.world, farmer, paddy);
    listen(v.world, Event.harvestTally, PADDY_PLANT_TICKS + 2);
    v.world.tick = 2 * SEASON_TICKS;
    return paddy;
  }

  it('is told as spring comes: reaped, rotted, and in store', () => {
    const v = noCarriers();
    const paddy = harvestYear(v);
    const told = listen(
      v.world,
      Event.harvestTally,
      YEAR_TICKS - v.world.tick + 1,
    );
    expect(told.length).toBe(1);
    const tally = told[0]!;
    expect(tally.tick).toBe(YEAR_TICKS + 1);
    const reaped = PADDY_LOADS * PADDY_LOAD[Good.rice]!;
    expect(tally.reaped).toBe(reaped);
    // Nobody carried: what was reaped either rotted or is at the door.
    expect(tally.rotted).toBeGreaterThan(0);
    expect(tally.rotted + goodCount(paddy.outputs, Good.rice)).toBe(reaped);
    expect(tally.stored).toBe(goodCount(v.hq.stock, Good.rice));
  });

  it('counts each rice reaped and rotted in one tally only', () => {
    const v = noCarriers();
    const paddy = harvestYear(v);
    const told = listen(
      v.world,
      Event.harvestTally,
      2 * YEAR_TICKS - v.world.tick + 1,
    );
    expect(told.map(e => e.tick)).toEqual([YEAR_TICKS + 1, 2 * YEAR_TICKS + 1]);
    const sum = (f: (e: (typeof told)[number]) => number): number =>
      told.reduce((n, e) => n + f(e), 0);
    expect(sum(e => e.reaped)).toBe(2 * PADDY_LOADS * PADDY_LOAD[Good.rice]!);
    expect(sum(e => e.rotted) + goodCount(paddy.outputs, Good.rice)).toBe(
      sum(e => e.reaped),
    );
  });

  it('counts rice that goes bad on the turn of the year itself', () => {
    const v = noCarriers();
    const paddy = built(v, B.ricePaddy, 8, 6);
    // Reaped in autumn's last second: it goes bad on spring's first tick.
    v.world.tick = YEAR_TICKS - SPOIL_TICKS - 5;
    paddy.outputs = {[Good.rice]: 2};
    const told = listen(
      v.world,
      Event.harvestTally,
      YEAR_TICKS - v.world.tick + 1,
    );
    expect(goodCount(paddy.outputs, Good.rice)).toBe(0);
    expect(told.map(e => e.rotted)).toEqual([2]);
  });

  it('is not told to a seat that reaped and lost nothing', () => {
    const v = noCarriers();
    v.world.tick = YEAR_TICKS - 1;
    expect(listen(v.world, Event.harvestTally, 2)).toEqual([]);
  });
});

describe('a save from before the news', () => {
  it('loads, with nothing yet to tell and nothing counted', () => {
    const {world} = unpaidArmy();
    listen(world, Event.stipendsUnpaid, minutes(1));
    const file = JSON.parse(serializeWorld(world)) as {
      world: {slices: Record<string, unknown>};
    };
    const added = ['harvestTally', 'spoilage.news', 'policies.arrearsNews'];
    for (const name of added) {
      expect(file.world.slices[name]).toBeDefined();
      delete file.world.slices[name];
    }
    const loaded = deserializeWorld(JSON.stringify(file));
    for (const name of added) {
      expect(loaded.slices.get(name)).toEqual(new Map());
    }
  });
});
