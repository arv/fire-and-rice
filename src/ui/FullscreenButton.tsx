import {Show, createSignal, onCleanup, type JSX} from 'solid-js';
import {FULLSCREEN_SHORTCUT, toggleFullscreen} from './fullscreen';
import {Glyph} from './icons';
import {coarsePointer} from './screen';
import {TipButton} from './Tooltip';

/** The start screen's way to full screen: a small button in its upper right
 * corner, as the old game had. Its tip names the shortcut. Not shown where
 * the page cannot go full screen, nor to a finger, whose page is full screen
 * from its first touch. */
export function FullscreenButton(): JSX.Element {
  const [full, setFull] = createSignal(!!document.fullscreenElement);
  const read = (): void => void setFull(!!document.fullscreenElement);
  document.addEventListener('fullscreenchange', read);
  onCleanup(() => document.removeEventListener('fullscreenchange', read));
  return (
    <Show when={document.fullscreenEnabled && !coarsePointer()}>
      <TipButton
        class="fullscreen"
        aria-pressed={full()}
        aria-label={full() ? 'Exit full screen' : 'Full screen'}
        tip={{
          text: full()
            ? 'Go back to the window.'
            : 'Fill the screen with the game. In a match, the edges of the screen then scroll the view.',
          shortcut: FULLSCREEN_SHORTCUT,
        }}
        onClick={() => toggleFullscreen()}
      >
        <Glyph name={full() ? 'shrink' : 'expand'} />
      </TipButton>
    </Show>
  );
}
