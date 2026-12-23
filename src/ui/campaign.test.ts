import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  completedMissions,
  markMissionComplete,
} from '../account/campaignProgress';
import type {MissionDef} from '../sim/defs/missions';
import {campaignRows} from './campaign';

const KEY = 'sengoku-campaign';
const stored = new Map<string, string>();

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => stored.get(k) ?? null,
    setItem: (k: string, v: string) => stored.set(k, v),
    removeItem: (k: string) => stored.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

// Ids as a second campaign's would be: not from 0.
const defs = ['one', 'two', 'three'].map((key, at) => ({
  id: at + 6,
  def: {key, name: key, tagline: ''} as MissionDef,
}));

const open = (): boolean[] =>
  campaignRows(defs, completedMissions()).map(r => r.open);

describe('campaign progress', () => {
  it('opens the first mission only, to begin with', () => {
    expect(open()).toEqual([true, false, false]);
  });

  it('opens the next as each is won, and remembers each once', () => {
    markMissionComplete('one');
    markMissionComplete('one');
    expect(open()).toEqual([true, true, false]);
    expect(JSON.parse(stored.get(KEY)!)).toEqual(['one']);
    expect(campaignRows(defs, completedMissions())[0]!.done).toBe(true);
  });

  it('keeps a won mission open even where the one before is not', () => {
    markMissionComplete('three');
    expect(open()).toEqual([true, false, true]);
  });

  it('reads rubbish in storage as a campaign not begun', () => {
    for (const raw of ['not json', '{"a":1}', '[1,2]']) {
      stored.set(KEY, raw);
      expect([...completedMissions()]).toEqual([]);
    }
  });

  it('survives storage that refuses', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
    });
    expect(() => markMissionComplete('one')).not.toThrow();
    expect(open()).toEqual([true, false, false]);
  });
});
