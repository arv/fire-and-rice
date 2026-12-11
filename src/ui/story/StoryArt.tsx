/**
 * The story's pictures, in the manner of an Edo woodblock print: one for each
 * chapter, and the map of the province the five of them cross, all our own
 * and made with an image model (prints/README.md). The map carries the
 * story's marks over its picture: each chapter's place, and the way the story
 * walks to it, in dots. Ornament only: each is hidden from a screen reader,
 * and the words beside it say what it shows.
 */
import {For, Show, type JSX} from 'solid-js';
import harvest from './prints/harvest.jpg';
import hinoki from './prints/hinoki.jpg';
import hollow from './prints/hollow.jpg';
import map from './prints/map.jpg';
import pass from './prints/pass.jpg';
import raid from './prints/raid.jpg';
import './story.css';

/** The name of the set, on its map. */
const SERIES = '烏の稔り';

/** Each chapter's picture: our own, in the manner of an Edo woodblock print
 * (prints/README.md), and what it shows for those who cannot see it. */
const PLATES: Readonly<Record<string, {src: string; alt: string}>> = {
  'crow-raid': {
    src: raid,
    alt: 'Under a harvest moon a great crow flies off with an ear of rice, over full granaries and rice drying on racks, two watchmen looking up.',
  },
  'crow-hollow': {
    src: hollow,
    alt: 'A village in a snowbound valley under a mountain, smoke from its roofs, three people under straw capes and umbrellas carrying rice in.',
  },
  'crow-pass': {
    src: pass,
    alt: 'Past the legs of a loaded packhorse, a column of foot soldiers with red pennants climbs a windy autumn slope to a gate on the pass, snow on the far peaks.',
  },
  'crow-hinoki': {
    src: hinoki,
    alt: 'Two samurai kneel facing each other on a mat between great cypress trunks, a stone lantern and sake cups between them, the sun rising over fields and a village.',
  },
  'crow-harvest': {
    src: harvest,
    alt: 'A summer evening: a ragged scarecrow with two crows on its arms stands in the green rice, farmers weed the flooded paddies, and crows come down from the mountains.',
  },
};

/** A chapter's picture, above its briefing. */
export function ChapterPlate(props: {missionKey: string}): JSX.Element {
  return (
    <Show when={PLATES[props.missionKey]}>
      {p => <img class="story-print" src={p().src} alt={p().alt} />}
    </Show>
  );
}

export interface MapStop {
  /** The chapter's number, from 1. */
  chapter: number;
  done: boolean;
  open: boolean;
}

/** The map picture's size, in its own pixels (prints/map.jpg at full size). */
const PICTURE = {w: 1619, h: 971};
/** The map's units: the picture, scaled to 420 across. */
const W = 420;
const H = Math.round((W * PICTURE.h) / PICTURE.w);
const K = W / PICTURE.w;

type Pt = readonly [number, number];
/** A point on the picture, in the map's units. */
const at = ([x, y]: Pt): Pt => [x * K, y * K];

/** A smooth line through points on the picture (Catmull-Rom, as Béziers). */
function trail(points: readonly Pt[]): string {
  const p = points.map(at);
  const r = (v: number): number => Math.round(v * 10) / 10;
  let d = `M${r(p[0]![0])} ${r(p[0]![1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const [a, b, c, e] = [
      p[i - 1] ?? p[i]!,
      p[i]!,
      p[i + 1]!,
      p[i + 2] ?? p[i + 1]!,
    ];
    d +=
      `C${r(b[0] + (c[0] - a[0]) / 6)} ${r(b[1] + (c[1] - a[1]) / 6)} ` +
      `${r(c[0] - (e[0] - b[0]) / 6)} ${r(c[1] - (e[1] - b[1]) / 6)} ${r(c[0])} ${r(c[1])}`;
  }
  return d;
}

/** The ways the story walks, traced along the picture's roads where it has
 * them (picture pixels). From Kurose the road runs into the hills and stops,
 * so the way crosses them to the hollow. */
const KUROSE_HOLLOW: readonly Pt[] = [
  [330, 240],
  [392, 248],
  [432, 262],
  [440, 300],
  [462, 330],
  [500, 346],
  [560, 380],
  [640, 425],
  [720, 475],
  [790, 515],
];
const HOLLOW_PASS: readonly Pt[] = [
  [820, 535],
  [855, 555],
  [870, 578],
  [910, 582],
  [950, 565],
  [968, 530],
  [990, 480],
  [1000, 432],
  [1040, 400],
  [1110, 370],
  [1180, 350],
  [1230, 330],
  [1262, 290],
  [1292, 250],
  [1322, 225],
  [1370, 195],
];
const HOLLOW_HINOKI: readonly Pt[] = [
  [820, 535],
  [855, 555],
  [860, 575],
  [835, 592],
  [790, 605],
  [720, 620],
  [640, 648],
  [590, 668],
  [555, 695],
  [525, 725],
  [480, 748],
  [430, 745],
];
/** Kurose again: no road, so up the coastal plain. */
const HINOKI_KUROSE: readonly Pt[] = [
  [345, 722],
  [282, 640],
  [250, 520],
  [250, 400],
  [270, 300],
  [305, 238],
];

/** Where each chapter is played, and the way the story walks to it. */
const CHAPTERS: readonly {place: Pt; stop: Pt; way: readonly Pt[]}[] = [
  // The Crow comes down from the hills to rob Kurose.
  {place: [300, 215], stop: [255, 120], way: [...KUROSE_HOLLOW].reverse()},
  // And goes home to the hollow with its rice.
  {place: [800, 500], stop: [800, 400], way: KUROSE_HOLLOW},
  {place: [1368, 200], stop: [1300, 140], way: HOLLOW_PASS},
  {place: [390, 715], stop: [390, 615], way: HOLLOW_HINOKI},
  // Kurose again, along the coast.
  {place: [300, 215], stop: [345, 120], way: HINOKI_KUROSE},
];

/** The chapters' numbers, as the print would write them. */
const KANJI = ['一', '二', '三', '四', '五'];

/** The places' names, under them (picture pixels). */
const NAMES: readonly {at: Pt; text: string}[] = [
  {at: [300, 300], text: 'Kurose'},
  {at: [800, 575], text: 'The hollow'},
  {at: [1368, 262], text: 'The pass'},
  {at: [390, 800], text: 'Hinoki'},
  {at: [1460, 135], text: 'Uesaka'},
];

/** A place's name on a slip of its own. */
function Label(props: {x: number; y: number; text: string}): JSX.Element {
  const width = (): number => props.text.length * 5.5 + 10;
  return (
    <g class="label" transform={`translate(${props.x} ${props.y})`}>
      <rect x={-width() / 2} y="-8" width={width()} height="12.5" />
      <text y="1.8" text-anchor="middle">
        {props.text}
      </text>
    </g>
  );
}

/**
 * The province, as a picture map: the sea down the west, the villages on the
 * plain, the hideout in the hills, the pass under the snows and Lord
 * Uesaka's castle beyond it. Each chapter's way is dotted in once it can be
 * played: inked when won, and marching toward its place while it is next. A
 * red seal is on each chapter won and a bold ring on the next; the rest
 * are not shown yet.
 */
export function ProvinceMap(props: {stops: readonly MapStop[]}): JSX.Element {
  return (
    <svg class="story-map" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <image
        href={map}
        width={W}
        height={H}
        preserveAspectRatio="xMidYMid slice"
      />
      <For each={props.stops}>
        {stop => {
          const chapter = CHAPTERS[stop.chapter - 1]!;
          return (
            <Show when={stop.done || stop.open}>
              <Show
                when={stop.open && !stop.done}
                fallback={
                  <path
                    class="way done"
                    d={trail(chapter.way)}
                    pathLength="100"
                  />
                }
              >
                <mask id={`uk-way-${stop.chapter}`}>
                  <path
                    class="reveal"
                    d={trail(chapter.way)}
                    pathLength="100"
                  />
                </mask>
                <path
                  class="way open"
                  d={trail(chapter.way)}
                  pathLength="100"
                  mask={`url(#uk-way-${stop.chapter})`}
                />
              </Show>
            </Show>
          );
        }}
      </For>
      <For each={NAMES}>
        {name => {
          const [x, y] = at(name.at);
          return <Label x={x} y={y} text={name.text} />;
        }}
      </For>
      <For each={props.stops}>
        {stop => {
          const [x, y] = at(CHAPTERS[stop.chapter - 1]!.stop);
          // A chapter not yet open is not on the map: the story has not
          // gone there.
          return (
            <Show when={stop.done || stop.open}>
              <g
                class="stop"
                classList={{done: stop.done, open: stop.open && !stop.done}}
                transform={`translate(${x} ${y})`}
              >
                <circle r="9" />
                <text
                  lang="ja"
                  text-anchor="middle"
                  dominant-baseline="central"
                >
                  {KANJI[stop.chapter - 1] ?? stop.chapter}
                </text>
              </g>
            </Show>
          );
        }}
      </For>
      <g class="slip" transform={`translate(${W - 22} ${H - 92})`}>
        <rect x="-9" width="18" height="70" />
        <text lang="ja" x="0" y="15" text-anchor="middle">
          {SERIES}
        </text>
      </g>
      <Show when={props.stops.length > 0 && props.stops.every(s => s.done)}>
        <g
          class="stamp"
          transform={`translate(${W - 70} ${H - 34}) rotate(-5)`}
        >
          <rect x="-15" y="-15" width="30" height="30" rx="3" />
          <text lang="ja" y="8" text-anchor="middle">
            完
          </text>
        </g>
      </Show>
    </svg>
  );
}
