/**
 * Two difficulties of the computer player against each other, over seeds and
 * map sizes, each pairing played twice with the seats swapped (once, for a
 * difficulty against itself). A long run:
 * it is not part of the test suite.
 *
 *   node tools/ai/duel.ts --a hard --b normal [--seeds 1,7,42]
 *     [--sizes 80,112] [--minutes 60] [--odds-a 1,0] [--odds-b 0,0]
 *     [--least 0.6]
 *
 * `--odds-a` and `--odds-b` set a side's policy odds in place of its
 * profile's: the chance of a warrior class, then of free markets. 1,0 is a
 * warrior class and guilds every time.
 *
 * `--least` is the share of all the matches `--a` has to win: with fewer the
 * run fails. An open match is not won. The same seeds play the same matches,
 * so a run that starts to fail was changed by the code, not by the dice
 * (.github/workflows/difficulty.yml).
 *
 * Prints one line a match, then the win table. A match is won by the seat
 * that is left with a headquarters or a castle when the other has neither;
 * one still open at the end is "open", and goes to the seat with more
 * strength and buildings under "ahead". Last come the policies each seat
 * chose, and how the seats that chose each one did.
 */
import {computerBrain} from '../../src/sim/ai/brain.ts';
import {createMatch} from '../../src/sim/ai/match.ts';
import {checkInvariants} from '../../src/sim/debug/invariants.ts';
import {aiProfile, type AiPolicyOdds} from '../../src/sim/defs/ai.ts';
import {buildingDef} from '../../src/sim/defs/buildings.ts';
import {
  parseDifficultyId,
  difficultyDef,
} from '../../src/sim/defs/difficulty.ts';
import {TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';
import type {DifficultyId} from '../../src/sim/ids/types.ts';
import * as U from '../../src/sim/ids/unitTypeIdEnum.ts';
import {strengthOf} from '../../src/sim/strength.ts';
import {isDead} from '../../src/sim/world.ts';
import {GunTally} from './guns.ts';
import {policyNames} from './policies.ts';

const MINUTE = TICKS_PER_SECOND * 60;

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? undefined : process.argv[i + 1];
}

const a = parseDifficultyId(flag('a'));
const b = parseDifficultyId(flag('b'));
if (!a || !b) throw new Error('--a and --b name a difficulty');
const seeds = (flag('seeds') ?? '1,7,42').split(',').map(Number);
const sizes = (flag('sizes') ?? '80,112').split(',').map(Number);
const limit = Number(flag('minutes') ?? 60);
const least = Number(flag('least') ?? 0);
if (!(least >= 0 && least <= 1)) {
  throw new Error('--least takes a share from 0 to 1');
}
const odds = (side: string): AiPolicyOdds | undefined => {
  const raw = flag(`odds-${side}`);
  if (raw === undefined) return undefined;
  const parts = raw.split(',').map(Number);
  const [warriorClass, freeMarkets] = parts;
  if (
    parts.length !== 2 ||
    !parts.every(p => Number.isFinite(p) && p >= 0 && p <= 1)
  ) {
    throw new Error(`--odds-${side} takes two odds from 0 to 1, as 1,0`);
  }
  return {warriorClass: warriorClass!, freeMarkets: freeMarkets!};
};
const oddsA = odds('a');
const oddsB = odds('b');

function clock(tick: number | undefined): string {
  if (tick === undefined) return '   —  ';
  const s = Math.floor(tick / TICKS_PER_SECOND);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`.padStart(6);
}

interface Row {
  a: DifficultyId;
  b: DifficultyId;
  result: 'a' | 'b' | 'open';
  ahead: 'a' | 'b' | 'even';
  end: number;
  /** The first soldier either seat lost, if any did. */
  firstDeath: number | undefined;
}

/** By policy, and by a seat's difficulty: how the seats that held it did. */
interface Tally {
  won: number;
  lost: number;
  open: number;
}
const byPolicy = new Map<string, Tally>();
const record = (key: string, how: keyof Tally): void => {
  const t = byPolicy.get(key) ?? {won: 0, lost: 0, open: 0};
  t[how]++;
  byPolicy.set(key, t);
};
const rows: Row[] = [];
const times = new Map<DifficultyId, {fort: number[]; castle: number[]}>();
for (const d of [a, b]) times.set(d, {fort: [], castle: []});
let guns = 0;
const gunTotals = {
  raised: 0,
  shots: 0,
  powder: [] as number[],
  first: [] as number[],
};

for (const size of sizes) {
  for (const seed of seeds) {
    // Two seats alike play the same match swapped.
    const alike = a === b && !oddsA && !oddsB;
    for (const swap of alike ? [false] : [false, true]) {
      const seatA = swap ? 1 : 0;
      const difficulties = swap ? [b, a] : [a, b];
      const match = createMatch({
        seed,
        seats: 2,
        mapSize: size,
        difficulties,
        ...(oddsA || oddsB
          ? {
              brainFor: player => {
                const policyOdds = player.id === seatA ? oddsA : oddsB;
                const own = aiProfile(player.difficulty);
                return computerBrain(player, {
                  profile: policyOdds ? {...own, policyOdds} : own,
                });
              },
            }
          : {}),
      });
      const mostGuns = [0, 0];
      const tally = new GunTally(2);
      const broken = new Set<string>();
      let t = 0;
      for (; t < limit * MINUTE; t++) {
        match.step();
        if (t % TICKS_PER_SECOND === 0) {
          tally.sample(match.world, t);
          const now = [0, 0];
          for (const u of match.world.units.values()) {
            if (!isDead(u) && u.kind === U.musketeer) now[u.owner]!++;
          }
          for (const s of [0, 1]) mostGuns[s] = Math.max(mostGuns[s]!, now[s]!);
        }
        if (t % MINUTE === 0) {
          for (const v of checkInvariants(match.world).violations) {
            broken.add(v);
          }
        }
        if (match.world.outcome.state === Match.over) break;
      }
      const {world} = match;
      const winner = world.outcome.winner;
      const result: Row['result'] =
        world.outcome.state !== Match.over || winner < 0
          ? 'open'
          : winner === seatA
            ? 'a'
            : 'b';
      // Strength and buildings, for a match that was not decided.
      const power = [0, 0];
      for (const u of world.units.values()) {
        if (!isDead(u) && u.owner < 2) power[u.owner]! += strengthOf(u);
      }
      for (const bd of world.buildings.values()) {
        if (!bd.dead && bd.owner < 2) {
          power[bd.owner]! += buildingDef(bd.type).workers > 0 ? 1 : 0;
        }
      }
      const mine = power[seatA]!;
      const theirs = power[1 - seatA]!;
      const ahead: Row['ahead'] =
        mine > theirs * 1.1 ? 'a' : theirs > mine * 1.1 ? 'b' : 'even';
      const deaths = match.seats
        .map(s => s.milestones.firstSoldierLost)
        .filter(x => x !== undefined);
      const firstDeath = deaths.length > 0 ? Math.min(...deaths) : undefined;
      rows.push({a, b, result, ahead, end: t, firstDeath});
      const chose = world.players.slice(0, 2).map(policyNames);
      for (const [seat, d] of difficulties.entries()) {
        const victor =
          world.outcome.state === Match.over ? world.outcome.winner : -1;
        const how: keyof Tally =
          victor < 0 ? 'open' : victor === seat ? 'won' : 'lost';
        const names = chose[seat]!.length > 0 ? chose[seat]! : ['none'];
        for (const name of names) {
          record(`${name}`, how);
          record(`${difficultyDef(d).key} ${name}`, how);
        }
        if (names.length === 2)
          record(`${difficultyDef(d).key} ${names.join(' + ')}`, how);
      }
      guns += mostGuns[0]! + mostGuns[1]!;
      for (const g of tally.seats) {
        gunTotals.raised += g.raised;
        gunTotals.shots += g.shots;
        if (g.firstPowder !== undefined) gunTotals.powder.push(g.firstPowder);
        if (g.firstMusketeer !== undefined)
          gunTotals.first.push(g.firstMusketeer);
      }
      for (const [seat, d] of difficulties.entries()) {
        const m = match.seats[seat]!.milestones;
        if (m.tierII !== undefined) times.get(d)!.fort.push(m.tierII);
        if (m.castle !== undefined) times.get(d)!.castle.push(m.castle);
      }
      const ms = match.seats.map(
        s =>
          `fort ${clock(s.milestones.tierII)} castle ${clock(s.milestones.castle)}`,
      );
      console.log(
        `size ${size} seed ${seed} ${swap ? 'swapped' : 'plain  '}: ` +
          `${difficultyDef(difficulties[0]!).key} v ${difficultyDef(difficulties[1]!).key}  ` +
          `${result === 'open' ? 'open ' : `seat ${world.outcome.winner} (${difficultyDef(result === 'a' ? a : b).key}) wins`} ` +
          `at ${clock(t)} first death ${clock(firstDeath)}  [${ms.join(' | ')}]  guns ${mostGuns.join('/')} famines ${match.seats.map(s => s.famines).join('/')} soldiers lost ${match.seats.map(s => s.soldiersLost).join('/')} rice stolen ${match.seats.map(s => s.riceTaken).join('/')} (home ${match.seats.map(s => s.riceHome).join('/')}, dropped ${match.seats.map(s => s.riceDropped).join('/')})` +
          `  policies ${chose.map(c => c.join('+') || 'none').join(' | ')}` +
          (broken.size > 0 ? `  INVARIANTS: ${[...broken].join('; ')}` : ''),
      );
    }
  }
}

const name = (d: DifficultyId): string => difficultyDef(d).key;
const won = (who: 'a' | 'b'): number =>
  rows.filter(r => r.result === who).length;
const open = rows.filter(r => r.result === 'open');
const median = (xs: number[]): string => {
  const s = [...xs].sort((x, y) => x - y);
  return s.length === 0 ? '—' : clock(s[Math.floor(s.length / 2)]).trim();
};
const decided = rows.filter(r => r.result !== 'open');
console.log(
  `\n${name(a)} ${won('a')} - ${won('b')} ${name(b)}, ${open.length} open ` +
    `(of those ahead: ${name(a)} ${open.filter(r => r.ahead === 'a').length}, ` +
    `${name(b)} ${open.filter(r => r.ahead === 'b').length}, even ${open.filter(r => r.ahead === 'even').length}) ` +
    `in ${rows.length} matches; decided matches ended at ${median(decided.map(r => r.end))} median`,
);
for (const d of [a, b]) {
  const t = times.get(d)!;
  console.log(
    `${name(d)}: fort median ${median(t.fort)} (${t.fort.length} seats), ` +
      `castle median ${median(t.castle)} (${t.castle.length} seats)`,
  );
}
const deathTimes = rows.flatMap(r =>
  r.firstDeath === undefined ? [] : [r.firstDeath],
);
console.log(
  `first soldier death: ${median(deathTimes)} median (${deathTimes.length} of ${rows.length} matches); ` +
    `every match ended at ${median(rows.map(r => r.end))} median`,
);
console.log(`musketeers at most, summed over seats and matches: ${guns}`);
console.log('\nBy policy (seats that chose it: won - lost, open):');
for (const [key, t] of [...byPolicy].sort(([x], [y]) => x.localeCompare(y))) {
  const decidedN = t.won + t.lost;
  const share =
    decidedN === 0 ? '—' : `${Math.round((100 * t.won) / decidedN)}%`;
  console.log(
    `  ${key.padEnd(44)} ${String(t.won).padStart(3)} - ${String(t.lost).padEnd(3)} open ${String(t.open).padStart(3)}  won ${share} of decided`,
  );
}
console.log(
  `musketeers raised ${gunTotals.raised}, shots fired ${gunTotals.shots}; ` +
    `first powder median ${median(gunTotals.powder)} (${gunTotals.powder.length} seats), ` +
    `first musketeer median ${median(gunTotals.first)} (${gunTotals.first.length} seats)`,
);
if (won('a') < least * rows.length) {
  console.error(
    `${name(a)} won ${won('a')} of ${rows.length} against ${name(b)}: ` +
      `fewer than the ${Math.ceil(least * rows.length)} asked for`,
  );
  process.exitCode = 1;
}
