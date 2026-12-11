/**
 * The story's chapters (defs/crow.ts): each opens as it says, is not won by
 * standing still, and can be won with the rules as they are by a stand-in
 * that gives only orders a player could (ai/storyPlayer.ts). The rules the
 * story brought with it are tried here too: a script's arrivals and levy,
 * raids for rice by a band with no town, and a band that marches on the
 * nearest of its prey.
 * `node tools/campaign/story.ts --play` shows the same runs with their times.
 */
import {describe, expect, it} from 'vitest';
import {standIn} from './ai/storyPlayer.ts';
import {AiSeats} from './aiSeats.ts';
import {createWorldAsync} from './create.ts';
import {checkInvariants} from './debug/invariants.ts';
import {buildingDef} from './defs/buildings.ts';
import {goodCount} from './defs/goods.ts';
import {
  campaignMissions,
  chapterOf,
  MISSION_DEFS,
  nextMissionId,
  parseMissionId,
  type MissionDef,
} from './defs/missions.ts';
import {minutes, seconds} from './defs/time.ts';
import {unitDef} from './defs/units.ts';
import * as Status from './ids/buildingStatusEnum.ts';
import * as B from './ids/buildingTypeIdEnum.ts';
import * as K from './ids/commandKindEnum.ts';
import * as Event from './ids/eventKindEnum.ts';
import * as Good from './ids/goodIdEnum.ts';
import * as Match from './ids/matchStateEnum.ts';
import {NO_ID} from './ids/types.ts';
import * as U from './ids/unitTypeIdEnum.ts';
import {parseMapData} from './mapFile.ts';
import {muster} from './muster.ts';
import {progressOf} from './systems/objectives.ts';
import {atPeace, mayStrike} from './systems/peace.ts';
import {run} from './testUtils.ts';
import {tickWorld, type PlayerCommand} from './tick.ts';
import {
  isDead,
  isLaden,
  killUnit,
  type Building,
  type Unit,
  type World,
} from './world.ts';

/** Whole chapters: some seconds each, more on a busy machine. */
const LONG = 300_000;

const CHAPTERS = campaignMissions('crow');

function boot(def: MissionDef): Promise<World> {
  return createWorldAsync({
    seed: def.seed,
    players: def.players.map(p => ({...p})),
    mission: MISSION_DEFS.indexOf(def),
    ...(def.conquestOnly ? {conquestOnly: true} : {}),
    adminEnabled: false,
  });
}

const chapter = (key: string): MissionDef =>
  MISSION_DEFS[parseMissionId(key)!]!;

/** A chapter played to its end, or to `limit` ticks past its opening. */
async function play(
  def: MissionDef,
  limit: number,
  played: boolean,
): Promise<{world: World; said: number[]}> {
  const world = await boot(def);
  const rivals = new AiSeats(world);
  const me = played ? standIn(def.key, world) : null;
  const said: number[] = [];
  const until = world.tick + limit;
  while (world.outcome.state !== Match.over && world.tick < until) {
    const commands: PlayerCommand[] = rivals.decide(world);
    for (const cmd of me?.(world) ?? []) commands.push({playerId: 0, cmd});
    tickWorld(world, commands);
    for (const e of world.pendingEvents) {
      if (e.kind === Event.story) said.push(e.line);
    }
    world.pendingEvents.length = 0;
    world.pendingDeltas.length = 0;
  }
  return {world, said};
}

const soldiersOf = (world: World, seat: number): number =>
  [...world.units.values()].filter(
    u => u.owner === seat && !isDead(u) && unitDef(u.kind).soldier,
  ).length;

const granaryOf = (world: World, seat: number): Building =>
  [...world.buildings.values()].find(
    b => b.owner === seat && b.type === B.granary,
  )!;

describe('the story', () => {
  it('is five chapters after the lessons, each following the last', () => {
    expect(CHAPTERS.map(c => c.def.key)).toEqual([
      'crow-raid',
      'crow-hollow',
      'crow-pass',
      'crow-hinoki',
      'crow-harvest',
    ]);
    CHAPTERS.forEach(({id}, at) => {
      expect(chapterOf(id)).toEqual({chapter: at + 1, of: 5});
      expect(nextMissionId(id)).toBe(CHAPTERS[at + 1]?.id);
    });
    // The last lesson does not run on into the story.
    expect(nextMissionId(CHAPTERS[0]!.id - 1)).toBeUndefined();
  });

  it('says only lines its script has a place for, each once', () => {
    for (const {def} of CHAPTERS) {
      const lines = (def.script ?? []).flatMap(s => [
        ...(s.line === undefined ? [] : [s.line]),
        ...(s.levy?.lineElse === undefined ? [] : [s.levy.lineElse]),
      ]);
      expect(new Set(lines).size, def.key).toBe(lines.length);
      expect(
        [...lines].sort((a, z) => a - z),
        def.key,
      ).toEqual(lines.map((_, i) => i));
    }
  });
});

describe.each(CHAPTERS.map(c => [c.def.key, c.def] as const))(
  'chapter %s',
  (_, def) => {
    it('has a map with a start for each seat it gives ground', async () => {
      const map = parseMapData(await def.loadMap());
      for (const at of def.starts ?? def.players.map((_, i) => i)) {
        expect(map.starts[at], def.key).toBeDefined();
      }
    });

    it('opens manned, with every door in reach, and is not won idle', async () => {
      const world = await boot(def);
      const opened = world.tick;
      expect(opened).toBe(def.startTick ?? 0);
      const rivals = new AiSeats(world);
      while (world.tick < opened + seconds(100)) {
        tickWorld(world, rivals.decide(world));
      }
      expect(checkInvariants(world).violations).toEqual([]);
      const idle = [...world.buildings.values()].filter(
        b =>
          b.status === Status.unreachable ||
          (buildingDef(b.type).workers > 0 &&
            b.workerId === NO_ID &&
            !b.paused),
      );
      expect(idle.map(b => buildingDef(b.type).key)).toEqual([]);
      expect(world.outcome.state).toBe(Match.playing);
      expect(world.objectivesDone).not.toContain(true);
    });
  },
);

describe.each([
  ['crow-raid', 8],
  ['crow-hollow', 11],
  ['crow-pass', 7],
  ['crow-hinoki', 10],
  ['crow-harvest', 14],
] as const)('chapter %s', (key, within) => {
  it(
    'can be won with the rules as they are',
    async () => {
      const def = chapter(key);
      const {world} = await play(def, minutes(within), true);
      expect(world.objectivesDone).toEqual(def.objectives.map(() => true));
      expect(world.outcome).toMatchObject({state: Match.over, winner: 0});
      expect(checkInvariants(world).violations).toEqual([]);
    },
    LONG,
  );
});

describe.each([
  ['crow-hollow', 11],
  ['crow-pass', 7],
  ['crow-hinoki', 10],
] as const)('chapter %s', (key, within) => {
  it(
    'is lost by a player who does nothing',
    async () => {
      const {world} = await play(chapter(key), minutes(within), false);
      // Lost by its own rule, or to whoever came for the town.
      expect(world.outcome.state).toBe(Match.over);
      expect(world.outcome.winner).not.toBe(0);
    },
    LONG,
  );
});

describe('a script', () => {
  it('brings its people at their tick, and tells its lines', async () => {
    const {world, said} = await play(chapter('crow-pass'), seconds(45), false);
    expect(said).toEqual([0, 1]);
    expect(soldiersOf(world, 1)).toBe(7);
  });

  it('takes the levy from a store that has it, and nobody comes', async () => {
    const def = chapter('crow-hollow');
    const levy = def.script!.find(s => s.levy)!;
    const world = await boot(def);
    const hq = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === B.headquarters,
    )!;
    hq.paused = true;
    hq.stock[Good.rice] = 25;
    world.tick = levy.at - 1;
    tickWorld(world, []);
    tickWorld(world, []);
    expect(goodCount(hq.stock, Good.rice)).toBe(5);
    expect(soldiersOf(world, 1)).toBe(0);
    expect(world.pendingEvents).toContainEqual({
      kind: Event.story,
      playerId: 0,
      line: levy.line,
    });
  });

  it('sends the collectors where the levy cannot be paid', async () => {
    const def = chapter('crow-hollow');
    const levy = def.script!.find(s => s.levy)!;
    const world = await boot(def);
    const hq = [...world.buildings.values()].find(
      b => b.owner === 0 && b.type === B.headquarters,
    )!;
    hq.paused = true;
    hq.stock[Good.rice] = 19;
    world.tick = levy.at - 1;
    tickWorld(world, []);
    tickWorld(world, []);
    expect(goodCount(hq.stock, Good.rice)).toBe(19);
    expect(soldiersOf(world, 1)).toBe(9);
    expect(world.pendingEvents).toContainEqual({
      kind: Event.story,
      playerId: 0,
      line: levy.levy!.lineElse,
    });
  });
});

describe('a raid for rice', () => {
  it(
    'brings a band with no town its rice home to the hideout',
    async () => {
      const def = chapter('crow-raid');
      const world = await boot(def);
      const granary = granaryOf(world, 1);
      const cache = granaryOf(world, 0);
      const had = goodCount(granary.stock, Good.rice);
      const men = muster(world, U.ashigaru, 0, granary.x - 1, granary.y, 4);
      // The watch is out of it: this is about the rice.
      for (const u of world.units.values()) {
        if (u.owner === 1 && unitDef(u.kind).soldier) killUnit(world, u);
      }
      tickWorld(world, []);
      tickWorld(world, [
        {
          playerId: 0,
          cmd: {
            kind: K.plunder,
            unitIds: men.map(u => u.id),
            buildingId: granary.id,
          },
        },
      ]);
      const until = world.tick + minutes(2);
      while (world.tick < until && men.some(u => u.order !== 0 || isLaden(u))) {
        run(world, seconds(1));
      }
      // Two bags a man, off the granary's floor and onto the store's.
      expect(goodCount(cache.stock, Good.rice)).toBe(2 * men.length);
      expect(goodCount(granary.stock, Good.rice)).toBeLessThanOrEqual(
        had - 2 * men.length,
      );
      expect(progressOf(world, def.objectives[0]!.goal).have).toBe(
        2 * men.length,
      );
      expect(checkInvariants(world).violations).toEqual([]);
    },
    LONG,
  );

  it(
    'loses the last chapter to a band left alone, and burns nothing',
    async () => {
      const def = chapter('crow-harvest');
      const {world} = await play(def, minutes(24), false);
      expect(world.outcome).toMatchObject({state: Match.over, winner: NO_ID});
      // By the rule, not by fire: the town stands, and the rice is in the
      // band's store.
      expect(world.players[0]!.alive).toBe(true);
      expect(
        [...world.buildings.values()].some(
          b => b.owner === 0 && b.type === B.headquarters && !b.dead,
        ),
      ).toBe(true);
      expect(
        goodCount(granaryOf(world, 2).stock, Good.rice),
      ).toBeGreaterThanOrEqual(60);
    },
    LONG,
  );

  it(
    'comes down the east road at harvest for the Crow’s rice, and is counted',
    async () => {
      const def = chapter('crow-hinoki');
      const world = await boot(def);
      const home = world.starts[0]!;
      const hq = [...world.buildings.values()].find(
        b => b.owner === 0 && b.type === B.headquarters,
      )!;
      const store = granaryOf(world, 3);
      // The home guard is out of it: this is about the rice.
      for (const u of world.units.values()) {
        if (u.owner === 0 && unitDef(u.kind).soldier) killUnit(world, u);
      }
      muster(world, U.ashigaru, 3, home.x + 2, home.y + 7, 3);
      const rivals = new AiSeats(world);
      const until = world.tick + minutes(4);
      while (world.tick < until && goodCount(store.stock, Good.rice) < 6) {
        tickWorld(world, rivals.decide(world));
        world.pendingEvents.length = 0;
        world.pendingDeltas.length = 0;
      }
      // Two bags a man, home to the hills, and the town not touched.
      expect(goodCount(store.stock, Good.rice)).toBe(6);
      expect(hq.hp).toBe(hq.maxHp);
      expect(world.outcome.state).not.toBe(Match.over);
      // The raiders and the band's spears are one band.
      expect(atPeace(world, 2, 3)).toBe(true);
      const {rule} = def.fails!.find(f => f.rule.kind === 'seatStores')!;
      if (rule.kind !== 'seatStores') throw new Error('not the store rule');
      expect(rule.seat).toBe(3);
      store.stock[Good.rice] = rule.count;
      tickWorld(world, []);
      expect(world.outcome).toMatchObject({state: Match.over, winner: NO_ID});
    },
    LONG,
  );

  it('can be turned on the band’s own store', async () => {
    const world = await boot(chapter('crow-harvest'));
    const store = granaryOf(world, 2);
    store.stock[Good.rice] = 10;
    // The camp's guard is out of it: this is about the rice.
    for (const u of world.units.values()) {
      if (u.owner === 1 && unitDef(u.kind).soldier) killUnit(world, u);
    }
    const men = muster(world, U.ashigaru, 0, store.x - 1, store.y, 2);
    tickWorld(world, []);
    tickWorld(world, [
      {
        playerId: 0,
        cmd: {
          kind: K.plunder,
          unitIds: men.map(u => u.id),
          buildingId: store.id,
        },
      },
    ]);
    run(world, seconds(15));
    expect(men.every(isLaden)).toBe(true);
    expect(goodCount(store.stock, Good.rice)).toBe(10 - 2 * men.length);
  });

  it('spares whoever cannot fight, where a mission has it', async () => {
    const raid = await boot(chapter('crow-raid'));
    const pass = await boot(chapter('crow-pass'));
    const villager = (world: World, seat: number) =>
      [...world.units.values()].find(
        u => u.owner === seat && u.kind === U.settler,
      )!;
    expect(mayStrike(raid, 0, villager(raid, 1))).toBe(false);
    expect(mayStrike(pass, 1, villager(pass, 0))).toBe(true);
  });
});

describe('a band of hunters', () => {
  it('marches each man on the nearest of its prey', async () => {
    const def = chapter('crow-hinoki');
    const world = await boot(def);
    const [home, hinoki] = [world.starts[0]!, world.starts[1]!];
    // The two roads its raids come by: the first two arrivals of the script.
    const [west, east] = def
      .script!.flatMap(s => (s.arrive ? [s.arrive] : []))
      .slice(0, 2)
      .map(road =>
        muster(world, U.ashigaru, 2, home.x + road.dx, home.y + road.dy, 2),
      );
    const apart = (u: Unit, to: {x: number; y: number}): number =>
      Math.hypot(u.x - to.x, u.y - to.y);
    const from = [...west!, ...east!].map(u => ({
      hinoki: apart(u, hinoki),
      home: apart(u, home),
    }));
    const rivals = new AiSeats(world);
    for (let i = 0; i < seconds(20); i++) {
      tickWorld(world, rivals.decide(world));
    }
    [...west!, ...east!].forEach((u, i) => {
      const toHinoki = from[i]!.hinoki - apart(u, hinoki);
      const toHome = from[i]!.home - apart(u, home);
      if (i < 2) expect(toHinoki).toBeGreaterThan(Math.max(5, toHome));
      else expect(toHome).toBeGreaterThan(Math.max(5, toHinoki));
    });
  });
});
