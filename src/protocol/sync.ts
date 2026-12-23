/**
 * Settings and campaign progress on the wire (docs/login.md, "Syncing"):
 * what the sync routes take and answer, and the bounds on both. The bounds
 * are the server's to enforce (server/worker/syncRoutes.ts); the client
 * keeps to them anyway.
 */

/** The request header naming the account whose local store a sync request
 * came from. The server refuses (409) one that is not the session's. */
export const ACCOUNT_HEADER = 'x-account';

/** The settings that follow a player between devices: the view settings
 * (src/account/viewSettings.ts) and the sound settings (src/audio/settings.ts),
 * by the keys localStorage keeps them under. */
export const SETTING_KEYS = {view: 'serf-view', audio: 'serf-audio'} as const;

export type SettingKey = (typeof SETTING_KEYS)[keyof typeof SETTING_KEYS];

const SETTINGS: readonly string[] = Object.values(SETTING_KEYS);

export function isSettingKey(key: string): key is SettingKey {
  return SETTINGS.includes(key);
}

/** The most bytes of JSON one setting's value may run to. */
export const SETTING_MAX_BYTES = 4096;

/** Every mission the campaign defines, by the key its progress is kept
 * under (MissionDef.key in src/sim/defs/missions.ts, which a test holds
 * this to): listed here so that the Worker need not load the missions. */
export const MISSION_KEYS: readonly string[] = [
  'valley',
  'lean',
  'iron',
  'harvest',
  'province',
  'road',
  'crow-raid',
  'crow-hollow',
  'crow-pass',
  'crow-hinoki',
  'crow-harvest',
];

export function isMissionKey(key: string): boolean {
  return MISSION_KEYS.includes(key);
}

/** GET /api/settings: each setting the account has, its value as the JSON
 * it was sent as, and when the server took it. */
export interface SettingsBody {
  settings: {key: string; value: string; updatedAt: number}[];
}

/** GET /api/campaign: each mission won on any device. */
export interface CampaignBody {
  missions: {mission: string; doneAt: number}[];
}
