import {exactDist} from '../../shared/math.ts';
/**
 * A war band with nothing to its name but its weapons: the seat a mission
 * sends against somebody (defs/missions.ts, `brain: 'hunter'`). It builds
 * nothing and plans nothing. Whoever of it stands idle marches on the
 * nearest of its prey: the headquarters or castle if there is one, else the
 * nearest building, else the nearest person. It gives only orders a player could, and like the
 * computer player it keeps nothing between thinks.
 *
 * Unlike the computer player it knows where its prey is without having seen
 * it: a mission's raiders come for a place they were sent to.
 */
import type {AiBrain} from '../aiSeats.ts';
import type {SimCommand} from '../commands.ts';
import {goodCount} from '../defs/goods.ts';
import {MISSION_SEAT} from '../defs/missions.ts';
import {seconds} from '../defs/time.ts';
import {unitDef} from '../defs/units.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as K from '../ids/commandKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import * as Match from '../ids/matchStateEnum.ts';
import * as Action from '../ids/unitActionEnum.ts';
import * as Order from '../ids/unitOrderEnum.ts';
import {wallDistance} from '../systems/combatRules.ts';
import {atPeace} from '../systems/peace.ts';
import {PLUNDER_REACH} from '../systems/plunder.ts';
import {isDead, type Building, type Unit, type World} from '../world.ts';

/** How often the band looks for idle hands. */
const BEAT = seconds(2);
/** A building this near is struck by name; one further off is marched on,
 * fighting whoever is met on the way. */
const STRIKE_RANGE = 9;

interface Point {
  x: number;
  y: number;
}

const centre = (b: Building): Point => footprintCentre(footprintOf(b));
const apart = (a: Point, b: Point): number => exactDist(a.x - b.x, a.y - b.y);

/** The nearest of a seat's granaries that has rice in it. */
function fullGranary(
  world: World,
  seat: number,
  from: Point,
): Building | undefined {
  let nearest: Building | undefined;
  for (const b of world.buildings.values()) {
    if (b.owner !== seat || b.dead || b.state !== State.built) continue;
    if (b.type !== B.granary || goodCount(b.stock, Good.rice) === 0) continue;
    if (!nearest || apart(centre(b), from) < apart(centre(nearest), from)) {
      nearest = b;
    }
  }
  return nearest;
}

/** What of a seat's the band goes for, seen from where it stands. */
function quarry(
  world: World,
  seat: number,
  from: Point,
): {building?: Building; at: Point} | undefined {
  let seatOfPower: Building | undefined;
  let nearest: Building | undefined;
  for (const b of world.buildings.values()) {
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

/** What an idle soldier is sent to do: strike a building, or march. */
interface Errand {
  aim: {building?: Building; at: Point};
  strike: boolean;
  unitIds: number[];
}

export interface HunterOptions {
  /** The seats it marches on. The player's, where not said. */
  prey?: readonly number[];
  /** It comes for rice and nothing else (systems/plunder.ts): its men go
   * and stand at whichever granary of its prey has any, and wait where
   * they are when none has. */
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
    for (const u of world.units.values()) {
      if (u.owner !== playerId || isDead(u) || u.inside) continue;
      if (!unitDef(u.kind).soldier) continue;
      if (u.order !== Order.none || u.action === Action.fight) continue;
      let aim: Errand['aim'] | undefined;
      let granary: Building | undefined;
      for (const seat of hunted) {
        // A band that came for rice goes for nothing else: with none to be
        // had it waits where it is, and fights only who comes at it.
        const full = loots ? fullGranary(world, seat, u) : undefined;
        const found = full
          ? {at: centre(full)}
          : loots
            ? undefined
            : quarry(world, seat, u);
        if (found && (!aim || apart(found.at, u) < apart(aim.at, u))) {
          aim = found;
          granary = full;
        }
      }
      if (!aim) continue;
      // Already at the granary's wall: there he stands, filling sacks.
      if (
        granary &&
        wallDistance(u, footprintOf(granary)) <= PLUNDER_REACH - 0.5
      ) {
        continue;
      }
      const strike = !!aim.building && apart(aim.at, u) <= STRIKE_RANGE;
      const key = aim.building
        ? `${aim.building.id}:${strike}`
        : `${Math.floor(aim.at.x)},${Math.floor(aim.at.y)}`;
      const errand = errands.get(key);
      if (errand) errand.unitIds.push(u.id);
      else errands.set(key, {aim, strike, unitIds: [u.id]});
    }
    const out: SimCommand[] = [];
    for (const {aim, strike, unitIds} of errands.values()) {
      if (strike) {
        out.push({kind: K.attackTarget, unitIds, targetId: aim.building!.id});
        continue;
      }
      out.push({
        kind: K.attackMove,
        unitIds,
        x: Math.floor(aim.at.x),
        y: Math.floor(aim.at.y),
        queue: false,
        half: false,
      });
    }
    return out;
  };
  return {playerId, decide};
}
