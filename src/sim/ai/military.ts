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
 * assumed inside it and part of those near by, and a few assumed out of
 * sight), the nearer the better. A watchtower standing alone comes first of
 * all.
 */
import {tileIdx} from '../../shared/grid.ts';
import {clamp, exactDist} from '../../shared/math.ts';
import type {SimCommand} from '../commands.ts';
import {
  AI_DEFENCE_RADIUS,
  AI_FIT_HEALTH,
  AI_HEALED,
  AI_HOME_RADIUS,
  AI_HOME_SCOUT_RADIUS,
  AI_LEASH,
  AI_OUTPOST_RADIUS,
  AI_OUTPOST_STAND,
  AI_RALLY_DISTANCE,
  AI_RAID_GAP_TICKS,
  AI_RALLY_RADIUS,
  AI_REPULSED_TICKS,
  AI_RESCOUT_TICKS,
  AI_SCOUT_BEFORE_TICKS,
  AI_SCOUT_FLEE,
  AI_SCOUT_SHORT,
  AI_SCOUT_SOLDIERS,
  AI_THREAT_RADIUS,
} from '../defs/ai.ts';
import {buildingDef} from '../defs/buildings.ts';
import {RANK_BONUS, SAKE_MAX_RANK} from '../defs/combat.ts';
import {unitDef} from '../defs/units.ts';
import {doorTile, FACE_SOUTH, footprintOf, type Tile} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {BuildingTypeId, EntityId, UnitTypeId} from '../ids/types.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import * as UnitType from '../ids/unitTypeIdEnum.ts';
import {inPlayArea} from '../map.ts';
import {nearestWalkable} from '../path.ts';
import {connected} from '../routing.ts';
import {isAttackable} from '../systems/combatRules.ts';
import {inHandSlice} from '../systems/garrisons.ts';
import {isCarrier, jobsSlice} from '../systems/logisticsJobs.ts';
import {doorIdx} from '../systems/logisticsPlaces.ts';
import {peekOrders} from '../systems/ordersState.ts';
import {atPeace} from '../systems/peace.ts';
import {getSlice} from '../systems/system.ts';
import type {Building, Unit} from '../world.ts';
import {atDoors, centreOf, inStore, isManned} from './census.ts';
import {frontPoint, homeOf, isVassal, type AiContext} from './context.ts';
import type {RivalBuilding, RivalSoldier} from './sight.ts';

interface Point {
  x: number;
  y: number;
}

function between(a: Point, b: Point): number {
  return exactDist(a.x - b.x, a.y - b.y);
}

/** One fresh ashigaru's strength: the measure of every other. */
function might(kind: UnitTypeId, hp: number, rank: number): number {
  const def = unitDef(kind);
  if (def.attackTicks === 0) return 0;
  const blow = def.damage * (1 + RANK_BONUS * rank);
  return Math.sqrt((Math.max(0, hp) * blow) / def.attackTicks);
}

const ASHIGARU = might(UnitType.ashigaru, unitDef(UnitType.ashigaru).hp, 0);
/** A musketeer's blows are weak: its volley is most of its worth. */
const VOLLEY_WORTH = 1.7;

function strengthOf(u: {kind: UnitTypeId; hp: number; rank: number}): number {
  const worth = u.kind === UnitType.musketeer ? VOLLEY_WORTH : 1;
  return (might(u.kind, u.hp, u.rank) * worth) / ASHIGARU;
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
  /** ...and of those among them that can be attacked. */
  strongholds: Point[];
  rivals: RivalSoldier[];
  rally: Tile;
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
  const {size} = world.map;
  const at = frontPoint(ctx, AI_RALLY_DISTANCE);
  const open = nearestWalkable(
    world.map,
    clamp(at.x, 0, size - 1),
    clamp(at.y, 0, size - 1),
  );
  const home = homeOf(ctx);
  const rally =
    open >= 0
      ? {x: open % size, y: (open / size) | 0}
      : {x: Math.floor(home.x), y: Math.floor(home.y)};
  return {
    ctx,
    out,
    inside,
    town: census.buildings.map(centreOf),
    strongholds: census.buildings.filter(isAttackable).map(centreOf),
    rivals: ctx.sight.rivalSoldiers(world),
    rally,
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

/** Soldiers a rival building may hold: a seat cannot see inside it, so it
 * is taken to be full. */
function assumedGarrison(b: RivalBuilding): number {
  return b.state === State.built ? buildingDef(b.type).garrison : 0;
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
  defence += assumedGarrison(target);
  for (const other of known) {
    if (other.id === target.id || other.owner !== target.owner) continue;
    if (between(centreOf(other), at) <= AI_DEFENCE_RADIUS) {
      defence += assumedGarrison(other) / 2;
    }
  }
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
      state: State.built,
      hp,
      maxHp: hp,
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
    const need = Math.max(
      ctx.profile.attackRatio * defence,
      minimumFor(ctx, target.type),
    );
    const raid = target.type === B.watchtower;
    if (strength - guard < need) continue;
    // A walk of sixteen tiles weighs as much as one more defender, and
    // headquarters, where the soldiers are made, are left for last.
    const cost =
      need +
      between(from, centreOf(target)) / 16 +
      (target.type === B.headquarters ? 6 : raid ? -2 : 0);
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
    if (!held || held.length < 2) continue;
    if (between(centreOf(b), spot) > AI_HOME_RADIUS * 2) continue;
    sheltered += total(held.slice(0, -1));
    out.push({
      kind: K.ungarrison,
      buildingId: b.id,
      count: Math.min(16, held.length - 1),
    });
  }
  // Far from anything that matters, soldiers sent in a few at a time are
  // only lost.
  if (
    !group.some(f => isAtStronghold(field, f)) &&
    total(near) + sheltered < AI_OUTPOST_STAND * total(group)
  ) {
    return null;
  }
  // Outmatched at home, it calls back whoever is away.
  const enough = total(near) + sheltered >= total(group);
  const defenders = enough ? near : field.out;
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
  return [...out, ...fightTo(idle, spot)];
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
      ? assumedGarrison(target)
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
  if (party.length > 0) {
    const goals = party.flatMap(u => headedFor(field, u) ?? []);
    if (goals.length > 0) return fightTo(strays, middleOf(goals));
    return fightTo(strays, middleOf(party));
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

/** Fit soldiers that could go now: those about home, and all but one in each
 * building. */
function ready(field: Field): Unit[] {
  const out = field.out.filter(
    u =>
      health(u) >= AI_FIT_HEALTH &&
      u.targetId === NO_ID &&
      (u.order === Order.none || u.order === Order.move) &&
      !isScouting(field, u),
  );
  for (const held of field.inside.values()) {
    out.push(...held.slice(0, -1).filter(u => health(u) >= AI_FIT_HEALTH));
  }
  return out;
}

/** Order everyone but one out of the buildings these are in. */
function turnOut(field: Field, units: readonly Unit[]): SimCommand[] {
  const out: SimCommand[] = [];
  for (const [buildingId, held] of field.inside) {
    const wanted = units.filter(u => u.homeId === buildingId && u.inside);
    if (wanted.length === 0) continue;
    // The healthiest leave first, and those wanted are among them.
    const last = Math.max(...wanted.map(u => held.indexOf(u)));
    out.push({kind: K.ungarrison, buildingId, count: Math.min(16, last + 1)});
  }
  return out;
}

function attack(field: Field): SimCommand[] | null {
  const {ctx} = field;
  const {profile, world, memory} = ctx;
  if (world.tick < profile.earliestAttackTick) return null;
  const able = ready(field);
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
  if (aim.raid) memory.raided = world.tick;
  ctx.note(
    `attack ${buildingDef(aim.target.type).key} of seat ${aim.target.owner} ` +
      `with ${force.length} (need ${aim.need.toFixed(1)}, ` +
      `have ${taken.toFixed(1)})`,
  );
  return strike(ctx, force, aim.target);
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

/** Send the wounded in to heal and, with sake about, the unranked in to
 * rise; call out those who are done; and gather the rest at the rally
 * point. */
function rest(field: Field): SimCommand[] {
  const {ctx} = field;
  const out: SimCommand[] = [];
  const sake = hasSake(ctx);
  const rises = (u: Unit): boolean => sake && u.rank < SAKE_MAX_RANK;
  const home = homeOf(ctx);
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
    // done can be called out.
    let done = 0;
    while (done < held.length - 1) {
      const u = held[done]!;
      if (health(u) < AI_HEALED || rises(u)) break;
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
    .filter(u => health(u) < AI_HEALED - 0.15 || rises(u))
    .sort((a, b) => health(a) - health(b) || a.id - b.id);
  // One building is the shelter. The rules keep one soldier inside whatever
  // has any, so each building used is a soldier that cannot be had back.
  for (const b of shelters.slice(0, 1)) {
    const door = doorOf(b);
    const coming = field.out.filter(u => {
      const goal = headedFor(field, u);
      return (
        u.order === Order.move &&
        goal !== null &&
        Math.floor(goal.x) === door.x &&
        Math.floor(goal.y) === door.y
      );
    }).length;
    const room =
      buildingDef(b.type).garrison -
      (field.inside.get(b.id)?.length ?? 0) -
      coming;
    const send = wanting.filter(u => !going.has(u.id)).slice(0, room);
    if (send.length === 0) continue;
    for (const u of send) going.add(u.id);
    out.push({
      kind: K.garrison,
      unitIds: send.map(u => u.id),
      buildingId: b.id,
    });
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

/** A rival worth a look: one of whose buildings it knows nothing it could
 * raid. A scout stops well short of the headquarters. */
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
    if (known.some(b => b.owner === player.id && b.type !== B.headquarters)) {
      continue;
    }
    const at = {x: start.x + 1.5, y: start.y + 1.5};
    const far = between(home, at);
    if (far === 0) continue;
    const short = Math.max(0, far - AI_SCOUT_SHORT) / far;
    const tile = openNear(
      ctx,
      Math.floor(home.x + (at.x - home.x) * short),
      Math.floor(home.y + (at.y - home.y) * short),
      8,
    );
    if (tile) return {tile, owner: player.id};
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
      u.carryGood === 0 &&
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
  const runOff = field.out.filter(u => hasRunOff(field, u));
  if (runOff.length > 0) {
    out.push(...moveTo(runOff, field.rally));
    field.out = field.out.filter(u => !runOff.includes(u));
  }
  const foes = threats(field);
  if (foes.length > 0) {
    const stand = defend(field, foes);
    if (stand) return [...out, ...stand];
  }

  const party = field.out.filter(u => isAttacking(field, u));
  if (party.length > 0) {
    if (isOutmatched(field, party)) {
      ctx.note(`retreat with ${party.length}`);
      return [...out, ...moveTo(party, field.rally)];
    }
    out.push(...leadStrays(field, party), ...rest(field));
    return out;
  }
  const strays = leadStrays(field, party);
  if (strays.length > 0) return [...out, ...strays];
  const setOut = attack(field);
  if (setOut) return [...out, ...setOut];
  const peace = rest(field);
  return [...out, ...peace, ...scout(field, named(peace))];
}
