/** Tells a seat when its headquarters has run out of rice, which stops new
 * settlers there (hand-off section 13). Once per famine: it is news again
 * only after rice has come back and a while has passed. */
import {RECRUIT_RICE_ON_HAND} from '../defs/economy.ts';
import {minutes, TICKS_PER_SECOND} from '../defs/time.ts';
import * as BuildingTypeId from '../ids/buildingTypeIdEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Good from '../ids/goodIdEnum.ts';
import {bool, dict, int, record} from '../schema.ts';
import {emit, type World} from '../world.ts';
import {defineSlice, getSlice, type System} from './system.ts';

const FAMINE_GAP_TICKS = minutes(2);

const TOLD = record({tick: int(0), hungry: bool()});

/** By seat: when it was last told, and whether it is still hungry. */
export const famineSlice = defineSlice(
  'famine',
  dict(TOLD),
  () => new Map<number, {tick: number; hungry: boolean}>(),
);

function tickFamine(world: World): void {
  if (world.tick % TICKS_PER_SECOND !== 0) return;
  const told = getSlice(world, famineSlice);
  for (const b of world.buildings.values()) {
    if (b.dead || b.type !== BuildingTypeId.headquarters) continue;
    const rice = b.stock[Good.rice] ?? 0;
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
