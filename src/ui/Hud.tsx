/**
 * A placeholder HUD: enough to see the world tick and to send it orders.
 * Task 1D replaces it with the top bar, build menu and building panel of the
 * hand-off (section 13).
 */
import {For, Show, createMemo, createSignal, type JSX} from 'solid-js';
import {buildingDef, BUILDING_DEFS} from '../sim/defs/buildings';
import {goodDef, goodEntries, type GoodAmounts} from '../sim/defs/goods';
import {
  SEASON_NAMES,
  seasonAt,
  seasonProgress,
  yearAt,
} from '../sim/defs/seasons';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as Tab from '../sim/ids/buildMenuTabEnum.ts';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import type {BuildMenuTab, BuildingTypeId} from '../sim/ids/types';
import {
  debugLines,
  frameReading,
  myPlayerId,
  netStatus,
  notice,
  placing,
  players,
  selectedBuilding,
  selectedUnits,
  setPlacing,
  simTick,
  speed,
  violations,
} from './store';

export interface HudHooks {
  onSpeed(speed: number): void;
  /** Absent where there is nothing local to save. */
  onSave?: () => void;
  onSaveReplay?: () => void;
  onDemolish(buildingId: number): void;
  onMenu(): void;
}

const TABS: readonly [BuildMenuTab, string][] = [
  [Tab.food, 'Food'],
  [Tab.materials, 'Materials and iron'],
  [Tab.logistics, 'Trade and logistics'],
  [Tab.military, 'Military'],
  [Tab.culture, 'Culture and admin'],
];

const TIERS = ['', 'Village', 'Domain', 'Province'];

function pile(amounts: GoodAmounts): string {
  const parts = goodEntries(amounts).map(
    ([good, n]) => `${n} ${goodDef(good).name.toLowerCase()}`,
  );
  return parts.length > 0 ? parts.join(', ') : 'none';
}

const panel: JSX.CSSProperties = {
  'position': 'absolute',
  'padding': '8px 12px',
  'background': 'rgba(16, 20, 16, 0.86)',
  'color': '#ede5d0',
  'font-size': '13px',
  'border-radius': '6px',
  'pointer-events': 'auto',
};

export function Hud(props: {hooks: HudHooks}): JSX.Element {
  const [tab, setTab] = createSignal<BuildMenuTab>(Tab.materials);
  const me = createMemo(() => players().find(p => p.id === myPlayerId()));
  const offered = createMemo(() =>
    BUILDING_DEFS.filter(d => d.buildable && d.tab === tab()),
  );
  const toggle = (id: BuildingTypeId): void => {
    setPlacing(placing() === id ? null : id);
  };
  return (
    <>
      <div
        style={{
          ...panel,
          'top': '8px',
          'left': '8px',
          'right': '8px',
          'display': 'flex',
          'gap': '16px',
          'flex-wrap': 'wrap',
          'align-items': 'center',
        }}
      >
        <strong>
          {SEASON_NAMES[seasonAt(simTick())]}, year {yearAt(simTick())} (
          {Math.floor(seasonProgress(simTick()) * 100)}%)
        </strong>
        <span>Rice {me()?.stock[GoodId.rice] ?? 0}</span>
        <span>Coin {me()?.stock[GoodId.coin] ?? 0}</span>
        <span>Prestige {me()?.prestige ?? 0}</span>
        <span>
          People {me()?.population ?? 0} / {me()?.populationCap ?? 0}
        </span>
        <span>{TIERS[me()?.tier ?? 0]}</span>
        <span style={{'margin-left': 'auto'}}>
          tick {simTick()}
          <Show when={frameReading()}>
            {r => ` · ${r().fps} fps (worst ${r().worstMs} ms)`}
          </Show>
        </span>
        <For each={[0, 1, 2, 4]}>
          {s => (
            <button
              disabled={speed() === s}
              onClick={() => props.hooks.onSpeed(s)}
            >
              {s === 0 ? 'Pause' : `${s}x`}
            </button>
          )}
        </For>
        <Show when={props.hooks.onSave}>
          <button onClick={() => props.hooks.onSave?.()}>Save</button>
        </Show>
        <Show when={props.hooks.onSaveReplay}>
          <button onClick={() => props.hooks.onSaveReplay?.()}>
            Save replay
          </button>
        </Show>
        <button onClick={() => props.hooks.onMenu()}>Menu</button>
      </div>

      <div
        style={{...panel, 'bottom': '8px', 'left': '8px', 'max-width': '430px'}}
      >
        <div style={{'display': 'flex', 'gap': '4px', 'flex-wrap': 'wrap'}}>
          <For each={TABS}>
            {([id, name]) => (
              <button disabled={tab() === id} onClick={() => setTab(id)}>
                {name}
              </button>
            )}
          </For>
        </div>
        <div
          style={{
            'display': 'flex',
            'gap': '4px',
            'flex-wrap': 'wrap',
            'margin-top': '6px',
          }}
        >
          <For each={offered()}>
            {def => (
              <button
                title={`Costs ${pile(def.cost)}`}
                aria-pressed={placing() === def.id}
                onClick={() => toggle(def.id)}
              >
                {def.name}
              </button>
            )}
          </For>
        </div>
        <div style={{'margin-top': '6px', 'opacity': 0.75}}>
          Click or drag to select. Right-click to send. Wheel zooms, arrows and
          middle-drag pan. Escape cancels.
        </div>
      </div>

      <Show when={selectedBuilding() || selectedUnits().length > 0}>
        <div
          style={{
            ...panel,
            'bottom': '8px',
            'right': '8px',
            'max-width': '320px',
          }}
        >
          <Show
            when={selectedBuilding()}
            fallback={<div>{selectedUnits().length} selected</div>}
          >
            {b => (
              <>
                <strong>{buildingDef(b().type).name}</strong>
                <Show when={b().state === BuildingState.site}>
                  <div>Site, needs {pile(b().needs)}</div>
                </Show>
                <Show when={goodEntries(b().stock).length > 0}>
                  <div>In store: {pile(b().stock)}</div>
                </Show>
                <div>Waiting outside: {pile(b().outputs)}</div>
                <Show
                  when={
                    b().owner === myPlayerId() &&
                    buildingDef(b().type).buildable
                  }
                >
                  <button onClick={() => props.hooks.onDemolish(b().id)}>
                    Demolish
                  </button>
                </Show>
              </>
            )}
          </Show>
        </div>
      </Show>

      <div
        style={{
          ...panel,
          top: '56px',
          left: '8px',
          display:
            notice() ||
            netStatus() ||
            violations().length ||
            debugLines().length
              ? 'block'
              : 'none',
        }}
      >
        <div>{notice()}</div>
        <Show when={netStatus()}>
          {s => <div>Network state {s().state}</div>}
        </Show>
        <For each={violations().slice(0, 5)}>
          {v => <div style={{color: '#ff9a8a'}}>{v}</div>}
        </For>
        <For each={debugLines()}>{line => <div>{line}</div>}</For>
      </div>
    </>
  );
}
