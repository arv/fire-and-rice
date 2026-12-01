import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createBlankMap} from './editorMap.ts';
import {exportName, matchesSlot} from './files.ts';
import {saveMapAs} from './storage.ts';

describe('exportName', () => {
  it('keeps letters of any script and drops what a path cannot hold', () => {
    expect(exportName(' River fork ')).toBe('River_fork.map.json');
    expect(exportName('川中島')).toBe('川中島.map.json');
    expect(exportName('../..')).toBe('_.map.json');
    expect(exportName('  ')).toBe('map.map.json');
  });
});

describe('matchesSlot', () => {
  beforeEach(() => {
    const held = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => held.get(k) ?? null,
      setItem: (k: string, v: string) => void held.set(k, v),
      removeItem: (k: string) => void held.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is true only while the slot holds the map as it stands', () => {
    const state = createBlankMap({size: 64, players: 2});
    state.name = 'Mine';
    expect(matchesSlot(state, null)).toBe(false);
    expect(matchesSlot(state, 'Mine')).toBe(false);
    saveMapAs('Mine', state);
    expect(matchesSlot(state, 'Mine')).toBe(true);
    state.map.height[0] = 1;
    expect(matchesSlot(state, 'Mine')).toBe(false);
  });
});
