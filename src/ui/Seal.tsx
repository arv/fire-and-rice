/**
 * A seal (hanko) with a word in Japanese, set beside a heading that says the
 * same in English: ornament only, styled in hud.css.
 */
import {Show, type JSX} from 'solid-js';

/** Hidden from screen readers: it adds nothing to the heading. */
export function Seal(props: {word: string | undefined}): JSX.Element {
  return (
    <Show when={props.word}>
      <span class="seal" lang="ja" aria-hidden="true">
        {props.word}
      </span>
    </Show>
  );
}
