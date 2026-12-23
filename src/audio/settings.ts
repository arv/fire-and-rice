/** The player's sound settings, remembered in this browser, and for a
 * signed-in player in their account (account/sync.ts). */
import {createSignal} from 'solid-js';
import {
  onSettingPulled,
  readSetting,
  writeSetting,
} from '../account/syncStore.ts';
import {SETTING_KEYS} from '../protocol/sync.ts';

export interface AudioSettings {
  /** The slider's place, 0 to 1. */
  volume: number;
  muted: boolean;
  /** Wind, water, rain, birds and crickets. */
  ambience: boolean;
}

export const SETTINGS_KEY = SETTING_KEYS.audio;

export const DEFAULT_SETTINGS: AudioSettings = {
  volume: 0.7,
  muted: false,
  ambience: true,
};

/** What was stored, with anything missing or wrong left at its default. */
export function parseSettings(stored: string | null): AudioSettings {
  let held: Partial<Record<keyof AudioSettings, unknown>> = {};
  try {
    const read: unknown = JSON.parse(stored ?? '{}');
    if (read && typeof read === 'object') held = read;
  } catch {
    // Not ours, or cut short: the defaults serve.
  }
  const {volume, muted, ambience} = held;
  return {
    volume:
      typeof volume === 'number' && Number.isFinite(volume)
        ? Math.max(0, Math.min(1, volume))
        : DEFAULT_SETTINGS.volume,
    muted: typeof muted === 'boolean' ? muted : DEFAULT_SETTINGS.muted,
    ambience:
      typeof ambience === 'boolean' ? ambience : DEFAULT_SETTINGS.ambience,
  };
}

/** The gain a slider's place stands for: loudness is heard by ratio, so the
 * slider is squared to feel even along its length. */
export function gainOf(settings: AudioSettings): number {
  return settings.muted ? 0 : settings.volume * settings.volume;
}

const [settings, setSignal] = createSignal<AudioSettings>(
  parseSettings(readSetting(SETTINGS_KEY)),
);
const watchers = new Set<(next: AudioSettings) => void>();

export const audioSettings = settings;

function show(next: AudioSettings): void {
  setSignal(next);
  for (const watcher of watchers) watcher(next);
}

onSettingPulled(SETTINGS_KEY, value => show(parseSettings(value)));

export function changeAudioSettings(change: Partial<AudioSettings>): void {
  const next = {...settings(), ...change};
  writeSetting(SETTINGS_KEY, JSON.stringify(next));
  show(next);
}

/** Hear of every change; returns what stops that. */
export function onAudioSettings(
  watcher: (next: AudioSettings) => void,
): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}
