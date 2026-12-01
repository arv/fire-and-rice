import {describe, expect, it} from 'vitest';
import {BUILDING_DEFS, buildingDef} from '../sim/defs/buildings';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as Tab from '../sim/ids/buildMenuTabEnum.ts';
import {splitAtKey} from '../ui/splitAtKey';
import {
  BUILD_CHORD_KEY,
  BUILD_KEYS,
  BUILD_TABS,
  buildKey,
  buildShortcut,
  chordStep,
} from './buildKeys';

const offered = BUILDING_DEFS.filter(d => d.buildable);

describe('the key table', () => {
  it('gives every building the menu offers a key, and no other', () => {
    expect(offered.filter(d => buildKey(d.id) === '').map(d => d.name)).toEqual(
      [],
    );
    expect(Object.keys(BUILD_KEYS)).toHaveLength(offered.length);
    expect(buildShortcut(B.headquarters)).toEqual([]);
  });

  it('has one tab for each of the menu’s, each with its own letter', () => {
    expect(new Set(BUILD_TABS.map(t => t.tab))).toEqual(
      new Set(Object.values(Tab)),
    );
    expect(BUILD_TABS).toHaveLength(Object.values(Tab).length);
    expect(new Set(BUILD_TABS.map(t => t.key)).size).toBe(BUILD_TABS.length);
    for (const d of offered) {
      expect(BUILD_TABS.some(t => t.tab === d.tab)).toBe(true);
    }
  });

  it('repeats no letter within a tab', () => {
    const seen = offered.map(d => `${d.tab} ${buildKey(d.id)}`);
    expect(new Set(seen).size).toBe(seen.length);
  });

  // The menu marks the letter inside the name: one that is not there would
  // show nothing at all.
  it('takes every letter from the name it picks', () => {
    for (const t of BUILD_TABS) {
      expect(splitAtKey(t.name, t.key), t.name).not.toBeNull();
    }
    for (const d of offered) {
      expect(splitAtKey(d.name, buildKey(d.id)), d.name).not.toBeNull();
    }
  });

  it('is capital letters only, and never the chord’s own', () => {
    const all = [...BUILD_TABS.map(t => t.key), ...Object.values(BUILD_KEYS)];
    for (const key of all) {
      expect(key).toMatch(/^[A-Z]$/);
      expect(key).not.toBe(BUILD_CHORD_KEY);
    }
  });

  it('spells out a building’s whole shortcut', () => {
    expect(buildShortcut(B.ricePaddy)).toEqual(['B', 'F', 'R']);
    expect(buildShortcut(B.castleTown)).toEqual(['B', 'T', 'C']);
  });
});

describe('a chord', () => {
  it('reaches every building by its own shortcut', () => {
    for (const d of offered) {
      const [, tabKey, key] = buildShortcut(d.id);
      expect(chordStep({tab: null}, tabKey!)).toEqual({
        kind: 'tab',
        tab: d.tab,
      });
      const step = chordStep({tab: d.tab}, key!);
      expect(step, d.name).toEqual({kind: 'building', building: d.id});
    }
  });

  it('reads a letter by where it is in the chord', () => {
    // S is the stable, the shrine, the smithy and the sake brewery.
    for (const [tab, name] of [
      [Tab.logistics, 'Stable'],
      [Tab.culture, 'Shrine'],
      [Tab.materials, 'Smithy'],
      [Tab.food, 'Sake brewery'],
    ] as const) {
      const step = chordStep({tab}, 'S');
      expect(step.kind === 'building' && buildingDef(step.building).name).toBe(
        name,
      );
    }
  });

  it('starts over on B, at either step', () => {
    expect(chordStep({tab: null}, 'B')).toEqual({kind: 'restart'});
    expect(chordStep({tab: Tab.food}, 'B')).toEqual({kind: 'restart'});
  });

  it('knows a stray letter', () => {
    expect(chordStep({tab: null}, 'Z')).toEqual({kind: 'stray'});
    expect(chordStep({tab: Tab.food}, 'W')).toEqual({kind: 'stray'});
  });
});
