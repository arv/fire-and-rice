/** The player's picture settings, remembered in this browser. */
import {createSignal} from 'solid-js';
import {stashGet, stashSet} from '../app/stash.ts';

export interface ViewSettings {
  /** Show how many frames a second are being drawn. */
  showFps: boolean;
}

export const SETTINGS_KEY = 'serf-view';

export const DEFAULT_SETTINGS: ViewSettings = {
  showFps: false,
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
  const {showFps} = held;
  return {
    showFps: typeof showFps === 'boolean' ? showFps : DEFAULT_SETTINGS.showFps,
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
