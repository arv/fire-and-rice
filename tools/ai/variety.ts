/**
 * Whether a home layout or an omen changes a match: computer seats play the
 * same seeds under each, and the openings, the pace and the endings are set
 * side by side. A long run: it is not part of the test suite.
 *
 *   node tools/ai/variety.ts [--seeds 1,2,3,4,5,6,7,8] [--size 80]
 *     [--minutes 40] [--a normal] [--b normal] [--opening 10]
 *     [--homes valley,marsh,upland,forest] [--omens none,storms,...]
 *     [--versus]
 *
 * Each home is played under no omen, and each omen in the valley. Prints a
 * line per run, then, per run, the medians: what stood at `--opening`
 * minutes, when the milestones came, famines, prestige, and how the matches
 * ended. Both seats fit their plans to the match (sim/ai/adapt.ts).
 *
 * `--versus` instead plays a seat that fits its plan against one that keeps
 * its profile's, each seed twice with the seats swapped, and counts how the
 * fitted seat did.
 */
import {computerBrain} from '../../src/sim/ai/brain.ts';
import {createMatch, type Milestone} from '../../src/sim/ai/match.ts';
import {buildingDef} from '../../src/sim/defs/buildings.ts';
import {parseDifficultyId} from '../../src/sim/defs/difficulty.ts';
import {TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import {HOME_LAYOUTS, OMENS} from '../../src/sim/defs/variety.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';

const MINUTE = TICKS_PER_SECOND * 60;

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
}
const list = (name: string, fallback: string): string[] =>
  (flag(name) ?? fallback).split(',').filter(s => s.length > 0);

const seeds = list('seeds', '1,2,3,4,5,6,7,8').map(Number);
const size = Number(flag('size') ?? 80);
const limit = Number(flag('minutes') ?? 40);
const opening = Number(flag('opening') ?? 10);
const a = parseDifficultyId(flag('a') ?? 'normal');
const b = parseDifficultyId(flag('b') ?? 'normal');
if (!a || !b) throw new Error('--a and --b name a difficulty');
const homes = list('homes', HOME_LAYOUTS.map(h => h.key).join(','));
const omens = list('omens', ['none', ...OMENS.map(o => o.key)].join(','));
const versus = process.argv.includes('--versus');

/** The kinds of building an opening is told by. */
const OPENING = [
  'Rice paddy',
  'Fishery',
  'Woodcutter',
  'Forester',
  'Quarry',
  'Iron-sand pit',
];
const MILESTONES: readonly Milestone[] = [
  'firstHarvest',
  'tierII',
  'firstPigIron',
  'castle',
  'firstAttack',
];

interface Seat {
  opening: Map<string, number>;
  milestones: Partial<Record<Milestone, number>>;
  famines: number;
  prestige: number;
}
interface Run {
  label: string;
  seats: Seat[];
  decided: number;
  ends: number[];
  /** Under --versus: how the seat that fitted its plan did. */
  fitted: {won: number; lost: number; open: number};
}

function play(label: string, home: string, omen: string): Run {
  const run: Run = {
    label,
    seats: [],
    decided: 0,
    ends: [],
    fitted: {won: 0, lost: 0, open: 0},
  };
  const games = seeds.flatMap(seed =>
    versus ? [0, 1].map(fits => ({seed, fits})) : [{seed, fits: -1}],
  );
  for (const {seed, fits} of games) {
    const match = createMatch({
      seed,
      seats: 2,
      mapSize: size,
      difficulties: [a!, b!],
      home,
      ...(omen === 'none' ? {} : {omens: [omen]}),
      ...(versus
        ? {
            brainFor: player =>
              computerBrain(player, {adapt: player.id === fits}),
          }
        : {}),
    });
    const openings = [new Map<string, number>(), new Map<string, number>()];
    let t = 0;
    for (; t < limit * MINUTE; t++) {
      match.step();
      if (t === opening * MINUTE) {
        for (const bd of match.world.buildings.values()) {
          if (bd.dead || bd.owner > 1) continue;
          const name = buildingDef(bd.type).name;
          const m = openings[bd.owner]!;
          m.set(name, (m.get(name) ?? 0) + 1);
        }
      }
      if (match.world.outcome.state === Match.over) break;
    }
    const {world} = match;
    if (world.outcome.state === Match.over) {
      run.decided++;
      run.ends.push(t);
    }
    if (versus) {
      const winner =
        world.outcome.state === Match.over ? world.outcome.winner : -1;
      run.fitted[winner < 0 ? 'open' : winner === fits ? 'won' : 'lost']++;
    }
    for (const seat of [0, 1]) {
      run.seats.push({
        opening: openings[seat]!,
        milestones: match.seats[seat]!.milestones,
        famines: match.seats[seat]!.famines,
        prestige: world.players[seat]!.prestige,
      });
    }
    const counts = openings
      .map(m => OPENING.map(n => m.get(n) ?? 0).join('/'))
      .join(' | ');
    console.log(
      `${label.padEnd(16)} seed ${String(seed).padStart(2)}` +
        `${versus ? ` fitted seat ${fits}` : ''}: opening ${counts}  ` +
        `${world.outcome.state === Match.over ? `won by ${world.outcome.winner} at ${clock(t)}` : 'open'}`,
    );
  }
  return run;
}

function clock(tick: number | undefined): string {
  if (tick === undefined) return '—';
  const s = Math.floor(tick / TICKS_PER_SECOND);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function median(xs: readonly number[]): number | undefined {
  const s = [...xs].sort((x, y) => x - y);
  return s.length === 0 ? undefined : s[Math.floor(s.length / 2)];
}

const runs: Run[] = [];
for (const home of homes) runs.push(play(`home ${home}`, home, 'none'));
for (const omen of omens) {
  if (omen !== 'none') runs.push(play(`omen ${omen}`, 'valley', omen));
}

console.log(
  `\n${seeds.length} seeds, ${size} tiles, ${limit} minutes. Opening at ` +
    `${opening}:00, median per seat: ${OPENING.join(' / ')}`,
);
for (const run of runs) {
  const open = OPENING.map(
    n => median(run.seats.map(s => s.opening.get(n) ?? 0)) ?? 0,
  ).join('/');
  const times = MILESTONES.map(m => {
    const got = run.seats.flatMap(s => {
      const at = s.milestones[m];
      return at === undefined ? [] : [at];
    });
    return `${m} ${clock(median(got))} (${got.length})`;
  }).join('  ');
  const famines = median(run.seats.map(s => s.famines));
  const prestige = median(run.seats.map(s => s.prestige));
  console.log(
    `${run.label.padEnd(16)} opening ${open.padEnd(14)} ${times}  ` +
      `famines ${famines}  prestige ${prestige}  decided ${run.decided}/${seeds.length}` +
      (run.ends.length > 0 ? ` at ${clock(median(run.ends))}` : '') +
      (versus
        ? `  fitted ${run.fitted.won} - ${run.fitted.lost} kept, ${run.fitted.open} open`
        : ''),
  );
}
if (versus) {
  const sum = runs.reduce(
    (t, r) => ({
      won: t.won + r.fitted.won,
      lost: t.lost + r.fitted.lost,
      open: t.open + r.fitted.open,
    }),
    {won: 0, lost: 0, open: 0},
  );
  console.log(
    `\nAll runs: the fitted seat won ${sum.won}, lost ${sum.lost}, ${sum.open} open`,
  );
}
