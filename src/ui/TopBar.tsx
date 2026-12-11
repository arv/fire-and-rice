/**
 * The top bar (hand-off section 13): the season and year with a ring that
 * fills as the season passes, the typhoon warning, rice, coin, prestige,
 * people and their limit, the tier, and the chosen policies.
 */
import {For, Show, createMemo, createUniqueId, type JSX} from 'solid-js';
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
import {stillPlaying} from './endView';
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
import {viewSettings} from './viewSettings.ts';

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
  /** The label as the painted scroll writes it under the figure
   * (scroll-top.css), where it is not `label` itself. */
  short?: string;
  about: string;
  value: JSX.Element;
  /** Room kept for the figure, in digits: it grows into it, and nothing
   * after it moves. Its sign stays put too, but in the woodblock print,
   * where the sign stands against the figure and steps with it
   * (print-top.css). */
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
      {/* The sign and its figure, and the room the figure keeps
          (`--digits`, hud.css). No box of its own but where a look keeps
          that room before the sign, so that the sign stands against its
          figure (print-top.css). */}
      <span class="stat-figure" style={{'--digits': `${props.digits}`}}>
        {props.children}
        <span class="stat-value">{props.value}</span>
      </span>
      <span class="sr-only">{props.label}</span>
      {/* Hidden by its attribute; the painted scroll alone shows it, to the
          eye only: a screen reader has the line above. */}
      <span class="stat-label" hidden aria-hidden="true">
        {props.short ?? props.label}
      </span>
    </Info>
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
    <header class="topbar panel">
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
            <div class="faint">Year {yearAt(simTick())}</div>
          </div>
        </div>

        <div class="stats">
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
            about={prestigeWords(outcome()?.conquestOnly ?? false)}
            value={me()?.prestige ?? 0}
            digits={3}
          >
            <Glyph name="prestige" />
          </Stat>
          <Stat
            label="People and their limit"
            short="People"
            about={PEOPLE_WORDS}
            value={`${me()?.population ?? 0} / ${me()?.populationCap ?? 0}`}
            digits={9}
            warn={full()}
          >
            <Glyph name="people" />
          </Stat>
        </div>

        {/* A small screen does without the tier, which the build menu's
            locks tell, and has the policies in Menu's list. */}
        <Show when={!compactScreen()}>
          <div class="stats">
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
          </div>
        </Show>
        <PolicySheet hooks={props.hooks} />

        {/* The room the bar has to spare: the vassals, and at its far end,
            against the controls, the weather, in a place as wide as its
            longest warning. The policy button grows into this room without
            moving the weather. */}
        <div class="topbar-news">
          <Vassals />
          <Weather seconds={typhoonSeconds()} />
        </div>
      </div>

      <div class="controls">
        <Show when={!compactScreen()}>{windows()}</Show>
        {/* For whoever tunes the game (?admin in the address) or asks for
            it in the settings. Its room is kept from the start: the
            first reading comes a moment into the match. */}
        <Show when={ADMIN || viewSettings().showFps}>
          <Info
            class="fps faint"
            classList={{waiting: !frameReading()}}
            tabindex={-1}
            tip={`Frames drawn a second. Worst frame lately: ${frameReading()?.worstMs ?? 0} ms.`}
          >
            <span class="figure">{frameReading()?.fps ?? 0}</span> fps
          </Info>
        </Show>
        <Show when={!compactScreen()}>{pace()}</Show>
        {/* A small screen keeps the map clear: what the bar is pressed for
            is behind Menu there. */}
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
    </header>
  );
}

/** The frame counter always shows with ?admin in the address. */
const ADMIN = new URLSearchParams(location.search).has('admin');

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
