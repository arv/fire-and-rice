import {
  differs,
  oracleProperty,
  pass,
  violation,
  type GeneratedHistories,
  type Observation,
  type Verdict,
} from '@tanstack/oracles';
/**
 * This oracle owns how a quarry shares its trips between the rock and the
 * sulfur vent: the two numbers its owner sets, checked on which resource each
 * trip it sets out on goes to and on the numbers it keeps. It owns
 * `src/sim/systems/quarryMix.ts`.
 *
 * ```ts
 * // a quarry set to stone 1, sulfur 3, rock and vent both in reach
 * trips // → rock, vent, vent, vent, rock, vent, vent, vent, ...: three of every four to the vent
 * // set to stone 0, sulfur 1
 * trips // → never the rock, even with the vent out of reach: it rests
 * // set to stone 1, sulfur 1, no vent in reach
 * trips // → every one to the rock
 * setQuarryMix(seat 1, ...) // → no change, the quarry is not that seat's; nor is 0 and 0, nor a building that is no quarry
 * ```
 *
 * A quarry used to work the rock first and take the vent only when the rock
 * was out of reach or its stack was full, so a quarry in reach of both never
 * touched the sulfur at all: the mix is what lets the owner decide. The
 * question a caller has is what "one to three" means after a trip or a save:
 * it is not a chance of one in four, and it does not start over when the
 * game is loaded.
 *
 * Three parts carry the laws. The *shares* are the two whole numbers, stone
 * and sulfur, that start at one each. A *stretch* is the time between two
 * things the owner does, run until the quarry has set out on some number of
 * trips. A *segment* is the stretches since the shares were last set, which
 * is where the sharing is counted from: setting them again, even to the same
 * numbers, starts the count over.
 *
 * Shared trips. For every segment with both shares above zero and both
 * resources in reach, after any number N of its trips the trips to the vent
 * are within one trip of N times sulfur over the two shares together, and
 * every trip brings home what its resource gives: a trip under way when the
 * shares change is finished as it set out.
 * Decision by Erik Arvidsson (GitHub arv), 2026-12-09: a plus on each side,
 * and one to three means one trip to the rock for three to the vent.
 *
 * Never a zero share. For every segment with a share of zero, no trip goes to
 * that resource, and every trip goes to the other if it is in reach, and none
 * is set out if it is not. Decision by Erik Arvidsson, 2026-12-09: a zero
 * means never this one, so a quarry can work sulfur only.
 *
 * Out of reach. For every segment with both shares above zero and one
 * resource out of reach, every trip goes to the other, and none is set out
 * with both out of reach. Decision by Erik Arvidsson, 2026-12-09.
 *
 * The shares are the owner's. For every order, the shares afterwards are the
 * ones it gave when it came from the quarry's owner, was for the quarry and
 * was not both zero, and are what they were otherwise, a woodcutter's among
 * them; a save and a load keep them and the count of trips. Decision by Erik
 * Arvidsson, 2026-12-09.
 *
 * The model never runs the quarry. It reads the history and works out,
 * stretch by stretch, which shares are in force and which resources they
 * allow. The driver builds a village with a quarry and a woodcutter, puts
 * rock and vents within the quarry's reach, keeps its worker fed and its
 * stack empty, records every error production throws or logs, and records
 * which resource each trip walks to, the way the world has it (the node
 * under the trip), not what the quarry counted. The check judges the trips
 * against the bound, never against one sequence: which of two resources
 * comes first when they are equally behind is not promised.
 *
 * Limits. Shares are only tried up to 5, and a stretch runs at most four
 * trips, so the long run of a nine to one share is not reached. A resource
 * is either in reach, with plenty, or not: one that runs out under the
 * quarry is not generated. A quarry's work area is not moved, and its winter
 * pace is not judged: a trip's length is the driver's budget, not a claim.
 */
import fc from 'fast-check';
import {tileIdx} from '../src/shared/grid.ts';
import {village} from '../src/sim/debug/scenario.ts';
import {doorTile, footprintOf} from '../src/sim/footprint.ts';
import * as BuildingTypeId from '../src/sim/ids/buildingTypeIdEnum.ts';
import * as K from '../src/sim/ids/commandKindEnum.ts';
import * as Good from '../src/sim/ids/goodIdEnum.ts';
import * as Node from '../src/sim/ids/nodeIdEnum.ts';
import * as UnitTypeId from '../src/sim/ids/unitTypeIdEnum.ts';
import {deserializeWorld, serializeWorld} from '../src/sim/save.ts';
import {tripsSlice} from '../src/sim/systems/productionGather.ts';
import {takeUpPost} from '../src/sim/systems/staffing.ts';
import {getSlice} from '../src/sim/systems/system.ts';
import {tickWorld} from '../src/sim/tick.ts';
import {
  placeBuilding,
  spawnUnit,
  tileChanged,
  type World,
} from '../src/sim/world.ts';

// ---------------------------------------------------------------------------
// Histories
// ---------------------------------------------------------------------------

interface Order {
  /** Who gives it: the quarry's owner is seat 0. */
  seat: 0 | 1;
  /** The building it is for: the quarry, or a woodcutter beside it. */
  target: 'quarry' | 'other';
  stone: number;
  sulfur: number;
}

interface Stretch {
  /** Given at the start of the stretch. */
  order: Order | null;
  /** The world is saved and loaded at the start of the stretch, before the
   * order. */
  reload: boolean;
  /** How many trips the quarry sets out on in it. */
  trips: number;
}

interface History {
  /** How many rock tiles and vent tiles lie in the quarry's reach. */
  rocks: number;
  vents: number;
  stretches: Stretch[];
}

const orderArb: fc.Arbitrary<Order> = fc.record({
  seat: fc.constantFrom<0 | 1>(0, 1),
  target: fc.constantFrom<'quarry' | 'other'>('quarry', 'other'),
  stone: fc.integer({min: 0, max: 5}),
  sulfur: fc.integer({min: 0, max: 5}),
});

const historyArb: fc.Arbitrary<History> = fc.record({
  rocks: fc.integer({min: 0, max: 2}),
  vents: fc.integer({min: 0, max: 2}),
  stretches: fc.array(
    fc.record({
      order: fc.option(orderArb, {nil: null}),
      reload: fc.boolean(),
      trips: fc.integer({min: 1, max: 4}),
    }),
    {minLength: 1, maxLength: 3},
  ),
});

// ---------------------------------------------------------------------------
// The model: which shares are in force in each stretch, and what they allow.
// ---------------------------------------------------------------------------

interface Segment {
  stone: number;
  sulfur: number;
  /** The stretches (by index) since the shares were set. */
  stretches: number[];
}

interface Expected {
  segments: Segment[];
  /** The shares in force at the end of each stretch. */
  shares: [number, number][];
  /** Whether each resource is in reach of the quarry. */
  rock: boolean;
  vent: boolean;
}

/** An order from the owner, for the quarry, that is not both zero. */
function applies(o: Order): boolean {
  return o.seat === 0 && o.target === 'quarry' && (o.stone > 0 || o.sulfur > 0);
}

/**
 * A quarry opens at stone 1, sulfur 1. An order that applies sets the shares
 * and starts a new segment; any other leaves them.
 */
function expectation(plan: History): Expected {
  const segments: Segment[] = [{stone: 1, sulfur: 1, stretches: []}];
  const shares: [number, number][] = [];
  plan.stretches.forEach((s, k) => {
    const o = s.order;
    if (o && applies(o)) {
      segments.push({stone: o.stone, sulfur: o.sulfur, stretches: []});
    }
    const now = segments[segments.length - 1]!;
    now.stretches.push(k);
    shares.push([now.stone, now.sulfur]);
  });
  return {
    segments: segments.filter(s => s.stretches.length > 0),
    shares,
    rock: plan.rocks > 0,
    vent: plan.vents > 0,
  };
}

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

/** Long enough for the slowest trip (a vent's thirty seconds, and the walk)
 * with some to spare. */
const TRIP_TICKS = 700;

function driver(
  plan: History,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  // Errors the world swallows (tickWorld logs a command that throws) are
  // production's too: they are observed, and the law rejects any.
  const errors: string[] = [];
  const log = console.error;
  console.error = (...args: unknown[]): void => {
    errors.push(args.map(String).join(' '));
  };
  try {
    run(plan, observe);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  } finally {
    console.error = log;
    observe('errors', errors);
  }
}

function run(
  plan: History,
  observe: (checkpoint: string, value: unknown) => void,
): void {
  const v = village(0, 48);
  let world: World = v.world;
  const quarry = placeBuilding(
    world,
    BuildingTypeId.quarry,
    0,
    v.at.x + 8,
    v.at.y,
    {built: true},
  );
  const id = quarry.id;
  const other = placeBuilding(
    world,
    BuildingTypeId.woodcutter,
    0,
    v.at.x,
    v.at.y - 8,
    {built: true},
  ).id;
  const door = doorTile(footprintOf(quarry), quarry.facing);
  takeUpPost(
    world,
    spawnUnit(world, UnitTypeId.settler, 0, door.x + 0.5, door.y + 0.5),
    quarry,
  );
  const put = (x: number, y: number, node: number): void => {
    const idx = tileIdx(x, y, world.map.size);
    world.map.node[idx] = node;
    world.map.nodeAmt[idx] = 255;
    world.map.blocked[idx] = node === Node.rock ? 1 : 0;
    tileChanged(world, idx);
  };
  for (let i = 0; i < plan.rocks; i++)
    put(quarry.x - 3 + i, quarry.y - 3, Node.rock);
  for (let i = 0; i < plan.vents; i++) {
    put(quarry.x + 3, quarry.y - 3 + i, Node.sulfurVent);
  }

  let phase: number | undefined;
  let brought = '';
  /** One tick; the kind of resource a trip has just set out for, or ''. */
  const step = (commands: Parameters<typeof tickWorld>[1]): string => {
    const b = world.buildings.get(id)!;
    b.inputs = {[Good.rice]: 2};
    tickWorld(world, commands);
    const b2 = world.buildings.get(id)!;
    // What a trip has brought home lands on the stack at the door.
    brought +=
      'R'.repeat(b2.outputs[Good.stone] ?? 0) +
      'S'.repeat(b2.outputs[Good.sulfur] ?? 0);
    b2.outputs = {};
    const trip = getSlice(world, tripsSlice).get(id);
    const was = phase;
    phase = trip?.phase;
    // Phase 0 is the walk out: the first tick of it is a trip set out.
    if (!trip || trip.phase !== 0 || was === 0) return '';
    return world.map.node[trip.node] === Node.rock ? 'R' : 'S';
  };

  plan.stretches.forEach((s, k) => {
    if (s.reload) {
      world = deserializeWorld(serializeWorld(world));
      phase = getSlice(world, tripsSlice).get(id)?.phase;
    }
    let picks = '';
    const first = s.order
      ? [
          {
            playerId: s.order.seat,
            cmd: {
              kind: K.setQuarryMix,
              buildingId: s.order.target === 'quarry' ? id : other,
              stone: s.order.stone,
              sulfur: s.order.sulfur,
            },
          },
        ]
      : [];
    picks += step(first);
    for (
      let t = 0;
      t < TRIP_TICKS * s.trips + 300 && picks.length < s.trips;
      t++
    ) {
      picks += step([]);
    }
    observe(`stretch ${k} trips`, picks);
    const b = world.buildings.get(id)!;
    observe(`stretch ${k} shares`, [b.mixStone, b.mixSulfur]);
    const o = world.buildings.get(other)!;
    observe(`stretch ${k} woodcutter shares`, [o.mixStone, o.mixSulfur]);
  });
  observe('brought', brought);
}

// ---------------------------------------------------------------------------
// The check
// ---------------------------------------------------------------------------

function seen(trace: readonly Observation[], checkpoint: string): unknown {
  return trace.find(o => o.checkpoint === checkpoint)?.value;
}

/** Production threw or logged an error: no law is kept by a crash. */
function failed(
  trace: readonly Observation[],
  law: string,
): Verdict | undefined {
  const errors = seen(trace, 'errors');
  return Array.isArray(errors) && errors.length === 0
    ? undefined
    : violation('errors', 'production reported an error', law, {
        actual: errors,
        expected: [],
      });
}

const SHARED = 'shared trips';
const ZERO = 'never a zero share';
const OUT = 'out of reach';
const OWNER = 'the shares are the owner’s';

type Kind = 'both' | 'stone' | 'sulfur' | 'none';

/** What a segment allows: the resources with a share and in reach. */
function allows(seg: Segment, e: Expected): Kind {
  const rock = seg.stone > 0 && e.rock;
  const vent = seg.sulfur > 0 && e.vent;
  return rock && vent ? 'both' : rock ? 'stone' : vent ? 'sulfur' : 'none';
}

/**
 * Check every segment that `pick` selects. The trips of a segment are the
 * trips of its stretches, in order. A segment that allows no resource sets
 * out none; one that allows one sets out only that, as many as were asked
 * for; one that allows both sets out as many as were asked for, and the
 * count of vent trips stays within one of its share.
 */
function judgeSegments(
  plan: History,
  trace: readonly Observation[],
  e: Expected,
  law: string,
  pick: (seg: Segment, kind: Kind) => boolean,
): Verdict {
  const crashed = failed(trace, law);
  if (crashed) return crashed;
  for (const seg of e.segments) {
    const kind = allows(seg, e);
    if (!pick(seg, kind)) continue;
    let n = 0;
    let vents = 0;
    for (const k of seg.stretches) {
      const checkpoint = `stretch ${k} trips`;
      const got = seen(trace, checkpoint);
      if (typeof got !== 'string') {
        return violation(checkpoint, 'no trips were recorded', law);
      }
      const asked = kind === 'none' ? 0 : plan.stretches[k]!.trips;
      if (got.length !== asked) {
        return violation(
          checkpoint,
          'the number of trips set out differs',
          law,
          {
            actual: got.length,
            expected: asked,
          },
        );
      }
      for (const c of got) {
        n++;
        if (c === 'S') vents++;
        const wrong =
          (kind === 'stone' && c !== 'R') || (kind === 'sulfur' && c !== 'S');
        if (wrong) {
          return violation(
            checkpoint,
            'a trip went to the wrong resource',
            law,
            {
              actual: got,
              expected:
                kind === 'stone' ? 'R'.repeat(asked) : 'S'.repeat(asked),
            },
          );
        }
        const total = seg.stone + seg.sulfur;
        if (
          kind === 'both' &&
          Math.abs(vents * total - n * seg.sulfur) >= total
        ) {
          return violation(
            checkpoint,
            `after ${n} trips, ${vents} went to the vent: more than one trip from ${n} x ${seg.sulfur} / ${total}`,
            law,
            {actual: vents, expected: (n * seg.sulfur) / total},
          );
        }
      }
    }
  }
  return pass;
}

/** Each trip brings home what its resource gives: the goods that reached the
 * stack are, in order, the first of the resources the trips set out for. */
function broughtCheck(plan: History, trace: readonly Observation[]): Verdict {
  const set = plan.stretches
    .map((_, k) => String(seen(trace, `stretch ${k} trips`)))
    .join('');
  const brought = seen(trace, 'brought');
  if (typeof brought !== 'string' || !set.startsWith(brought)) {
    return violation('brought', 'a trip brought home the wrong good', SHARED, {
      actual: brought,
      expected: set,
    });
  }
  return pass;
}

const sharedCheck = (
  plan: History,
  trace: readonly Observation[],
  e: Expected,
): Verdict => {
  const trips = judgeSegments(
    plan,
    trace,
    e,
    SHARED,
    (seg, kind) => kind === 'both',
  );
  return trips.kind === 'pass' ? broughtCheck(plan, trace) : trips;
};

const zeroCheck = (
  plan: History,
  trace: readonly Observation[],
  e: Expected,
): Verdict =>
  judgeSegments(
    plan,
    trace,
    e,
    ZERO,
    seg => seg.stone === 0 || seg.sulfur === 0,
  );

const outCheck = (
  plan: History,
  trace: readonly Observation[],
  e: Expected,
): Verdict =>
  judgeSegments(
    plan,
    trace,
    e,
    OUT,
    (seg, kind) => seg.stone > 0 && seg.sulfur > 0 && kind !== 'both',
  );

const ownerCheck = (
  plan: History,
  trace: readonly Observation[],
  e: Expected,
): Verdict => {
  const crashed = failed(trace, OWNER);
  if (crashed) return crashed;
  for (let k = 0; k < plan.stretches.length; k++) {
    const v =
      differs(
        `stretch ${k} shares`,
        OWNER,
        seen(trace, `stretch ${k} shares`),
        e.shares[k],
      ) ??
      differs(
        `stretch ${k} woodcutter shares`,
        OWNER,
        seen(trace, `stretch ${k} woodcutter shares`),
        [1, 1],
      );
    if (v) return v;
  }
  return pass;
};

// ---------------------------------------------------------------------------
// Reach
// ---------------------------------------------------------------------------

const S_SHARED = 'both resources in reach, both shares above zero';
const S_ZERO = 'a share of zero';
const S_OUT = 'a share above zero with nothing of it in reach';
const S_IGNORED = 'an order that does not apply';
const S_RESET = 'the shares set again after trips';
const S_RELOAD = 'a save and load inside a segment';

function reached(plan: History, _trace: readonly Observation[], e: Expected) {
  const states: string[] = [];
  for (const seg of e.segments) {
    const kind = allows(seg, e);
    if (kind === 'both') states.push(S_SHARED);
    if (seg.stone === 0 || seg.sulfur === 0) states.push(S_ZERO);
    if (seg.stone > 0 && seg.sulfur > 0 && kind !== 'both') states.push(S_OUT);
    const [first, ...rest] = seg.stretches;
    if (
      first !== undefined &&
      rest.some(
        k => plan.stretches[k]!.reload && plan.stretches[k]!.order === null,
      )
    ) {
      states.push(S_RELOAD);
    }
  }
  plan.stretches.forEach((s, k) => {
    const o = s.order;
    if (o && !applies(o)) states.push(S_IGNORED);
    if (o && applies(o) && k > 0) {
      states.push(S_RESET);
    }
  });
  return states;
}

const histories: GeneratedHistories<History> = {
  arbitrary: historyArb,
  states: [S_SHARED, S_ZERO, S_OUT, S_IGNORED, S_RESET, S_RELOAD],
  runs: 20,
  fixedSeeds: [20261209],
  bases: 1,
  constructed: [
    {
      name: 'one to three',
      enters: [S_SHARED],
      build: (g): History => ({
        ...g,
        rocks: 2,
        vents: 2,
        stretches: [
          {
            order: {seat: 0, target: 'quarry', stone: 1, sulfur: 3},
            reload: false,
            trips: 4,
          },
        ],
      }),
    },
    {
      name: 'sulfur only, rock beside it',
      enters: [S_ZERO],
      build: (g): History => ({
        ...g,
        rocks: 2,
        vents: 2,
        stretches: [
          {
            order: {seat: 0, target: 'quarry', stone: 0, sulfur: 1},
            reload: false,
            trips: 3,
          },
        ],
      }),
    },
    {
      name: 'sulfur only, no vent',
      enters: [S_ZERO],
      build: (g): History => ({
        ...g,
        rocks: 2,
        vents: 0,
        stretches: [
          {
            order: {seat: 0, target: 'quarry', stone: 0, sulfur: 2},
            reload: false,
            trips: 2,
          },
        ],
      }),
    },
    {
      name: 'no vent in reach',
      enters: [S_OUT],
      build: (g): History => ({
        ...g,
        rocks: 1,
        vents: 0,
        stretches: [{order: null, reload: false, trips: 3}],
      }),
    },
    {
      name: 'nothing in reach',
      enters: [S_OUT],
      build: (g): History => ({
        ...g,
        rocks: 0,
        vents: 0,
        stretches: [{order: null, reload: false, trips: 2}],
      }),
    },
    {
      name: 'another seat and a zero order',
      enters: [S_IGNORED, S_SHARED],
      build: (g): History => ({
        ...g,
        rocks: 2,
        vents: 2,
        stretches: [
          {
            order: {seat: 1, target: 'quarry', stone: 0, sulfur: 5},
            reload: false,
            trips: 2,
          },
          {
            order: {seat: 0, target: 'quarry', stone: 0, sulfur: 0},
            reload: false,
            trips: 2,
          },
        ],
      }),
    },
    {
      name: 'an order for a building that is no quarry',
      enters: [S_IGNORED],
      build: (g): History => ({
        ...g,
        rocks: 1,
        vents: 1,
        stretches: [
          {
            order: {seat: 0, target: 'other', stone: 0, sulfur: 5},
            reload: false,
            trips: 2,
          },
        ],
      }),
    },
    {
      name: 'shares set again after trips',
      enters: [S_RESET, S_SHARED],
      build: (g): History => ({
        ...g,
        rocks: 2,
        vents: 2,
        stretches: [
          {order: null, reload: false, trips: 3},
          {
            order: {seat: 0, target: 'quarry', stone: 3, sulfur: 1},
            reload: false,
            trips: 4,
          },
        ],
      }),
    },
    {
      name: 'a save and load between trips',
      enters: [S_RELOAD, S_SHARED],
      build: (g): History => ({
        ...g,
        rocks: 2,
        vents: 2,
        stretches: [
          {
            order: {seat: 0, target: 'quarry', stone: 2, sulfur: 3},
            reload: false,
            trips: 2,
          },
          {order: null, reload: true, trips: 3},
        ],
      }),
    },
  ],
};

const swap =
  (checkpoint: string, value: unknown) =>
  (trace: readonly Observation[]): Observation[] =>
    trace.map(o => (o.checkpoint === checkpoint ? {checkpoint, value} : o));

const AUTHORITY =
  'Decision by Erik Arvidsson (GitHub arv), 2026-12-09: a quarry has two whole numbers, stone and sulfur, set with a plus and a minus on each side; one to three is one trip to the rock for three to the vent; zero means never that one; setting them starts the count over.';

oracleProperty<History, Expected>({
  id: 'quarryMix.shared',
  owns: ['src/sim/systems/quarryMix.ts'],
  law: {
    statement:
      'For every segment with both shares above zero and both resources in reach, after any number N of its trips the trips to the vent are within one trip of N times sulfur over the two shares together, and every trip brings home what its resource gives.',
    authority: AUTHORITY,
    limits:
      'Shares up to 5 and stretches of at most four trips. Which of two equally behind resources comes first is not promised.',
  },
  histories,
  model: expectation,
  reached,
  driver,
  check: (plan, trace, e) => sharedCheck(plan, trace, e),
  calibrations: [
    {
      name: 'every trip to the rock',
      law: SHARED,
      history: {constructed: 'one to three'},
      corrupt: swap('stretch 0 trips', 'RRRR'),
    },
    {
      name: 'an error that production logged',
      law: SHARED,
      history: {constructed: 'one to three'},
      corrupt: swap('errors', ['TypeError: undefined is not iterable']),
    },
    {
      name: 'a trip to the vent that brings home stone',
      law: SHARED,
      history: {constructed: 'one to three'},
      corrupt: swap('brought', 'SSS'),
    },
  ],
});

oracleProperty<History, Expected>({
  id: 'quarryMix.zero',
  owns: ['src/sim/systems/quarryMix.ts'],
  law: {
    statement:
      'For every segment with a share of zero, no trip goes to that resource, and every trip goes to the other if it is in reach; none is set out if it is not.',
    authority: AUTHORITY,
    limits: 'Shares up to 5 and stretches of at most four trips.',
  },
  histories,
  model: expectation,
  reached,
  driver,
  check: (plan, trace, e) => zeroCheck(plan, trace, e),
  calibrations: [
    {
      name: 'a trip to the zero share',
      law: ZERO,
      history: {constructed: 'sulfur only, rock beside it'},
      corrupt: swap('stretch 0 trips', 'SRS'),
    },
  ],
});

oracleProperty<History, Expected>({
  id: 'quarryMix.outOfReach',
  owns: ['src/sim/systems/quarryMix.ts'],
  law: {
    statement:
      'For every segment with both shares above zero and one resource out of reach, every trip goes to the other, and none is set out with both out of reach.',
    authority: AUTHORITY,
    limits: 'Shares up to 5 and stretches of at most four trips.',
  },
  histories,
  model: expectation,
  reached,
  driver,
  check: (plan, trace, e) => outCheck(plan, trace, e),
  calibrations: [
    {
      name: 'a trip to the resource that is not there',
      law: OUT,
      history: {constructed: 'no vent in reach'},
      corrupt: swap('stretch 0 trips', 'RSR'),
    },
  ],
});

oracleProperty<History, Expected>({
  id: 'quarryMix.owner',
  owns: ['src/sim/systems/quarryMix.ts'],
  law: {
    statement:
      'For every order, the shares afterwards are the ones it gave when it came from the quarry’s owner, was for the quarry and was not both zero, and what they were otherwise, a woodcutter’s among them; a save and a load keep them.',
    authority: AUTHORITY,
    limits:
      'The count of trips kept across a save is judged only through the trips that follow it (the shared law). The only other building is a woodcutter.',
  },
  histories,
  model: expectation,
  reached,
  driver,
  check: (plan, trace, e) => ownerCheck(plan, trace, e),
  calibrations: [
    {
      name: 'shares that a foreign order changed',
      law: OWNER,
      history: {constructed: 'another seat and a zero order'},
      corrupt: swap('stretch 0 shares', [0, 5]),
    },
  ],
});
