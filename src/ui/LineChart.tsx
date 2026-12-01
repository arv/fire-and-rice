/**
 * Lines over the match, as plain SVG. Pointing at a moment shows what every
 * line stood at then: each moment is a column with its own line and words,
 * which the style sheet shows on hover, so no script follows the pointer.
 */
import {For, Show, createMemo, type JSX} from 'solid-js';
import {clock} from './endView';
import {niceMax, short, type Point} from './statsView';

export interface Series {
  name: string;
  colour: string;
  points: readonly Point[];
}

const LEFT = 34;
const RIGHT = 8;
/** Room above the plot for the words about the pointed moment. */
const TOP = 18;
const BOTTOM = 16;

export function LineChart(props: {
  title: string;
  series: readonly Series[];
  /** The drawing's width in its own units: about the pixels it is shown
   * across, so that its words come out at their size. */
  width: number;
  /** The plot's height in the drawing's units. */
  height?: number;
  /** Said under the title: what is not shown, or what the figure is. */
  note?: string;
}): JSX.Element {
  const width = (): number => props.width;
  const plot = (): number => props.height ?? 110;
  const height = (): number => TOP + plot() + BOTTOM;
  const ticks = createMemo(() =>
    [...new Set(props.series.flatMap(s => s.points.map(p => p.tick)))].sort(
      (a, b) => a - b,
    ),
  );
  const first = (): number => ticks()[0] ?? 0;
  const last = (): number => ticks()[ticks().length - 1] ?? 0;
  const max = createMemo(() =>
    niceMax(props.series.flatMap(s => s.points.map(p => p.value))),
  );
  const x = (tick: number): number =>
    LEFT +
    ((tick - first()) / Math.max(1, last() - first())) *
      (width() - LEFT - RIGHT);
  const y = (value: number): number => TOP + plot() * (1 - value / max());
  const line = (points: readonly Point[]): string =>
    points.map(p => `${x(p.tick)},${y(p.value)}`).join(' ');
  /** What every line stood at, at one moment. */
  const reading = (tick: number): string =>
    [
      clock(tick),
      ...props.series.flatMap(s => {
        const point = s.points.find(p => p.tick === tick);
        return point ? [`${s.name} ${short(point.value)}`] : [];
      }),
    ].join('  ·  ');
  const column = (i: number): {from: number; width: number} => {
    const all = ticks();
    const here = x(all[i]!);
    const from = i === 0 ? LEFT : (x(all[i - 1]!) + here) / 2;
    const to = i === all.length - 1 ? width() : (x(all[i + 1]!) + here) / 2;
    return {from, width: to - from};
  };

  return (
    <figure class="chart">
      <figcaption>
        <strong>{props.title}</strong>
        <Show when={props.series.length > 1}>
          <span class="legend">
            <For each={props.series}>
              {s => (
                <span>
                  <i style={{background: s.colour}} />
                  {s.name}
                </span>
              )}
            </For>
          </span>
        </Show>
        <Show when={props.note}>
          <span class="faint">{props.note}</span>
        </Show>
      </figcaption>
      <Show
        when={ticks().length > 1}
        fallback={
          <p class="faint empty">The graph begins with the second sample.</p>
        }
      >
        <svg
          viewBox={`0 0 ${width()} ${height()}`}
          role="img"
          aria-label={`${props.title}. At ${reading(last())}.`}
        >
          <For each={[0, 0.5, 1]}>
            {share => (
              <>
                <line
                  class="grid"
                  x1={LEFT}
                  x2={width() - RIGHT}
                  y1={y(max() * share)}
                  y2={y(max() * share)}
                />
                <text class="axis" x={LEFT - 5} y={y(max() * share) + 3}>
                  {short(max() * share)}
                </text>
              </>
            )}
          </For>
          <text class="axis start" x={LEFT} y={height() - 3}>
            {clock(first())}
          </text>
          <text class="axis" x={width() - RIGHT} y={height() - 3}>
            {clock(last())}
          </text>
          <For each={props.series}>
            {s => (
              <polyline
                class="series"
                points={line(s.points)}
                style={{stroke: s.colour}}
              />
            )}
          </For>
          <For each={ticks()}>
            {(tick, i) => (
              <g class="moment">
                <rect
                  x={column(i()).from}
                  y={0}
                  width={column(i()).width}
                  height={height()}
                />
                <line x1={x(tick)} x2={x(tick)} y1={TOP} y2={TOP + plot()} />
                <text x={LEFT} y={11}>
                  {reading(tick)}
                </text>
              </g>
            )}
          </For>
        </svg>
      </Show>
    </figure>
  );
}
