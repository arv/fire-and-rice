/** The player's settings for the picture, the mouse and the replay shelf,
 * remembered in this browser, and for a signed-in player in their account
 * (account/sync.ts). */
import {createSignal} from 'solid-js';
import {SETTING_KEYS} from '../protocol/sync.ts';
import {onSettingPulled, readSetting, writeSetting} from './syncStore.ts';

export interface ViewSettings {
  /** Show how many frames a second are being drawn. */
  showFps: boolean;
  /** Lock the mouse to the game in full screen, and draw its cursor
   * (input/mouseCapture.ts). */
  captureMouse: boolean;
  /** Send each finished match's replay to the public replay shelf
   * (account/replayUpload.ts). On unless the player turns it off: the start
   * menu and the replay notice (ReplayNotice.tsx) say what it sends. */
  shareReplays: boolean;
}

export const SETTINGS_KEY = SETTING_KEYS.view;

export const DEFAULT_SETTINGS: ViewSettings = {
  showFps: false,
  captureMouse: true,
  shareReplays: true,
};

/**
 * What was stored, with anything missing or wrong left at its default,
 * except whether replays are shared, which is left as `current` has it
 * (the settings in force). An older build writes the settings without that
 * field, and read with the default it would turn sharing back on for a
 * player who turned it off.
 */
export function parseSettings(
  stored: string | null,
  current: ViewSettings = DEFAULT_SETTINGS,
): ViewSettings {
  let held: Partial<Record<keyof ViewSettings, unknown>> = {};
  try {
    const read: unknown = JSON.parse(stored ?? '{}');
    if (read && typeof read === 'object') held = read;
  } catch {
    // Not ours, or cut short: the defaults serve.
  }
  const {showFps, captureMouse, shareReplays} = held;
  return {
    showFps: typeof showFps === 'boolean' ? showFps : DEFAULT_SETTINGS.showFps,
    captureMouse:
      typeof captureMouse === 'boolean'
        ? captureMouse
        : DEFAULT_SETTINGS.captureMouse,
    shareReplays:
      typeof shareReplays === 'boolean' ? shareReplays : current.shareReplays,
  };
}

const [settings, setSignal] = createSignal<ViewSettings>(
  parseSettings(readSetting(SETTINGS_KEY)),
);
onSettingPulled(SETTINGS_KEY, value =>
  setSignal(parseSettings(value, settings())),
);

export const viewSettings = settings;

export function changeViewSettings(change: Partial<ViewSettings>): void {
  const next = {...settings(), ...change};
  setSignal(next);
  writeSetting(SETTINGS_KEY, JSON.stringify(next));
}

/** The frame counter always shows with ?admin in the address. */
const ADMIN = new URLSearchParams(globalThis.location?.search).has('admin');

/** Whether the frame counter is shown, in a match and on the start screen. */
export const fpsShown = (): boolean => ADMIN || settings().showFps;
