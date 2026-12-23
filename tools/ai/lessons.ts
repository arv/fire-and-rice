/**
 * What a model takes from one match into the next. A model keeps nothing
 * between conversations, so after a match it writes down a few lessons, and
 * the next match's rules come with them. Each model has a notebook of its
 * own, a JSON file that can be read and edited by hand.
 */
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import type {AiMatch, Milestone} from '../../src/sim/ai/match.ts';
import * as Match from '../../src/sim/ids/matchStateEnum.ts';
import {clock} from '../sim/report.ts';
import {townText, type General} from './general.ts';

/** Matches a model is reminded of, the latest ones. */
const MATCHES_READ = 10;
/** Lessons kept from one match, and the most characters in one. */
const MAX_LESSONS = 4;
const MAX_LESSON_CHARS = 300;

export interface Entry {
  playedAt: string;
  seed: number;
  mapSize: number;
  rival: string;
  result: 'won' | 'lost' | 'drawn' | 'lost on time';
  /** The match clock when it ended. */
  ended: string;
  lessons: string[];
}

/** The JSON Schema of a debrief. */
export const LESSONS_SCHEMA = {
  type: 'object',
  properties: {
    lessons: {
      type: 'array',
      description: `1 to ${MAX_LESSONS} lessons, the most useful first, each under ${MAX_LESSON_CHARS} characters.`,
      items: {type: 'string'},
    },
  },
  required: ['lessons'],
  additionalProperties: false,
} as const;

/** A model's lessons, screened. Throws where there are none. */
export function readLessons(raw: unknown): string[] {
  const given = (raw as {lessons?: unknown} | null | undefined)?.lessons;
  const lessons = (Array.isArray(given) ? (given as unknown[]) : [])
    .filter(l => typeof l === 'string')
    // One line each: the notebook is read as a list.
    .map(l => l.replace(/\s+/g, ' ').trim().slice(0, MAX_LESSON_CHARS))
    .filter(l => l !== '')
    .slice(0, MAX_LESSONS);
  if (lessons.length === 0) throw new Error('the model gave no lessons');
  return lessons;
}

export class Notebook {
  readonly file: string;

  constructor(dir: string, model: string) {
    this.file = join(dir, `${encodeURIComponent(model)}.json`);
  }

  /** Every match in it, oldest first. A notebook that is there and cannot
   * be read is an error: the next match would write over it. */
  read(): Entry[] {
    let raw: string;
    try {
      raw = readFileSync(this.file, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) {
      throw new Error(`${this.file} is not a list of matches`);
    }
    return entries as Entry[];
  }

  add(entry: Entry): void {
    const entries = [...this.read(), entry];
    mkdirSync(join(this.file, '..'), {recursive: true});
    writeFileSync(this.file, `${JSON.stringify(entries, null, 2)}\n`);
  }
}

/** The notebook as a part of the rules; nothing while it is empty. */
export function lessonsText(entries: readonly Entry[]): string {
  if (entries.length === 0) return '';
  const matches = entries
    .slice(-MATCHES_READ)
    .map(e =>
      [
        `Against ${e.rival}, map ${e.seed} of size ${e.mapSize}: ${e.result} at ${e.ended}.`,
        ...e.lessons.map(l => `- ${l}`),
      ].join('\n'),
    );
  return `\n\n# Your notes from earlier matches
You wrote these after matches you played, oldest first. Each comes from one match, so weigh them by the result and by how often they agree, and drop what this match proves wrong.

${matches.join('\n\n')}`;
}

const MILESTONES: readonly (readonly [Milestone, string])[] = [
  ['tierII', 'tier 2'],
  ['firstPigIron', 'first pig iron'],
  ['firstSpearForged', 'first spear forged'],
  ['castle', 'castle'],
  ['firstSoldierLost', 'first soldier lost'],
  ['firstBuildingRazed', 'first building lost'],
  ['defeated', 'defeated'],
];

export function resultFor(match: AiMatch, seat: number): Entry['result'] {
  const {state, winner} = match.world.outcome;
  // A match nobody won in time is lost by both, or sitting still would be
  // the safe way to play.
  if (state !== Match.over) return 'lost on time';
  if (winner < 0) return 'drawn';
  return winner === seat ? 'won' : 'lost';
}

/** What a seat is told when the match is over: with nothing left to hide,
 * the truth about both sides. */
export function debriefText(
  match: AiMatch,
  seat: number,
  generals: ReadonlyMap<number, General>,
): string {
  const side = (id: number): string => {
    const {milestones} = match.seats[id]!;
    const reached = MILESTONES.filter(([m]) => milestones[m] !== undefined)
      .map(([m, name]) => `${name} ${clock(milestones[m]!)}`)
      .join(', ');
    const orders = generals.get(id)?.orders;
    return [
      townText(match.world, id, match.seats[id]!),
      `Timeline: ${reached || 'nothing reached'}.`,
      ...(orders ? [`Final orders: ${JSON.stringify(orders)}`] : []),
    ].join('\n');
  };
  const result = {
    'won': 'You won',
    'lost': 'You lost',
    'drawn': 'Both sides fell together, a draw,',
    'lost on time': 'Time ran out with no winner, so you both lost,',
  }[resultFor(match, seat)];
  return `# The match is over
${result} at ${clock(match.world.tick)}.
## Your domain at the end
${side(seat)}
## Your rival at the end, as it really was
${side(1 - seat)}

Write down what you would want to know before your next match. It will be on another map and perhaps against another rival, and these notes are all you will remember. Say what to do and when, with the numbers that mattered here, and what it was about this match that shows it. Leave out what the rules already say. If you cannot tell whether something helped, say so.`;
}
