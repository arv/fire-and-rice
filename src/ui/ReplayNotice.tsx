/**
 * What the game does with a finished match: it sends the replay to a
 * public shelf on the server (account/replayUpload.ts, server/worker/
 * replayShelf.ts), where it is kept and may be used to train the computer
 * players. A player is owed that in writing somewhere they will see it
 * before it happens, so the start page and the lobby say it in one line
 * (SharingLine) and open this for the rest, and the settings offer the same
 * switch beside it.
 *
 * The wording is the old field guide's License page (2775657e) where it
 * still holds, and corrected where the facts moved: the shelf lives in
 * Cloudflare's R2, keeps 500 replays, is readable by anyone at
 * /all-replays, and files roughly where each upload came from.
 *
 * The paragraph on pruning is the load-bearing one, and it says the
 * uncomfortable half out loud. The shelf drops its oldest replays, but
 * pruning one listing is not deletion: a replay can be copied off a public
 * shelf, and a game that has taught a model something cannot unteach it.
 * A notice that implied otherwise would be worse than none.
 *
 * Not a gate. Nothing here asks to be accepted and nothing waits on it
 * being read: a click-through nobody reads is worth less than a page that
 * says the true thing, and a switch that actually stops the sending.
 */
import {type JSX} from 'solid-js';
import {changeViewSettings, viewSettings} from '../account/viewSettings.ts';
import {Glyph} from './icons.tsx';
import './settingsDialog.css';

export const REPLAY_NOTICE = 'replay-notice';

/** The switch, wherever it is offered: here and in the settings. */
export function ShareReplaysToggle(props: {describedBy?: string}): JSX.Element {
  return (
    <label>
      <input
        type="checkbox"
        checked={viewSettings().shareReplays}
        aria-describedby={props.describedBy}
        onChange={e =>
          changeViewSettings({shareReplays: e.currentTarget.checked})
        }
      />
      Share finished matches
    </label>
  );
}

/**
 * The notice in one line, and the way to the rest of it: said on the start
 * page under the ways in, and in the lobby, which an invitation's link opens
 * without the start page ever showing. Either way it is read before the
 * first match it speaks of is chosen. The screen that shows it renders the
 * notice too.
 */
export function SharingLine(): JSX.Element {
  return (
    <p class="sharing">
      {viewSettings().shareReplays
        ? 'Finished matches are sent to a public replay shelf and may be used to train the computer players.'
        : 'Replay sharing is off: this browser sends no finished matches.'}{' '}
      <button
        type="button"
        attr:commandfor={REPLAY_NOTICE}
        attr:command="show-modal"
      >
        Replay sharing
      </button>
    </p>
  );
}

export function ReplayNotice(): JSX.Element {
  return (
    <dialog
      id={REPLAY_NOTICE}
      class="settings notice"
      aria-labelledby="replay-notice-title"
      attr:closedby="any"
    >
      <header>
        <h1 id="replay-notice-title">Replay sharing</h1>
        <form method="dialog">
          <button type="submit" class="close" aria-label="Close" autofocus>
            <Glyph name="close" />
          </button>
        </form>
      </header>
      <div class="prose">
        <p class="lede">
          When a match ends, the game sends its replay to the server. Replays
          are kept on a public shelf and may be used to train the game’s
          computer players. This says what is sent, who can see it, how long it
          stays, and how to stop it.
        </p>

        <h2>What a replay holds</h2>
        <p>
          A replay is the match written down: the map it was dealt, the settings
          it was played on, which seats were people and which the computer, and
          every order given, yours and the computer’s alike, under the moment it
          was given. A match started from a saved game also carries that save
          and the part of the map you had explored. A multiplayer match carries
          anything said in chat while it was being played, though not what was
          said in the room before it began.
        </p>
        <p>
          It holds no account, no name and nothing typed outside the game. The
          server adds when it arrived, whether it was solo or multiplayer,
          whether it was played out or quit, and roughly where it came from: the
          country, and where Cloudflare can tell, the region and city, read from
          your network address. The address is not kept with the replay. The
          server’s log notes it beside the upload, and a hash of it is held for
          an hour to limit how many uploads one address can make.
        </p>

        <h2>When it is sent</h2>
        <p>
          A match played out to a winner is sent when it ends. A single-player
          match you quit is sent too, once it has run for half a minute. A
          multiplayer match you leave before it is decided is not sent from your
          game, nothing is sent while you watch a replay, and a match played
          with the network off is never sent.
        </p>
        <p>
          In a multiplayer match every player’s game sends its own copy, so the
          match reaches the shelf if anyone at the table shares, whatever you
          chose.
        </p>

        <h2>Where it is kept, and who can see it</h2>
        <p>
          Replays are stored with Cloudflare, in its R2 storage, and a summary
          of each in its D1 database. The shelf is public: anyone can open{' '}
          <a href="/all-replays" target="_blank" rel="noopener">
            /all-replays
          </a>{' '}
          on this site, read the list, and watch or download any replay on it,
          chat included.
        </p>
        <p>
          The shelf keeps the newest 500 replays, fewer if they come to more
          than 256 MB, and drops the oldest as new ones arrive. That is
          housekeeping on one shelf, not a promise of deletion: a replay can be
          copied off it while it is there, and a game that has already taught
          something cannot be untaught. Treat a match you send as sent for good.
        </p>

        <h2>What the replays are for</h2>
        <p>
          Two things. The first is knowing the game is played at all: whether
          anyone finishes a match, where a village stalls, which opponent turns
          out to be unfair, where people put it down. The second is{' '}
          <strong>training</strong>: the computer players follow playbooks
          written by hand, and the intention is to teach them from real games
          instead. Your matches may be kept and used as training data for that,
          and for whatever the computer players become afterwards.
        </p>

        <h2>Turning it off</h2>
        <p>
          Clear <em>Share finished matches</em>, below or in the settings, and
          this browser sends nothing from then on. Signed in, the choice follows
          your account. It does not take back a replay already sent.
        </p>
      </div>
      <form method="dialog" class="done">
        <ShareReplaysToggle />
        <button type="submit">Done</button>
      </form>
    </dialog>
  );
}
