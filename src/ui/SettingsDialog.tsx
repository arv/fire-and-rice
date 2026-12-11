/**
 * The settings, opened from the top bar's menu and from the start menu's
 * Settings: the frame counter (shown in a match), the interface's look, the
 * mouse and the sound. A native dialog, opened and closed by the browser; every choice
 * takes hold as it is made and is remembered in this browser.
 */
import {For, type JSX} from 'solid-js';
import {SoundOptions} from '../audio/SoundOptions.tsx';
import {syncMouseCapture} from '../input/mouseCapture.ts';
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
  scroll: 'Painted scroll',
  lacquer: 'Black lacquer',
  print: 'Woodblock print',
};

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
            onChange={e => {
              changeViewSettings({captureMouse: e.currentTarget.checked});
              syncMouseCapture();
            }}
          />
          Keep the mouse inside the game in full screen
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
