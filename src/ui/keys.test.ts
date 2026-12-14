import {describe, expect, it} from 'vitest';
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
    expect(onMac(undefined)).toBe(false);
  });
});
