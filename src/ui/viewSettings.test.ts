import {describe, expect, it} from 'vitest';
import {DEFAULT_SETTINGS, LOOKS, parseSettings} from './viewSettings.ts';

describe('parseSettings', () => {
  it('reads back what was stored', () => {
    const held = {showFps: true, look: 'print', captureMouse: false};
    expect(parseSettings(JSON.stringify(held))).toEqual(held);
  });

  it('offers two looks: floating and the woodblock print', () => {
    expect(LOOKS).toEqual(['float', 'print']);
    for (const look of LOOKS) {
      const held = {showFps: false, look, captureMouse: true};
      expect(parseSettings(JSON.stringify(held))).toEqual(held);
    }
  });

  it('reads a look no longer offered as the default', () => {
    for (const look of ['scroll', 'lacquer']) {
      const held = {showFps: true, look, captureMouse: true};
      expect(parseSettings(JSON.stringify(held))).toEqual({
        ...held,
        look: DEFAULT_SETTINGS.look,
      });
    }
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
