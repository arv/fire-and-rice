/**
 * The distribution window (hand-off section 13): for each good several
 * kinds of building want, who gets it first (section 3), and the way to the
 * smithies' production mix.
 */
import {For, Show, createMemo, type JSX} from 'solid-js';
import {goodDef} from '../sim/defs/goods';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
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
        text: 'Who gets a good first where several want it.',
      }}
    />
  );
}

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
          <TipButton
            class="reset"
            classList={{absent: !isChanged(props.contest, chosen())}}
            tip="Put this list back as it started."
            onClick={() => send(props.contest.good, props.contest.consumers)}
          >
            Reset
          </TipButton>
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
                <span>{CONSUMER_NAMES[consumer()]}</span>
                <Show when={props.hooks.onCommand}>
                  <TipButton
                    class="step"
                    aria-label={`${name()}: ${CONSUMER_NAMES[consumer()]} sooner`}
                    tip="Serve these sooner: move them up the list."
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
        text: 'What smithies keep in store: tools, spears, armour and matchlocks. It is set on any smithy.',
        note: built() ? null : 'Build a smithy first',
      }}
      onClick={() => props.hooks.onShowOwn(BuildingTypeId.smithy)}
    >
      <Glyph name="menu" />
      Go to the smithy’s mix
    </TipButton>
  );
}

export function DistributionWindow(props: {hooks: HudHooks}): JSX.Element {
  return (
    <Window id={ID} title="Distribution" seal="配分">
      <p class="faint">
        Whoever has nothing to work with is served first. The order here decides
        between buildings that are equally short, and who is topped up first. To
        put one building site ahead of the others, use “Supply first” on its
        panel.
      </p>
      {/* Its line is kept while the game runs, so that the lists below
          stay put as it is paused. */}
      <Show when={props.hooks.onCommand}>
        <p
          class="warn"
          classList={{absent: speed() !== 0 || standstill()}}
          aria-hidden={speed() !== 0 || standstill() ? 'true' : undefined}
        >
          The game is paused: changes take effect when it runs.
        </p>
      </Show>
      <div class="contests">
        <For each={CONTESTS}>
          {contest => <List contest={contest} hooks={props.hooks} />}
        </For>
      </div>
      <footer>
        <Show when={props.hooks.onCommand}>
          <SmithyLink hooks={props.hooks} />
        </Show>
        <Info
          class="faint"
          tabindex={-1}
          tip="Soldiers’ stipends are taken from the rice already at hand, so there is no place for them in a list."
        >
          About stipends
        </Info>
      </footer>
    </Window>
  );
}
