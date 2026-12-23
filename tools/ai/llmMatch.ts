/**
 * A match in which models command seats. The world stands still while they
 * think, and both think at once about the same moment, so a slow model loses
 * nothing by it. Every order is written down as a replay the game can play.
 */
import {sanitizeChatText} from '../../src/protocol/chat.ts';
import {
  REPLAY_FORMAT,
  type ReplayChatEntry,
  type ReplayCommandEntry,
  type ReplayData,
} from '../../src/protocol/replay.ts';
import {REPLAY_VERSION} from '../../src/shared/replayVersion.ts';
import {computerBrain} from '../../src/sim/ai/brain.ts';
import {createMatch, type AiMatch} from '../../src/sim/ai/match.ts';
import type {AiBrain} from '../../src/sim/aiSeats.ts';
import {createWorld, type WorldConfig} from '../../src/sim/create.ts';
import * as D from '../../src/sim/ids/difficultyEnum.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';
import * as PlayerKind from '../../src/sim/ids/playerKindEnum.ts';
import type {DifficultyId} from '../../src/sim/ids/types.ts';
import {General, type Answer, type Model} from './general.ts';

/** Who sits in a seat: a model, or the computer player at a difficulty. */
export type Seat = {model: Model} | {difficulty: DifficultyId};

export interface LlmMatchSetup {
  seed: number;
  mapSize: number;
  seats: readonly [Seat, Seat];
  /** How long the match may last, and how often the models are asked. */
  limitTicks: number;
  everyTicks: number;
  heard?: (seat: number, tick: number, answer: Answer) => void;
}

export interface LlmMatchResult {
  match: AiMatch;
  /** The seats a model commanded. */
  generals: ReadonlyMap<number, General>;
  replay: ReplayData;
  /** Why the match was broken off, if a model stopped answering. */
  failure?: Error;
}

/** One more try for a model that failed to answer. */
export async function twice<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch {
    return await ask();
  }
}

export async function playLlmMatch(
  setup: LlmMatchSetup,
): Promise<LlmMatchResult> {
  const {seed, mapSize, seats, limitTicks, everyTicks} = setup;
  const difficulties = seats.map(s =>
    'difficulty' in s ? s.difficulty : D.normal,
  );
  const config: WorldConfig = {
    seed,
    mapSize,
    players: difficulties.map(difficulty => ({
      kind: PlayerKind.ai,
      difficulty,
    })),
    adminEnabled: false,
  };
  // The generals look around before the match has a world to give them: the
  // same recipe makes the same one.
  const start = createWorld(config);
  const generals = new Map<number, General>();
  const match = createMatch({
    seed,
    mapSize,
    seats: seats.length,
    difficulties,
    brainFor: (player): AiBrain => {
      const seat = seats[player.id]!;
      if ('difficulty' in seat) return computerBrain(player);
      const general = new General(player, start, seat.model);
      generals.set(player.id, general);
      return general.brain;
    },
  });

  const commands: ReplayCommandEntry[] = [];
  const chat: ReplayChatEntry[] = [];
  let failure: Error | undefined;
  const isOver = (): boolean => match.world.outcome.state === Match.over;

  while (match.world.tick < limitTicks && !isOver()) {
    const {tick} = match.world;
    if (tick % everyTicks === 0) {
      const asked = await Promise.allSettled(
        [...generals].map(async ([id, general]) => ({
          id,
          answer: await twice(() =>
            general.consult(match.world, match.seats[id]!, limitTicks),
          ),
        })),
      );
      for (const one of asked) {
        if (one.status === 'rejected') {
          failure ??=
            one.reason instanceof Error
              ? one.reason
              : new Error(String(one.reason));
          continue;
        }
        const {id, answer} = one.value;
        setup.heard?.(id, tick, answer);
        const text = sanitizeChatText(answer.say);
        if (text !== null) chat.push({tick, playerId: id, text});
      }
      // With one side silent it is no match any more.
      if (failure) break;
    }
    const given = match.step();
    if (given.length > 0) commands.push({tick, commands: given});
  }

  return {
    match,
    generals,
    replay: {
      format: REPLAY_FORMAT,
      replayVersion: REPLAY_VERSION,
      savedAt: new Date().toISOString(),
      config: {...config, myPlayerId: 0},
      commands,
      ...(chat.length > 0 ? {chat} : {}),
      endTick: match.world.tick,
    },
    ...(failure ? {failure} : {}),
  };
}
