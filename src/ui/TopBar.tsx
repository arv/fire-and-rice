/**
 * The top bar (hand-off section 13, docs/rebuild/hud.md): the season's seal,
 * whose rim fills as the season passes, its name and the year; rice, coin,
 * prestige, people and their limit, the tier and the policies' key on one
 * slate; the vassals and the weather; and at the far end, the windows on a
 * slate of their own, then the paces and Menu as icons on another.
 */
import {For, Show, createMemo, createUniqueId, type JSX} from 'solid-js';
import {fpsShown} from '../account/viewSettings.ts';
import {
  SEASON_NAMES,
  seasonAt,
  seasonProgress,
  yearAt,
} from '../sim/defs/seasons';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import {TIER_NAMES} from './buildLock';
import {DistributionButton} from './Distribution';
import {SURRENDER_DIALOG, useEnd} from './EndScreen';
import {stillPlaying, timeLimitOf} from './endView';
import type {HudHooks} from './hooks';
import {GoodIcon, Glyph, type GlyphName} from './icons';
import {PolicyButton, PolicySheet} from './Policies';
import {compactScreen} from './screen';
import {SETTINGS_DIALOG} from './SettingsDialog.tsx';
import {Stack} from './Stack';
import {useMe} from './standing';
import {StatisticsButton} from './Statistics';
import {
  endClosed,
  frameReading,
  myPlayerId,
  outcome,
  players,
  setEndClosed,
  simTick,
  speed,
  standstill,
  variety,
  weather,
} from './store';
import {Vassals} from './Submission';
import {Info, TipButton} from './Tooltip';
import {
  PEOPLE_WORDS,
  prestigeWords,
  STANDSTILL,
  RAIN_WORDS,
  riceWords,
  seasonWords,
  TIER_WORDS,
  TYPHOON_WORDS,
} from './tooltipText';
import {varietyLabel, varietyLines} from './varietyView';

const SEASON_GLYPHS: readonly GlyphName[] = [
  'spring',
  'summer',
  'autumn',
  'winter',
];

/** Speed, icon, name, what it does, and its key. */
const SPEEDS: readonly [number, GlyphName, string, string, string?][] = [
  [0, 'pause', 'Pause', 'Pause the game.', 'Space'],
  [1, 'play', 'Normal speed', 'Run at normal speed.'],
  [2, 'faster', 'Twice as fast', 'Run at 2× speed.'],
  [4, 'fastest', 'Four times as fast', 'Run at 4× speed.'],
];

/** Pause and the three paces, pressed one at a time. */
function Pace(props: {onSpeed: (speed: number) => void}): JSX.Element {
  return (
    <div class="segmented" role="group" aria-label="Game speed">
      <For each={SPEEDS}>
        {([value, glyph, label, about, key]) => (
          <TipButton
            aria-pressed={speed() === value}
            aria-label={label}
            inactive={standstill()}
            tip={{
              title: label,
              text: about,
              shortcut: key,
              note: standstill() ? STANDSTILL : null,
            }}
            onClick={() => props.onSpeed(value)}
          >
            <Glyph name={glyph} />
          </TipButton>
        )}
      </For>
    </div>
  );
}

function Stat(props: {
  label: string;
  about: string;
  value: JSX.Element;
  /** Room kept for the figure, in digits: it grows into it, and nothing
   * after it moves. */
  digits: number;
  children: JSX.Element;
  warn?: boolean;
}): JSX.Element {
  return (
    <Info
      class="stat"
      classList={{warn: props.warn}}
      tip={{title: props.label, text: props.about}}
    >
      {props.children}
      <span class="stat-value" style={{'--digits': `${props.digits}`}}>
        {props.value}
      </span>
      <span class="sr-only">{props.label}</span>
    </Info>
  );
}

/** The match's omens, and its home ground when it is not the valley, for
 * as long as the match lasts (varietyView.ts). */
function Omens(): JSX.Element {
  const label = createMemo(() => varietyLabel(variety()));
  return (
    <Show when={label()}>
      <Info
        class="omens"
        tip={{
          title: variety().omens.length > 0 ? 'Omens' : 'Home ground',
          text: varietyLines(variety())
            .map(l => `${l.name}: ${l.about}`)
            .join(' '),
        }}
      >
        <Glyph name="omen" />
        <span class="omens-names">{label()}</span>
      </Info>
    </Show>
  );
}

/** Rain, or the typhoon's warning, in one place as wide as the widest of
 * them. Kept, unseen, while the sky is calm. */
function Weather(props: {seconds: number | null}): JSX.Element {
  const rain = (): boolean => weather().rain && props.seconds === null;
  return (
    <div class="weather stack">
      <Info
        class="rain"
        classList={{sizer: !rain()}}
        tip={{title: 'Rain', text: RAIN_WORDS}}
      >
        <Glyph name="rain" />
        Rain
      </Info>
      <div class="sizer" aria-hidden="true">
        {/* The longest the warning says, for its room. */}
        <span class="typhoon">
          <Glyph name="typhoon" />
          <span>
            Typhoon in <span class="figure">20</span> s
          </span>
        </span>
      </div>
      <div role="alert" classList={{sizer: props.seconds === null}}>
        <Show when={props.seconds !== null}>
          <Info class="typhoon" tip={{title: 'Typhoon', text: TYPHOON_WORDS}}>
            <Glyph name="typhoon" />
            {/* The seconds in a figure of their own, as wide as two
                digits, so that the word after it stays put. */}
            <Show when={props.seconds! > 0} fallback="Typhoon">
              <span>
                Typhoon in <span class="figure">{props.seconds}</span> s
              </span>
            </Show>
          </Info>
        </Show>
      </div>
    </div>
  );
}

export function TopBar(props: {hooks: HudHooks}): JSX.Element {
  const me = useMe();
  const season = createMemo(() => seasonAt(simTick()));
  // In whole percent, so the ring is not restyled every frame.
  const percent = createMemo(() => Math.floor(seasonProgress(simTick()) * 100));
  const typhoonSeconds = createMemo(() => {
    const storm = weather().typhoon;
    if (!storm) return null;
    if (storm.raging) return 0;
    return Math.max(
      0,
      Math.ceil((storm.atTick - simTick()) / TICKS_PER_SECOND),
    );
  });
  const full = (): boolean => {
    const p = me();
    return !!p && p.population >= p.populationCap;
  };
  const windows = (): JSX.Element => (
    <>
      <DistributionButton />
      <StatisticsButton />
    </>
  );
  const pace = (): JSX.Element => (
    <Show when={props.hooks.onSpeed}>
      {onSpeed => <Pace onSpeed={onSpeed()} />}
    </Show>
  );
  return (
    <header class="topbar">
      {/* What the bar tells, apart from what it is pressed for: on a small
          screen this part is pushed along with a finger, and the controls
          stay where they are. */}
      <div class="figures">
        <div class="season">
          <Info
            class="ring"
            style={{'--p': `${percent()}%`}}
            aria-label={SEASON_NAMES[season()]}
            tip={{
              title: SEASON_NAMES[season()],
              text: `${percent()}% through. ${seasonWords(season())}`,
            }}
          >
            <Glyph name={SEASON_GLYPHS[season()]!} />
          </Info>
          <div>
            <div class="season-name">
              <Stack
                words={Object.values(SEASON_NAMES)}
                shown={SEASON_NAMES[season()]!}
              />
            </div>
            <div class="year">Year {yearAt(simTick())}</div>
          </div>
        </div>

        <div class="stats slate">
          <Stat
            label="Rice"
            about={riceWords(me()?.stipendOwed ?? 0)}
            value={me()?.freeRice ?? 0}
            digits={5}
            warn={(me()?.freeRice ?? 0) === 0 || (me()?.stipendOwed ?? 0) > 0}
          >
            <GoodIcon good={GoodId.rice} />
          </Stat>
          <Stat
            label="Coin"
            about="Coin in store. Markets earn it; some buildings cost it."
            value={me()?.stock[GoodId.coin] ?? 0}
            digits={5}
          >
            <GoodIcon good={GoodId.coin} />
          </Stat>
          <Stat
            label="Prestige"
            about={prestigeWords(
              outcome()?.conquestOnly ?? false,
              timeLimitOf(outcome()),
            )}
            value={me()?.prestige ?? 0}
            digits={3}
          >
            <Glyph name="prestige" />
          </Stat>
          <Stat
            label="People and their limit"
            about={PEOPLE_WORDS}
            value={
              <>
                {me()?.population ?? 0}
                <span class="cap"> / {me()?.populationCap ?? 0}</span>
              </>
            }
            digits={7}
            warn={full()}
          >
            <Glyph name="people" />
          </Stat>
          {/* A small screen does without the tier, which the build menu's
              locks tell, and keeps the policies' key in Menu's list. The
              policies open with the tiers, so their key is beside it. */}
          <Show when={!compactScreen()}>
            <Stat
              label="Tier"
              about={TIER_WORDS}
              value={
                <Stack
                  words={Object.values(TIER_NAMES)}
                  shown={TIER_NAMES[me()?.tier ?? Tier.village]}
                />
              }
              digits={0}
            >
              <Glyph name="tier" />
            </Stat>
            <PolicyButton />
          </Show>
        </div>
        <PolicySheet hooks={props.hooks} />

        {/* The room the bar has to spare: the vassals, and at its far end,
            against the controls, the weather, in a place as wide as its
            longest warning. */}
        <div class="topbar-news">
          <Vassals />
          <Omens />
          <Weather seconds={typhoonSeconds()} />
        </div>
      </div>

      <div class="controls">
        {/* For whoever tunes the game (?admin in the address) or asks for
            it in the settings. Its room is kept from the start: the
            first reading comes a moment into the match. */}
        <Show when={fpsShown()}>
          <Info
            class="fps"
            classList={{waiting: !frameReading()}}
            tabindex={-1}
            tip={`Frames drawn a second. Worst frame lately: ${frameReading()?.worstMs ?? 0} ms.`}
          >
            <span class="figure">{frameReading()?.fps ?? 0}</span> fps
          </Info>
        </Show>
        {/* Icons alone: the windows on a slate of their own, then the
            paces and Menu. A small screen keeps the map clear: what the bar
            is pressed for is behind Menu there, with the policies. */}
        <Show when={!compactScreen()}>
          <div class="slate windows" role="group" aria-label="Windows">
            {windows()}
          </div>
        </Show>
        <div class="slate">
          <Show when={!compactScreen()}>{pace()}</Show>
          <GameMenu hooks={props.hooks}>
            <Show when={compactScreen()}>
              {pace()}
              <div class="segmented">
                {windows()}
                <PolicyButton />
              </div>
              <hr />
            </Show>
          </GameMenu>
        </div>
      </div>
    </header>
  );
}

/**
 * The Menu button and the list under it: saving, surrender or the result,
 * and leaving. A native popover, opened and closed by the buttons' own
 * commands and placed against the button by anchor positioning; it closes
 * on Escape or a click elsewhere, and gives focus back to Menu. Opened from
 * the keyboard, focus goes to its first item; arrows move between items.
 */
function GameMenu(props: {
  hooks: HudHooks;
  /** What comes first in the list. */
  children?: JSX.Element;
}): JSX.Element {
  const id = createUniqueId();
  const end = useEnd();
  const playing = createMemo(() =>
    stillPlaying(outcome(), players(), myPlayerId()),
  );
  /** Up and down through the items, round at the ends. */
  const step = (event: KeyboardEvent & {currentTarget: HTMLElement}): void => {
    const by = {ArrowDown: 1, ArrowUp: -1}[event.key];
    if (!by) return;
    event.preventDefault();
    const items = [...event.currentTarget.querySelectorAll('button')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + by + items.length) % items.length]?.focus();
  };
  return (
    <>
      <TipButton
        class="menu-button"
        aria-label="Menu"
        tip="Save, settings, surrender, or leave for the start menu."
        attr:commandfor={id}
        attr:command="toggle-popover"
      >
        <Glyph name="menu" />
      </TipButton>
      <div
        id={id}
        class="game-menu panel"
        attr:popover="auto"
        aria-label="Game"
        onKeyDown={step}
        // A window opened from the list takes the list's place. The list
        // is put away first, which a click's handler is in time for: opened
        // from inside it the window would be its child, and close with it.
        onClick={event => {
          if ((event.target as Element).closest('[popovertarget]')) {
            event.currentTarget.hidePopover();
          }
        }}
        onToggle={event => {
          // Opened from the keyboard, the keyboard goes into the list; a
          // click leaves no focus ring on its first item.
          if (
            event.newState === 'open' &&
            document.activeElement?.matches('.menu-button:focus-visible')
          ) {
            event.currentTarget.querySelector('button')?.focus();
          }
        }}
      >
        {props.children}
        <Show when={props.hooks.onSave}>
          <button
            type="button"
            attr:commandfor={id}
            attr:command="hide-popover"
            onClick={() => props.hooks.onSave?.()}
          >
            <Glyph name="save" />
            Save
          </button>
        </Show>
        <Show when={props.hooks.onSaveReplay}>
          <button
            type="button"
            attr:commandfor={id}
            attr:command="hide-popover"
            onClick={() => props.hooks.onSaveReplay?.()}
          >
            <Glyph name="replay" />
            Save replay
          </button>
        </Show>
        {/* Showing it puts this list away. */}
        <button
          type="button"
          attr:commandfor={SETTINGS_DIALOG}
          attr:command="show-modal"
        >
          <Glyph name="settings" />
          Settings…
        </button>
        <Show when={end() && endClosed() !== null}>
          <button
            type="button"
            attr:commandfor={id}
            attr:command="hide-popover"
            onClick={() => setEndClosed(null)}
          >
            <Glyph name="prestige" />
            Result
          </button>
        </Show>
        <Show when={props.hooks.onCommand && playing()}>
          {/* The question first; showing it puts this list away. */}
          <button
            type="button"
            class="danger"
            attr:commandfor={SURRENDER_DIALOG}
            attr:command="show-modal"
          >
            <Glyph name="flag" />
            Surrender…
          </button>
        </Show>
        <hr />
        <button
          type="button"
          attr:commandfor={id}
          attr:command="hide-popover"
          onClick={() => props.hooks.onMenu()}
        >
          <Glyph name="home" />
          Leave for the start menu
          <small>Not saved</small>
        </button>
      </div>
    </>
  );
}
