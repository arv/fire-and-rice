/**
 * The computer player (hand-off section 11). It plays by the players' rules:
 * it gives only the commands a player can, knows of its rivals only what
 * sight.ts lets it, and is given nothing.
 *
 * It thinks a little at a time, on its own beat, so that several seats cost
 * no one tick much. Between thinks it keeps only what saves it from
 * repeating itself, so a brain made in the middle of a match (a server that
 * restored it) takes the town over as it finds it. It never changes the
 * world: what it does is the commands it returns.
 */
import type {AiBrain} from '../aiSeats.ts';
import type {SimCommand} from '../commands.ts';
import {
  AI_BEAT_TICKS,
  AI_ECONOMY_SLOT,
  AI_MILITARY_SLOTS,
  AI_SEAT_OFFSET,
  AI_SIGHT_SLOT,
  aiProfile,
  type AiProfile,
} from '../defs/ai.ts';
import * as Match from '../ids/matchStateEnum.ts';
import type {PlayerState, World} from '../world.ts';
import {takeCensus} from './census.ts';
import {newMemory, type AiContext} from './context.ts';
import {deadlinePlan} from './deadline.ts';
import {runEconomy} from './economy.ts';
import {runMilitary} from './military.ts';
import {AiSight} from './sight.ts';

export interface BrainOptions {
  /** In place of the difficulty's own profile. */
  profile?: AiProfile;
  /** Hears what holds the brain up and what it sets out to do. */
  note?: (tick: number, text: string) => void;
}

export function computerBrain(
  player: PlayerState,
  options: BrainOptions = {},
): AiBrain {
  const playerId = player.id;
  const given = options.profile ?? aiProfile(player.difficulty);
  /** The plan as the match's time limit shapes it, settled at the first
   * think: the limit never changes. */
  let profile: AiProfile | undefined;
  const memory = newMemory();
  let sight: AiSight | undefined;

  const context = (world: World, eyes: AiSight): AiContext => ({
    world,
    owner: playerId,
    profile: (profile ??= {
      ...given,
      buildOrder: deadlinePlan(world, given),
    }),
    sight: eyes,
    census: takeCensus(world, playerId),
    memory,
    note: text => options.note?.(world.tick, text),
  });

  const decide = (world: World): SimCommand[] => {
    if (world.outcome.state === Match.over) return [];
    const at = world.tick + playerId * AI_SEAT_OFFSET;
    const slot = at % AI_BEAT_TICKS;
    if (!sight) {
      sight = new AiSight(world, playerId);
      sight.look(world);
    } else if (slot === AI_SIGHT_SLOT) {
      sight.look(world);
    }
    if (AI_MILITARY_SLOTS.includes(slot)) {
      return runMilitary(context(world, sight));
    }
    if (
      slot === AI_ECONOMY_SLOT &&
      Math.floor(at / AI_BEAT_TICKS) % given.economyBeats === 0
    ) {
      return runEconomy(context(world, sight));
    }
    return [];
  };

  return {playerId, decide};
}
