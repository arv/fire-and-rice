import {Show, type JSX} from 'solid-js';
import {splitAtKey} from './splitAtKey';

/**
 * A name with its shortcut's letter marked where it stands in the word, as
 * the old game showed them. Without the letter it is the plain name.
 */
export function Hotkey(props: {label: string; k: string}): JSX.Element {
  const parts = (): ReturnType<typeof splitAtKey> =>
    splitAtKey(props.label, props.k);
  return (
    <Show when={parts()} fallback={props.label}>
      {found => (
        // One span: a flex parent would make each piece an item of its own
        // and drop the spaces at their ends.
        <span>
          {found()[0]}
          <span class="hotkey">{found()[1]}</span>
          {found()[2]}
        </span>
      )}
    </Show>
  );
}
