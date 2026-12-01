/**
 * Conquest and surrender (hand-off section 11): a seat with neither a
 * headquarters nor a castle is out of the match, and so is one that gives up.
 *
 * Everything an eliminated seat had goes with it: its people die where they
 * stand and its buildings come down, so that nothing is left to fight, to
 * block the ground or to see by. Its vassals are free again: they were
 * promised to a seat, not to whoever beat it, and must be beaten in turn.
 *
 * Only a seat that has had a headquarters or a castle can lose its last one.
 * A seat that was never given either (a bare world in a test, or whatever a
 * mission may one day set down) is not thereby beaten.
 */
import {EVERYONE} from '../events.ts';
import * as State from '../ids/buildingStateEnum.ts';
import * as B from '../ids/buildingTypeIdEnum.ts';
import * as Event from '../ids/eventKindEnum.ts';
import * as Match from '../ids/matchStateEnum.ts';
import {NO_ID} from '../ids/types.ts';
import type {Owner} from '../ids/types.ts';
import {dict, int} from '../schema.ts';
import {destroyBuilding, emit, killUnit, type World} from '../world.ts';
import {forgetSubmissions} from './submission.ts';
import {defineSlice, getSlice} from './system.ts';

/** The seats that have held a headquarters or a castle. */
export const seatedSlice = defineSlice(
  'victory.seated',
  dict(int(1)),
  () => new Map<Owner, number>(),
);

/** The seats that hold a finished headquarters or castle, and how many
 * castles each holds. */
export function seatsOfPower(world: World): Map<Owner, {castles: number}> {
  const out = new Map<Owner, {castles: number}>();
  for (const b of world.buildings.values()) {
    if (b.dead || b.state !== State.built) continue;
    const castle = b.type === B.castle;
    if (!castle && b.type !== B.headquarters) continue;
    let held = out.get(b.owner);
    if (!held) out.set(b.owner, (held = {castles: 0}));
    if (castle) held.castles++;
  }
  return out;
}

/** Take a living seat out of the match, with all it has. */
export function eliminate(
  world: World,
  owner: Owner,
  surrendered: boolean,
): void {
  const player = world.players[owner];
  if (!player?.alive) return;
  player.alive = false;
  player.fallenTick = world.tick;
  player.surrendered = surrendered;
  player.lord = NO_ID;
  for (const other of world.players) {
    if (other.lord === owner) other.lord = NO_ID;
  }
  forgetSubmissions(world, owner);
  if (world.outcome.countdownBy === owner) {
    world.outcome.countdownBy = NO_ID;
    world.outcome.countdownEnd = NO_ID;
  }
  // The people first, so that none of them is turned out of a falling
  // building to carry on.
  for (const unit of world.units.values()) {
    if (unit.owner === owner) killUnit(world, unit);
  }
  for (const b of world.buildings.values()) {
    if (b.owner === owner) destroyBuilding(world, b);
  }
  emit(world, {kind: Event.playerDefeated, playerId: EVERYONE, loser: owner});
}

/** Eliminate every seat that has lost its last headquarters or castle. */
export function tickConquest(world: World): void {
  const held = seatsOfPower(world);
  const seated = getSlice(world, seatedSlice);
  for (const player of world.players) {
    if (!player.alive) continue;
    if (held.has(player.id)) seated.set(player.id, 1);
    else if (seated.has(player.id)) eliminate(world, player.id, false);
  }
}

export function applySurrender(world: World, playerId: Owner): void {
  if (world.outcome.state === Match.over) return;
  eliminate(world, playerId, true);
}
