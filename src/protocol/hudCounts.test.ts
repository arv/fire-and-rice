/**
 * Lesson L5 of the old game's fixes: every goods and population number the
 * player is shown must equal what the sim can actually use. Each rule below
 * says which number the HUD means (TOTAL, IN STORE or FREE TO USE) and is
 * checked every few ticks of the busy world (sim/debug/busyWorld.ts) over
 * several seeds, so goods that are booked, carried, at a door, on a quay or
 * in a boat are all in play.
 *
 * The three words:
 * - total: everything the seat owns, wherever it lies (not shown anywhere);
 * - in store: on the shelves of finished headquarters and granaries. The
 *   headquarters panel and the market's sale buttons mean this;
 * - free to use: in store and not booked by a carrier on its way to lift it
 *   (logisticsJobs.ts `unreserved`). Recruiting, stipends and carriers can
 *   spend only this. The top bar's rice means this (`freeRice`); "in store"
 *   is always at least as much, never less.
 */
import {describe, expect, it} from 'vitest';
import {Rng} from '../shared/rng.ts';
import type {SimCommand} from '../sim/commands.ts';
import {mischief, strait} from '../sim/debug/busyWorld.ts';
import {spawnSettlers} from '../sim/debug/scenario.ts';
import {buildingDef} from '../sim/defs/buildings.ts';
import {
  BASE_POPULATION_CAP,
  RECRUIT_RICE,
  RECRUIT_TICKS,
} from '../sim/defs/economy.ts';
import {
  addGoods,
  goodCount,
  goodEntries,
  GOOD_IDS,
  type GoodAmounts,
} from '../sim/defs/goods.ts';
import {STIPEND_SHARES} from '../sim/defs/policies.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Status from '../sim/ids/buildingStatusEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import * as PolicyId from '../sim/ids/policyIdEnum.ts';
import type {GoodId as GoodType} from '../sim/ids/types.ts';
import * as U from '../sim/ids/unitTypeIdEnum.ts';
import {playMin} from '../sim/map.ts';
import {TRADE_GOODS} from '../sim/market.ts';
import {buyHundredths} from '../sim/market.ts';
import {stipendRate} from '../sim/policies.ts';
import {
  canStartCycle,
  isHeavyWork,
  mealsSlice,
} from '../sim/systems/heavyFood.ts';
import {heapsSlice} from '../sim/systems/logisticsHeaps.ts';
import {
  isStore,
  bookings,
  inbound,
  reserved,
  unreserved,
  jobsSlice,
  HAUL,
} from '../sim/systems/logisticsJobs.ts';
import {ledgerSlice} from '../sim/systems/logisticsLedger.ts';
import {storesOf} from '../sim/systems/logisticsPlaces.ts';
import {buyOrdersOf, priceRiseOf} from '../sim/systems/market.ts';
import {populationCapOf, populationOf} from '../sim/systems/population.ts';
import {stipendSlice} from '../sim/systems/stipendArrears.ts';
import {getSlice} from '../sim/systems/system.ts';
import {traineesSlice} from '../sim/systems/trainees.ts';
import {bareWorld} from '../sim/testUtils.ts';
import {tickWorld} from '../sim/tick.ts';
import {
  isDead,
  placeBuilding,
  spawnUnit,
  type Building,
  type World,
} from '../sim/world.ts';
import {
  inputLines,
  saleLines,
  statusLine,
  stillNeeded,
} from '../ui/buildingView.ts';
import {buyLines, coinToSpend, goodsToSell} from '../ui/marketView.ts';
import {snapBuildings, snapPlayers} from './snapshot.ts';

const SEEDS = [1, 2, 3];
const TICKS = 1800;
const EVERY = 40;

/** What a rule is checked against, and what the checks reached. */
const reached: Record<string, number> = {};
const reach = (what: string): void => {
  reached[what] = (reached[what] ?? 0) + 1;
};

/** IN STORE, worked out from the shelves alone. */
function inStore(world: World, owner: number): GoodAmounts {
  const out: GoodAmounts = {};
  for (const s of storesOf(world, owner)) {
    for (const [good, n] of goodEntries(s.stock)) addGoods(out, good, n);
  }
  return out;
}

/** FREE TO USE: in store, less what a carrier is booked to lift. */
function freeToUse(world: World, owner: number, good: GoodType): number {
  const booked = bookings(world);
  let n = 0;
  for (const s of storesOf(world, owner)) n += unreserved(booked, s, good);
  return n;
}

/** Every living person: not a beast, not a boat. Soldiers in a garrison,
 * settlers on their way to be armed and carriers are all people. */
function people(world: World, owner: number): number {
  let n = 0;
  for (const u of world.units.values()) {
    if (u.owner !== owner || isDead(u)) continue;
    if (u.kind === U.packHorse || u.kind === U.boat) continue;
    n++;
    if (u.inside) reach('a person inside a garrison');
    if (getSlice(world, traineesSlice).has(u.id)) reach('a trainee');
  }
  return n;
}

function checkGoodsShown(world: World, where: string): void {
  const [me] = snapPlayers(world);
  const buildings = snapBuildings(world);
  const stores = inStore(world, 0);
  // Rule 1: the top bar's goods are IN STORE, every good, not just rice.
  for (const good of GOOD_IDS) {
    expect(me!.stock[good] ?? 0, `${where}: top bar good ${good}`).toBe(
      goodCount(stores, good),
    );
  }
  // Rule 1b: the top bar's rice is FREE TO USE (Erik, 2026-12-05): a sack
  // a carrier is on its way to lift is not rice to recruit or pay with.
  expect(me!.freeRice, `${where}: top bar rice`).toBe(
    freeToUse(world, 0, GoodId.rice),
  );
  // Rule 2: the headquarters and granary panels ("In store") add up to the
  // top bar, and only stores have a shelf (a granary has food alone).
  const shelves: GoodAmounts = {};
  for (const b of buildings) {
    if (b.owner !== 0) continue;
    const def = buildingDef(b.type);
    if (def.store === 'none') {
      expect(goodEntries(b.stock), `${where}: shelf on ${b.id}`).toEqual([]);
    }
    if (b.state !== BuildingState.built) {
      expect(goodEntries(b.stock), `${where}: shelf on site ${b.id}`).toEqual(
        [],
      );
    }
    for (const [good, n] of goodEntries(b.stock)) {
      addGoods(shelves, good, n);
      if (def.store === 'food') {
        expect(
          good === GoodId.rice ||
            good === GoodId.fish ||
            goodEntries(b.stock).length === 0,
          `${where}: non-food in a granary`,
        ).toBe(true);
      }
    }
  }
  for (const good of GOOD_IDS) {
    expect(goodCount(shelves, good), `${where}: panels vs bar ${good}`).toBe(
      me!.stock[good] ?? 0,
    );
  }
  // Rule 3: the market's sale buttons say "in your stores": the same
  // IN STORE number, which can be no less than what is FREE TO USE.
  const lines = saleLines(me!.priceCut, me!.economyPolicy);
  expect(lines.map(l => l.good)).toEqual([...TRADE_GOODS]);
  for (const {good} of lines) {
    const held = me!.stock[good] ?? 0;
    const free = freeToUse(world, 0, good);
    expect(held, `${where}: held ${good}`).toBe(goodCount(stores, good));
    // Nothing is booked off a shelf that is not there: a carrier would
    // walk to an empty shelf.
    expect(free, `${where}: overbooked ${good}`).toBeGreaterThanOrEqual(0);
    expect(held).toBeGreaterThanOrEqual(free);
    if (free < held) reach('goods booked off a shelf');
    if (held > 0) reach(`held ${good}`);
  }
  for (const b of world.buildings.values()) {
    if (b.dead) continue;
    if (goodEntries(b.quay).length > 0) reach('goods on a quay');
    if (!isStore(b) && goodEntries(b.outputs).length > 0) {
      reach('goods at a door');
    }
  }
  for (const u of world.units.values()) {
    if (!isDead(u) && u.carryCount > 0) reach('goods in a hand');
  }
}

function checkPeopleShown(world: World, where: string): void {
  const [me] = snapPlayers(world);
  // Rule 4: "people" is every living person, soldiers and trainees among
  // them, and the limit is the base plus each finished building's beds.
  expect(me!.population, `${where}: people`).toBe(people(world, 0));
  expect(me!.population).toBe(populationOf(world, 0));
  let cap = BASE_POPULATION_CAP;
  for (const b of world.buildings.values()) {
    if (!b.dead && b.owner === 0 && b.state === BuildingState.built) {
      cap += buildingDef(b.type).popCap;
    }
  }
  expect(me!.populationCap, `${where}: limit`).toBe(cap);
  expect(me!.populationCap).toBe(populationCapOf(world, 0));
}

function checkStipendShown(world: World, where: string): void {
  const [me] = snapPlayers(world);
  // Rule 5: "owed" is whole rice; the remainder of a share is not shown.
  const shares = getSlice(world, stipendSlice).get(0) ?? 0;
  expect(me!.stipendOwed, `${where}: owed`).toBe(
    Math.floor(shares / STIPEND_SHARES),
  );
}

function checkPanels(world: World, where: string): void {
  const [me] = snapPlayers(world);
  const booked = bookings(world);
  const snaps = new Map(snapBuildings(world).map(s => [s.id, s]));
  const jobs = getSlice(world, jobsSlice);
  // Rule 6a: what a site's panel says it still needs is cost less what has
  // gone in; "missing" is a good it really lacks.
  for (const b of world.buildings.values()) {
    if (b.dead || b.owner !== 0) continue;
    const snap = snaps.get(b.id)!;
    const def = buildingDef(b.type);
    if (b.state === BuildingState.site && b.upgrade === 0) {
      for (const good of GOOD_IDS) {
        expect(
          goodCount(b.needs, good) + goodCount(b.spent, good),
          `${where}: site ${b.id} good ${good}`,
        ).toBe(goodCount(def.cost, good));
      }
      expect(
        stillNeeded(snap).reduce((n, [, k]) => n + k, 0),
        `${where}: site ${b.id} still needed`,
      ).toBe(goodEntries(b.needs).reduce((n, [, k]) => n + Math.max(0, k), 0));
      reach('a site panel');
      // Inbound is never more than it still needs: a carrier is not sent
      // with a good the site will not take.
      for (const [good, need] of goodEntries(b.needs)) {
        expect(
          inbound(booked, b.id, good),
          `${where}: site ${b.id} over-booked ${good}`,
        ).toBeLessThanOrEqual(Math.max(0, need));
        if (inbound(booked, b.id, good) > 0) reach('inbound to a site');
      }
    }
    if (b.state === BuildingState.built && !b.paused) {
      const missingLine = inputLines(snap).filter(l => l.missing);
      const status = statusLine(snap);
      if (status.good !== 0) {
        reach('a panel names a missing good');
        // The good it names must really be short at the building: not among
        // its inputs, or among the tools in the stores.
        const named = status.good;
        const recipeNeed = missingLine.some(l => l.good === named);
        const tool = b.status === Status.noTool;
        const site = goodCount(b.needs, named) > 0;
        // A market names coin only while it has something to buy.
        const purse =
          named === GoodId.coin && buyOrdersOf(world, b.id).length > 0;
        expect(
          recipeNeed || tool || site || purse,
          `${where}: ${b.id} (${def.key}) names ${named} but lacks no such input`,
        ).toBe(true);
        if (tool) {
          expect(
            freeToUse(world, 0, named),
            `${where}: ${b.id} lacks a tool the stores can lend`,
          ).toBe(0);
        }
      }
      // Rule 7: the food line of heavy work flags "missing" only when the
      // sim would refuse to start a cycle (heavyFood.ts canStartCycle), and
      // its count is the larder of rice and fish, as the worker eats it.
      if (isHeavyWork(b)) {
        const food = inputLines(snap).find(l => l.good === 0)!;
        expect(food.have, `${where}: ${b.id} larder`).toBe(
          goodCount(b.inputs, GoodId.rice) + goodCount(b.inputs, GoodId.fish),
        );
        if (food.missing) {
          expect(canStartCycle(world, b), `${where}: ${b.id} food`).toBe(false);
        }
        reach('a heavy workplace panel');
      }
      // Inputs shown are the building's own, never more than it can hold
      // with what is on the way.
      for (const line of inputLines(snap)) {
        if (line.good === 0) continue;
        expect(line.have).toBe(goodCount(b.inputs, line.good));
        const coming = inbound(booked, b.id, line.good);
        expect(
          line.have + coming,
          `${where}: ${b.id} ${def.key} would hold ${line.have + coming} of ${line.good}`,
        ).toBeLessThanOrEqual(Math.max(def.inputCap, line.need) + 1);
      }
    }
  }
  // Rule 6b: every booking is real. A haul out of a source is still to
  // lift, and its good is on that shelf, or at the door; nothing is booked
  // at, or sent to, a building that is gone.
  for (const [unitId, job] of jobs) {
    const unit = world.units.get(unitId);
    expect(unit && !isDead(unit), `${where}: job of nobody ${unitId}`).toBe(
      true,
    );
    if (job.kind !== HAUL) continue;
    const to = world.buildings.get(job.to);
    expect(to && !to.dead, `${where}: haul to a gone building`).toBe(true);
    if (job.from >= 0 && job.phase === 0) {
      // From a building, or from goods lying where one was pulled down.
      const from = world.buildings.get(job.from);
      const lying = getSlice(world, heapsSlice).has(job.from);
      expect(
        (from && !from.dead) || lying,
        `${where}: haul from a gone building`,
      ).toBe(true);
    }
  }
  for (const b of world.buildings.values()) {
    if (b.dead || !isStore(b)) continue;
    for (const good of GOOD_IDS) {
      expect(
        reserved(booked, b.id, good),
        `${where}: ${b.id} booked more ${good} than the shelf holds`,
      ).toBeLessThanOrEqual(goodCount(b.stock, good));
    }
  }
  void me;
}

/** What a market's panel says about buying is what the sim goes by. */
function checkBuyingShown(world: World, where: string): void {
  const [me] = snapPlayers(world);
  const rise = priceRiseOf(world, 0);
  // Rule 8: each "costs" figure is what the next purchase will take.
  for (const line of buyLines(me!.buyPrices)) {
    expect(Math.round(line.price * 100), `${where}: price ${line.good}`).toBe(
      buyHundredths(line.good, rise),
    );
    if (goodCount(rise, line.good) > 0) reach('a dearer price');
  }
  for (const snap of snapBuildings(world)) {
    if (snap.owner !== 0 || snap.type !== B.market) continue;
    const market = world.buildings.get(snap.id)!;
    // The coin and the goods to sell are shown apart, and nothing is lost.
    expect({...goodsToSell(snap), ...coinToSpend(snap)}).toEqual(market.inputs);
    expect(snap.buying.orders.map(o => [o.good, o.target])).toEqual(
      buyOrdersOf(world, snap.id).map(o => [o.good, o.target]),
    );
    for (const order of snap.buying.orders) {
      reach('a purchase order');
      // "Have" counts what is coming, so it is no less than IN STORE.
      expect(order.have, `${where}: have ${order.good}`).toBeGreaterThanOrEqual(
        me!.stock[order.good] ?? 0,
      );
    }
  }
}

function busy(seed: number): void {
  const {world, p0} = strait(seed);
  const rng = new Rng(seed * 7919);
  const keep = new Set(
    [...world.buildings.values()]
      .filter(b => b.type === B.harbour)
      .map(b => b.id),
  );
  world.players[0]!.warriorPolicy = PolicyId.warriorClass;
  // The markets start out buying, so that there is a price to have raised.
  let commands: SimCommand[] = [...world.buildings.values()]
    .filter(b => b.type === B.market)
    .map(b => ({
      kind: CommandKind.setMarketBuys,
      buildingId: b.id,
      orders: [{good: GoodId.charcoal, target: 50}],
    }));
  for (let t = 0; t < TICKS; t++) {
    tickWorld(
      world,
      commands.map(cmd => ({playerId: 0, cmd})),
    );
    commands = [];
    // Looked at straight after a tick, before the next orders (a unit the
    // test itself kills is only cleaned up by the tick after).
    if (t % EVERY === 0) {
      const where = `seed ${seed} tick ${world.tick}`;
      checkGoodsShown(world, where);
      checkPeopleShown(world, where);
      checkStipendShown(world, where);
      checkPanels(world, where);
      checkBuyingShown(world, where);
    }
    if (t % 23 === 5) commands = mischief(world, rng, p0, keep);
  }
}

describe('HUD counts equal what the sim can use', () => {
  it.each(SEEDS)(
    'busy world, seed %i: goods, people, stipends, panels',
    seed => {
      busy(seed);
    },
    300_000,
  );

  it('the busy worlds reached what the rules are about', () => {
    for (const what of [
      'goods at a door',
      'goods in a hand',
      'a site panel',
      'inbound to a site',
      'a purchase order',
      'a dearer price',
    ]) {
      expect(reached[what] ?? 0, what).toBeGreaterThan(0);
    }
  });
});

/** A village that cannot grow or eat by itself: only what a test sets. */
function bareVillage(): {world: World; hq: Building} {
  const world = bareWorld(1, 64, 5);
  const m = playMin(world.map) + 20;
  const hq = placeBuilding(world, B.headquarters, 0, m, m, {built: true});
  hq.stock = {};
  return {world, hq};
}

describe('people and their limit', () => {
  it('a new settler comes only while the HUD shows a free bed, and the last bed fills', () => {
    const {world, hq} = bareVillage();
    const m = playMin(world.map) + 20;
    hq.stock = {[GoodId.rice]: 20};
    const room = snapPlayers(world)[0]!.populationCap;
    spawnSettlers(world, 0, m + 1, m + 6, room - 1);
    expect(snapPlayers(world)[0]!.population).toBe(room - 1);
    for (let t = 0; t < RECRUIT_TICKS * 4; t++) {
      tickWorld(world, []);
      const me = snapPlayers(world)[0]!;
      expect(me.population).toBeLessThanOrEqual(me.populationCap);
    }
    const me = snapPlayers(world)[0]!;
    expect(me.population).toBe(me.populationCap);
    // One bed was free: one rice was spent, no more.
    expect(hq.stock[GoodId.rice]).toBe(20 - RECRUIT_RICE);
  });

  it('soldiers in a garrison count as people, boats and horses do not', () => {
    const {world} = bareVillage();
    const m = playMin(world.map) + 20;
    const tower = placeBuilding(world, B.watchtower, 0, m + 8, m, {
      built: true,
    });
    const before = snapPlayers(world)[0]!;
    const archer = spawnUnit(world, U.ashigaru, 0, m + 3.5, m + 6.5);
    archer.inside = true;
    archer.homeId = tower.id;
    spawnUnit(world, U.packHorse, 0, m + 4.5, m + 6.5);
    spawnUnit(world, U.boat, 0, m + 5.5, m + 6.5);
    const after = snapPlayers(world)[0]!;
    expect(after.population).toBe(before.population + 1);
    expect(after.populationCap).toBe(
      before.populationCap + buildingDef(B.watchtower).popCap,
    );
  });
});

describe('stipends owed and paid', () => {
  function army() {
    const {world, hq} = bareVillage();
    const m = playMin(world.map) + 20;
    hq.paused = true; // no recruiting: stipends are the only rice eaten
    world.players[0]!.warriorPolicy = PolicyId.warriorClass;
    const soldiers = 6;
    for (let i = 0; i < soldiers; i++) {
      spawnUnit(world, U.ashigaru, 0, m + 1.5 + i, m + 6.5);
    }
    return {world, hq, soldiers};
  }

  it('what is owed plus what was paid is what was earned, to the share', () => {
    const {world, hq, soldiers} = army();
    const rate = stipendRate(U.ashigaru, PolicyId.warriorClass);
    expect(rate).toBeGreaterThan(0);
    const ticks = STIPEND_SHARES * 3;
    // Dry for the first stretch: owed grows and the bar's rice stays 0.
    for (let t = 0; t < ticks / 2; t++) tickWorld(world, []);
    const dry = snapPlayers(world)[0]!;
    expect(dry.stock[GoodId.rice] ?? 0).toBe(0);
    expect(dry.stipendOwed).toBe(
      Math.floor((rate * soldiers * (ticks / 2)) / STIPEND_SHARES),
    );
    expect(dry.stipendOwed).toBeGreaterThan(0);
    // Then rice arrives: the arrears are paid off from the shelf, and the
    // bar's rice falls by exactly the rice paid.
    hq.stock = {[GoodId.rice]: 60};
    const ledger = getSlice(world, ledgerSlice);
    const ateBefore = goodCount(ledger.consumed, GoodId.rice);
    for (let t = 0; t < ticks / 2; t++) tickWorld(world, []);
    const after = snapPlayers(world)[0]!;
    const paid = goodCount(ledger.consumed, GoodId.rice) - ateBefore;
    expect(after.stock[GoodId.rice] ?? 0).toBe(60 - paid);
    expect(after.stipendOwed).toBe(0);
    const earned = rate * soldiers * ticks;
    const left = getSlice(world, stipendSlice).get(0) ?? 0;
    expect(paid * STIPEND_SHARES + left).toBe(earned);
  });

  it('rice in a granary pays stipends, so the bar counts it', () => {
    const {world} = army();
    const m = playMin(world.map) + 20;
    const granary = placeBuilding(world, B.granary, 0, m + 10, m, {
      built: true,
    });
    granary.stock = {[GoodId.rice]: 10};
    const rate = stipendRate(U.ashigaru, PolicyId.warriorClass);
    expect(snapPlayers(world)[0]!.stock[GoodId.rice]).toBe(10);
    for (let t = 0; t < STIPEND_SHARES; t++) tickWorld(world, []);
    const me = snapPlayers(world)[0]!;
    const paid = 10 - (granary.stock[GoodId.rice] ?? 0);
    expect(me.stock[GoodId.rice] ?? 0).toBe(10 - paid);
    // Twelve rice are earned in that time and ten are on the shelf: all ten
    // go, and the last two stay owed.
    expect(paid).toBe(10);
    expect(me.stipendOwed).toBe(
      Math.floor((rate * 6 * STIPEND_SHARES) / STIPEND_SHARES) - 10,
    );
  });
});

describe('food shown for heavy work', () => {
  it('a last meal still covers the cycles, so an empty larder is not missing', () => {
    const {world} = bareVillage();
    const m = playMin(world.map) + 20;
    const quarry = placeBuilding(world, B.quarry, 0, m + 10, m, {built: true});
    const food = (): {missing: boolean; have: number} =>
      inputLines(snapBuildings(world).find(b => b.id === quarry.id)!).find(
        l => l.good === 0,
      )!;
    // Nothing on the shelf and no meal in hand: the worker cannot start.
    quarry.status = Status.noFood;
    expect(canStartCycle(world, quarry)).toBe(false);
    expect(food().missing).toBe(true);
    // A meal not yet used up: the sim lets the cycle start, and says so.
    getSlice(world, mealsSlice).set(quarry.id, 1);
    quarry.status = Status.ok;
    expect(canStartCycle(world, quarry)).toBe(true);
    expect(food()).toEqual({missing: false, have: 0, good: 0, need: 1});
  });
});
