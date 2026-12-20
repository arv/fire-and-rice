/**
 * Running the town: what to build next, what to pull down or rest, what to
 * improve, what the smithy should keep, and when to arm somebody. All of it
 * is worked out from the town as it stands, so it carries on from any state.
 */
import {tileIdx} from '../../shared/grid.ts';
import {exactDist} from '../../shared/math.ts';
import {footprintGap} from '../auras.ts';
import type {SimCommand} from '../commands.ts';
import {
  AI_BAD_SPOT_TICKS,
  AI_BREWERY_RICE,
  AI_BREWING_RICE,
  AI_CAP_ROOM,
  AI_CHARCOAL_BAND,
  AI_COIN_BAND,
  AI_DANGER_RADIUS,
  AI_DANGER_TICKS,
  AI_FISH_BAND,
  AI_IRON_SAND_BAND,
  AI_LOG_BAND,
  AI_LOG_RESERVE,
  AI_NO_GROUND_TICKS,
  AI_PIG_IRON_BAND,
  AI_RAID_QUIET_TICKS,
  AI_MATCHLOCKS_AHEAD,
  AI_MUSKETEER_SHARE,
  AI_POWDER_TO_ARM,
  AI_SAKE_BAND,
  AI_SPEARS_AHEAD,
  AI_STONE_BAND,
  AI_SWORD_BAND,
  AI_SULFUR_BAND,
  AI_WEIR_SPARE,
  type AiStockBand,
} from '../defs/ai.ts';
import {buildingDef} from '../defs/buildings.ts';
import {goodCount, NO_GOOD, totalGoods} from '../defs/goods.ts';
import {MAX_BUY_TARGET} from '../defs/market.ts';
import {missionAllows} from '../defs/missions.ts';
import {professionDef} from '../defs/professions.ts';
import {seasonAt} from '../defs/seasons.ts';
import {upgradeDef} from '../defs/upgrades.ts';
import {footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Policy from '../ids/policyIdEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import * as Season from '../ids/seasonIdEnum.ts';
import * as Tier from '../ids/tierIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {BuildingTypeId, GoodId, UnitTypeId as Kind} from '../ids/types.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import * as Upgrade from '../ids/upgradeIdEnum.ts';
import {TRADE_GOODS, tradeLock} from '../market.ts';
import {isStore, unreserved} from '../systems/logisticsJobs.ts';
import {buyOrdersOf, holdings} from '../systems/market.ts';
import {postOf} from '../systems/staffing.ts';
import {mayPlace} from '../tiers.ts';
import {type Building, carrying} from '../world.ts';
import {
  allOf,
  atDoors,
  builtOf,
  centreOf,
  inStore,
  canWork,
  isManned,
  lacking,
  spareTools,
  toSpare,
} from './census.ts';
import {isEarly, sawBand, wantsGuard, type AiContext} from './context.ts';
import {
  canPay,
  choosePolicies,
  stipendsFirst,
  holds,
  isPlanned,
  tradesAtMarket,
} from './policies.ts';
import {
  findSite,
  rockWithin,
  sandLeft,
  unseenGroundFor,
  ventsWithin,
  woodWithin,
} from './sites.ts';

/** How far a forester's planting can be from a woodcutter and still feed
 * it, as a gap between the two buildings. */
const TENDED_GAP = 7;

function carriersKept(ctx: AiContext): number {
  const {profile, census} = ctx;
  const base =
    census.tier >= Tier.domain
      ? profile.carriersDomain
      : profile.carriersVillage;
  // A seat that plans for the seasons has more hands out for the harvest,
  // which comes onto the paddies' doors all at once in autumn.
  const season = seasonAt(ctx.world.tick);
  const harvest =
    profile.winterRice > 0 &&
    (season === Season.summer || season === Season.autumn);
  return harvest ? base + HARVEST_HANDS : base;
}

/** Carriers a seat that plans for the seasons keeps back extra from summer
 * to the end of autumn. */
const HARVEST_HANDS = 2;

/** Sites that will want a worker once they stand. */
function postsComing(ctx: AiContext): number {
  return ctx.census.works.filter(
    b => b.state === State.site && buildingDef(b.type).workers > 0,
  ).length;
}

/** Carriers beyond those it keeps back and those its posts will take. */
function spareHands(ctx: AiContext): number {
  const {carriers, vacancies} = ctx.census;
  return carriers - vacancies - postsComing(ctx) - carriersKept(ctx);
}

/** Whether a woodcutter has, or will have, trees to cut. */
function hasWood(ctx: AiContext, b: Building): boolean {
  const {map} = ctx.world;
  if (woodWithin(map, footprintOf(b), buildingDef(b.type).radius) > 0) {
    return true;
  }
  return allOf(ctx.census, B.forester).some(
    f => footprintGap(footprintOf(f), footprintOf(b)) <= TENDED_GAP,
  );
}

function workingCutters(ctx: AiContext): number {
  return builtOf(ctx.census, B.woodcutter).filter(
    b => canWork(b) && hasWood(ctx, b),
  ).length;
}

/* Pulling down. */

/** Whether a building has nothing left to do where it stands. */
function isSpent(ctx: AiContext, b: Building): boolean {
  if (b.state === State.site) return b.status === Status.unreachable;
  const {map} = ctx.world;
  switch (b.type) {
    case B.woodcutter:
      return !hasWood(ctx, b);
    case B.quarry:
      return rockWithin(map, b) === 0 && ventsWithin(map, b) === 0;
    case B.ironSandPit:
      return sandLeft(map, b) === 0;
    default:
      return false;
  }
}

/**
 * The iron line cannot be started with its shovel gone elsewhere (or lost
 * with whoever carried it), and no smithy can forge another without it: a
 * forester is pulled down to have its shovel back.
 */
function shovelFrom(ctx: AiContext): Building | undefined {
  const {census} = ctx;
  const stuck = builtOf(census, B.ironSandPit).some(
    b => b.status === Status.noTool && !census.booked.enlisting.has(b.id),
  );
  if (!stuck || isForging(ctx) || amount(ctx, Good.shovel) > 0) return;
  // A shovel in somebody's hands is on its way to a shelf.
  for (const u of ctx.world.units.values()) {
    if (u.owner === ctx.owner && carrying(u, Good.shovel) > 0) return;
  }
  return builtOf(census, B.forester)
    .filter(b => b.workerId !== NO_ID)
    .at(-1);
}

/** One at a time: a spent building gives back half its materials and frees
 * its worker. */
function pullDown(ctx: AiContext): SimCommand[] {
  const spent =
    ctx.census.buildings.find(b => isSpent(ctx, b)) ?? shovelFrom(ctx);
  if (!spent) return [];
  ctx.note(`demolish ${buildingDef(spent.type).key}`);
  return [{kind: K.demolish, buildingId: spent.id}];
}

/* Resting what makes more than is wanted. */

/**
 * Whether rice is being kept back for winter, by what the store would have
 * to hold for `share` of the seat's aim. A seat that plans for the seasons
 * brews no sake from summer to the end of autumn while its rice is under
 * the whole of what it means to take into winter, nor in winter under half
 * of it, and recruits no new soldiers while under half, and a quarter in
 * winter. In spring, with the year's crop still to come, it spends what is
 * left.
 */
function savingRice(ctx: AiContext, share = 1): boolean {
  const {winterRice} = ctx.profile;
  if (winterRice === 0) return false;
  const season = seasonAt(ctx.world.tick);
  if (season === Season.spring) return false;
  const aim = winterRice * share * (season === Season.winter ? 0.5 : 1);
  return amount(ctx, Good.rice) < aim;
}

/** Whether a stock is over its band, from where it stands now: `on` is
 * whether it was over it before. */
function over(have: number, band: AiStockBand, on: boolean): boolean {
  return have >= band.full || (on && have > band.low);
}

/** Whether a building should rest now, given how much there is. Between
 * the two marks it stays as it is. */
function resting(b: Building, have: number, band: AiStockBand): boolean {
  return over(have, band, b.paused);
}

function amount(ctx: AiContext, good: GoodId): number {
  return inStore(ctx.census, good) + atDoors(ctx.census, good);
}

/** Whether this building should be paused, or undefined if it is not one the
 * brain rests. */
function shouldRest(ctx: AiContext, b: Building): boolean | undefined {
  const rest = restForStock(ctx, b);
  return rest === undefined ? undefined : rest || doorFull(b);
}

/** Whether its door is full: what it makes has nowhere to go (a town with no
 * store left, or ash nobody fetches), so it rests until the door is half
 * empty rather than hold the inputs a builder could use. One that takes no
 * inputs frees nothing by resting, and works again as soon as a cycle fits. */
function doorFull(b: Building): boolean {
  const {outputCap, recipes} = buildingDef(b.type);
  if (!recipes.some(r => totalGoods(r.inputs) > 0)) return false;
  // Full where production stops: when the largest cycle's goods no longer
  // fit (every recipe that takes inputs makes the same today).
  let made = 1;
  for (const r of recipes) made = Math.max(made, totalGoods(r.outputs));
  return over(
    totalGoods(b.outputs),
    {full: outputCap - made + 1, low: outputCap / 2},
    b.paused,
  );
}

/** shouldRest, by the stock of what it makes. */
function restForStock(ctx: AiContext, b: Building): boolean | undefined {
  switch (b.type) {
    case B.woodcutter:
      return resting(b, amount(ctx, Good.log), AI_LOG_BAND);
    case B.quarry:
      // One by a vent and away from the rock is there for the sulfur.
      if (rockWithin(ctx.world.map, b) === 0) {
        return resting(b, amount(ctx, Good.sulfur), AI_SULFUR_BAND);
      }
      return resting(b, amount(ctx, Good.stone), AI_STONE_BAND);
    case B.charcoalKiln:
      // With wood short, what there is goes to building.
      return (
        resting(b, amount(ctx, Good.charcoal), AI_CHARCOAL_BAND) ||
        (workingCutters(ctx) < 2 && toSpare(ctx.census, Good.log) < 2)
      );
    case B.ironSandPit:
      return resting(b, amount(ctx, Good.ironSand), AI_IRON_SAND_BAND);
    case B.tatara:
      return resting(b, amount(ctx, Good.pigIron), AI_PIG_IRON_BAND);
    case B.swordsmith:
      // Its charcoal is the tatara's too.
      return resting(b, amount(ctx, Good.sword), AI_SWORD_BAND);
    case B.sakeBrewery: {
      const rice = amount(ctx, Good.rice);
      if (rice <= AI_BREWING_RICE.low || savingRice(ctx)) return true;
      return rice >= AI_BREWING_RICE.full ? false : b.paused;
    }
    default:
      return undefined;
  }
}

/**
 * Whether nobody should be sent to take up a post here: it stands empty
 * where enemy soldiers have been seen of late. A worker killed there takes
 * the tool along, and some tools cannot be made again. What an outlying
 * building sees is little, so what it saw is remembered a while.
 */
function isDeathTrap(
  ctx: AiContext,
  b: Building,
  foes: readonly {x: number; y: number}[],
): boolean {
  const {memory, world} = ctx;
  const at = centreOf(b);
  if (foes.some(u => exactDist(u.x - at.x, u.y - at.y) <= AI_DANGER_RADIUS)) {
    memory.danger.set(b.id, world.tick + AI_DANGER_TICKS);
  }
  if (b.workerId !== NO_ID || postOf(b) === Profession.none) return false;
  return world.tick < (memory.danger.get(b.id) ?? 0);
}

/** Whether a post stands empty for a tool that cannot be had: tools lie in
 * stores, and the seat has none. */
function isStranded(b: Building, stores: boolean): boolean {
  return !stores && b.workerId === NO_ID && toolOf(b.type) !== NO_GOOD;
}

/** Whether it has anywhere to keep goods. */
function hasStore(ctx: AiContext): boolean {
  return ctx.census.buildings.some(b => b.state === State.built && isStore(b));
}

function restAndWake(ctx: AiContext): SimCommand[] {
  const out: SimCommand[] = [];
  const foes = ctx.sight.rivalSoldiers(ctx.world);
  const stores = hasStore(ctx);
  for (const b of ctx.census.buildings) {
    // A paused site gets no materials: sites are left alone.
    if (b.state !== State.built || b.upgrade !== 0) continue;
    const trap = isDeathTrap(ctx, b, foes);
    // What the brain paused only for that, it wakes when they are gone.
    const wanted = shouldRest(ctx, b);
    const idle = postOf(b) === Profession.none ? undefined : false;
    const paused = trap || isStranded(b, stores) || (wanted ?? idle);
    if (paused === undefined || paused === b.paused) continue;
    out.push({kind: K.setPaused, buildingId: b.id, paused});
  }
  return out;
}

/* The army's size, the smithy's list and arming. */

/** Soldiers it means to have: what the town can spare under the cap. */
function armyTarget(ctx: AiContext): number {
  const {census, profile} = ctx;
  const civilians =
    census.workers +
    census.vacancies +
    postsComing(ctx) +
    carriersKept(ctx) +
    1;
  // Its first guard it keeps whatever there is room for: with a fort go the
  // homes under it, just when it needs soldiers.
  const spared = Math.min(profile.armyMax, census.cap - civilians);
  const least = isEarly(ctx) ? profile.firstGuard : 0;
  return Math.max(spared, Math.min(profile.armyMax, least));
}

/** Whether the powder line is up: a powder mill at work and a matchlock
 * recipe open to the smithy. */
function hasPowderLine(ctx: AiContext): boolean {
  return (
    ctx.profile.muskets &&
    ctx.census.tier >= Tier.province &&
    isManned(ctx.census, B.powderMill)
  );
}

function smithyList(ctx: AiContext): SimCommand[] {
  if (allOf(ctx.census, B.smithy).length === 0) return [];
  const short =
    armyTarget(ctx) - ctx.census.soldiers.length - ctx.census.training;
  const keep = Math.max(1, Math.min(AI_SPEARS_AHEAD, short));
  const targets: {good: GoodId; keep: number}[] = [];
  // A samurai's armour comes before a spear.
  if (samuraiWanted(ctx) > 0) targets.push({good: Good.armour, keep: 1});
  targets.push({good: Good.spear, keep});
  if (hasPowderLine(ctx)) {
    const guns = Math.min(
      AI_MATCHLOCKS_AHEAD,
      Math.max(0, musketeersWanted(ctx)),
    );
    if (guns > 0) targets.push({good: Good.matchlock, keep: guns});
  }
  // The sim keeps every good the order left out after it, with none to keep.
  const have = ctx.world.players[ctx.owner]!.smithy;
  if (
    targets.every(
      (t, i) => have[i]?.good === t.good && have[i]?.keep === t.keep,
    ) &&
    have.slice(targets.length).every(t => t.keep === 0)
  ) {
    return [];
  }
  return [{kind: K.setSmithyPriorities, targets}];
}

/** How many more musketeers it would have, of the share of the army it
 * means them to be. */
function musketeersWanted(ctx: AiContext): number {
  const {census} = ctx;
  const guns = census.soldiers.filter(
    u => u.kind === UnitTypeId.musketeer,
  ).length;
  return Math.floor(armyTarget(ctx) * AI_MUSKETEER_SHARE) - guns;
}

/** Whether it means to arm samurai: a warrior class whose plan has a
 * swordsmith. It holds their gear from the day it chooses. */
function plansSamurai(ctx: AiContext): boolean {
  return (
    holds(ctx, Policy.warriorClass) &&
    ctx.profile.buildOrder.some(
      s => s.building === B.swordsmith && isPlanned(ctx, s),
    )
  );
}

/** Whether it arms samurai: that, in the third tier. */
function makesSamurai(ctx: AiContext): boolean {
  return ctx.census.tier >= Tier.province && plansSamurai(ctx);
}

/** How many more samurai it would have. A samurai is worth three ashigaru
 * and draws the stipend of two: a warrior class arms as many as it has the
 * gear for. */
function samuraiWanted(ctx: AiContext): number {
  if (!makesSamurai(ctx)) return 0;
  const {census} = ctx;
  return armyTarget(ctx) - census.soldiers.length - census.training;
}

/** The goods its plan's buildings, those it may put up now, are short of,
 * each with how many more of it the neediest of them wants to spare. */
function shortages(ctx: AiContext): Map<GoodId, number> {
  const {census, profile, world} = ctx;
  const player = world.players[ctx.owner]!;
  const out = new Map<GoodId, number>();
  for (const step of profile.buildOrder) {
    const {building: type, count, from, sulfur} = step;
    if (census.tier < from || countToward(ctx, type, sulfur) >= count) {
      continue;
    }
    const def = buildingDef(type);
    if (
      !isPlanned(ctx, step) ||
      !mayPlace(def, census.tier, player.warriorPolicy) ||
      !missionAllows(world.missionId, type) ||
      !isTimeFor(ctx, type)
    ) {
      continue;
    }
    for (const good of lacking(census, def.cost)) {
      if (tradeLock(good, census.tier, world.missionId) !== 0) continue;
      const short = goodCount(def.cost, good) - toSpare(census, good);
      out.set(good, Math.max(out.get(good) ?? 0, short));
    }
  }
  return out;
}

function sameGoods(a: readonly GoodId[], b: readonly GoodId[]): boolean {
  return a.length === b.length && a.every(g => b.includes(g));
}

/**
 * Its markets' trade. They sell what nothing in its town uses (the steel
 * the tatara makes beside pig iron, and horses) for the coin saltpetre
 * costs, and the fish it has over what it eats. With coin over what it
 * keeps, the first of them buys what the plan's buildings are short of: a
 * market buys until all the seat holds, what is promised to sites with
 * the rest, comes to its target. An order is given only to change what a
 * market does, and one that still reaches far enough is left standing.
 */
function trade(ctx: AiContext): SimCommand[] {
  const {world} = ctx;
  const out: SimCommand[] = [];
  // A market its plan did not build is its player's to trade at (a
  // mission's).
  if (!tradesAtMarket(ctx)) return out;
  const markets = builtOf(ctx.census, B.market);
  if (markets.length === 0) return out;
  // Coin taken in to buy with, and fish to sell, are the seat's still.
  const held = (good: GoodId): number =>
    amount(ctx, good) +
    markets.reduce((n, m) => n + goodCount(m.inputs, good), 0);
  const fish = held(Good.fish);
  const sake = held(Good.sake);
  const coin = held(Good.coin);
  // What samurai are armed with is not for sale.
  const spare: GoodId[] = plansSamurai(ctx) ? [] : [Good.steel, Good.horse];
  const guilds = holds(ctx, Policy.guilds);
  const lacks = shortages(ctx);
  const have = holdings(world, ctx.owner);
  const buyer = markets[0];
  const open = (good: GoodId): boolean =>
    tradeLock(good, ctx.census.tier, world.missionId) === 0;
  for (const m of markets) {
    const sales = [...spare];
    if (over(fish, AI_FISH_BAND, m.sales.includes(Good.fish))) {
      sales.push(Good.fish);
    }
    // The guilds pay more for what is crafted, and never less.
    if (guilds && over(sake, AI_SAKE_BAND, m.sales.includes(Good.sake))) {
      sales.push(Good.sake);
    }
    // The market takes up only what the seat may trade now: asked for the
    // rest, it would be asked again every think.
    const selling = sales.filter(open);
    if (!sameGoods(m.sales, selling)) {
      out.push({kind: K.setMarketSales, buildingId: m.id, goods: selling});
    }
    const had = buyOrdersOf(world, m.id);
    const buying = m === buyer && over(coin, AI_COIN_BAND, had.length > 0);
    // In the order the sim keeps them, and nothing it sells.
    const orders = TRADE_GOODS.filter(
      g => buying && lacks.has(g) && !selling.includes(g),
    ).map(good => ({
      good,
      target: Math.min(
        goodCount(have, good) + lacks.get(good)!,
        MAX_BUY_TARGET,
      ),
    }));
    // What it holds moves with every load carried: an order that still
    // reaches far enough stands.
    if (
      orders.length !== had.length ||
      orders.some(
        (o, i) => had[i]?.good !== o.good || had[i]!.target < o.target,
      )
    ) {
      out.push({kind: K.setMarketBuys, buildingId: m.id, orders});
    }
  }
  return out;
}

/** What a recruiting building has of a good, to arm somebody with. */
function gearIn(ctx: AiContext, home: Building, good: GoodId): number {
  return home.type === B.headquarters
    ? unreserved(ctx.census.booked, home, good)
    : goodCount(home.inputs, good) + inStore(ctx.census, good);
}

/** Arm one settler at a time, while there are people to spare. */
function arm(ctx: AiContext): SimCommand[] {
  const {census} = ctx;
  const {home} = census;
  if (!home || home.state !== State.built || !buildingDef(home.type).recruits) {
    return [];
  }
  if (census.training > 0) return [];
  if (census.soldiers.length >= armyTarget(ctx)) return [];
  if (spareHands(ctx) < 1) return [];
  const unit = recruit(ctx, home);
  if (unit === undefined) return [];
  // Nobody it could not pay: a soldier owed his stipend fights weaker. But
  // with a band at its town, a first guard owed is better than none.
  const pressed = wantsGuard(ctx) && sawBand(ctx, AI_RAID_QUIET_TICKS);
  if (!pressed && !canPay(ctx, unit, amount(ctx, Good.rice))) return [];
  return [{kind: K.assembleSoldier, buildingId: home.id, unit}];
}

/** Who to arm next: a samurai where there is all he takes; a musketeer
 * where there is a matchlock and powder for the first loads; otherwise an
 * ashigaru, where there is a spear. */
function recruit(ctx: AiContext, home: Building): Kind | undefined {
  const has = (good: GoodId): boolean => gearIn(ctx, home, good) >= 1;
  if (
    samuraiWanted(ctx) > 0 &&
    has(Good.sword) &&
    has(Good.armour) &&
    has(Good.horse)
  ) {
    return UnitTypeId.samurai;
  }
  if (
    hasPowderLine(ctx) &&
    musketeersWanted(ctx) > 0 &&
    has(Good.matchlock) &&
    amount(ctx, Good.gunpowder) >= AI_POWDER_TO_ARM
  ) {
    return UnitTypeId.musketeer;
  }
  return has(Good.spear) ? UnitTypeId.ashigaru : undefined;
}

/* Improving. */

/** Forts and castles it has or is making. */
function strongholds(ctx: AiContext): number {
  return ctx.census.buildings.filter(
    b => b.type === B.fort || b.type === B.castle || b.upgrade === Upgrade.fort,
  ).length;
}

/** Whether more room for people is on the way already. */
function roomComing(ctx: AiContext): boolean {
  return ctx.census.works.some(
    b =>
      b.upgrade === Upgrade.fort ||
      b.upgrade === Upgrade.castle ||
      (b.state === State.site && buildingDef(b.type).popCap > 0),
  );
}

function canAfford(
  ctx: AiContext,
  cost: Partial<Record<GoodId, number>>,
  spare = 0,
): boolean {
  return lacking(ctx.census, cost, -spare).length === 0;
}

/** Whether a builder and a place in the queue are there for more works. */
function mayStartWorks(ctx: AiContext): boolean {
  if (ctx.census.works.length >= ctx.profile.maxSites) return false;
  // A smithy waiting for a hammer must get one before builders take them
  // all: with none left, only that smithy could make another.
  return !ctx.census.buildings.some(
    b =>
      b.state === State.built &&
      b.status === Status.noTool &&
      b.missing === Good.hammer,
  );
}

/** Another fort when the cap is close: a watchtower made into one is the
 * cheapest. */
function makeRoom(ctx: AiContext): SimCommand | null {
  const {census, profile, world} = ctx;
  if (census.cap - census.population > AI_CAP_ROOM) return null;
  if (world.tick < profile.fortFromTick) return null;
  if (!missionAllows(world.missionId, B.fort)) return null;
  // The first fort is the plan's.
  if (strongholds(ctx) === 0 || strongholds(ctx) >= profile.maxForts) {
    return null;
  }
  if (roomComing(ctx) || !mayStartWorks(ctx)) return null;
  const tower = builtOf(census, B.watchtower).find(b => b.upgrade === 0);
  if (tower) {
    if (!canAfford(ctx, upgradeDef(Upgrade.fort).cost)) return null;
    return {kind: K.upgrade, buildingId: tower.id, upgrade: Upgrade.fort};
  }
  if (!canAfford(ctx, buildingDef(B.fort).cost)) return null;
  const site = findSite(ctx, B.fort);
  return site ? {kind: K.build, building: B.fort, ...site} : null;
}

/** The fort it would make its castle of now, if it is time for one. */
function fortForCastle(ctx: AiContext): Building | null {
  const {census, profile, world} = ctx;
  if (world.tick < profile.castleFromTick || census.tier < Tier.domain) {
    return null;
  }
  if (!missionAllows(world.missionId, B.castle)) return null;
  if (allOf(census, B.castle).length > 0 || roomComing(ctx)) return null;
  if (!isManned(census, B.tatara)) return null;
  return builtOf(census, B.fort).find(b => b.upgrade === 0) ?? null;
}

/** What a castle still lacks before work on it can start. The pig iron comes
 * as the furnace makes it: an upgrade is served ahead of the smithy. */
function lackingForCastle(ctx: AiContext): GoodId[] {
  const {[Good.pigIron]: _, ...rest} = upgradeDef(Upgrade.castle).cost;
  return lacking(ctx.census, rest);
}

/** One castle, from a fort, once there is iron for it. */
function raiseCastle(ctx: AiContext): SimCommand | null {
  const fort = fortForCastle(ctx);
  if (!fort || !mayStartWorks(ctx)) return null;
  if (lackingForCastle(ctx).length > 0) return null;
  return {kind: K.upgrade, buildingId: fort.id, upgrade: Upgrade.castle};
}

/** An irrigation weir on one paddy at a time: out of what is to spare, or
 * out of what there is when weirs come first. */
function irrigate(ctx: AiContext): SimCommand | null {
  const {census, profile} = ctx;
  if (profile.weirs === 'never' || census.tier < Tier.domain) return null;
  if (!isManned(census, B.smithy)) return null;
  if (!mayStartWorks(ctx)) return null;
  if (census.works.some(b => b.upgrade === Upgrade.irrigationWeir)) {
    return null;
  }
  const paddy = builtOf(census, B.ricePaddy).find(
    b => b.upgrade === 0 && !b.upgrades.includes(Upgrade.irrigationWeir),
  );
  const {cost} = upgradeDef(Upgrade.irrigationWeir);
  const spare = profile.weirs === 'first' ? 0 : AI_WEIR_SPARE;
  if (!paddy || !canAfford(ctx, cost, spare)) return null;
  return {
    kind: K.upgrade,
    buildingId: paddy.id,
    upgrade: Upgrade.irrigationWeir,
  };
}

/* Building. */

/** How many it has towards one step of the plan, sites included. */
function countToward(
  ctx: AiContext,
  type: BuildingTypeId,
  sulfur = false,
): number {
  if (type === B.fort) return strongholds(ctx);
  if (type === B.quarry) {
    // One with a vent to work, and no rock to work first, is there for the
    // sulfur: it gives no stone, and does not stand in for one that does.
    const {map} = ctx.world;
    return allOf(ctx.census, type).filter(
      b => (ventsWithin(map, b) > 0 && rockWithin(map, b) === 0) === sulfur,
    ).length;
  }
  if (type === B.watchtower) {
    return allOf(ctx.census, type).filter(b => b.upgrade !== Upgrade.fort)
      .length;
  }
  return allOf(ctx.census, type).length;
}

/** What the plan waits for beyond materials, tools and people. */
function isTimeFor(ctx: AiContext, type: BuildingTypeId): boolean {
  const {census, profile, world} = ctx;
  switch (type) {
    case B.fort:
      return world.tick >= profile.fortFromTick;
    case B.forester:
      return allOf(census, B.woodcutter).length > 0;
    case B.charcoalKiln:
      return workingCutters(ctx) >= 2;
    case B.tatara:
      return allOf(census, B.ironSandPit).length > 0;
    case B.smithy:
      return allOf(census, B.tatara).length > 0;
    case B.scribeHouse:
      return builtOf(census, B.ricePaddy).length >= 3;
    case B.stable:
      // Straw comes only with a harvest.
      return amount(ctx, Good.straw) >= 2;
    case B.shrine:
      return census.workers >= 10;
    case B.sakeBrewery:
      return amount(ctx, Good.rice) >= AI_BREWERY_RICE;
    case B.powderMill:
      return isManned(census, B.quarry) && allOf(census, B.market).length > 0;
    case B.harbour:
      return allOf(census, B.powderMill).length > 0;
    case B.swordsmith:
      return isManned(census, B.tatara);
    case B.teaHouse:
      // Nothing to brew before a garden grows tea, and its coin is the last
      // of its cost to come in, as a castle town's.
      return (
        allOf(census, B.teaPlantation).length > 0 &&
        amount(ctx, Good.coin) >=
          goodCount(buildingDef(B.teaHouse).cost, Good.coin)
      );
    case B.castleTown:
      // Its coin is the last of its cost to come in: the logs and stone are
      // not held for it before that.
      return (
        amount(ctx, Good.coin) >=
        goodCount(buildingDef(B.castleTown).cost, Good.coin)
      );
    default:
      return true;
  }
}

/** The tool a building's worker takes up, or NO_GOOD. */
function toolOf(type: BuildingTypeId): GoodId | typeof NO_GOOD {
  const def = buildingDef(type);
  return def.workers === 0 ? NO_GOOD : professionDef(def.worker).tool;
}

/** Whether the smithy will make a tool somebody waits for. A manned smithy
 * is not enough: with no pig iron coming it makes nothing, and the shovel
 * the iron-sand pit needs is one it cannot make for itself. */
function isForging(ctx: AiContext): boolean {
  const {census} = ctx;
  return (
    isManned(census, B.smithy) &&
    ((isManned(census, B.ironSandPit) && isManned(census, B.tatara)) ||
      amount(ctx, Good.pigIron) > 0)
  );
}

/** Whether a worker's tool can be had: one to spare that no more important
 * step waits with, or a smithy that will make it. */
function toolFor(
  ctx: AiContext,
  type: BuildingTypeId,
  kept: ReadonlyMap<GoodId, number>,
): boolean {
  const tool = toolOf(type);
  if (tool === NO_GOOD || (isForging(ctx) && !wantsGuard(ctx))) return true;
  return spareTools(ctx.census, tool) > (kept.get(tool) ?? 0);
}

function scoutFor(ctx: AiContext, type: BuildingTypeId, sulfur = false): void {
  ctx.memory.explore ??= unseenGroundFor(ctx, type, sulfur);
}

/** The next building the plan can start, if any. */
function construct(ctx: AiContext): SimCommand | null {
  const {census, memory, profile, world} = ctx;
  const player = world.players[ctx.owner]!;
  const cutters = workingCutters(ctx);
  /** Materials the castle or a more important step waits for: later ones
   * leave them be... */
  const held = new Set<GoodId>(fortForCastle(ctx) ? lackingForCastle(ctx) : []);
  /** ...and the tools such steps will want: a forester must not take the
   * shovel the iron-sand pit is waiting to be built for. */
  const kept = new Map<GoodId, number>();
  const wait = (type: BuildingTypeId, why: string): void => {
    const tool = toolOf(type);
    if (tool !== NO_GOOD) kept.set(tool, (kept.get(tool) ?? 0) + 1);
    ctx.note(`${buildingDef(type).key}: ${why}`);
  };
  for (const step of profile.buildOrder) {
    const {building: type, count, from, sulfur} = step;
    if (census.tier < from || countToward(ctx, type, sulfur) >= count) {
      continue;
    }
    if (!isPlanned(ctx, step)) continue;
    const def = buildingDef(type);
    if (!mayPlace(def, census.tier, player.warriorPolicy)) continue;
    if (!missionAllows(world.missionId, type)) continue;
    if (!isTimeFor(ctx, type)) continue;
    const goods = Object.keys(def.cost).map(Number) as GoodId[];
    // With no woodcutter at work there will be no more logs: that one
    // comes before anything else under way.
    const rescue = type === B.woodcutter && cutters === 0;
    if (!rescue && !mayStartWorks(ctx)) continue;
    if (def.workers > 0 && !rescue && spareHands(ctx) < 1) {
      wait(type, 'no hands');
      continue;
    }
    if (!toolFor(ctx, type, kept)) {
      wait(type, 'no tool');
      continue;
    }
    // With wood coming in, a site may start a load short.
    const short = rescue || cutters >= 2 ? 1 : 0;
    const missing = lacking(census, def.cost, short);
    if (missing.length > 0) {
      for (const good of missing) held.add(good);
      wait(type, `short of ${missing.join(',')}`);
      continue;
    }
    // These two soon pay back what they take; a quarry for sulfur does not.
    const repays = type === B.woodcutter || (type === B.quarry && !sulfur);
    if (!repays && goods.some(good => held.has(good))) continue;
    const logs = goodCount(def.cost, Good.log);
    if (
      type !== B.woodcutter &&
      cutters < 2 &&
      toSpare(census, Good.log) - logs < AI_LOG_RESERVE
    ) {
      continue;
    }
    if ((memory.noGround.get(type) ?? 0) > world.tick) {
      wait(type, 'no ground yet');
      continue;
    }
    const site = findSite(ctx, type, sulfur);
    if (!site) {
      memory.noGround.set(type, world.tick + AI_NO_GROUND_TICKS);
      scoutFor(ctx, type, sulfur);
      wait(type, 'no ground');
      continue;
    }
    memory.asked = {type, x: site.x, y: site.y};
    return {kind: K.build, building: type, ...site};
  }
  return null;
}

/** A build that left no building behind was turned down: leave that spot. */
function checkAsked(ctx: AiContext): void {
  const {asked} = ctx.memory;
  if (!asked) return;
  ctx.memory.asked = null;
  const there = ctx.census.buildings.some(
    b => b.type === asked.type && b.x === asked.x && b.y === asked.y,
  );
  if (there) return;
  const idx = tileIdx(asked.x, asked.y, ctx.world.map.size);
  ctx.memory.badSpots.set(idx, ctx.world.tick + AI_BAD_SPOT_TICKS);
}

/** The plan's builders come first to whatever the next paddy or woodcutter
 * needs: a paddy not planted in spring waits a year. */
function hurry(ctx: AiContext): SimCommand[] {
  const out: SimCommand[] = [];
  for (const b of ctx.census.works) {
    const first = b.type === B.ricePaddy || b.type === B.woodcutter;
    if (!first || b.priority || b.state !== State.site) continue;
    out.push({kind: K.setSitePriority, buildingId: b.id, priority: true});
  }
  return out;
}

/** Carriers below which a seat down to its castle cannot get rice to it. */
const HANDS_LEAST = 2;
/** Ticks between one worker given up for hands and the next. */
const HANDS_EVERY = 200;

/**
 * Down to a castle with no headquarters: no store to run a town from, and
 * the castle makes settlers only from rice a carrier brings it. With every
 * carrier dead nobody is ever born again, and rice piles at the paddies'
 * doors. Pulling down a building frees its worker to haul, so one is given
 * up, the least wanted first, until there are hands to feed the castle.
 */
function reviveHands(ctx: AiContext): SimCommand[] {
  const {census, memory, world} = ctx;
  const home = census.home;
  if (!home || home.type !== B.castle || home.state !== State.built) return [];
  if (census.carriers >= HANDS_LEAST || census.population >= census.cap) {
    return [];
  }
  if (world.tick - memory.released < HANDS_EVERY) return [];
  if (atDoors(census, Good.rice) + goodCount(home.inputs, Good.rice) < 1) {
    return [];
  }
  const staffed = census.buildings.filter(
    b => b.state === State.built && b.workerId !== NO_ID && b.id !== home.id,
  );
  // Rice and fish keep the people fed: those go last.
  const keep = (b: Building): boolean =>
    b.type === B.ricePaddy || b.type === B.fishery;
  const victim =
    staffed.find(b => !keep(b) && b.paused) ??
    staffed.find(b => !keep(b)) ??
    staffed[0];
  if (!victim) return [];
  memory.released = world.tick;
  ctx.note(`no hands: demolish ${buildingDef(victim.type).key}`);
  return [{kind: K.demolish, buildingId: victim.id}];
}

/** With no store, what a market sells for has nowhere to go: it is pulled
 * down, and its merchant hauls instead. */
function giveUpMarket(ctx: AiContext): SimCommand[] {
  const market = allOf(ctx.census, B.market)[0];
  if (!market) return [];
  ctx.note('no store: demolish market');
  return [{kind: K.demolish, buildingId: market.id}];
}

export function runEconomy(ctx: AiContext): SimCommand[] {
  // With nowhere to keep goods there is no town left to run: a site could
  // not even be reached.
  if (!hasStore(ctx)) {
    // Pulling the market down frees its merchant too: one thing at a time.
    // What fills its door meanwhile rests (doorFull).
    const market = giveUpMarket(ctx);
    return [
      ...(market.length > 0 ? market : reviveHands(ctx)),
      ...restAndWake(ctx),
    ];
  }
  // What it does next turns on what it chose: the choice holds from the
  // next beat.
  const choices = choosePolicies(ctx);
  if (choices.length > 0) return choices;
  checkAsked(ctx);
  const out = [
    ...stipendsFirst(ctx),
    ...pullDown(ctx),
    ...restAndWake(ctx),
    ...smithyList(ctx),
    ...trade(ctx),
    ...hurry(ctx),
    ...arm(ctx),
  ];
  // One new piece of work a think: the next sees what it took.
  const weirsFirst = ctx.profile.weirs === 'first';
  const works =
    makeRoom(ctx) ??
    raiseCastle(ctx) ??
    (weirsFirst ? irrigate(ctx) : null) ??
    construct(ctx) ??
    (weirsFirst ? null : irrigate(ctx));
  if (works) out.push(works);
  return out;
}
