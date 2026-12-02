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
import {MAX_BUY_TARGET} from '../sim/defs/market';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import * as Good from '../sim/ids/goodIdEnum.ts';
import type {GoodId} from '../sim/ids/types';
import {TRADE_GOODS} from '../sim/market';
import type {BuyOrder} from '../sim/systems/market';
import {saleLines, type SaleLine} from './buildingView';
import {tradeLockWords} from './buildLock';
import type {HudHooks} from './hooks';
import {Glyph, GoodIcon} from './icons';
import {
  buyLines,
  buyWords,
  tradedElsewhere,
  withTarget,
  type BuyLine,
} from './marketView';
import {useMe, useStanding} from './standing';
import {TipButton, Info} from './Tooltip';
import {TOWN_SALES_WORDS, TRADE_PAUSED_WORDS} from './tooltipText';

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
  const standing = useStanding();
  /** Why a good may not be traded now, as the build menu would say it. */
  const lock = (good: GoodId): string | null =>
    tradeLockWords(good, standing());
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
  /** The most a good's target may be set to: a locked one only goes down. */
  const most = (good: GoodId): number =>
    lock(good) === null ? MAX_BUY_TARGET : target(good);
  const keep = (good: GoodId, n: number): void => {
    const next = withTarget(
      orders(),
      good,
      Math.max(0, Math.min(most(good), n)),
    );
    setOrders(next);
    if (n > 0) setSales(sales().filter(g => g !== good));
    props.hooks.onCommand?.({
      kind: CommandKind.setMarketBuys,
      buildingId: props.building.id,
      orders: next.map(o => ({good: o.good, target: o.target})),
    });
  };

  /** The tooltip's last line for a locked good. */
  const lockNote = (good: GoodId, set: boolean): string | null => {
    const why = lock(good);
    if (why === null) return null;
    return set ? `${why}. ${TRADE_PAUSED_WORDS}` : why;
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
            <For each={TRADE_GOODS}>
              {good => {
                const on_ = (): boolean => sales().includes(good);
                const words = (): string => {
                  if (lock(good) !== null) {
                    return on_()
                      ? 'Set to sell. Click to stop selling it.'
                      : 'You cannot sell it yet.';
                  }
                  if (on_()) return 'On sale. Click to stop selling it.';
                  return bought(good)
                    ? 'You buy it. Click to sell it instead.'
                    : 'Click to sell it.';
                };
                return (
                  <TipButton
                    class="sale"
                    classList={{
                      bought: bought(good),
                      locked: lock(good) !== null,
                    }}
                    aria-pressed={on_()}
                    inactive={lock(good) !== null && !on_()}
                    tip={{
                      title: goodDef(good).name,
                      text: `${words()}\nYou have ${held(good)} in your stores.\nThe next sale fetches ${sale().get(good)!.price.toFixed(2)} coin.`,
                      note: lockNote(good, on_()),
                    }}
                    onClick={() => toggle(good)}
                  >
                    <GoodIcon good={good} />
                    <span class="sale-name">{goodDef(good).name}</span>
                    <Show
                      when={lock(good)}
                      fallback={
                        <>
                          <span
                            class="sale-held"
                            classList={{none: held(good) === 0}}
                          >
                            {held(good)}
                          </span>
                          <span class="sale-price">
                            {sale().get(good)!.price.toFixed(2)}
                          </span>
                        </>
                      }
                    >
                      {why => (
                        <span class="lock-why">
                          <Glyph name="lock" />
                          {why()}
                        </span>
                      )}
                    </Show>
                  </TipButton>
                );
              }}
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
            <For each={TRADE_GOODS}>
              {good => {
                const words = (): string => goodDef(good).name;
                const note = (): string | null => {
                  const locked = lockNote(good, target(good) > 0);
                  if (locked !== null) return locked;
                  return sold(good)
                    ? 'On sale at a market of yours: buying it stops that.'
                    : null;
                };
                return (
                  <li
                    classList={{
                      on: target(good) > 0,
                      sold: sold(good),
                      locked: lock(good) !== null,
                    }}
                  >
                    <Info
                      class="item"
                      tabindex={-1}
                      tip={{
                        title: words(),
                        text: `The next one costs ${buy().get(good)!.price.toFixed(2)} coin. What is left of a coin stays paid in.\nIn your stores: ${held(good)}.`,
                        note: note(),
                      }}
                    >
                      <GoodIcon good={good} />
                      <span class="sale-name">{words()}</span>
                      <Show when={lock(good) !== null && target(good) > 0}>
                        <Glyph name="lock" label={lock(good) ?? ''} />
                      </Show>
                    </Info>
                    <span class="buy-price">
                      {buy().get(good)!.price.toFixed(2)}
                    </span>
                    {/* A locked good with nothing set has only its reason
                     * to show; one already set can still be taken off. */}
                    <Show
                      when={lock(good) === null || target(good) > 0}
                      fallback={
                        <span class="lock-why">
                          <Glyph name="lock" />
                          {lock(good)}
                        </span>
                      }
                    >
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
                        inactive={target(good) >= most(good)}
                        onClick={event =>
                          keep(
                            good,
                            target(good) + (event.shiftKey ? BIG_STEP : 1),
                          )
                        }
                      >
                        +
                      </TipButton>
                    </Show>
                  </li>
                );
              }}
            </For>
          </ul>
        </div>
      </div>
    </section>
  );
}
