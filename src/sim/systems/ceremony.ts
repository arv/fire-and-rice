/**
 * The tea ceremony (hand-off sections 4 and 11): a tea house that has used
 * up one tea earns its seat prestige, and raises a samurai by a rank, from 2
 * to 3 or from 3 to 4, in the nearest military building that holds one who
 * can rise. With nobody to raise, or while the seat owes its soldiers rice
 * (stipendArrears.ts), the prestige is earned all the same.
 *
 * Winning reads `player.prestige`; what a rank 4 samurai is worth and the
 * countdown are not this file's.
 */
import {mayBeHonoured, nearestTo} from '../ceremonies.ts';
import {PRESTIGE_PER_CEREMONY} from '../defs/prestige.ts';
import {footprintCentre, footprintOf} from '../footprint.ts';
import * as Event from '../ids/eventKindEnum.ts';
import {emit, type Building, type Unit, type World} from '../world.ts';
import {garrisonOf, isMilitary} from './garrisons.ts';
import {promote} from './ranks.ts';
import {isUnpaid} from './stipendArrears.ts';

/** The samurai a ceremony at this tea house would raise now, and the
 * building that holds him: of that building's, the lowest rank, and of those
 * the longest serving. */
export function honoree(
  world: World,
  house: Building,
): {samurai: Unit; at: Building} | undefined {
  const waiting = new Map<Building, Unit[]>();
  for (const b of world.buildings.values()) {
    if (b.owner !== house.owner || !isMilitary(b)) continue;
    const fit = garrisonOf(world, b).filter(mayBeHonoured);
    if (fit.length > 0) waiting.set(b, fit);
  }
  const at = nearestTo(house, waiting.keys());
  if (!at) return undefined;
  const samurai = waiting
    .get(at)!
    .sort((a, z) => a.rank - z.rank || a.id - z.id)[0]!;
  return {samurai, at};
}

export function holdCeremony(world: World, house: Building): void {
  const player = world.players[house.owner]!;
  player.prestige += PRESTIGE_PER_CEREMONY;
  const found = isUnpaid(world, house.owner)
    ? undefined
    : honoree(world, house);
  if (found) promote(found.samurai);
  const at = footprintCentre(footprintOf(found?.at ?? house));
  emit(world, {
    kind: Event.teaCeremony,
    playerId: house.owner,
    rank: found?.samurai.rank ?? 0,
    x: at.x,
    y: at.y,
  });
}
