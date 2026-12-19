/**
 * The matcher: what free carriers are sent to do. Every pass it works out
 * from scratch what is wanted and what there is to give, puts every move that
 * could be made in one order, and gives them out until the free carriers run
 * out. A move that nobody takes leaves no trace, so the order is always about
 * how things stand now.
 *
 * A working store is wanted for nothing, with one exception: the headquarters
 * recruits from its shelves, so it asks for rice as a castle does, and it is
 * brought from a granary or a doorstep. No other store asks for anything, so
 * nothing is carried back.
 *
 * The order:
 *  1. whoever has nothing to work with: an empty post, a building without
 *     one cycle's inputs, a site with no material at all;
 *  2. topping up to what each building likes to have on hand, and clearing
 *     a stack so full that its producer has stopped;
 *  3. clearing other goods nobody asked for into a store.
 * Except that a workshop out of a good is not served in step 1 while a site or
 * an upgrade still wants that good and stands ahead of it in the player's
 * order for it: scarce logs build the house before they feed the kiln.
 * Within a step the player's distribution order for the good decides, then
 * the shortest walk from where the good is to where it is wanted. Food close
 * to spoiling at a door is cleared in step 2, ahead of the topping up.
 *
 * A good goes by sea, between two of the seat's harbours, when walking to
 * one, the crossing and walking on from the other is quicker than walking all
 * the way (shipping.ts).
 *
 * Before the carriers, the pack horses take their pick of all those moves:
 * first whatever is least walking for each good brought, so that none passes
 * a full doorstep on its way to a farther one, and then, while there is room
 * on its back, whatever else lies at the doors it calls at or goes to them,
 * and what a short way aside adds (planTrips). The goods need not be alike.
 * A horse is led: one that stands alone is given the nearest free carrier,
 * if the trip is worth fetching it for.
 */
import {buildingDef} from '../defs/buildings.ts';
import {
  goodCount,
  goodDef,
  goodEntries,
  NO_GOOD,
  totalGoods,
} from '../defs/goods.ts';
import {STEP_TO_PILE} from '../defs/handling.ts';
import {
  CLEAR_AFTER_TICKS,
  CLEAR_STACK_AT,
  CONSUMER_OF,
  HARBOUR_HANDLING_COST,
  MIN_CARRIERS,
  PACK_STOPS,
  PACK_WORTH_LEADING,
  RESCUE_FOOD_TICKS,
  STORE_SOURCE_BIAS,
} from '../defs/logistics.ts';
import {professionDef} from '../defs/professions.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as Status from '../ids/buildingStatusEnum.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Consumer from '../ids/consumerIdEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Profession from '../ids/professionIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {ConsumerId, GoodId, Owner, ProfessionId} from '../ids/types.ts';
import {travelCost, UNREACHABLE} from '../routing.ts';
import {dict, int} from '../schema.ts';
import {
  findBuilding,
  isDead,
  isLaden,
  type Building,
  type Unit,
  type World,
} from '../world.ts';
import {isUpgrading, wantsCrew} from './constructionCrew.ts';
import {militarySupplies} from './fortifications.ts';
import {recruitsSettlers} from './garrisons.ts';
import {harbourNeed, isHarbour} from './harbour.ts';
import {heapsOf, type Place} from './logisticsHeaps.ts';
import {
  addBooking,
  bookings,
  carriersOf,
  carryOf,
  CREW,
  ENLIST,
  HAUL,
  inbound,
  isFree,
  isPackHorse,
  isStore,
  jobsSlice,
  LEAD,
  secondsSlice,
  TO_DEST,
  TO_SOURCE,
  trainOf,
  unreserved,
  type Bookings,
  type Job,
  type Train,
} from './logisticsJobs.ts';
import {consume} from './logisticsLedger.ts';
import {
  accepts,
  deliveredTo,
  doorIdx,
  nearestStore,
  reachableFromStore,
  storesOf,
} from './logisticsPlaces.ts';
import {consumerRank} from './logisticsPriorities.ts';
import {harness, setOut} from './logisticsTrains.ts';
import {isMarket, marketCoinNeed, marketWants} from './market.ts';
import {tileOf, walkRoute} from './movement.ts';
import {peopleNeeds, riceNeed, type Need} from './peopleNeeds.ts';
import {paddySupplies} from './productionPaddy.ts';
import {openHarbours, passageCost} from './shipping.ts';
import {awaitedGoods, nextToForge} from './smithing.ts';
import {isVacant, postOf} from './staffing.ts';
import {stipendHold} from './stipendArrears.ts';
import {defineSlice, getSlice} from './system.ts';
import {traineesSlice} from './trainees.ts';

/** By building: the tick its door stack stopped being empty. */
export const stackSinceSlice = defineSlice(
  'logistics.stackSince',
  dict(int(0)),
  () => new Map<number, number>(),
);

/** The shortage classes, most urgent first. */
const URGENT = 0;
const TOP_UP = 1;
const CLEAR = 2;

/** Ranks within a class. Consumers rank from 0 in steps of RANK_STEP. */
const RANK_WORKER = -30;
const RANK_BUILDER = -20;
const RANK_RESCUE = -5;
const RANK_STEP = 10;
const RANK_CLEAR = 10_000;

/** A number of moves still allowed. Several wants may share one. */
interface Limit {
  n: number;
}

/** Somewhere a number of one good is wanted. */
interface Want {
  to: Building;
  good: GoodId;
  cls: number;
  rank: number;
  /** A move for this want counts against each, and needs room in all. */
  limits: Limit[];
  /** Material for a site or an upgrade. */
  building?: true;
}

/** Somewhere a number of one good can be had. */
interface Source {
  at: Place;
  n: number;
  /** Rice a store keeps for stipends: only consumers ranked above
   * stipends may take it (holdForStipends). */
  held?: true;
}

/** One move that could be made. */
interface Move {
  cls: number;
  rank: number;
  cost: number;
  to: Building;
  good: GoodId | typeof NO_GOOD;
  limits: readonly Limit[];
  source: Source | undefined;
  /** Set when the good goes by sea: the harbours at each end, and `leg`,
   * the walk to the first of them. */
  passage?: Passage;
  /** A haul, or somebody taking up a post or joining an upgrade. */
  kind: Job['kind'];
}

/** Two harbours a boat can take goods between, and what that counts as. */
interface Crossing {
  near: Building;
  far: Building;
  cost: number;
}

interface Passage {
  near: Building;
  far: Building;
  /** All of it, boat and both walks, as walking cost. */
  cost: number;
  /** The carrier's own walk, to the near harbour. */
  leg: number;
}

/** Every way across by sea a seat has. */
function crossingsOf(world: World, owner: Owner): Crossing[] {
  const out: Crossing[] = [];
  const harbours = openHarbours(world, owner);
  for (const near of harbours) {
    for (const far of harbours) {
      if (far === near) continue;
      const cost = passageCost(world, near, far);
      if (cost !== undefined) out.push({near, far, cost});
    }
  }
  return out;
}

/**
 * The quickest way from one door to another by way of two harbours, if any:
 * walk to the near one, cross by boat, walk on from the far one.
 */
function bySea(
  world: World,
  crossings: readonly Crossing[],
  from: Place,
  to: Building,
): Passage | undefined {
  let best: Passage | undefined;
  for (const {near, far, cost: crossing} of crossings) {
    if (near === to || far === from) continue;
    const leg = travelCost(world, doorIdx(world, from), doorIdx(world, near));
    if (leg === UNREACHABLE) continue;
    const on = travelCost(world, doorIdx(world, far), doorIdx(world, to));
    if (on === UNREACHABLE) continue;
    const cost = leg + crossing + on;
    if (!best || cost < best.cost) best = {near, far, cost, leg};
  }
  return best;
}

/** How many more moves of one good all of these allow. */
function roomIn(limits: readonly Limit[]): number {
  return limits.reduce((least, l) => Math.min(least, l.n), Infinity);
}

function room(limits: readonly Limit[]): boolean {
  return roomIn(limits) > 0;
}

function take(limits: readonly Limit[], count: number): void {
  for (const l of limits) l.n -= count;
}

function byOrder(a: Move, b: Move): number {
  return (
    a.cls - b.cls ||
    a.rank - b.rank ||
    a.cost - b.cost ||
    a.to.id - b.to.id ||
    (a.source?.at.id ?? 0) - (b.source?.at.id ?? 0) ||
    a.good - b.good
  );
}

/** The recipe whose inputs a building asks for: its first with any, but for
 * a smithy, which stocks up for what it will forge next. */
function inputsWanted(world: World, b: Building) {
  const {recipes} = buildingDef(b.type);
  if (b.type === BuildingTypeId.smithy) {
    const next = recipes[nextToForge(world, b)];
    if (next) return next;
  }
  return recipes.find(r => goodEntries(r.inputs).length > 0);
}

function consumerOf(b: Building): ConsumerId {
  return b.state === State.site
    ? Consumer.construction
    : (CONSUMER_OF[b.type] ?? Consumer.construction);
}

function rankFor(
  world: World,
  b: Building,
  good: GoodId,
  consumer: ConsumerId = consumerOf(b),
): number {
  const rank = consumerRank(world, b.owner, good, consumer) * RANK_STEP;
  // "Supply this site first" puts it ahead of other construction.
  return b.state === State.site && b.priority ? rank - RANK_STEP / 2 : rank;
}

/**
 * What one building asks for, split by how badly. A good short of one cycle's
 * worth is asked for twice over: urgently for the shortfall, and again as
 * topping up for the whole room there is, the first counting against both.
 */
function wantsOf(world: World, b: Building, booked: Bookings): Want[] {
  const out: Want[] = [];
  const askAs = (
    consumer: ConsumerId,
    good: GoodId,
    cls: number,
    ...limits: Limit[]
  ): void => {
    if (room(limits)) {
      const rank = rankFor(world, b, good, consumer);
      out.push({to: b, good, cls, rank, limits});
    }
  };
  const ask = (good: GoodId, cls: number, ...limits: Limit[]): void =>
    askAs(consumerOf(b), good, cls, ...limits);
  const askFor = (need: Need): void => {
    const left = {n: need.want};
    const urgent = {n: need.urgent};
    for (const good of need.goods) {
      askAs(need.consumer, good, URGENT, left, urgent);
      askAs(need.consumer, good, TOP_UP, left);
    }
  };
  if (isStore(b) && b.state === State.built) {
    if (recruitsSettlers(b)) askFor(riceNeed(booked, b));
    return out;
  }
  // What of the goods on the way an upgrade will take (it is served first).
  const forUpgrade = (good: GoodId): number =>
    isUpgrading(b)
      ? Math.min(inbound(booked, b.id, good), goodCount(b.needs, good))
      : 0;
  if (isUpgrading(b) && reachableFromStore(world, b)) {
    const first = {
      n: goodEntries(b.needs).some(([g]) => forUpgrade(g)) ? 0 : 1,
    };
    for (const [good, n] of goodEntries(b.needs)) {
      const left = {n: n - forUpgrade(good)};
      if (left.n <= 0) continue;
      const rank =
        consumerRank(world, b.owner, good, Consumer.upgrade) * RANK_STEP -
        (b.priority ? RANK_STEP / 2 : 0);
      const building = true;
      const want = {to: b, good, rank, building} as const;
      out.push({...want, cls: URGENT, limits: [left, first]});
      out.push({...want, cls: TOP_UP, limits: [left]});
    }
  }
  if (b.state === State.site) {
    if (!reachableFromStore(world, b)) return out;
    const empty =
      deliveredTo(b) === 0 &&
      goodEntries(b.needs).every(([good]) => inbound(booked, b.id, good) === 0);
    // One load, of whatever can be had, gets an empty site going.
    const first = {n: empty ? 1 : 0};
    for (const [good, n] of goodEntries(b.needs)) {
      const left = {n: n - inbound(booked, b.id, good)};
      ask(good, URGENT, left, first);
      ask(good, TOP_UP, left);
    }
    for (const want of out) want.building = true;
    return out;
  }
  for (const need of peopleNeeds(world, booked, b)) askFor(need);
  // A military building's powder (fortifications.ts) and a fertilised
  // paddy's ash (productionPaddy.ts). Powder on the way to a volley drill
  // going in is the upgrade's, not the garrison's.
  for (const [good, n] of [...militarySupplies(b), ...paddySupplies(b)]) {
    const have =
      (b.inputs[good] ?? 0) + inbound(booked, b.id, good) - forUpgrade(good);
    ask(good, TOP_UP, {n: n - have});
  }
  if (isMarket(b)) {
    askFor(marketCoinNeed(world, booked, b));
    // Selling never counts as being short: it takes what others leave.
    const wanted = marketWants(world, b, good => inbound(booked, b.id, good));
    const space = {n: wanted.room};
    for (const [good, n] of wanted.goods) ask(good, TOP_UP, {n}, space);
    return out;
  }
  if (isHarbour(b)) {
    askFor(harbourNeed(world, booked, b));
    return out;
  }
  const recipe = inputsWanted(world, b);
  if (!recipe) return out;
  const cap = buildingDef(b.type).inputCap;
  // In the distribution order a smithy forging matchlocks stands apart.
  const consumer = goodEntries(recipe.outputs).some(
    ([good]) => good === Good.matchlock,
  )
    ? Consumer.smithyMatchlocks
    : consumerOf(b);
  for (const [good, perCycle] of goodEntries(recipe.inputs)) {
    const have =
      (b.inputs[good] ?? 0) + inbound(booked, b.id, good) - forUpgrade(good);
    const left = {n: cap - have};
    askAs(consumer, good, URGENT, left, {n: perCycle - have});
    askAs(consumer, good, TOP_UP, left);
  }
  return out;
}

/** Workshops short of a good wait their turn for it behind the sites and
 * upgrades that stand ahead of them for it: their want is no longer urgent. */
function buildFirst(wants: readonly Want[]): void {
  const building = new Map<GoodId, number>();
  for (const w of wants) {
    if (!w.building || !room(w.limits)) continue;
    building.set(w.good, Math.min(w.rank, building.get(w.good) ?? Infinity));
  }
  for (const w of wants) {
    if (!w.building && w.rank > (building.get(w.good) ?? Infinity)) {
      w.cls = Math.max(w.cls, TOP_UP);
    }
  }
}

/** Whether goods nobody asked for should leave this stack for a store. */
function clearable(
  world: World,
  b: Building,
  good: GoodId,
  since: number,
): boolean {
  return (
    totalGoods(b.outputs) >= CLEAR_STACK_AT ||
    world.tick - since >= CLEAR_AFTER_TICKS ||
    goodDef(good).food
  );
}

/** Keep each door stack's age. */
function ageStacks(world: World, owned: readonly Building[]): void {
  const since = getSlice(world, stackSinceSlice);
  for (const b of owned) {
    if (totalGoods(b.outputs) === 0) since.delete(b.id);
    else if (!since.has(b.id)) since.set(b.id, world.tick);
  }
}

/** A site's claim on a builder: those with everything delivered first, then
 * those with something to work with. */
function builderRank(b: Building): number {
  // An upgrade is never an empty plot: it ranks as a site that has begun.
  const begun = isUpgrading(b) || deliveredTo(b) > 0;
  const ready = totalGoods(b.needs) === 0 ? 0 : begun ? 1 : 2;
  return RANK_BUILDER + ready * 2 - (b.priority ? 1 : 0);
}

/** Whether a seat has a builder with no site. */
function hasSpareBuilder(world: World, owner: Owner): boolean {
  for (const u of world.units.values()) {
    if (
      u.owner === owner &&
      !isDead(u) &&
      u.profession === Profession.builder &&
      u.homeId === NO_ID
    ) {
      return true;
    }
  }
  return false;
}

/** Carriers on their way to stop being carriers: to a post, or to be
 * armed. */
function leavingOf(world: World, owner: Owner): number {
  let n = 0;
  for (const [id, j] of getSlice(world, jobsSlice)) {
    if (j.kind === HAUL || j.kind === LEAD) continue;
    if (world.units.get(id)?.owner === owner) n++;
  }
  for (const id of getSlice(world, traineesSlice).keys()) {
    if (world.units.get(id)?.owner === owner) n++;
  }
  return n;
}

/** The free carrier nearest on foot to a tile, taken out of the list. */
function takeNearest(
  world: World,
  free: Unit[],
  target: number,
): Unit | undefined {
  let best = -1;
  let bestCost = UNREACHABLE;
  for (let i = 0; i < free.length; i++) {
    const cost = travelCost(world, tileOf(world, free[i]!), target);
    if (cost < bestCost) {
      best = i;
      bestCost = cost;
    }
  }
  if (best < 0) return undefined;
  const [unit] = free.splice(best, 1);
  return unit;
}

/** Put a unit on a job and set it walking to the first end of it. False if
 * it cannot walk there. */
function start(
  world: World,
  unit: Unit,
  job: Job,
  to: Building,
  from: Place | undefined,
  booked: Bookings,
): boolean {
  const door = doorIdx(world, from ?? to);
  if (!walkRoute(world, unit, door)) return false;
  // Where the load lies already: it steps round to the pile first.
  if (from && tileOf(world, unit) === door) {
    job.until = world.tick + STEP_TO_PILE;
  }
  getSlice(world, jobsSlice).set(unit.id, job);
  addBooking(booked, job);
  return true;
}

function job(
  kind: Job['kind'],
  good: Job['good'],
  from: Place | undefined,
  to: Building,
  count = good === NO_GOOD ? 0 : 1,
): Job {
  return {
    kind,
    good,
    count,
    from: from?.id ?? NO_ID,
    to: to.id,
    phase: from ? TO_SOURCE : TO_DEST,
    until: 0,
    shipTo: NO_ID,
    dest: NO_ID,
  };
}

/** A haul by sea: to the near harbour's quay, for a boat to take across. */
function seaJob(good: GoodId, from: Place, move: Move, count = 1): Job {
  const {near, far} = move.passage!;
  return {
    ...job(HAUL, good, from, near, count),
    shipTo: far.id,
    dest: move.to.id,
  };
}

/** Where goods nobody is waiting for should go from `here`: to whoever
 * wants the lot most, else to a store, else nowhere. */
function homeFor(
  world: World,
  here: number,
  good: GoodId,
  count: number,
  wants: readonly Want[],
  stores: readonly Building[],
): {to: Building | undefined; want: Want | undefined} {
  let best: Want | undefined;
  let bestCost = UNREACHABLE;
  for (const want of wants) {
    // The whole lot or none of it.
    if (want.good !== good || roomIn(want.limits) < count) continue;
    const cost = travelCost(world, here, doorIdx(world, want.to));
    if (cost === UNREACHABLE) continue;
    if (
      !best ||
      want.cls < best.cls ||
      (want.cls === best.cls &&
        (want.rank < best.rank || (want.rank === best.rank && cost < bestCost)))
    ) {
      best = want;
      bestCost = cost;
    }
  }
  return {
    to: best?.to ?? nearestStore(world, stores, here, good),
    want: best,
  };
}

/** Send on whoever stands free with a good in hand (a job fell through, or
 * a trade was given up): to whoever wants it most, else to a store. A seat
 * without a store leaves it behind. */
function placeCarried(
  world: World,
  unit: Unit,
  wants: readonly Want[],
  stores: readonly Building[],
  booked: Bookings,
): void {
  const here = tileOf(world, unit);
  /** For the good in each hand: a haul to where it should go, or nothing.
   * The room it goes to is taken at once, so the other hand's good does not
   * count on it too. */
  const home = (good: GoodId | typeof NO_GOOD, count: number) => {
    if (good === NO_GOOD) return undefined;
    const {to, want} = homeFor(world, here, good, count, wants, stores);
    if (want) take(want.limits, count);
    if (to) return {leg: job(HAUL, good, undefined, to, count), want};
    // With no store left it would be held for ever, and the hands with it.
    if (stores.length === 0) consume(world, unit.owner, good, count);
    return undefined;
  };
  const homes = [
    home(unit.carryGood, unit.carryCount),
    home(unit.secondGood, unit.secondCount),
  ];
  if (stores.length === 0) {
    if (!homes[0]) [unit.carryGood, unit.carryCount] = [NO_GOOD, 0];
    if (!homes[1]) [unit.secondGood, unit.secondCount] = [NO_GOOD, 0];
  }
  // A job is for what is in hand: the other good is the second's.
  if (!homes[0] && homes[1]) {
    homes.reverse();
    [unit.carryGood, unit.secondGood] = [unit.secondGood, unit.carryGood];
    [unit.carryCount, unit.secondCount] = [unit.secondCount, unit.carryCount];
  }
  const [now, then] = homes;
  if (!now) return;
  const to = findBuilding(world, now.leg.to)!;
  if (!start(world, unit, now.leg, to, undefined, booked)) {
    for (const home of homes) {
      if (home?.want) take(home.want.limits, -home.leg.count);
    }
    return;
  }
  if (then) {
    getSlice(world, secondsSlice).set(unit.id, then.leg);
    addBooking(booked, then.leg);
  }
}

/** The same for what a pack horse has aboard that nobody is waiting for. */
function placeAboard(
  world: World,
  horse: Unit,
  train: Train,
  wants: readonly Want[],
  stores: readonly Building[],
  booked: Bookings,
): void {
  const here = tileOf(world, horse);
  for (const leg of train.legs) {
    if (leg.to !== NO_ID) continue;
    const good = leg.good as GoodId;
    const {to, want} = homeFor(world, here, good, leg.count, wants, stores);
    if (to) {
      leg.to = to.id;
      addBooking(booked, leg);
      if (want) take(want.limits, leg.count);
    } else if (stores.length === 0) {
      consume(world, horse.owner, good, leg.count);
      leg.count = 0;
    }
  }
  train.legs = train.legs.filter(leg => leg.count > 0);
}

/** A pack horse and its train. */
interface Team {
  horse: Unit;
  train: Train;
}

/**
 * Give each idle pack horse a trip. Its first haul is the one that is least
 * walking for each good brought, the way to the load counted too: a near
 * load before a far one, and a full one before a lone good beside it. Where
 * a load goes is the order's to say (`moves` is sorted): the walk only picks
 * which load.
 *
 * Then the room left on its back is filled, in the order's own order, with
 * hauls of any goods that fit the trip: between doors it calls at anyway,
 * or with a door more where the way aside to it is shorter than the haul
 * itself, which a carrier would otherwise walk. No trip calls at more than
 * PACK_STOPS doors.
 *
 * A horse with nobody at its head gets the free carrier nearest to it, if
 * the trip is worth the fetching (PACK_WORTH_LEADING); those carriers are
 * taken out of `free`.
 */
function planTrips(
  world: World,
  teams: Team[],
  free: Unit[],
  moves: readonly Move[],
  booked: Bookings,
): void {
  // A horse that is a good is led by hand, not lashed on another.
  const hauls = moves.filter(
    m => m.kind === HAUL && m.source && m.good !== Good.horse,
  );
  /** The door a load is set down at: of a good going by sea, the quay. */
  const end = (move: Move): Building => move.passage?.near ?? move.to;
  /** The walk itself, without the lean toward goods at a door: of a good
   * going by sea, the walk to the quay. */
  const length = (move: Move): number =>
    move.passage?.leg ??
    move.cost - (isStore(move.source!.at) ? STORE_SOURCE_BIAS : 0);
  const between = (a: Place, b: Place): number =>
    travelCost(world, doorIdx(world, a), doorIdx(world, b));
  /** The moves still open, each load only to where it is wanted most (a
   * place may ask twice, for what it is short of and to top it up). */
  const open = function* (): Generator<Move> {
    const bound = new Map<Source, Building>();
    for (const move of hauls) {
      const source = move.source!;
      if (source.n <= 0 || !room(move.limits)) continue;
      if ((bound.get(source) ?? move.to) !== move.to) continue;
      bound.set(source, move.to);
      yield move;
    }
  };
  while (teams.length > 0) {
    let best: {move: Move; team: Team} | undefined;
    let bestWalk = Infinity;
    for (const move of open()) {
      const source = move.source!;
      const door = doorIdx(world, source.at);
      for (const team of teams) {
        const there = travelCost(world, tileOf(world, team.horse), door);
        if (there === UNREACHABLE) continue;
        const count = Math.min(
          carryOf(team.horse),
          source.n,
          roomIn(move.limits),
        );
        const walk = (there + length(move)) / count;
        if (walk < bestWalk) {
          best = {move, team};
          bestWalk = walk;
        }
      }
    }
    if (!best) return;
    const {team} = best;
    const {horse, train} = team;
    teams.splice(teams.indexOf(team), 1);

    const trip: {move: Move; count: number}[] = [];
    let left = carryOf(horse);
    const add = (move: Move): void => {
      const count = Math.min(left, move.source!.n, roomIn(move.limits));
      take(move.limits, count);
      move.source!.n -= count;
      left -= count;
      trip.push({move, count});
    };
    add(best.move);
    const picks: Place[] = [best.move.source!.at];
    const drops = [end(best.move)];
    // What is passed over stays claimed by whoever wants it most.
    const claimed = new Map<Source, Building>();
    for (const move of hauls) {
      if (left === 0) break;
      const source = move.source!;
      if (source.n <= 0 || !room(move.limits)) continue;
      if ((claimed.get(source) ?? move.to) !== move.to) continue;
      const from = source.at;
      const to = end(move);
      const newFrom = !picks.includes(from);
      const newTo = !drops.includes(to);
      if (newFrom || newTo) {
        let aside = picks.length + drops.length + +newFrom + +newTo;
        aside = aside > PACK_STOPS ? Infinity : 0;
        if (newFrom) aside += Math.min(...picks.map(p => between(p, from)));
        if (newTo) aside += Math.min(...drops.map(d => between(d, to)));
        if (aside >= length(move)) {
          claimed.set(source, move.to);
          continue;
        }
      }
      add(move);
      if (newFrom) picks.push(from);
      if (newTo) drops.push(to);
    }

    const worth = carryOf(horse) - left >= PACK_WORTH_LEADING;
    const led =
      train.leader !== NO_ID || (worth && harnessNearest(world, horse, free));
    if (!led) {
      for (const {move, count} of trip) {
        take(move.limits, -count);
        move.source!.n += count;
      }
      continue;
    }
    for (const {move, count} of trip) {
      const from = move.source!.at;
      const good = move.good as GoodId;
      const leg = move.passage
        ? seaJob(good, from, move, count)
        : job(HAUL, good, from, move.to, count);
      train.legs.push(leg);
      addBooking(booked, leg);
    }
    setOut(world, train);
  }
}

/** The most of the order's moves looked at for a second errand. */
const SECOND_LOOK = 24;

/**
 * Another haul for a carrier with a hand free after `move`, of any good:
 * the first in the order's own order whose fetching and bringing on the
 * same walk adds less walking than the haul alone would cost whoever else
 * took it. It calls at both doors it fetches from, the cheaper way round,
 * then at both it brings to, the nearer first, as it will on the day
 * (logistics.ts). `first` if its door is the one to go to first.
 */
function secondFor(
  world: World,
  unit: Unit,
  move: Move,
  count: number,
  moves: readonly Move[],
): {move: Move; leg: Job; first: boolean} | undefined {
  const here = tileOf(world, unit);
  const door = (p: Place): number => doorIdx(world, p);
  const cost = (a: number, b: number): number => travelCost(world, a, b);
  const pickA = door(move.source!.at);
  const dropA = door(move.to);
  const alone = cost(here, pickA) + cost(pickA, dropA);
  if (alone >= UNREACHABLE) return undefined;
  /** From the last pick-up, both drops, the nearer first. */
  const drops = (from: number, dropB: number): number => {
    const [a, b] = [cost(from, dropA), cost(from, dropB)];
    return a <= b ? a + cost(dropA, dropB) : b + cost(dropB, dropA);
  };
  let looked = 0;
  for (const other of moves) {
    if (looked >= SECOND_LOOK) break;
    if (other === move || other.kind !== HAUL || other.passage) continue;
    const source = other.source;
    // What `move` takes is already off its door and its room.
    if (!source || source.n <= 0 || !room(other.limits)) continue;
    const n = Math.min(carryOf(unit) - count, source.n, roomIn(other.limits));
    looked++;
    const pickB = door(source.at);
    const dropB = door(other.to);
    const own = cost(pickB, dropB);
    if (own >= UNREACHABLE) continue;
    const aFirst = cost(here, pickA) + cost(pickA, pickB) + drops(pickB, dropB);
    const bFirst = cost(here, pickB) + cost(pickB, pickA) + drops(pickA, dropB);
    const both = Math.min(aFirst, bFirst);
    if (both - alone >= own) continue;
    return {
      move: other,
      leg: job(HAUL, other.good, source.at, other.to, n),
      first: bFirst < aFirst,
    };
  }
  return undefined;
}

/** Send the free carrier nearest a horse to lead it. False if there is
 * nobody who can walk to it. */
function harnessNearest(world: World, horse: Unit, free: Unit[]): boolean {
  const leader = takeNearest(world, free, tileOf(world, horse));
  return leader !== undefined && harness(world, horse, leader);
}

/** Hand out work to one seat's free carriers. */
/**
 * Sets aside the rice the seat's soldiers' stipends need (stipendHold), as
 * sources of their own: from its stores first, those that have most first,
 * then from its doors, where a harvest lies until it is carried in (it is
 * still carried in: clearing a door looks at no hold). Answers the rank a
 * want must come in under to take it: that of stipends in the seat's order
 * for rice. Stipends are paid from what nobody has booked, so whatever
 * ranks below them must leave it be.
 */
function holdForStipends(
  world: World,
  owner: Owner,
  sources: Map<GoodId, Source[]>,
): number {
  const rice = sources.get(Good.rice);
  let hold = rice ? stipendHold(world, owner) : 0;
  if (!rice || hold === 0) return Infinity;
  const most = (a: Source, z: Source): number => z.n - a.n || a.at.id - z.at.id;
  const shelves = [
    ...rice.filter(s => isStore(s.at)).sort(most),
    ...rice.filter(s => !isStore(s.at)).sort(most),
  ];
  for (const s of shelves) {
    if (hold === 0) break;
    const n = Math.min(s.n, hold);
    s.n -= n;
    hold -= n;
    rice.push({at: s.at, n, held: true});
  }
  sources.set(
    Good.rice,
    rice.filter(s => s.n > 0),
  );
  return consumerRank(world, owner, Good.rice, Consumer.stipends) * RANK_STEP;
}

export function matchSeat(world: World, owner: Owner): void {
  const owned: Building[] = [];
  for (const b of world.buildings.values()) {
    if (b.owner === owner && !b.dead) owned.push(b);
  }
  ageStacks(world, owned);

  let free: Unit[] = [];
  const horses: Team[] = [];
  for (const u of world.units.values()) {
    if (u.owner !== owner) continue;
    if (isFree(world, u)) free.push(u);
    else if (isPackHorse(u)) horses.push({horse: u, train: trainOf(world, u)});
  }
  if (free.length === 0 && horses.length === 0) return;

  const booked = bookings(world);
  const stores = storesOf(world, owner);
  const wants: Want[] = [];
  for (const b of owned) {
    if (!b.paused) wants.push(...wantsOf(world, b, booked));
  }
  buildFirst(wants);

  for (const unit of free) {
    if (isLaden(unit)) placeCarried(world, unit, wants, stores, booked);
  }
  free = free.filter(u => !isLaden(u) && isFree(world, u));
  for (const {horse, train} of horses) {
    placeAboard(world, horse, train, wants, stores, booked);
    // What has somewhere to go needs someone to take it there.
    if (train.leader === NO_ID && train.legs.some(leg => leg.to !== NO_ID)) {
      harnessNearest(world, horse, free);
    }
  }
  // The horses with nothing to do, that have a leader or could get one.
  const idle = horses.filter(
    ({train}) =>
      train.legs.length === 0 && (train.leader !== NO_ID || free.length > 0),
  );
  if (free.length === 0 && idle.length === 0) return;

  // What there is of each good, on doorsteps and on shelves.
  const sources = new Map<GoodId, Source[]>();
  const supply = (b: Place, good: GoodId): void => {
    const n = unreserved(booked, b, good);
    if (n <= 0) return;
    let list = sources.get(good);
    if (!list) sources.set(good, (list = []));
    list.push({at: b, n});
  };
  for (const b of owned) {
    if (isStore(b)) {
      if (b.state !== State.built) continue;
      for (const [good] of goodEntries(b.stock)) supply(b, good);
    } else {
      for (const [good] of goodEntries(b.outputs)) supply(b, good);
    }
  }
  // What lies where a building was pulled down.
  const heaps = heapsOf(world, owner);
  for (const heap of heaps) {
    for (const [good] of goodEntries(heap.goods)) supply(heap, good);
  }

  const heldAbove = holdForStipends(world, owner, sources);

  const moves: Move[] = [];
  const walk = (from: Place, to: Building): number =>
    travelCost(world, doorIdx(world, from), doorIdx(world, to));
  // A good goes by sea when that way, boat and walks together, is quicker.
  const crossings = crossingsOf(world, owner);

  for (const want of wants) {
    for (const source of sources.get(want.good) ?? []) {
      if (source.at === want.to) continue;
      if (source.held && want.rank >= heldAbove) continue;
      let cost = walk(source.at, want.to);
      let passage: Passage | undefined;
      // No crossing is quicker than its handling alone.
      if (crossings.length > 0 && cost > HARBOUR_HANDLING_COST) {
        const sea = bySea(world, crossings, source.at, want.to);
        if (sea && sea.cost < cost) {
          passage = sea;
          cost = sea.cost;
        }
      }
      if (cost === UNREACHABLE) continue;
      if (isStore(source.at)) cost += STORE_SOURCE_BIAS;
      moves.push({
        ...(passage ? {passage} : {}),
        cls: want.cls,
        rank: want.rank,
        cost,
        to: want.to,
        good: want.good,
        limits: want.limits,
        source,
        kind: HAUL,
      });
    }
  }

  // Empty posts: fetch the trade's tool from a store, or walk straight there.
  // An upgrade waiting for its builder is filled the same way.
  const spareBuilder = hasSpareBuilder(world, owner);
  const fill = (b: Building, trade: ProfessionId, kind: Job['kind']): void => {
    const builder = trade === Profession.builder;
    // A builder already holding a hammer takes it (construction.ts).
    if (builder && (spareBuilder || !reachableFromStore(world, b))) return;
    const {tool} = professionDef(trade);
    const post = [{n: 1}];
    const base = {
      cls: URGENT,
      rank: builder ? builderRank(b) : RANK_WORKER,
      to: b,
      good: tool,
      limits: post,
      kind,
    };
    if (tool === NO_GOOD) {
      moves.push({...base, cost: 0, source: undefined});
      return;
    }
    for (const source of sources.get(tool) ?? []) {
      if (!isStore(source.at)) continue;
      const cost = walk(source.at, b);
      if (cost !== UNREACHABLE) moves.push({...base, cost, source});
    }
  };
  for (const b of owned) {
    if (isVacant(b, booked)) fill(b, postOf(b), ENLIST);
    if (wantsCrew(world, b) && !booked.crewing.has(b.id)) {
      fill(b, Profession.builder, CREW);
    }
  }

  // Goods nobody asked for, off the doorsteps. What a post or a soldier's
  // order is waiting to find in a store goes as urgently as a post is filled.
  const awaited = awaitedGoods(world, owner);
  const since = getSlice(world, stackSinceSlice);
  for (const b of owned) {
    if (isStore(b) || totalGoods(b.outputs) === 0) continue;
    // A producer standing idle for want of room gets it cleared sooner: it
    // may be full before the cap, when a cycle makes more than one good.
    const full = b.status === Status.outputFull;
    for (const [good] of goodEntries(b.outputs)) {
      const source = sources.get(good)?.find(s => s.at === b);
      if (!source) continue;
      const rush = awaited.has(good);
      if (!rush && !clearable(world, b, good, since.get(b.id) ?? world.tick)) {
        continue;
      }
      const store = nearestStore(world, stores, doorIdx(world, b), good);
      if (!store || !accepts(store, good)) continue;
      const spoiling =
        goodDef(good).food &&
        b.spoilTick >= 0 &&
        b.spoilTick - world.tick <= RESCUE_FOOD_TICKS;
      moves.push({
        cls: rush ? URGENT : full || spoiling ? TOP_UP : CLEAR,
        rank: rush ? RANK_WORKER : spoiling ? RANK_RESCUE : RANK_CLEAR,
        cost: walk(b, store),
        to: store,
        good,
        limits: [{n: source.n}],
        source,
        kind: HAUL,
      });
    }
  }

  // What lies where a building stood goes to a store at once: it has no
  // stack to fill and no producer to hold up.
  for (const heap of heaps) {
    for (const [good] of goodEntries(heap.goods)) {
      const source = sources.get(good)?.find(s => s.at === heap);
      if (!source) continue;
      const store = nearestStore(world, stores, doorIdx(world, heap), good);
      if (!store) continue;
      moves.push({
        cls: CLEAR,
        rank: RANK_CLEAR,
        cost: walk(heap, store),
        to: store,
        good,
        limits: [{n: source.n}],
        source,
        kind: HAUL,
      });
    }
  }

  moves.sort(byOrder);

  planTrips(world, idle, free, moves, booked);

  // Those already on their way to a post are as good as gone.
  let carriers = carriersOf(world, owner) - leavingOf(world, owner);
  for (const move of moves) {
    if (free.length === 0) return;
    while (free.length > 0 && room(move.limits)) {
      if (move.source && move.source.n <= 0) break;
      // Taking up a trade must leave somebody to haul.
      if (move.kind !== HAUL && carriers <= MIN_CARRIERS) break;
      const first = move.source?.at ?? move.to;
      const unit = takeNearest(world, free, doorIdx(world, first));
      if (!unit) break;
      // A haul takes as many as are ready, up to what one person carries,
      // that its door has room for: it waits for no more.
      const count =
        move.kind === HAUL && move.source
          ? Math.min(carryOf(unit), move.source.n, roomIn(move.limits))
          : 1;
      // Each hand's good is taken up and set down on its own: two of one
      // good are two errands between the same doors, one for each side.
      const split = count > 1 && !move.passage;
      const next = move.passage
        ? seaJob(move.good as GoodId, move.source!.at, move, count)
        : job(
            move.kind,
            move.good,
            move.source?.at,
            move.to,
            split ? 1 : count,
          );
      take(move.limits, count);
      if (move.source) move.source.n -= count;
      // A hand still free: another errand on the way, if one is worth it.
      const other = split
        ? {
            move,
            leg: job(HAUL, move.good, move.source!.at, move.to, count - 1),
            first: false,
          }
        : count < carryOf(unit) && !move.passage && move.kind === HAUL
          ? secondFor(world, unit, move, count, moves)
          : undefined;
      if (other && !split) {
        take(other.move.limits, other.leg.count);
        other.move.source!.n -= other.leg.count;
      }
      const [now, then] = other?.first ? [other.leg, next] : [next, other?.leg];
      const from = (now === next ? move : other!.move).source?.at;
      if (
        !start(world, unit, now, findBuilding(world, now.to)!, from, booked)
      ) {
        take(move.limits, -count);
        if (move.source) move.source.n += count;
        if (other && !split) {
          take(other.move.limits, -other.leg.count);
          other.move.source!.n += other.leg.count;
        }
        break;
      }
      if (then) {
        getSlice(world, secondsSlice).set(unit.id, then);
        addBooking(booked, then);
      }
      if (move.kind !== HAUL) carriers--;
    }
  }
}
