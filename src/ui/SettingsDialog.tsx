/**
 * The settings, opened from the top bar's menu: the frame counter and the
 * sound. A native dialog, opened and closed by the browser; every choice
 * takes hold as it is made and is remembered in this browser.
 */
import type {JSX} from 'solid-js';
import {SoundOptions} from '../audio/SoundOptions.tsx';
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
      class="settings panel"
      aria-labelledby="settings-title"
      attr:closedby="any"
    >
      <h1 id="settings-title">Settings</h1>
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
        <legend>Sound</legend>
        <SoundOptions />
      </fieldset>
      <form method="dialog">
        <button type="submit" autofocus>
          Done
        </button>
      </form>
    </dialog>
  );
}
