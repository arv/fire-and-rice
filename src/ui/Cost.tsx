import {For, type JSX} from 'solid-js';
import {goodDef, goodEntries, type GoodAmounts} from '../sim/defs/goods';
import {GoodIcon} from './icons';

/** A pile of goods as icons and counts. */
export function Goods(props: {amounts: GoodAmounts}): JSX.Element {
  return (
    <span class="goods">
      <For each={goodEntries(props.amounts)}>
        {([good, count]) => (
          <span class="good" title={`${count} ${goodDef(good).name}`}>
            <GoodIcon good={good} />
            {count}
          </span>
        )}
      </For>
    </span>
  );
}
