/**
 * How a match is decided. So far submission (submission.ts); conquest,
 * prestige and campaign objectives are wave 4.
 */
import * as K from '../ids/commandKindEnum.ts';
import {
  applyAnswerSubmission,
  harvestsSlice,
  streaksSlice,
  tickSubmission,
  tributeSlice,
} from './submission.ts';
import type {System} from './system.ts';

export function victorySystem(): System {
  return {
    name: 'victory',
    slices: [harvestsSlice, streaksSlice, tributeSlice],
    commands: {[K.answerSubmission]: applyAnswerSubmission},
    tick: tickSubmission,
  };
}
