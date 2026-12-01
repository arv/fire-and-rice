/**
 * The top bar (hand-off section 13): the season and year with a ring that
 * fills as the season passes, the typhoon warning, rice, coin, prestige,
 * people and their limit, the tier, and the chosen policies.
 */
import {For, Show, createMemo, type JSX} from 'solid-js';
import {
  SEASON_NAMES,
  seasonAt,
  seasonProgress,
  yearAt,
} from '../sim/defs/seasons';
import {TICKS_PER_SECOND} from '../sim/defs/time';
import * as GoodId from '../sim/ids/goodIdEnum.ts';
import * as Tier from '../sim/ids/tierIdEnum.ts';
import {POLICY_NAMES, TIER_NAMES} from './buildLock';
import {SURRENDER_DIALOG, useEnd} from './EndScreen';
import {stillPlaying} from './endView';
import type {HudHooks} from './hooks';
import {GoodIcon, Glyph, type GlyphName} from './icons';
import {useMe} from './standing';
import {
  endClosed,
  frameReading,
  myPlayerId,
  outcome,
  players,
  setEndClosed,
  simTick,
  speed,
  weather,
} from './store';
import {Vassals} from './Submission';
import {Info, TipButton} from './Tooltip';
import {
  NO_POLICIES,
  PEOPLE_WORDS,
  prestigeWords,
  RESULT_WORDS,
  SURRENDER_WORDS,
  RAIN_WORDS,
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
      <span class="stat-value">{props.value}</span>
      <span class="sr-only">{props.label}</span>
    </Info>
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
  const policies = createMemo(() =>
    [me()?.economyPolicy, me()?.warriorPolicy].filter(p => !!p),
  );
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
        <Show when={weather().rain && typhoonSeconds() === null}>
          <Info class="rain" tip={{title: 'Rain', text: RAIN_WORDS}}>
            <Glyph name="rain" />
            Rain
          </Info>
        </Show>
        <Show when={typhoonSeconds() !== null}>
          <div role="alert">
            <Info class="typhoon" tip={{title: 'Typhoon', text: TYPHOON_WORDS}}>
              <Glyph name="typhoon" />
              {typhoonSeconds()! > 0
                ? `Typhoon in ${typhoonSeconds()} s`
                : 'Typhoon'}
            </Info>
          </div>
        </Show>
      </div>

      <div class="stats">
        <Stat
          label="Rice"
          about="The rice in your stores. Each new settler costs rice."
          value={me()?.stock[GoodId.rice] ?? 0}
          warn={(me()?.stock[GoodId.rice] ?? 0) === 0}
        >
          <GoodIcon good={GoodId.rice} />
        </Stat>
        <Stat
          label="Coin"
          about="The coin in your stores. Markets earn it; some buildings cost it."
          value={me()?.stock[GoodId.coin] ?? 0}
        >
          <GoodIcon good={GoodId.coin} />
        </Stat>
        <Stat
          label="Prestige"
          about={prestigeWords(outcome()?.conquestOnly ?? false)}
          value={me()?.prestige ?? 0}
        >
          <Glyph name="prestige" />
        </Stat>
        <Stat
          label="People and their limit"
          about={PEOPLE_WORDS}
          value={`${me()?.population ?? 0} / ${me()?.populationCap ?? 0}`}
          warn={full()}
        >
          <Glyph name="people" />
        </Stat>
      </div>

      <div class="stats">
        <Stat
          label="Tier"
          about={TIER_WORDS}
          value={TIER_NAMES[me()?.tier ?? Tier.village]}
        >
          <Glyph name="tier" />
        </Stat>
        <Show
          when={policies().length > 0}
          fallback={
            <Info class="policy faint" tip={NO_POLICIES}>
              <Glyph name="policy" />
              No policies yet
            </Info>
          }
        >
          <For each={policies()}>
            {policy => (
              <Info class="policy" tip="A policy you chose, for good.">
                <Glyph name="policy" />
                {POLICY_NAMES[policy]}
              </Info>
            )}
          </For>
        </Show>
      </div>

      <Vassals />

      <div class="controls">
        <Show when={frameReading()}>
          {r => (
            <Info
              class="fps faint"
              tabindex={-1}
              tip={`Frames drawn a second. Worst frame lately: ${r().worstMs} ms.`}
            >
              {r().fps} fps
            </Info>
          )}
        </Show>
        <Show when={props.hooks.onSpeed}>
          <div class="segmented" role="group" aria-label="Game speed">
            <For each={SPEEDS}>
              {([value, glyph, label, about, key]) => (
                <TipButton
                  aria-pressed={speed() === value}
                  aria-label={label}
                  tip={{title: label, text: about, shortcut: key}}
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
        <Show when={props.hooks.onCommand && playing()}>
          <TipButton
            tip={SURRENDER_WORDS}
            attr:command="show-modal"
            attr:commandfor={SURRENDER_DIALOG}
          >
            Surrender
          </TipButton>
        </Show>
        <Show when={end() && endClosed() !== null}>
          <TipButton tip={RESULT_WORDS} onClick={() => setEndClosed(null)}>
            Result
          </TipButton>
        </Show>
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
