/**
 * The computer seats of one world, run next to whoever owns it: the sim
 * worker alone, or the server. A brain is a function from the world to
 * orders. It thinks from the state this tick starts in, and its orders go in
 * with the players' for the same tick, through the same door — so no
 * replica worlds, no AI netcode and no frame of hindsight. A replay stores
 * those orders and never runs a brain.
 *
 * The brain itself is sim/ai/; this is the seam it plugs into.
 */
import {computerBrain} from './ai/brain.ts';
import {hunterBrain} from './ai/hunter.ts';
import type {SimCommand} from './commands.ts';
import {aiProfile} from './defs/ai.ts';
import {missionDef} from './defs/missions.ts';
import * as PlayerKind from './ids/playerKindEnum.ts';
import type {Owner} from './ids/types.ts';
import type {PlayerCommand} from './tick.ts';
import type {PlayerState, World} from './world.ts';

export interface AiBrain {
  readonly playerId: Owner;
  decide(world: World): SimCommand[];
}

/** The brain a seat has where nobody says otherwise: the computer player,
 * or what the world's mission gives the seat (defs/missions.ts). */
export function seatBrain(player: PlayerState, world: World): AiBrain {
  const seat = missionDef(world.missionId)?.players[player.id];
  if (seat?.brain === 'hunter') {
    return hunterBrain(player.id, {prey: seat.prey, loots: seat.loots});
  }
  if (!seat?.profile) return computerBrain(player);
  return computerBrain(player, {
    profile: {...aiProfile(player.difficulty), ...seat.profile},
  });
}

export class AiSeats {
  #brains: AiBrain[];

  constructor(
    world: World,
    brainFor: (player: PlayerState, world: World) => AiBrain = seatBrain,
  ) {
    this.#brains = world.players
      .filter(p => p.kind === PlayerKind.ai)
      .map(p => brainFor(p, world));
  }

  get count(): number {
    return this.#brains.length;
  }

  /** This tick's orders from every living computer seat. */
  decide(world: World): PlayerCommand[] {
    const out: PlayerCommand[] = [];
    for (const brain of this.#brains) {
      if (!world.players[brain.playerId]?.alive) continue;
      for (const cmd of brain.decide(world)) {
        out.push({playerId: brain.playerId, cmd});
      }
    }
    return out;
  }
}
