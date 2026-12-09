import {describe, expect, it} from 'vitest';
import {tileIdx} from '../../shared/grid.ts';
import type {SimCommand} from '../commands.ts';
import {checkInvariants} from '../debug/invariants.ts';
import {
  firstChain,
  plantGrove,
  spawnSettlers,
  village,
  type Village,
} from '../debug/scenario.ts';
import {BUILD_TICKS_PER_MATERIAL} from '../defs/economy.ts';
import {goodCount, totalGoods, type GoodAmounts} from '../defs/goods.ts';
import {
  CLEAR_AFTER_TICKS,
  MATCH_INTERVAL,
  MIN_CARRIERS,
} from '../defs/logistics.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import * as BuildingState from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as GoodId from '../ids/goodIdEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import * as Terrain from '../ids/terrainIdEnum.ts';
import type {BuildingTypeId as BuildingType} from '../ids/types.ts';
import * as Action from '../ids/unitActionEnum.ts';
import {travelCost} from '../routing.ts';
import {run} from '../testUtils.ts';
import {tickWorld} from '../tick.ts';
import {
  destroyBuilding,
  killUnit,
  placeBuilding,
  spawnUnit,
  tileChanged,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {
  ENLIST,
  isCarrier,
  jobsSlice,
  secondsSlice,
  TO_SOURCE,
} from './logisticsJobs.ts';
import {checkLedger, countGoods, markLedger} from './logisticsLedger.ts';
import {doorIdx} from './logisticsPlaces.ts';
import {isWalking, tileOf} from './movement.ts';
import {takeUpPost} from './staffing.ts';
import {getSlice} from './system.ts';

const MINUTE = 20 * 60;

function orders(world: World, cmds: SimCommand[]): void {
  tickWorld(
    world,
    cmds.map(cmd => ({playerId: 0, cmd})),
  );
}

function clean(world: World): void {
  expect(checkInvariants(world).violations).toEqual([]);
}

function of(world: World, type: BuildingType): Building[] {
  return [...world.buildings.values()].filter(b => b.type === type);
}

/** A building already standing, near the headquarters. */
function built(
  v: Village,
  type: BuildingType,
  dx: number,
  dy: number,
): Building {
  return placeBuilding(v.world, type, 0, v.at.x + dx, v.at.y + dy, {
    built: true,
  });
}

/** A site, as placing it would make it. */
function siteAt(
  v: Village,
  type: BuildingType,
  dx: number,
  dy: number,
): Building {
  return placeBuilding(v.world, type, 0, v.at.x + dx, v.at.y + dy);
}

/** A settler already working at a building. */
function man(world: World, b: Building): Unit {
  const door = doorTile(footprintOf(b), b.facing);
  const unit = spawnUnit(world, 1, 0, door.x + 0.5, door.y + 0.5);
  takeUpPost(world, unit, b);
  return unit;
}

function runUntil(world: World, limit: number, done: () => boolean): number {
  for (let t = 0; t < limit; t++) {
    if (done()) return t;
    tickWorld(world, []);
  }
  throw new Error(`not done after ${limit} ticks`);
}

describe('the first chain', () => {
  it('turns trees into charcoal in the headquarters, and loses nothing', () => {
    const v = village();
    const {world, hq} = v;
    const mark = markLedger(world);
    orders(world, firstChain(v));
    for (let t = 0; t < 8 * MINUTE; t++) {
      tickWorld(world, []);
      if (t % 100 === 0) {
        clean(world);
        expect(checkLedger(world, mark), `tick ${world.tick}`).toEqual([]);
      }
    }
    for (const type of [
      BuildingTypeId.woodcutter,
      BuildingTypeId.charcoalKiln,
    ]) {
      for (const b of of(world, type)) {
        expect(b.state).toBe(BuildingState.built);
        expect(b.workerId).toBeGreaterThanOrEqual(0);
      }
    }
    expect(goodCount(hq.stock, GoodId.charcoal)).toBeGreaterThanOrEqual(3);
    expect(goodCount(hq.stock, GoodId.ash)).toBeGreaterThanOrEqual(3);
    // Builders gave their hammers back; the woodcutters kept their axes.
    expect(goodCount(hq.stock, GoodId.hammer)).toBe(3);
    expect(goodCount(hq.stock, GoodId.axe)).toBe(1);
  });
});

describe('building', () => {
  it('takes 20 s a material after the last one arrives', () => {
    const v = village();
    const {world} = v;
    const site = siteAt(v, BuildingTypeId.charcoalKiln, -4, 0);
    runUntil(world, 3 * MINUTE, () => totalGoods(site.needs) === 0);
    const lastIn = world.tick;
    runUntil(world, 3 * MINUTE, () => site.state === BuildingState.built);
    const took = world.tick - lastIn;
    // Three materials (a load delivered this tick counts this tick), and
    // perhaps a moment for the builder to arrive.
    expect(took).toBeGreaterThanOrEqual(3 * BUILD_TICKS_PER_MATERIAL - 1);
    expect(took).toBeLessThan(3 * BUILD_TICKS_PER_MATERIAL + 20 * 20);
    clean(world);
  });

  it('levels uneven ground before building on it', () => {
    const v = village();
    const {world} = v;
    const site = siteAt(v, BuildingTypeId.market, -6, 0);
    const corner = tileIdx(site.x, site.y, world.map.size);
    world.map.height[corner] = 0.4;
    runUntil(world, 6 * MINUTE, () => site.state === BuildingState.built);
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]) {
      const i = tileIdx(site.x + dx!, site.y + dy!, world.map.size);
      expect(world.map.height[i]).toBeCloseTo(0.1, 5);
    }
  });

  it('says when carriers cannot reach a site, and never starts it', () => {
    const v = village();
    const {world, at} = v;
    // A moat around the site.
    const site = siteAt(v, BuildingTypeId.woodcutter, -10, 10);
    for (let y = -3; y <= 4; y++) {
      for (let x = -3; x <= 3; x++) {
        if (Math.max(Math.abs(x), Math.abs(y - 0.5)) < 2.5) continue;
        const i = tileIdx(at.x - 10 + x, at.y + 10 + y, world.map.size);
        world.map.terrain[i] = Terrain.water;
        tileChanged(world, i);
      }
    }
    run(world, MINUTE);
    expect(site.status).toBe(Status.unreachable);
    expect(site.workerId).toBe(-1);
    expect(site.needs).toEqual({[GoodId.log]: 2});
    expect(getSlice(world, jobsSlice).size).toBe(0);
    clean(world);
  });

  it('keeps carriers back, however many sites wait', () => {
    const v = village(MIN_CARRIERS + 2);
    const {world} = v;
    for (let i = 0; i < 3; i++) siteAt(v, BuildingTypeId.woodcutter, -4, i * 3);
    for (let t = 0; t < 2 * MINUTE; t++) {
      tickWorld(world, []);
      expect(
        [...world.units.values()].filter(isCarrier).length,
      ).toBeGreaterThanOrEqual(MIN_CARRIERS);
    }
  });
});

describe('posts and tools', () => {
  it('names the missing tool of a post nobody can fill', () => {
    const v = village();
    const {world, hq} = v;
    delete hq.stock[GoodId.axe];
    const hut = built(v, BuildingTypeId.woodcutter, -8, 0);
    run(world, 40);
    expect(hut.status).toBe(Status.noTool);
    expect(hut.missing).toBe(GoodId.axe);
    expect(hut.workerId).toBe(-1);
  });

  it("brings a demolished building's tool home in its worker's hands", () => {
    const v = village();
    const {world, hq} = v;
    const hut = built(v, BuildingTypeId.woodcutter, -8, 0);
    runUntil(world, MINUTE, () => hut.workerId >= 0);
    const mark = markLedger(world);
    expect(goodCount(hq.stock, GoodId.axe)).toBe(2);
    const worker = world.units.get(hut.workerId)!;
    orders(world, [{kind: K.demolish, buildingId: hut.id}]);
    expect(worker.profession).toBe(Profession.none);
    expect(worker.carryGood).toBe(GoodId.axe);
    runUntil(world, MINUTE, () => goodCount(hq.stock, GoodId.axe) === 3);
    expect(checkLedger(world, mark)).toEqual([]);
  });

  it('lies where it is when there is no store left to take it to', () => {
    const v = village();
    const {world, hq} = v;
    const unit = spawnUnit(world, 1, 0, v.at.x + 0.5, v.at.y + 6.5);
    unit.carryGood = GoodId.axe;
    unit.carryCount = 1;
    const mark = markLedger(world);
    destroyBuilding(world, hq);
    run(world, MATCH_INTERVAL);
    expect(unit.carryCount).toBe(0);
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });

  it('staffs a new building after a worker dies, keeping the tool', () => {
    const v = village();
    const {world} = v;
    const hut = built(v, BuildingTypeId.woodcutter, -8, 0);
    runUntil(world, MINUTE, () => hut.workerId >= 0);
    const mark = markLedger(world);
    const axes = goodCount(countGoods(world), GoodId.axe);
    const first = hut.workerId;
    killUnit(world, world.units.get(first)!);
    runUntil(world, MINUTE, () => hut.workerId >= 0 && hut.workerId !== first);
    expect(goodCount(countGoods(world), GoodId.axe)).toBe(axes);
    expect(checkLedger(world, mark)).toEqual([]);
  });
});

describe('who is served first', () => {
  /** Two kilns, the near one nearly full, and one log to give. */
  function twoKilns(): {v: Village; near: Building; far: Building} {
    const v = village(1);
    v.hq.stock = {};
    const near = built(v, BuildingTypeId.charcoalKiln, -3, 2);
    const far = built(v, BuildingTypeId.charcoalKiln, -12, 12);
    near.inputs = {[GoodId.log]: 2};
    return {v, near, far};
  }

  it('is whoever has nothing to work with, however far', () => {
    const {v, near, far} = twoKilns();
    v.hq.stock = {[GoodId.log]: 1};
    run(v.world, 5);
    const jobs = [...getSlice(v.world, jobsSlice).values()];
    expect(jobs.map(j => j.to)).toEqual([far.id]);
    expect(near.inputs[GoodId.log]).toBe(2);
  });

  it("then goes by the player's order, nearest first within it", () => {
    const v = village(1);
    v.hq.stock = {[GoodId.log]: 1};
    const kiln = built(v, BuildingTypeId.charcoalKiln, -12, 12);
    kiln.inputs = {[GoodId.log]: 2};
    const site = siteAt(v, BuildingTypeId.woodcutter, -3, 2);
    // A log has reached the site already, so it is only topping up.
    site.needs = {[GoodId.log]: 1};
    const first = (): number[] =>
      [...getSlice(v.world, jobsSlice).values()].map(j => j.to);
    run(v.world, 5);
    expect(first()).toEqual([site.id]);

    const w = village(1);
    w.hq.stock = {[GoodId.log]: 1};
    const kiln2 = built(w, BuildingTypeId.charcoalKiln, -12, 12);
    kiln2.inputs = {[GoodId.log]: 2};
    siteAt(w, BuildingTypeId.woodcutter, -3, 2).needs = {[GoodId.log]: 1};
    orders(w.world, [
      {
        kind: K.setDistribution,
        good: GoodId.log,
        order: [Consumer.charcoalKiln, Consumer.construction],
      },
    ]);
    run(w.world, 5);
    expect([...getSlice(w.world, jobsSlice).values()].map(j => j.to)).toEqual([
      kiln2.id,
    ]);
  });

  it('finishes a house before it feeds an empty kiln', () => {
    const order = [Consumer.charcoalKiln, Consumer.construction];
    for (const kilnFirst of [false, true]) {
      const v = village(1);
      v.hq.stock = {[GoodId.log]: 1};
      const kiln = built(v, BuildingTypeId.charcoalKiln, -3, 2);
      const site = siteAt(v, BuildingTypeId.woodcutter, -12, 12);
      // One log of the two has come.
      site.needs = {[GoodId.log]: 1};
      if (kilnFirst) {
        orders(v.world, [{kind: K.setDistribution, good: GoodId.log, order}]);
      }
      run(v.world, 5);
      expect([...getSlice(v.world, jobsSlice).values()].map(j => j.to)).toEqual(
        [kilnFirst ? kiln.id : site.id],
      );
    }
  });

  it('takes a log off a doorstep before one in store', () => {
    const v = village(1);
    v.hq.stock = {[GoodId.log]: 5};
    const stack = built(v, BuildingTypeId.woodcutter, -10, 4);
    stack.outputs = {[GoodId.log]: 1};
    stack.paused = true;
    built(v, BuildingTypeId.charcoalKiln, -6, 4);
    run(v.world, 5);
    // With a hand free it brings one from the store too, on the same walk.
    const legs = [
      ...getSlice(v.world, jobsSlice).values(),
      ...getSlice(v.world, secondsSlice).values(),
    ];
    expect(legs.map(j => j.from)).toContain(stack.id);
  });
});

describe('goods nobody asks for', () => {
  function stack(goods: GoodAmounts): {v: Village; hut: Building} {
    const v = village(4);
    v.hq.stock = {};
    const hut = built(v, BuildingTypeId.woodcutter, -10, 0);
    hut.paused = true;
    hut.outputs = goods;
    return {v, hut};
  }

  it('wait at the door a while, then go to a store', () => {
    const {v, hut} = stack({[GoodId.log]: 2});
    run(v.world, CLEAR_AFTER_TICKS - 20);
    expect(hut.outputs).toEqual({[GoodId.log]: 2});
    run(v.world, MINUTE);
    expect(hut.outputs).toEqual({});
    expect(v.hq.stock).toEqual({[GoodId.log]: 2});
  });

  it('go at once from a stack half full, or if they are food', () => {
    for (const goods of [{[GoodId.log]: 4}, {[GoodId.fish]: 1}]) {
      const {v, hut} = stack(goods);
      run(v.world, 40);
      const waiting = totalGoods(hut.outputs);
      expect(waiting).toBeLessThan(totalGoods(goods) + 0.5);
      expect(getSlice(v.world, jobsSlice).size).toBeGreaterThan(0);
    }
  });
});

describe('a building that is blocked', () => {
  it('stops with a full stack when nobody can collect it', () => {
    const v = village(0);
    const {world} = v;
    // No rice, so the headquarters recruits nobody to take the logs away.
    delete v.hq.stock[GoodId.rice];
    plantGrove(world, v.at.x - 18, v.at.y + 4, 7, 1);
    const hut = built(v, BuildingTypeId.woodcutter, -10, 8);
    man(world, hut);
    runUntil(world, 20 * MINUTE, () => hut.status === Status.outputFull);
    expect(totalGoods(hut.outputs)).toBe(8);
    clean(world);
  });

  it('is emptied once carriers come', () => {
    const v = village(0);
    const {world, hq} = v;
    const hut = built(v, BuildingTypeId.woodcutter, -10, 8);
    hut.outputs = {[GoodId.log]: 8};
    hut.paused = true;
    spawnSettlers(world, 0, v.at.x + 1, v.at.y + 5, 6);
    const logs = goodCount(hq.stock, GoodId.log);
    run(world, 2 * MINUTE);
    expect(hut.outputs).toEqual({});
    expect(goodCount(hq.stock, GoodId.log)).toBe(logs + 8);
  });
});

/** Water over these tiles, given relative to the headquarters' corner. */
function flood(v: Village, tiles: [number, number][]): void {
  const {world, at} = v;
  for (const [x, y] of tiles) {
    const i = tileIdx(at.x + x, at.y + y, world.map.size);
    world.map.terrain[i] = Terrain.water;
    tileChanged(world, i);
  }
}

describe('what a review found', () => {
  it('gathers idle carriers only where they can walk', () => {
    const v = village(60, 96);
    const {world, hq} = v;
    // A river just east of the headquarters, the length of the map.
    flood(
      v,
      Array.from({length: 80}, (_, i): [number, number] => [5, i - 40]),
    );
    run(world, MINUTE);
    const door = doorIdx(world, hq);
    for (const u of world.units.values()) {
      expect(isWalking(u)).toBe(false);
      expect(travelCost(world, tileOf(world, u), door)).toBeLessThan(200);
    }
  });

  it("lets any material be an empty site's urgent first load", () => {
    const v = village(10);
    const {world, hq} = v;
    hq.stock = {[GoodId.stone]: 1, [GoodId.hammer]: 3};
    // The near site has a log to work with; the far one has nothing.
    const near = siteAt(v, BuildingTypeId.charcoalKiln, -4, 0);
    near.needs = {[GoodId.log]: 1, [GoodId.stone]: 1};
    const far = siteAt(v, BuildingTypeId.charcoalKiln, 14, 10);
    run(world, MINUTE);
    expect(far.needs[GoodId.stone]).toBeUndefined();
    expect(near.needs[GoodId.stone]).toBe(1);
    clean(world);
  });

  it('leaves a site alone while a hammer is on its way there', () => {
    const v = village(6);
    const {world} = v;
    const hut = built(v, BuildingTypeId.woodcutter, -6, -6);
    const spare = man(world, hut);
    run(world, 1);
    const site = siteAt(v, BuildingTypeId.woodcutter, -4, 0);
    const [first] = [...world.units.values()].filter(isCarrier);
    getSlice(world, jobsSlice).set(first!.id, {
      kind: ENLIST,
      good: GoodId.hammer,
      count: 1,
      from: v.hq.id,
      to: site.id,
      phase: TO_SOURCE,
      until: 0,
      shipTo: -1,
      dest: -1,
    });
    // Now somebody stands spare with a hammer.
    hut.workerId = -1;
    hut.paused = true;
    spare.profession = Profession.builder;
    spare.homeId = -1;
    run(world, 1);
    expect(site.workerId).toBe(-1);
    expect(getSlice(world, jobsSlice).get(first!.id)?.to).toBe(site.id);
  });

  it('clears a producer that has stopped before other stacks', () => {
    const v = village(1);
    const {world, hq} = v;
    hq.stock = {};
    // A kiln stops at 7 waiting: its next cycle makes two.
    const kiln = built(v, BuildingTypeId.charcoalKiln, -12, 8);
    kiln.outputs = {[GoodId.charcoal]: 4, [GoodId.ash]: 3};
    kiln.inputs = {[GoodId.log]: 4};
    man(world, kiln);
    const hut = built(v, BuildingTypeId.woodcutter, -3, 4);
    hut.paused = true;
    hut.outputs = {[GoodId.log]: 4};
    run(world, 5);
    expect(kiln.status).toBe(Status.outputFull);
    expect([...getSlice(world, jobsSlice).values()].map(j => j.from)).toEqual([
      kiln.id,
    ]);
  });

  it('frees the post of a worker cut off from its building', () => {
    const v = village(6);
    const {world} = v;
    const hut = built(v, BuildingTypeId.woodcutter, -6, 0);
    const worker = man(world, hut);
    // Strand it on an island away from the hut.
    worker.x = v.at.x - 6 + 0.5;
    worker.y = v.at.y + 14.5;
    const moat: [number, number][] = [];
    for (let x = -2; x <= 2; x++) {
      for (let y = -2; y <= 2; y++) {
        if (Math.max(Math.abs(x), Math.abs(y)) === 2) {
          moat.push([-6 + x, 14 + y]);
        }
      }
    }
    flood(v, moat);
    run(world, 2);
    expect(worker.profession).toBe(Profession.none);
    // Somebody who can get there takes the post.
    runUntil(world, MINUTE, () => hut.workerId >= 0);
    expect(hut.workerId).not.toBe(worker.id);
    clean(world);
  });
});

describe('what the screen reads', () => {
  it("counts a site's delivered materials as its cost less its needs", () => {
    const v = village();
    const {world} = v;
    const mark = markLedger(world);
    const site = siteAt(v, BuildingTypeId.charcoalKiln, -4, 0);
    runUntil(world, 3 * MINUTE, () => totalGoods(site.needs) < 3);
    // Nothing lies in it besides, or the screen would show it twice.
    expect(site.inputs).toEqual({});
    expect(checkLedger(world, mark)).toEqual([]);
    clean(world);
  });

  it('names the hammer when that is what a site waits for', () => {
    const v = village();
    const {world, hq} = v;
    delete hq.stock[GoodId.hammer];
    const site = siteAt(v, BuildingTypeId.woodcutter, -4, 0);
    run(world, MINUTE);
    expect(site.needs).toEqual({});
    expect(site.status).toBe(Status.noTool);
    expect(site.missing).toBe(GoodId.hammer);
  });

  it('stops a paused worker from looking busy', () => {
    const v = village();
    const {world} = v;
    const kiln = built(v, BuildingTypeId.charcoalKiln, -6, 2);
    kiln.inputs = {[GoodId.log]: 4};
    const worker = man(world, kiln);
    run(world, 20);
    expect(worker.action).toBe(Action.work);
    orders(world, [{kind: K.setPaused, buildingId: kiln.id, paused: true}]);
    run(world, 2);
    expect(worker.action).toBe(Action.idle);
  });
});
