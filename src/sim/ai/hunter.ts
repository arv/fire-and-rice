import {exactDist} from '../../shared/math.ts';
/**
 * A war band with nothing to its name but its weapons: the seat a mission
 * sends against somebody (defs/missions.ts, `brain: 'hunter'`). It builds
 * nothing and plans nothing. Whoever of it stands idle marches on the
 * nearest of its prey: the headquarters or castle if there is one, else the
 * nearest building, else the nearest person. Of a band with no town it
 * goes for the people. It gives only orders a player could, and like the
 * computer player it keeps nothing between thinks.
 *
 * Unlike the computer player it knows where its prey is without having seen
 * it: a mission's raiders come for a place they were sent to.
 */
import type {AiBrain} from '../aiSeats.ts';
import type {SimCommand} from '../commands.ts';
import {isCamp, MISSION_SEAT} from '../defs/missions.ts';
import {seconds} from '../defs/time.ts';
import {unitDef} from '../defs/units.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Match from '../ids/matchStateEnum.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import {isRaidable} from '../systems/combatRules.ts';
import {bookings, unreserved, type Bookings} from '../systems/logisticsJobs.ts';
import {doorIdx, storesOf} from '../systems/logisticsPlaces.ts';
import {atPeace} from '../systems/peace.ts';
import {RAID_GOOD} from '../systems/plunder.ts';
import {seesBuilding} from '../systems/sight.ts';
import {
  isDead,
  isLaden,
  type Building,
  type Unit,
  type World,
} from '../world.ts';

/** How often the band looks for idle hands. */
const BEAT = seconds(2);
/** A building this near is struck by name; one further off is marched on,
 * fighting whoever is met on the way. */
const STRIKE_RANGE = 9;
/** A band that waits this near its home is left where it stands. */
const HOME_RADIUS = 6;

interface Point {
  x: number;
  y: number;
}

const centre = (b: Building): Point => footprintCentre(footprintOf(b));
const apart = (a: Point, b: Point): number => exactDist(a.x - b.x, a.y - b.y);

/** The nearest of a seat's paddies and stores with rice a raid may take
 * (systems/plunder.ts). */
function riceOf(
  world: World,
  booked: Bookings,
  seat: number,
  from: Point,
): Building | undefined {
  let nearest: Building | undefined;
  for (const b of world.buildings.values()) {
    if (b.owner !== seat || b.dead || !isRaidable(b)) continue;
    if (unreserved(booked, b, RAID_GOOD) <= 0) continue;
    if (!nearest || apart(centre(b), from) < apart(centre(nearest), from)) {
      nearest = b;
    }
  }
  return nearest;
}

/** Where a band that came for rice waits between raids: the door of its
 * store, or where it set out from if it has none. */
function homeOf(world: World, seat: number): Point {
  const store = storesOf(world, seat)[0];
  if (!store) return world.starts[seat]!;
  const door = doorIdx(world, store);
  const {size} = world.map;
  return {x: (door % size) + 0.5, y: Math.floor(door / size) + 0.5};
}

/** What of a seat's the band goes for, seen from where it stands. */
function quarry(
  world: World,
  seat: number,
  from: Point,
): {building?: Building; at: Point} | undefined {
  let seatOfPower: Building | undefined;
  let nearest: Building | undefined;
  // A band with no town is hunted man by man, whatever it has put up.
  const town = isCamp(world.missionId, seat) ? [] : world.buildings.values();
  for (const b of town) {
    if (b.owner !== seat || b.dead || b.state !== State.built) continue;
    if (b.type === B.headquarters || b.type === B.castle) {
      if (
        !seatOfPower ||
        apart(centre(b), from) < apart(centre(seatOfPower), from)
      ) {
        seatOfPower = b;
      }
    }
    if (!nearest || apart(centre(b), from) < apart(centre(nearest), from)) {
      nearest = b;
    }
  }
  const building = seatOfPower ?? nearest;
  if (building) return {building, at: centre(building)};
  let person: Unit | undefined;
  for (const u of world.units.values()) {
    if (u.owner !== seat || isDead(u) || u.inside) continue;
    if (!person || apart(u, from) < apart(person, from)) person = u;
  }
  return person ? {at: {x: person.x, y: person.y}} : undefined;
}

/** What idle soldiers are sent to do, as the order that sends them. */
interface Errand {
  order: (unitIds: number[]) => SimCommand;
  unitIds: number[];
}

const march = (unitIds: number[], to: Point): SimCommand => ({
  kind: K.attackMove,
  unitIds,
  x: Math.floor(to.x),
  y: Math.floor(to.y),
  queue: false,
  half: false,
});

export interface HunterOptions {
  /** The seats it marches on. The player's, where not said. */
  prey?: readonly number[];
  /** It comes for rice and nothing else: its men raid whichever paddy or
   * store of its prey has any (systems/plunder.ts), bring it home, and come
   * again. They fight nobody on the way, and go home to wait when there is
   * none to take. */
  loots?: boolean;
}

export function hunterBrain(
  playerId: number,
  {prey = [MISSION_SEAT], loots = false}: HunterOptions = {},
): AiBrain {
  const decide = (world: World): SimCommand[] => {
    if (world.outcome.state === Match.over) return [];
    if ((world.tick + playerId) % BEAT !== 0) return [];
    const hunted = prey.filter(
      seat => world.players[seat]?.alive && !atPeace(world, playerId, seat),
    );
    if (hunted.length === 0) return [];
    // Each idle soldier goes for whichever prey is nearest to him, so that
    // two bands that came onto the map apart stay two bands.
    const errands = new Map<string, Errand>();
    const send = (key: string, u: Unit, order: Errand['order']): void => {
      const errand = errands.get(key);
      if (errand) errand.unitIds.push(u.id);
      else errands.set(key, {order, unitIds: [u.id]});
    };
    const nearer = <T>(
      u: Unit,
      at: (t: T) => Point,
      a: T | undefined,
      b: T | undefined,
    ): T | undefined =>
      a && b ? (apart(at(b), u) < apart(at(a), u) ? b : a) : (a ?? b);
    let booked: Bookings | undefined;
    for (const u of world.units.values()) {
      if (u.owner !== playerId || isDead(u) || u.inside) continue;
      if (!unitDef(u.kind).soldier) continue;
      if (u.order !== Order.none) continue;
      // A band that came for rice is called off whatever its idle hands have
      // found to break; any other is left to its fight.
      if (!loots && u.action === Action.fight) continue;
      if (loots) {
        // With rice on his back he is on his way home with it.
        if (isLaden(u)) continue;
        booked ??= bookings(world);
        let rice: Building | undefined;
        for (const seat of hunted) {
          rice = nearer(u, centre, rice, riceOf(world, booked, seat, u));
        }
        if (!rice) {
          // Nothing to take: home, and not left standing at a rival's door,
          // where idle hands find something to break.
          const home = homeOf(world, playerId);
          if (apart(home, u) > HOME_RADIUS) {
            send('home', u, unitIds => ({
              kind: K.moveUnits,
              unitIds,
              x: Math.floor(home.x),
              y: Math.floor(home.y),
              queue: false,
            }));
          }
          continue;
        }
        const {id} = rice;
        // The order to take rice names a building in sight. Until it is, he
        // walks to its door past everything: a raid fights nobody, and
        // burns nothing.
        if (seesBuilding(world, playerId, rice)) {
          send(`rice:${id}`, u, unitIds => ({
            kind: K.plunder,
            unitIds,
            buildingId: id,
          }));
        } else {
          const door = doorIdx(world, rice);
          const {size} = world.map;
          send(`to:${id}`, u, unitIds => ({
            kind: K.moveUnits,
            unitIds,
            x: door % size,
            y: Math.floor(door / size),
            queue: false,
          }));
        }
        continue;
      }
      let aim: ReturnType<typeof quarry>;
      for (const seat of hunted) {
        aim = nearer(u, found => found.at, aim, quarry(world, seat, u));
      }
      if (!aim) continue;
      const {building, at} = aim;
      if (building && apart(at, u) <= STRIKE_RANGE) {
        send(`strike:${building.id}`, u, unitIds => ({
          kind: K.attackTarget,
          unitIds,
          targetId: building.id,
        }));
      } else {
        send(
          building
            ? `to:${building.id}`
            : `${Math.floor(at.x)},${Math.floor(at.y)}`,
          u,
          unitIds => march(unitIds, at),
        );
      }
    }
    return [...errands.values()].map(({order, unitIds}) => order(unitIds));
  };
  return {playerId, decide};
}
