/**
 * Words that change, in a place that does not. Every one of the words it
 * may say is laid out in the same cell, unseen, and the one it says now
 * lies over them: the cell is as wide as the widest, so nothing beside it
 * moves as the words change.
 *
 *     <Stack words={['Pause', 'Resume']} shown={paused ? 'Resume' : 'Pause'} />
 *
 * The unseen ones take no focus and screen readers pass them by.
 */
import {For, type JSX} from 'solid-js';
import './stack.css';

export function Stack(props: {
  words: readonly string[];
  shown: string;
}): JSX.Element {
  return (
    <span class="stack">
      <span>{props.shown}</span>
      <For each={props.words}>
        {word => (
          <span class="sizer" aria-hidden="true">
            {word}
          </span>
        )}
      </For>
    </span>
  );
}
