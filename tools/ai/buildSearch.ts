/**
 * Looks for opponents that differ. It makes builds at random, plays them
 * against Normal and Hard, sorts them by the style they turned out to play,
 * and then improves the best of every style apart from the others, so that
 * the strongest style does not crowd out the rest. Last, the best of each
 * meet one another, Normal and Hard on maps none of them has seen.
 *
 *   node tools/ai/buildSearch.ts [--random 300] [--rounds 12] [--batch 24]
 *     [--only early|muskets] [--final 6] [--minutes 45] [--size 64] [--workers 8] [--seed 1]
 *
 * With --only it starts from a build made by hand, and improves that style
 * and no other.
 *
 * Writes runs/builds/<stamp>.json after every stage.
 */
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Worker} from 'node:worker_threads';
import {Rng} from '../../src/shared/rng.ts';
import type {Game, Side} from './buildPlay.ts';
import {
  ARCHETYPES,
  crossed,
  mutated,
  randomBuild,
  styleOf,
  type Build,
  type Played,
} from './builds.ts';

function count(name: string, otherwise: number): number {
  const i = process.argv.indexOf(`--${name}`);
  const n = i < 0 ? otherwise : Number(process.argv[i + 1]);
  if (!(n > 0)) throw new Error(`--${name} takes a number above 0`);
  return n;
}
const randoms = count('random', 300);
const rounds = count('rounds', 12);
const batch = count('batch', 24);
const finalSeeds = count('final', 6);
const minutes = count('minutes', 45);
const mapSize = count('size', 64);
const workers = count('workers', 8);
const rng = new Rng(count('seed', 1));
const onlyAt = process.argv.indexOf('--only');
const only = onlyAt < 0 ? undefined : process.argv[onlyAt + 1];
if (only !== undefined && only !== 'early' && only !== 'muskets') {
  throw new Error('--only takes early or muskets');
}

/** Kept in each style while it is improved. */
const KEPT = 3;

/* Playing many matches at once. */

const pool = Array.from(
  {length: workers},
  () => new Worker(new URL('./buildPlay.ts', import.meta.url)),
);

function playAll(games: readonly Game[]): Promise<[Played, Played][]> {
  const out: [Played, Played][] = [];
  let next = 0;
  let done = 0;
  return new Promise((resolve, reject) => {
    if (games.length === 0) resolve(out);
    for (const worker of pool) {
      const give = (): void => {
        if (next < games.length) {
          worker.postMessage({id: next, game: games[next]});
          next++;
        }
      };
      worker.removeAllListeners();
      worker.on('error', reject);
      worker.on(
        'message',
        ({id, played}: {id: number; played: [Played, Played]}) => {
          out[id] = played;
          if (++done === games.length) resolve(out);
          else give();
        },
      );
      give();
    }
  });
}

/* The builds and how they did. */

interface Known {
  build: Build;
  played: Played[];
}
const score = ({played}: Known): number =>
  played.reduce((sum, p) => sum + p.score, 0) / played.length;

/** What it is kept for. Hardly any build fields musketeers in numbers, so a
 * search for them has to reward the first few, up to what makes the style. */
const worth = (known: Known): number => {
  if (only !== 'muskets') return score(known);
  const {played} = known;
  const guns = played.reduce((sum, p) => sum + p.musketeers, 0) / played.length;
  return score(known) + Math.min(1, guns / 4);
};
const groupOf = ({played}: Known): string =>
  only === 'muskets' ? only : styleOf(played);

/** Maps for the search are numbered from here, and for the last matches from
 * further on: none is met twice. */
let seed = 1000;
const FINAL_SEED = 900_000;

/** Plays each build against Normal and Hard, from either seat by turns. */
async function trial(known: readonly Known[], times: number): Promise<void> {
  const games: {of: Known; seat: 0 | 1; game: Game}[] = [];
  for (let t = 0; t < times; t++) {
    const on = seed++;
    for (const of of known) {
      for (const rival of ['normal', 'hard'] as const) {
        const seat = (t + (rival === 'hard' ? 1 : 0)) % 2 === 0 ? 0 : 1;
        const sides: [Side, Side] =
          seat === 0 ? [of.build, rival] : [rival, of.build];
        games.push({of, seat, game: {seed: on, mapSize, minutes, sides}});
      }
    }
  }
  const results = await playAll(games.map(g => g.game));
  for (const [i, {of, seat}] of games.entries()) {
    of.played.push(results[i]![seat]);
  }
}

const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '');
const dir = join('runs', 'builds');
mkdirSync(dir, {recursive: true});
const file = join(dir, `${stamp}${only ? `-${only}` : ''}.json`);
const save = (stage: string, what: object): void =>
  writeFileSync(
    file,
    `${JSON.stringify({stage, mapSize, minutes, ...what})}\n`,
  );

const started = performance.now();
const say = (text: string): void =>
  console.log(
    `[${((performance.now() - started) / 60_000).toFixed(1)} min] ${text}`,
  );

/* At random. */

const first: Known[] = Array.from({length: randoms}, (_, i) => ({
  build: only
    ? i === 0
      ? ARCHETYPES[only]
      : mutated(rng, mutated(rng, ARCHETYPES[only]))
    : randomBuild(rng),
  played: [],
}));
await trial(first, 1);

/** The best of each style, best first. */
function byStyle(all: readonly Known[]): Map<string, Known[]> {
  const out = new Map<string, Known[]>();
  for (const k of [...all].sort((a, b) => worth(b) - worth(a))) {
    const style = groupOf(k);
    if (only && !style.includes(only)) continue;
    const list = out.get(style);
    if (list) list.push(k);
    else out.set(style, [k]);
  }
  return out;
}
const table = (styles: Map<string, Known[]>): string =>
  [...styles]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(
      ([style, list]) =>
        `    ${style.padEnd(16)} ${String(list.length).padStart(4)} builds, ` +
        `best ${score(list[0]!).toFixed(2)} in ${list[0]!.played.length}, ` +
        `mean ${(list.reduce((s, k) => s + score(k), 0) / list.length).toFixed(2)}`,
    )
    .join('\n');

const all = first.flatMap(k => k.played);
say(
  `${randoms} ${only ?? 'random'} builds: won ${all.filter(p => p.result === 'won').length}, ` +
    `lost ${all.filter(p => p.result === 'lost').length}, open ${all.filter(p => p.result === 'open').length}`,
);
let styles = byStyle(first);
if (styles.size === 0) throw new Error(`no build came to play ${only}`);
console.log(table(styles));
save('random', {builds: first});

/* Improving each style apart. */

/** Sorts the builds again; if none still plays the style looked for, the
 * styles stay as they were. */
const sorted = (known: readonly Known[]): Map<string, Known[]> => {
  const now = byStyle(known);
  return now.size > 0 ? now : styles;
};
const keep = (): Known[] => [...styles.values()].flatMap(l => l.slice(0, KEPT));
// A build that did well once may only have been lucky.
let kept = [...styles.values()].flatMap(l => l.slice(0, KEPT * 2));
await trial(kept, 2);
styles = sorted(kept);
kept = keep();
for (let round = 1; round <= rounds; round++) {
  const names = [...styles.keys()];
  const children: Known[] = Array.from({length: batch}, (_, i) => {
    // Every style gets as many tries as any other.
    const list = styles.get(names[(i + round) % names.length]!)!;
    const parent = list[rng.int(Math.min(KEPT, list.length))]!.build;
    const other = kept[rng.int(kept.length)]!.build;
    return {
      build: mutated(
        rng,
        rng.next() < 0.25 ? crossed(rng, parent, other) : parent,
      ),
      played: [],
    };
  });
  await trial(children, 1);
  // Only a child that held its own is worth a closer look.
  const promising = children.filter(c => {
    const rivals = styles.get(groupOf(c));
    return !rivals || rivals.length < KEPT || worth(c) >= worth(rivals.at(-1)!);
  });
  await trial(promising, 2);
  // Whoever is kept goes on proving it.
  await trial(kept, 1);
  styles = sorted([...kept, ...promising]);
  kept = keep();
  styles = sorted(kept);
  say(`round ${round}: ${promising.length} of ${batch} looked at closer`);
  if (round % 3 === 0 || round === rounds) console.log(table(styles));
  save(`round ${round}`, {builds: kept});
}

/* The best of each style, on new maps. */

const finalists = [...styles].map(([style, list]) => ({
  style,
  build: list[0]!.build,
}));
const sides: {name: string; side: Side}[] = [
  ...finalists.map(f => ({name: f.style, side: f.build})),
  {name: 'Normal', side: 'normal'},
  {name: 'Hard', side: 'hard'},
];
const pairs: {a: number; b: number; game: Game}[] = [];
for (let s = 0; s < finalSeeds; s++) {
  for (let a = 0; a < sides.length; a++) {
    for (let b = a + 1; b < sides.length; b++) {
      const swap = s % 2 === 1;
      const [x, y] = swap ? [b, a] : [a, b];
      pairs.push({
        a: x,
        b: y,
        game: {
          seed: FINAL_SEED + s,
          mapSize,
          minutes,
          sides: [sides[x]!.side, sides[y]!.side],
        },
      });
    }
  }
}
say(`${sides.length} finalists, ${pairs.length} matches`);
const results = await playAll(pairs.map(p => p.game));
const final = sides.map(({name, side}, i) => {
  const games = pairs.flatMap((p, n) =>
    p.a === i
      ? [{rival: p.b, played: results[n]![0]}]
      : p.b === i
        ? [{rival: p.a, played: results[n]![1]}]
        : [],
  );
  return {name, side, games};
});
save('final', {final});
console.log(
  `\n${'style'.padEnd(16)} score  won lost open  styles played  against each, in order`,
);
for (const {name, games} of final) {
  const of = (result: Played['result']): number =>
    games.filter(g => g.played.result === result).length;
  const mean = (xs: readonly Played[]): string =>
    (xs.reduce((s, p) => s + p.score, 0) / Math.max(1, xs.length)).toFixed(2);
  const against = sides
    .map((_, r) => games.filter(g => g.rival === r).map(g => g.played))
    .map(xs => (xs.length === 0 ? ' -- ' : mean(xs)))
    .join(' ');
  console.log(
    `${name.padEnd(16)} ${mean(games.map(g => g.played))}  ${String(of('won')).padStart(3)} ${String(of('lost')).padStart(4)} ${String(of('open')).padStart(4)}  ` +
      `${styleOf(games.map(g => g.played)).padEnd(14)} ${against}`,
  );
}
say(`done: ${file}`);
await Promise.all(pool.map(w => w.terminate()));
