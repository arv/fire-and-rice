/**
 * The match's interface: the top bar, the build menu, the panel for what is
 * selected, the control groups and the lines of news.
 */
import {For, Show, type JSX} from 'solid-js';
import {HOLD_KEY, ORDER_KEYS, STOP_KEY, type OrderMode} from '../input/orders';
import * as NetState from '../protocol/netStateEnum.ts';
import {buildingDef} from '../sim/defs/buildings';
import {unitDef} from '../sim/defs/units';
import {BuildingPanel} from './BuildingPanel';
import {PLACEMENT_WORDS, sizeLetter, siteWords} from './buildLock';
import {BuildMenu} from './BuildMenu';
import type {HudHooks} from './hooks';
import {Glyph, type GlyphName} from './icons';
import {Minimap} from './Minimap';
import {
  debugLines,
  groupChips,
  netStatus,
  notice,
  orderMode,
  placing,
  placingProblem,
  selectedUnits,
  unitSummary,
  violations,
} from './store';
import {TopBar} from './TopBar';

/** The orders that wait for a click, as the card offers them. */
const ARMED: readonly {
  mode: OrderMode;
  name: string;
  glyph: GlyphName;
  /** What the next click does while it is armed. */
  hint: string;
}[] = [
  {
    mode: 'attack',
    name: 'Attack move',
    glyph: 'soldier',
    hint: 'Click a spot to attack-move there, or an enemy to attack it.',
  },
  {
    mode: 'move',
    name: 'Move',
    glyph: 'move',
    hint: 'Click a spot to walk there past everything.',
  },
  {
    mode: 'patrol',
    name: 'Patrol',
    glyph: 'patrol',
    hint: 'Click the far end of the patrol.',
  },
];

function CommandCard(props: {
  orders: NonNullable<HudHooks['orders']>;
}): JSX.Element {
  const soldiers = (): boolean =>
    unitSummary().some(row => unitDef(row.kind).soldier);
  return (
    <>
      <div class="actions">
        <For each={ARMED}>
          {order => (
            <button
              aria-pressed={orderMode() === order.mode}
              onClick={() =>
                props.orders.arm(orderMode() === order.mode ? null : order.mode)
              }
            >
              <Glyph name={order.glyph} />
              {order.name} <kbd>{ORDER_KEYS[order.mode]}</kbd>
            </button>
          )}
        </For>
        <Show when={soldiers()}>
          <button onClick={() => props.orders.hold()}>
            <Glyph name="hold" />
            Hold <kbd>{HOLD_KEY}</kbd>
          </button>
        </Show>
        <button onClick={() => props.orders.stop()}>
          <Glyph name="stop" />
          Stop <kbd>{STOP_KEY}</kbd>
        </button>
      </div>
      <div class="faint">
        <Show
          when={ARMED.find(order => order.mode === orderMode())}
          fallback={
            <>
              Right-click to send. <kbd>Shift</kbd> queues. <kbd>Ctrl</kbd>+
              <kbd>1</kbd>…<kbd>9</kbd> makes a group.
            </>
          }
        >
          {order => (
            <>
              {order().hint} <kbd>Shift</kbd> queues. <kbd>Esc</kbd> cancels.
            </>
          )}
        </Show>
      </div>
    </>
  );
}

function UnitPanel(props: {hooks: HudHooks}): JSX.Element {
  return (
    <Show when={selectedUnits().length > 0}>
      <aside class="building-panel panel" aria-label="Selected people">
        <h2>{selectedUnits().length} selected</h2>
        <ul class="unit-list">
          <For each={unitSummary()}>
            {row => (
              <li>
                <span>
                  {row.count} × {unitDef(row.kind).name}
                </span>
                <div class="bar" title="Mean health">
                  <div style={{width: `${Math.round(row.health01 * 100)}%`}} />
                </div>
              </li>
            )}
          </For>
        </ul>
        <Show when={props.hooks.orders}>
          {orders => <CommandCard orders={orders()} />}
        </Show>
      </aside>
    </Show>
  );
}

function PlacingHint(): JSX.Element {
  return (
    <Show when={placing()}>
      {type => {
        const def = (): ReturnType<typeof buildingDef> => buildingDef(type());
        return (
          <div class="placing panel" role="status">
            <strong>{def().name}</strong>
            <span class="size">{sizeLetter(def())}</span>
            <span>{siteWords(def())}</span>
            <Show when={placingProblem()}>
              {why => (
                <span class="problem">
                  <Glyph name="warning" />
                  {PLACEMENT_WORDS[why()]}
                </span>
              )}
            </Show>
            <span class="faint">
              <kbd>Shift</kbd> places several. <kbd>Esc</kbd> cancels.
            </span>
          </div>
        );
      }}
    </Show>
  );
}

function Groups(props: {hooks: HudHooks}): JSX.Element {
  return (
    <div class="groups" role="toolbar" aria-label="Control groups">
      <For each={groupChips()}>
        {chip => (
          <button
            class="group panel"
            aria-pressed={chip.current}
            title={`Group ${chip.digit}: press again to go there`}
            onClick={() => props.hooks.onGroup(chip.digit)}
          >
            <kbd>{chip.digit}</kbd>
            <Show
              when={chip.building}
              fallback={
                <>
                  <Glyph name="people" />
                  {chip.count}
                </>
              }
            >
              {type => <span>{buildingDef(type()).name}</span>}
            </Show>
          </button>
        )}
      </For>
    </div>
  );
}

/** What to say about the connection; nothing while it is fine. */
function netTrouble(): string | null {
  const status = netStatus();
  if (!status || status.state === NetState.ok) return null;
  return status.state === NetState.gone
    ? status.message
    : 'Connection lost. Reconnecting…';
}

function News(): JSX.Element {
  return (
    <div class="news" aria-live="polite">
      {/* Keyed, so each new line is a new element and fades on its own. */}
      <Show when={notice()} keyed>
        {line => <div class="panel notice">{line}</div>}
      </Show>
      <Show when={netTrouble()}>
        {line => (
          <div class="panel" role="alert">
            {line()}
          </div>
        )}
      </Show>
      <Show when={violations().length > 0 || debugLines().length > 0}>
        <div class="panel debug">
          <For each={violations().slice(0, 5)}>
            {v => <div class="violation">{v}</div>}
          </For>
          <For each={debugLines()}>{line => <div>{line}</div>}</For>
        </div>
      </Show>
    </div>
  );
}

export function Hud(props: {hooks: HudHooks}): JSX.Element {
  return (
    // A mouse press must not leave a button focused, or the next Space
    // would press it again instead of pausing. Tab still focuses.
    <div class="hud" onMouseDown={e => e.preventDefault()}>
      <TopBar hooks={props.hooks} />
      <News />
      <div class="side">
        <BuildingPanel hooks={props.hooks} />
        <UnitPanel hooks={props.hooks} />
        <Minimap source={props.hooks.minimap} />
      </div>
      <div class="bottom">
        <Show when={props.hooks.onCommand}>
          <BuildMenu />
        </Show>
        <div class="bottom-middle">
          <PlacingHint />
          <Groups hooks={props.hooks} />
        </div>
      </div>
    </div>
  );
}
