import {describe, expect, it} from 'vitest';
import {DEFAULT_SETTINGS, parseSettings} from './viewSettings.ts';

describe('parseSettings', () => {
  it('reads back what was stored', () => {
    const held = {showFps: true, captureMouse: false};
    expect(parseSettings(JSON.stringify(held))).toEqual(held);
  });

  it('drops a look, which was once chosen here', () => {
    const held = {showFps: true, look: 'print', captureMouse: true};
    expect(parseSettings(JSON.stringify(held))).toEqual({
      showFps: true,
      captureMouse: true,
    });
  });

  it('takes the defaults for what is missing or wrong', () => {
    for (const stored of [null, '', 'nonsense', 'null', '7', '{}']) {
      expect(parseSettings(stored)).toEqual(DEFAULT_SETTINGS);
    }
    expect(
      parseSettings('{"showFps":"yes","captureMouse":3,"soft":true}'),
    ).toEqual(DEFAULT_SETTINGS);
  });
});
