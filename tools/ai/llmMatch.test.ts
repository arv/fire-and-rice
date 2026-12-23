import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {parseReplay, serializeReplay} from '../../src/protocol/replay.ts';
import {computerBrain} from '../../src/sim/ai/brain.ts';
import {takeCensus} from '../../src/sim/ai/census.ts';
import {newMemory} from '../../src/sim/ai/context.ts';
import {createMatch} from '../../src/sim/ai/match.ts';
import {AiSight} from '../../src/sim/ai/sight.ts';
import type {AiBrain} from '../../src/sim/aiSeats.ts';
import {createWorld} from '../../src/sim/create.ts';
import {minutes} from '../../src/sim/defs/time.ts';
import * as B from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as K from '../../src/sim/ids/commandKindEnum.ts';
import * as Difficulty from '../../src/sim/ids/difficultyEnum.ts';
import {serializeWorld} from '../../src/sim/save.ts';
import {tickWorld} from '../../src/sim/tick.ts';
import type {World} from '../../src/sim/world.ts';
import {armingBlock, isTownBeat} from './arming.ts';
import {playerEnv} from './claudeCode.ts';
import {
  openingOrders,
  profileOf,
  readAnswer,
  rulesText,
  type Model,
  type Orders,
} from './general.ts';
import {
  debriefText,
  lessonsText,
  Notebook,
  readLessons,
  type Entry,
} from './lessons.ts';
import {playLlmMatch} from './llmMatch.ts';

/** A model that gives these orders first and then keeps to them. */
class Scripted implements Model {
  readonly reports: string[] = [];
  readonly #orders: Partial<Orders>;

  constructor(orders: Partial<Orders>) {
    this.#orders = orders;
  }

  ask(message: string): Promise<unknown> {
    this.reports.push(message);
    const orders = this.reports.length === 1 ? this.#orders : {};
    return Promise.resolve({assessment: 'a', say: `turn`, orders});
  }
}

const count = (world: World, owner: number, type: number): number =>
  [...world.buildings.values()].filter(
    b => b.owner === owner && b.type === type && !b.dead,
  ).length;

describe('a match between two models', () => {
  it('follows each side’s own orders, and replays to the same world', async () => {
    const fisher = new Scripted({
      build_plan: [
        {building: 'woodcutter', count: 2},
        {building: 'fishery', count: 2},
      ],
    });
    const farmer = new Scripted({
      build_plan: [
        {building: 'woodcutter', count: 2},
        {building: 'ricePaddy', count: 3},
      ],
    });
    const {match, replay, failure} = await playLlmMatch({
      seed: 1,
      mapSize: 80,
      seats: [{model: fisher}, {model: farmer}],
      limitTicks: minutes(6),
      everyTicks: minutes(2),
    });
    expect(failure).toBeUndefined();
    expect(fisher.reports).toHaveLength(3);
    expect(count(match.world, 0, B.fishery)).toBe(2);
    expect(count(match.world, 0, B.ricePaddy)).toBe(0);
    expect(count(match.world, 1, B.fishery)).toBe(0);
    expect(count(match.world, 1, B.ricePaddy)).toBe(3);
    expect(fisher.reports[2]).toMatch(/Built: .*2 fishery/);
    expect(fisher.reports[2]).not.toMatch(/ricePaddy/);

    // As the game does it: through the file, and with no brain at all.
    const file = parseReplay(serializeReplay(replay))!;
    expect(file.chat).toHaveLength(6);
    const world = createWorld(file.config);
    const log = new Map(file.commands.map(e => [e.tick, e.commands]));
    while (world.tick < file.endTick) {
      tickWorld(world, log.get(world.tick) ?? []);
      world.pendingEvents.length = 0;
      world.pendingDeltas.length = 0;
    }
    expect(serializeWorld(world)).toBe(serializeWorld(match.world));
  });

  it('is broken off when a side stops answering', async () => {
    let asked = 0;
    const silent: Model = {
      ask: () => {
        asked++;
        return Promise.reject(new Error('usage limit'));
      },
    };
    const {match, failure} = await playLlmMatch({
      seed: 1,
      mapSize: 80,
      seats: [{model: silent}, {model: new Scripted({})}],
      limitTicks: minutes(6),
      everyTicks: minutes(2),
    });
    expect(failure?.message).toBe('usage limit');
    expect(asked).toBe(2);
    expect(match.world.tick).toBe(0);
  });
});

describe('a general told to attack', () => {
  it('marches, and is told of it', async () => {
    const attacker = new Scripted({
      may_attack: true,
      attack_ratio: 0.5,
      min_force_tower: 2,
      min_force_fort: 3,
      min_force_headquarters: 3,
      home_guard: 0,
    });
    const keeper = new Scripted({may_attack: false});
    await playLlmMatch({
      seed: 1,
      mapSize: 80,
      seats: [{model: attacker}, {model: keeper}],
      limitTicks: minutes(14),
      everyTicks: minutes(2),
    });
    const marched = /attacks ordered: \d+:\d\d attack \w+ of seat 1/;
    expect(attacker.reports.some(r => marched.test(r))).toBe(true);
    expect(keeper.reports.some(r => /\d attack \w+ of/.test(r))).toBe(false);
  });
});

describe('tools', () => {
  it('are named in the rules and where one is missing', async () => {
    const rules = rulesText(0.5);
    expect(rules).toMatch(/- ironSandPit: .*needs a shovel/);
    expect(rules).toMatch(/- forester: .*needs a shovel/);
    expect(rules).not.toMatch(/- tatara: .*needs a/);
    expect(rules).toContain('2 shovel');
    // Both shovels go to foresters, and the pit is left without.
    const digger = new Scripted({
      build_plan: [
        {building: 'woodcutter', count: 2},
        {building: 'forester', count: 2},
        {building: 'fort', count: 1},
        {building: 'ironSandPit', count: 1},
      ],
    });
    await playLlmMatch({
      seed: 1,
      mapSize: 80,
      seats: [{model: digger}, {model: new Scripted({})}],
      limitTicks: minutes(9),
      everyTicks: minutes(2),
    });
    expect(digger.reports.at(-1)).toContain('ironSandPit (no shovel to spare)');
  });
});

describe('a report', () => {
  it('tells of the army limit, the prestige pace and what was seen', async () => {
    const looking = new Scripted({army_max: 10, scout: true});
    const small = new Scripted({army_max: 3});
    const {match, replay} = await playLlmMatch({
      seed: 1,
      mapSize: 64,
      seats: [{model: looking}, {model: small}],
      limitTicks: minutes(16),
      everyTicks: minutes(1),
    });
    const all = looking.reports.join('\n');
    expect(small.reports.join('\n')).toContain(
      '3 of at most 3 soldiers (your army_max), so no more are armed',
    );
    expect(all).toMatch(/1 castles earn 1 a minute, which makes \d+ by/);
    expect(all).toContain('No soldiers of theirs seen in the last 5 minutes');
    expect(all).toMatch(/seen at once in the last 5 minutes: strength [1-9]/);

    // A soldier alone is sent to look, with attacks off; the side that asked
    // for no scout sends none.
    const scoutsOf = (seat: number): number => {
      const from = match.world.starts[seat]!;
      const to = match.world.starts[1 - seat]!;
      return replay.commands
        .flatMap(entry => entry.commands)
        .filter(
          ({playerId, cmd}) =>
            playerId === seat &&
            cmd.kind === K.moveUnits &&
            cmd.unitIds.length === 1 &&
            Math.hypot(cmd.x - to.x, cmd.y - to.y) <
              Math.hypot(cmd.x - from.x, cmd.y - from.y),
        ).length;
    };
    expect(scoutsOf(0)).toBeGreaterThan(0);
    expect(scoutsOf(1)).toBe(0);
    expect(match.seats.every(s => s.attacks === 0)).toBe(true);
  });
});

describe('why a spear lies unused', () => {
  // The officers' own rules are private to the sim, so what is said of them
  // is held to what they do, round by round.
  it.each([
    ['as it opens', {}],
    ['a warrior class to pay', {warrior_policy: 'warrior-class'}],
    ['a small army', {army_max: 4, winter_rice: 0, carriers: 2}],
    ['many hands kept', {army_max: 60, carriers: 25}],
  ] as const)('is told as it is: %s', (_, orders) => {
    const profile = profileOf({...openingOrders(), ...orders});
    const reasons = new Map<string, number>();
    const match = createMatch({
      seed: 1,
      mapSize: 64,
      seats: 2,
      difficulties: [Difficulty.normal, Difficulty.normal],
      brainFor: (player): AiBrain => {
        const hands = computerBrain(player, {profile});
        return {
          playerId: player.id,
          decide: world => {
            if (!isTownBeat(world.tick, player.id)) return hands.decide(world);
            const why = armingBlock({
              world,
              owner: player.id,
              profile,
              sight: new AiSight(world, player.id),
              census: takeCensus(world, player.id),
              memory: newMemory(),
              note: () => {},
            });
            const given = hands.decide(world);
            // A round that settles the policies does nothing else.
            if (given.some(c => c.kind === K.choosePolicy)) return given;
            const armed = given.some(c => c.kind === K.assembleSoldier);
            expect({tick: world.tick, why, armed}).toEqual({
              tick: world.tick,
              why: armed ? undefined : (why ?? 'a reason'),
              armed,
            });
            const kind = why?.split(':')[0] ?? 'armed';
            reasons.set(kind, (reasons.get(kind) ?? 0) + 1);
            return given;
          },
        };
      },
    });
    while (match.world.tick < minutes(14)) match.step();
    expect(reasons.get('armed')).toBeGreaterThan(0);
    expect(reasons.size).toBeGreaterThan(2);
  });
});

describe('the notes a model keeps', () => {
  let dir = '';
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'lessons-'));
  });
  afterEach(() => rmSync(dir, {recursive: true, force: true}));

  const entry = (seed: number): Entry => ({
    playedAt: '2026-12-18T00:00:00.000Z',
    seed,
    mapSize: 80,
    rival: 'haiku',
    result: 'lost',
    ended: '20:00',
    lessons: [`lesson of map ${seed}`],
  });

  it('come back in the next match, the latest ten, apart by model', () => {
    const opus = new Notebook(join(dir, 'lessons'), 'opus');
    expect(lessonsText(opus.read())).toBe('');
    for (let seed = 1; seed <= 12; seed++) opus.add(entry(seed));
    const again = new Notebook(join(dir, 'lessons'), 'opus').read();
    expect(again).toHaveLength(12);
    const text = lessonsText(again);
    expect(text).toContain('Against haiku, map 12 of size 80: lost at 20:00.');
    expect(text).toContain('- lesson of map 3\n');
    expect(text).not.toContain('- lesson of map 2\n');
    expect(new Notebook(join(dir, 'lessons'), 'sonnet').read()).toEqual([]);
  });

  it('are never written over when they cannot be read', () => {
    const notebook = new Notebook(dir, 'opus');
    writeFileSync(notebook.file, '[{"seed": 1},');
    expect(() => notebook.add(entry(1))).toThrow();
    expect(() => notebook.read()).toThrow();
  });

  it('are screened', () => {
    expect(readLessons({lessons: ['  two\nlines ', 3, '', 'b']})).toEqual([
      'two lines',
      'b',
    ]);
    expect(() => readLessons({lessons: []})).toThrow('no lessons');
    expect(() => readLessons(null)).toThrow('no lessons');
  });

  it('are asked for with the truth about both sides', async () => {
    const {match, generals} = await playLlmMatch({
      seed: 1,
      mapSize: 80,
      seats: [
        {model: new Scripted({army_max: 33})},
        {model: new Scripted({army_max: 44})},
      ],
      limitTicks: minutes(3),
      everyTicks: minutes(2),
    });
    const [own, rival] = debriefText(match, 1, generals).split('## Your rival');
    expect(own).toContain('you both lost, at 3:00');
    expect(own).toContain('"army_max":44');
    expect(own).not.toContain('"army_max":33');
    expect(rival).toContain('"army_max":33');
    expect(rival).toMatch(/Timeline: tier 2 \d:\d\d/);
  });
});

describe('readAnswer', () => {
  it('drops what is no order and brings numbers into range', () => {
    const {orders} = readAnswer({
      orders: {
        army_max: 1000,
        attack_ratio: 1.25,
        home_guard: 'all',
        may_attack: true,
        warrior_policy: 'ninjas',
        build_plan: [
          {building: 'castle', count: 1},
          {building: 'smithy', count: 99},
          {building: 'fort', count: 0},
        ],
      },
    });
    expect(orders).toEqual({
      army_max: 80,
      attack_ratio: 1.25,
      may_attack: true,
      build_plan: [{building: 'smithy', count: 16}],
    });
  });

  it('refuses what is no answer', () => {
    expect(() => readAnswer('attack!')).toThrow('no answer');
    expect(() => readAnswer({say: 'attack!'})).toThrow('no orders');
  });
});

describe('profileOf', () => {
  it('sends nobody out until the orders say so', () => {
    const orders = openingOrders();
    expect(profileOf(orders).earliestAttackTick).toBe(Infinity);
    expect(profileOf({...orders, may_attack: true}).earliestAttackTick).toBe(0);
  });
});

describe('an attack called off', () => {
  it('is never called off at the odds it set out with', () => {
    for (const attack_ratio of [0.3, 0.8, 1.5, 5]) {
      for (const retreat_ratio of [0, 0.8, 3]) {
        const p = profileOf({...openingOrders(), attack_ratio, retreat_ratio});
        expect(p.retreatRatio).toBeLessThan(p.attackRatio);
      }
    }
  });
});

describe('playerEnv', () => {
  it('leaves out an API key, and keeps the plan’s own token', () => {
    expect(
      playerEnv({
        PATH: '/bin',
        ANTHROPIC_API_KEY: 'k',
        CLAUDECODE: '1',
        CLAUDE_CODE_OAUTH_TOKEN: 't',
        CLAUDE_CONFIG_DIR: '/c',
      }),
    ).toEqual({
      PATH: '/bin',
      CLAUDE_CODE_OAUTH_TOKEN: 't',
      CLAUDE_CONFIG_DIR: '/c',
    });
  });
});
