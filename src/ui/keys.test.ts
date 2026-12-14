import {readdirSync, readFileSync} from 'node:fs';
import {describe, expect, it, vi} from 'vitest';
import {keys, onMac} from './keys';

describe('keys', () => {
  it('spells a chord as a PC keyboard is marked', () => {
    expect(keys('Alt+Enter', false)).toBe('Alt+Enter');
    expect(keys('Mod+Z', false)).toBe('Ctrl+Z');
    expect(keys('Mod+Shift+Z', false)).toBe('Ctrl+Shift+Z');
    expect(keys('Ctrl+3', false)).toBe('Ctrl+3');
  });

  it('spells a chord as a Mac keyboard is marked, in its order', () => {
    expect(keys('Alt+Enter', true)).toBe('⌥↩');
    expect(keys('Mod+Z', true)).toBe('⌘Z');
    expect(keys('Mod+Shift+Z', true)).toBe('⇧⌘Z');
    expect(keys('Shift+Mod+Z', true)).toBe('⇧⌘Z');
    expect(keys('Mod+Alt+Shift+Ctrl+K', true)).toBe('⌃⌥⇧⌘K');
    // Control is its own key on a Mac, not ⌘.
    expect(keys('Ctrl+3', true)).toBe('⌃3');
  });

  it.each(['A', '[ ]', 'B A', 'Esc', 'Space', '+', 'Page+Up'])(
    'leaves %s, which has no modifier, as it is',
    key => {
      expect(keys(key, false)).toBe(key);
      expect(keys(key, true)).toBe(key);
    },
  );

  it('knows a Mac, an iPad and an iPhone by their platform', () => {
    for (const platform of ['MacIntel', 'iPad', 'iPhone']) {
      expect(onMac({platform})).toBe(true);
    }
    for (const platform of ['Win32', 'Linux x86_64', '']) {
      expect(onMac({platform})).toBe(false);
    }
  });

  it('is no Mac where there is no navigator', () => {
    // Node has a navigator of its own, with the host's platform, so take it
    // away: the default is the page's navigator, and here there is none.
    vi.stubGlobal('navigator', undefined);
    try {
      expect(onMac()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

const SRC = new URL('../', import.meta.url);

/** The .ts and .tsx files under src, but tests, as paths from src. */
function sources(): string[] {
  return readdirSync(SRC, {recursive: true, encoding: 'utf8'}).filter(
    f => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f),
  );
}

describe('a shortcut in the UI', () => {
  // A shortcut is written as on a PC, with Mod for Ctrl or ⌘, and keys()
  // spells it, so that a Mac and a PC each see only their own keys.
  it.each([
    [
      'keycap spelled for one keyboard',
      /shortcut:\s*['`"][^'`"]*(?:[⌃⌥⇧⌘↩]|Ctrl\/)/,
    ],
    [
      '<kbd> that names a modifier itself',
      /<kbd>\s*(?:Ctrl|Alt|Cmd|Option|[⌃⌥⇧⌘])/,
    ],
    [
      'words that name Ctrl or Alt without keys()',
      /text:\s*['`"][^'`"]*\b(?:Ctrl|Alt)\+/,
    ],
  ])('has no %s', (_, spelled) => {
    const offenders = sources().filter(f =>
      spelled.test(readFileSync(new URL(f, SRC), 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
