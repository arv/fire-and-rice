/**
 * World to wire: what the owner of a world publishes. The sim worker sends
 * it whole; the server filters it per seat (server/src/sync.ts).
 */
import {refundOf} from '../sim/defs/economy.ts';
import {addGoods, goodEntries, type GoodAmounts} from '../sim/defs/goods.ts';
import {unitDef} from '../sim/defs/units.ts';
import {footprintCentre, footprintOf} from '../sim/footprint.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as BuildingStatus from '../sim/ids/buildingStatusEnum.ts';
import * as Crop from '../sim/ids/cropStageEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import {
  NO_ID,
  type BuildingTypeId,
  type EntityId,
  type Owner,
} from '../sim/ids/types.ts';
import * as UnitAction from '../sim/ids/unitActionEnum.ts';
import {MIRRORED_GRIDS} from '../sim/map.ts';
import {handled, type Handled} from '../sim/systems/handling.ts';
import {awayByBuilding} from '../sim/systems/harvestLeave.ts';
import {heapsSlice} from '../sim/systems/logisticsHeaps.ts';
import {
  bookings,
  packLoad,
  trainsSlice,
  unreserved,
} from '../sim/systems/logisticsJobs.ts';
import {storesOf} from '../sim/systems/logisticsPlaces.ts';
import {distributionsOf} from '../sim/systems/logisticsPriorities.ts';
import {
  buyView,
  NOT_BUYING,
  raisedPrices,
  type BuyView,
} from '../sim/systems/market.ts';
import {populationCapOf, populationOf} from '../sim/systems/population.ts';
import {cargoSlice} from '../sim/systems/shippingState.ts';
import {
  forgePlan,
  noForgePlan,
  type ForgePlan,
} from '../sim/systems/smithing.ts';
import {samuraiOf} from '../sim/systems/soldiers.ts';
import {stipendOwed} from '../sim/systems/stipendArrears.ts';
import {getSlice} from '../sim/systems/system.ts';
import {deckOf} from '../sim/systems/watchtower.ts';
import {isDead, type Building, type Unit, type World} from '../sim/world.ts';
import type {
  Cargo,
  HeapSnap,
  BuildingSnap,
  MapSnapshot,
  PlayerSnap,
  TroopSnap,
} from './messages.ts';
import {
  FLAG_ABILITY,
  FLAG_ALOFT,
  FLAG_COOLING,
  pileFlags,
  type UnitRow,
} from './sabLayout.ts';

function byte(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/** Tiles from a pile's door within which the row of somebody coming to it
 * says so, so that it can be drawn making for the pile and not the door: a
 * store's piles lie well to the side of its door. */
export const PILE_APPROACH = 4;

/** `hands` is what it is taking up, setting down or walking to
 * (systems/handling.ts), if anything. */
export function unitRow(u: Unit, hands?: Handled): UnitRow {
  let facing = 0;
  let targetDist = 0;
  let action: number = u.action;
  let pile = 0;
  let lookX = u.lookX;
  let lookY = u.lookY;
  let looks = u.action === UnitAction.work || u.action === UnitAction.fight;
  if (hands) {
    const near =
      Math.abs(hands.x - u.x) <= PILE_APPROACH &&
      Math.abs(hands.y - u.y) <= PILE_APPROACH;
    if (hands.action !== undefined) action = hands.action;
    if (hands.action !== undefined || near) pile = hands.pile;
    if (pile !== 0) {
      lookX = hands.x;
      lookY = hands.y;
      looks = true;
    }
  }
  if (looks) {
    const dx = lookX - u.x;
    const dy = lookY - u.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > 0) {
      // A full turn in a byte, measured the way three.js turns about y.
      facing = Math.round((Math.atan2(dx, dy) / (2 * Math.PI)) * 256) & 255;
      // Held off zero: zero says there is nothing to face.
      targetDist = Math.max(1, byte(dist * 8));
    }
  }
  return {
    id: u.id,
    x: u.x,
    y: u.y,
    maxHp: Math.min(0xffff, Math.round(u.maxHp)),
    kind: u.kind,
    owner: u.owner,
    hpPct: isDead(u) ? 0 : Math.max(1, byte((u.hp / u.maxHp) * 255)),
    action,
    order: u.order,
    profession: u.profession,
    carryGood: hands?.good ?? u.carryGood,
    carryCount: byte(hands?.count ?? u.carryCount),
    secondGood: u.secondGood,
    secondCount: byte(u.secondCount),
    rank: byte(u.rank),
    ammo: byte(u.ammo),
    facing,
    targetDist,
    flags:
      (u.abilityOn ? FLAG_ABILITY : 0) |
      (u.abilityCooldown > 0 ? FLAG_COOLING : 0) |
      pileFlags(pile),
  };
}

/** Everyone on the map. A unit inside a building is not published, but
 * for those up on a watchtower's deck: at the tower's middle, flagged. */
export function unitRows(world: World): UnitRow[] {
  const rows: UnitRow[] = [];
  for (const u of world.units.values()) {
    if (!u.inside) {
      rows.push(unitRow(u, isDead(u) ? undefined : handled(world, u)));
      continue;
    }
    const tower = deckOf(world, u);
    if (!tower) continue;
    const middle = footprintCentre(footprintOf(tower));
    const row = unitRow({...u, x: middle.x, y: middle.y});
    row.flags |= FLAG_ALOFT;
    rows.push(row);
  }
  return rows;
}

/** The soldiers inside each building. */
export function garrisons(world: World): Map<number, TroopSnap[]> {
  const out = new Map<number, TroopSnap[]>();
  for (const u of world.units.values()) {
    if (!u.inside || isDead(u) || !unitDef(u.kind).soldier) continue;
    let troops = out.get(u.homeId);
    if (!troops) out.set(u.homeId, (troops = []));
    troops.push({kind: u.kind, rank: u.rank});
  }
  // By type and rank, so that one soldier leaving and another like him
  // arriving is no news.
  for (const troops of out.values()) {
    troops.sort((a, z) => a.kind - z.kind || a.rank - z.rank);
  }
  return out;
}

/** A bar's fill, in fortieths: fine enough to watch, and coarse enough
 * that a bar is not news at every update. */
function fraction(done: number, of: number): number {
  return of > 0 ? Math.min(1, Math.floor((done / of) * 40) / 40) : 0;
}

export function snapBuilding(
  b: Building,
  troops: TroopSnap[] = [],
  away = 0,
  buying: BuyView = NOT_BUYING,
  forge: ForgePlan = noForgePlan(),
): BuildingSnap {
  return {
    id: b.id,
    type: b.type,
    owner: b.owner,
    x: b.x,
    y: b.y,
    facing: b.facing,
    angle: b.angle,
    state: b.state,
    hp: Math.round(b.hp),
    maxHp: b.maxHp,
    paused: b.paused,
    priority: b.priority,
    workX: b.workX,
    workY: b.workY,
    mixStone: b.mixStone,
    mixSulfur: b.mixSulfur,
    upgrade: b.upgrade,
    upgrades: [...b.upgrades],
    surveyed: b.surveyed,
    sales: [...b.sales],
    buying,
    needs: {...b.needs},
    refund: refundOf(b.spent),
    inputs: {...b.inputs},
    outputs: {...b.outputs},
    quay: {...b.quay},
    stock: {...b.stock},
    build01:
      b.state === BuildingState.built && b.upgrade === 0
        ? 1
        : fraction(b.buildTicks, b.buildTotal),
    recipe: b.recipe,
    progress01: fraction(b.progress, b.cycleTicks),
    forge: {...forge},
    productivity01: Math.round(b.productivity * 100) / 100,
    status: b.status,
    missing: b.missing,
    staffed: b.workerId >= 0,
    garrison: troops.length,
    troops,
    training: [...b.training],
    keepGarrisons: b.keepGarrisons,
    away,
    crop: b.crop,
    cropLoads: b.cropLoads,
    spoilTick: b.spoilTick,
  };
}

/** What only a building's owner is told of it, with nothing told: a rival's
 * is sent with these (server/src/sync.ts), and one of no world has no more to
 * say. A new field of a snapshot that a rival may not know goes here. */
export function untold() {
  return {
    paused: false,
    priority: false,
    workX: -1,
    workY: -1,
    mixStone: 1,
    mixSulfur: 1,
    needs: {},
    refund: {},
    inputs: {},
    stock: {},
    sales: [],
    buying: NOT_BUYING,
    recipe: -1,
    progress01: 0,
    forge: noForgePlan(),
    productivity01: 0,
    status: BuildingStatus.ok,
    missing: 0,
    staffed: false,
    garrison: 0,
    troops: [],
    training: [],
    keepGarrisons: false,
    away: 0,
    spoilTick: -1,
  } satisfies Partial<BuildingSnap>;
}

/** A finished building that belongs to no world, for screens that only draw
 * one (the editor's start markers). Kept here so that a new snapshot field
 * is filled in here and nowhere else. */
export function previewBuilding(
  id: EntityId,
  type: BuildingTypeId,
  owner: Owner,
  x: number,
  y: number,
): BuildingSnap {
  return {
    ...untold(),
    id,
    type,
    owner,
    x,
    y,
    facing: 0,
    angle: 0,
    state: BuildingState.built,
    hp: 1,
    maxHp: 1,
    upgrade: 0,
    upgrades: [],
    surveyed: false,
    outputs: {},
    quay: {},
    build01: 1,
    crop: Crop.fallow,
    cropLoads: 0,
  };
}

/** Tells a building of this world whole, as its owner is told it. What it
 * must count over the whole world for that, it counts when first asked. */
export function buildingTeller(world: World): (b: Building) => BuildingSnap {
  let inside: ReturnType<typeof garrisons> | undefined;
  let away: ReturnType<typeof awayByBuilding> | undefined;
  return b =>
    snapBuilding(
      b,
      (inside ??= garrisons(world)).get(b.id),
      (away ??= awayByBuilding(world)).get(b.id),
      buyView(world, b),
      forgePlan(world, b),
    );
}

export function snapBuildings(world: World): BuildingSnap[] {
  const tell = buildingTeller(world);
  const out: BuildingSnap[] = [];
  for (const b of world.buildings.values()) {
    if (!b.dead) out.push(tell(b));
  }
  return out;
}

export function snapPlayers(world: World): PlayerSnap[] {
  const booked = bookings(world);
  return world.players.map(p => {
    let freeRice = 0;
    for (const s of storesOf(world, p.id)) {
      freeRice += unreserved(booked, s, GoodId.rice);
    }
    const stock: GoodAmounts = {};
    for (const b of world.buildings.values()) {
      if (b.dead || b.owner !== p.id) continue;
      for (const [good, n] of goodEntries(b.stock)) addGoods(stock, good, n);
    }
    return {
      id: p.id,
      kind: p.kind,
      alive: p.alive,
      tier: p.tier,
      difficulty: p.difficulty,
      economyPolicy: p.economyPolicy,
      warriorPolicy: p.warriorPolicy,
      prestige: Math.floor(p.prestige),
      // In thousandths, so a slow recovery is not news at every update.
      priceCut: Object.fromEntries(
        goodEntries(p.priceCut).map(([g, cut]) => [
          g,
          Math.round(cut * 1000) / 1000,
        ]),
      ),
      buyPrices: raisedPrices(world, p.id),
      stock: p.alive ? stock : {},
      freeRice: p.alive ? freeRice : 0,
      population: populationOf(world, p.id),
      populationCap: populationCapOf(world, p.id),
      smithy: p.smithy.map(t => ({...t})),
      samurai: samuraiOf(world, p.id),
      stipendOwed: stipendOwed(world, p.id),
      distribution: distributionsOf(world, p.id),
      lord: p.lord,
      fallenTick: p.fallenTick,
      surrendered: p.surrendered,
      offers: [...p.offers],
    };
  });
}

/** The goods lying where buildings were pulled down. */
export function snapHeaps(world: World): HeapSnap[] {
  const {size} = world.map;
  return [...getSlice(world, heapsSlice).values()].map(h => ({
    id: h.id,
    owner: h.owner,
    x: h.tile % size,
    y: (h.tile / size) | 0,
    goods: {...h.goods},
  }));
}

/** What every loaded boat has aboard, and every pack horse that is loaded
 * or led. */
export function snapCargo(world: World): Cargo[] {
  const out: Cargo[] = [];
  for (const [id, lines] of getSlice(world, cargoSlice)) {
    if (lines.length === 0) continue;
    const goods: GoodAmounts = {};
    for (const line of lines) addGoods(goods, line.good, line.count);
    out.push({id, goods});
  }
  for (const [id, train] of getSlice(world, trainsSlice)) {
    const goods = packLoad(world, id);
    if (train.joined) out.push({id, goods, leader: train.leader});
    else if (train.leader !== NO_ID) {
      out.push({id, goods, coming: train.leader});
    } else if (goodEntries(goods).length > 0) out.push({id, goods});
  }
  return out;
}

/** A copy of the map's mirrored grids. */
export function snapMap(world: World): MapSnapshot {
  const {map} = world;
  const out = {size: map.size, play: map.play} as Record<string, unknown>;
  for (const grid of MIRRORED_GRIDS) out[grid] = map[grid].slice();
  return out as unknown as MapSnapshot;
}
