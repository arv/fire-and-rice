import {Show, createSignal, onCleanup, type JSX} from 'solid-js';
import {FULLSCREEN_SHORTCUT, toggleFullscreen} from './fullscreen';
import {TipButton} from './Tooltip';

/** The start screen's way to full screen, which also teaches the shortcut.
 * Not shown where the page cannot go full screen. */
export function FullscreenButton(): JSX.Element {
  const [full, setFull] = createSignal(!!document.fullscreenElement);
  const read = (): void => void setFull(!!document.fullscreenElement);
  document.addEventListener('fullscreenchange', read);
  onCleanup(() => document.removeEventListener('fullscreenchange', read));
  return (
    <Show when={document.fullscreenEnabled}>
      <TipButton
        class="fullscreen"
        aria-pressed={full()}
        tip={{
          text: full()
            ? 'Go back to the window.'
            : 'Fill the screen with the game. In a match, the edges of the screen then scroll the view.',
          shortcut: FULLSCREEN_SHORTCUT,
        }}
        onClick={() => toggleFullscreen()}
      >
        {full() ? 'Exit full screen' : 'Full screen'}{' '}
        <small>{FULLSCREEN_SHORTCUT}</small>
      </TipButton>
    </Show>
  );
}
