import {describe, expect, it} from 'vitest';
import {DEFAULT_SETTINGS, LOOKS, parseSettings} from './viewSettings.ts';

describe('parseSettings', () => {
  it('reads back what was stored', () => {
    const held = {
      showFps: true,
      look: 'print',
      captureMouse: false,
      shareReplays: false,
    };
    expect(parseSettings(JSON.stringify(held))).toEqual(held);
  });

  it('offers two looks: floating and the woodblock print', () => {
    expect(LOOKS).toEqual(['float', 'print']);
    for (const look of LOOKS) {
      const held = {
        showFps: false,
        look,
        captureMouse: true,
        shareReplays: true,
      };
      expect(parseSettings(JSON.stringify(held))).toEqual(held);
    }
  });

  it('reads a look no longer offered as the default', () => {
    for (const look of ['scroll', 'lacquer']) {
      const held = {
        showFps: true,
        look,
        captureMouse: true,
        shareReplays: true,
      };
      expect(parseSettings(JSON.stringify(held))).toEqual({
        ...held,
        look: DEFAULT_SETTINGS.look,
      });
    }
  });

  it('sends replays for settings stored before the choice existed', () => {
    // The shelf was filled before there was a setting to refuse it, so a
    // browser that never saw the choice keeps the behaviour it had, now
    // with the start menu saying so.
    const old = {showFps: true, look: 'print', captureMouse: false};
    expect(parseSettings(JSON.stringify(old)).shareReplays).toBe(true);
  });

  it('keeps a refusal to share when a pulled value does not say', () => {
    // An older build, in another tab or on another device, writes the
    // settings without the field. Read with the default, that would turn
    // sharing back on behind the player's back.
    const older = JSON.stringify({showFps: true, look: 'print'});
    const refused = {...DEFAULT_SETTINGS, shareReplays: false};
    expect(parseSettings(older, refused).shareReplays).toBe(false);
    expect(parseSettings('{"shareReplays":true}', refused).shareReplays).toBe(
      true,
    );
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
