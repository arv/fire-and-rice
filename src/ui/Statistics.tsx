/**
 * The statistics window (hand-off section 13): each good's made, used and
 * stored over the match, and the seats side by side. A rival shows only
 * what a seat may know of it (protocol/statsFeed.ts).
 */
import {For, Show, createMemo, createSignal, type JSX} from 'solid-js';
import {SEAT_COLOURS} from '../shared/seatColours';
import {goodDef} from '../sim/defs/goods';
import * as Good from '../sim/ids/goodIdEnum.ts';
import type {GoodId, Owner} from '../sim/ids/types';
import {GoodIcon} from './icons';
import {LineChart, type Series} from './LineChart';
import {useMe} from './standing';
import {
  armySeries,
  goodsSeen,
  prestigeSeries,
  rateSeries,
  recentRate,
  riceYearSeries,
  short,
  stockSeries,
  type Point,
} from './statsView';
import {myPlayerId, players, stats} from './store';
import {TipButton} from './Tooltip';
import {seatLabel} from './vassalView';
import {Window, WindowButton} from './Window';

const ID = 'statistics-window';

const MADE = '#3987e5';
const USED = '#d95926';
const STORED = '#c9bfa6';
const GOODS_WIDTH = 460;
const TOWNS_WIDTH = 730;

export function StatisticsButton(): JSX.Element {
  return (
    <WindowButton
      window={ID}
      glyph="statistics"
      label="Stats"
      tip={{
        title: 'Statistics',
        text: 'Your goods over time, and how the towns compare.',
      }}
    />
  );
}

/** A good's line in the list: what is stored, and how fast it comes and
 * goes. */
function GoodRow(props: {
  good: GoodId;
  chosen: boolean;
  choose(): void;
}): JSX.Element {
  const me = useMe();
  const rate = (flow: 'made' | 'used'): string =>
    short(recentRate(stats(), myPlayerId(), flow, props.good));
  const signed = (flow: 'made' | 'used', sign: string): string =>
    rate(flow) === '0' ? '·' : `${sign}${rate(flow)}`;
  const stored = (): number => me()?.stock[props.good] ?? 0;
  return (
    <TipButton
      class="good-row"
      aria-pressed={props.chosen}
      tip={`${goodDef(props.good).name}: ${stored()} in store. In the last five minutes, ${rate('made')} made and ${rate('used')} used a minute. Click for the graphs.`}
      onClick={() => props.choose()}
    >
      <GoodIcon good={props.good} />
      <span class="name">{goodDef(props.good).name}</span>
      <span>{stored()}</span>
      <span class="faint">{signed('made', '+')}</span>
      <span class="faint">{signed('used', '−')}</span>
    </TipButton>
  );
}

function Goods(): JSX.Element {
  const [picked, setPicked] = createSignal<GoodId>(Good.rice);
  const seen = createMemo(() => goodsSeen(stats(), myPlayerId()));
  const good = (): GoodId =>
    seen().includes(picked()) ? picked() : (seen()[0] ?? picked());
  const name = (): string => goodDef(good()).name;
  return (
    <div class="goods-stats">
      <div class="good-list" role="group" aria-label="Goods">
        <div class="good-head faint" aria-hidden="true">
          <span />
          <span />
          <span>Stored</span>
          <span>Made</span>
          <span>Used</span>
        </div>
        <For each={seen()}>
          {g => (
            <GoodRow
              good={g}
              chosen={g === good()}
              choose={() => setPicked(g)}
            />
          )}
        </For>
      </div>
      <div class="graphs">
        <LineChart
          title={`${name()}: made and used a minute`}
          series={[
            {
              name: 'Made',
              colour: MADE,
              points: rateSeries(stats(), myPlayerId(), 'made', good()),
            },
            {
              name: 'Used',
              colour: USED,
              points: rateSeries(stats(), myPlayerId(), 'used', good()),
            },
          ]}
          height={150}
          width={GOODS_WIDTH}
        />
        <LineChart
          title={`${name()}: in your stores`}
          series={[
            {
              name: 'Stored',
              colour: STORED,
              points: stockSeries(stats(), myPlayerId(), good()),
            },
          ]}
          height={120}
          width={GOODS_WIDTH}
        />
        <p class="faint">
          Used includes what spoiled or was lost. The list’s rates are over the
          last five minutes.
        </p>
      </div>
    </div>
  );
}

const colourOf = (seat: Owner): string =>
  `#${(SEAT_COLOURS[seat] ?? 0).toString(16).padStart(6, '0')}`;

function Towns(): JSX.Element {
  const seats = createMemo(() => players().map(p => p.id), undefined, {
    equals: (a, b) => a.join() === b.join(),
  });
  const compare = (
    of: (seat: Owner) => readonly Point[],
  ): {series: Series[]; hidden: string[]} => {
    const series: Series[] = [];
    const hidden: string[] = [];
    for (const seat of seats()) {
      const name = seatLabel(seat, myPlayerId());
      const points = of(seat);
      if (points.length > 0) {
        series.push({name, colour: colourOf(seat), points});
      } else hidden.push(name);
    }
    return {series, hidden};
  };
  const army = createMemo(() => compare(s => armySeries(stats(), s)));
  const rice = createMemo(() => compare(s => riceYearSeries(stats(), s)));
  const prestige = createMemo(() => compare(s => prestigeSeries(stats(), s)));
  /** One line alone has no legend, so the note says whose it is. */
  const note = (
    data: {series: Series[]; hidden: string[]},
    what: string,
  ): string =>
    data.hidden.length === 0
      ? what
      : `${what} ${data.series.length === 1 ? `${data.series[0]!.name} only. ` : ''}Hidden until the match is over: ${data.hidden.join(', ')}.`;
  return (
    <div class="graphs">
      <LineChart
        title="Army strength"
        note={note(army(), '1 is a fresh ashigaru.')}
        series={army().series}
        width={TOWNS_WIDTH}
      />
      <LineChart
        title="Rice a year"
        note={note(rice(), 'Harvested in the year up to then.')}
        series={rice().series}
        width={TOWNS_WIDTH}
      />
      <LineChart
        title="Prestige"
        note={note(prestige(), 'Everyone’s is public.')}
        series={prestige().series}
        width={TOWNS_WIDTH}
      />
    </div>
  );
}

const PAGES = [
  {name: 'Goods', about: 'Each of your goods over time.'},
  {name: 'Towns', about: 'Your town beside the others.'},
] as const;

type Page = (typeof PAGES)[number]['name'];

/** The two pages and the switch between them: the window's, and the end
 * screen's. */
export function StatisticsPages(props: {first?: Page}): JSX.Element {
  const [page, setPage] = createSignal<Page>(props.first ?? 'Goods');
  return (
    <>
      <div class="pages" role="group" aria-label="What to show">
        <For each={PAGES}>
          {p => (
            <TipButton
              aria-pressed={page() === p.name}
              tip={p.about}
              onClick={() => setPage(p.name)}
            >
              {p.name}
            </TipButton>
          )}
        </For>
      </div>
      <Show when={page() === 'Goods'} fallback={<Towns />}>
        <Goods />
      </Show>
    </>
  );
}

export function StatisticsWindow(): JSX.Element {
  return (
    <Window id={ID} title="Statistics" seal="帳">
      <StatisticsPages />
    </Window>
  );
}
