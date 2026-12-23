/**
 * What a recorded match comes to, for tuning the home grounds and the omens
 * against games people played. The log holds every seat's orders, the
 * computers' among them, so it plays back with no brains; it plays back the
 * same only on a build of the REPLAY_VERSION that recorded it.
 */
import type {ReplayData} from '../../src/protocol/replay.ts';
import {REPLAY_VERSION} from '../../src/shared/replayVersion.ts';
import {createWorld} from '../../src/sim/create.ts';
import {difficultyDef} from '../../src/sim/defs/difficulty.ts';
import {TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import {homeLayout, omenDef} from '../../src/sim/defs/variety.ts';
import * as Event from '../../src/sim/ids/eventKindEnum.ts';
import * as Good from '../../src/sim/ids/goodIdEnum.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';
import * as PlayerKind from '../../src/sim/ids/playerKindEnum.ts';
import {NO_ID} from '../../src/sim/ids/types.ts';
import {deserializeWorld} from '../../src/sim/save.ts';
import {
  historySlice,
  type HistorySample,
} from '../../src/sim/systems/history.ts';
import {getSlice} from '../../src/sim/systems/system.ts';
import {varietyOf} from '../../src/sim/systems/variety.ts';
import {tickWorld, type PlayerCommand} from '../../src/sim/tick.ts';

export const MINUTE = TICKS_PER_SECOND * 60;

/** A seat as the history had it at a minute. */
export interface SeatMark {
  minute: number;
  rice: number;
  /** In fresh ashigaru (sim/strength.ts). */
  army: number;
  prestige: number;
}

export interface SeatReport {
  human: boolean;
  /** The computer's tier by key; absent for a person. */
  difficulty?: string;
  /** One per minute asked for that the match reached. */
  marks: SeatMark[];
  /** Times its headquarters ran out of rice. */
  famines: number;
  /** Soldiers it lost, and others' it brought down, by the end. */
  lost: number;
  killed: number;
}

export interface MatchReport {
  /** The home layout's key, and the omens' keys. */
  home: string;
  omens: string[];
  /** Where the recording stops, in minutes. */
  minutes: number;
  /** The seat that won; null while undecided or when nobody did. */
  winner: number | null;
  decided: boolean;
  /** The seat the recording watches through. */
  seat?: number;
  seats: SeatReport[];
}

/** Why a replay cannot be read here, or null when it can. */
export function unreadable(replay: ReplayData): string | null {
  if (replay.replayVersion !== REPLAY_VERSION) {
    return `recorded under replay version ${replay.replayVersion}, this build plays ${REPLAY_VERSION}`;
  }
  if (replay.config.mission !== undefined && replay.loadData === undefined) {
    return 'a mission: its map is not read here';
  }
  return null;
}

/** The last sample taken at or before `tick`. */
function sampleAt(
  samples: readonly HistorySample[],
  tick: number,
): HistorySample | undefined {
  let found: HistorySample | undefined;
  for (const s of samples) {
    if (s.tick > tick) break;
    found = s;
  }
  return found;
}

/** Play the recording to its end and read it at the given minutes. */
export function playBack(
  replay: ReplayData,
  minutes: readonly number[],
): MatchReport {
  const why = unreadable(replay);
  if (why) throw new Error(why);
  const world =
    replay.loadData !== undefined
      ? deserializeWorld(replay.loadData)
      : createWorld(replay.config);
  const famines = world.players.map(() => 0);
  // The log is sorted; one that starts before a save's tick drops what the
  // world has already moved past, as the worker's playback does.
  let next = 0;
  const entries = replay.commands;
  while (world.tick < replay.endTick && world.outcome.state !== Match.over) {
    const commands: PlayerCommand[] = [];
    while (next < entries.length && entries[next]!.tick <= world.tick) {
      if (entries[next]!.tick === world.tick) {
        commands.push(...entries[next]!.commands);
      }
      next++;
    }
    tickWorld(world, commands);
    for (const event of world.pendingEvents) {
      if (event.kind === Event.famine && famines[event.playerId] !== undefined)
        famines[event.playerId]!++;
    }
    // The sim keeps its outboxes until they are read.
    world.pendingEvents.length = 0;
    world.pendingDeltas.length = 0;
  }
  // Read from the whole history: a minute's sample is taken in the tick
  // after it.
  const samples = getSlice(world, historySlice).samples;
  const reached = [...minutes]
    .sort((a, b) => a - b)
    .filter(m => m * MINUTE <= world.tick)
    .flatMap(minute => {
      const s = sampleAt(samples, minute * MINUTE);
      return s ? [{minute, s}] : [];
    });
  const last = samples.at(-1);
  const variety = varietyOf(world);
  const {state, winner} = world.outcome;
  return {
    home: homeLayout(variety.home).key,
    omens: variety.omens.flatMap(id => omenDef(id)?.key ?? []),
    minutes: world.tick / MINUTE,
    winner: state === Match.over && winner !== NO_ID ? winner : null,
    decided: state === Match.over,
    ...(replay.config.myPlayerId !== undefined
      ? {seat: replay.config.myPlayerId}
      : {}),
    seats: world.players.map((p, id) => ({
      human: p.kind === PlayerKind.human,
      ...(p.kind === PlayerKind.ai && p.difficulty !== 0
        ? {difficulty: difficultyDef(p.difficulty).key}
        : {}),
      marks: reached.map(({minute, s}): SeatMark => {
        const seat = s.seats[id];
        return {
          minute,
          rice: seat?.stock[Good.rice] ?? 0,
          army: seat?.army ?? 0,
          prestige: seat?.prestige ?? 0,
        };
      }),
      famines: famines[id]!,
      lost: last?.seats[id]?.lost ?? 0,
      killed: last?.seats[id]?.killed ?? 0,
    })),
  };
}
