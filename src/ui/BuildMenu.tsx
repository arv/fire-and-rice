/**
 * The build menu: the design board's five columns as tabs. A building that
 * is not open yet is greyed and says what would open it. The letter marked in
 * a tab or a building is its key in the build chord (input/buildKeys.ts).
 */
import {For, Show, createMemo, type JSX} from 'solid-js';
import {
  BUILD_CHORD_KEY,
  BUILD_TABS,
  buildKey,
  buildTab,
} from '../input/buildKeys';
import {BUILDING_DEFS, type BuildingDef} from '../sim/defs/buildings';
import {buildingLock, footprintWords, siteWords} from './buildLock';
import {Goods} from './Cost';
import {Glyph} from './icons';
import {Hotkey} from './shortcut';
import {useStanding} from './standing';
import {
  buildChord,
  menuTab,
  placing,
  setBuildChord,
  setMenuTab,
  setPlacing,
} from './store';

/** What the chord is waiting for, or how to start one. */
function ChordHint(): JSX.Element {
  return (
    <p class="build-head" aria-live="polite">
      <strong>
        <Hotkey label="Build" k={BUILD_CHORD_KEY} />
      </strong>
      <Show
        when={buildChord()}
        fallback={
          <span class="faint">
            Press <kbd>{BUILD_CHORD_KEY}</kbd>, then a category’s letter and a
            building’s.
          </span>
        }
      >
        {chord => (
          <Show
            when={chord().tab !== null}
            fallback={
              <span>
                Now a category’s letter. <kbd>Esc</kbd> cancels.
              </span>
            }
          >
            <span>
              Now a letter in {buildTab(chord().tab!).name}. <kbd>Esc</kbd> goes
              back.
            </span>
          </Show>
        )}
      </Show>
    </p>
  );
}

export function BuildMenu(): JSX.Element {
  const standing = useStanding();
  const offered = createMemo(() =>
    BUILDING_DEFS.filter(d => d.buildable && d.tab === menuTab()),
  );
  /** Which letters the chord wants next, for the style to light up. */
  const wants = (): 'tab' | 'building' | undefined => {
    const chord = buildChord();
    if (!chord) return undefined;
    return chord.tab === null ? 'tab' : 'building';
  };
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
          setBuildChord(null);
          if (lock() === null) setPlacing(placing() === def.id ? null : def.id);
        }}
      >
        <span class="card-name">
          <Hotkey label={def.name} k={buildKey(def.id)} />
          <span
            class="footprint faint"
            title={`${def.size} by ${def.size} tiles`}
          >
            {footprintWords(def)}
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
    <nav class="build-menu panel" aria-label="Build" data-wants={wants()}>
      <ChordHint />
      <div class="tabs" role="tablist">
        <For each={BUILD_TABS}>
          {({tab, name, key}) => (
            <button
              role="tab"
              aria-selected={menuTab() === tab}
              onClick={() => {
                setBuildChord(null);
                setMenuTab(tab);
              }}
            >
              <Hotkey label={name} k={key} />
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
