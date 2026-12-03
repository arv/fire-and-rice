/**
 * The top bar (hand-off section 13): the season and year with a ring that
 * fills as the season passes, the typhoon warning, rice, coin, prestige,
 * people and their limit, the tier, and the chosen policies.
 */
import {For, Show, createMemo, type JSX} from 'solid-js';
import {SoundControl} from '../audio/SoundControl';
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
  RESULT_WORDS,
  STANDSTILL,
  SURRENDER_WORDS,
  RAIN_WORDS,
  riceWords,
  seasonWords,
  TIER_WORDS,
  TYPHOON_WORDS,
} from './tooltipText';

const SEASON_GLYPHS: readonly GlyphName[] = [
  'spring',
  'summer',
  'autumn',
  'winter',
];

/** Speed, icon, name, what it does, and its key. */
const SPEEDS: readonly [number, GlyphName, string, string, string?][] = [
  [
    0,
    'pause',
    'Pause',
    'Stop the game. The key also starts it again.',
    'Space',
  ],
  [1, 'play', 'Normal speed', 'Run the game at its own pace.'],
  [2, 'faster', 'Twice as fast', 'Run the game at double speed.'],
  [4, 'fastest', 'Four times as fast', 'Run the game at four times speed.'],
];

function Stat(props: {
  label: string;
  about: string;
  value: JSX.Element;
  /** Room kept for the figure, in digits: it grows into it, and nothing
   * beside it moves. */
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
      <span class="stat-value" style={{'min-width': `${props.digits}ch`}}>
        {props.value}
      </span>
      <span class="sr-only">{props.label}</span>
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
          Typhoon in 20 s
        </span>
      </div>
      <div role="alert" classList={{sizer: props.seconds === null}}>
        <Show when={props.seconds !== null}>
          <Info class="typhoon" tip={{title: 'Typhoon', text: TYPHOON_WORDS}}>
            <Glyph name="typhoon" />
            {props.seconds! > 0 ? `Typhoon in ${props.seconds} s` : 'Typhoon'}
          </Info>
        </Show>
      </div>
    </div>
  );
}

export function TopBar(props: {hooks: HudHooks}): JSX.Element {
  const me = useMe();
  const end = useEnd();
  const playing = createMemo(() =>
    stillPlaying(outcome(), players(), myPlayerId()),
  );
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
  return (
    <header class="topbar panel">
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
          <div class="season-name">{SEASON_NAMES[season()]}</div>
          <div class="faint">Year {yearAt(simTick())}</div>
        </div>
      </div>

      <div class="stats">
        <Stat
          label="Rice"
          about={riceWords(me()?.stipendOwed ?? 0)}
          value={me()?.stock[GoodId.rice] ?? 0}
          digits={4}
          warn={
            (me()?.stock[GoodId.rice] ?? 0) === 0 ||
            (me()?.stipendOwed ?? 0) > 0
          }
        >
          <GoodIcon good={GoodId.rice} />
        </Stat>
        <Stat
          label="Coin"
          about="The coin in your stores. Markets earn it; some buildings cost it."
          value={me()?.stock[GoodId.coin] ?? 0}
          digits={4}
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
          about={PEOPLE_WORDS}
          value={`${me()?.population ?? 0} / ${me()?.populationCap ?? 0}`}
          digits={7.5}
          warn={full()}
        >
          <Glyph name="people" />
        </Stat>
      </div>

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
      <PolicySheet hooks={props.hooks} />

      {/* What comes and goes, in the room the bar has to spare: the
          vassals, and after them the weather, which comes most often. */}
      <div class="topbar-news">
        <Vassals />
        <Weather seconds={typhoonSeconds()} />
      </div>

      <div class="controls">
        <DistributionButton />
        <StatisticsButton />
        {/* Its room is kept from the start: the first reading comes a
            moment into the match. */}
        <Info
          class="fps faint"
          classList={{waiting: !frameReading()}}
          tabindex={-1}
          tip={`Frames drawn a second. Worst frame lately: ${frameReading()?.worstMs ?? 0} ms.`}
        >
          <span class="figure">{frameReading()?.fps ?? 0}</span> fps
        </Info>
        <Show when={props.hooks.onSpeed}>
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
                  onClick={() => props.hooks.onSpeed?.(value)}
                >
                  <Glyph name={glyph} />
                </TipButton>
              )}
            </For>
          </div>
        </Show>
        <Show when={props.hooks.onSave}>
          <TipButton
            tip="Save this game. Load it again from the start menu."
            onClick={() => props.hooks.onSave?.()}
          >
            Save
          </TipButton>
        </Show>
        <Show when={props.hooks.onSaveReplay}>
          <TipButton
            tip="Keep a replay of this match, to watch from the start menu."
            onClick={() => props.hooks.onSaveReplay?.()}
          >
            Save replay
          </TipButton>
        </Show>
        {/* One place for the two: Surrender while the match is played,
            Result once it is decided and its card is put away. */}
        <div class="stack">
          <Show when={props.hooks.onCommand}>
            <TipButton
              classList={{sizer: !playing()}}
              tip={SURRENDER_WORDS}
              attr:command="show-modal"
              attr:commandfor={SURRENDER_DIALOG}
            >
              Surrender
            </TipButton>
          </Show>
          <TipButton
            classList={{sizer: !(end() && endClosed() !== null)}}
            tip={RESULT_WORDS}
            onClick={() => setEndClosed(null)}
          >
            Result
          </TipButton>
        </div>
        <SoundControl />
        <TipButton
          tip="Leave for the start menu. Leaving does not save."
          onClick={() => props.hooks.onMenu()}
        >
          Menu
        </TipButton>
      </div>
    </header>
  );
}
