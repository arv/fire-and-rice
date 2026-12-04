/**
 * The top bar's sound button and the panel under it: volume, mute and the
 * sounds of nature. The panel is a native popover placed by anchor
 * positioning, and its controls are the browser's own.
 */
import {createUniqueId, type JSX} from 'solid-js';
import {Glyph} from '../ui/icons.tsx';
import {TipButton} from '../ui/Tooltip.tsx';
import './audio.css';
import {audioEngine} from './engine.ts';
import {audioSettings, changeAudioSettings} from './settings.ts';

declare module 'solid-js' {
  namespace JSX {
    interface ExplicitAttributes {
      popovertarget: string;
    }
  }
}

const SOUND_WORDS = 'Set how loud the game is, or silence it.';

export function SoundControl(): JSX.Element {
  const id = createUniqueId();
  const silent = (): boolean =>
    audioSettings().muted || audioSettings().volume === 0;
  return (
    <>
      <TipButton
        class="sound-button"
        tip={{title: 'Sound', text: SOUND_WORDS}}
        aria-label={silent() ? 'Sound, off' : 'Sound'}
        attr:popovertarget={id}
      >
        <Glyph name={silent() ? 'muted' : 'sound'} />
      </TipButton>
      <div id={id} class="sound-panel panel" attr:popover="auto">
        <SoundOptions />
      </div>
    </>
  );
}

/** The choices themselves, for the panel above and the settings dialog. */
export function SoundOptions(): JSX.Element {
  const percent = (): number => Math.round(audioSettings().volume * 100);
  return (
    <>
      <label class="sound-volume">
        <span>Volume</span>
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          value={percent()}
          // Moving the slider is asking to hear it.
          onInput={e =>
            changeAudioSettings({
              volume: e.currentTarget.valueAsNumber / 100,
              muted: false,
            })
          }
          // A sample at the new strength, once it is let go.
          onChange={() => audioEngine().play('completed')}
        />
        <output>{percent()}%</output>
      </label>
      <label>
        <input
          type="checkbox"
          checked={audioSettings().muted}
          onChange={e => changeAudioSettings({muted: e.currentTarget.checked})}
        />
        Mute all sound
      </label>
      <label>
        <input
          type="checkbox"
          checked={audioSettings().ambience}
          onChange={e =>
            changeAudioSettings({ambience: e.currentTarget.checked})
          }
        />
        Wind, water, rain and birds
      </label>
    </>
  );
}
