import {describe, expect, it} from 'vitest';
import {REPLAY_FORMAT, type ReplayData} from '../../src/protocol/replay.ts';
import {REPLAY_VERSION} from '../../src/shared/replayVersion.ts';
import {createMatch} from '../../src/sim/ai/match.ts';
import * as Good from '../../src/sim/ids/goodIdEnum.ts';
import * as PlayerKind from '../../src/sim/ids/playerKindEnum.ts';
import {historySlice} from '../../src/sim/systems/history.ts';
import {getSlice} from '../../src/sim/systems/system.ts';
import {MINUTE} from '../sim/report.ts';
import {playBack, unreadable} from './shelfReport.ts';

const SEED = 5;
const SIZE = 64;
const MINUTES = 12;

/** A computer match, and its log as a replay of it. */
function recorded() {
  const match = createMatch({
    seed: SEED,
    seats: 2,
    mapSize: SIZE,
    home: 'upland',
    omens: ['lean'],
  });
  const commands: ReplayData['commands'] = [];
  while (match.world.tick < MINUTES * MINUTE) {
    const tick = match.world.tick;
    const orders = match.step();
    if (orders.length > 0) commands.push({tick, commands: orders.slice()});
  }
  const replay: ReplayData = {
    format: REPLAY_FORMAT,
    replayVersion: REPLAY_VERSION,
    config: {
      seed: SEED,
      mapSize: SIZE,
      players: [{kind: PlayerKind.ai}, {kind: PlayerKind.ai}],
      home: 'upland',
      omens: ['lean'],
      adminEnabled: false,
    },
    commands,
    endTick: match.world.tick,
  };
  return {match, replay};
}

describe('a recorded match played back', () => {
  const {match, replay} = recorded();
  const samples = getSlice(match.world, historySlice).samples;
  const live = (minute: number) =>
    samples.findLast(s => s.tick <= minute * MINUTE)!;

  it('comes to what the match itself came to', () => {
    const report = playBack(replay, [5, 10]);
    expect(report).toMatchObject({
      home: 'upland',
      omens: ['lean'],
      minutes: MINUTES,
      decided: false,
      winner: null,
    });
    report.seats.forEach((seat, id) => {
      expect(seat.human).toBe(false);
      expect(seat.famines).toBe(match.seats[id]!.famines);
      expect(seat.marks).toEqual(
        [5, 10].map(minute => {
          const s = live(minute).seats[id]!;
          return {
            minute,
            rice: s.stock[Good.rice] ?? 0,
            army: s.army,
            prestige: s.prestige,
          };
        }),
      );
    });
    // The seats did something worth comparing.
    expect(report.seats.some(s => s.marks[1]!.army > 0)).toBe(true);
  });

  it('is not the match without its orders', () => {
    const idle = playBack({...replay, commands: []}, [10]);
    const played = playBack(replay, [10]);
    expect(idle.seats.map(s => s.marks)).not.toEqual(
      played.seats.map(s => s.marks),
    );
  });

  it('reads only a minute the match reached', () => {
    const report = playBack(replay, [MINUTES + 5, 3]);
    expect(report.seats[0]!.marks.map(m => m.minute)).toEqual([3]);
  });

  it('refuses a recording of another build', () => {
    const old = {...replay, replayVersion: REPLAY_VERSION - 1};
    expect(unreadable(old)).toMatch(/replay version/);
    expect(() => playBack(old, [1])).toThrow(/replay version/);
  });
});
