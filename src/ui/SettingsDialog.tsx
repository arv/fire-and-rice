/**
 * The settings, opened from the top bar's menu and from the start menu's
 * Settings: the frame counter (shown in a match), the mouse and the sound. A native dialog, opened and closed by the browser; every choice
 * takes hold as it is made and is remembered in this browser.
 *
 * A sheet of washi under a painting (art/settings, cut from the design it
 * was drawn to).
 */
import type {JSX} from 'solid-js';
import {SoundOptions} from '../audio/SoundOptions.tsx';
import {syncMouseCapture} from '../input/mouseCapture.ts';
import {Glyph} from './icons.tsx';
import {changeViewSettings, viewSettings} from './viewSettings.ts';
import './settingsDialog.css';

declare module 'solid-js' {
  namespace JSX {
    interface ExplicitAttributes {
      closedby: string;
    }
  }
}

export const SETTINGS_DIALOG = 'settings-dialog';

export function SettingsDialog(): JSX.Element {
  return (
    <dialog
      id={SETTINGS_DIALOG}
      class="settings"
      aria-labelledby="settings-title"
      attr:closedby="any"
    >
      <header>
        <h1 id="settings-title">Settings</h1>
        {/* Focus starts here, at the top, so that a short screen opens on
            the title rather than scrolled down to Done. */}
        <form method="dialog">
          <button type="submit" class="close" aria-label="Close" autofocus>
            <Glyph name="close" />
          </button>
        </form>
      </header>
      <div class="choices">
        <fieldset>
          <legend>Picture</legend>
          <label>
            <input
              type="checkbox"
              checked={viewSettings().showFps}
              onChange={e =>
                changeViewSettings({showFps: e.currentTarget.checked})
              }
            />
            Show frames a second
          </label>
        </fieldset>
        <fieldset>
          <legend>Mouse</legend>
          <label>
            <input
              type="checkbox"
              checked={viewSettings().captureMouse}
              aria-describedby="settings-mouse-hint"
              onChange={e => {
                changeViewSettings({captureMouse: e.currentTarget.checked});
                syncMouseCapture();
              }}
            />
            Confine cursor inside the game
          </label>
          <p id="settings-mouse-hint" class="hint">
            Keep the mouse inside the game in full screen.
          </p>
        </fieldset>
        <fieldset>
          <legend>Sound</legend>
          <SoundOptions />
        </fieldset>
      </div>
      <form method="dialog" class="done">
        <p>Changes take effect immediately.</p>
        <button type="submit">Done</button>
      </form>
    </dialog>
  );
}
