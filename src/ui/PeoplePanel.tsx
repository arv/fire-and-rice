/**
 * The building panel's sections about people (task 2B): new settlers and
 * soldiers on order at the headquarters and castles, who is in a garrison,
 * and what the smithies keep in store.
 */
import {For, Show, createMemo, type JSX} from 'solid-js';
import type {BuildingSnap} from '../protocol/messages';
import {buildingDef} from '../sim/defs/buildings';
import {
  MAX_SMITHY_KEEP,
  MAX_TRAINING_QUEUE,
  type SmithyTarget,
} from '../sim/defs/economy';
import {goodDef, goodEntries} from '../sim/defs/goods';
import {unitDef} from '../sim/defs/units';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import type {UnitTypeId} from '../sim/ids/types';
import {TIER_NAMES} from './buildLock';
import {Goods} from './Cost';
import type {HudHooks} from './hooks';
import {GoodIcon, Glyph} from './icons';
import './people.css';
import {
  forgeLine,
  isRecruiting,
  movedUp,
  queued,
  recruitLine,
  smithingTier,
  SOLDIER_TYPES,
  trainingLacks,
  troopRows,
  withKeep,
} from './peopleView';
import {useMe} from './standing';

interface Props {
  building: BuildingSnap;
  hooks: HudHooks;
}

function Recruits(props: Props): JSX.Element {
  const me = useMe();
  const line = createMemo(() => recruitLine(props.building, me()));
  const percent = (): number => Math.round(props.building.progress01 * 100);
  return (
    <section>
      <h3>New settlers</h3>
      <div class="bar-row">
        <span>Next one</span>
        <div
          class="bar"
          role="progressbar"
          aria-label="Next settler"
          aria-valuenow={percent()}
        >
          <div style={{width: `${percent()}%`}} />
        </div>
        <span class="bar-value">{percent()}%</span>
      </div>
      <div class="note" classList={{warn: line().waiting}}>
        {line().text}
      </div>
    </section>
  );
}

function Order(props: Props & {unit: UnitTypeId}): JSX.Element {
  const def = (): ReturnType<typeof unitDef> => unitDef(props.unit);
  const count = (): number => queued(props.building, props.unit);
  const full = (): boolean =>
    props.building.training.length >= MAX_TRAINING_QUEUE;
  return (
    <li>
      <button
        class="order"
        aria-disabled={full()}
        classList={{locked: full()}}
        title={`Arm one more ${def().name.toLowerCase()}`}
        onClick={() =>
          props.hooks.onCommand?.({
            kind: CommandKind.assembleSoldier,
            buildingId: props.building.id,
            unit: props.unit,
          })
        }
      >
        <span>{def().name}</span>
        <Goods amounts={def().equipment ?? {}} />
      </button>
      <span class="count" title="On order">
        {count() > 0 ? count() : ''}
      </span>
      <button
        class="step"
        aria-label={`Take back one ${def().name.toLowerCase()}`}
        disabled={count() === 0}
        onClick={() =>
          props.hooks.onCommand?.({
            kind: CommandKind.cancelSoldier,
            buildingId: props.building.id,
            unit: props.unit,
          })
        }
      >
        −
      </button>
    </li>
  );
}

function Soldiers(props: Props): JSX.Element {
  const lacks = createMemo(() => trainingLacks(props.building));
  return (
    <section>
      <h3>Arm soldiers</h3>
      <ul class="orders">
        <For each={SOLDIER_TYPES}>
          {unit => <Order {...props} unit={unit} />}
        </For>
      </ul>
      <Show when={lacks()}>
        {text => <div class="note warn">{text()}</div>}
      </Show>
      <button
        class="keep"
        aria-pressed={props.building.keepGarrisons}
        title="Arm ashigaru or musketeers here, unasked, while a garrison has room"
        onClick={() =>
          props.hooks.onCommand?.({
            kind: CommandKind.setKeepGarrisons,
            buildingId: props.building.id,
            on: !props.building.keepGarrisons,
          })
        }
      >
        <Glyph name={props.building.keepGarrisons ? 'check' : 'soldier'} />
        Keep garrisons full
      </button>
    </section>
  );
}

/** What carriers have brought a castle, which has no store of its own. */
function Brought(props: Props): JSX.Element {
  return (
    <Show
      when={
        buildingDef(props.building.type).store === 'none' &&
        goodEntries(props.building.inputs).length > 0
      }
    >
      <section>
        <h3>Brought here</h3>
        <Goods amounts={props.building.inputs} />
      </section>
    </Show>
  );
}

/** The most one order can send out: the biggest garrison there is. */
const MOST_SENT_OUT = 16;

/** The player's ways in and out of a garrison (task 2D's orders). */
function InAndOut(props: Props): JSX.Element {
  const sendOut = (count: number): void => {
    props.hooks.onCommand?.({
      kind: CommandKind.ungarrison,
      buildingId: props.building.id,
      count,
    });
  };
  return (
    <>
      <Show when={props.hooks.onCommand}>
        <Show
          when={props.building.garrison > 1}
          fallback={
            <div class="faint">
              <Show
                when={props.building.garrison > 0}
                fallback="Right-click here with soldiers to send them in."
              >
                The last one stays inside.
              </Show>
            </div>
          }
        >
          <div class="actions">
            <button onClick={() => sendOut(1)}>Send one out</button>
            <button onClick={() => sendOut(MOST_SENT_OUT)}>
              Send all but one out
            </button>
          </div>
        </Show>
      </Show>
      <Show when={props.building.type === BuildingTypeId.castle}>
        <div class="faint">
          A castle mends and heals only while it has rice, and wears down when
          besieged without.
        </div>
      </Show>
    </>
  );
}

function Garrison(props: Props): JSX.Element {
  const rows = createMemo(() => troopRows(props.building.troops));
  return (
    <section>
      <h3>Garrison</h3>
      <div class="worker">
        <Glyph name="soldier" />
        {props.building.garrison} / {buildingDef(props.building.type).garrison}
      </div>
      <ul class="troops">
        <For each={rows()}>
          {row => (
            <li>
              <span>
                {row.count} × {unitDef(row.kind).name}
              </span>
              <span class="faint">rank {row.rank}</span>
            </li>
          )}
        </For>
      </ul>
      <InAndOut {...props} />
    </section>
  );
}

function Smithy(props: Props): JSX.Element {
  const me = useMe();
  const targets = createMemo(() => me()?.smithy ?? []);
  const send = (next: ReturnType<typeof targets>): void =>
    props.hooks.onCommand?.({
      kind: CommandKind.setSmithyPriorities,
      targets: next,
    });
  const doing = createMemo(() => forgeLine(props.building));
  return (
    <section>
      <h3>All smithies keep in store</h3>
      <Show when={doing()}>{text => <div class="note">{text()}</div>}</Show>
      {/* By position: a line keeps its buttons, and their focus, as its
          numbers change. */}
      <ol class="targets">
        <For each={targets().map((_, i) => i)}>
          {i => {
            const t = (): SmithyTarget => targets()[i]!;
            const later = (): string | null => {
              const tier = smithingTier(t().good);
              return tier && (me()?.tier ?? 0) < tier ? TIER_NAMES[tier] : null;
            };
            const name = (): string => goodDef(t().good).name;
            return (
              <li classList={{off: t().keep === 0}}>
                <button
                  class="step"
                  aria-label={`${name()}: forge sooner`}
                  title="Forge sooner"
                  disabled={i === 0}
                  onClick={() => send(movedUp(targets(), i))}
                >
                  <Glyph name="upgrade" />
                </button>
                <span class="item" title={later() ? `From ${later()}` : name()}>
                  <GoodIcon good={t().good} />
                  {name()}
                  <Show when={later()}>
                    <Glyph name="lock" label={`From ${later()}`} />
                  </Show>
                </span>
                <span class="faint" title="In store now">
                  {me()?.stock[t().good] ?? 0} of
                </span>
                <button
                  class="step"
                  aria-label={`${name()}: keep one fewer`}
                  disabled={t().keep === 0}
                  onClick={() => send(withKeep(targets(), i, t().keep - 1))}
                >
                  −
                </button>
                <span class="count">{t().keep}</span>
                <button
                  class="step"
                  aria-label={`${name()}: keep one more`}
                  disabled={t().keep >= MAX_SMITHY_KEEP}
                  onClick={() => send(withKeep(targets(), i, t().keep + 1))}
                >
                  +
                </button>
              </li>
            );
          }}
        </For>
      </ol>
      <div class="note">
        A tool or weapon somebody is waiting for comes first.
      </div>
    </section>
  );
}

/** Whichever of the sections a building of one's own has. */
export function PeopleSections(props: Props): JSX.Element {
  const built = (): boolean => props.building.state === BuildingState.built;
  return (
    <>
      <Show when={isRecruiting(props.building)}>
        <Recruits {...props} />
        <Show when={props.hooks.onCommand}>
          <Soldiers {...props} />
        </Show>
        <Brought {...props} />
      </Show>
      <Show when={built() && buildingDef(props.building.type).garrison > 0}>
        <Garrison {...props} />
      </Show>
      <Show
        when={
          built() &&
          props.building.type === BuildingTypeId.smithy &&
          props.hooks.onCommand
        }
      >
        <Smithy {...props} />
      </Show>
    </>
  );
}
