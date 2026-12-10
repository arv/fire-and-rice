import {Index, Show, type JSX} from 'solid-js';
import {goodDef, goodEntries, type GoodAmounts} from '../sim/defs/goods';
import type {GoodId} from '../sim/ids/types';
import {GoodIcon} from './icons';
import {Info} from './Tooltip';

/**
 * A pile of goods as icons and counts, or `entries` as they are given, a
 * good at zero faint. With `tips` each says what it is: not inside a
 * button, whose own tooltip says it.
 */
export function Goods(props: {
  amounts?: GoodAmounts;
  entries?: readonly [GoodId, number][];
  tips?: boolean;
}): JSX.Element {
  return (
    <span class="goods">
      {/* By position: a new count keeps the same button, and with it an
          open tooltip. */}
      <Index each={props.entries ?? goodEntries(props.amounts ?? {})}>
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
              fallback={
                <span class="good" classList={{none: entry()[1] === 0}}>
                  {icon()}
                </span>
              }
            >
              <Info
                class="good"
                classList={{none: entry()[1] === 0}}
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
