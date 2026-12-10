/**
 * Computer seats playing each other for a long time with nobody watching:
 * when each reaches the points the pacing target speaks of, where its town
 * stalls, and what the thinking costs a tick.
 *
 *   node tools/ai/evaluate.ts [--seeds 1,7,42] [--seats 2] [--minutes 60]
 *     [--size 112] [--levels hard,normal] [--every 10] [--notes] [--stalls] [--restore 3]
 *
 * `--every` prints each town that often (minutes), `--notes` everything the
 * brains say they are doing or waiting for, and `--stalls` how each kind of
 * building spent its time. `--restore` does what a server restart does every
 * so many minutes: the world goes through its save and the brains start
 * again with no memory.
 */
import {computerBrain} from '../../src/sim/ai/brain.ts';
import {
  createMatch,
  type AiMatch,
  type Milestone,
} from '../../src/sim/ai/match.ts';
import {checkInvariants} from '../../src/sim/debug/invariants.ts';
import {buildingDef} from '../../src/sim/defs/buildings.ts';
import {parseDifficultyId} from '../../src/sim/defs/difficulty.ts';
import {goodDef, goodEntries} from '../../src/sim/defs/goods.ts';
import {TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import {unitDef} from '../../src/sim/defs/units.ts';
import * as State from '../../src/sim/ids/buildingStateEnum.ts';
import * as Status from '../../src/sim/ids/buildingStatusEnum.ts';
import type {BuildingStatus} from '../../src/sim/ids/types.ts';
import {isCarrier} from '../../src/sim/systems/logisticsJobs.ts';
import {
  populationCapOf,
  populationOf,
} from '../../src/sim/systems/population.ts';
import {isDead} from '../../src/sim/world.ts';
import {GunTally} from './guns.ts';
import {policyNames} from './policies.ts';

const MINUTE = TICKS_PER_SECOND * 60;

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
}

const seeds = (flag('seeds') ?? '1,7,42').split(',').map(Number);
const seatCount = Number(flag('seats') ?? 2);
const minutes = Number(flag('minutes') ?? 60);
const size = flag('size') ? Number(flag('size')) : undefined;
const every = Number(flag('every') ?? 0);
const restore = Number(flag('restore') ?? 0);
const levels = flag('levels')
  ?.split(',')
  .map(word => parseDifficultyId(word));
const notes = process.argv.includes('--notes');
const stalls = process.argv.includes('--stalls');

function clock(tick: number | undefined): string {
  if (tick === undefined) return '—';
  const seconds = Math.floor(tick / TICKS_PER_SECOND);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** The policies a seat chose, or "none". */
function policies(match: AiMatch, seat: number): string {
  return policyNames(match.world.players[seat]!).join(' + ') || 'none';
}

function town(match: AiMatch, seat: number): string {
  const {world} = match;
  const buildings = new Map<string, number>();
  const stock = new Map<string, number>();
  for (const b of world.buildings.values()) {
    if (b.owner !== seat || b.dead) continue;
    const key =
      buildingDef(b.type).key + (b.state === State.site ? ' (site)' : '');
    buildings.set(key, (buildings.get(key) ?? 0) + 1);
    for (const [good, n] of goodEntries(b.stock)) {
      const name = goodDef(good).key;
      stock.set(name, (stock.get(name) ?? 0) + n);
    }
  }
  let carriers = 0;
  let soldiers = 0;
  for (const u of world.units.values()) {
    if (u.owner !== seat || isDead(u)) continue;
    if (isCarrier(u)) carriers++;
    if (unitDef(u.kind).soldier) soldiers++;
  }
  const list = (m: Map<string, number>): string =>
    [...m].map(([k, n]) => `${k} ${n}`).join(', ');
  return (
    `  seat ${seat}: pop ${populationOf(world, seat)}/` +
    `${populationCapOf(world, seat)}, carriers ${carriers}, ` +
    `soldiers ${soldiers}, ${policies(match, seat)}\n    ${list(buildings)}\n    store: ${list(stock)}`
  );
}

const STATUS_NAMES = new Map<number, string>(
  Object.entries(Status).map(([name, id]) => [id as number, name]),
);

function stallLines(counts: Map<string, Map<BuildingStatus, number>>): string {
  return [...counts]
    .map(([key, byStatus]) => {
      const total = [...byStatus.values()].reduce((a, b) => a + b, 0);
      const parts = [...byStatus]
        .sort((a, b) => b[1] - a[1])
        .map(
          ([status, n]) =>
            `${STATUS_NAMES.get(status)} ${Math.round((100 * n) / total)}%`,
        );
      return `    ${key}: ${parts.join(', ')}`;
    })
    .join('\n');
}

interface Cost {
  thinks: number[];
  sim: number[];
}

function quantile(sorted: number[], q: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]!;
}

function summary(values: number[]): string {
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  return (
    `mean ${mean.toFixed(3)} ms, p99 ${quantile(sorted, 0.99).toFixed(2)}, ` +
    `p99.9 ${quantile(sorted, 0.999).toFixed(2)}, ` +
    `max ${sorted.at(-1)!.toFixed(1)}`
  );
}

const MILESTONES: readonly Milestone[] = [
  'firstRecruit',
  'firstHarvest',
  'tierII',
  'firstPigIron',
  'firstSpearForged',
  'castle',
  'firstAttack',
  'firstBuildingRazed',
  'defeated',
];

const rows: string[] = [];
/** Every seat's samples together, by building and status. */
const allStatuses = new Map<string, Map<BuildingStatus, number>>();
const cost: Cost = {thinks: [], sim: []};

for (const seed of seeds) {
  /** Time spent thinking in the tick under way, all seats together. */
  let thought = 0;
  const heard = new Map<string, number>();
  const match: AiMatch = createMatch({
    seed,
    seats: seatCount,
    ...(levels ? {difficulties: levels} : {}),
    ...(size ? {mapSize: size} : {}),
    brainFor: player => {
      const brain = computerBrain(player, {
        note: (tick, text) => {
          const record = match.seats[player.id]!;
          if (text.startsWith('attack ')) {
            record.attacks++;
            record.milestones.firstAttack ??= tick;
          } else if (text.startsWith('retreat ')) record.retreats++;
          if (!notes) return;
          // The same complaint over and over says nothing new.
          const key = `${player.id} ${text}`;
          if (tick - (heard.get(key) ?? -MINUTE * 5) < MINUTE * 5) return;
          heard.set(key, tick);
          console.log(`  [${clock(tick)}] seat ${player.id}: ${text}`);
        },
      });
      return {
        playerId: brain.playerId,
        decide(world) {
          const from = performance.now();
          const out = brain.decide(world);
          thought += performance.now() - from;
          return out;
        },
      };
    },
  });
  console.log(`\nseed ${seed}, ${seatCount} seats, ${minutes} minutes`);
  const started = performance.now();
  const broken = new Set<string>();
  const guns = new GunTally(seatCount);
  for (let t = 0; t < minutes * MINUTE; t++) {
    // An odd tick, so that restarts do not all fall on a seat's own beat.
    if (restore > 0 && t % (restore * MINUTE) === restore * MINUTE - 7) {
      match.restore();
    }
    thought = 0;
    const from = performance.now();
    match.step();
    const whole = performance.now() - from;
    cost.thinks.push(thought);
    cost.sim.push(whole - thought);
    if (t % TICKS_PER_SECOND === 0) guns.sample(match.world, t);
    if (t % (MINUTE * 1) === 0) {
      for (const v of checkInvariants(match.world).violations) {
        if (broken.size < 20) broken.add(v);
      }
    }
    if (every > 0 && (t + 1) % (every * MINUTE) === 0) {
      console.log(` at ${clock(t + 1)}`);
      for (const p of match.world.players) console.log(town(match, p.id));
    }
  }
  // The last minute's state, if it was not just printed.
  if (every === 0) {
    for (const p of match.world.players) console.log(town(match, p.id));
  }
  console.log(
    `  ran in ${((performance.now() - started) / 1000).toFixed(1)} s`,
  );
  if (broken.size > 0) {
    console.log(`  INVARIANTS BROKEN:\n    ${[...broken].join('\n    ')}`);
  }
  for (const [seat, record] of match.seats.entries()) {
    rows.push(
      `${String(seed).padStart(6)} ${seat}  ` +
        MILESTONES.map(m => clock(record.milestones[m]).padStart(7)).join(' ') +
        `  attacks ${record.attacks}, retreats ${record.retreats}, ` +
        `buildings lost ${record.lost}, soldiers lost ${record.soldiersLost}, ` +
        policies(match, seat) +
        ', ' +
        `powder ${clock(guns.seats[seat]!.firstPowder)}, ` +
        `1st musketeer ${clock(guns.seats[seat]!.firstMusketeer)}, ` +
        `musketeers ${guns.seats[seat]!.raised}, shots ${guns.seats[seat]!.shots}`,
    );
    for (const [key, counts] of record.statuses) {
      let into = allStatuses.get(key);
      if (!into) allStatuses.set(key, (into = new Map()));
      for (const [status, n] of counts) {
        into.set(status, (into.get(status) ?? 0) + n);
      }
    }
    if (stalls) {
      console.log(`  seat ${seat}, where its buildings' time went:`);
      console.log(stallLines(record.statuses));
    }
  }
}

console.log(
  '\n  seed seat ' +
    MILESTONES.map(m =>
      m.replace('first', '1st ').slice(0, 7).padStart(7),
    ).join(' '),
);
console.log(`           (${MILESTONES.join(', ')})`);
console.log(rows.join('\n'));
if (stalls) {
  console.log('\nwhere finished buildings spent their time, all seats:');
  console.log(stallLines(allStatuses));
}
console.log(`\nthinking per tick, ${seatCount} seats: ${summary(cost.thinks)}`);
console.log(`the sim itself per tick:      ${summary(cost.sim)}`);
