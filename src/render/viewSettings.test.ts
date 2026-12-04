import {describe, expect, it} from 'vitest';
import {
  DEFAULT_SETTINGS,
  parseSettings,
  pixelRatioOf,
  softens,
} from './viewSettings.ts';

describe('parseSettings', () => {
  it('reads back what was stored', () => {
    const held = {soft: true, showFps: true};
    expect(parseSettings(JSON.stringify(held))).toEqual(held);
  });

  it('takes the defaults for what is missing or wrong', () => {
    for (const stored of [null, '', 'nonsense', 'null', '7', '{}']) {
      expect(parseSettings(stored)).toEqual(DEFAULT_SETTINGS);
    }
    expect(parseSettings('{"soft":"yes","showFps":true}')).toEqual({
      ...DEFAULT_SETTINGS,
      showFps: true,
    });
  });
});

describe('pixelRatioOf', () => {
  it('draws a dense screen at two, or at one and a half when soft', () => {
    expect(pixelRatioOf(DEFAULT_SETTINGS, 3)).toBe(2);
    expect(pixelRatioOf(DEFAULT_SETTINGS, 2)).toBe(2);
    expect(pixelRatioOf({...DEFAULT_SETTINGS, soft: true}, 2)).toBe(1.5);
  });

  it('never draws more than the screen has', () => {
    expect(pixelRatioOf(DEFAULT_SETTINGS, 1)).toBe(1);
    expect(pixelRatioOf({...DEFAULT_SETTINGS, soft: true}, 1)).toBe(1);
    expect(softens(1)).toBe(false);
    expect(softens(2)).toBe(true);
  });
});
