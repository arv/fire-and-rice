/**
 * The story's pictures, in the manner of a woodblock print: a plate for each
 * chapter (plates.tsx) and the map of the province the five of them cross.
 * Flat colour inside a black key line, a sky rubbed from dark to light, the
 * plank's grain showing through, and red title slips in the corner. They are
 * SVG drawn in code (print.tsx), so they ship with it and need no art file.
 * Ornament only: each is hidden from a screen reader, and the words beside
 * it say what it shows.
 */
import {For, Show, type JSX} from 'solid-js';
import {
  Banner,
  Cedar,
  dabs,
  Geese,
  Granary,
  INK,
  Minka,
  mountain,
  type Mountain,
  Pine,
  Print,
  type Pt,
  Slip,
} from './print.tsx';
import harvest from './prints/harvest.jpg';
import hinoki from './prints/hinoki.jpg';
import hollow from './prints/hollow.jpg';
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

/** Where each chapter is played, and the way the story walks between them. */
const PLACES: readonly {x: number; y: number; label: string; dx?: number}[] = [
  {x: 112, y: 84, label: 'Kurose', dx: -11},
  {x: 238, y: 190, label: 'The hollow'},
  {x: 326, y: 124, label: 'The pass'},
  {x: 98, y: 192, label: 'Hinoki'},
  {x: 112, y: 84, label: 'Kurose', dx: 11},
];

/** A mountain as an old map draws one: from the side, wherever it is. */
function Peak(props: {m: Mountain; lit: string; dark: string}): JSX.Element {
  return (
    <g>
      <path d={props.m.body} fill={props.lit} />
      <path d={props.m.shade} fill={props.dark} />
      <path
        d={props.m.creases}
        fill="none"
        stroke={INK.key}
        stroke-width="0.4"
        stroke-linecap="round"
        opacity="0.7"
      />
      <Show when={props.m.cap}>
        <path
          d={props.m.cap}
          fill={INK.gofun}
          stroke={INK.key}
          stroke-width="0.5"
          stroke-linejoin="round"
        />
      </Show>
      <path
        d={props.m.body}
        fill="none"
        stroke={INK.key}
        stroke-width="0.9"
        stroke-linejoin="round"
      />
      <path
        d={props.m.crest}
        fill="none"
        stroke={INK.key}
        stroke-width="0.6"
        stroke-linejoin="round"
      />
    </g>
  );
}

/** A wood, as a row of small trees on a line. */
function Wood(props: {
  x0: number;
  x1: number;
  y: number;
  seed: number;
  size?: number;
}): JSX.Element {
  const line: Pt[] = [
    [props.x0, props.y],
    [props.x1, props.y],
  ];
  return (
    <path
      d={dabs(line, props.seed, {every: 4.6, size: props.size ?? 3.6, sink: 0})}
      fill={INK.matsu}
      stroke={INK.key}
      stroke-width="0.4"
      stroke-linejoin="round"
    />
  );
}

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

/** A cloud band on the map: its outline first, then its body over that, so
 * that the pieces read as one shape. */
function Cloud(props: {x: number; y: number; w: number}): JSX.Element {
  const bars = (): JSX.Element => (
    <>
      <rect
        x={-props.w * 0.08}
        y="-7"
        width={props.w * 0.46}
        height="9"
        rx="4.5"
      />
      <rect width={props.w} height="10" rx="5" />
      <rect
        x={props.w * 0.3}
        y="8"
        width={props.w * 0.56}
        height="9"
        rx="4.5"
      />
    </>
  );
  return (
    <g transform={`translate(${props.x} ${props.y})`}>
      <g fill="none" stroke={INK.key} stroke-width="1.8">
        {bars()}
      </g>
      <g fill={INK.kiPale}>{bars()}</g>
      <path
        fill="none"
        stroke="#c9a85a"
        stroke-width="0.6"
        stroke-linecap="round"
        d={`M${props.w * 0.1} 5h${props.w * 0.5}M${props.w * 0.4} 12.5h${props.w * 0.3}`}
      />
    </g>
  );
}

/** A boat under one square sail. */
function Boat(props: {x: number; y: number; s?: number}): JSX.Element {
  return (
    <g transform={`translate(${props.x} ${props.y}) scale(${props.s ?? 1})`}>
      <path class="kl" stroke-width="0.8" d="M0-2v-14" />
      <path
        class="k"
        fill={INK.gofun}
        d="M-5-4C-4-8-4-11-5-14H5C6-11 6-8 5-4z"
      />
      <path class="kt" d="M-1.7-14v10M1.7-14v10" />
      <path class="k" fill={INK.cha} d="M-9-2H9L6.5 2H-6.5z" />
    </g>
  );
}

/**
 * The province, as a picture map: the sea down the west, the mountains drawn
 * from the side, cloud bands where nothing needs showing, and a mark at each
 * chapter's place: a red seal on the ones won, a bold ring on the one that
 * is next, and a faint one on the rest.
 */
export function ProvinceMap(props: {stops: readonly MapStop[]}): JSX.Element {
  const coast =
    'M0 0H52C40 20 58 40 49 62C40 84 22 96 32 122C42 146 27 164 38 190C45 214 31 232 40 250H0Z';
  const snowy = [
    mountain([298, 70], 122, 270, 330, 2, {snow: 0.42, steps: 6, rough: 0.5}),
    mountain([354, 66], 124, 326, 386, 4, {snow: 0.42, steps: 6, rough: 0.5}),
    mountain([324, 40], 126, 286, 366, 6, {snow: 0.4, steps: 7, rough: 0.6}),
    mountain([282, 96], 134, 258, 308, 7, {snow: 0.4, steps: 5, rough: 0.4}),
    mountain([368, 98], 138, 342, 398, 9, {snow: 0.4, steps: 5, rough: 0.4}),
    mountain([398, 116], 146, 380, 418, 11, {snow: 0.34, steps: 4, rough: 0.3}),
  ];
  const green = [
    mountain([186, 114], 152, 158, 216, 12, {steps: 5, rough: 0.5}),
    mountain([220, 122], 156, 194, 248, 14, {steps: 5, rough: 0.5}),
    mountain([160, 130], 160, 138, 184, 16, {steps: 4, rough: 0.4}),
    mountain([244, 136], 164, 224, 268, 18, {steps: 4, rough: 0.4}),
    mountain([198, 138], 168, 174, 224, 20, {steps: 4, rough: 0.4}),
  ];
  return (
    <Print
      class="story-map"
      width={420}
      height={250}
      over={
        <>
          <Slip x={390} y={158} text={SERIES} fill={INK.beni} ink={INK.gofun} />
          <Label x={372} y={78} text="Uesaka" />
          <For each={PLACES.slice(0, 4)}>
            {place => <Label x={place.x} y={place.y + 18} text={place.label} />}
          </For>
          <For each={props.stops}>
            {stop => {
              const place = PLACES[stop.chapter - 1]!;
              return (
                <g
                  class="stop"
                  classList={{done: stop.done, open: stop.open && !stop.done}}
                  transform={`translate(${place.x + (place.dx ?? 0)} ${place.y - 29})`}
                >
                  <circle r="9" />
                  <text y="4.2" text-anchor="middle">
                    {stop.chapter}
                  </text>
                </g>
              );
            }}
          </For>
          <Show when={props.stops.every(s => s.done)}>
            <g class="stamp" transform="translate(300 222) rotate(-5)">
              <rect x="-15" y="-15" width="30" height="30" rx="3" />
              <text lang="ja" y="8" text-anchor="middle">
                完
              </text>
            </g>
          </Show>
        </>
      }
    >
      <g>
        <defs>
          <linearGradient id="uk-map-sea" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#0e2145" stop-opacity="0.8" />
            <stop offset="1" stop-color="#0e2145" stop-opacity="0" />
          </linearGradient>
          <linearGradient id="uk-map-land" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#dfc88f" />
            <stop offset="0.45" stop-color="#f0e4c8" />
            <stop offset="1" stop-color="#d6c088" />
          </linearGradient>
        </defs>
        <rect width="420" height="250" fill="url(#uk-map-land)" />
        <path fill="url(#uk-waves)" d={coast} />
        <path fill="url(#uk-map-sea)" d={coast} />
        <path class="kl" stroke-width="1.4" d={coast} />
        {/* Surf along the shore. */}
        <path
          fill="none"
          stroke={INK.gofun}
          stroke-width="1.6"
          stroke-linecap="round"
          stroke-dasharray="5 4"
          d="M47 4C37 22 54 40 45 62C36 84 18 96 28 122C38 146 23 164 34 190C41 214 27 232 36 248"
        />
        <Boat x={18} y={62} />
        <Boat x={14} y={166} s={0.8} />
        <Boat x={24} y={214} s={0.66} />
        {/* The plain's paddies, at Kurose and at Hinoki. */}
        <path
          class="k"
          fill={INK.waka}
          stroke-width="0.8"
          d="M62 100l70-7 6 22-72 7zM56 208l76-5 4 19-78 5z"
        />
        <path
          class="kt"
          d="M79 98.5l5 22M96 97l5 22M114 95l5 22M64 111l71-7M75 207l3 19M94 206l3 19M113 204.5l3 19M57 217.5l77-5"
        />
        <path
          fill="none"
          stroke="#6f8c58"
          stroke-width="0.6"
          stroke-dasharray="0.6 2.4"
          stroke-linecap="round"
          d="M66 105l66-6.5M67 116l68-7M58 212.5l75-5M59 222.5l76-5"
        />
        {/* The river, from the snows to the sea. */}
        <For each={[true, false]}>
          {edge => (
            <path
              fill="none"
              stroke={edge ? INK.key : INK.aiPale}
              stroke-width={edge ? 6.6 : 4.8}
              stroke-linecap="round"
              d="M300 108C298 140 268 172 240 194C206 214 150 238 42 236"
            />
          )}
        </For>
        <path
          fill="none"
          stroke={INK.gofun}
          stroke-width="0.7"
          stroke-linecap="round"
          stroke-dasharray="6 9"
          d="M296 136C286 160 262 180 238 196C204 216 150 238 44 236"
        />
        <Wood x0={150} x1={250} y={150} seed={3} />
        {/* The hills between Kurose and the hollow. */}
        <For each={green}>
          {m => <Peak m={m} lit={INK.midori} dark={INK.matsu} />}
        </For>
        <Wood x0={140} x1={262} y={170} seed={5} />
        <Wood x0={158} x1={240} y={176} seed={6} size={3.2} />
        {/* The range the pass crosses, and the lord's side of it. */}
        <For each={snowy}>
          {(m, i) => (
            <Peak
              m={m}
              lit={i() < 2 ? '#9fbccb' : '#7fa5bd'}
              dark={i() < 2 ? '#5d86a8' : INK.ai}
            />
          )}
        </For>
        <Wood x0={262} x1={316} y={140} seed={8} />
        <Wood x0={344} x1={414} y={150} seed={9} />
        <Wood x0={352} x1={404} y={157} seed={10} size={3.2} />
        <Cloud x={150} y={14} w={130} />
        <Cloud x={196} y={224} w={150} />
        <Cloud x={56} y={142} w={62} />
        <Cloud x={330} y={186} w={56} />
        {/* The way the story goes. */}
        <path
          fill="none"
          stroke={INK.beni}
          stroke-width="1.8"
          stroke-dasharray="1 4.5"
          stroke-linecap="round"
          d="M112 78C150 98 204 144 236 180C266 172 300 148 322 120C270 184 180 210 104 188C84 162 92 114 108 88"
        />
        {/* Kurose: houses, a granary, pines. */}
        <Wood x0={60} x1={92} y={70} seed={21} />
        <Pine x={78} y={82} s={0.42} />
        <Pine x={148} y={88} s={0.4} flip />
        <Minka x={96} y={88} s={0.36} />
        <Minka x={128} y={90} s={0.32} flip />
        <Granary x={112} y={86} s={0.36} />
        {/* The hollow, under its hills. */}
        <Minka x={228} y={194} s={0.34} />
        <Minka x={250} y={192} s={0.3} flip />
        <Pine x={272} y={210} s={0.4} />
        <Pine x={212} y={208} s={0.36} flip />
        {/* The fort in the pass. */}
        <g transform="translate(326 127) scale(0.3)">
          <path
            class="k"
            fill={INK.wara}
            d="M-50 0V-20l4-4 4 4 4-4 4 4 4-4 4 4 4-4 4 4 4-4 4 4 4-4 4 4 4-4 4 4 4-4 4 4 4-4 4 4 4-4 4 4 4-4 4 4 4-4 4 4v20z"
          />
          <path class="k" fill={INK.gofun} d="M-12 0v-38h24V0z" />
          <path
            class="k"
            fill={INK.aiDeep}
            d="M-22-36C-14-38-8-44-4-52H4C8-44 14-38 22-36C10-39-10-39-22-36z"
          />
        </g>
        <Banner x={339} y={125} s={0.5} />
        {/* Hinoki, under its cypresses, and its gate. */}
        <For each={[70, 78, 86, 120, 128]}>
          {(x, i) => (
            <Cedar x={x} y={192 - (i() % 2) * 3} h={20 + (i() % 3) * 4} />
          )}
        </For>
        <Minka x={96} y={196} s={0.34} />
        <Minka x={114} y={198} s={0.3} flip />
        <path
          class="k"
          fill={INK.beni}
          stroke-width="0.7"
          d="M132 200v-10h1.6v10zM139 200v-10h1.6v10zM129.5 188.5h13.6v1.6h-13.6zM131 192h10.6v1.3H131z"
        />
        {/* The lord's castle, beyond the pass. */}
        <g transform="translate(372 64)">
          <path class="k" fill={INK.nezu} d="M-18 0-14-10H14L18 0z" />
          <path class="kt" d="M-13-3h8M-2-6h9M6-2h8M-9-7h5" />
          <path class="k" fill={INK.gofun} d="M-11-10v-7h22v7zM-7-20v-6H7v6z" />
          <path
            class="k"
            fill={INK.aiDeep}
            d="M-17-16C-11-17-9-19-7-21H7C9-19 11-17 17-16C9-18-9-18-17-16zM-12-25.4C-7-26-5-28-4-30H4C5-28 7-26 12-25.4C6-27-6-27-12-25.4zM-7-30.5 0-37l7 6.5z"
          />
          <path fill={INK.ki} d="M-.8-39.5h1.6v3h-1.6z" />
        </g>
        <Pine x={400} y={68} s={0.42} />
        <Pine x={346} y={66} s={0.34} flip />
        <Geese x={172} y={52} count={5} s={0.6} />
      </g>
    </Print>
  );
}
