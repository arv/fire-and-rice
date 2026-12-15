/**
 * The first sign-in on a device a guest has played on (docs/login.md,
 * "Syncing"): asked once per account and device whether this device's
 * guest data goes into the account. Yes copies it into the account's local
 * copy, marked for the server, which the next sync uploads; no leaves it as
 * the guest's. Only the guest's data is ever offered, never another
 * account's, and either way the guest's copy stays.
 *
 * What is offered is the settings, the campaign progress and the saved
 * games; replays join them at step 4.
 */
import {copyGuestSaves, guestHasSaves} from '../app/saveStore';
import {stashGet, stashSet} from '../app/stash';
import {SETTING_KEYS} from '../protocol/sync';
import {CAMPAIGN_KEY, mergeMissions, missionsAt} from '../ui/campaign';
import {accountKey, activeAccountId} from './activeAccount';
import {adoptSetting, queueMission} from './syncStore';

/** Set, under the account's prefix, once the question is answered: for
 * settings and progress, and, since saved games joined it (step 3), for
 * those apart. An account that answered before is asked once more, about
 * its saves alone. */
const ANSWERED = 'guest-data-answered';
const SAVES_ANSWERED = 'guest-saves-answered';

/** What a guest has here that the account has yet to be asked about. */
export interface GuestOffer {
  /** Settings or campaign progress. */
  play: boolean;
  saves: boolean;
}

function unanswered(key: string): boolean {
  return stashGet('local', accountKey(key)) === null;
}

/** Whether to ask, and about what: an account's page, with a guest's data
 * here it has not been asked about on this device. Null: nothing to ask. */
export async function guestDataOffered(): Promise<GuestOffer | null> {
  if (activeAccountId() === null) return null;
  const play =
    unanswered(ANSWERED) &&
    (Object.values(SETTING_KEYS).some(k => stashGet('local', k) !== null) ||
      missionsAt(CAMPAIGN_KEY).size > 0);
  const saves = unanswered(SAVES_ANSWERED) && (await guestHasSaves()) === true;
  return play || saves ? {play, saves} : null;
}

/** The answer, for what was offered. Yes: the guest's settings replace the
 * account's (they are the newest write, and go up as such), the guest's
 * missions join the account's, and each guest save is copied in as a new
 * file, which the next sync uploads. Answers whether the answer was kept:
 * where storage is denied it is not, and the question comes again. */
export async function answerGuestData(
  keep: boolean,
  offer: GuestOffer,
): Promise<boolean> {
  if (activeAccountId() === null) return false;
  if (keep && offer.play) {
    for (const key of Object.values(SETTING_KEYS)) {
      const value = stashGet('local', key);
      if (value !== null) adoptSetting(key, value);
    }
    const missions = missionsAt(CAMPAIGN_KEY);
    mergeMissions(missions);
    // All of them: the account may lack one this device's copy has.
    for (const mission of missions) queueMission(mission);
  }
  // A save that could not be copied keeps the saves question open, so it
  // is offered again; those copied are not copied twice (copyGuestSaves).
  // Not offered: answered only where there are none (unread, they are
  // offered once they can be read).
  const copied = offer.saves
    ? !keep || (await copyGuestSaves()) === 0
    : (await guestHasSaves()) === false;
  const answer = keep ? 'kept' : 'declined';
  // Asked about one part, the other had nothing to offer: answered too.
  return [ANSWERED, ...(copied ? [SAVES_ANSWERED] : [])].every(
    key => !unanswered(key) || stashSet('local', accountKey(key), answer),
  );
}
