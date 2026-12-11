/**
 * A mission's script (defs/missions.ts): what it makes happen at a tick.
 * People walk onto the map, a levy is taken from the player's stores or its
 * collectors come for it, and a line of the story is told. A step is done on
 * its own tick and never again, so the script keeps nothing: the tick is
 * all it reads.
 */
import {addGoods} from '../defs/goods.ts';
import {
  MISSION_SEAT,
  missionDef,
  type Arrival,
  type ScriptStep,
} from '../defs/missions.ts';
import * as Event from '../ids/eventKindEnum.ts';
import type {GoodId} from '../ids/types.ts';
import {musterBand} from '../muster.ts';
import {emit, type World} from '../world.ts';
import {bookings, unreserved} from './logisticsJobs.ts';
import {consume} from './logisticsLedger.ts';
import {storesOf} from './logisticsPlaces.ts';
import type {System} from './system.ts';

function arrive(world: World, who: Arrival): void {
  if (!world.players[who.seat]?.alive) return;
  const home = world.starts[MISSION_SEAT]!;
  musterBand(world, who, who.seat, home.x + who.dx, home.y + who.dy);
}

/** Take `count` of a good off the player's shelves, the fullest first, if
 * so much is there that nobody has booked. */
function levy(world: World, good: GoodId, count: number): boolean {
  const booked = bookings(world);
  const shelves = storesOf(world, MISSION_SEAT)
    .map(store => ({store, n: Math.max(0, unreserved(booked, store, good))}))
    .sort((a, z) => z.n - a.n || a.store.id - z.store.id);
  if (shelves.reduce((sum, s) => sum + s.n, 0) < count) return false;
  let left = count;
  for (const {store, n} of shelves) {
    const taken = Math.min(n, left);
    addGoods(store.stock, good, -taken);
    left -= taken;
  }
  consume(world, MISSION_SEAT, good, count);
  return true;
}

function tell(world: World, line: number | undefined): void {
  if (line === undefined) return;
  emit(world, {kind: Event.story, playerId: MISSION_SEAT, line});
}

function run(world: World, step: ScriptStep): void {
  if (step.arrive) arrive(world, step.arrive);
  if (step.levy && !levy(world, step.levy.good, step.levy.count)) {
    arrive(world, step.levy.orElse);
    tell(world, step.levy.lineElse ?? step.line);
    return;
  }
  tell(world, step.line);
}

function tickScenario(world: World): void {
  const script = missionDef(world.missionId)?.script;
  if (!script) return;
  for (const step of script) {
    if (step.at === world.tick) run(world, step);
  }
}

export function scenarioSystem(): System {
  return {name: 'scenario', tick: tickScenario};
}
