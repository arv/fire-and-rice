/**
 * The top bar (hand-off section 13): the season and year with a ring that
 * fills as the season passes, the typhoon warning, rice, coin, prestige,
 * people and their limit, the tier, and the chosen policies.
 */
import {For, Show, createMemo, type JSX} from 'solid-js';
import {PRESTIGE_GOAL} from '../sim/defs/prestige';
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
import type {HudHooks} from './hooks';
import {GoodIcon, Glyph, type GlyphName} from './icons';
import {useMe} from './standing';
import {frameReading, simTick, speed, weather} from './store';
import {Vassals} from './Submission';

const SEASON_GLYPHS: readonly GlyphName[] = [
  'spring',
  'summer',
  'autumn',
  'winter',
];

const SPEEDS: readonly [number, GlyphName, string][] = [
  [0, 'pause', 'Pause (Space)'],
  [1, 'play', 'Normal speed'],
  [2, 'faster', 'Twice as fast'],
  [4, 'fastest', 'Four times as fast'],
];

function Stat(props: {
  label: string;
  value: JSX.Element;
  children: JSX.Element;
  warn?: boolean;
}): JSX.Element {
  return (
    <div class="stat" classList={{warn: props.warn}} title={props.label}>
      {props.children}
      <span class="stat-value">{props.value}</span>
      <span class="sr-only">{props.label}</span>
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
  const policies = createMemo(() =>
    [me()?.economyPolicy, me()?.warriorPolicy].filter(p => !!p),
  );
  return (
    <header class="topbar panel">
      <div class="season">
        <div
          class="ring"
          style={{'--p': `${percent()}%`}}
          title={`${percent()}% through the season`}
        >
          <Glyph name={SEASON_GLYPHS[season()]!} />
        </div>
        <div>
          <div class="season-name">{SEASON_NAMES[season()]}</div>
          <div class="faint">Year {yearAt(simTick())}</div>
        </div>
        <Show when={weather().rain && typhoonSeconds() === null}>
          <div class="rain" title="Musket volleys mostly miss">
            <Glyph name="rain" />
            Rain
          </div>
        </Show>
        <Show when={typhoonSeconds() !== null}>
          <div class="typhoon" role="alert">
            <Glyph name="typhoon" />
            {typhoonSeconds()! > 0
              ? `Typhoon in ${typhoonSeconds()} s`
              : 'Typhoon'}
          </div>
        </Show>
      </div>

      <div class="stats">
        <Stat
          label="Rice"
          value={me()?.stock[GoodId.rice] ?? 0}
          warn={(me()?.stock[GoodId.rice] ?? 0) === 0}
        >
          <GoodIcon good={GoodId.rice} />
        </Stat>
        <Stat label="Coin" value={me()?.stock[GoodId.coin] ?? 0}>
          <GoodIcon good={GoodId.coin} />
        </Stat>
        <Stat
          label={`Prestige (${PRESTIGE_GOAL} wins)`}
          value={me()?.prestige ?? 0}
        >
          <Glyph name="prestige" />
        </Stat>
        <Stat
          label="People and their limit"
          value={`${me()?.population ?? 0} / ${me()?.populationCap ?? 0}`}
          warn={full()}
        >
          <Glyph name="people" />
        </Stat>
      </div>

      <div class="stats">
        <Stat label="Tier" value={TIER_NAMES[me()?.tier ?? Tier.village]}>
          <Glyph name="tier" />
        </Stat>
        <Show
          when={policies().length > 0}
          fallback={
            <div class="policy faint" title="Both choices open at tier II">
              <Glyph name="policy" />
              No policies yet
            </div>
          }
        >
          <For each={policies()}>
            {policy => (
              <div class="policy">
                <Glyph name="policy" />
                {POLICY_NAMES[policy]}
              </div>
            )}
          </For>
        </Show>
      </div>

      <Vassals />

      <div class="controls">
        <Show when={frameReading()}>
          {r => (
            <span class="fps faint" title={`Worst frame ${r().worstMs} ms`}>
              {r().fps} fps
            </span>
          )}
        </Show>
        <Show when={props.hooks.onSpeed}>
          <div class="segmented" role="group" aria-label="Game speed">
            <For each={SPEEDS}>
              {([value, glyph, label]) => (
                <button
                  aria-pressed={speed() === value}
                  aria-label={label}
                  title={label}
                  onClick={() => props.hooks.onSpeed?.(value)}
                >
                  <Glyph name={glyph} />
                </button>
              )}
            </For>
          </div>
        </Show>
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
    </header>
  );
}
