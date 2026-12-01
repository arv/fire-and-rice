import {Index, Show, type JSX} from 'solid-js';
import {goodDef, goodEntries, type GoodAmounts} from '../sim/defs/goods';
import {GoodIcon} from './icons';
import {Info} from './Tooltip';

/**
 * A pile of goods as icons and counts. With `tips` each says what it is: not
 * inside a button, whose own tooltip says it.
 */
export function Goods(props: {
  amounts: GoodAmounts;
  tips?: boolean;
}): JSX.Element {
  return (
    <span class="goods">
      {/* By position: a new count keeps the same button, and with it an
          open tooltip. */}
      <Index each={goodEntries(props.amounts)}>
        {entry => {
          const icon = (): JSX.Element => (
            <>
              <GoodIcon good={entry()[0]} />
              {entry()[1]}
            </>
          );
          return (
            <Show
              when={props.tips}
              fallback={<span class="good">{icon()}</span>}
            >
              <Info
                class="good"
                tabindex={-1}
                tip={`${goodDef(entry()[0]).name} ×${entry()[1]}`}
              >
                {icon()}
              </Info>
            </Show>
          );
        }}
      </Index>
    </span>
  );
}
