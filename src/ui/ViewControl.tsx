/**
 * The top bar's picture button and the panel under it: a softer picture for
 * speed, and the frame counter to judge it by. The panel is a native popover
 * placed by anchor positioning, and its controls are the browser's own.
 */
import {createUniqueId, type JSX} from 'solid-js';
import {
  changeViewSettings,
  softens,
  viewSettings,
} from '../render/viewSettings.ts';
import {Glyph} from './icons.tsx';
import {TipButton} from './Tooltip.tsx';
import './viewControl.css';

const PICTURE_WORDS = 'Trade sharpness for speed, and see how fast it draws.';

export function ViewControl(): JSX.Element {
  const id = createUniqueId();
  // A screen with no more pixels than the soft picture draws has nothing
  // to gain: the choice stays in its place, and cannot be made.
  const gains = softens(window.devicePixelRatio);
  return (
    <>
      <TipButton
        class="view-button"
        tip={{title: 'Picture', text: PICTURE_WORDS}}
        aria-label="Picture"
        attr:popovertarget={id}
      >
        <Glyph name="picture" />
      </TipButton>
      <div id={id} class="view-panel panel" attr:popover="auto">
        <label classList={{faint: !gains}}>
          <input
            type="checkbox"
            disabled={!gains}
            checked={gains && viewSettings().soft}
            onChange={e => changeViewSettings({soft: e.currentTarget.checked})}
          />
          Softer picture, drawn faster
        </label>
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
      </div>
    </>
  );
}
