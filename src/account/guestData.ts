/**
 * The first sign-in on a device a guest has played on (docs/login.md,
 * "Syncing"): asked once per account and device whether this device's
 * guest data goes into the account. Yes copies it into the account's local
 * copy, marked for the server, which the next sync uploads; no leaves it as
 * the guest's. Only the guest's data is ever offered, never another
 * account's, and either way the guest's copy stays.
 *
 * What is offered is the settings, the campaign progress, the saved games
 * and the replays.
 */
import {stashGet, stashSet} from '../platform/stash';
import {SETTING_KEYS} from '../protocol/sync';
import {accountKey, activeAccountId} from './activeAccount';
import {CAMPAIGN_KEY, mergeMissions, missionsAt} from './campaignProgress';
import {copyGuestReplays, guestHasReplays} from './replayStore';
import {copyGuestSaves, guestHasSaves} from './saveStore';
import {adoptSetting, queueMission} from './syncStore';

/** Set, under the account's prefix, once the question is answered: for
 * settings and progress, and, since saved games (step 3) and replays
 * (step 4) joined it, for each of those apart. An account that answered
 * before is asked once more, about what joined since. */
const ANSWERED = 'guest-data-answered';

/** The guest's files of each kind on offer, and where their answer is
 * kept. */
const FILES = {
  saves: {
    answered: 'guest-saves-answered',
    has: guestHasSaves,
    copy: copyGuestSaves,
  },
  replays: {
    answered: 'guest-replays-answered',
    has: guestHasReplays,
    copy: copyGuestReplays,
  },
} as const;

type FileKey = keyof typeof FILES;
const FILE_KEYS = Object.keys(FILES) as FileKey[];

/** What a guest has here that the account has yet to be asked about. */
export interface GuestOffer {
  /** Settings or campaign progress. */
  play: boolean;
  saves: boolean;
  replays: boolean;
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
  const offer: GuestOffer = {play, saves: false, replays: false};
  for (const key of FILE_KEYS)
    offer[key] =
      unanswered(FILES[key].answered) && (await FILES[key].has()) === true;
  return offer.play || offer.saves || offer.replays ? offer : null;
}

/** The answer, for what was offered. Yes: the guest's settings replace the
 * account's (they are the newest write, and go up as such), the guest's
 * missions join the account's, and each guest save and replay is copied in
 * as a new file, which the next sync uploads. Answers whether the answer was kept:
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
  // A file that could not be copied keeps its kind's question open, so
  // it is offered again; those copied are not copied twice (copyGuest in
  // account/accountFiles.ts). Not offered: answered only where there are none
  // (unread, they are offered once they can be read).
  const answered = [ANSWERED];
  for (const key of FILE_KEYS) {
    const files = FILES[key];
    const done = offer[key]
      ? !keep || (await files.copy()) === 0
      : (await files.has()) === false;
    if (done) answered.push(files.answered);
  }
  const answer = keep ? 'kept' : 'declined';
  // Asked about one part, the others had nothing to offer: answered too.
  return answered.every(
    key => !unanswered(key) || stashSet('local', accountKey(key), answer),
  );
}
