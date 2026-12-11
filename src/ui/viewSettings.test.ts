import {describe, expect, it} from 'vitest';
import {DEFAULT_SETTINGS, LOOKS, parseSettings} from './viewSettings.ts';

describe('parseSettings', () => {
  it('reads back what was stored', () => {
    const held = {showFps: true, look: 'scroll', captureMouse: true};
    expect(parseSettings(JSON.stringify(held))).toEqual(held);
  });

  it('knows every look it offers, the woodblock print too', () => {
    for (const look of LOOKS) {
      const held = {showFps: false, look, captureMouse: true};
      expect(parseSettings(JSON.stringify(held))).toEqual(held);
    }
    expect(LOOKS).toContain('print');
  });

  it('takes the defaults for what is missing or wrong', () => {
    for (const stored of [null, '', 'nonsense', 'null', '7', '{}']) {
      expect(parseSettings(stored)).toEqual(DEFAULT_SETTINGS);
    }
    expect(
      parseSettings('{"showFps":"yes","look":"neon","soft":true}'),
    ).toEqual(DEFAULT_SETTINGS);
  });
});
