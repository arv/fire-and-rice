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
}

/** In id order. */
export const DIFFICULTY_DEFS: readonly DifficultyDef[] = [
  {
    id: D.easy,
    key: 'easy',
    name: 'Easy',
    earliestAttackTick: minutes(30),
    plansForSeasons: false,
  },
  {
    id: D.normal,
    key: 'normal',
    name: 'Normal',
    earliestAttackTick: 0,
    plansForSeasons: false,
  },
  {
    id: D.hard,
    key: 'hard',
    name: 'Hard',
    earliestAttackTick: 0,
    plansForSeasons: true,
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
