/**
 * The server decides a match, tells every seat, holds the replay, and stops
 * the world there.
 */
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import type {WebSocket} from 'ws';
import type {LobbyConfig} from '../../src/protocol/lobby.ts';
import type {OutcomeSnap, PlayerSnap} from '../../src/protocol/messages.ts';
import {parseReplay} from '../../src/protocol/replay.ts';
import {decodeState} from '../../src/protocol/state.ts';
import type {StatsUpdate} from '../../src/protocol/statsFeed.ts';
import {DEFAULT_MAP_SIZE, tileCount} from '../../src/shared/grid.ts';
import {createWorld} from '../../src/sim/create.ts';
import {hashWorld} from '../../src/sim/hash.ts';
import * as CommandKind from '../../src/sim/ids/commandKindEnum.ts';
import * as EventKind from '../../src/sim/ids/eventKindEnum.ts';
import * as MatchState from '../../src/sim/ids/matchStateEnum.ts';
import {varietyOf} from '../../src/sim/systems/variety.ts';
import {tickWorld} from '../../src/sim/tick.ts';
import {setLogSink} from './event.ts';
import {roomFromRecord, roomToRecord} from './roomRecord.ts';
import {
  pumpRoom,
  queueCommands,
  replayFor,
  type Room,
  RoomTable,
  type Seat,
  TICK_MS,
} from './rooms.ts';
import {sendInit} from './sync.ts';

const table = new RoomTable();
const lines: string[] = [];
beforeAll(() => setLogSink(line => lines.push(line)));
afterAll(() => setLogSink(null));

function socket(): {ws: WebSocket; frames: Uint8Array[]} {
  const frames: Uint8Array[] = [];
  const ws = {
    bufferedAmount: 0,
    send: (f: Uint8Array) => frames.push(f),
    terminate: () => {},
  } as unknown as WebSocket;
  return {ws, frames};
}

/** Pump as the server's clock would, a tick at a time. */
function advance(room: Room, ticks: number): void {
  const from = room.world!.tick;
  for (let i = 1; i <= ticks; i++) {
    pumpRoom(room, room.matchStartMs! + (from + i) * TICK_MS);
  }
}

function match(
  humans: number,
  conquestOnly = false,
  more: Partial<LobbyConfig> = {},
) {
  const room = table.createRoom('closed', {
    ai: 0,
    seed: 7,
    size: DEFAULT_MAP_SIZE,
    difficulty: 'normal',
    conquestOnly,
    ...more,
  });
  const seats: {seat: Seat; frames: Uint8Array[]}[] = [];
  for (let i = 0; i < humans; i++) {
    const {ws, frames} = socket();
    seats.push({seat: table.addSeat(room, 'human', ws), frames});
  }
  table.startMatch(room);
  advance(room, 30);
  return {room, seats};
}

/** The newest outcome and every event a seat was told. */
function told(frames: Uint8Array[]) {
  let outcome: OutcomeSnap | undefined;
  let players: PlayerSnap[] | undefined;
  const events: number[] = [];
  for (const f of frames) {
    const frame = decodeState(f);
    if (frame?.kind !== 'struct') continue;
    const json = frame.json as {
      outcome: OutcomeSnap;
      players?: PlayerSnap[];
      events: {kind: number}[];
    };
    outcome = json.outcome;
    players = json.players ?? players;
    events.push(...json.events.map(e => e.kind));
  }
  return {outcome, players, events};
}

describe('the end of a networked match', () => {
  it('is decided by the server and told to every seat', () => {
    const {room, seats} = match(2);
    const [host, guest] = [seats[0]!, seats[1]!];
    expect(replayFor(room, host.seat)).toBeNull();
    queueCommands(room, guest.seat, 1, [{kind: CommandKind.surrender}]);
    advance(room, 1);
    expect(room.world!.outcome).toMatchObject({
      state: MatchState.over,
      winner: 0,
    });
    for (const {frames} of [host, guest]) {
      const heard = told(frames);
      expect(heard.outcome).toMatchObject({winner: 0});
      expect(heard.events).toEqual(
        expect.arrayContaining([EventKind.playerDefeated, EventKind.matchOver]),
      );
      expect(heard.players![1]).toMatchObject({
        alive: false,
        surrendered: true,
      });
    }
    expect(lines.some(l => l.includes('"match_end"'))).toBe(true);
  });

  it('stands still once decided, and its replay ends there', () => {
    const {room, seats} = match(2, true);
    const [host, guest] = [seats[0]!, seats[1]!];
    queueCommands(room, guest.seat, 1, [{kind: CommandKind.surrender}]);
    advance(room, 1);
    const endTick = room.world!.tick;
    const sent = host.frames.length;
    queueCommands(room, host.seat, 1, [{kind: CommandKind.surrender}]);
    advance(room, 100);
    expect(room.world!.tick).toBe(endTick);
    expect(room.queued).toEqual([]);
    expect(host.frames).toHaveLength(sent);

    const replay = parseReplay(replayFor(room, guest.seat)!)!;
    expect(replay.endTick).toBe(endTick);
    expect(replay.config.conquestOnly).toBe(true);
    expect(replay.config.myPlayerId).toBe(1);
    // Played back, it comes to the same end.
    const again = createWorld(replay.config);
    let next = 0;
    while (again.tick < replay.endTick) {
      const due = replay.commands[next];
      if (due?.tick === again.tick) next++;
      tickWorld(again, due?.tick === again.tick ? due.commands : []);
    }
    expect(hashWorld(again)).toBe(hashWorld(room.world!));
  });

  it('keeps the time limit in its replay', () => {
    const {room, seats} = match(2, false, {deadline: 45});
    queueCommands(room, seats[1]!.seat, 1, [{kind: CommandKind.surrender}]);
    advance(room, 1);
    const replay = parseReplay(replayFor(room, seats[0]!.seat)!)!;
    expect(replay.config.deadlineMinutes).toBe(45);
    expect(createWorld(replay.config).outcome.deadline).toBe(
      room.world!.outcome.deadline,
    );
  });

  it('keeps the home ground and omens in its replay', () => {
    const {room, seats} = match(2, false, {home: 'random', omens: 'random'});
    queueCommands(room, seats[1]!.seat, 1, [{kind: CommandKind.surrender}]);
    advance(room, 1);
    const replay = parseReplay(replayFor(room, seats[0]!.seat)!)!;
    expect(replay.config).toMatchObject({home: 'random', omens: 'random'});
    expect(varietyOf(createWorld(replay.config))).toEqual(
      varietyOf(room.world!),
    );
  });

  it('sends the whole history to a seat that comes back to it', () => {
    const {room, seats} = match(2);
    const [host, guest] = [seats[0]!, seats[1]!];
    queueCommands(room, guest.seat, 1, [{kind: CommandKind.surrender}]);
    advance(room, 1);
    const endTick = room.world!.tick;
    // As on a rejoin or an unhide: the room will not be pumped again.
    const sent = host.frames.length;
    sendInit(room, host.seat);
    const frames = host.frames.slice(sent).map(f => decodeState(f)!);
    expect(frames.map(f => f.kind)).toEqual(['init', 'struct']);
    const last = frames[1]!;
    if (last.kind !== 'struct') return;
    const {stats} = last.json as {stats: StatsUpdate};
    expect(stats.all).toBe(true);
    // The first sample, and the one taken as the match was decided.
    expect(stats.samples[0]!.tick).toBe(0);
    expect(stats.samples.at(-1)!.tick).toBe(endTick - 1);
    // A decided match hides nothing from anyone.
    for (const figures of stats.samples.at(-1)!.seats) {
      expect(figures.full).toBeDefined();
    }
  });

  it('still tells and hands out after a restart', () => {
    const {room, seats} = match(2);
    queueCommands(room, seats[1]!.seat, 1, [{kind: CommandKind.surrender}]);
    advance(room, 1);
    const restored = roomFromRecord(roomToRecord(room)!, Date.now());
    const {ws, frames} = socket();
    const seat = restored.seats[0]!;
    seat.ws = ws;
    seat.connected = true;
    sendInit(restored, seat);
    const frame = decodeState(frames[0]!);
    expect(frame?.kind).toBe('init');
    if (frame?.kind !== 'init') return;
    expect((frame.json as {outcome: OutcomeSnap}).outcome.winner).toBe(0);
    expect(replayFor(restored, seat)).not.toBeNull();
    // The fog is gone: the seat is sent the map as it is.
    for (let i = 0; i < tileCount(frame.map.size); i++) {
      expect(frame.map.buildingAt[i]).toBe(restored.world!.map.buildingAt[i]);
    }
  });
});
