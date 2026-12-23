import {describe, expect, it} from 'vitest';
import {parseReplay, type ReplayData} from '../../src/protocol/replay.ts';
import {DEFAULT_MAP_SIZE} from '../../src/shared/grid.ts';
import {REPLAY_VERSION} from '../../src/shared/replayVersion.ts';
import {AiSeats} from '../../src/sim/aiSeats.ts';
import type {SimCommand} from '../../src/sim/commands.ts';
import {createWorld} from '../../src/sim/create.ts';
import {placementProblem} from '../../src/sim/footprint.ts';
import * as BuildingState from '../../src/sim/ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../../src/sim/ids/commandKindEnum.ts';
import * as MatchState from '../../src/sim/ids/matchStateEnum.ts';
import {deserializeWorld, serializeWorld} from '../../src/sim/save.ts';
import {tickWorld, type PlayerCommand} from '../../src/sim/tick.ts';
import type {World} from '../../src/sim/world.ts';
import {roomFromRecord, roomToRecord} from './roomRecord.ts';
import {
  pumpRoom,
  queueCommands,
  recordChat,
  replayFor,
  type Room,
  RoomTable,
  type Seat,
  TICK_MS,
} from './rooms.ts';

const table = new RoomTable();
/** Pump exactly `ticks` ticks, one per call, on the room's own clock. */
function advance(room: Room, ticks: number): void {
  for (let i = 0; i < ticks; i++) {
    pumpRoom(room, room.matchStartMs! + (room.world!.tick + 1) * TICK_MS);
  }
}

let seq = 0;
function order(room: Room, seat: Seat, ...commands: SimCommand[]): void {
  queueCommands(room, seat, ++seq, commands);
}

/** Re-run a parsed replay the way the client's sim worker does: boot from
 * its loadData or config and feed the logged commands at their ticks. No
 * AiSeats anywhere — the log already holds the brains' moves. */
function playBack(replay: ReplayData) {
  const world =
    replay.loadData !== undefined
      ? deserializeWorld(replay.loadData)
      : createWorld(replay.config);
  let cursor = 0;
  while (world.tick < replay.endTick) {
    const executed: PlayerCommand[] = [];
    while (
      cursor < replay.commands.length &&
      replay.commands[cursor]!.tick === world.tick
    ) {
      executed.push(...replay.commands[cursor]!.commands);
      cursor++;
    }
    tickWorld(world, executed);
  }
  return world;
}

/** An order to build next to the seat's headquarters, wherever it fits. */
function buildNearby(world: World, playerId: number): SimCommand {
  const hq = [...world.buildings.values()].find(b => b.owner === playerId)!;
  for (let r = 4; r < 12; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = hq.x + dx;
        const y = hq.y + dy;
        const view = {map: world.map, buildings: world.buildings.values()};
        const problem = placementProblem(
          view,
          playerId,
          BuildingTypeId.woodcutter,
          x,
          y,
        );
        if (problem !== null) continue;
        return {
          kind: CommandKind.build,
          building: BuildingTypeId.woodcutter,
          x,
          y,
          facing: 0,
        };
      }
    }
  }
  throw new Error(`no room to build for seat ${playerId}`);
}

describe('server replay recording', () => {
  /**
   * A restored world starts with every cache empty, and the replay of it
   * never restarts at all: the two agree only while whatever the sim reads
   * from a cache is what a fresh build would give.
   */
  it('replays a four-seat match that built things across a restart', () => {
    const room = table.createRoom('closed', {
      ai: 0,
      seed: 5150,
      difficulty: 'hard',
    });
    for (let i = 0; i < 4; i++) table.addSeat(room, 'human', null);
    table.startMatch(room);
    for (const seat of room.seats) {
      order(room, seat, buildNearby(room.world!, seat.playerId));
      advance(room, 1);
    }
    advance(room, 900);

    const record = JSON.parse(JSON.stringify(roomToRecord(room)!));
    const revived = roomFromRecord(record, Date.now());
    for (const seat of revived.seats) {
      order(revived, seat, buildNearby(revived.world!, seat.playerId));
      advance(revived, 1);
    }
    advance(revived, 1500);

    const built = [...revived.world!.buildings.values()].filter(
      b =>
        b.type === BuildingTypeId.woodcutter && b.state === BuildingState.built,
    );
    expect(built.length).toBeGreaterThanOrEqual(4);

    const expected = serializeWorld(revived.world!);
    Object.assign(revived.world!.outcome, {state: MatchState.over, winner: 0});
    const replay = parseReplay(replayFor(revived, revived.seats[3]!)!)!;
    // Sized by the four seats, and the log says so.
    expect(replay.config.mapSize).toBe(revived.world!.map.play);
    expect(replay.config.myPlayerId).toBe(3);
    expect(serializeWorld(playBack(replay))).toBe(expected);
  }, 120_000);

  it('is withheld while the match is undecided', () => {
    const room = table.createRoom('closed', {
      ai: 1,
      seed: 555,
      size: DEFAULT_MAP_SIZE,
      difficulty: 'normal',
    });
    const seat = table.addSeat(room, 'human', null);
    table.startMatch(room);
    advance(room, 20);
    expect(replayFor(room, seat)).toBeNull();
  });

  it('gives an eliminated human nothing while the others still fight', () => {
    // The information-leak case the gate exists for: the log reconstructs
    // the whole world at every tick, so a replay handed to a beaten player
    // while their rivals play on is a maphack by proxy — their game being
    // over is not the game being over.
    const room = table.createRoom('closed', {
      ai: 0,
      seed: 21,
      size: DEFAULT_MAP_SIZE,
      difficulty: 'normal',
    });
    const winner = table.addSeat(room, 'human', null);
    table.addSeat(room, 'human', null);
    const fallen = table.addSeat(room, 'human', null);
    table.startMatch(room);
    advance(room, 50);
    // Seat 2's castle falls; seats 0 and 1 fight on, so the match is
    // still undecided — victory waits for a single banner.
    room.world!.players[fallen.playerId]!.alive = false;
    advance(room, 10);
    expect(room.world!.outcome.state).toBe(MatchState.playing);
    expect(replayFor(room, fallen)).toBeNull();
    // Decided: now every seat may take its copy home, the fallen included.
    Object.assign(room.world!.outcome, {
      state: MatchState.over,
      winner: winner.playerId,
    });
    expect(replayFor(room, fallen)).not.toBeNull();
    expect(replayFor(room, winner)).not.toBeNull();
  });

  it('records what the table said under the tick it was said on', () => {
    const room = table.createRoom('closed', {
      ai: 0,
      seed: 77,
      size: DEFAULT_MAP_SIZE,
      difficulty: 'normal',
    });
    const host = table.addSeat(room, 'human', null);
    const ally = table.addSeat(room, 'human', null);
    // Said in the lobby: not part of the match, so not in its replay.
    recordChat(room, host.playerId, 'ready?');
    table.startMatch(room);
    advance(room, 30);
    recordChat(room, host.playerId, 'raid on the east road');
    advance(room, 20);
    recordChat(room, ally.playerId, 'sending spears');
    advance(room, 10);
    const endTick = room.world!.tick;
    Object.assign(room.world!.outcome, {
      state: MatchState.over,
      winner: host.playerId,
    });
    const replay = parseReplay(replayFor(room, ally)!)!;
    expect(replay.chat).toEqual([
      {tick: 30, playerId: host.playerId, text: 'raid on the east road'},
      {tick: 50, playerId: ally.playerId, text: 'sending spears'},
    ]);
    expect(replay.endTick).toBe(endTick);
    // The log survives a same-version snapshot, the words with it.
    const restored = roomFromRecord(roomToRecord(room)!, Date.now());
    expect(parseReplay(replayFor(restored, restored.seats[1]!)!)!.chat).toEqual(
      replay.chat,
    );
  });

  it('reproduces the pumped match without re-running the AI', () => {
    const room = table.createRoom('closed', {
      ai: 1,
      seed: 900,
      size: DEFAULT_MAP_SIZE,
      difficulty: 'normal',
    });
    const seat = table.addSeat(room, 'human', null);
    table.startMatch(room);
    // A brain that gives an order now and then, standing in for wave 3's.
    room.ai = new AiSeats(room.world!, player => ({
      playerId: player.id,
      decide: world =>
        world.tick % 90 === 10
          ? [{kind: CommandKind.stopUnits, unitIds: [40]}]
          : [],
    }));

    advance(room, 50);
    order(room, seat, {
      kind: CommandKind.holdPosition,
      unitIds: [4000, 4001],
    });
    advance(room, 100);
    order(room, seat, {
      kind: CommandKind.moveUnits,
      unitIds: [7, 8],
      x: 20,
      y: 20,
      queue: false,
    });
    order(room, seat, {
      kind: CommandKind.build,
      building: BuildingTypeId.woodcutter,
      x: 45,
      y: 45,
      facing: 0,
    });
    advance(room, 250);

    const expected = serializeWorld(room.world!);
    // The gate wants a decided match; the test decides it by fiat. Captured
    // `expected` first — playback cannot know about this mutation.
    Object.assign(room.world!.outcome, {state: MatchState.over, winner: 0});

    const data = replayFor(room, seat)!;
    expect(data).not.toBeNull();
    const replay = parseReplay(data)!;
    expect(replay).not.toBeNull();
    expect(replay.replayVersion).toBe(REPLAY_VERSION);
    expect(replay.config.myPlayerId).toBe(seat.playerId);
    expect(replay.endTick).toBe(room.world!.tick);
    // The AI seat's moves are in the log, not left for playback to invent.
    expect(
      replay.commands.some(e => e.commands.some(c => c.playerId === 1)),
    ).toBe(true);

    expect(serializeWorld(playBack(replay))).toBe(expected);
  });

  it('carries the log across a same-version restore, whole match intact', () => {
    const room = table.createRoom('closed', {
      ai: 1,
      seed: 4141,
      size: DEFAULT_MAP_SIZE,
      difficulty: 'normal',
    });
    const seat = table.addSeat(room, 'human', null);
    table.startMatch(room);
    advance(room, 60);
    order(room, seat, {kind: CommandKind.surrender});
    advance(room, 60);

    // Deploy under the same version: the log rides the snapshot and keeps
    // being written; the brains being rebuilt doesn't matter, since their
    // moves land in the log as they actually happen.
    const record = roomToRecord(room)!;
    const revived = roomFromRecord(
      JSON.parse(JSON.stringify(record)),
      Date.now(),
    );
    expect(revived.replay?.loadData).toBeUndefined();

    const seat2 = revived.seats[0]!;
    advance(revived, 40);
    order(revived, seat2, {
      kind: CommandKind.moveUnits,
      unitIds: [3],
      x: 10,
      y: 12,
      queue: false,
    });
    advance(revived, 100);

    const expected = serializeWorld(revived.world!);
    Object.assign(revived.world!.outcome, {state: MatchState.over, winner: 0});

    const replay = parseReplay(replayFor(revived, seat2)!)!;
    // From the very beginning: pre-restore commands are in the log too.
    expect(replay.loadData).toBeUndefined();
    expect(replay.commands[0]!.tick).toBeLessThan(120);

    expect(serializeWorld(playBack(replay))).toBe(expected);
  });

  it('rebases onto the snapshot when the version changed across the deploy', () => {
    const room = table.createRoom('closed', {
      ai: 1,
      seed: 660,
      size: DEFAULT_MAP_SIZE,
      difficulty: 'normal',
    });
    const seat = table.addSeat(room, 'human', null);
    table.startMatch(room);
    advance(room, 80);
    order(room, seat, {kind: CommandKind.surrender});
    advance(room, 40);

    const record = roomToRecord(room)!;
    // The next process runs a different build: its sim cannot be trusted
    // to re-simulate the old ticks, so the recording restarts from the
    // snapshot world itself.
    const tampered = JSON.parse(JSON.stringify(record)) as typeof record;
    tampered.replay!.replayVersion = REPLAY_VERSION - 1;
    const revived = roomFromRecord(tampered, Date.now());
    expect(revived.replay?.replayVersion).toBe(REPLAY_VERSION);
    expect(revived.replay?.loadData).toBe(record.world);
    expect(revived.replay?.commands).toEqual([]);

    const seat2 = revived.seats[0]!;
    advance(revived, 120);
    const expected = serializeWorld(revived.world!);
    Object.assign(revived.world!.outcome, {state: MatchState.over, winner: 0});

    const replay = parseReplay(replayFor(revived, seat2)!)!;
    expect(replay.loadData).toBe(record.world);
    // A rebased replay opens mid-match, so it carries the seat's own fog
    // from the snapshot — otherwise playback would darken ground the
    // player had scouted long before the deploy.
    expect(replay.explored).toBe(record.seats[seat2.playerId]!.explored);
    expect(serializeWorld(playBack(replay))).toBe(expected);
  });
});
