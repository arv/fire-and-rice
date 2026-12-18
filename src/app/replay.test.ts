import {describe, expect, it} from 'vitest';
import {REPLAY_VERSION} from '../shared/replayVersion';
import {AiSeats} from '../sim/aiSeats';
import type {SimCommand} from '../sim/commands';
import {createWorld, type WorldConfig} from '../sim/create';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import {hashWorld} from '../sim/hash';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import {deserializeWorld, serializeWorld} from '../sim/save';
import {tickWorld, type PlayerCommand} from '../sim/tick';
import {
  MAX_REPLAY_TICKS,
  parseReplay,
  readReplayVersion,
  serializeReplay,
  REPLAY_FORMAT,
  type ReplayData,
} from './replay';

function sample(): ReplayData {
  return {
    format: REPLAY_FORMAT,
    replayVersion: REPLAY_VERSION,
    savedAt: '2026-08-12T10:00:00.000Z',
    config: {
      seed: 42,
      players: [{kind: PlayerKind.human}, {kind: PlayerKind.ai}],
      myPlayerId: 0,
    },
    commands: [
      {tick: 10, commands: [{playerId: 0, cmd: {kind: CommandKind.surrender}}]},
      {
        tick: 25,
        commands: [
          {
            playerId: 0,
            cmd: {
              kind: CommandKind.build,
              building: BuildingTypeId.woodcutter,
              x: 3,
              y: 4,
              facing: 0,
            },
          },
          // An AI seat's move rides the same log — playback never runs brains.
          {playerId: 1, cmd: {kind: CommandKind.surrender}},
        ],
      },
    ],
    endTick: 500,
  };
}

describe('replay format', () => {
  it('round-trips through serialize/parse', () => {
    const data = sample();
    expect(parseReplay(serializeReplay(data))).toEqual(data);
  });

  it('rejects documents that are not replays', () => {
    expect(parseReplay('not json')).toBeNull();
    expect(parseReplay('{}')).toBeNull();
    expect(parseReplay(JSON.stringify({format: 'serf-save-v2'}))).toBeNull();
    expect(parseReplay(JSON.stringify({format: 'serf-replay-v1'}))).toBeNull(); // old format string
    expect(parseReplay(JSON.stringify({format: REPLAY_FORMAT}))).toBeNull();
    const unversioned = {...sample(), replayVersion: undefined};
    expect(parseReplay(JSON.stringify(unversioned))).toBeNull();
    expect(
      parseReplay(
        JSON.stringify({
          format: REPLAY_FORMAT,
          replayVersion: 1,
          config: {seed: 1},
          endTick: 5,
        }),
      ),
    ).toBeNull(); // players missing
  });

  it('keeps only an offered time limit', () => {
    const limited = (deadlineMinutes: unknown) =>
      parseReplay(
        JSON.stringify({
          ...sample(),
          config: {...sample().config, deadlineMinutes},
        }),
      )!.config.deadlineMinutes;
    expect(limited(45)).toBe(45);
    for (const odd of [7, 0.5, 1e13, -45, '45']) {
      expect(limited(odd)).toBeUndefined();
    }
  });

  it('refuses a recording that claims to run for ever', () => {
    // endTick is where playback stops, and it is a number in a file that
    // may have been written by anyone: since the shelf takes uploads from
    // strangers, a ten-line replay claiming the end of time is a row that
    // looks ordinary and then never stops playing. Refused at the same
    // gate as any other malformed field, so it is refused for the upload
    // and for the hand-edited local file alike.
    const forever = {...sample(), endTick: Number.MAX_SAFE_INTEGER};
    expect(parseReplay(JSON.stringify(forever))).toBeNull();
    expect(
      parseReplay(JSON.stringify({...sample(), endTick: MAX_REPLAY_TICKS + 1})),
    ).toBeNull();
    // And the horizon itself still parses: the screen is a ceiling, not an
    // off-by-one that clips the longest honest match.
    expect(
      parseReplay(JSON.stringify({...sample(), endTick: MAX_REPLAY_TICKS}))
        ?.endTick,
    ).toBe(MAX_REPLAY_TICKS);
  });

  it('puts that horizon a day of sim time out', () => {
    // Stated in hours rather than ticks, so a change to the tick rate
    // moves the constant rather than the rule.
    expect(MAX_REPLAY_TICKS / TICKS_PER_SECOND / 3600).toBe(24);
  });

  it('screens garbled commands and keeps the rest', () => {
    const data = sample();
    const doc = JSON.parse(serializeReplay(data)) as {
      commands: {tick: number; commands: unknown[]}[];
    };
    doc.commands[0]!.commands.push(
      {
        playerId: 0,
        cmd: {kind: CommandKind.build, building: 'bogus', x: 1, y: 1},
      },
      {playerId: 'zero', cmd: {kind: CommandKind.surrender}},
      'garbage',
    );
    const parsed = parseReplay(JSON.stringify(doc));
    expect(parsed).not.toBeNull();
    expect(parsed!.commands[0]!.commands).toEqual([
      {playerId: 0, cmd: {kind: CommandKind.surrender}},
    ]);
  });

  it('restates ascending tick order on the log', () => {
    const data = sample();
    data.commands.reverse();
    const parsed = parseReplay(serializeReplay(data))!;
    expect(parsed.commands.map(e => e.tick)).toEqual([10, 25]);
  });

  it('carries the fog memory a save-resumed replay needs', () => {
    const data: ReplayData = {
      ...sample(),
      loadData: 'world-string',
      explored: 'AQID', // opaque here; the fog unpacks it at playback
    };
    const parsed = parseReplay(serializeReplay(data))!;
    expect(parsed.loadData).toBe('world-string');
    expect(parsed.explored).toBe('AQID');
    // A garbled grid must not cost the file its world — it is dropped, and
    // playback simply re-accumulates fog from the resumed tick.
    const bad = parseReplay(JSON.stringify({...data, explored: 42}))!;
    expect(bad).not.toBeNull();
    expect(bad.explored).toBeUndefined();
    expect(bad.loadData).toBe('world-string');
  });

  it('carries what the table said, screened like a line off the wire', () => {
    const data: ReplayData = {
      ...sample(),
      chat: [
        {tick: 30, playerId: 1, text: 'gg'},
        {tick: 12, playerId: 0, text: 'raid on the east road'},
      ],
    };
    const parsed = parseReplay(serializeReplay(data))!;
    // Ascending by tick, like the commands — playback walks it with a cursor.
    expect(parsed.chat).toEqual([
      {tick: 12, playerId: 0, text: 'raid on the east road'},
      {tick: 30, playerId: 1, text: 'gg'},
    ]);
    // A garbled line is dropped, never the file; the words that survive
    // pass the same sanitizer the relay gives a line off the wire.
    const doc = JSON.parse(serializeReplay(data)) as {chat: unknown[]};
    doc.chat.push(
      {tick: 40, playerId: 0, text: '  two\nlines  '},
      {tick: -1, playerId: 0, text: 'bad tick'},
      {tick: 41, playerId: 'zero', text: 'bad seat'},
      {tick: 41, playerId: 2, text: 'no such seat'},
      {tick: 41, playerId: -1, text: 'no such seat either'},
      {tick: 42, playerId: 0, text: '   '},
      'garbage',
    );
    const screened = parseReplay(JSON.stringify(doc))!;
    expect(screened.chat!.map(c => c.text)).toEqual([
      'raid on the east road',
      'gg',
      'two lines',
    ]);
    // Nothing said, nothing written: the field stays absent, as it is in
    // every file from before there was chat to record.
    expect(parseReplay(serializeReplay(sample()))!.chat).toBeUndefined();
    expect(
      parseReplay(JSON.stringify({...sample(), chat: 'not a list'}))!.chat,
    ).toBeUndefined();
  });

  it('exposes the version stamp from the file head alone', () => {
    const raw = serializeReplay(sample());
    expect(readReplayVersion(raw)).toBe(REPLAY_VERSION);
    expect(readReplayVersion('{}')).toBeUndefined();
  });
});

const CONFIG: WorldConfig = {
  seed: 77,
  players: [{kind: PlayerKind.human}, {kind: PlayerKind.ai}],
};

function playerScript(tick: number): SimCommand[] {
  if (tick === 50) {
    return [
      {
        kind: CommandKind.build,
        building: BuildingTypeId.woodcutter,
        x: 45,
        y: 45,
        facing: 0,
      },
    ];
  }
  if (tick === 120)
    return [
      {
        kind: CommandKind.moveUnits,
        unitIds: [7, 8],
        x: 50,
        y: 50,
        queue: false,
      },
    ];
  if (tick === 121)
    return [
      {kind: CommandKind.moveUnits, unitIds: [7], x: 60, y: 42, queue: false},
    ];
  return [];
}

describe('replay determinism', () => {
  it('the recorded log reproduces the live match without ever running the AI', () => {
    // Live: the worker's loop — brains decide beside the world, and the
    // log captures everything each tick executed, their moves included.
    const live = createWorld(CONFIG);
    // A brain that gives an order now and then, standing in for wave 3's.
    const liveAi = new AiSeats(live, player => ({
      playerId: player.id,
      decide: world =>
        world.tick % 400 === 100
          ? [{kind: CommandKind.stopUnits, unitIds: [40]}]
          : [],
    }));
    const log: ReplayData['commands'] = [];
    for (let t = 0; t < 600; t++) {
      const executed: PlayerCommand[] = playerScript(live.tick).map(cmd => ({
        playerId: 0,
        cmd,
      }));
      executed.push(...liveAi.decide(live));
      if (executed.length > 0)
        log.push({tick: live.tick, commands: executed.slice()});
      tickWorld(live, executed);
    }
    expect(log.length).toBeGreaterThan(3);

    // Playback through the wire format: same config, logged commands at
    // their ticks, and no AiSeats anywhere.
    const parsed = parseReplay(
      serializeReplay({
        format: REPLAY_FORMAT,
        replayVersion: REPLAY_VERSION,
        config: CONFIG,
        commands: log,
        endTick: 600,
      }),
    )!;
    const replayed = createWorld(parsed.config);
    let cursor = 0;
    for (let t = 0; t < 600; t++) {
      const executed: PlayerCommand[] = [];
      while (
        cursor < parsed.commands.length &&
        parsed.commands[cursor]!.tick === replayed.tick
      ) {
        executed.push(...parsed.commands[cursor]!.commands);
        cursor++;
      }
      tickWorld(replayed, executed);
    }

    expect(hashWorld(replayed)).toBe(hashWorld(live));
  });

  it('reproduces a match resumed from a save', () => {
    const live = createWorld(CONFIG);
    for (let t = 0; t < 120; t++) tickWorld(live, []);
    // The save the second sitting boots from, and records its log against.
    const loadData = serializeWorld(live);
    const resumed = deserializeWorld(loadData);
    const log: ReplayData['commands'] = [];
    for (let t = 0; t < 400; t++) {
      const executed: PlayerCommand[] = playerScript(resumed.tick).map(cmd => ({
        playerId: 0,
        cmd,
      }));
      if (executed.length > 0) {
        log.push({tick: resumed.tick, commands: executed.slice()});
      }
      tickWorld(resumed, executed);
    }
    expect(log.length).toBeGreaterThan(0);

    const parsed = parseReplay(
      serializeReplay({
        format: REPLAY_FORMAT,
        replayVersion: REPLAY_VERSION,
        config: CONFIG,
        loadData,
        commands: log,
        endTick: resumed.tick,
      }),
    )!;
    const replayed = deserializeWorld(parsed.loadData!);
    let cursor = 0;
    while (replayed.tick < parsed.endTick) {
      const entry = parsed.commands[cursor];
      const due = entry?.tick === replayed.tick;
      if (due) cursor++;
      tickWorld(replayed, due ? [...entry.commands] : []);
    }
    expect(hashWorld(replayed)).toBe(hashWorld(resumed));
  });
});
