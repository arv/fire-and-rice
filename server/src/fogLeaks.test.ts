/**
 * Non-interference, for every order a seat can give: what a seat is sent
 * must not depend on anything its fog hides, however it names it.
 *
 * The test is differential. Two identical matches run; in one the seat
 * orders something at a hidden rival unit or building (by id, or by its
 * tile), in the other at what is not there. Every byte the seat is sent
 * afterwards — hot frames, structural frames with their events, notices,
 * statistics — must be the same in both. A refusal that reads differently
 * from "nothing is there", an order that homes in on what it should not
 * know, an event that fires for it: each shows as a difference.
 *
 * Every command kind must be classified in CASES (a TypeScript error until
 * it is, and a runtime check), so a new order cannot ship unexamined.
 */
import {describe, expect, it} from 'vitest';
import type {WebSocket} from 'ws';
import type {BuildingSnap, PlayerSnap} from '../../src/protocol/messages.ts';
import {
  snapBuilding,
  snapBuildings,
  snapPlayers,
} from '../../src/protocol/snapshot.ts';
import {decodeState} from '../../src/protocol/state.ts';
import {DEFAULT_MAP_SIZE, tileIdx} from '../../src/shared/grid.ts';
import type {SimCommand} from '../../src/sim/commands.ts';
import * as Ability from '../../src/sim/ids/abilityIdEnum.ts';
import * as Admin from '../../src/sim/ids/adminActionEnum.ts';
import * as BuildingTypeId from '../../src/sim/ids/buildingTypeIdEnum.ts';
import * as K from '../../src/sim/ids/commandKindEnum.ts';
import * as GoodId from '../../src/sim/ids/goodIdEnum.ts';
import type {CommandKind} from '../../src/sim/ids/types.ts';
import * as UnitTypeId from '../../src/sim/ids/unitTypeIdEnum.ts';
import * as Upgrade from '../../src/sim/ids/upgradeIdEnum.ts';
import {buyersSlice, priceRiseSlice} from '../../src/sim/systems/market.ts';
import {forgePlan} from '../../src/sim/systems/smithing.ts';
import {getSlice} from '../../src/sim/systems/system.ts';
import {placeBuilding, spawnUnit, type Building} from '../../src/sim/world.ts';
import {
  pumpRoom,
  queueCommands,
  type Room,
  RoomTable,
  type Seat,
  TICK_MS,
} from './rooms.ts';
import {recomputeVision, sendInit} from './sync.ts';

const table = new RoomTable();
/** Kinds known to leak, and so expected to fail until fixed (each fix
 * removes its entry). */
const KNOWN_LEAKS = new Set<string>();

/** An id no unit or building has. */
const NOTHING = 999_999;
/** Ticks watched after the order: long enough for several structural
 * frames, short enough that a squad has not walked into sight of anything. */
const WATCH_TICKS = 40;

interface World1 {
  room: Room;
  seat: Seat;
  frames: Uint8Array[];
  soldier: number;
  home: Building;
  keep: Building;
}

/** A match with one human, an ashigaru of theirs by their headquarters, and
 * the rival's headquarters out of sight. */
function match(): World1 {
  const room = table.createRoom('closed', {
    ai: 1,
    seed: 7,
    size: DEFAULT_MAP_SIZE,
    difficulty: 'normal',
  });
  const frames: Uint8Array[] = [];
  const ws = {
    bufferedAmount: 0,
    send: (f: Uint8Array) => frames.push(f.slice()),
    terminate: () => {},
  } as unknown as WebSocket;
  const seat = table.addSeat(room, 'human', ws);
  table.startMatch(room);
  const world = room.world!;
  const home = [...world.buildings.values()].find(b => b.owner === 0)!;
  const keep = [...world.buildings.values()].find(
    b => b.owner !== 0 && b.type === BuildingTypeId.headquarters,
  )!;
  const soldier = spawnUnit(
    world,
    UnitTypeId.ashigaru,
    0,
    home.x - 1.5,
    home.y + 0.5,
  );
  return {room, seat, frames, soldier: soldier.id, home, keep};
}

/** What one order is aimed at. */
interface Aim {
  /** The id of a unit or building (NOTHING in the control run). */
  id: number;
  x: number;
  y: number;
}

/** Which orders a case answers: those that name something by id, and those
 * that name a tile. An order that names neither is `none`. */
interface Case {
  none?: true;
  id?: (c: World1, aim: Aim) => SimCommand[];
  tile?: (c: World1, aim: Aim) => SimCommand[];
}

/** A tile of the seat's own, for orders that must name some place. */
const here = (c: World1) => ({x: c.home.x, y: c.home.y + 3});

/** A finished woodcutter of the seat's by its headquarters. */
function ownWoodcutter(c: World1): number {
  const world = c.room.world!;
  return placeBuilding(
    world,
    BuildingTypeId.woodcutter,
    0,
    c.home.x - 3,
    c.home.y,
    {built: true},
  ).id;
}

/**
 * One entry per command kind. `satisfies` is what makes a new kind a
 * compile error until somebody decides how it can name what the seat does
 * not see.
 */
const CASES = {
  [K.moveUnits]: {
    id: (c, a) => [
      {kind: K.moveUnits, unitIds: [a.id], ...here(c), queue: false},
    ],
    tile: (c, a) => [
      {kind: K.moveUnits, unitIds: [c.soldier], x: a.x, y: a.y, queue: false},
    ],
  },
  [K.attackMove]: {
    id: (c, a) => [
      {
        kind: K.attackMove,
        unitIds: [a.id],
        ...here(c),
        queue: false,
        half: false,
      },
    ],
    tile: (c, a) => [
      {
        kind: K.attackMove,
        unitIds: [c.soldier],
        x: a.x,
        y: a.y,
        queue: false,
        half: false,
      },
    ],
  },
  [K.attackTarget]: {
    id: (c, a) => [
      {kind: K.attackTarget, unitIds: [c.soldier], targetId: a.id},
    ],
  },
  [K.patrol]: {
    id: (c, a) => [{kind: K.patrol, unitIds: [a.id], ...here(c), queue: false}],
    tile: (c, a) => [
      {kind: K.patrol, unitIds: [c.soldier], x: a.x, y: a.y, queue: false},
    ],
  },
  [K.holdPosition]: {
    id: (_c, a) => [{kind: K.holdPosition, unitIds: [a.id]}],
  },
  [K.stopUnits]: {
    id: (_c, a) => [{kind: K.stopUnits, unitIds: [a.id]}],
  },
  [K.useAbility]: {
    id: (c, a) => [
      {
        kind: K.useAbility,
        unitIds: [a.id],
        ability: Ability.volley,
        ...here(c),
      },
    ],
    tile: (c, a) => [
      {
        kind: K.useAbility,
        unitIds: [c.soldier],
        ability: Ability.volley,
        x: a.x,
        y: a.y,
      },
    ],
  },
  [K.garrison]: {
    id: (c, a) => [
      {kind: K.garrison, unitIds: [c.soldier], buildingId: a.id},
      {kind: K.garrison, unitIds: [a.id], buildingId: c.home.id},
    ],
  },
  [K.plunder]: {
    id: (c, a) => [{kind: K.plunder, unitIds: [c.soldier], buildingId: a.id}],
  },
  [K.ungarrison]: {
    id: (_c, a) => [{kind: K.ungarrison, buildingId: a.id, count: 1}],
  },
  [K.build]: {
    tile: (_c, a) => [
      {
        kind: K.build,
        building: BuildingTypeId.woodcutter,
        x: a.x,
        y: a.y,
        facing: 0,
      },
    ],
  },
  [K.demolish]: {
    id: (_c, a) => [{kind: K.demolish, buildingId: a.id}],
  },
  [K.setWorkArea]: {
    id: (c, a) => [{kind: K.setWorkArea, buildingId: a.id, ...here(c)}],
    // The answer to a spot may turn only on how far it is, never on what
    // stands there.
    tile: (c, a) => [
      {kind: K.setWorkArea, buildingId: ownWoodcutter(c), x: a.x, y: a.y},
    ],
  },
  [K.setQuarryMix]: {
    id: (_c, a) => [
      {kind: K.setQuarryMix, buildingId: a.id, stone: 1, sulfur: 3},
    ],
  },
  [K.setPaused]: {
    id: (_c, a) => [{kind: K.setPaused, buildingId: a.id, paused: true}],
  },
  [K.setSitePriority]: {
    id: (_c, a) => [
      {kind: K.setSitePriority, buildingId: a.id, priority: true},
    ],
  },
  [K.upgrade]: {
    id: (_c, a) => [
      {kind: K.upgrade, buildingId: a.id, upgrade: Upgrade.irrigationWeir},
    ],
  },
  [K.setDistribution]: {none: true},
  [K.setSmithyPriorities]: {none: true},
  [K.assembleSoldier]: {
    id: (_c, a) => [
      {kind: K.assembleSoldier, buildingId: a.id, unit: UnitTypeId.ashigaru},
    ],
  },
  [K.cancelSoldier]: {
    id: (_c, a) => [
      {kind: K.cancelSoldier, buildingId: a.id, unit: UnitTypeId.ashigaru},
    ],
  },
  [K.setKeepGarrisons]: {
    id: (_c, a) => [{kind: K.setKeepGarrisons, buildingId: a.id, on: true}],
  },
  [K.setMarketSales]: {
    id: (_c, a) => [
      {kind: K.setMarketSales, buildingId: a.id, goods: [GoodId.rice]},
    ],
  },
  [K.setMarketBuys]: {
    id: (_c, a) => [
      {
        kind: K.setMarketBuys,
        buildingId: a.id,
        orders: [{good: GoodId.log, target: 2}],
      },
    ],
  },
  [K.choosePolicy]: {none: true},
  // A seat is named by its number, which every table knows.
  [K.answerSubmission]: {none: true},
  [K.surrender]: {none: true},
  // Names nothing: every building of the seat's own.
  [K.ungarrisonAll]: {none: true},
  [K.admin]: {
    // Honoured nowhere in a networked match; named anyway, at a tile.
    tile: (_c, a) => [
      {
        kind: K.admin,
        action: Admin.spawnUnit,
        arg: UnitTypeId.ashigaru,
        count: 3,
        x: a.x,
        y: a.y,
      },
    ],
  },
} satisfies Record<CommandKind, Case>;

const KIND_NAMES = new Map<number, string>(
  Object.entries(K).flatMap(([name, v]) =>
    typeof v === 'number' ? [[v, name] as const] : [],
  ),
);

/** Everything the seat is sent while the order plays out, as one string. */
function heard(
  make: (c: World1) => {commands: SimCommand[]; prepare?: (c: World1) => void},
): string {
  const c = match();
  const {commands, prepare} = make(c);
  prepare?.(c);
  recomputeVision(c.room);
  sendInit(c.room, c.seat);
  const from = c.frames.length;
  const world = c.room.world!;
  queueCommands(c.room, c.seat, c.seat.lastSeq + 1, commands);
  for (let i = 0; i < WATCH_TICKS; i++) {
    pumpRoom(c.room, c.room.matchStartMs! + (world.tick + 1) * TICK_MS);
  }
  return c.frames
    .slice(from)
    .map(f => {
      const frame = decodeState(f);
      return frame?.kind === 'struct'
        ? JSON.stringify(frame.json)
        : Buffer.from(f).toString('base64');
    })
    .join('\n');
}

describe('the seat is never told what its fog hides', () => {
  it('classifies every command kind', () => {
    const kinds = Object.values(K).filter(v => typeof v === 'number');
    expect(kinds.length).toBeGreaterThan(20);
    for (const kind of kinds) {
      expect(Object.hasOwn(CASES, kind), `command kind ${kind}`).toBe(true);
    }
  });

  it('is deterministic, or the comparisons mean nothing', () => {
    const a = heard(() => ({commands: []}));
    const b = heard(() => ({commands: []}));
    expect(a.length).toBeGreaterThan(0);
    expect(a).toBe(b);
  });

  /** A rival's unit or building the seat cannot see, and where. */
  const targets = [
    {
      name: "a rival's hidden unit",
      aim: (c: World1, far: boolean): Aim => {
        const at = {x: c.keep.x + (far ? -8 : 6), y: c.keep.y + 1};
        const u = spawnUnit(
          c.room.world!,
          UnitTypeId.ashigaru,
          1,
          at.x + 0.5,
          at.y + 0.5,
        );
        return {id: u.id, ...at};
      },
    },
    {
      name: "a rival's hidden building",
      aim: (c: World1, far: boolean): Aim => {
        const at = {x: c.keep.x + (far ? -8 : 6), y: c.keep.y + 1};
        const b = placeBuilding(
          c.room.world!,
          BuildingTypeId.watchtower,
          1,
          at.x,
          at.y,
          {built: true},
        );
        return {id: b.id, ...at};
      },
    },
    {
      // What a raid is sent at: a watchtower is no target for it at all.
      name: "a rival's hidden store",
      aim: (c: World1, far: boolean): Aim => {
        const at = {x: c.keep.x + (far ? -8 : 6), y: c.keep.y + 1};
        const b = placeBuilding(
          c.room.world!,
          BuildingTypeId.granary,
          1,
          at.x,
          at.y,
          {built: true},
        );
        return {id: b.id, ...at};
      },
    },
  ];

  for (const [kindId, entry] of Object.entries(CASES)) {
    const kase = entry as Case;
    const kindName = KIND_NAMES.get(Number(kindId)) ?? kindId;
    const check = KNOWN_LEAKS.has(kindName) ? it.fails : it;
    for (const target of targets) {
      if (kase.id) {
        check(`${kindName} by id at ${target.name}`, () => {
          const named = heard(c => {
            const aim = target.aim(c, false);
            return {commands: kase.id!(c, aim)};
          });
          const control = heard(c => {
            const aim = target.aim(c, false);
            return {commands: kase.id!(c, {...aim, id: NOTHING})};
          });
          expect(named).toBe(control);
        });
      }
      if (kase.tile) {
        check(`${kindName} at the tile of ${target.name}`, () => {
          let at: Aim | undefined;
          const named = heard(c => {
            at = target.aim(c, false);
            return {commands: kase.tile!(c, at)};
          });
          // The same order at the same tile, with the thing elsewhere.
          const control = heard(c => {
            target.aim(c, true);
            return {commands: kase.tile!(c, at!)};
          });
          expect(named).toBe(control);
        });
      }
    }
  }
});

/**
 * What a rival's building shows from outside. Every field of a building
 * snapshot is either one a passer-by could read off the walls (PUBLIC) or
 * one that is behind them and is sent neutral (HIDDEN, with what it is
 * replaced by). A field added to the snapshot is in neither, and fails
 * here until someone decides.
 */
describe("a rival's building, as the seat is sent it", () => {
  const PUBLIC = [
    'id',
    'type',
    'owner',
    'x',
    'y',
    'facing',
    'angle',
    'state',
    'hp',
    'maxHp',
    // What is being built or installed shows as work on the walls.
    'upgrade',
    'upgrades',
    'surveyed',
    // Stacked outside, in the open: at the door, or on the quay.
    'outputs',
    'quay',
    'build01',
    // The field is in plain view.
    'crop',
    'cropLoads',
  ];
  const HIDDEN: Record<string, unknown> = {
    paused: false,
    priority: false,
    workX: -1,
    workY: -1,
    mixStone: 1,
    mixSulfur: 1,
    sales: [],
    buying: {orders: [], deal: 0, held: ''},
    needs: {},
    refund: {},
    inputs: {},
    stock: {},
    recipe: -1,
    progress01: 0,
    forge: {recipe: -1, inHand: false},
    productivity01: 0,
    status: 0,
    missing: 0,
    staffed: false,
    garrison: 0,
    troops: [],
    training: [],
    keepGarrisons: false,
    away: 0,
    spoilTick: -1,
  };

  it('has every field classified, and the hidden ones neutral', () => {
    const c = match();
    const world = c.room.world!;
    const keep = c.keep;
    // Make everything behind the walls worth hiding.
    keep.paused = true;
    keep.priority = true;
    keep.workX = keep.x + 2;
    keep.workY = keep.y + 2;
    keep.mixStone = 4;
    keep.mixSulfur = 7;
    keep.sales = [GoodId.rice];
    keep.recipe = 1;
    keep.keepGarrisons = true;
    keep.training = [UnitTypeId.ashigaru];
    keep.needs = {[GoodId.rice]: 3};
    keep.inputs = {[GoodId.rice]: 2};
    const real = snapBuilding(keep, undefined, undefined, undefined, {
      recipe: 1,
      inHand: true,
    }) as unknown as Record<string, unknown>;
    expect(Object.keys(real).sort()).toEqual(
      [...PUBLIC, ...Object.keys(HIDDEN)].sort(),
    );
    c.seat.view!.vision.visible[
      tileIdx(keep.x + 1, keep.y + 1, world.map.size)
    ] = 1;
    sendInit(c.room, c.seat);
    const init = decodeState(c.frames.at(-1)!);
    if (init?.kind !== 'init') throw new Error('no init frame');
    const seen = (init.json as {buildings: BuildingSnap[]}).buildings.find(
      b => b.id === keep.id,
    ) as unknown as Record<string, unknown>;
    expect(seen).toBeDefined();
    for (const [key, neutral] of Object.entries(HIDDEN)) {
      expect(seen[key], key).toEqual(neutral);
    }
    // The test means something only if the truth was not already neutral.
    const differing = Object.entries(HIDDEN).filter(
      ([key, neutral]) => JSON.stringify(real[key]) !== JSON.stringify(neutral),
    );
    expect(differing.length).toBeGreaterThanOrEqual(8);
  });
});

describe("a rival's smithy", () => {
  it('does not say what it forges', () => {
    const c = match();
    const world = c.room.world!;
    const rival = c.keep.owner;
    world.players[rival]!.smithy = [{good: GoodId.spear, keep: 50}];
    const smithy = placeBuilding(
      world,
      BuildingTypeId.smithy,
      rival,
      c.keep.x - 4,
      c.keep.y,
      {built: true},
    );
    // The truth is worth hiding: it would forge a spear for its list.
    expect(forgePlan(world, smithy).recipe).toBeGreaterThanOrEqual(0);
    c.seat.view!.vision.visible[tileIdx(smithy.x, smithy.y, world.map.size)] =
      1;
    sendInit(c.room, c.seat);
    const init = decodeState(c.frames.at(-1)!);
    if (init?.kind !== 'init') throw new Error('no init frame');
    const seen = (init.json as {buildings: BuildingSnap[]}).buildings.find(
      b => b.id === smithy.id,
    );
    expect(seen).toBeDefined();
    expect(seen!.forge).toEqual({recipe: -1, inHand: false});
  });
});

describe("a rival's market that buys", () => {
  it('shows nothing of what it buys, even in plain sight', () => {
    const c = match();
    const world = c.room.world!;
    const keep = c.keep;
    const market = placeBuilding(
      world,
      BuildingTypeId.market,
      keep.owner,
      keep.x + 6,
      keep.y,
      {built: true},
    );
    getSlice(world, buyersSlice).set(market.id, {
      orders: [{good: GoodId.log, target: 7}],
      credit: 40,
      deal: GoodId.log,
      boughtLast: true,
    });
    // Its owner is told.
    const own = snapBuildings(world).find(b => b.id === market.id)!;
    expect(own.buying.orders).toHaveLength(1);
    c.seat.view!.vision.visible[
      tileIdx(market.x + 1, market.y + 1, world.map.size)
    ] = 1;
    sendInit(c.room, c.seat);
    const init = decodeState(c.frames.at(-1)!);
    if (init?.kind !== 'init') throw new Error('no init frame');
    const seen = (init.json as {buildings: BuildingSnap[]}).buildings.find(
      b => b.id === market.id,
    )!;
    expect(seen).toBeDefined();
    expect(seen.buying).toEqual({orders: [], deal: 0, held: ''});
  });
});

/** The same for a rival's block in the top bar: public standing, or sent
 * neutral. */
describe("a rival's standing, as the seat is sent it", () => {
  const PUBLIC = [
    'id',
    'kind',
    'alive',
    'tier',
    'difficulty',
    'economyPolicy',
    'warriorPolicy',
    'prestige',
    'lord',
    'fallenTick',
    'surrendered',
  ];
  const HIDDEN: Record<string, unknown> = {
    priceCut: {},
    buyPrices: {},
    stock: {},
    freeRice: 0,
    population: 0,
    populationCap: 0,
    smithy: [],
    samurai: 0,
    stipendOwed: 0,
    distribution: {},
    offers: [],
  };

  it('has every field classified, and the hidden ones neutral', () => {
    const c = match();
    const world = c.room.world!;
    const rival = world.players[1]!;
    rival.priceCut = {[GoodId.rice]: 0.2};
    getSlice(world, priceRiseSlice).set(1, {[GoodId.rice]: 0.2});
    const real = snapPlayers(world)[1] as unknown as Record<string, unknown>;
    expect(Object.keys(real).sort()).toEqual(
      [...PUBLIC, ...Object.keys(HIDDEN)].sort(),
    );
    sendInit(c.room, c.seat);
    const init = decodeState(c.frames.at(-1)!);
    if (init?.kind !== 'init') throw new Error('no init frame');
    const seen = (init.json as {players: PlayerSnap[]})
      .players[1] as unknown as Record<string, unknown>;
    for (const [key, neutral] of Object.entries(HIDDEN)) {
      expect(seen[key], key).toEqual(neutral);
    }
    expect(Object.keys(real.stock as object).length).toBeGreaterThan(0);
  });
});
