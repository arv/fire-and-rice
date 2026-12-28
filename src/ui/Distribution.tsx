/**
 * The distribution window (hand-off section 13): for each good several
 * kinds of building want, who gets it first (section 3), and the way to the
 * smithies' production mix.
 */
import {For, Show, createMemo, type JSX} from 'solid-js';
import {goodDef} from '../sim/defs/goods';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import * as Consumer from '../sim/ids/consumerIdEnum.ts';
import type {ConsumerId, GoodId} from '../sim/ids/types';
import {
  CONSUMER_NAMES,
  CONTESTS,
  fullOrder,
  isChanged,
  orderOf,
  type Contest,
} from './distributionView';
import type {HudHooks} from './hooks';
import {GoodIcon, Glyph} from './icons';
import {useMe} from './standing';
import {ownedTypes, speed, standstill} from './store';
import {Info, TipButton} from './Tooltip';
import {Window, WindowButton} from './Window';

const ID = 'distribution-window';

export function DistributionButton(): JSX.Element {
  return (
    <WindowButton
      window={ID}
      glyph="distribution"
      label="Goods"
      tip={{
        title: 'Distribution',
        text: 'Who gets each good first. Buildings with nothing to work with come before this order.',
      }}
    />
  );
}

const STIPENDS_FIRST_WORDS =
  'Stores hold back your army’s rice until the next harvest from every use below this one.';

/** The list with one name a place nearer the top. */
function sooner(order: readonly ConsumerId[], at: number): ConsumerId[] {
  const out = [...order];
  [out[at - 1], out[at]] = [out[at]!, out[at - 1]!];
  return out;
}

function List(props: {contest: Contest; hooks: HudHooks}): JSX.Element {
  const me = useMe();
  const chosen = (): readonly ConsumerId[] | undefined =>
    me()?.distribution[props.contest.good];
  const order = createMemo(() => orderOf(props.contest, chosen()));
  const name = (): string => goodDef(props.contest.good).name;
  const send = (good: GoodId, next: readonly ConsumerId[]): void =>
    props.hooks.onCommand?.({
      kind: CommandKind.setDistribution,
      good,
      order: fullOrder(next),
    });
  return (
    <section class="contest" aria-label={`${name()}: who comes first`}>
      <h3>
        <GoodIcon good={props.contest.good} />
        {name()}
        {/* Kept, unseen, while the list is as it started. */}
        <Show when={props.hooks.onCommand}>
          <button
            type="button"
            class="reset"
            classList={{absent: !isChanged(props.contest, chosen())}}
            onClick={() => send(props.contest.good, props.contest.consumers)}
          >
            Reset
          </button>
        </Show>
      </h3>
      <ol>
        {/* By position: a line keeps its button, and its focus, as the
            names move through it. */}
        <For each={props.contest.consumers.map((_, i) => i)}>
          {i => {
            const consumer = (): ConsumerId => order()[i]!;
            return (
              <li>
                <span class="rank">{i + 1}</span>
                <Info
                  tabindex={-1}
                  tip={
                    consumer() === Consumer.stipends
                      ? STIPENDS_FIRST_WORDS
                      : undefined
                  }
                >
                  {CONSUMER_NAMES[consumer()]}
                </Info>
                <Show when={props.hooks.onCommand}>
                  <TipButton
                    class="step"
                    aria-label={`${name()}: ${CONSUMER_NAMES[consumer()]} sooner`}
                    inactive={i === 0}
                    onClick={() => send(props.contest.good, sooner(order(), i))}
                  >
                    <Glyph name="upgrade" />
                  </TipButton>
                </Show>
              </li>
            );
          }}
        </For>
      </ol>
    </section>
  );
}

function SmithyLink(props: {hooks: HudHooks}): JSX.Element {
  const built = (): boolean => ownedTypes().has(BuildingTypeId.smithy);
  return (
    <TipButton
      attr:popovertarget={ID}
      attr:popovertargetaction="hide"
      inactive={!built()}
      classList={{locked: !built()}}
      tip={{
        title: "The smithy's mix",
        text: 'Which tools and arms your smithies keep in store.',
        note: built() ? null : 'Build a smithy first',
      }}
      onClick={() => props.hooks.onShowOwn(BuildingTypeId.smithy)}
    >
      <Glyph name="menu" />
      Smithy’s mix
    </TipButton>
  );
}

export function DistributionWindow(props: {hooks: HudHooks}): JSX.Element {
  return (
    <Window id={ID} title="Distribution" seal="配分">
      {/* Its line is kept while the game runs, so that the lists below
          stay put as it is paused. */}
      <Show when={props.hooks.onCommand}>
        <p
          class="warn"
          classList={{absent: speed() !== 0 || standstill()}}
          aria-hidden={speed() !== 0 || standstill() ? 'true' : undefined}
        >
          Paused: applies on resume.
        </p>
      </Show>
      <div class="contests">
        <For each={CONTESTS}>
          {contest => <List contest={contest} hooks={props.hooks} />}
        </For>
      </div>
      <Show when={props.hooks.onCommand}>
        <footer>
          <SmithyLink hooks={props.hooks} />
        </footer>
      </Show>
    </Window>
  );
}
