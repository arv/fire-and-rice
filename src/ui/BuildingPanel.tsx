/**
 * The building panel (hand-off section 13): worker and tool, the inputs that
 * are there or missing, output waiting, the cycle in hand, productivity over
 * the last five minutes, upgrade, pause and demolish; a market's sales and
 * what a shrine or scribe reaches. What each line says is worked out in
 * buildingView.ts.
 */
import {
  For,
  Index,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
  type JSX,
} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import {buildingDef} from '../sim/defs/buildings';
import {goodDef, goodEntries, type GoodAmounts} from '../sim/defs/goods';
import {PRESTIGE_PER_CEREMONY} from '../sim/defs/prestige';
import {unitDef} from '../sim/defs/units';
import {upgradeDef} from '../sim/defs/upgrades';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import type {GoodId} from '../sim/ids/types';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import * as Upgrade from '../sim/ids/upgradeIdEnum.ts';
import {SELLABLE_GOODS} from '../sim/market';
import {isAttackable} from '../sim/systems/combatRules';
import {saltpetreTenths} from '../sim/systems/harbour';
import {
  auraBonus,
  auraReach,
  ceremonyLine,
  forgeView,
  hasCycle,
  inputLines,
  garrisonBonus,
  paddyReach,
  saleLines,
  townBonus,
  townReach,
  produces,
  statusLine,
  stillNeeded,
  upgradeOffers,
  workerLine,
  type ForgeView,
  type InputLine,
  type SaleLine,
  type UpgradeOffer,
} from './buildingView';
import {TIER_NAMES} from './buildLock';
import {Goods} from './Cost';
import {FieldStatus} from './FieldStatus';
import {fieldLine} from './fieldView';
import type {HudHooks} from './hooks';
import {GoodIcon, Glyph} from './icons';
import {PeopleSections} from './PeoplePanel';
import {useMe, useStanding} from './standing';
import {myPlayerId, players, selectedBuilding, simTick} from './store';
import {Info, TipButton} from './Tooltip';
import {
  castleTownReachWords,
  DEMOLISH_WORDS,
  paddyBonusWords,
  TOWN_SALES_WORDS,
  PAUSE_WORDS,
  RESUME_WORDS,
  statusWords,
  STONE_WALLS_NOTE,
  SUPPLY_FIRST_WORDS,
  upgradeTip,
  upgradeWords,
  VASSAL_WORDS,
} from './tooltipText';
import {isVassal, otherOwnerWords} from './vassalView';

function Bar(props: {
  label: string;
  value: number;
  about: string;
}): JSX.Element {
  const percent = (): number => Math.round(props.value * 100);
  // A new cycle starts from empty at once: only filling is smoothed.
  let last = 0;
  const falling = createMemo(() => {
    const now = percent();
    const fell = now < last;
    last = now;
    return fell;
  });
  return (
    <div class="bar-row">
      <Info tabindex={-1} tip={props.about}>
        {props.label}
      </Info>
      <div
        class="bar"
        role="progressbar"
        aria-label={props.label}
        aria-valuenow={percent()}
      >
        <div
          classList={{falling: falling()}}
          style={{width: `${percent()}%`}}
        />
      </div>
      <span class="bar-value">{percent()}%</span>
    </div>
  );
}

function Input(props: {line: InputLine}): JSX.Element {
  const name = (): string =>
    props.line.good ? goodDef(props.line.good).name : 'Food';
  return (
    <li>
      <Info
        class="slot"
        classList={{missing: props.line.missing}}
        tabindex={-1}
        tip={{
          title: name(),
          text: `${props.line.have} here, ${props.line.need} needed for a cycle.`,
          note: props.line.missing ? 'Missing' : null,
        }}
      >
        <Show when={props.line.good} fallback={<Glyph name="food" />}>
          <GoodIcon good={props.line.good || 1} />
        </Show>
        <span>
          {props.line.have}
          <span class="faint"> / {props.line.need}</span>
        </span>
        <Show when={props.line.missing}>
          <Glyph name="warning" class="badge" label="Missing" />
        </Show>
      </Info>
    </li>
  );
}

function Pile(props: {title: string; amounts: GoodAmounts}): JSX.Element {
  return (
    <section>
      <h3>{props.title}</h3>
      <Show
        when={goodEntries(props.amounts).length > 0}
        fallback={<div class="faint">Nothing</div>}
      >
        <Goods amounts={props.amounts} tips />
      </Show>
    </section>
  );
}

/** What the smith has in hand, or will start next and what for. Three
 * lines whatever it is doing, so nothing below moves as it starts and
 * stops. */
function Forge(props: {view: ForgeView}): JSX.Element {
  return (
    <section class="forge">
      <h3>The smith</h3>
      <div class="forge-head">
        <Show when={props.view.good} fallback={<Glyph name="check" />}>
          <GoodIcon good={props.view.good || 1} />
        </Show>
        <span>{props.view.head}</span>
      </div>
      <Show
        when={props.view.inHand}
        fallback={<div class="forge-wait">{props.view.wait}</div>}
      >
        <Bar
          label="Done"
          value={props.view.progress}
          about="How far the smith has come with it."
        />
      </Show>
      <div class="forge-why faint">{props.view.why}</div>
    </section>
  );
}

/** What is left of a building that can be attacked. */
function Health(props: {building: BuildingSnap}): JSX.Element {
  return (
    <section>
      <Bar
        label="Walls"
        value={props.building.hp / props.building.maxHp}
        about="What is left of its walls. At nothing, the building is destroyed."
      />
    </section>
  );
}

/** How often what depends on the surroundings is looked at again. */
const SURROUNDINGS_TICKS = 10;

function sameOffers(a: UpgradeOffer[], b: UpgradeOffer[]): boolean {
  return (
    a.length === b.length &&
    a.every((o, i) => o.def === b[i]!.def && o.lock === b[i]!.lock)
  );
}

/** The goods a market may sell, each a switch showing what it fetches. */
function Sales(props: {
  building: BuildingSnap;
  hooks: HudHooks;
  /** What a castle town nearby adds. */
  town: number;
}): JSX.Element {
  const me = useMe();
  /** How many the seat has in its stores, to choose what to sell. */
  const held = (good: GoodId): number => me()?.stock[good] ?? 0;
  const lines = createMemo(
    () =>
      new Map<GoodId, SaleLine>(
        saleLines(
          me()?.priceCut ?? {},
          me()?.economyPolicy ?? 0,
          props.town,
        ).map(line => [line.good, line]),
      ),
  );
  // Each order names the whole list, so a click builds on what was last
  // asked for, not on what the sim has answered: two quick ones, or two
  // while paused, must both count.
  const [chosen, setChosen] = createSignal<readonly GoodId[]>([]);
  const answered = createMemo(
    () => `${props.building.id}:${props.building.sales.join()}`,
  );
  createEffect(on(answered, () => setChosen(props.building.sales)));
  const toggle = (good: GoodId): void => {
    const now = chosen();
    const goods = now.includes(good)
      ? now.filter(g => g !== good)
      : [...now, good];
    setChosen(goods);
    props.hooks.onCommand?.({
      kind: CommandKind.setMarketSales,
      buildingId: props.building.id,
      goods,
    });
  };
  return (
    <section>
      <h3>For sale (in store, coin each)</h3>
      <Show when={props.town > 0}>
        <div class="note">{TOWN_SALES_WORDS}</div>
      </Show>
      <div class="sales">
        <For each={SELLABLE_GOODS}>
          {good => (
            <TipButton
              class="sale"
              aria-pressed={chosen().includes(good)}
              tip={{
                title: goodDef(good).name,
                text: `${chosen().includes(good) ? 'On sale. Click to stop selling it.' : 'Click to sell it.'}\nYou have ${held(good)} in your stores.\nThe next sale fetches ${lines().get(good)!.price.toFixed(2)} coin.`,
              }}
              onClick={() => toggle(good)}
            >
              <GoodIcon good={good} />
              <span class="sale-name">{goodDef(good).name}</span>
              <span class="sale-held" classList={{none: held(good) === 0}}>
                {held(good)}
              </span>
              <span class="sale-price">
                {lines().get(good)!.price.toFixed(2)}
              </span>
            </TipButton>
          )}
        </For>
      </div>
    </section>
  );
}
function Panel(props: {building: BuildingSnap; hooks: HudHooks}): JSX.Element {
  const standing = useStanding();
  const b = (): BuildingSnap => props.building;
  const def = createMemo(() => buildingDef(b().type));
  const own = (): boolean => b().owner === myPlayerId();
  const status = createMemo(() => statusLine(b()));
  const worker = createMemo(() => workerLine(b()));
  const inputs = createMemo(() => inputLines(b()));
  const forge = createMemo(() => forgeView(b()));
  // What stands around it: looked at again every half second, as the
  // mirror it comes from announces nothing.
  const around = createMemo(() => {
    b();
    Math.floor(simTick() / SURROUNDINGS_TICKS);
    return [...props.hooks.minimap.world.buildings.values()];
  });
  const offers = createMemo(
    () => upgradeOffers(b(), standing(), around()),
    undefined,
    {equals: sameOffers},
  );
  const me = useMe();
  const blessed = createMemo(() =>
    auraBonus(b(), around(), me()?.economyPolicy ?? 0),
  );
  const cropBonus = createMemo(() =>
    garrisonBonus(b(), around(), me()?.warriorPolicy ?? 0),
  );
  const isCastleTown = (): boolean =>
    b().type === BuildingTypeId.castleTown && b().state === BuildingState.built;
  const isMarket = (): boolean =>
    b().type === BuildingTypeId.market && b().state === BuildingState.built;
  const halved = (): boolean => !!b().upgrade && b().build01 > 0;
  const isSite = (): boolean => b().state === BuildingState.site;
  return (
    <aside class="building-panel panel" aria-label={def().name}>
      <h2>{def().name}</h2>
      <Show
        when={own()}
        fallback={
          <>
            <div class="faint">
              <Show
                when={isVassal(players(), b().owner)}
                fallback={otherOwnerWords(players(), b().owner, myPlayerId())}
              >
                <Info tip={VASSAL_WORDS}>
                  {otherOwnerWords(players(), b().owner, myPlayerId())}
                </Info>
              </Show>{' '}
              Only what is outside shows.
            </div>
            <Show when={isAttackable(b()) && !isSite()}>
              <Health building={b()} />
            </Show>
            <Pile title="Waiting outside" amounts={b().outputs} />
          </>
        }
      >
        <Show when={def().unlocksTier}>
          {tier => (
            <div class="faint">
              {isSite() ? 'Will unlock' : 'Unlocks'} tier {'I'.repeat(tier())}:{' '}
              {TIER_NAMES[tier() || 1]}. Room for {def().popCap} more people.
            </div>
          )}
        </Show>
        <Show when={b().upgrades.length > 0 || b().surveyed}>
          <div class="worker">
            <For each={b().upgrades}>
              {id => (
                <Info class="tag" tabindex={-1} tip={upgradeWords(id)}>
                  {upgradeDef(id).name}
                </Info>
              )}
            </For>
            <Show when={b().surveyed}>
              <Info
                class="tag"
                tabindex={-1}
                tip="The scribe’s survey: its crops yield 25% more."
              >
                Surveyed
              </Info>
            </Show>
          </div>
        </Show>

        {/* A paddy's field says more than "Working" would. */}
        <Show
          when={
            isSite() ||
            status().tone !== 'good' ||
            (def().workers > 0 && fieldLine(b(), simTick()) === null)
          }
        >
          <Info class={`status ${status().tone}`} tip={statusWords(b())}>
            <Show
              when={status().good}
              fallback={
                <Glyph name={status().tone === 'good' ? 'check' : 'warning'} />
              }
            >
              <GoodIcon good={status().good || 1} />
            </Show>
            {isSite() && !b().paused ? 'Building site' : status().text}
          </Info>
        </Show>

        <Show when={forge()}>{view => <Forge view={view()} />}</Show>

        <Show when={isSite()}>
          <section>
            <h3>Waiting for</h3>
            <Show
              when={stillNeeded(b()).length > 0}
              fallback={
                <Bar
                  label="Building"
                  value={b().build01}
                  about="How far the building work has come."
                />
              }
            >
              <Goods amounts={b().needs} tips />
            </Show>
          </section>
        </Show>

        <FieldStatus building={b()} />
        <Show when={cropBonus() > 0}>
          <div class="note">{paddyBonusWords(cropBonus())}</div>
        </Show>

        <Show when={worker()}>
          {w => (
            <section>
              <h3>Worker</h3>
              <div class="worker">
                <Glyph name="worker" />
                <span>
                  {w().count > 1 ? `${w().count} × ` : ''}
                  {w().name}
                </span>
                <Info
                  class="tag"
                  classList={{warn: !w().staffed}}
                  tabindex={-1}
                  tip="Whether the worker has taken the post."
                >
                  {w().staffed ? 'Here' : 'Not here'}
                </Info>
                <Show
                  when={w().tool}
                  fallback={<span class="faint">No tool needed</span>}
                >
                  <Info
                    class="tag"
                    classList={{warn: w().toolMissing}}
                    tabindex={-1}
                    tip={
                      w().toolMissing
                        ? 'The tool this trade needs. None is in your stores.'
                        : 'The tool this trade needs.'
                    }
                  >
                    <GoodIcon good={w().tool || 1} />
                    {goodDef(w().tool || 1).name}
                    {w().toolMissing ? ' missing' : ''}
                  </Info>
                </Show>
              </div>
            </section>
          )}
        </Show>

        <Show when={inputs().length > 0}>
          <section>
            <h3>Inputs</h3>
            <ul class="slots">
              {/* By position: each snapshot makes new lines, and an open
                  tooltip needs its button to stay. */}
              <Index each={inputs()}>{line => <Input line={line()} />}</Index>
            </ul>
          </section>
        </Show>

        <Show
          when={
            !isSite() &&
            def().store === 'none' &&
            (produces(b()) || goodEntries(b().outputs).length > 0)
          }
        >
          <Pile title="Waiting outside" amounts={b().outputs} />
        </Show>
        <Show when={!isSite() && def().store !== 'none'}>
          <Pile title="In store" amounts={b().stock} />
          <Show when={goodEntries(b().outputs).length > 0}>
            <Pile title="Waiting outside" amounts={b().outputs} />
          </Show>
        </Show>

        <Show when={goodEntries(b().quay).length > 0}>
          <Pile title="Waiting for a boat" amounts={b().quay} />
        </Show>

        <Show when={isMarket()}>
          <Show when={props.hooks.onCommand}>
            <Sales
              building={b()}
              hooks={props.hooks}
              town={townBonus(b(), around())}
            />
          </Show>
          <Pile title="Waiting to be sold" amounts={b().inputs} />
        </Show>

        <Show when={b().type === BuildingTypeId.teaHouse && !isSite()}>
          <section>
            <h3>Ceremony</h3>
            <div>
              Each uses 1 tea and earns {PRESTIGE_PER_CEREMONY} prestige.
            </div>
            <div class="faint">{ceremonyLine(b(), around())}</div>
          </section>
        </Show>

        <Show when={b().type === BuildingTypeId.harbour && !isSite()}>
          <section>
            <h3>Imports</h3>
            <div>
              Saltpetre at {saltpetreTenths(me()?.economyPolicy ?? 0) / 10} coin
              each, while your powder mills are short of it.
            </div>
            <div class="faint">
              Its boat carries up to {unitDef(UnitTypeId.boat).carry} goods to
              and from your other harbours, when that is quicker than walking.
            </div>
          </section>
        </Show>

        <Show when={isCastleTown()}>
          <section>
            <h3>Reach</h3>
            <div>{castleTownReachWords(townReach(b(), around()))}</div>
          </section>
        </Show>

        <Show when={def().speedAura > 0 && !isSite()}>
          <section>
            <h3>Reach</h3>
            <div>
              Workplaces within {def().radius} tiles work{' '}
              {Math.round(def().speedAura * 100)}% faster
              {b().staffed && !b().paused ? '' : ' once it is staffed'}. Paddies
              and tea plantations keep the year’s pace.
            </div>
            <div class="faint">
              {b().staffed && !b().paused ? 'Helping' : 'Will help'}{' '}
              {auraReach(b(), around(), me()?.economyPolicy ?? 0)} of yours.
            </div>
          </section>
        </Show>

        <Show when={b().type === BuildingTypeId.scribeHouse && !isSite()}>
          <section>
            <h3>Survey</h3>
            <div>
              {paddyReach(b(), around()).done} of{' '}
              {paddyReach(b(), around()).count} paddies within {def().radius}{' '}
              tiles surveyed.
            </div>
            <div class="faint">A surveyed paddy yields 25% more.</div>
          </section>
        </Show>

        <Show when={isAttackable(b()) && !isSite()}>
          <Health building={b()} />
        </Show>
        <Show when={b().upgrades.includes(Upgrade.stoneWalls)}>
          <div class="note">{STONE_WALLS_NOTE}</div>
        </Show>

        <PeopleSections building={b()} hooks={props.hooks} />

        <Show when={hasCycle(b())}>
          <section>
            <Show when={!forge()}>
              <Bar
                label="This cycle"
                value={b().progress01}
                about="How far the work in hand has come."
              />
            </Show>
            <Bar
              label="Last 5 minutes"
              value={b().productivity01}
              about="The share of the last five minutes it spent working."
            />
            <Show when={blessed().from}>
              {from => (
                <div class="faint">
                  {Math.round(blessed().bonus * 100)}% faster:{' '}
                  {buildingDef(from() || 1).name.toLowerCase()} nearby.
                </div>
              )}
            </Show>
            <Show when={halved()}>
              <div class="faint">
                Half speed while the upgrade is installed.
              </div>
            </Show>
          </section>
        </Show>

        <Show when={b().upgrade}>
          {upgrade => (
            <section>
              <h3>Installing: {upgradeDef(upgrade() || 1).name}</h3>
              <Show
                when={stillNeeded(b()).length > 0}
                fallback={
                  <Bar
                    label="Installing"
                    value={b().build01}
                    about="How far the upgrade has come."
                  />
                }
              >
                <div class="faint">Waiting for</div>
                <Goods amounts={b().needs} tips />
              </Show>
            </section>
          )}
        </Show>

        <Show when={props.hooks.onCommand && def().buildable}>
          <div class="actions">
            <For each={offers()}>
              {offer => (
                <TipButton
                  class="upgrade"
                  inactive={offer.lock !== null}
                  classList={{locked: offer.lock !== null}}
                  tip={upgradeTip(offer.def.id, offer.lock)}
                  onClick={() =>
                    props.hooks.onCommand?.({
                      kind: CommandKind.upgrade,
                      buildingId: b().id,
                      upgrade: offer.def.id,
                    })
                  }
                >
                  <Glyph name={offer.lock ? 'lock' : 'upgrade'} />
                  <span>
                    {offer.def.becomes ? 'Upgrade to ' : ''}
                    {offer.def.becomes
                      ? offer.def.name.toLowerCase()
                      : offer.def.name}
                  </span>
                  <Goods amounts={offer.def.cost} />
                  <Show when={offer.lock}>
                    <span class="card-note">{offer.lock}</span>
                  </Show>
                </TipButton>
              )}
            </For>
            <Show when={isSite() || b().upgrade}>
              <TipButton
                aria-pressed={b().priority}
                tip={SUPPLY_FIRST_WORDS}
                onClick={() =>
                  props.hooks.onCommand?.({
                    kind: CommandKind.setSitePriority,
                    buildingId: b().id,
                    priority: !b().priority,
                  })
                }
              >
                <Glyph name="flag" />
                Supply first
              </TipButton>
            </Show>
            <TipButton
              aria-pressed={b().paused}
              tip={b().paused ? RESUME_WORDS : PAUSE_WORDS}
              onClick={() =>
                props.hooks.onCommand?.({
                  kind: CommandKind.setPaused,
                  buildingId: b().id,
                  paused: !b().paused,
                })
              }
            >
              <Glyph name={b().paused ? 'play' : 'pause'} />
              {b().paused ? 'Resume' : 'Pause'}
            </TipButton>
            <TipButton
              class="danger"
              tip={DEMOLISH_WORDS}
              onClick={() =>
                props.hooks.onCommand?.({
                  kind: CommandKind.demolish,
                  buildingId: b().id,
                })
              }
            >
              <Glyph name="demolish" />
              Demolish
              <Show when={goodEntries(b().refund).length > 0}>
                <span class="refund">
                  +<Goods amounts={b().refund} />
                </span>
              </Show>
            </TipButton>
          </div>
        </Show>
      </Show>
    </aside>
  );
}

export function BuildingPanel(props: {hooks: HudHooks}): JSX.Element {
  // Keyed on whether there is one, not on the snapshot: each new snapshot
  // updates the panel in place, so focus and hover survive.
  return (
    <Show when={selectedBuilding()}>
      {b => <Panel building={b()} hooks={props.hooks} />}
    </Show>
  );
}
