/**
 * The building panel (hand-off section 13): worker and tool, the inputs that
 * are there or missing, output waiting, the cycle in hand, productivity over
 * the last five minutes, upgrade, pause and demolish. What each line says is
 * worked out in buildingView.ts.
 */
import {For, Show, createMemo, type JSX} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import {buildingDef} from '../sim/defs/buildings';
import {goodDef, goodEntries, type GoodAmounts} from '../sim/defs/goods';
import {upgradeDef} from '../sim/defs/upgrades';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import {isAttackable} from '../sim/systems/combatRules';
import {
  inputLines,
  produces,
  statusLine,
  stillNeeded,
  upgradeOffers,
  workerLine,
  type InputLine,
} from './buildingView';
import {Goods} from './Cost';
import {FieldStatus} from './FieldStatus';
import {fieldLine} from './fieldView';
import type {HudHooks} from './hooks';
import {GoodIcon, Glyph} from './icons';
import {PeopleSections} from './PeoplePanel';
import {useStanding} from './standing';
import {myPlayerId, selectedBuilding, simTick} from './store';

function Bar(props: {label: string; value: number}): JSX.Element {
  const percent = (): number => Math.round(props.value * 100);
  return (
    <div class="bar-row">
      <span>{props.label}</span>
      <div
        class="bar"
        role="progressbar"
        aria-label={props.label}
        aria-valuenow={percent()}
      >
        <div style={{width: `${percent()}%`}} />
      </div>
      <span class="bar-value">{percent()}%</span>
    </div>
  );
}

function Input(props: {line: InputLine}): JSX.Element {
  const name = (): string =>
    props.line.good ? goodDef(props.line.good).name : 'Food';
  return (
    <li
      class="slot"
      classList={{missing: props.line.missing}}
      title={`${name()}: ${props.line.have} here, ${props.line.need} a cycle${
        props.line.missing ? ' (missing)' : ''
      }`}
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
        <Goods amounts={props.amounts} />
      </Show>
    </section>
  );
}

/** What is left of a building that can be attacked. */
function Health(props: {building: BuildingSnap}): JSX.Element {
  return (
    <section>
      <Bar label="Walls" value={props.building.hp / props.building.maxHp} />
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
  const offers = createMemo(() => upgradeOffers(b(), standing()));
  const isSite = (): boolean => b().state === BuildingState.site;
  return (
    <aside class="building-panel panel" aria-label={def().name}>
      <h2>{def().name}</h2>
      <Show
        when={own()}
        fallback={
          <>
            <div class="faint">A rival’s. Only what is outside shows.</div>
            <Show when={isAttackable(b()) && !isSite()}>
              <Health building={b()} />
            </Show>
            <Pile title="Waiting outside" amounts={b().outputs} />
          </>
        }
      >
        {/* A paddy's field says more than "Working" would. */}
        <Show
          when={
            isSite() ||
            status().tone !== 'good' ||
            (def().workers > 0 && fieldLine(b(), simTick()) === null)
          }
        >
          <div class={`status ${status().tone}`}>
            <Show
              when={status().good}
              fallback={
                <Glyph name={status().tone === 'good' ? 'check' : 'warning'} />
              }
            >
              <GoodIcon good={status().good || 1} />
            </Show>
            {isSite() && !b().paused ? 'Building site' : status().text}
          </div>
        </Show>

        <Show when={isSite()}>
          <section>
            <h3>Waiting for</h3>
            <Show
              when={stillNeeded(b()).length > 0}
              fallback={<Bar label="Building" value={b().build01} />}
            >
              <Goods amounts={b().needs} />
            </Show>
          </section>
        </Show>

        <FieldStatus building={b()} />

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
                <span class="tag" classList={{warn: !w().staffed}}>
                  {w().staffed ? 'Here' : 'Not here'}
                </span>
                <Show
                  when={w().tool}
                  fallback={<span class="faint">No tool needed</span>}
                >
                  <span
                    class="tag"
                    classList={{warn: w().toolMissing}}
                    title={w().toolMissing ? 'None in store' : 'Its tool'}
                  >
                    <GoodIcon good={w().tool || 1} />
                    {goodDef(w().tool || 1).name}
                    {w().toolMissing ? ' missing' : ''}
                  </span>
                </Show>
              </div>
            </section>
          )}
        </Show>

        <Show when={inputs().length > 0}>
          <section>
            <h3>Inputs</h3>
            <ul class="slots">
              <For each={inputs()}>{line => <Input line={line} />}</For>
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

        <Show when={isAttackable(b()) && !isSite()}>
          <Health building={b()} />
        </Show>

        <PeopleSections building={b()} hooks={props.hooks} />

        <Show when={produces(b())}>
          <section>
            <Bar label="This cycle" value={b().progress01} />
            <Bar label="Last 5 minutes" value={b().productivity01} />
          </section>
        </Show>

        <Show when={b().upgrade}>
          {upgrade => (
            <section>
              <h3>Installing: {upgradeDef(upgrade() || 1).name}</h3>
              <Show
                when={stillNeeded(b()).length > 0}
                fallback={<Bar label="Installing" value={b().build01} />}
              >
                <div class="faint">Waiting for</div>
                <Goods amounts={b().needs} />
              </Show>
            </section>
          )}
        </Show>

        <Show when={props.hooks.onCommand && def().buildable}>
          <div class="actions">
            <For each={offers()}>
              {offer => (
                <button
                  class="upgrade"
                  aria-disabled={offer.lock !== null}
                  classList={{locked: offer.lock !== null}}
                  onClick={() => {
                    if (offer.lock !== null) return;
                    props.hooks.onCommand?.({
                      kind: CommandKind.upgrade,
                      buildingId: b().id,
                      upgrade: offer.def.id,
                    });
                  }}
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
                </button>
              )}
            </For>
            <Show when={isSite()}>
              <button
                aria-pressed={b().priority}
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
              </button>
            </Show>
            <button
              aria-pressed={b().paused}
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
            </button>
            <button
              class="danger"
              onClick={() =>
                props.hooks.onCommand?.({
                  kind: CommandKind.demolish,
                  buildingId: b().id,
                })
              }
            >
              <Glyph name="demolish" />
              Demolish
            </button>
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
