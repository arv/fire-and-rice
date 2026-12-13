/**
 * The sound's choices, as the settings dialog shows them: volume, mute and
 * the sounds of nature. The controls are the browser's own.
 */
import type {JSX} from 'solid-js';
import {audioEngine} from './engine.ts';
import {audioSettings, changeAudioSettings} from './settings.ts';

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
          // How far the groove is filled (settingsDialog.css).
          style={{'--fill': `${percent()}%`}}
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
