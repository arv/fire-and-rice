/**
 * The first sign-in on a device a guest has played on (docs/login.md,
 * "Syncing"): asked once per account and device whether this device's
 * guest data goes into the account. Yes copies it into the account's local
 * copy, marked for the server, which the next sync uploads; no leaves it as
 * the guest's. Only the guest's data is ever offered, never another
 * account's, and either way the guest's copy stays.
 *
 * What is offered today is the settings and the campaign progress; the
 * question is worded for everything a guest keeps, so that saves and
 * replays (steps 3 and 4) join it without a second one.
 */
import {stashGet, stashSet} from '../app/stash';
import {SETTING_KEYS} from '../protocol/sync';
import {CAMPAIGN_KEY, mergeMissions, missionsAt} from '../ui/campaign';
import {accountKey, activeAccountId} from './activeAccount';
import {adoptSetting, queueMission} from './syncStore';

/** Set, under the account's prefix, once the question is answered. */
const ANSWERED = 'guest-data-answered';

/** Whether to ask: an account's page, not asked on this device before,
 * with a guest's data here to offer. */
export function guestDataOffered(): boolean {
  if (activeAccountId() === null) return false;
  if (stashGet('local', accountKey(ANSWERED)) !== null) return false;
  return (
    Object.values(SETTING_KEYS).some(k => stashGet('local', k) !== null) ||
    missionsAt(CAMPAIGN_KEY).size > 0
  );
}

/** The answer. Yes: the guest's settings replace the account's (they are
 * the newest write, and go up as such), and the guest's missions join the
 * account's. Answers whether the answer was kept: where storage is denied
 * it is not, and the question comes again. */
export function answerGuestData(keep: boolean): boolean {
  if (activeAccountId() === null) return false;
  if (keep) {
    for (const key of Object.values(SETTING_KEYS)) {
      const value = stashGet('local', key);
      if (value !== null) adoptSetting(key, value);
    }
    const missions = missionsAt(CAMPAIGN_KEY);
    mergeMissions(missions);
    // All of them: the account may lack one this device's copy has.
    for (const mission of missions) queueMission(mission);
  }
  return stashSet('local', accountKey(ANSWERED), keep ? 'kept' : 'declined');
}
