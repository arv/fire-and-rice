/**
 * Commanding the soldiers. What it is doing is read off the soldiers
 * themselves (where each is, what it is ordered to do and where it is
 * headed), so it carries on with an attack it never saw begin.
 *
 * In order: defend what is threatened; see the attack under way through, or
 * call it off; bring strays home; set a new attack on the weakest exposed
 * building it knows of; else heal, promote and gather the soldiers; and send
 * one to look where it needs to.
 *
 * "The weakest exposed building" is the hand-off's "weakest border
 * building", read for a game with no territory: of the rival's military
 * buildings and headquarters that the seat knows of, the one that needs the
 * least strength to take (the soldiers in sight about it, a full garrison
 * assumed inside it and part of those near by, part of a castle's worth for
 * the ground round it that it has never seen, and a few assumed out of
 * sight), the nearer the better. A watchtower standing alone comes first of
 * all.
 */
import {tileIdx} from '../../shared/grid.ts';
import {clamp, exactDist} from '../../shared/math.ts';
import type {SimCommand} from '../commands.ts';
import {
  AI_DEFENCE_RADIUS,
  AI_FINISH_PULL,
  AI_FIT_HEALTH,
  AI_HEALED,
  AI_HOME_RADIUS,
  AI_HOME_SCOUT_RADIUS,
  AI_LEASH,
  AI_LOOK_AROUND,
  AI_OUTPOST_RADIUS,
  AI_OUTPOST_STAND,
  AI_RALLY_DISTANCE,
  AI_BAND_TICKS,
  AI_RAID_QUIET_TICKS,
  AI_SEAT_DISTANCE,
  AI_RAID_GAP_TICKS,
  AI_RALLY_RADIUS,
  AI_REPULSED_TICKS,
  AI_RESCOUT_TICKS,
  AI_SCOUT_BEFORE_TICKS,
  AI_SIEGE_DISTANCE,
  AI_SIEGE_GIVE_UP,
  AI_SIEGE_PATIENCE,
  AI_SIEGE_STORM_HP,
  AI_VOLLEY_REACH,
  AI_SCOUT_FLEE,
  AI_SCOUT_SHORT,
  AI_SCOUT_SOLDIERS,
  AI_THREAT_RADIUS,
} from '../defs/ai.ts';
import {buildingDef} from '../defs/buildings.ts';
import {MUSKET_AMMO, SAKE_MAX_RANK} from '../defs/combat.ts';
import {FARMER_AUTUMN_LEAVE} from '../defs/policies.ts';
import {seasonAt, yearAt} from '../defs/seasons.ts';
import {
  doorTile,
  FACE_SOUTH,
  angleOfFacing,
  footprintCentre,
  footprintOf,
  type Tile,
} from '../footprint.ts';
import * as Ability from '../ids/abilityIdEnum.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Season from '../ids/seasonIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {BuildingTypeId, EntityId, UnitTypeId} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as U from '../ids/unitTypeIdEnum.ts';
import {inPlayArea} from '../map.ts';
import {nearestWalkable} from '../path.ts';
import {connected} from '../routing.ts';
import {strengthOf} from '../strength.ts';
import {bowmenByTower} from '../systems/bowmen.ts';
import {isAttackable, isRaidable} from '../systems/combatRules.ts';
import {inHandSlice} from '../systems/garrisons.ts';
import {isCarrier, jobsSlice} from '../systems/logisticsJobs.ts';
import {doorIdx} from '../systems/logisticsPlaces.ts';
import {peekOrders} from '../systems/ordersState.ts';
import {atPeace} from '../systems/peace.ts';
import {getSlice} from '../systems/system.ts';
import {weatherOf} from '../systems/weather.ts';
import {type Building, isLaden, type Unit} from '../world.ts';
import {atDoors, centreOf, inStore, isManned} from './census.ts';
import {
  frontPoint,
  homeOf,
  isVassal,
  wantsGuard,
  type AiContext,
} from './context.ts';
import {
  FARM_GUARD,
  farmPosts,
  isHarvesting,
  strikesInAutumn,
} from './policies.ts';
import type {RivalBuilding, RivalSoldier} from './sight.ts';

interface Point {
  x: number;
  y: number;
}

function between(a: Point, b: Point): number {
  return exactDist(a.x - b.x, a.y - b.y);
}

function total(units: readonly {kind: UnitTypeId; hp: number; rank: number}[]) {
  return units.reduce((sum, u) => sum + strengthOf(u), 0);
}

function health(u: Unit): number {
  return u.hp / u.maxHp;
}

/** Everything one military think reads. */
interface Field {
  ctx: AiContext;
  /** Its soldiers out in the open. */
  out: Unit[];
  /** Those inside each of its buildings, healthiest first. */
  inside: Map<EntityId, Unit[]>;
  /** The middles of its buildings... */
  town: Point[];
  /** ...of those among them that can be attacked... */
  strongholds: Point[];
  /** ...and of its finished headquarters and castles, which it cannot
   * lose. */
  seats: Point[];
  rivals: RivalSoldier[];
  rally: Tile;
}

/** Remember the rivals seen with rice on their backs, for as long as one of
 * its own is after them: out of sight, it is the last it saw of them. */
function noteLaden(ctx: AiContext, rivals: readonly RivalSoldier[]): void {
  const {laden} = ctx.memory;
  for (const r of rivals) {
    if (r.laden) laden.add(r.id);
    else laden.delete(r.id);
  }
  for (const id of laden) {
    if (!ctx.census.soldiers.some(u => u.targetId === id)) laden.delete(id);
  }
}

/** Open ground `distance` tiles from home towards the rivals. */
function rallyAt(ctx: AiContext, distance: number): Tile {
  const {map} = ctx.world;
  const {size} = map;
  const at = frontPoint(ctx, distance);
  const open = nearestWalkable(
    map,
    clamp(at.x, 0, size - 1),
    clamp(at.y, 0, size - 1),
  );
  if (open >= 0) return {x: open % size, y: (open / size) | 0};
  const home = homeOf(ctx);
  return {x: Math.floor(home.x), y: Math.floor(home.y)};
}

function readField(ctx: AiContext): Field {
  const {world, census} = ctx;
  const out: Unit[] = [];
  const inside = new Map<EntityId, Unit[]>();
  for (const u of census.soldiers) {
    if (!u.inside) {
      out.push(u);
      continue;
    }
    const list = inside.get(u.homeId);
    if (list) list.push(u);
    else inside.set(u.homeId, [u]);
  }
  for (const list of inside.values()) {
    list.sort((a, b) => health(b) - health(a) || a.id - b.id);
  }
  const rivals = ctx.sight.rivalSoldiers(world);
  noteLaden(ctx, rivals);
  return {
    ctx,
    out,
    inside,
    town: census.buildings.map(centreOf),
    strongholds: census.buildings.filter(isAttackable).map(centreOf),
    seats: census.buildings
      .filter(
        b =>
          b.state === State.built &&
          (b.type === B.headquarters || b.type === B.castle),
      )
      .map(centreOf),
    rivals,
    rally: rallyAt(ctx, wantsGuard(ctx) ? AI_SEAT_DISTANCE : AI_RALLY_DISTANCE),
  };
}

function isAtHome(field: Field, p: Point): boolean {
  return field.town.some(t => between(t, p) <= AI_HOME_RADIUS);
}

/** Where a walking soldier is headed: the end of its path. */
function headedFor(field: Field, u: Unit): Point | null {
  const end = u.path.at(-1);
  if (end === undefined || u.pathIdx >= u.path.length) return null;
  const {size} = field.ctx.world.map;
  return {x: (end % size) + 0.5, y: ((end / size) | 0) + 0.5};
}

/** The spot a fighting march was ordered to, whatever it is chasing now; null
 * under any other order. */
function marchGoal(field: Field, u: Unit): Point | null {
  if (u.order !== Order.attackMove && u.order !== Order.patrol) return null;
  const state = peekOrders(field.ctx.world, u);
  return state ? {x: state.destX + 0.5, y: state.destY + 0.5} : null;
}

/** Out on an attack: sent at a building, or marching to fight somewhere that
 * is not home. */
function isAttacking(field: Field, u: Unit): boolean {
  if (u.order === Order.attack) return true;
  const goal = marchGoal(field, u);
  return goal !== null && !isAtHome(field, goal);
}

/**
 * Sent to fight at home and now far from it: it has run after somebody. Left
 * to the chase it ends up at a rival's walls and falls on them, which is an
 * attack nobody decided on, so it is called back.
 */
function hasRunOff(field: Field, u: Unit): boolean {
  const goal = marchGoal(field, u);
  if (goal === null || !isAtHome(field, goal)) return false;
  // A raider with rice on its back is run down, however far.
  if (field.ctx.memory.laden.has(u.targetId)) return false;
  // On the way there it may be anywhere; after somebody it may not stray.
  return (
    !isAtHome(field, u) || (u.targetId !== NO_ID && between(u, goal) > AI_LEASH)
  );
}

/** On a plain walk away from home: a scout, or one on its way to look. */
function isScouting(field: Field, u: Unit): boolean {
  if (u.order !== Order.move) return false;
  const goal = headedFor(field, u);
  return goal !== null && !isAtHome(field, goal);
}

function doorOf(b: {
  type: BuildingTypeId;
  x: number;
  y: number;
  facing: Building['facing'];
}): Tile {
  return doorTile(footprintOf(b), b.facing);
}

function moveTo(units: readonly Unit[], to: Tile): SimCommand[] {
  if (units.length === 0) return [];
  const unitIds = units.map(u => u.id);
  return [{kind: K.moveUnits, unitIds, x: to.x, y: to.y, queue: false}];
}

function fightTo(units: readonly Unit[], to: Point): SimCommand[] {
  if (units.length === 0) return [];
  return [
    {
      kind: K.attackMove,
      unitIds: units.map(u => u.id),
      x: Math.floor(to.x),
      y: Math.floor(to.y),
      queue: false,
      half: false,
    },
  ];
}

/** The order that sends soldiers at a building: an assault if it is in
 * sight, else a march to its door, which takes it on once near. */
function strike(
  ctx: AiContext,
  units: readonly Unit[],
  target: RivalBuilding,
): SimCommand[] {
  if (ctx.world.buildings.has(target.id) && ctx.sight.seesNow(target)) {
    return [
      {
        kind: K.attackTarget,
        unitIds: units.map(u => u.id),
        targetId: target.id,
      },
    ];
  }
  return fightTo(units, doorOf(target));
}

/* Judging a target. */

/** Whether a rival's ashigaru are away at the harvest: it holds the
 * warrior-farmers' policy, it is autumn, and the seat plays to know it. */
function isWeakened(ctx: AiContext, owner: number): boolean {
  return (
    strikesInAutumn(ctx) &&
    seasonAt(ctx.world.tick) === Season.autumn &&
    ctx.sight.isWarriorFarmer(ctx.world, owner)
  );
}

/** The strength of a rival's soldiers it has lately seen fall, as much of
 * it as its profile counts on. */
function lossesOf(ctx: AiContext, owner: number): number {
  const {lossBelief, lossTicks} = ctx.profile;
  if (lossBelief === 0) return 0;
  return lossBelief * ctx.sight.losses(owner, ctx.world.tick - lossTicks);
}

/** For a note: the share of his fallen it counts, of those it saw fall, or
 * nothing when it counts none. */
function lossNote(ctx: AiContext, owner: number): string {
  const counted = lossesOf(ctx, owner);
  if (counted === 0) return '';
  const seen = ctx.sight.losses(owner, ctx.world.tick - ctx.profile.lossTicks);
  return (
    `, counting ${counted.toFixed(1)} of the ${seen.toFixed(1)} ` +
    `of his seen to fall`
  );
}

/** Whether it counts half a castle's garrison of his gone: his walls are
 * taken for bare, to be stormed before he fills them, not besieged. */
function isRouted(ctx: AiContext, owner: number): boolean {
  return lossesOf(ctx, owner) >= buildingDef(B.castle).garrison / 2;
}

/** Soldiers a rival building may hold: a seat cannot see inside it, so it
 * is taken to be full, less those away at the autumn harvest, and less
 * those of his it has lately seen fall. They came out of his walls, and
 * which ones it cannot tell, so each is taken to be short of them all. */
function assumedGarrison(ctx: AiContext, b: RivalBuilding): number {
  if (b.state !== State.built) return 0;
  const full = buildingDef(b.type).garrison;
  const held = isWeakened(ctx, b.owner)
    ? full * (1 - FARMER_AUTUMN_LEAVE)
    : full;
  return Math.max(0, held - lossesOf(ctx, b.owner));
}

/** The strength it expects to meet at a building. */
function defenceOf(
  field: Field,
  target: RivalBuilding,
  known: readonly RivalBuilding[],
): number {
  const at = centreOf(target);
  let defence = total(
    field.rivals.filter(
      u => u.owner === target.owner && between(u, at) <= AI_DEFENCE_RADIUS,
    ),
  );
  defence += assumedGarrison(field.ctx, target);
  for (const other of known) {
    if (other.id === target.id || other.owner !== target.owner) continue;
    if (between(centreOf(other), at) <= AI_DEFENCE_RADIUS) {
      defence += assumedGarrison(field.ctx, other) / 2;
    }
  }
  // Ground it has never seen may hide anything: a castle, counted as a
  // neighbour it knew of would be, for the share of that ground it has not
  // seen.
  defence +=
    (buildingDef(B.castle).garrison / 2) *
    (unseenAround(field.ctx, at).length / ROUND.length);
  const {profile} = field.ctx;
  return (
    defence +
    (target.type === B.headquarters
      ? profile.headquartersGuard
      : profile.unseenGuard)
  );
}

interface Aim {
  target: RivalBuilding;
  /** The strength it will not go with less than. */
  need: number;
  raid: boolean;
}

function minimumFor(ctx: AiContext, type: BuildingTypeId): number {
  const {profile} = ctx;
  if (type === B.headquarters) return profile.headquartersStrength;
  return type === B.watchtower ? profile.raidStrength : profile.assaultStrength;
}

/** The buildings it may set out against: those it knows of, and the
 * headquarters of a rival whose start it has never had in sight. Where the
 * seats start is no secret, so that one it can march on without having
 * been. */
function targets(ctx: AiContext): RivalBuilding[] {
  const {world, sight} = ctx;
  const known = sight.rivalBuildings(world).filter(isAttackable);
  for (const player of world.players) {
    const start = world.starts[player.id];
    if (!player.alive || !start) continue;
    if (atPeace(world, ctx.owner, player.id)) continue;
    if (sight.explored(start.x + 1, start.y + 1)) continue;
    if (known.some(b => b.owner === player.id && b.type === B.headquarters)) {
      continue;
    }
    const {hp} = buildingDef(B.headquarters);
    known.push({
      id: NO_ID,
      type: B.headquarters,
      owner: player.id,
      x: start.x,
      y: start.y,
      facing: FACE_SOUTH,
      angle: angleOfFacing(FACE_SOUTH),
      state: State.built,
      hp,
      maxHp: hp,
      rice: 0,
    });
  }
  return known;
}

/** A building's key in what the brain remembers of it. */
function keyOf(ctx: AiContext, b: {x: number; y: number}): number {
  return tileIdx(b.x, b.y, ctx.world.map.size);
}

/** The weakest exposed building it can take with the strength at hand, or
 * null. Watchtowers are raided keeping a guard at home. */
function chooseTarget(
  field: Field,
  strength: number,
  guard: number,
  from: Point,
): Aim | null {
  const {ctx} = field;
  if (isVassal(ctx)) return null;
  const known = targets(ctx);
  let best: Aim | null = null;
  let bestCost = Infinity;
  for (const target of known) {
    const met = ctx.memory.repulsed.get(keyOf(ctx, target));
    const defence = Math.max(
      defenceOf(field, target, known),
      met && ctx.world.tick < met.until ? met.strength : 0,
    );
    // Half the garrisons away at the harvest, the least it will go with is
    // halved too.
    const weak = isWeakened(ctx, target.owner);
    // So it is while his army is broken, for a seat that then goes for what
    // keeps him in the match.
    const broken = ctx.profile.finishes && isRouted(ctx, target.owner);
    const seat = target.type === B.headquarters || target.type === B.castle;
    const need = Math.max(
      ctx.profile.attackRatio * defence,
      minimumFor(ctx, target.type) * (weak || broken ? 0.5 : 1),
    );
    const raid = target.type === B.watchtower;
    if (strength - guard < need) continue;
    // A walk of sixteen tiles weighs as much as one more defender, and
    // headquarters, where the soldiers are made, are left for last.
    const cost =
      need +
      between(from, centreOf(target)) / 16 +
      (broken && seat
        ? -AI_FINISH_PULL
        : target.type === B.headquarters
          ? 6
          : raid
            ? -2
            : 0) -
      (weak ? 5 : 0);
    if (cost < bestCost) {
      best = {target, need, raid};
      bestCost = cost;
    }
  }
  return best;
}

/* Defending. */

/** Whether a rival soldier is at one of the places that can be attacked. */
function isAtStronghold(field: Field, r: Point): boolean {
  return field.strongholds.some(t => between(t, r) <= AI_THREAT_RADIUS);
}

/** Rival soldiers at its town. */
function threats(field: Field): RivalSoldier[] {
  return field.rivals.filter(
    r =>
      isAtStronghold(field, r) ||
      field.town.some(t => between(t, r) <= AI_OUTPOST_RADIUS),
  );
}

/** What it reckons a band at its town to be: as strong as the strongest it
 * has lately seen there, less those of them it saw fall since. */
function reckon(ctx: AiContext, group: readonly RivalSoldier[]): number {
  const {memory, sight, world} = ctx;
  const seen = total(group);
  const {band} = memory;
  const {owner} = group[0]!;
  if (group.length > 1) memory.beset = world.tick;
  if (band?.owner === owner && world.tick - band.tick < AI_BAND_TICKS) {
    const left = band.strength - sight.losses(owner, band.tick);
    if (left > seen) return left;
  }
  memory.band = {owner, strength: seen, tick: world.tick};
  return seen;
}

/** Meet the threat, or null to let an outlying building go. */
function defend(
  field: Field,
  foes: readonly RivalSoldier[],
): SimCommand[] | null {
  const {ctx} = field;
  const home = homeOf(ctx);
  // The nearest of them to home, and whoever stands with it.
  const nearest = foes.reduce((a, b) =>
    between(a, home) <= between(b, home) ? a : b,
  );
  const group = foes.filter(f => between(f, nearest) <= 8);
  const spot = {
    x: group.reduce((sum, f) => sum + f.x, 0) / group.length,
    y: group.reduce((sum, f) => sum + f.y, 0) / group.length,
  };
  const near = field.out.filter(
    u => isAtHome(field, u) || between(u, spot) <= AI_DEFENCE_RADIUS * 2,
  );
  // Soldiers inside do nothing for the defence: out they come.
  const out: SimCommand[] = [];
  let sheltered = 0;
  for (const b of ctx.census.buildings) {
    const held = field.inside.get(b.id);
    if (!held) continue;
    if (between(centreOf(b), spot) > AI_HOME_RADIUS * 2) continue;
    sheltered += total(held);
    out.push({
      kind: K.ungarrison,
      buildingId: b.id,
      count: Math.min(16, held.length),
    });
  }
  // Away from its headquarters and castles, soldiers sent in outmatched are
  // only lost, and the building with them: it is let go.
  const atSeat = group.some(f =>
    field.seats.some(t => between(t, f) <= AI_THREAT_RADIUS),
  );
  const held = total(near) + sheltered;
  const strength = reckon(ctx, group);
  // Before it has its first guard it holds its seats alone: its few would
  // run out to the first of a file, and meet the rest one by one.
  if (!atSeat && wantsGuard(ctx)) return null;
  if (!atSeat && held < AI_OUTPOST_STAND * strength) return null;
  // Outmatched at a seat of its power, it calls back whoever is away.
  const defenders = atSeat && held < strength ? field.out : near;
  const idle = defenders.filter(u => {
    if (u.targetId !== NO_ID) return false;
    if (between(u, spot) <= 3) return false;
    const goal = headedFor(field, u);
    return !(
      u.order === Order.attackMove &&
      goal !== null &&
      between(goal, spot) <= 6
    );
  });
  // Musketeers with powder fire on what is near them and do not run at it.
  const fire = volleys(field, defenders);
  const firing = new Set(fire.flatMap(c => ('unitIds' in c ? c.unitIds : [])));
  return [
    ...out,
    ...fightTo(
      idle.filter(u => !firing.has(u.id)),
      spot,
    ),
    ...fire,
  ];
}

/* The attack under way. */

function middleOf(points: readonly Point[]): Point {
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
  };
}

/** Whether the party should turn for home: what it can see ahead, and what
 * may be inside the building it is after, is too much for it. What turned it
 * back is remembered, so that it comes again only with more. */
function isOutmatched(field: Field, party: readonly Unit[]): boolean {
  const {ctx} = field;
  const at = middleOf(party);
  const near = field.rivals.filter(r => between(r, at) <= AI_DEFENCE_RADIUS);
  const aim = middleOf(party.map(u => headedFor(field, u) ?? u));
  const target = targets(ctx).find(b => between(centreOf(b), aim) <= 6);
  // What is inside counts once the party is nearly there.
  const inside =
    target && between(centreOf(target), at) <= AI_DEFENCE_RADIUS
      ? assumedGarrison(ctx, target)
      : 0;
  const foe = total(near) + inside;
  // One building nearly down is worth finishing.
  if (target && target.hp < target.maxHp * 0.25 && near.length === 0) {
    return false;
  }
  if (foe === 0 || total(party) >= ctx.profile.retreatRatio * foe) {
    return false;
  }
  if (target) {
    ctx.memory.repulsed.set(keyOf(ctx, target), {
      strength: foe,
      until: ctx.world.tick + AI_REPULSED_TICKS,
    });
  }
  return true;
}

/** Strays: out in the open, away from home, under no order. They join the
 * attack, go on to what they can take, or come home. Under no order a
 * soldier goes for whatever comes near, so one left standing would fight on
 * alone. */
function leadStrays(field: Field, party: readonly Unit[]): SimCommand[] {
  const strays = field.out.filter(
    u => u.order === Order.none && !isAtHome(field, u),
  );
  if (strays.length === 0) return [];
  const {siege} = field.ctx.memory;
  if (siege && isBesieging(field.ctx)) {
    // At the camp they stand; the rest are on their way to it.
    return fightTo(
      strays.filter(u => between(u, siege.camp) > AI_RALLY_RADIUS),
      siege.camp,
    );
  }
  if (party.length > 0) {
    // Those already there stand: sent again, they would keep the attack
    // going after it is over, one order at a time.
    const goals = party.flatMap(u => headedFor(field, u) ?? []);
    const to = middleOf(goals.length > 0 ? goals : party);
    return fightTo(
      strays.filter(u => between(u, to) > AI_RALLY_RADIUS),
      to,
    );
  }
  const from = middleOf(strays);
  const next = chooseTarget(field, total(strays), 0, from);
  if (
    next &&
    strays.every(u => health(u) >= AI_FIT_HEALTH) &&
    between(from, centreOf(next.target)) <= AI_HOME_RADIUS * 1.5
  ) {
    field.ctx.note(
      `press on to a ${buildingDef(next.target.type).key} ` +
        `with ${strays.length}`,
    );
    return strike(field.ctx, strays, next.target);
  }
  return moveTo(strays, field.rally);
}

/* Setting out. */

/** Fit soldiers that could go now: those about home, and those in its
 * buildings. */
function ready(field: Field): Unit[] {
  // A musketeer with no powder is a weak spearman, and waits for a refill.
  const loaded = (u: Unit): boolean =>
    !field.ctx.profile.muskets || u.kind !== U.musketeer || u.ammo > 0;
  const out = field.out.filter(
    u =>
      health(u) >= AI_FIT_HEALTH &&
      loaded(u) &&
      u.targetId === NO_ID &&
      (u.order === Order.none || u.order === Order.move) &&
      !isScouting(field, u),
  );
  for (const held of field.inside.values()) {
    out.push(...held.filter(u => health(u) >= AI_FIT_HEALTH && loaded(u)));
  }
  return out;
}

/** Order these out of the buildings they are in. */
function turnOut(field: Field, units: readonly Unit[]): SimCommand[] {
  const out: SimCommand[] = [];
  for (const [buildingId, held] of field.inside) {
    const wanted = units.filter(u => u.homeId === buildingId && u.inside);
    if (wanted.length === 0) continue;
    // The healthiest leave first, and those wanted are among them.
    const last = Math.max(...wanted.map(u => held.indexOf(u)));
    const count = Math.min(16, last + 1);
    out.push({kind: K.ungarrison, buildingId, count});
  }
  return out;
}

/* Besieging a castle. */

/** Where to camp before a castle: on the way its rice comes (from its
 * seat's start, or from the near side if it stands by it), just out of the
 * reach of what its garrison fires. */
function siegeCamp(ctx: AiContext, target: RivalBuilding): Tile | null {
  const mid = footprintCentre(footprintOf(target));
  const start = ctx.world.starts[target.owner];
  let dx = start ? start.x + 1.5 - mid.x : 0;
  let dy = start ? start.y + 1.5 - mid.y : 0;
  if (exactDist(dx, dy) < 12) {
    const home = homeOf(ctx);
    dx = home.x - mid.x;
    dy = home.y - mid.y;
  }
  const far = exactDist(dx, dy);
  if (far === 0) return null;
  const reach = footprintOf(target).side / 2 + AI_SIEGE_DISTANCE;
  return openNear(
    ctx,
    Math.floor(mid.x + (dx / far) * reach),
    Math.floor(mid.y + (dy / far) * reach),
    6,
  );
}

/** Whether a siege is on and has not yet turned to storming. */
function isBesieging(ctx: AiContext): boolean {
  const {siege} = ctx.memory;
  return siege !== null && !siege.storm;
}

/**
 * A siege under way: hold the camp, send the soldiers who come after it,
 * and storm the castle when its walls are down or patience is gone. Null
 * when there is no siege (or it has ended) and the next attack is chosen
 * afresh.
 */
function holdSiege(field: Field): SimCommand[] | null {
  const {ctx} = field;
  const {memory, world} = ctx;
  const {siege} = memory;
  if (!siege) return null;
  const target = ctx.sight
    .rivalBuildings(world)
    .find(b => b.id === siege.target);
  if (!target || isVassal(ctx) || world.tick - siege.since > AI_SIEGE_GIVE_UP) {
    memory.siege = null;
    return null;
  }
  if (!siege.storm) {
    const worn = target.hp <= target.maxHp * AI_SIEGE_STORM_HP;
    if (
      worn ||
      world.tick - siege.since >= AI_SIEGE_PATIENCE ||
      isRouted(ctx, target.owner)
    ) {
      siege.storm = true;
      ctx.note(`storm castle of seat ${target.owner} after the siege`);
    }
  }
  if (siege.storm) return null;
  // Whoever is ready at home, beyond the guard, goes to join the camp.
  const home = homeOf(ctx);
  const comers = ready(field)
    .filter(u => between(u, siege.camp) > AI_RALLY_RADIUS * 1.5)
    .sort((a, b) => between(a, home) - between(b, home) || a.id - b.id)
    .slice(ctx.profile.homeGuard);
  if (comers.some(u => u.inside)) return turnOut(field, comers);
  return fightTo(comers, siege.camp);
}

/* Muskets. */

/** Musketeers with powder and a soldier of the enemy within reach, by the
 * spot each should fire at. */
function volleys(field: Field, units: readonly Unit[]): SimCommand[] {
  const {ctx} = field;
  if (!ctx.profile.muskets || field.rivals.length === 0) return [];
  const byTile = new Map<number, {x: number; y: number; ids: EntityId[]}>();
  for (const u of units) {
    if (u.kind !== U.musketeer || u.ammo <= 0 || u.abilityCooldown > 0) {
      continue;
    }
    if (u.inside) continue;
    const state = peekOrders(ctx.world, u);
    if (state && state.volleyX !== NO_ID) continue;
    let foe: RivalSoldier | undefined;
    let nearest = AI_VOLLEY_REACH;
    for (const r of field.rivals) {
      const far = between(r, u);
      if (far <= nearest) {
        foe = r;
        nearest = far;
      }
    }
    if (!foe) continue;
    const x = Math.floor(foe.x);
    const y = Math.floor(foe.y);
    const key = tileIdx(x, y, ctx.world.map.size);
    const aim = byTile.get(key);
    if (aim) aim.ids.push(u.id);
    else byTile.set(key, {x, y, ids: [u.id]});
  }
  return [...byTile.values()].slice(0, 4).map(a => ({
    kind: K.useAbility,
    unitIds: a.ids,
    ability: Ability.volley,
    x: a.x,
    y: a.y,
  }));
}

function attack(field: Field): SimCommand[] | null {
  const {ctx} = field;
  const {profile, world, memory} = ctx;
  if (world.tick < profile.earliestAttackTick) return null;
  // Its levies are home at the harvest: it sends nobody out, not even to a
  // camp it already has, till winter.
  if (isHarvesting(ctx)) return null;
  const siege = holdSiege(field);
  if (siege) return siege;
  let able = ready(field);
  // Muskets misfire in the rain: the seat waits for a dry day, and goes
  // without them only if what is left is enough.
  if (profile.muskets && weatherOf(world).rain) {
    able = able.filter(u => u.kind !== U.musketeer);
  }
  if (able.length === 0) return null;
  const strength = total(able);
  const home = homeOf(ctx);
  const aim = chooseTarget(field, strength, profile.homeGuard, home);
  if (!aim) return null;
  if (
    aim.raid &&
    memory.raided >= 0 &&
    world.tick - memory.raided < AI_RAID_GAP_TICKS
  ) {
    return null;
  }
  const at = centreOf(aim.target);
  const order = [...able].sort(
    (a, b) => between(a, at) - between(b, at) || a.id - b.id,
  );
  // A raid takes what it needs and some over; an assault takes all but the
  // guard.
  const force: Unit[] = [];
  const wanted = aim.raid ? aim.need * 1.25 : strength - profile.homeGuard;
  let taken = 0;
  for (const u of order) {
    if (taken >= wanted) break;
    force.push(u);
    taken += strengthOf(u);
  }
  if (force.some(u => u.inside)) return turnOut(field, force);
  // A castle whose garrison it has just seen cut down is stormed at once:
  // a siege would give him the time to fill it again.
  const camp =
    profile.siege &&
    aim.target.type === B.castle &&
    aim.target.state === State.built &&
    !isRouted(ctx, aim.target.owner) &&
    !(memory.siege?.storm && memory.siege.target === aim.target.id)
      ? siegeCamp(ctx, aim.target)
      : null;
  if (camp) {
    memory.siege = {
      target: aim.target.id,
      camp,
      since: world.tick,
      storm: false,
    };
    ctx.note(
      `attack castle of seat ${aim.target.owner} by siege with ` +
        `${force.length} (need ${aim.need.toFixed(1)}, ` +
        `have ${taken.toFixed(1)}${lossNote(ctx, aim.target.owner)})`,
    );
    return fightTo(force, camp);
  }
  if (aim.raid) memory.raided = world.tick;
  ctx.note(
    `attack ${buildingDef(aim.target.type).key} of seat ${aim.target.owner} ` +
      `with ${force.length} (need ${aim.need.toFixed(1)}, ` +
      `have ${taken.toFixed(1)}${lossNote(ctx, aim.target.owner)})`,
  );
  return strike(ctx, force, aim.target);
}

/* Raids for rice. */

/** Where a raid for rice goes: the most rice it has seen stacked at a rival
 * paddy (of two alike, the nearer); with none in sight, the nearest store
 * it knows of, where the harvest has gone; knowing none, the nearest rival
 * headquarters, whose place is no secret. */
function riceTarget(ctx: AiContext, from: Point): RivalBuilding | null {
  const known = [
    ...ctx.sight.rivalBuildings(ctx.world),
    // The headquarters it has never seen.
    ...targets(ctx).filter(b => b.id === NO_ID),
  ].filter(isRaidable);
  const far = (b: RivalBuilding): number => between(from, centreOf(b));
  const best = (
    list: RivalBuilding[],
    better: (a: RivalBuilding, b: RivalBuilding) => boolean,
  ): RivalBuilding | null =>
    list.reduce<RivalBuilding | null>(
      (top, b) => (top === null || better(b, top) ? b : top),
      null,
    );
  return (
    best(
      known.filter(b => b.type === B.ricePaddy && b.rice > 0),
      (a, b) => a.rice > b.rice || (a.rice === b.rice && far(a) < far(b)),
    ) ??
    best(
      known.filter(b => b.type !== B.ricePaddy),
      (a, b) => far(a) < far(b),
    )
  );
}

/** Send raiders at a target: to take its rice if it is in sight, else to
 * walk to its door past everything (those already on the way are left to
 * it). */
function raidAt(
  field: Field,
  units: readonly Unit[],
  target: RivalBuilding,
): SimCommand[] {
  const {ctx} = field;
  if (units.length === 0) return [];
  if (ctx.world.buildings.has(target.id) && ctx.sight.seesNow(target)) {
    const raid = ctx.memory.riceRaid;
    if (raid) raid.target = target.id;
    return [
      {
        kind: K.plunder,
        unitIds: units.map(u => u.id),
        buildingId: target.id,
      },
    ];
  }
  const door = doorOf(target);
  const there = {x: door.x + 0.5, y: door.y + 0.5};
  return moveTo(
    units.filter(u => {
      const goal = headedFor(field, u);
      return goal === null || between(goal, there) > AI_RALLY_RADIUS;
    }),
    door,
  );
}

/** Whether a soldier is set on taking rice up or setting it down. */
function isPlundering(ctx: AiContext, u: Unit): boolean {
  const state = peekOrders(ctx.world, u);
  return (
    isLaden(u) ||
    (state !== undefined && (state.raidId !== NO_ID || state.stashId !== NO_ID))
  );
}

/**
 * See the raid for rice under way through. Its soldiers are taken out of
 * `field.out`: they are no part of what the rest of a think orders about.
 * With rice on its back a soldier is left to the sim, which takes it home.
 */
function seeRaidThrough(field: Field): SimCommand[] {
  const {ctx} = field;
  const raid = ctx.memory.riceRaid;
  const out: SimCommand[] = [];
  const members = new Set(raid?.party ?? []);
  const party = field.out.filter(u => members.has(u.id));
  field.out = field.out.filter(
    u => !members.has(u.id) && !isPlundering(ctx, u),
  );
  if (raid) {
    // With rice it is the sim's to take home. Standing idle with none, after
    // the order to take some was given or with nowhere to go, it is done.
    const target = riceTarget(
      ctx,
      middleOf(party.length > 0 ? party : [homeOf(ctx)]),
    );
    const sent = raid.target !== NO_ID;
    const done = party.filter(
      u =>
        isLaden(u) ||
        (!isPlundering(ctx, u) &&
          u.order !== Order.move &&
          (sent || target === null)),
    );
    // The rest make for the best it knows of, and take from it once it is in
    // sight.
    const going = party.filter(u => !done.includes(u) && !isPlundering(ctx, u));
    if (target) out.push(...raidAt(field, going, target));
    out.push(
      ...moveTo(
        done.filter(u => !isLaden(u) && !isAtHome(field, u)),
        field.rally,
      ),
    );
    raid.party = party.filter(u => !done.includes(u)).map(u => u.id);
  }
  return out;
}

/** Send a raid for rice out, in autumn, one a year, when nothing threatens
 * the town and no attack is going out: its soldiers are what can be spared
 * then, but one, who stays at home. */
function setOutForRice(field: Field): SimCommand[] {
  const {ctx} = field;
  const {world, memory, profile} = ctx;
  const raid = memory.riceRaid;
  if (
    profile.riceRaiders <= 0 ||
    isVassal(ctx) ||
    seasonAt(world.tick) !== Season.autumn ||
    raid?.year === yearAt(world.tick) ||
    // With a band about its own town they are wanted there.
    world.tick - memory.beset < AI_RAID_QUIET_TICKS ||
    (raid?.party.length ?? 0) > 0
  ) {
    return [];
  }
  const target = riceTarget(ctx, homeOf(ctx));
  if (!target) return [];
  const able = ready(field).filter(u => !u.inside);
  const at = centreOf(target);
  const goers = able
    .sort((a, b) => between(a, at) - between(b, at) || a.id - b.id)
    .slice(0, Math.min(profile.riceRaiders, able.length - 1));
  if (goers.length === 0) return [];
  memory.riceRaid = {
    year: yearAt(world.tick),
    party: goers.map(u => u.id),
    target: NO_ID,
  };
  field.out = field.out.filter(u => !goers.includes(u));
  ctx.note(
    `raid for rice at a ${buildingDef(target.type).key} of seat ` +
      `${target.owner} with ${goers.length}`,
  );
  return raidAt(field, goers, target);
}

/* At peace. */

/** Whether soldiers inside a building would be raised a rank: there is
 * sake, or somebody brewing it. */
function hasSake(ctx: AiContext): boolean {
  return (
    inStore(ctx.census, Good.sake) + atDoors(ctx.census, Good.sake) > 0 ||
    isManned(ctx.census, B.sakeBrewery) ||
    ctx.census.buildings.some(
      b => buildingDef(b.type).garrison > 0 && (b.inputs[Good.sake] ?? 0) > 0,
    )
  );
}

/** Whether a building has gunpowder to fill a musketeer's pouch from. */
function holdsPowder(b: Building): boolean {
  return (
    (b.inputs[Good.gunpowder] ?? 0) > 0 || (b.stock[Good.gunpowder] ?? 0) > 0
  );
}

/** Soldiers on their way in at a building's door. */
function comingTo(field: Field, b: Building): number {
  const door = doorOf(b);
  return field.out.filter(u => {
    const goal = headedFor(field, u);
    return (
      u.order === Order.move &&
      goal !== null &&
      Math.floor(goal.x) === door.x &&
      Math.floor(goal.y) === door.y
    );
  }).length;
}

/** Send the wounded in to heal and, with sake about, the unranked in to
 * rise; call out those who are done; and gather the rest at the rally
 * point. */
function rest(field: Field): SimCommand[] {
  const {ctx} = field;
  const out: SimCommand[] = [];
  const sake = hasSake(ctx);
  const rises = (u: Unit): boolean => sake && u.rank < SAKE_MAX_RANK;
  // A musketeer fills its pouch from the powder of the building it is in.
  const empty = (u: Unit): boolean =>
    ctx.profile.muskets && u.kind === U.musketeer && u.ammo < MUSKET_AMMO - 1;
  const home = homeOf(ctx);
  // A warrior-farmer keeps ashigaru in the strongholds by its paddies.
  const posts = farmPosts(ctx);
  const isGuard = (u: Unit): boolean => u.kind === U.ashigaru;
  const shelters = ctx.census.buildings
    .filter(b => b.state === State.built && buildingDef(b.type).garrison > 0)
    .sort(
      (a, b) =>
        buildingDef(b.type).garrison - buildingDef(a.type).garrison ||
        between(centreOf(a), home) - between(centreOf(b), home) ||
        a.id - b.id,
    );

  for (const b of shelters) {
    const held = field.inside.get(b.id) ?? [];
    // They leave healthiest first, so only the leading run of those who are
    // done can be called out, and it ends at the first of the farm guard.
    let guards = posts.includes(b) ? held.filter(isGuard).length : Infinity;
    let done = 0;
    while (done < held.length) {
      const u = held[done]!;
      if (health(u) < AI_HEALED || rises(u) || (empty(u) && holdsPowder(b))) {
        break;
      }
      if (isGuard(u) && guards-- <= FARM_GUARD) break;
      done++;
    }
    if (done > 0) {
      out.push({
        kind: K.ungarrison,
        buildingId: b.id,
        count: Math.min(16, done),
      });
    }
  }

  const free = field.out.filter(
    u => u.targetId === NO_ID && u.order === Order.none && isAtHome(field, u),
  );
  const going = new Set<EntityId>();
  const wanting = free
    .filter(
      u =>
        health(u) < AI_HEALED - 0.15 ||
        rises(u) ||
        (empty(u) && shelters[0] !== undefined && holdsPowder(shelters[0])),
    )
    .sort((a, b) => health(a) - health(b) || a.id - b.id);
  /** By building: those sent in this beat. */
  const sent = new Map<EntityId, Unit[]>();
  const send = (b: Building, units: readonly Unit[], room: number): void => {
    const picked = units.filter(u => !going.has(u.id)).slice(0, room);
    if (picked.length === 0) return;
    for (const u of picked) going.add(u.id);
    sent.set(b.id, [...(sent.get(b.id) ?? []), ...picked]);
    out.push({
      kind: K.garrison,
      unitIds: picked.map(u => u.id),
      buildingId: b.id,
    });
  };
  /** Room left in a building: what it holds, less those in, the workers at
   * its bows (who take a tower's places, as hasRoom counts them), those on
   * their way, and sent this beat. */
  const atBows = bowmenByTower(field.ctx.world);
  const roomIn = (b: Building): number =>
    buildingDef(b.type).garrison -
    (field.inside.get(b.id)?.length ?? 0) -
    (atBows.get(b.id) ?? 0) -
    comingTo(field, b) -
    (sent.get(b.id)?.length ?? 0);
  // One building is the shelter.
  for (const b of shelters.slice(0, 1)) send(b, wanting, roomIn(b));
  // The farm guard: fit ashigaru, the nearest first.
  for (const b of posts) {
    const guards = [
      ...(field.inside.get(b.id) ?? []),
      ...(sent.get(b.id) ?? []),
    ].filter(u => u.kind === U.ashigaru).length;
    const short = Math.min(FARM_GUARD - guards - comingTo(field, b), roomIn(b));
    if (short <= 0) continue;
    const at = centreOf(b);
    const fit = free
      .filter(u => u.kind === U.ashigaru && health(u) >= AI_HEALED - 0.15)
      .sort((a, z) => between(a, at) - between(z, at) || a.id - z.id);
    send(b, fit, short);
  }

  const loose = free.filter(
    u => !going.has(u.id) && between(u, field.rally) > AI_RALLY_RADIUS,
  );
  return [...out, ...moveTo(loose, field.rally)];
}

/* Looking. */

/** The eight ways round, as a loop. */
const ROUND: readonly (readonly [number, number])[] = [
  [0, -1],
  [0.7, -0.7],
  [1, 0],
  [0.7, 0.7],
  [0, 1],
  [-0.7, 0.7],
  [-1, 0],
  [-0.7, -0.7],
];

/** Open ground near a spot that can be walked to from home, or null. An
 * order to anywhere else changes nothing, and would be given for ever. */
function openNear(
  ctx: AiContext,
  x: number,
  y: number,
  slip: number,
): Tile | null {
  const {world} = ctx;
  const {map} = world;
  if (!inPlayArea(map, x, y)) return null;
  const open = nearestWalkable(map, x, y, slip);
  if (open < 0) return null;
  const {home} = ctx.census;
  if (home && !connected(world, doorIdx(world, home), open)) return null;
  return {x: open % map.size, y: (open / map.size) | 0};
}

/** Such ground that the seat has not seen. */
function unseenNear(ctx: AiContext, x: number, y: number): Tile | null {
  const tile = openNear(ctx, x, y, 4);
  return tile && !ctx.sight.explored(tile.x, tile.y) ? tile : null;
}

/** The ground round a rival building, one spot each way, that can be
 * walked to and that the seat has never had in sight. */
function unseenAround(ctx: AiContext, at: Point): Tile[] {
  const out: Tile[] = [];
  for (const [dx, dy] of ROUND) {
    const x = Math.floor(at.x + dx * AI_LOOK_AROUND);
    const y = Math.floor(at.y + dy * AI_LOOK_AROUND);
    // A spot it has seen is seen: no need to look for ground there.
    if (ctx.sight.explored(x, y)) continue;
    const tile = unseenNear(ctx, x, y);
    if (tile) out.push(tile);
  }
  return out;
}

/** Where the town wants a look: what it needs ground for first, then the
 * country round the headquarters. */
function townErrand(ctx: AiContext): Tile | null {
  const {memory} = ctx;
  if (memory.explore) {
    const {x, y} = memory.explore;
    if (!ctx.sight.explored(x, y)) {
      const tile = openNear(ctx, x, y, 4);
      if (tile) return tile;
    }
    memory.explore = null;
  }
  const home = homeOf(ctx);
  for (const [dx, dy] of ROUND) {
    const tile = unseenNear(
      ctx,
      Math.floor(home.x + dx * AI_HOME_SCOUT_RADIUS),
      Math.floor(home.y + dy * AI_HOME_SCOUT_RADIUS),
    );
    if (tile) return tile;
  }
  return null;
}

/** A rival worth a look: knowing nothing of his, the way to his
 * headquarters, where a scout stops well short; then the ground it has
 * never seen round the buildings of his it could attack. */
function rivalErrand(ctx: AiContext): {tile: Tile; owner: number} | null {
  const {world, memory, profile} = ctx;
  if (isVassal(ctx)) return null;
  if (world.tick < profile.earliestAttackTick - AI_SCOUT_BEFORE_TICKS) {
    return null;
  }
  const known = ctx.sight.rivalBuildings(world).filter(isAttackable);
  const home = homeOf(ctx);
  for (const player of world.players) {
    const start = world.starts[player.id];
    if (player.id === ctx.owner || !player.alive || !start) continue;
    const last = memory.looked.get(player.id);
    if (last !== undefined && world.tick - last < AI_RESCOUT_TICKS) continue;
    const at = {x: start.x + 1.5, y: start.y + 1.5};
    const his = known
      .filter(b => b.owner === player.id && b.type !== B.headquarters)
      .map(centreOf)
      .sort((a, b) => between(home, a) - between(home, b));
    // Knowing nothing of his, it first looks his way from well off.
    const far = between(home, at);
    const short = Math.max(0, far - AI_SCOUT_SHORT) / Math.max(far, 1);
    const off =
      his.length === 0 && far > 0
        ? openNear(
            ctx,
            Math.floor(home.x + (at.x - home.x) * short),
            Math.floor(home.y + (at.y - home.y) * short),
            8,
          )
        : null;
    if (off && !ctx.sight.explored(off.x, off.y)) {
      return {tile: off, owner: player.id};
    }
    // Then at the ground it has not seen round what it could attack, his
    // headquarters last; the nearest of that ground first, as the far side
    // may be past his soldiers.
    for (const spot of [...his, at]) {
      const tile = unseenAround(ctx, spot).sort(
        (a, b) => between(home, a) - between(home, b),
      )[0];
      if (tile) return {tile, owner: player.id};
    }
    // All seen: knowing nothing of his still, it looks again.
    if (off) return {tile: off, owner: player.id};
  }
  return null;
}

/** One scout at a time. The town's errands can go to a carrier when there is
 * no soldier to send. */
function scout(field: Field, busy: ReadonlySet<EntityId>): SimCommand[] {
  const {ctx} = field;
  const walking = field.out.filter(u => isScouting(field, u));
  // A scout is there to look: it turns for home at the sight of soldiers.
  const chased = walking.filter(
    u =>
      health(u) < AI_FIT_HEALTH ||
      field.rivals.some(r => between(r, u) <= AI_SCOUT_FLEE),
  );
  if (walking.length > 0) return moveTo(chased, field.rally);
  const free = field.out.filter(
    u =>
      !busy.has(u.id) &&
      u.targetId === NO_ID &&
      (u.order === Order.none || u.order === Order.move) &&
      health(u) >= AI_HEALED &&
      isAtHome(field, u),
  );
  const town = townErrand(ctx);
  if (town) {
    // Whoever is on the way is left to get there.
    if (isUnderWay(field, town)) return [];
    const goer = free[0] ?? idleCarrier(ctx);
    return goer ? moveTo([goer], town) : [];
  }
  // Looking at a rival takes a soldier it can spare.
  if (ctx.census.soldiers.length < AI_SCOUT_SOLDIERS) return [];
  const rival = rivalErrand(ctx);
  const goer = free[0];
  if (!rival || !goer) return [];
  ctx.memory.looked.set(rival.owner, ctx.world.tick);
  return moveTo([goer], rival.tile);
}

/** Whether somebody of the seat's, soldier or carrier, is walking there
 * under orders. */
function isUnderWay(field: Field, to: Tile): boolean {
  const {world, owner} = field.ctx;
  for (const u of world.units.values()) {
    if (u.owner !== owner || u.order !== Order.move) continue;
    const goal = headedFor(field, u);
    if (goal && between(goal, to) <= 3) return true;
  }
  return false;
}

function idleCarrier(ctx: AiContext): Unit | undefined {
  if (ctx.census.carriers <= ctx.profile.carriersVillage) return undefined;
  const jobs = getSlice(ctx.world, jobsSlice);
  for (const u of ctx.world.units.values()) {
    if (
      u.owner === ctx.owner &&
      isCarrier(u) &&
      u.order === Order.none &&
      !isLaden(u) &&
      !jobs.has(u.id)
    ) {
      return u;
    }
  }
  return undefined;
}

/** A soldier never yet ordered walks into any building with room, where it
 * would be out of reach of the next order: the brain takes each in hand. */
function takeInHand(field: Field): SimCommand[] {
  const inHand = getSlice(field.ctx.world, inHandSlice);
  const fresh = field.out.filter(
    u => u.order === Order.none && u.targetId === NO_ID && !inHand.has(u.id),
  );
  if (fresh.length === 0) return [];
  return [{kind: K.stopUnits, unitIds: fresh.map(u => u.id)}];
}

/** The ids every command in a list names. */
function named(commands: readonly SimCommand[]): Set<EntityId> {
  const out = new Set<EntityId>();
  for (const cmd of commands) {
    if ('unitIds' in cmd) for (const id of cmd.unitIds) out.add(id);
  }
  return out;
}

export function runMilitary(ctx: AiContext): SimCommand[] {
  const field = readField(ctx);
  const out = takeInHand(field);
  out.push(...seeRaidThrough(field));
  const runOff = field.out.filter(u => hasRunOff(field, u));
  if (runOff.length > 0) {
    out.push(...moveTo(runOff, field.rally));
    field.out = field.out.filter(u => !runOff.includes(u));
  }
  const foes = threats(field);
  if (foes.length > 0) {
    const stand = defend(field, foes);
    if (stand) return [...out, ...stand];
    // Letting it go, they wait for the rest by their own headquarters.
    field.rally = rallyAt(ctx, AI_SEAT_DISTANCE);
  }

  const party = field.out.filter(u => isAttacking(field, u));
  if (party.length > 0) {
    if (isOutmatched(field, party)) {
      ctx.note(`retreat with ${party.length}`);
      ctx.memory.siege = null;
      return [...out, ...moveTo(party, field.rally)];
    }
    out.push(
      ...leadStrays(field, party),
      ...volleys(field, party),
      ...rest(field),
    );
    return out;
  }
  const strays = leadStrays(field, party);
  if (strays.length > 0) return [...out, ...strays];
  const setOut = attack(field);
  if (setOut) return [...out, ...setOut];
  const raid = setOutForRice(field);
  const peace = rest(field);
  return [...out, ...raid, ...peace, ...scout(field, named(peace))];
}
