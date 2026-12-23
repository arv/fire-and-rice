/**
 * Two language models play a match against each other, on the Claude plan
 * this machine's `claude` is signed in to:
 *
 *   node tools/ai/llmDuel.ts [--a opus] [--b opus] [--effort low]
 *     [--seed 1] [--size 80] [--minutes 60] [--every 0.5] [--fresh a|b|both]
 *
 * `--a` and `--b` name a Claude model (opus, sonnet, haiku, or a full name),
 * or a difficulty (easy, normal, hard) for the computer player. `--every`
 * is the game minutes between two orders. The match counts against the
 * plan's usage limits: a call a side every `--every` minutes.
 *
 * After the match each model writes down what it learned, in a notebook of
 * its own in runs/lessons/, and reads that notebook before its next match.
 * A `--fresh` side plays without: it reads no notes and writes none, to see
 * what the notes are worth.
 *
 * Prints what each side thinks and orders, and leaves a replay in runs/. To
 * watch it, drop the file on the game's start screen.
 */
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {serializeReplay} from '../../src/protocol/replay.ts';
import {parseDifficultyId} from '../../src/sim/defs/difficulty.ts';
import {TICKS_PER_SECOND} from '../../src/sim/defs/time.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';
import {strengthOf} from '../../src/sim/strength.ts';
import {isDead} from '../../src/sim/world.ts';
import {ClaudeCode} from './claudeCode.ts';
import {clock, rulesText} from './general.ts';
import {
  debriefText,
  LESSONS_SCHEMA,
  lessonsText,
  Notebook,
  readLessons,
  resultFor,
} from './lessons.ts';
import {playLlmMatch, twice, type Seat} from './llmMatch.ts';

const MINUTE = TICKS_PER_SECOND * 60;

function flag(name: string, otherwise: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return (i < 0 ? undefined : process.argv[i + 1]) ?? otherwise;
}

function count(name: string, otherwise: number): number {
  const n = Number(flag(name, String(otherwise)));
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error(`--${name} takes a number above 0`);
  }
  return n;
}

const seed = count('seed', 1);
const mapSize = count('size', 80);
const minutes = count('minutes', 60);
const every = count('every', 0.5);
const effort = flag('effort', 'low');
const fresh = flag('fresh', 'none');
if (!['none', 'a', 'b', 'both'].includes(fresh)) {
  throw new Error('--fresh takes a, b or both');
}
const names = [flag('a', 'opus'), flag('b', 'opus')] as const;
const label = (seat: number): string =>
  `${seat === 0 ? 'A' : 'B'} (${names[seat]})`;

const cwd = mkdtempSync(join(tmpdir(), 'fire-and-rice-'));
const players = new Map<number, ClaudeCode>();
const notebooks = new Map<number, Notebook>();
const seatOf = (name: string, seat: number): Seat => {
  const difficulty = parseDifficultyId(name);
  if (difficulty) return {difficulty};
  let notes = '';
  if (fresh !== 'both' && fresh !== 'ab'[seat]) {
    const notebook = new Notebook(join('runs', 'lessons'), name);
    notebooks.set(seat, notebook);
    const entries = notebook.read();
    notes = lessonsText(entries);
    console.log(`${label(seat)} has notes from ${entries.length} matches.`);
  }
  const model = new ClaudeCode({
    model: name,
    effort,
    system: rulesText(every) + notes,
    cwd,
  });
  players.set(seat, model);
  return {model};
};

const {match, generals, replay, failure} = await playLlmMatch({
  seed,
  mapSize,
  seats: [seatOf(names[0], 0), seatOf(names[1], 1)],
  limitTicks: Math.round(minutes * MINUTE),
  everyTicks: Math.round(every * MINUTE),
  heard: (seat, tick, {assessment, say, orders}) => {
    console.log(`\n${clock(tick)} ${label(seat)}: "${say}"`);
    console.log(`  ${assessment}`);
    console.log(`  orders ${JSON.stringify(orders)}`);
  },
});

const {world} = match;
const power = [0, 0];
for (const u of world.units.values()) {
  if (!isDead(u)) power[u.owner]! += strengthOf(u);
}
const {state, winner} = world.outcome;
console.log(
  `\n${
    state === Match.over && winner >= 0
      ? `${label(winner)} wins`
      : failure
        ? 'Broken off'
        : state === Match.over
          ? 'Both fell together: a draw'
          : 'Time ran out: both sides lose'
  } at ${clock(world.tick)}. ${[0, 1]
    .map(
      s =>
        `${label(s)}: army strength ${power[s]!.toFixed(1)}, ` +
        `${match.seats[s]!.soldiersLost} soldiers and ${match.seats[s]!.lost} buildings lost`,
    )
    .join('; ')}.`,
);
if (world.tick > 0) {
  mkdirSync('runs', {recursive: true});
  const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '');
  const file = join('runs', `llm-${names.join('-v-')}-${seed}-${stamp}.json`);
  writeFileSync(file, serializeReplay(replay));
  console.log(`Replay: ${file}`);
}

// The replay is safe by now, whatever becomes of the notes. A match broken
// off teaches nothing.
if (!failure) {
  await Promise.all(
    [...notebooks].map(async ([seat, notebook]) => {
      try {
        const lessons = await twice(async () =>
          readLessons(
            await players
              .get(seat)!
              .ask(debriefText(match, seat, generals), LESSONS_SCHEMA),
          ),
        );
        notebook.add({
          playedAt: new Date().toISOString(),
          seed,
          mapSize,
          rival: names[1 - seat]!,
          result: resultFor(match, seat),
          ended: clock(world.tick),
          lessons,
        });
        console.log(
          `\n${label(seat)} noted in ${notebook.file}:\n` +
            lessons.map(l => `  - ${l}`).join('\n'),
        );
      } catch (err) {
        console.error(`\n${label(seat)} left no notes: ${String(err)}`);
        process.exitCode = 1;
      }
    }),
  );
}
rmSync(cwd, {recursive: true, force: true});
if (players.size > 0) {
  let cost = 0;
  for (const p of players.values()) cost += p.cost;
  console.log(
    `\nAt API prices this would have cost about $${cost.toFixed(2)}.`,
  );
}
if (failure) {
  console.error(`\n${failure.message}`);
  if (/authenticat|log ?in|oauth/i.test(failure.message)) {
    console.error('Sign in first: run `claude`, then /login.');
  }
  process.exitCode = 1;
}
