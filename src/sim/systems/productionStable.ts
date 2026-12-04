/**
 * The stable's horses (hand-off section 3). A finished horse is a pack horse
 * while the stable keeps fewer than its share of them: it stands at the door
 * until a carrier comes to lead it (logisticsTrains.ts). The rest are goods,
 * to be led to store and ridden by samurai.
 */
import {PACK_HORSES_PER_STABLE} from '../defs/logistics.ts';
import {doorTile, footprintOf} from '../footprint.ts';
import * as UnitTypeId from '../ids/unitTypeIdEnum.ts';
import {dict, int, list} from '../schema.ts';
import {
  findBuilding,
  isDead,
  spawnUnit,
  type Building,
  type World,
} from '../world.ts';
import {defineSlice, getSlice} from './system.ts';

/** By stable: the pack horses it has raised. */
export const stableSlice = defineSlice(
  'production.packHorses',
  dict(list(int(0))),
  () => new Map<number, number[]>(),
);

/** The stable a pack horse was raised at, if it stands. */
export function stableOf(world: World, horseId: number): Building | undefined {
  for (const [stableId, horses] of getSlice(world, stableSlice)) {
    if (horses.includes(horseId)) return findBuilding(world, stableId);
  }
  return undefined;
}

/** Send a new horse to work from a stable's door, if it is short of one.
 * False if the horse is to be goods instead. */
export function raisePackHorse(world: World, stable: Building): boolean {
  const raised = getSlice(world, stableSlice);
  const alive = (raised.get(stable.id) ?? []).filter(id => {
    const horse = world.units.get(id);
    return horse !== undefined && !isDead(horse);
  });
  raised.set(stable.id, alive);
  if (alive.length >= PACK_HORSES_PER_STABLE) return false;
  const door = doorTile(footprintOf(stable), stable.facing);
  const horse = spawnUnit(
    world,
    UnitTypeId.packHorse,
    stable.owner,
    door.x + 0.5,
    door.y + 0.5,
  );
  alive.push(horse.id);
  return true;
}
