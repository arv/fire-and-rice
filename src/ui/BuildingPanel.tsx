/**
 * The building panel (hand-off section 13): worker and tool, the inputs that
 * are there or missing, output waiting, the cycle in hand, productivity over
 * the last five minutes, upgrade, pause and demolish; a market's trade and
 * what a shrine or scribe reaches. What each line says is worked out in
 * buildingView.ts.
 */
import {For, Index, Show, createMemo, type JSX} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import {buildingDef} from '../sim/defs/buildings';
import {PRODUCTIVITY_WINDOW_TICKS} from '../sim/defs/economy';
import {goodDef, goodEntries, type GoodAmounts} from '../sim/defs/goods';
import {PRESTIGE_PER_CEREMONY} from '../sim/defs/prestige';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import {unitDef} from '../sim/defs/units';
import {SURVEY_YIELD, upgradeDef} from '../sim/defs/upgrades';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import type {GoodId as Good} from '../sim/ids/types';
import * as UnitTypeId from '../sim/ids/unitTypeIdEnum.ts';
import * as Upgrade from '../sim/ids/upgradeIdEnum.ts';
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
  townBonus,
  townReach,
  produces,
  shelves,
  statusLine,
  stillNeeded,
  upgradeOffers,
  workerLine,
  type ForgeView,
  type InputLine,
  type UpgradeOffer,
} from './buildingView';
import {TIER_NAMES} from './buildLock';
import './buildingPanel.css';
import {Goods} from './Cost';
import {FieldStatus} from './FieldStatus';
import {fieldLine} from './fieldView';
import type {HudHooks} from './hooks';
import {GoodIcon, Glyph} from './icons';
import {Trade} from './MarketPanel';
import {coinToSpend, goodsToSell} from './marketView';
import {PeopleSections} from './PeoplePanel';
import {QuarryMixSection} from './QuarryMixSection';
import {Stack} from './Stack';
import {useMe, useStanding} from './standing';
import {myPlayerId, players, selectedBuilding, simTick} from './store';
import {Info, TipButton} from './Tooltip';
import {
  castleTownReachWords,
  DEMOLISH_WORDS,
  paddyBonusWords,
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
import {WorkAreaSection} from './WorkAreaSection';

function Bar(props: {
  /** Left out, the bar is all there is: no label, no figure. */
  label?: string;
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
    <div class="bar-row" classList={{bare: !props.label}}>
      <Show when={props.label}>
        <Info tabindex={-1} tip={props.about}>
          {props.label}
        </Info>
      </Show>
      <div
        class="bar"
        role="progressbar"
        aria-label={props.label || props.about}
        aria-valuenow={percent()}
      >
        <div
          classList={{falling: falling()}}
          style={{width: `${percent()}%`}}
        />
      </div>
      <Show when={props.label}>
        <span class="bar-value">{percent()}%</span>
      </Show>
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
          text: `${props.line.have} here, ${props.line.need} per job.`,
          note: props.line.missing ? 'Missing' : null,
        }}
      >
        <Show when={props.line.good} fallback={<Glyph name="food" />}>
          <GoodIcon good={props.line.good || 1} />
        </Show>
        <span>
          <span class="have">{props.line.have}</span>
          <span class="faint"> / {props.line.need}</span>
        </span>
        <Show when={props.line.missing}>
          <Glyph name="warning" class="badge" label="Missing" />
        </Show>
      </Info>
    </li>
  );
}

function Pile(props: {
  title: string;
  amounts: GoodAmounts;
  /** Every place, as `shelves` gives them, empty ones too. */
  entries?: readonly [Good, number][];
}): JSX.Element {
  return (
    <section>
      <h3>{props.title}</h3>
      <Show
        when={(props.entries ?? goodEntries(props.amounts)).length > 0}
        fallback={<div class="faint">Nothing</div>}
      >
        <Goods amounts={props.amounts} entries={props.entries} tips />
      </Show>
    </section>
  );
}

/** What the smith has in hand or will start next, and how far it has
 * come. The same two lines whatever he is doing, so nothing below moves as
 * he starts and stops. */
function Forge(props: {view: ForgeView}): JSX.Element {
  return (
    <section class="forge">
      <h3>The smith</h3>
      <div class="forge-head">
        <Show when={props.view.good} fallback={<Glyph name="check" />}>
          <GoodIcon good={props.view.good || 1} />
        </Show>
        {props.view.head}
      </div>
      <Bar
        value={props.view.progress}
        about="How far the smith has come with it."
      />
    </section>
  );
}

/** What a survey adds to a paddy's crop. */
const SURVEYED_WORDS = `+${Math.round((SURVEY_YIELD - 1) * 100)}% crop.`;
/** The tea a ceremony uses. */
const CEREMONY_TEA =
  buildingDef(BuildingTypeId.teaHouse).recipes[0]!.inputs[GoodId.tea] ?? 0;
const WINDOW_MINUTES = PRODUCTIVITY_WINDOW_TICKS / TICKS_PER_SECOND / 60;

/** What is left of a building that can be attacked. */
function Health(props: {building: BuildingSnap}): JSX.Element {
  return (
    <section>
      <Bar
        label="Health"
        value={props.building.hp / props.building.maxHp}
        about="At 0 the building is destroyed."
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
  const statusShown = (): boolean =>
    isSite() ||
    status().tone !== 'good' ||
    (def().workers > 0 && fieldLine(b(), simTick()) === null);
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
              {TIER_NAMES[tier() || 1]}. +{def().popCap} population limit.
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
                tip={`Surveyed by a scribe: ${SURVEYED_WORDS}`}
              >
                Surveyed
              </Info>
            </Show>
          </div>
        </Show>

        {/* A paddy's field says more than "Working" would. A building that
            can be paused keeps the line's place, unseen, for "Paused". */}
        <Show
          when={statusShown() || (props.hooks.onCommand && def().buildable)}
        >
          <Info
            class={`status ${status().tone}`}
            classList={{absent: !statusShown()}}
            aria-hidden={statusShown() ? undefined : 'true'}
            tip={statusWords(b())}
          >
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
                  tip="Whether the worker is here."
                >
                  <Stack
                    words={['Here', 'Not here']}
                    shown={w().staffed ? 'Here' : 'Not here'}
                  />
                </Info>
                <Show
                  when={w().tool}
                  fallback={<span class="faint">No tool needed</span>}
                >
                  {/* The tool on a line of its own, where it can grow by
                      "missing" and move nothing. */}
                  <span class="line-end" />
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

        <QuarryMixSection building={b()} hooks={props.hooks} />

        <WorkAreaSection building={b()} hooks={props.hooks} />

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
          <Pile title="In store" amounts={b().stock} entries={shelves(b())} />
          <Show when={goodEntries(b().outputs).length > 0}>
            <Pile title="Waiting outside" amounts={b().outputs} />
          </Show>
        </Show>

        <Show when={goodEntries(b().quay).length > 0}>
          <Pile title="Waiting for a boat" amounts={b().quay} />
        </Show>

        <Show when={isMarket()}>
          <Show when={props.hooks.onCommand}>
            <Trade
              building={b()}
              hooks={props.hooks}
              town={townBonus(b(), around())}
              around={around()}
            />
          </Show>
          <Pile title="Waiting to be sold" amounts={goodsToSell(b())} />
          <Pile title="Coin to buy with" amounts={coinToSpend(b())} />
        </Show>

        <Show when={b().type === BuildingTypeId.teaHouse && !isSite()}>
          <section>
            <h3>Ceremony</h3>
            <div>
              Each uses {CEREMONY_TEA} tea: +{PRESTIGE_PER_CEREMONY} prestige.
            </div>
            <div class="faint">
              {ceremonyLine(
                b(),
                around(),
                (players().find(p => p.id === b().owner)?.stipendOwed ?? 0) > 0,
              )}
            </div>
          </section>
        </Show>

        <Show when={b().type === BuildingTypeId.harbour && !isSite()}>
          <section>
            <h3>Imports</h3>
            <div>
              Saltpetre: {saltpetreTenths(me()?.economyPolicy ?? 0) / 10} coin
              each, bought when your powder mills need it.
            </div>
            <div class="faint">
              Its boat also carries up to {unitDef(UnitTypeId.boat).carry} goods
              between your harbours.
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
              +{Math.round(def().speedAura * 100)}% speed for workplaces within{' '}
              {def().radius} tiles
              {b().staffed && !b().paused ? '' : ' once it is staffed'}. Not
              paddies or tea.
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
            <div class="faint">A surveyed paddy: {SURVEYED_WORDS}</div>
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
                label="Progress"
                value={b().progress01}
                about="How far the current work has come."
              />
            </Show>
            <Bar
              label={`Last ${WINDOW_MINUTES} minutes`}
              value={b().productivity01}
              about={`Share of the last ${WINDOW_MINUTES} minutes spent working.`}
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

        {/* At the foot of the panel, whatever is above: Pause and Demolish
            stay where they were from one building to the next. */}
        <Show when={props.hooks.onCommand && def().buildable}>
          <div class="panel-foot">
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
            </div>
            {/* Pause first, Demolish beside it, on the panel's last line. */}
            <div class="actions foot-row">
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
                <Stack
                  words={['Pause', 'Resume']}
                  shown={b().paused ? 'Resume' : 'Pause'}
                />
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
