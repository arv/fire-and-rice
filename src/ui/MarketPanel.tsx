/**
 * A market's part of the building panel: what it sells, each good a switch
 * showing what it fetches, and what it buys, each with the number to keep in
 * store. The two share one place under a pair of tabs, so that nothing below
 * moves when the other is shown. What each line says is worked out in
 * marketView.ts.
 */
import {For, Show, createEffect, createMemo, createSignal, on} from 'solid-js';
import type {JSX} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import {goodDef} from '../sim/defs/goods';
import {BUYABLE_GOODS} from '../sim/defs/market';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import type {GoodId} from '../sim/ids/types';
import {SELLABLE_GOODS} from '../sim/market';
import type {BuyOrder} from '../sim/systems/market';
import {saleLines, type SaleLine} from './buildingView';
import type {HudHooks} from './hooks';
import {Glyph, GoodIcon} from './icons';
import {
  buyLimit,
  buyLines,
  buyWords,
  tradedElsewhere,
  withTarget,
  type BuyLine,
} from './marketView';
import {useMe} from './standing';
import {TipButton, Info} from './Tooltip';
import {
  TOOL_LOCKED_WORDS,
  TOOL_RESCUE_WORDS,
  TOWN_SALES_WORDS,
} from './tooltipText';

const FIRST_TOOL = BUYABLE_GOODS.find(g => goodDef(g).tool);

/** What Shift adds or takes at once. */
const BIG_STEP = 5;

interface Props {
  building: BuildingSnap;
  hooks: HudHooks;
  /** What a castle town nearby adds to sales. */
  town: number;
  /** The buildings around, for what the seat's other markets trade. */
  around: readonly BuildingSnap[];
}

/**
 * What was last asked for, until the sim answers: each order names a whole
 * list, so a click builds on it, and two quick ones, or two while paused,
 * both count.
 */
function asked<T>(
  building: () => number,
  answer: () => readonly T[],
  key: (list: readonly T[]) => string,
): [() => readonly T[], (next: readonly T[]) => void] {
  const [chosen, setChosen] = createSignal<readonly T[]>([]);
  const answered = createMemo(() => `${building()}:${key(answer())}`);
  createEffect(on(answered, () => setChosen(() => answer())));
  return [chosen, next => setChosen(() => next)];
}

export function Trade(props: Props): JSX.Element {
  const me = useMe();
  /** How many the seat has in its stores, to choose what to sell. */
  const held = (good: GoodId): number => me()?.stock[good] ?? 0;
  const sale = createMemo(
    () =>
      new Map<GoodId, SaleLine>(
        saleLines(
          me()?.priceCut ?? {},
          me()?.economyPolicy ?? 0,
          props.town,
        ).map(line => [line.good, line]),
      ),
  );
  const buy = createMemo(
    () =>
      new Map<GoodId, BuyLine>(
        buyLines(me()?.buyPrices ?? {}).map(line => [line.good, line]),
      ),
  );
  const [sales, setSales] = asked<GoodId>(
    () => props.building.id,
    () => props.building.sales,
    list => list.join(),
  );
  const [orders, setOrders] = asked<BuyOrder>(
    () => props.building.id,
    () => props.building.buying.orders,
    list => list.map(o => `${o.good}x${o.target}`).join(),
  );
  const elsewhere = createMemo(() =>
    tradedElsewhere(props.building, props.around),
  );

  const target = (good: GoodId): number =>
    orders().find(o => o.good === good)?.target ?? 0;
  const have = (good: GoodId): number =>
    props.building.buying.orders.find(o => o.good === good)?.have ?? held(good);
  const bought = (good: GoodId): boolean =>
    target(good) > 0 || elsewhere().bought.has(good);
  const sold = (good: GoodId): boolean =>
    sales().includes(good) || elsewhere().sold.has(good);

  // An order for either side takes the good off the other, as the sim will.
  const toggle = (good: GoodId): void => {
    const on_ = !sales().includes(good);
    const goods = on_ ? [...sales(), good] : sales().filter(g => g !== good);
    setSales(goods);
    if (on_) setOrders(withTarget(orders(), good, 0));
    props.hooks.onCommand?.({
      kind: CommandKind.setMarketSales,
      buildingId: props.building.id,
      goods,
    });
  };
  const limit = (good: GoodId): ReturnType<typeof buyLimit> =>
    buyLimit(good, me()?.tier ?? Tier.village, me()?.buyBarred ?? []);
  const keep = (good: GoodId, n: number): void => {
    const next = withTarget(
      orders(),
      good,
      Math.max(0, Math.min(limit(good).most, n)),
    );
    setOrders(next);
    if (n > 0) setSales(sales().filter(g => g !== good));
    props.hooks.onCommand?.({
      kind: CommandKind.setMarketBuys,
      buildingId: props.building.id,
      orders: next.map(o => ({good: o.good, target: o.target})),
    });
  };

  const name = `trade-${props.building.id}`;
  return (
    <section class="trade">
      <div class="trade-tabs" role="radiogroup" aria-label="Sell or buy">
        <label>
          <input type="radio" class="tab-sell" name={name} checked />
          Sell
        </label>
        <label>
          <input type="radio" class="tab-buy" name={name} />
          Buy
        </label>
      </div>
      <div class="trade-pages">
        <div class="trade-page page-sell">
          <h3>For sale (in store, coin each)</h3>
          <Show when={props.town > 0}>
            <div class="note">{TOWN_SALES_WORDS}</div>
          </Show>
          <div class="sales">
            <For each={SELLABLE_GOODS}>
              {good => (
                <TipButton
                  class="sale"
                  classList={{bought: bought(good)}}
                  aria-pressed={sales().includes(good)}
                  tip={{
                    title: goodDef(good).name,
                    text: `${sales().includes(good) ? 'On sale. Click to stop selling it.' : bought(good) ? 'You buy it. Click to sell it instead.' : 'Click to sell it.'}\nYou have ${held(good)} in your stores.\nThe next sale fetches ${sale().get(good)!.price.toFixed(2)} coin.`,
                  }}
                  onClick={() => toggle(good)}
                >
                  <GoodIcon good={good} />
                  <span class="sale-name">{goodDef(good).name}</span>
                  <span class="sale-held" classList={{none: held(good) === 0}}>
                    {held(good)}
                  </span>
                  <span class="sale-price">
                    {sale().get(good)!.price.toFixed(2)}
                  </span>
                </TipButton>
              )}
            </For>
          </div>
        </div>
        <div class="trade-page page-buy">
          <h3>To buy for coin</h3>
          <div
            class="note buy-state"
            classList={{
              warn:
                props.building.buying.held !== '' &&
                props.building.buying.held !== 'reached',
            }}
            role="status"
          >
            {buyWords(props.building, me()?.stock[Good.coin] ?? 0)}
          </div>
          <div class="buys-head" aria-hidden="true">
            <span>Good</span>
            <span>Coin</span>
            <span>Have</span>
            <span>Keep</span>
          </div>
          <ul class="buys">
            <For each={BUYABLE_GOODS}>
              {good => {
                const words = (): string => goodDef(good).name;
                const note = (): string | null => {
                  const {locked, needsFort} = limit(good);
                  if (locked) return TOOL_LOCKED_WORDS;
                  if (needsFort) return TOOL_RESCUE_WORDS;
                  return sold(good)
                    ? 'On sale at a market of yours: buying it stops that.'
                    : null;
                };
                return (
                  <>
                    <Show when={good === FIRST_TOOL}>
                      <li class="group">
                        {limit(good).needsFort ? 'Tools: need a fort' : 'Tools'}
                      </li>
                    </Show>
                    <li
                      classList={{
                        on: target(good) > 0,
                        sold: sold(good),
                        locked: limit(good).locked,
                      }}
                    >
                      <Info
                        class="item"
                        tabindex={-1}
                        tip={{
                          title: words(),
                          text: `The next one costs ${buy().get(good)!.price.toFixed(2)} coin. What is left of a coin stays paid in.`,
                          note: note(),
                        }}
                      >
                        <GoodIcon good={good} />
                        <span class="sale-name">{words()}</span>
                        <Show when={limit(good).locked}>
                          <Glyph name="lock" label="Needs a fort" />
                        </Show>
                      </Info>
                      <span class="buy-price">
                        {buy().get(good)!.price.toFixed(2)}
                      </span>
                      <Info
                        class="buy-have"
                        tabindex={-1}
                        tip={
                          target(good) > 0
                            ? 'In your stores and on the way to them.'
                            : 'In your stores.'
                        }
                      >
                        {have(good)}
                      </Info>
                      <TipButton
                        class="step"
                        aria-label={`${words()}: keep fewer`}
                        tip="Keep one fewer. Shift: five."
                        inactive={target(good) === 0}
                        onClick={event =>
                          keep(
                            good,
                            target(good) - (event.shiftKey ? BIG_STEP : 1),
                          )
                        }
                      >
                        −
                      </TipButton>
                      <Info
                        class="count"
                        tabindex={-1}
                        tip="Buy until your stores have this many. None: it is not bought."
                      >
                        {target(good)}
                      </Info>
                      <TipButton
                        class="step"
                        aria-label={`${words()}: keep more`}
                        tip="Keep one more. Shift: five."
                        inactive={target(good) >= limit(good).most}
                        onClick={event =>
                          keep(
                            good,
                            target(good) + (event.shiftKey ? BIG_STEP : 1),
                          )
                        }
                      >
                        +
                      </TipButton>
                    </li>
                  </>
                );
              }}
            </For>
          </ul>
        </div>
      </div>
    </section>
  );
}
