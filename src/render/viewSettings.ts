/** The player's picture settings, remembered in this browser. */
import {createSignal} from 'solid-js';
import {stashGet, stashSet} from '../app/stash.ts';

export interface ViewSettings {
  /** Draw a dense screen at three pixels for every four: softer, and a
   * good deal less for the GPU to fill on a very large one. */
  soft: boolean;
  /** Show how many frames a second are being drawn. */
  showFps: boolean;
}

export const SETTINGS_KEY = 'serf-view';

export const DEFAULT_SETTINGS: ViewSettings = {
  soft: false,
  showFps: false,
};

/** The most pixels drawn for each of the page's, whatever the screen has. */
const FULL = 2;
const SOFT = 1.5;

/** What was stored, with anything missing or wrong left at its default. */
export function parseSettings(stored: string | null): ViewSettings {
  let held: Partial<Record<keyof ViewSettings, unknown>> = {};
  try {
    const read: unknown = JSON.parse(stored ?? '{}');
    if (read && typeof read === 'object') held = read;
  } catch {
    // Not ours, or cut short: the defaults serve.
  }
  const {soft, showFps} = held;
  return {
    soft: typeof soft === 'boolean' ? soft : DEFAULT_SETTINGS.soft,
    showFps: typeof showFps === 'boolean' ? showFps : DEFAULT_SETTINGS.showFps,
  };
}

/** How many pixels the picture is drawn at for each of the page's, on a
 * screen with `screen` of its own to each. */
export function pixelRatioOf(settings: ViewSettings, screen: number): number {
  return Math.min(screen, settings.soft ? SOFT : FULL);
}

/** Whether the softer picture would draw any fewer pixels on this screen. */
export function softens(screen: number): boolean {
  return screen > SOFT;
}

const [settings, setSignal] = createSignal<ViewSettings>(
  parseSettings(stashGet('local', SETTINGS_KEY)),
);
const watchers = new Set<(next: ViewSettings) => void>();

export const viewSettings = settings;

export function changeViewSettings(change: Partial<ViewSettings>): void {
  const next = {...settings(), ...change};
  setSignal(next);
  stashSet('local', SETTINGS_KEY, JSON.stringify(next));
  for (const watcher of watchers) watcher(next);
}

/** Hear of every change; returns what stops that. */
export function onViewSettings(
  watcher: (next: ViewSettings) => void,
): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}
