import {Show, createSignal, onCleanup, type JSX} from 'solid-js';
import {FULLSCREEN_SHORTCUT, toggleFullscreen} from './fullscreen';
import {Glyph} from './icons';
import {TipButton} from './Tooltip';

/** The start screen's way to full screen: a small button in its upper right
 * corner, as the old game had. Its tip names the shortcut. Not shown where
 * the page cannot go full screen. */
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
        aria-label={full() ? 'Exit full screen' : 'Full screen'}
        tip={{
          title: full() ? 'Exit full screen' : 'Full screen',
          text: full()
            ? undefined
            : 'In a match, the edges of the screen scroll the view.',
          shortcut: FULLSCREEN_SHORTCUT,
        }}
        onClick={() => toggleFullscreen()}
      >
        <Glyph name={full() ? 'shrink' : 'expand'} />
      </TipButton>
    </Show>
  );
}
