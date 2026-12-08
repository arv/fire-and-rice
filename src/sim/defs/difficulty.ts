/** Computer seat strength (hand-off section 11). The AI itself is wave 3. */
import * as D from '../ids/difficultyEnum.ts';
import type {DifficultyId} from '../ids/types.ts';
import {minutes} from './time.ts';

export interface DifficultyDef {
  id: DifficultyId;
  key: 'easy' | 'normal' | 'hard';
  name: string;
  /** No attack before this tick. */
  earliestAttackTick: number;
  plansForSeasons: boolean;
  /** How it plays, in one plain line, for the lobby. */
  summary: string;
}

/** Easy's time before its first attack. */
const EASY_PEACE = minutes(30);

/** In id order. */
export const DIFFICULTY_DEFS: readonly DifficultyDef[] = [
  {
    id: D.easy,
    key: 'easy',
    name: 'Easy',
    earliestAttackTick: EASY_PEACE,
    plansForSeasons: false,
    summary: `Builds slowly, keeps a small army and never attacks in the first ${EASY_PEACE / minutes(1)} minutes.`,
  },
  {
    id: D.normal,
    key: 'normal',
    name: 'Normal',
    earliestAttackTick: 0,
    plansForSeasons: false,
    summary:
      'Builds a full town. Attacks the weakest building it sees once strong enough.',
  },
  {
    id: D.hard,
    key: 'hard',
    name: 'Hard',
    earliestAttackTick: 0,
    plansForSeasons: true,
    summary:
      'Expands fast, saves rice for winter, attacks farmer armies in autumn, fires muskets on dry days and besieges castles.',
  },
];

export const DIFFICULTY_IDS: readonly DifficultyId[] = DIFFICULTY_DEFS.map(
  d => d.id,
);

export function difficultyDef(id: DifficultyId): DifficultyDef {
  return DIFFICULTY_DEFS[id - 1]!;
}

/** The id for a word off a URL or the lobby; undefined if it names none. */
export function parseDifficultyId(raw: unknown): DifficultyId | undefined {
  return DIFFICULTY_DEFS.find(d => d.key === raw)?.id;
}
