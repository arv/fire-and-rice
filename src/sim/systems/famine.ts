/** Tells a seat when it has no rice left that its headquarters can be fed
 * with, which stops new settlers there (hand-off section 13). Rice on a
 * granary's shelves, or in a carrier's hands on its way, is rice the
 * headquarters will get, so only a seat with none anywhere is hungry; rice
 * in a store no carrier can walk from to the headquarters does not count.
 * Once per famine: it is news again only after rice has come back and a
 * while has passed. */
import {RECRUIT_RICE_ON_HAND} from '../defs/economy.ts';
import {minutes, TICKS_PER_SECOND} from '../defs/time.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import {connected} from '../routing.ts';
import {bool, dict, int, record} from '../schema.ts';
import {emit, isDead, type Building, type World} from '../world.ts';
import {doorIdx, storesOf} from './logisticsPlaces.ts';
import {defineSlice, getSlice, type System} from './system.ts';

const FAMINE_GAP_TICKS = minutes(2);

const TOLD = record({tick: int(0), hungry: bool()});

/** By seat: when it was last told, and whether it is still hungry. */
export const famineSlice = defineSlice(
  'famine',
  dict(TOLD),
  () => new Map<number, {tick: number; hungry: boolean}>(),
);

/** The rice the headquarters could be fed with: on the shelves of the stores
 * it can be carried from (its own among them) and in the hands of the seat's
 * people. */
function riceFor(world: World, hq: Building): number {
  const door = doorIdx(world, hq);
  let rice = 0;
  for (const store of storesOf(world, hq.owner)) {
    if (store === hq || connected(world, doorIdx(world, store), door)) {
      rice += store.stock[Good.rice] ?? 0;
    }
  }
  for (const u of world.units.values()) {
    if (u.owner === hq.owner && !isDead(u) && u.carryGood === Good.rice) {
      rice += u.carryCount;
    }
  }
  return rice;
}

function tickFamine(world: World): void {
  if (world.tick % TICKS_PER_SECOND !== 0) return;
  const told = getSlice(world, famineSlice);
  for (const b of world.buildings.values()) {
    if (b.dead || b.type !== BuildingTypeId.headquarters) continue;
    const rice = riceFor(world, b);
    const last = told.get(b.owner);
    if (last?.hungry) {
      if (rice >= RECRUIT_RICE_ON_HAND) last.hungry = false;
    } else if (
      rice === 0 &&
      (!last || world.tick - last.tick >= FAMINE_GAP_TICKS)
    ) {
      told.set(b.owner, {tick: world.tick, hungry: true});
      emit(world, {kind: Event.famine, playerId: b.owner});
    }
  }
}

export function famineSystem(): System {
  return {name: 'famine', slices: [famineSlice], tick: tickFamine};
}
