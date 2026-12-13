/**
 * The settings, opened from the top bar's menu and from the start menu's
 * Settings: the frame counter (shown in a match), the interface's look, the
 * mouse and the sound. A native dialog, opened and closed by the browser; every choice
 * takes hold as it is made and is remembered in this browser.
 *
 * A sheet of washi under a painting (art/settings, cut from the design it
 * was drawn to), the same in either look: it is where the look is chosen.
 */
import {For, type JSX} from 'solid-js';
import {SoundOptions} from '../audio/SoundOptions.tsx';
import {syncMouseCapture} from '../input/mouseCapture.ts';
import floatArt from './art/settings/float.webp';
import printArt from './art/settings/print.webp';
import {Glyph} from './icons.tsx';
import {
  LOOKS,
  changeViewSettings,
  viewSettings,
  type Look,
} from './viewSettings.ts';
import './settingsDialog.css';

declare module 'solid-js' {
  namespace JSX {
    interface ExplicitAttributes {
      closedby: string;
    }
  }
}

export const SETTINGS_DIALOG = 'settings-dialog';

const LOOK_NAMES: Record<Look, string> = {
  float: 'Floating',
  print: 'Woodblock print',
};

const LOOK_ART: Record<Look, string> = {
  float: floatArt,
  print: printArt,
};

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
        <fieldset class="looks">
          <legend>Interface</legend>
          <For each={LOOKS}>
            {look => (
              <label>
                <input
                  type="radio"
                  name="look"
                  checked={viewSettings().look === look}
                  onChange={() => changeViewSettings({look})}
                />
                <img src={LOOK_ART[look]} alt="" width="84" height="49" />
                {LOOK_NAMES[look]}
              </label>
            )}
          </For>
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
