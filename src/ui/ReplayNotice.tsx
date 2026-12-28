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
        ? 'Finished matches are made public and may be used to train the computer players.'
        : 'Replay sharing is off.'}{' '}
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
          When a match ends, the game puts its replay on a public shelf. Replays
          may be kept and used as training data for the computer players.
        </p>

        <h2>What is sent</h2>
        <ul>
          <li>The map, the settings, and which seats were people.</li>
          <li>Every order given, and when.</li>
          <li>
            For a match started from a saved game: the save, and the part of the
            map you had explored.
          </li>
          <li>
            For a multiplayer match: chat during the match, but not in the room
            before it.
          </li>
        </ul>
        <p>
          It holds no account, no name and nothing typed outside the game. The
          server adds the time, whether it was solo or multiplayer, whether it
          was finished or quit, and a rough location from your network address:
          the country, and where known the region and city. The address is not
          kept with the replay, but the server’s log records it beside the
          upload, and a hash of it is held for an hour to limit uploads.
        </p>

        <h2>When</h2>
        <ul>
          <li>When a match is played to a winner.</li>
          <li>
            When you quit a single-player match that ran for at least half a
            minute.
          </li>
          <li>
            Not when you leave a multiplayer match early, watch a replay, or
            play offline.
          </li>
        </ul>
        <p>
          In multiplayer every player’s game sends its own copy: the match
          becomes public if anyone in it shares, whatever you chose.
        </p>

        <h2>Who can see it, and for how long</h2>
        <p>
          Anyone can list, watch and download replays, chat included, at{' '}
          <a href="/all-replays" target="_blank" rel="noopener">
            /all-replays
          </a>
          . They are stored with Cloudflare (R2 and D1).
        </p>
        <p>
          The shelf keeps the newest 500 replays, fewer above 256 MB. That is
          not a promise of deletion: a replay can be copied while it is there,
          and a game trained on it cannot be untaught. Treat a match you send as
          sent for good.
        </p>

        <h2>What they are for</h2>
        <p>
          Seeing how the game is played and where it goes wrong, and{' '}
          <strong>training</strong> the computer players, now and in future.
        </p>

        <h2>Turning it off</h2>
        <p>
          Clear <em>Share finished matches</em>, below or in the settings.
          Signed in, the choice follows your account. Replays already sent stay
          sent.
        </p>
      </div>
      <form method="dialog" class="done">
        <ShareReplaysToggle />
        <button type="submit">Done</button>
      </form>
    </dialog>
  );
}
