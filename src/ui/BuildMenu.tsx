/**
 * The build menu: the design board's five columns as tabs. A building that
 * is not open yet is greyed and says what would open it.
 */
import {For, Show, createMemo, createSignal, type JSX} from 'solid-js';
import {BUILDING_DEFS, type BuildingDef} from '../sim/defs/buildings';
import * as Tab from '../sim/ids/buildMenuTabEnum.ts';
import type {BuildMenuTab} from '../sim/ids/types';
import {buildingLock, sizeLetter, siteWords} from './buildLock';
import {Goods} from './Cost';
import {Glyph} from './icons';
import {useStanding} from './standing';
import {placing, setPlacing} from './store';

const TABS: readonly [BuildMenuTab, string][] = [
  [Tab.food, 'Food'],
  [Tab.materials, 'Materials and iron'],
  [Tab.logistics, 'Trade and logistics'],
  [Tab.military, 'Military'],
  [Tab.culture, 'Culture and admin'],
];

export function BuildMenu(): JSX.Element {
  const [tab, setTab] = createSignal<BuildMenuTab>(Tab.materials);
  const standing = useStanding();
  const offered = createMemo(() =>
    BUILDING_DEFS.filter(d => d.buildable && d.tab === tab()),
  );
  const card = (def: BuildingDef): JSX.Element => {
    const lock = createMemo(() => buildingLock(def, standing()));
    return (
      <button
        class="building-card"
        classList={{locked: lock() !== null}}
        // Not `disabled`: a locked card still has to explain itself on
        // hover and to a screen reader.
        aria-disabled={lock() !== null}
        aria-pressed={placing() === def.id}
        title={`${def.name}: ${siteWords(def).toLowerCase()}`}
        onClick={() => {
          if (lock() === null) setPlacing(placing() === def.id ? null : def.id);
        }}
      >
        <span class="card-name">
          {def.name}
          <span class="size" title={`${def.size} by ${def.size} tiles`}>
            {sizeLetter(def)}
          </span>
        </span>
        <Goods amounts={def.cost} />
        <Show
          when={lock()}
          fallback={<span class="card-note faint">{siteWords(def)}</span>}
        >
          <span class="card-note">
            <Glyph name="lock" />
            {lock()}
          </span>
        </Show>
      </button>
    );
  };
  return (
    <nav class="build-menu panel" aria-label="Build">
      <div class="tabs" role="tablist">
        <For each={TABS}>
          {([id, name]) => (
            <button
              role="tab"
              aria-selected={tab() === id}
              onClick={() => setTab(id)}
            >
              {name}
            </button>
          )}
        </For>
      </div>
      <div class="cards" role="tabpanel">
        <For each={offered()}>{card}</For>
      </div>
    </nav>
  );
}
