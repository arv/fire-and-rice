import {describe, expect, it} from 'vitest';
import {DEFAULT_SETTINGS, gainOf, parseSettings} from './settings.ts';

describe('parseSettings', () => {
  it('reads back what was stored', () => {
    const held = {volume: 0.25, muted: true, ambience: false};
    expect(parseSettings(JSON.stringify(held))).toEqual(held);
  });

  it('takes the defaults for what is missing or wrong', () => {
    for (const stored of [null, '', 'nonsense', 'null', '7', '{}']) {
      expect(parseSettings(stored)).toEqual(DEFAULT_SETTINGS);
    }
    expect(parseSettings('{"volume":9,"muted":"yes"}')).toEqual({
      ...DEFAULT_SETTINGS,
      volume: 1,
    });
  });
});

describe('gainOf', () => {
  it('is silent when muted and squares the slider', () => {
    expect(gainOf({...DEFAULT_SETTINGS, muted: true})).toBe(0);
    expect(gainOf({...DEFAULT_SETTINGS, volume: 0.5})).toBe(0.25);
  });
});
