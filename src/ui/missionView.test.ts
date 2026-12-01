import {describe, expect, it} from 'vitest';
import type {MissionDef} from '../sim/defs/missions';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import {objectiveRows} from './missionView';

const def = {
  objectives: [
    {
      label: 'Charcoal',
      advice: 'A kiln burns logs.',
      goal: {kind: 'stored', good: GoodId.charcoal, count: 8},
    },
    {label: 'Domain', goal: {kind: 'tier', tier: Tier.domain}},
    {label: 'Win', goal: {kind: 'rivalsBeaten'}},
  ],
} as unknown as MissionDef;

const snap = {
  id: 0,
  done: [false, false, false],
  progress: [
    {have: 3, want: 8},
    {have: 1, want: 2},
    {have: 0, want: 1},
  ],
};

describe('the checklist', () => {
  it('counts only where there is something to count', () => {
    expect(objectiveRows(def, snap).map(r => r.count)).toEqual([
      '3 / 8',
      null,
      null,
    ]);
  });

  it('drops the count and the advice once an objective is met', () => {
    const [row] = objectiveRows(def, {...snap, done: [true, false, false]});
    expect(row).toEqual({
      label: 'Charcoal',
      done: true,
      count: null,
      advice: null,
    });
  });

  it('lists everything before the first frame arrives', () => {
    const rows = objectiveRows(def, null);
    expect(rows.map(r => r.label)).toEqual(['Charcoal', 'Domain', 'Win']);
    expect(rows.every(r => !r.done && r.count === null)).toBe(true);
    expect(rows[0]!.advice).toBe('A kiln burns logs.');
  });
});
