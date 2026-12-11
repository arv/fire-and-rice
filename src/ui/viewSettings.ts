/** The player's picture settings, remembered in this browser. */
import {createSignal} from 'solid-js';
import {stashGet, stashSet} from '../app/stash.ts';

/** What the match's interface is made of: words floating on the map
 * (float.css), a painted scroll of paper and ink (scroll.css), or plates of
 * black lacquer with a gold hairline (lacquer.css), or an Edo woodblock
 * print: indigo blocks, washi cards and one vermilion (print.css). */
export type Look = 'float' | 'scroll' | 'lacquer' | 'print';

export const LOOKS: readonly Look[] = ['float', 'scroll', 'lacquer', 'print'];

export interface ViewSettings {
  /** Show how many frames a second are being drawn. */
  showFps: boolean;
  look: Look;
  /** Lock the mouse to the game in full screen, and draw its cursor
   * (input/mouseCapture.ts). */
  captureMouse: boolean;
}

export const SETTINGS_KEY = 'serf-view';

export const DEFAULT_SETTINGS: ViewSettings = {
  showFps: false,
  look: 'float',
  captureMouse: true,
};

/** What was stored, with anything missing or wrong left at its default. */
export function parseSettings(stored: string | null): ViewSettings {
  let held: Partial<Record<keyof ViewSettings, unknown>> = {};
  try {
    const read: unknown = JSON.parse(stored ?? '{}');
    if (read && typeof read === 'object') held = read;
  } catch {
    // Not ours, or cut short: the defaults serve.
  }
  const {showFps, look, captureMouse} = held;
  return {
    showFps: typeof showFps === 'boolean' ? showFps : DEFAULT_SETTINGS.showFps,
    look: LOOKS.find(known => known === look) ?? DEFAULT_SETTINGS.look,
    captureMouse:
      typeof captureMouse === 'boolean'
        ? captureMouse
        : DEFAULT_SETTINGS.captureMouse,
  };
}

const [settings, setSignal] = createSignal<ViewSettings>(
  parseSettings(stashGet('local', SETTINGS_KEY)),
);

export const viewSettings = settings;

export function changeViewSettings(change: Partial<ViewSettings>): void {
  const next = {...settings(), ...change};
  setSignal(next);
  stashSet('local', SETTINGS_KEY, JSON.stringify(next));
}

/** The frame counter always shows with ?admin in the address. */
const ADMIN = new URLSearchParams(globalThis.location?.search).has('admin');

/** Whether the frame counter is shown, in a match and on the start screen. */
export const fpsShown = (): boolean => ADMIN || settings().showFps;
