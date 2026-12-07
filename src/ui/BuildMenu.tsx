/**
 * The build menu: the design board's five columns as tabs. A building that
 * is not open yet is greyed and says what would open it. A campaign mission
 * shows only its own buildings, and no tab that would be empty; what it
 * leaves out keeps its place unseen, so that the menu is laid out the same
 * in every match. The letter marked in a tab or a building is its key in the
 * build chord (input/buildKeys.ts).
 */
import {For, Show, createMemo, type JSX} from 'solid-js';
import {
  BUILD_CHORD_KEY,
  BUILD_TABS,
  buildKey,
  buildShortcut,
  buildTab,
} from '../input/buildKeys';
import {BUILDING_DEFS, type BuildingDef} from '../sim/defs/buildings';
import {
  buildingLock,
  footprintWords,
  inMatch,
  menuBuildings,
  siteWords,
} from './buildLock';
import {Goods} from './Cost';
import {Glyph} from './icons';
import {floatHud} from './screen';
import {Hotkey} from './shortcut';
import {useStanding} from './standing';
import {
  buildChord,
  menuTab,
  mission,
  placing,
  portraits,
  setBuildChord,
  setMenuTab,
  setPlacing,
} from './store';
import {TipButton} from './Tooltip';
import {buildingTip, tabTip} from './tooltipText';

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
  // Apart, so that the objectives' progress does not redo the lists.
  const missionId = createMemo(() => mission()?.id);
  const cards = createMemo(() =>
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
      <TipButton
        class="building-card"
        classList={{
          locked: lock() !== null,
          absent: !inMatch(def.id, missionId()),
        }}
        // Not `disabled`: a locked card still has to explain itself on
        // hover and to a screen reader.
        inactive={lock() !== null}
        aria-pressed={placing() === def.id}
        tip={buildingTip(def, lock(), buildShortcut(def.id).join(' '))}
        onClick={() => setPlacing(placing() === def.id ? null : def.id)}
      >
        <Show when={floatHud}>
          <span class="portrait">
            <Show when={portraits().get(def.id)}>
              {src => <img src={src()} alt="" />}
            </Show>
          </span>
        </Show>
        <span class="card-name">
          <Hotkey label={def.name} k={buildKey(def.id)} />
          <span class="footprint faint">{footprintWords(def)}</span>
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
      </TipButton>
    );
  };
  return (
    <nav class="build-menu panel" aria-label="Build" data-wants={wants()}>
      <ChordHint />
      <div class="tabs" role="tablist">
        <For each={BUILD_TABS}>
          {({tab, name, key}) => {
            /** Whether the mission has nothing of this category. A large
             * screen then keeps its place; a phone shows it unlit. */
            const absent = (): boolean =>
              menuBuildings(tab, missionId()).length === 0;
            return (
              <TipButton
                role="tab"
                classList={{absent: absent(), locked: absent()}}
                inactive={absent()}
                aria-selected={menuTab() === tab}
                tip={{
                  ...tabTip(tab, missionId()),
                  shortcut: `${BUILD_CHORD_KEY} ${key}`,
                }}
                onClick={() => {
                  setBuildChord(null);
                  setMenuTab(tab);
                }}
              >
                <Hotkey label={name} k={key} />
              </TipButton>
            );
          }}
        </For>
      </div>
      {/* A click on any card, a locked one too, ends a half-typed chord. */}
      <div class="cards" role="tabpanel" onClick={() => setBuildChord(null)}>
        <For each={cards()}>{card}</For>
      </div>
    </nav>
  );
}
