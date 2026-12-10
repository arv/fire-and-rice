/**
 * The five chapter plates of The Crow's Harvest, each a scene printed with
 * the kit in print.tsx. A plate is W by H; what is nearest is drawn last.
 */
import {For, type JSX} from 'solid-js';
import {
  Band,
  Banner,
  BareTree,
  blades,
  Cedar,
  Crow,
  dabs,
  Fade,
  Flecks,
  Geese,
  Granary,
  H,
  heightAt,
  INK,
  land,
  Minka,
  mountain,
  NIGHT,
  Pad,
  Pine,
  plumes,
  poly,
  type Pt,
  Rack,
  Reaper,
  ridge,
  scatter,
  Soldier,
  ticks,
  Traveller,
  tree,
  W,
} from './print.tsx';

/** A share of the way along one leg of a road. */
function along(road: readonly Pt[], leg: number, t: number): Pt {
  const [ax, ay] = road[leg]!;
  const [bx, by] = road[leg + 1]!;
  return [ax + (bx - ax) * t, ay + (by - ay) * t];
}

/** Chapter 1: a crow on a persimmon bough against the harvest moon, the
 * granaries of Kurose below, and the band coming along the dike. */
export function Raid(): JSX.Element {
  const far = ridge(0, W, 172, 30, 11, {span: 120, gain: 0.6});
  const mid = ridge(0, W, 198, 9, 23, {span: 60});
  const stars = scatter(90, W, 150, 7).filter(
    d => (d.x - 150) ** 2 + (d.y - 96) ** 2 > 68 ** 2,
  );
  const grass = blades(-4, 60, H + 2, 10, 104, 5, 0.45);
  const sedge = blades(424, 484, H + 2, 10, 44, 8, -0.35);
  const twigs = [
    tree(200, 131, 26, 4, {angle: -1.2, levels: 2, spread: 0.7}),
    tree(238, 119, 30, 9, {angle: -0.45, levels: 2, spread: 0.6}),
    tree(92, 150, 30, 6, {angle: -2, levels: 2, spread: 0.7}),
    tree(40, 152, 24, 2, {angle: -1.1, levels: 2, spread: 0.7}),
  ];
  return (
    <g>
      <defs>
        <Fade
          id="uk-raid-sky"
          y0={0}
          y1={206}
          stops={[
            [0, '#060d1f'],
            [0.16, '#0c1b39'],
            [0.55, '#1c406f'],
            [0.86, '#5b87a6'],
            [1, '#a6c4cc'],
          ]}
        />
        <radialGradient id="uk-raid-halo">
          <stop offset="0.6" stop-color="#9fc0d0" stop-opacity="0.55" />
          <stop offset="1" stop-color="#9fc0d0" stop-opacity="0" />
        </radialGradient>
        <Fade
          id="uk-raid-land"
          y0={198}
          y1={H}
          stops={[
            [0, '#234269'],
            [1, '#0a162c'],
          ]}
        />
      </defs>
      <rect width={W} height="208" fill="url(#uk-raid-sky)" />
      <For each={stars}>
        {d => (
          <circle
            cx={d.x.toFixed(1)}
            cy={d.y.toFixed(1)}
            r={(0.45 + d.r * d.r * 0.9).toFixed(2)}
            fill={INK.gofun}
            opacity={0.5 + d.r * 0.5}
          />
        )}
      </For>
      <circle cx="150" cy="96" r="96" fill="url(#uk-raid-halo)" />
      <circle cx="150" cy="96" r="60" fill="#f6efd8" />
      <Band x={10} y={116} w={250} h={5} fill="#16335c" />
      <Band x={196} y={72} w={230} h={4} fill="#234a78" />
      <Band x={286} y={130} w={200} h={6} fill="#2a527f" />
      <Band x={-20} y={62} w={130} h={4} fill="#1c3d69" />
      <path
        d={land(far, 240)}
        fill="#355c84"
        stroke="#16305a"
        stroke-width="0.8"
        mask="url(#uk-sink)"
      />
      <Band x={60} y={186} w={330} h={7} fill="#9db9c6" opacity={0.6} />
      <path d={land(mid, 240)} fill="#1f3f66" />
      <path d={dabs(mid, 3, {every: 6, size: 5})} fill="#16304f" />
      <rect y="202" width={W} height="68" fill="url(#uk-raid-land)" />
      {/* The stream, and the moon lying in it. */}
      <path
        fill="#44708f"
        d="M0 220C60 216 120 222 176 219C206 217 226 222 244 229L244 235C224 231 204 227 176 227C120 231 60 225 0 231Z"
      />
      <path
        fill="none"
        stroke="#f6efd8"
        stroke-width="1.1"
        stroke-linecap="round"
        d="M110 223h50M126 226.5h30M138 220.5h20M96 227h12"
      />
      <path
        d={ticks(0, 420, 236, 268, 150, 17, 3.4)}
        fill="none"
        stroke="#446a8e"
        stroke-width="0.8"
        stroke-linecap="round"
      />
      {/* Kurose asleep: one window still lit. */}
      <For each={[334, 350, 372, 408, 430, 452, 474]}>
        {(x, i) => (
          <Cedar x={x} y={206} h={22 + (i() % 3) * 8} fill="#102543" bare />
        )}
      </For>
      <Minka x={358} y={213} s={0.5} tone={NIGHT} />
      <Minka x={402} y={214} s={0.7} tone={NIGHT} lit />
      <Minka x={452} y={218} s={0.6} tone={NIGHT} flip lit />
      <Minka x={478} y={210} s={0.4} tone={NIGHT} />
      <For
        each={[
          [226, 238, 0.7],
          [196, 244, 0.86],
          [158, 251, 1.04],
          [112, 259, 1.24],
        ]}
      >
        {([x, y, s]) => (
          <Rack x={x!} y={y!} s={s} sheaf="#a9b9ad" line="#0a1528" />
        )}
      </For>
      <Granary x={262} y={234} s={1} tone={NIGHT} />
      <Granary x={322} y={242} s={1.16} tone={NIGHT} />
      {/* The dike, pale under the moon, and who is on it. */}
      <path
        fill="none"
        stroke="#0a1528"
        stroke-width="5"
        stroke-linecap="round"
        d="M486 256C440 250 396 247 350 247"
      />
      <path
        fill="none"
        stroke="#7f9fb4"
        stroke-width="3.4"
        stroke-linecap="round"
        d="M486 256C440 250 396 247 350 247"
      />
      <For each={[0, 1, 2, 3, 4, 5]}>
        {i => (
          <Traveller
            x={366 + i * 21}
            y={248.5 + i * i * 0.3}
            s={0.62 + i * 0.03}
            flip
            robe="#0d1a30"
            legs="#081224"
            hat="#b9c6bd"
            spear={i % 3 !== 1}
            pack={i % 3 === 1}
          />
        )}
      </For>
      <path
        d={sedge.d}
        fill="none"
        stroke="#0a1528"
        stroke-width="1.3"
        stroke-linecap="round"
      />
      {/* Pampas grass in the corner, as an autumn moon should have. */}
      <path
        d={grass.d}
        fill="none"
        stroke="#9db3b4"
        stroke-width="1.3"
        stroke-linecap="round"
      />
      <path
        d={plumes(grass.tips, 1.1)}
        fill="none"
        stroke="#dfe5d4"
        stroke-width="1"
        stroke-linecap="round"
      />
      {/* The bough, its last fruit, and the bird. */}
      <For each={twigs}>
        {t => <BareTree tree={t} width={3} stroke="#17110f" />}
      </For>
      <path
        fill="none"
        stroke="#17110f"
        stroke-width="1.8"
        stroke-linecap="round"
        d="M178 140C185 150 189 158 189 168M214 128C221 136 225 144 226 152M128 149C126 158 122 164 120 170M66 152C64 160 60 166 58 174"
      />
      <path
        fill="#17110f"
        d="M-6 145C40 150 90 150 140 142C180 136 220 126 264 109L266 112C224 131 184 143 142 151C92 160 40 161-6 161z"
      />
      <path
        fill="none"
        stroke="#4a3a34"
        stroke-width="0.8"
        stroke-linecap="round"
        d="M10 151c30 3 60 3 90 0M120 148c20-3 40-7 58-12M196 131c16-5 30-10 44-16"
      />
      <For
        each={[
          [189, 174, 6.8],
          [226, 158, 6.2],
          [119, 176, 6.4],
          [57, 180, 6.6],
        ]}
      >
        {([x, y, r]) => (
          <g>
            <circle class="k" cx={x} cy={y} r={r} fill={INK.kaki} />
            <path
              fill="none"
              stroke="#f3a868"
              stroke-width="1"
              stroke-linecap="round"
              d={`M${x! - r! * 0.5} ${y! - r! * 0.2}q${r! * 0.2} ${-r! * 0.5} ${r! * 0.6} ${-r! * 0.5}`}
            />
            <path
              fill={INK.matsuDeep}
              d={`M${x! - 4} ${y! - r! + 0.6}q4-3 8 0q-4 2.4-8 0z`}
            />
          </g>
        )}
      </For>
      <Crow x={152} y={145} s={1.16} />
    </g>
  );
}

/** Chapter 2: the hollow under snow, a lit window in it, and people coming
 * down to the smoke. */
export function Hollow(): JSX.Element {
  const alps = [
    mountain([70, 78], 196, -50, 196, 41, {rough: 1.6, steps: 9}),
    mountain([408, 86], 196, 296, 530, 43, {rough: 1.6, steps: 9}),
    mountain([236, 60], 196, 104, 372, 42, {rough: 1.8, steps: 10}),
  ];
  const back = ridge(0, W, 150, 22, 62, {span: 150});
  const mid = ridge(0, W, 178, 12, 47, {span: 140});
  const oak = tree(226, 226, 30, 5, {levels: 4});
  const sapling = tree(462, 246, 19, 12, {levels: 3});
  const elm = tree(22, 214, 22, 21, {levels: 3});
  const reeds = blades(326, 346, 253, 6, 20, 3, 0.2);
  const reeds2 = blades(432, 452, 250, 6, 18, 14, -0.2);
  return (
    <g>
      <defs>
        <Fade
          id="uk-hollow-sky"
          y0={0}
          y1={170}
          stops={[
            [0, '#101218'],
            [0.2, '#262a33'],
            [0.66, '#73777d'],
            [1, '#c2c0b3'],
          ]}
        />
        <Fade
          id="uk-hollow-far"
          y0={60}
          y1={196}
          stops={[
            [0, '#f6f2e7'],
            [0.5, '#e2e1d9'],
            [1, '#93a2ae'],
          ]}
        />
        <Fade
          id="uk-hollow-dark"
          y0={60}
          y1={196}
          stops={[
            [0, '#a8b1b8'],
            [1, '#6f8090'],
          ]}
        />
        <Fade
          id="uk-hollow-back"
          y0={130}
          y1={200}
          stops={[
            [0, '#f6f2e6'],
            [1, '#a3b1ba'],
          ]}
        />
        <Fade
          id="uk-hollow-snow"
          y0={170}
          y1={H}
          stops={[
            [0, '#fbf8ee'],
            [0.6, '#f1eee3'],
            [1, '#9fb1bd'],
          ]}
        />
      </defs>
      <rect width={W} height="176" fill="url(#uk-hollow-sky)" />
      {/* The mountains the winter came over. */}
      <For each={alps}>
        {m => (
          <g mask="url(#uk-sink)">
            <path d={m.body} fill="url(#uk-hollow-far)" />
            <path d={m.shade} fill="url(#uk-hollow-dark)" />
            <path
              d={m.creases}
              fill="none"
              stroke="#4c5560"
              stroke-width="0.6"
              stroke-linecap="round"
              opacity="0.8"
            />
            <path
              d={m.body + m.crest}
              fill="none"
              stroke="#33373f"
              stroke-width="1"
              stroke-linejoin="round"
            />
          </g>
        )}
      </For>
      <Band x={-40} y={150} w={300} h={6} fill="#d9d8cd" opacity={0.5} />
      <path
        d={land(back, 220)}
        fill="url(#uk-hollow-back)"
        stroke="#555a61"
        stroke-width="0.9"
      />
      <For each={[62, 76, 92, 104, 300, 314, 330, 346, 360, 420, 436]}>
        {(x, i) => (
          <Cedar
            x={x}
            y={heightAt(back, x) + 3}
            h={17 + ((i() * 7) % 4) * 4}
            fill="#2b4648"
            snow
          />
        )}
      </For>
      <path
        d={land(mid, H)}
        fill="url(#uk-hollow-snow)"
        stroke="#5b6067"
        stroke-width="1"
      />
      <BareTree tree={elm} width={2.6} snow />
      {/* The houses, and the smoke that was seen. */}
      <path
        fill="none"
        stroke="#e6e3d8"
        stroke-width="2.6"
        stroke-linecap="round"
        opacity="0.85"
        d="M372 158C366 146 378 138 372 126C367 116 376 108 373 96"
      />
      <path
        fill="url(#uk-hollow-snow)"
        stroke="#5b6067"
        stroke-width="1"
        d="M486 200C440 186 396 190 350 204C318 214 292 220 262 222V274H486Z"
      />
      <Minka x={318} y={214} s={0.6} snow />
      <Minka x={370} y={206} s={0.86} snow lit />
      <Minka x={422} y={201} s={0.68} snow flip />
      <Minka x={458} y={197} s={0.5} snow />
      <path class="kl" d="M276 222h30M282 215v8M292 215v8M302 215v8" />
      <path fill={INK.gofun} d="M275 214.5h32v2h-32z" />
      <path
        fill="url(#uk-hollow-snow)"
        stroke="#5b6067"
        stroke-width="1"
        d="M-6 222C44 204 108 202 160 214C200 223 236 230 272 230C320 230 380 222 486 236V274H-6Z"
      />
      <path
        d={ticks(120, 480, 232, 266, 26, 33, 2.4, 0.6)}
        fill="none"
        stroke="#8c7a52"
        stroke-width="0.8"
        stroke-linecap="round"
      />
      <BareTree tree={oak} width={3.4} snow />
      <BareTree tree={sapling} width={2.2} snow />
      {/* The pond the hollow keeps, iced over, and last year's reeds. */}
      <path
        class="k"
        fill="#a9c4cd"
        d="M332 240C354 231 410 231 438 237C456 241 449 252 424 255C388 260 342 257 332 249C328 246 329 242 332 240z"
      />
      <path
        fill="none"
        stroke={INK.gofun}
        stroke-width="0.9"
        stroke-linecap="round"
        d="M348 243h30M368 250h44M394 239h28M340 248h14"
      />
      <path
        d={reeds.d + reeds2.d}
        fill="none"
        stroke="#8f6f3b"
        stroke-width="1.2"
        stroke-linecap="round"
      />
      {/* Those the winter sent. */}
      <path
        fill="none"
        stroke="#8c949a"
        stroke-width="1.8"
        stroke-dasharray="1 5.5"
        stroke-linecap="round"
        d="M-4 268C36 262 70 256 150 244"
      />
      <Traveller x={52} y={262} s={1.32} cape pack staff snow />
      <Traveller x={96} y={255} s={1.2} robe={INK.ai} snow />
      <Traveller x={126} y={250} s={0.82} cape snow />
      <Traveller x={158} y={246} s={1.14} cape pack snow />
      {/* A pine bough in the near corner, bent with it. */}
      <path
        class="k"
        fill="#1d1512"
        d="M-6 18C30 20 66 28 104 43C130 53 152 59 178 61L178 64.5C150 65 128 60 102 50C64 36 30 29-6 29z"
      />
      <path class="kl" d="M44 26 32 44M100 46 82 62M130 56l20-9M66 34l14-12" />
      <Pad x={38} y={21} s={1.6} snow />
      <Pad x={94} y={38} s={1.6} snow />
      <Pad x={150} y={52} s={1.35} snow />
      <Pad x={24} y={50} s={1.2} snow />
      <Pad x={74} y={68} s={1.1} snow />
      <Pad x={84} y={16} s={1} snow />
      <Flecks n={230} height={H} seed={3} size={1.1} />
    </g>
  );
}

/** Chapter 3: the fort under the pass at first light, snow on everything,
 * and the lord's banners coming down from the saddle. */
export function Pass(): JSX.Element {
  const left = mountain([138, 22], 226, -70, 268, 3, {
    snow: 0.4,
    rough: 1.9,
    steps: 11,
  });
  const right = mountain([410, 40], 226, 292, 580, 8, {
    snow: 0.38,
    rough: 1.9,
    steps: 11,
  });
  const shoulders = [
    mountain([36, 122], 226, -70, 124, 21, {snow: 0.3, rough: 1.4, steps: 7}),
    mountain([222, 148], 226, 160, 270, 22, {snow: 0.28, rough: 1.2, steps: 6}),
    mountain([338, 142], 226, 292, 392, 23, {snow: 0.28, rough: 1.2, steps: 6}),
    mountain([474, 116], 226, 396, 570, 24, {snow: 0.3, rough: 1.4, steps: 7}),
  ];
  const range = ridge(0, W, 178, 12, 77, {span: 70});
  const ground = ridge(0, W, 200, 7, 61, {span: 120});
  const road: Pt[] = [
    [280, 197],
    [306, 205],
    [240, 214],
    [294, 226],
    [218, 240],
    [166, 254],
    [118, 257],
  ];
  const line = poly(road);
  const column: {at: Pt; s: number}[] = [
    {at: along(road, 0, 0.5), s: 0.16},
    {at: along(road, 1, 0.3), s: 0.19},
    {at: along(road, 1, 0.75), s: 0.21},
    {at: along(road, 2, 0.35), s: 0.25},
    {at: along(road, 2, 0.8), s: 0.28},
    {at: along(road, 3, 0.3), s: 0.33},
    {at: along(road, 3, 0.62), s: 0.37},
    {at: along(road, 3, 0.94), s: 0.41},
    {at: along(road, 4, 0.4), s: 0.47},
    {at: along(road, 4, 0.9), s: 0.53},
  ];
  const peaks = [left, right, ...shoulders];
  return (
    <g>
      <defs>
        <Fade
          id="uk-pass-sky"
          y0={0}
          y1={204}
          stops={[
            [0, '#091a35'],
            [0.22, '#1d4673'],
            [0.5, '#7fa3b8'],
            [0.72, '#ecd9b4'],
            [0.9, '#f0b78c'],
            [1, '#e58a62'],
          ]}
        />
        <Fade
          id="uk-pass-lit"
          y0={30}
          y1={222}
          stops={[
            [0, '#6d94b4'],
            [0.5, '#a9c3cf'],
            [1, '#e4e6dc'],
          ]}
        />
        <Fade
          id="uk-pass-dark"
          y0={30}
          y1={222}
          stops={[
            [0, '#132c54'],
            [0.6, '#2c5886'],
            [1, '#7da2bb'],
          ]}
        />
        <Fade
          id="uk-pass-far"
          y0={96}
          y1={206}
          stops={[
            [0, '#9dbacb'],
            [1, '#e9dcc4'],
          ]}
        />
        <Fade
          id="uk-pass-far-dark"
          y0={96}
          y1={206}
          stops={[
            [0, '#5f88ab'],
            [1, '#c6c9c0'],
          ]}
        />
        <Fade
          id="uk-pass-snow"
          y0={196}
          y1={H}
          stops={[
            [0, '#fbf7ec'],
            [0.5, '#eef0ea'],
            [1, '#8fabc0'],
          ]}
        />
      </defs>
      <rect width={W} height="206" fill="url(#uk-pass-sky)" />
      <Band x={-10} y={58} w={150} h={4} fill="#f0d9b4" opacity={0.5} />
      <Band x={330} y={96} w={170} h={5} fill="#f6e3c0" opacity={0.6} />
      <path
        d={land(range, 214)}
        fill="#7d9fb8"
        stroke="#4d7397"
        stroke-width="0.7"
      />
      <For each={peaks}>
        {m => (
          <g>
            <path d={m.body} fill="url(#uk-pass-lit)" />
            <path d={m.shade} fill="url(#uk-pass-dark)" />
            <path
              d={m.creases}
              fill="none"
              stroke={INK.aiDeep}
              stroke-width="0.7"
              stroke-linecap="round"
              opacity="0.8"
            />
            <path
              d={m.cap}
              fill={INK.gofun}
              stroke={INK.key}
              stroke-width="0.7"
              stroke-linejoin="round"
            />
            <path
              d={m.body}
              fill="none"
              stroke={INK.key}
              stroke-width="1.2"
              stroke-linejoin="round"
            />
            <path
              d={m.crest}
              fill="none"
              stroke={INK.key}
              stroke-width="0.9"
              stroke-linejoin="round"
            />
          </g>
        )}
      </For>
      <Band x={-20} y={176} w={230} h={7} fill="#f6ead0" opacity={0.8} />
      <Band x={330} y={168} w={180} h={6} fill="#f6ead0" opacity={0.75} />
      <path
        d={land(ground, H)}
        fill="url(#uk-pass-snow)"
        stroke="#51606e"
        stroke-width="1"
      />
      <For each={[8, 22, 40, 188, 204, 222, 312, 330, 346, 364, 386, 408]}>
        {(x, i) => (
          <Cedar
            x={x}
            y={heightAt(ground, x) + 2}
            h={15 + ((i() * 5) % 4) * 4}
            fill="#274546"
            snow
          />
        )}
      </For>
      <path
        d={line}
        fill="none"
        stroke="#51606e"
        stroke-width="4.2"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
      <path
        d={line}
        fill="none"
        stroke="#c9b48a"
        stroke-width="2.8"
        stroke-linejoin="round"
        stroke-linecap="round"
      />
      <For each={column}>
        {(c, i) => (
          <Soldier
            x={c.at[0]}
            y={c.at[1] + 1}
            s={c.s}
            flip={i() > 1 ? [2, 3, 4, 8, 9].includes(i()) : true}
            banner={i() % 2 === 0}
          />
        )}
      </For>
      {/* The spur the fort stands on. */}
      <path
        fill="url(#uk-pass-snow)"
        stroke="#51606e"
        stroke-width="1"
        d="M-6 222C40 212 100 214 150 228C196 240 240 256 270 276H-6Z"
      />
      <g transform="translate(-22 42) scale(1.18)">
        <path class="k" fill={INK.nezu} d="M14 176 23 156H169L178 176z" />
        <path
          class="kt"
          d="M30 162h20M58 166h22M116 161h20M140 166h24M38 171h18M68 172h20M122 171h16M150 172h18M24 166h14M96 171h12M54 161l-2 5M112 166l-2 5M146 161l-2 5M84 166l-2 6"
        />
        <path class="k" fill={INK.gofun} d="M26 156V143H166V156z" />
        <path
          fill={INK.key}
          d="M38 147h3v4.4h-3zM52 147h3v4.4h-3zM66 147h3v4.4h-3zM123 147h3v4.4h-3zM137 147h3v4.4h-3zM151 147h3v4.4h-3z"
        />
        <path
          class="k"
          fill={INK.aiDeep}
          d="M22 143 25.5 137.5H166.5L170 143z"
        />
        <path fill={INK.gofun} d="M24.5 139.5 26 136.5H166L167.5 139.5z" />
        {/* Men on the wall. */}
        <path
          class="kl"
          stroke-width="0.8"
          d="M36 137V118M58 137V120M134 137V119M156 137V121"
        />
        <path
          class="k"
          fill={INK.sumi}
          d="M27 136.5 32 132l5 4.5zM49 136.5 54 132l5 4.5zM125 136.5 130 132l5 4.5zM147 136.5 152 132l5 4.5z"
        />
        <path class="k" fill={INK.gofun} d="M80 156V128h32v28z" />
        <path class="k" fill={INK.cha} d="M86 156V136h20v20" />
        <path class="kt" d="M96 136v20M86 142h20M86 150h20" />
        <path
          class="k"
          fill={INK.aiDeep}
          d="M68 130C77 128 82 123 84 118H108C110 123 115 128 124 130C112 127.5 80 127.5 68 130z"
        />
        <path
          fill={INK.gofun}
          d="M84.5 117.5H107.5C109 121 112 124.5 116 126.5C108 124.5 84 124.5 76 126.5C80 124.5 83 121 84.5 117.5z"
        />
        <path class="k" fill={INK.gofun} d="M85 118V106h22v12z" />
        <path class="kt" d="M89 109v6M93 109v6M97 109v6M101 109v6M85 112h22" />
        <path
          class="k"
          fill={INK.aiDeep}
          d="M74 108C83 106 88 100 91 93H101C104 100 109 106 118 108C108 105.5 84 105.5 74 108z"
        />
        <path
          fill={INK.gofun}
          d="M91.5 92.5H100.5C102.5 97 105 101 109.5 104C104 102.5 88 102.5 82.5 104C87 101 89.5 97 91.5 92.5z"
        />
        <path class="kl" d="M91 93l-2-3M101 93l2-3" />
        <Banner x={44} y={138} s={1.2} cloth={INK.ai} mark={INK.kiPale} />
        <Banner x={144} y={138} s={1.2} cloth={INK.ai} mark={INK.kiPale} />
      </g>
      <path class="k" fill="#c9b48a" d="M79.5 226H103L124 262H60z" />
      <path class="kt" d="M76 233h31M72 241h39M68 249h48M64 257h57" />
      <path
        fill="url(#uk-pass-snow)"
        stroke="#51606e"
        stroke-width="1"
        d="M-6 252C20 246 44 248 62 256L58 276H-6ZM122 256C150 246 180 248 204 258C230 268 250 272 270 276H128Z"
      />
      <Pine x={440} y={286} s={2.2} flip snow />
      <Flecks n={46} height={150} seed={12} size={0.8} opacity={0.9} />
    </g>
  );
}

/** The fields of a plain, running back to one point on the horizon. */
function patchwork(
  vx: number,
  vy: number,
  feet: readonly number[],
  rows: readonly number[],
): {d: string; tone: number; row: number}[] {
  const at = (foot: number, y: number): string =>
    `${(vx + ((foot - vx) * (y - vy)) / (H - vy)).toFixed(1)} ${y}`;
  const out: {d: string; tone: number; row: number}[] = [];
  for (let r = 0; r + 1 < rows.length; r++) {
    for (let c = 0; c + 1 < feet.length; c++) {
      const [top, low] = [rows[r]!, rows[r + 1]!];
      const [l, rt] = [feet[c]!, feet[c + 1]!];
      out.push({
        d: `M${at(l, top)}L${at(rt, top)}L${at(rt, low)}L${at(l, low)}z`,
        tone: (r * 7 + c * 3) % 5,
        row: r,
      });
    }
  }
  return out;
}

/** Chapter 4: the plain between two villages, seen through the gate where
 * oaths are sworn, a bridge between them and somebody on both roads. */
export function Hinoki(): JSX.Element {
  const far = ridge(0, W, 118, 14, 19, {span: 110});
  const near = ridge(0, W, 128, 5, 41, {span: 70});
  const fields = patchwork(
    252,
    128,
    [-700, -470, -300, -170, -60, 40, 140, 252, 350, 450, 560, 690, 850, 1060],
    [132, 139, 148, 160, 176, 198, 228, 270],
  );
  const tones = [INK.waka, INK.kiPale, '#8fae79', '#c9cf93', INK.ki];
  return (
    <g>
      <defs>
        <Fade
          id="uk-hinoki-sky"
          y0={0}
          y1={132}
          stops={[
            [0, '#153e70'],
            [0.2, '#5d8fb0'],
            [0.5, '#d6e0cf'],
            [0.78, '#f2dcb9'],
            [1, '#eb9f80'],
          ]}
        />
        <Fade
          id="uk-hinoki-far"
          y0={100}
          y1={136}
          stops={[
            [0, '#3e6f9a'],
            [1, '#b9cfd2'],
          ]}
        />
        <Fade
          id="uk-hinoki-water"
          y0={128}
          y1={H}
          stops={[
            [0, '#c5dadb'],
            [0.5, '#7fa9c2'],
            [1, '#2f5f8f'],
          ]}
        />
      </defs>
      <rect width={W} height="134" fill="url(#uk-hinoki-sky)" />
      <circle cx="286" cy="82" r="30" fill={INK.beni} />
      <Band x={214} y={88} w={170} h={6} fill="#f6ead0" opacity={0.9} />
      <Band x={150} y={62} w={110} h={4} fill="#f6ead0" opacity={0.7} />
      <Band x={340} y={40} w={150} h={5} fill="#f6ead0" opacity={0.7} />
      <Geese x={400} y={62} count={7} s={0.8} />
      <path
        d={land(far, 140)}
        fill="url(#uk-hinoki-far)"
        stroke="#274e77"
        stroke-width="0.8"
      />
      <path
        d={land(near, 140)}
        fill={INK.matsu}
        stroke={INK.key}
        stroke-width="0.8"
      />
      <path d={dabs(near, 8, {every: 5, size: 4})} fill={INK.matsuDeep} />
      <rect y="131" width={W} height="140" fill={INK.waka} />
      <For each={fields}>
        {f => (
          <path
            d={f.d}
            fill={tones[f.tone]}
            stroke={INK.key}
            stroke-width={0.4 + f.row * 0.1}
            stroke-linejoin="round"
          />
        )}
      </For>
      <path
        d={ticks(0, W, 180, 268, 220, 51, 3)}
        fill="none"
        stroke="#5d7c4e"
        stroke-width="0.7"
        stroke-linecap="round"
        opacity="0.7"
      />
      {/* The river the two villages share. */}
      <path
        class="k"
        fill="url(#uk-hinoki-water)"
        d="M250 131C240 142 268 150 254 164C236 180 266 204 240 274H310C326 214 286 184 304 166C318 152 290 142 264 131z"
      />
      <path
        fill="none"
        stroke={INK.gofun}
        stroke-width="1"
        stroke-linecap="round"
        d="M258 150h8M254 176h12M266 228h18M258 250h14M280 262h12M262 206h10"
      />
      {/* Two roads from the hills, and who is on them. */}
      <For
        each={[
          'M196 130C184 148 170 164 146 184',
          'M352 130C366 150 384 166 408 184',
        ]}
      >
        {d => (
          <>
            <path
              d={d}
              fill="none"
              stroke={INK.key}
              stroke-width="4"
              stroke-linecap="round"
            />
            <path
              d={d}
              fill="none"
              stroke={INK.kiPale}
              stroke-width="2.6"
              stroke-linecap="round"
            />
          </>
        )}
      </For>
      <For each={[0, 1, 2, 3]}>
        {i => (
          <>
            <Soldier
              x={194 - i * 7.5}
              y={136 + i * 8}
              s={0.26 + i * 0.05}
              flip
              banner={i === 1}
              cloth={INK.sumi}
              armour={INK.beniDeep}
            />
            <Soldier
              x={354 + i * 8}
              y={136 + i * 8}
              s={0.26 + i * 0.05}
              banner={i === 1}
              cloth={INK.sumi}
              armour={INK.beniDeep}
            />
          </>
        )}
      </For>
      {/* Hinoki, under the trees it is named for. */}
      <For each={[136, 150, 166, 182, 198, 214, 228]}>
        {(x, i) => (
          <Cedar x={x} y={206 - (i() % 2) * 4} h={38 + ((i() * 5) % 3) * 9} />
        )}
      </For>
      <Minka x={152} y={218} s={0.58} />
      <Minka x={196} y={226} s={0.72} />
      <Minka x={228} y={214} s={0.46} flip />
      {/* The bridge between them. */}
      <path
        class="k"
        fill={INK.cha}
        d="M226 214C250 198 292 198 318 214L318 218C292 203 250 203 226 218z"
      />
      <path
        class="kl"
        d="M226 208C250 192 292 192 318 208M232 205v10M246 198.5v9M262 195.5v8.5M282 195.5v8.5M298 198.5v9M312 205v10"
      />
      <path
        class="kl"
        stroke-width="1.6"
        d="M246 208v14M262 205.5v18M282 205.5v19M298 208v15"
      />
      {/* And the Crow's own village across the water. */}
      <Pine x={458} y={212} s={0.9} />
      <path
        class="k"
        fill={INK.wara}
        d="M330 222v-13l3-3 3 3 3-3 3 3 3-3 3 3 3-3 3 3 3-3 3 3 3-3 3 3 3-3 3 3v13z"
      />
      <path
        class="kt"
        d="M336 209v13M342 209v13M348 209v13M354 209v13M360 209v13M366 209v13M372 209v13"
      />
      {/* Its watchtower. */}
      <path
        class="kl"
        stroke-width="1.4"
        d="M384 224 388 190M404 224 400 190M385 212 403 200M403 212 385 200"
      />
      <path class="k" fill={INK.wara} d="M384 190h20v-8h-20z" />
      <path class="k" fill={INK.waraDeep} d="M380 182 394 172 408 182z" />
      <Banner x={338} y={208} s={0.9} cloth={INK.ai} mark={INK.kiPale} />
      <Minka x={432} y={228} s={0.74} />
      <Minka x={468} y={220} s={0.52} flip />
      <Reaper x={356} y={246} s={0.6} />
      <Reaper x={382} y={252} s={0.66} flip robe={INK.midori} />
      {/* The gate, near enough to touch. */}
      <g transform="translate(-16 0)">
        <path
          class="k2"
          fill={INK.beni}
          d="M30 276 37 98H52L51 276zM106 276 105 98H120L127 276z"
        />
        <path
          fill="none"
          stroke={INK.beniDeep}
          stroke-width="2.4"
          d="M47 104 46.5 268M116 104 121.5 268"
        />
        <path class="k2" fill={INK.beni} d="M14 122H143V135H14z" />
        <path
          class="k"
          fill={INK.beniDeep}
          d="M22 124h8v9h-8zM127 124h8v9h-8z"
        />
        <path class="k2" fill={INK.beni} d="M70 98H87V122H70z" />
        <path class="k" fill={INK.sumi} d="M72.5 101h12v18h-12z" />
        <path
          class="k2"
          fill={INK.beni}
          d="M8 88C52 92 106 92 150 88L149 100C106 103 52 103 9 100z"
        />
        <path
          class="k2"
          fill={INK.sumi}
          d="M-8 66C40 77 118 77 166 66L161 85C112 91 46 91-3 85z"
        />
        <path
          fill="none"
          stroke="#55707a"
          stroke-width="1.4"
          d="M-5 69.5C42 80 116 80 163 69.5"
        />
        <path
          class="k"
          fill={INK.sumi}
          d="M26 262h30v14H26zM102 262h30v14h-30z"
        />
        {/* The rope that marks the ground as sworn on. */}
        <path
          fill="none"
          stroke={INK.key}
          stroke-width="6.4"
          stroke-linecap="round"
          d="M38 152C58 164 98 164 118 152"
        />
        <path
          fill="none"
          stroke={INK.wara}
          stroke-width="4.6"
          stroke-linecap="round"
          d="M38 152C58 164 98 164 118 152"
        />
        <path
          class="kt"
          d="M44 153l3 5M52 157l2.5 5M61 159.5l1.5 5M70 160.5l.5 5M79 161l-.5 5M88 160l-1.5 5M97 158l-2.5 5M106 155l-3 5M113 152l-3 4"
        />
        <path
          class="k"
          fill={INK.wara}
          d="M48 160l-2.5 13h6l-1.5-13zM78 164l-2.5 13h6l-1.5-13zM108 158l-2.5 13h6l-1.5-13z"
        />
        <For each={[INK.key, INK.gofun]}>
          {(ink, i) => (
            <path
              fill="none"
              stroke={ink}
              stroke-width={i() ? 2 : 3.4}
              stroke-linejoin="round"
              stroke-linecap="round"
              d="M62 164l-2.5 4.5h3.5l-3 5h3.5l-3 5.5M93 163l-2.5 4.5h3.5l-3 5h3.5l-3 5.5"
            />
          )}
        </For>
      </g>
    </g>
  );
}

/** An ear of rice bowed by its own weight, its foot on the bottom edge. */
function Ear(props: {x: number; h: number; lean: number}): JSX.Element {
  const top = {x: props.x + props.lean * 0.3, y: H - props.h};
  const bend = {x: top.x + props.lean * 0.9, y: top.y - 18};
  const tip = {x: top.x + props.lean * 1.8, y: top.y + 40};
  const grains = Array.from({length: 17}, (_, i) => {
    const t = 0.1 + i * 0.056;
    const u = 1 - t;
    const x = u * u * top.x + 2 * u * t * bend.x + t * t * tip.x;
    const y = u * u * top.y + 2 * u * t * bend.y + t * t * tip.y;
    const dx = 2 * u * (bend.x - top.x) + 2 * t * (tip.x - bend.x);
    const dy = 2 * u * (bend.y - top.y) + 2 * t * (tip.y - bend.y);
    const side = i % 2 ? 1 : -1;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    return {
      x: x + (-dy / len) * side * 3.6,
      y: y + (dx / len) * side * 3.6,
      turn: (Math.atan2(dy, dx) * 180) / Math.PI + side * 36,
    };
  });
  const sign = props.lean < 0 ? -1 : 1;
  const {x, h} = props;
  const stalk = `M${x} ${H}Q${x} ${H - h * 0.6} ${top.x} ${top.y}Q${bend.x} ${bend.y} ${tip.x} ${tip.y}`;
  return (
    <g>
      <path
        class="k"
        fill={INK.midori}
        d={`M${x} ${H}C${x - sign * 8} ${H - h * 0.5} ${x - sign * 28} ${H - h * 0.82} ${x - sign * 58} ${H - h * 0.74}C${x - sign * 30} ${H - h * 0.62} ${x - sign * 10} ${H - h * 0.36} ${x + sign * 5} ${H}z`}
      />
      <path
        class="k"
        fill="#7da06a"
        d={`M${x} ${H}C${x + sign * 4} ${H - h * 0.3} ${x + sign * 16} ${H - h * 0.5} ${x + sign * 36} ${H - h * 0.46}C${x + sign * 18} ${H - h * 0.38} ${x + sign * 8} ${H - h * 0.2} ${x + sign * 5} ${H}z`}
      />
      <path
        d={stalk}
        fill="none"
        stroke={INK.key}
        stroke-width="3.8"
        stroke-linecap="round"
      />
      <path
        d={stalk}
        fill="none"
        stroke="#a3a54a"
        stroke-width="2.4"
        stroke-linecap="round"
      />
      <For each={grains}>
        {g => (
          <ellipse
            cx={g.x.toFixed(1)}
            cy={g.y.toFixed(1)}
            rx="5.4"
            ry="2.6"
            fill={INK.kome}
            stroke={INK.key}
            stroke-width="0.9"
            transform={`rotate(${g.turn.toFixed(0)} ${g.x.toFixed(1)} ${g.y.toFixed(1)})`}
          />
        )}
      </For>
    </g>
  );
}

/** A red dragonfly, as the end of summer sends them. */
function Dragonfly(props: {
  x: number;
  y: number;
  turn: number;
  s: number;
}): JSX.Element {
  return (
    <g
      transform={`translate(${props.x} ${props.y}) rotate(${props.turn}) scale(${props.s})`}
    >
      <path
        fill={INK.gofun}
        stroke={INK.key}
        stroke-width="0.5"
        opacity="0.9"
        d="M0 0Q-3-9-10-10Q-7-4 0 0zM2 0Q3-9 9-11Q8-4 2 0zM0 1Q-4 8-10 8Q-6 3 0 1zM2 1Q4 8 9 9Q7 3 2 1z"
      />
      <path
        fill="none"
        stroke={INK.beni}
        stroke-width="1.8"
        stroke-linecap="round"
        d="M-9 .500H5"
      />
      <circle cx="6" cy=".5" r="1.6" fill={INK.beniDeep} />
    </g>
  );
}

/** Chapter 5: Kurose's rice ripe under a low sun, the harvest coming in,
 * smoke from the camp in the hills, and a crow minding the field. */
export function Harvest(): JSX.Element {
  const far = ridge(0, W, 132, 18, 29, {span: 120});
  const near = ridge(0, W, 150, 7, 53, {span: 80});
  /** The rails of drying sheaves, going back across the field. */
  const racks = [0, 1, 2, 3, 4, 5, 6].map(i => {
    const t = i / 6;
    return {x: 150 + t * 150, y: 184 - t * 16, s: 0.84 - t * 0.4};
  });
  return (
    <g>
      <defs>
        <Fade
          id="uk-harvest-sky"
          y0={0}
          y1={158}
          stops={[
            [0, '#143b6c'],
            [0.18, '#4f83a8'],
            [0.42, '#cfdcc4'],
            [0.66, '#f3dc97'],
            [0.86, '#f0a85a'],
            [1, '#e2713b'],
          ]}
        />
        <Fade
          id="uk-harvest-far"
          y0={110}
          y1={160}
          stops={[
            [0, '#16335f'],
            [1, '#56789a'],
          ]}
        />
        <Fade
          id="uk-harvest-field"
          y0={152}
          y1={H}
          stops={[
            [0, '#efce62'],
            [0.5, '#dfae42'],
            [1, '#b9812a'],
          ]}
        />
      </defs>
      <rect width={W} height="160" fill="url(#uk-harvest-sky)" />
      <circle cx="176" cy="122" r="52" fill="#d2452a" />
      <Band x={90} y={104} w={190} h={6} fill="#f3dc97" opacity={0.85} />
      <Band x={176} y={128} w={170} h={5} fill="#f6c377" opacity={0.8} />
      <Band x={-20} y={64} w={170} h={5} fill="#f6efd8" opacity={0.75} />
      <Band x={300} y={46} w={200} h={6} fill="#f6efd8" opacity={0.7} />
      <Geese x={392} y={74} count={9} s={0.8} />
      {/* The band's fire, over the mountain. */}
      <path
        fill="none"
        stroke="#5d6470"
        stroke-width="1.8"
        stroke-linecap="round"
        opacity="0.75"
        d="M344 126C340 112 349 102 345 90C342 80 348 72 347 60C346.5 54 348 50 350 46"
      />
      <path
        d={land(far, 170)}
        fill="url(#uk-harvest-far)"
        stroke={INK.key}
        stroke-width="0.9"
      />
      <path
        d={land(near, 170)}
        fill={INK.matsu}
        stroke={INK.key}
        stroke-width="0.9"
      />
      <path d={dabs(near, 4, {every: 5, size: 4.4})} fill={INK.matsuDeep} />
      <rect y="153" width={W} height="118" fill="url(#uk-harvest-field)" />
      {/* Standing rice, and the rows already cut. */}
      <path
        fill="none"
        stroke="#9a6a1f"
        stroke-width="0.8"
        d="M0 164C120 158 300 158 480 166M0 182C140 172 320 174 480 186M0 206C150 194 330 196 480 214"
      />
      <path
        d={ticks(0, W, 156, 204, 260, 71, 3.4, 0.5)}
        fill="none"
        stroke="#a87a26"
        stroke-width="0.8"
        stroke-linecap="round"
      />
      <path
        d={ticks(160, W, 206, 268, 120, 72, 4.6, 0.5)}
        fill="none"
        stroke="#8c611c"
        stroke-width="1"
        stroke-linecap="round"
      />
      <Minka x={440} y={186} s={0.66} />
      <Minka x={474} y={194} s={0.5} flip />
      <Pine x={412} y={182} s={0.56} />
      <For each={racks.slice().reverse()}>
        {r => <Rack x={r.x} y={r.y} s={r.s} sheaf="#f6e7a8" />}
      </For>
      <Granary x={376} y={226} s={1.24} />
      {/* Rice in straw bales, stacked for the count. */}
      <For
        each={[
          [300, 226],
          [322, 226],
          [311, 214],
          [432, 232],
          [454, 232],
          [443, 220],
        ]}
      >
        {([x, y]) => (
          <g transform={`translate(${x} ${y})`}>
            <rect
              class="k"
              x="-11"
              y="-6"
              width="22"
              height="12"
              rx="5.4"
              fill={INK.wara}
            />
            <path class="kt" d="M-5-6v12M0-6v12M5-6v12" />
            <ellipse
              class="k"
              cx="-11"
              cy="0"
              rx="2.4"
              ry="5.4"
              fill={INK.kiPale}
            />
          </g>
        )}
      </For>
      <Reaper x={238} y={212} s={0.86} />
      <Reaper x={276} y={200} s={0.7} flip robe={INK.midori} />
      <Traveller x={212} y={190} s={0.62} robe={INK.beniDeep} pole />
      <Reaper x={196} y={236} s={1} flip robe={INK.cha} />
      {/* The scarecrow, and who keeps it company. */}
      <path class="kl" stroke-width="2.6" d="M112 252V132M76 156h74" />
      <path
        class="k"
        fill={INK.ai}
        d="M78 152h70l-4 9-8-2.5 1 26-9-4-5 28-12-4-10 4-5-28-9 4 1-26-8 2.5z"
      />
      <path
        fill="none"
        stroke={INK.gofun}
        stroke-width="0.9"
        opacity="0.8"
        d="M98 160l6 6-6 6 6 6-6 6M112 160l6 6-6 6 6 6-6 6 6 6M126 160l6 6-6 6 6 6-6 6"
      />
      <path
        class="k"
        fill={INK.wara}
        d="M94 133 112 117l18 16C124 135 100 135 94 133z"
      />
      <path class="kt" d="M112 117l-8 17M112 117l8 17M112 117v18" />
      <path class="k" fill={INK.hada} d="M106 135h12v10h-12z" />
      <path class="kl" d="M108.5 139h2.5M113 139h2.5M110 142.5h4" />
      <Crow x={143} y={151} s={0.62} flip />
      <Dragonfly x={266} y={96} turn={-18} s={0.8} />
      <Dragonfly x={318} y={124} turn={14} s={0.66} />
      <Dragonfly x={56} y={112} turn={160} s={0.8} />
      <For
        each={[
          [12, 132, 32],
          [50, 78, 30],
          [436, 116, -34],
          [470, 76, -30],
        ]}
      >
        {([x, h, lean]) => <Ear x={x!} h={h!} lean={lean!} />}
      </For>
    </g>
  );
}
