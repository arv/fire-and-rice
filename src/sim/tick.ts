/** One fixed 50 ms step: the orders, then every system in turn. */
import {Rng} from '../shared/rng.ts';
import type {SimCommand} from './commands.ts';
import type {CommandKind, Owner} from './ids/types.ts';
import {SYSTEMS} from './systems/index.ts';
import type {System} from './systems/system.ts';
import {CORPSE_TICKS, isDead, type World} from './world.ts';

export {TICK_MS, TICKS_PER_SECOND} from './defs/time.ts';

/** An order and the seat that gave it. The owner of the world stamps the
 * seat from the authenticated connection, never from the order. */
export interface PlayerCommand {
  playerId: Owner;
  cmd: SimCommand;
}

type Handler = (
  world: World,
  playerId: Owner,
  cmd: SimCommand,
  rng: Rng,
) => void;

function handlersOf(systems: readonly System[]): Map<CommandKind, Handler> {
  const out = new Map<CommandKind, Handler>();
  for (const system of systems) {
    for (const [key, handler] of Object.entries(system.commands ?? {})) {
      const kind = Number(key) as CommandKind;
      if (out.has(kind)) {
        throw new Error(`command ${kind} is claimed twice (${system.name})`);
      }
      out.set(kind, handler as Handler);
    }
  }
  return out;
}

const HANDLERS = handlersOf(SYSTEMS);

/** Apply one order as its seat. Computer seats go through this same door. */
export function applyCommand(
  world: World,
  playerId: Owner,
  cmd: SimCommand,
  rng: Rng,
): void {
  if (!world.players[playerId]?.alive) return;
  HANDLERS.get(cmd.kind)?.(world, playerId, cmd, rng);
}

/** Take out what died: buildings destroyed this tick, and old bodies. */
function removeDead(world: World): void {
  for (const b of world.buildings.values()) {
    if (!b.dead) continue;
    for (const system of SYSTEMS) system.buildingRemoved?.(world, b);
    world.buildings.delete(b.id);
  }
  for (const u of world.units.values()) {
    if (!isDead(u) || world.tick - u.deadTick < CORPSE_TICKS) continue;
    for (const system of SYSTEMS) system.unitRemoved?.(world, u);
    world.units.delete(u.id);
  }
}

export function tickWorld(
  world: World,
  commands: readonly PlayerCommand[],
): void {
  const rng = new Rng(world.rngState);
  for (const {playerId, cmd} of commands) {
    // One order must never stop the world: on the server this loop shares a
    // process with every other live match. A throw here is a sim bug, and
    // the same order against the same world throws for every observer.
    try {
      applyCommand(world, playerId, cmd, rng);
    } catch (err) {
      console.error(
        `[sim] command ${cmd.kind} from player ${playerId} failed:`,
        err,
      );
    }
  }
  for (const system of SYSTEMS) system.tick?.(world, rng);
  removeDead(world);
  world.rngState = rng.state;
  world.tick++;
}
