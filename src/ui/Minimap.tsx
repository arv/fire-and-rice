/**
 * The minimap: the whole map from above (minimapPaint.ts), with the camera's
 * outline over it. A click or a drag takes the camera there. It also takes
 * orders as the map does: the right button, or any click while an order is
 * armed.
 *
 * It turns with the camera, so that up on it is always where the camera
 * looks: at the start (START_HEADING) a square turned a twelfth of a turn
 * anticlockwise, with north-north-east up. Ground never seen is left clear,
 * so that the map shows through it. Beside it a compass needle points where
 * north is in the view, and a press on it takes the camera back to look at
 * the headquarters as it did at the start.
 *
 * In the painted scroll's look (viewSettings.ts) the picture is drawn in ink
 * and wash instead (minimapInk.ts), on a canvas with as many pixels as the
 * screen shows of it. Where it lies, how it turns and what a press on it
 * means are the same.
 */
import {For, onCleanup, onMount, Show, type JSX} from 'solid-js';
import {capturePointer, pointerHeld} from '../input/mouseCapture.ts';
import type {SabReader} from '../protocol/sabLayout';
import {START_HEADING, type MatchView, type ViewWorld} from '../render/viewApi';
import type {Owner} from '../sim/ids/types';
import {playMin} from '../sim/map';
import './minimapInk.css';
import {Glyph, type GlyphName} from './icons';
import {INK_HEAT, INK_RESOURCES, InkMinimap} from './minimapInk';
import {
  HEAT_STEPS,
  minimapSide,
  paintMinimap,
  RESOURCES,
  tileAt,
  unturned,
  type MinimapOverlay,
  type MinimapScene,
} from './minimapPaint';
import {minimapOverlay, setMinimapOverlay, weather} from './store';
import {TipButton} from './Tooltip';
import {TrafficHeat} from './traffic';
import {viewSettings} from './viewSettings';

/** The match screen's live handles; the minimap reads them on its own
 * clock. */
export interface MinimapSource {
  world: ViewWorld;
  viewer: Owner;
  /** Polled by the view; the minimap only reads what it holds. */
  units: SabReader;
  fog: MatchView['fog'];
  /** The buildings as the seat knows them, which the fog may leave behind
   * the world's. */
  buildings: MatchView['buildings'];
  viewCorners: MatchView['viewCorners'];
  focusOn: MatchView['focusOn'];
  heading: MatchView['heading'];
  /** The compass: turn back to the start's heading and go home. */
  faceHome(): void;
  /** Whether a plain click is an order just now. */
  orderArmed(): boolean;
  /** An order at a tile, given by the pointer at (px, py). */
  order(
    x: number,
    y: number,
    secondary: boolean,
    px: number,
    py: number,
    queue: boolean,
  ): void;
}

/** How often the picture is painted again. The outline follows every
 * frame. */
const PAINT_MS = 200;

/** The box, and the picture and outline in it, turned to look as the
 * camera does at the start: anticlockwise, so that what the camera looks
 * toward is up. Shrunk so that turned any way its corners stay within the
 * square it was: the room it takes keeps its size, and nothing beside it
 * moves. */
const TURNED = {turn: -START_HEADING, scale: Math.SQRT1_2};
const turnedStyle = {
  rotate: `${TURNED.turn}rad`,
  scale: `${TURNED.scale}`,
};

const OVERLAYS: readonly {
  kind: MinimapOverlay['kind'];
  glyph: GlyphName;
  name: string;
  about: string;
}[] = [
  {
    kind: 'resources',
    glyph: 'resources',
    name: 'Resources',
    about: 'Show trees, rock, iron sand, sulfur and fish on ground you know.',
  },
  {
    kind: 'traffic',
    glyph: 'traffic',
    name: 'Traffic',
    about: 'Show where your carriers crowded over the last minute.',
  },
];

const hex = (colour: number): string =>
  `#${colour.toString(16).padStart(6, '0')}`;

/** Whether the picture is the painted scroll's, in ink on paper. */
const inked = (): boolean => viewSettings().look === 'scroll';

/** What the overlay's colours mean. */
function Legend(): JSX.Element {
  return (
    <Show when={minimapOverlay()}>
      {kind => (
        <div class="map-legend panel">
          <Show
            when={kind() === 'resources'}
            fallback={
              <>
                <span>Few carriers</span>
                <span class="ramp" aria-hidden="true">
                  <For each={HEAT_STEPS}>
                    {(step, at) => (
                      <i
                        style={{
                          background: inked()
                            ? INK_HEAT[at()]
                            : hex(step.colour),
                        }}
                      />
                    )}
                  </For>
                </span>
                <span>Crowded</span>
              </>
            }
          >
            <For each={RESOURCES}>
              {r => (
                <span>
                  <i
                    style={{
                      background: inked()
                        ? INK_RESOURCES[r.node]
                        : hex(r.colour),
                    }}
                  />
                  {r.name}
                </span>
              )}
            </For>
          </Show>
        </div>
      )}
    </Show>
  );
}

export function Minimap(props: {source: MinimapSource}): JSX.Element {
  let canvas!: HTMLCanvasElement;
  let outline!: SVGPolygonElement;
  let halo: SVGPolygonElement | undefined;
  /** The camera's outline as it was last drawn. */
  let corners = '';
  let needle!: HTMLSpanElement;
  let box!: HTMLDivElement;
  /** How far the minimap is turned: as the camera is. */
  let turn = TURNED.turn;
  const map = (): MinimapSource['world']['map'] => props.source.world.map;
  const origin = (): number => playMin(map());

  onMount(() => {
    const context = canvas.getContext('2d')!;
    const side = minimapSide(map());
    const picture = context.createImageData(side, side);
    let paintedAt = -Infinity;
    let heading = 0;
    let frame = 0;
    // Kept whether or not it shows, so that turning it on shows the past.
    const traffic = new TrafficHeat(props.source.world.map);
    let shownOverlay: MinimapOverlay['kind'] | null = null;
    let shownInked = false;
    const ink = new InkMinimap();
    // The picture's side on the page, before the box is turned and shrunk.
    let laidOut = canvas.offsetWidth;
    const resized = new ResizeObserver(() => {
      laidOut = canvas.offsetWidth;
      paintedAt = -Infinity;
    });
    // The same side as the screen shows it, were it not turned and shrunk:
    // the HUD may be drawn smaller than it is laid out (hud.css).
    const shownSide = (): number => {
      const drawn = drawnSide(canvas.getBoundingClientRect().width);
      return drawn > 0 ? drawn / TURNED.scale : laidOut;
    };
    resized.observe(canvas);
    onCleanup(() => resized.disconnect());
    const loop = (now: number): void => {
      const {source} = props;
      traffic.add(source.units.latest, source.viewer, source.units.tick);
      const kind = minimapOverlay();
      const inkedNow = inked();
      if (
        now - paintedAt >= PAINT_MS ||
        kind !== shownOverlay ||
        inkedNow !== shownInked
      ) {
        paintedAt = now;
        shownOverlay = kind;
        shownInked = inkedNow;
        // Ink has a pixel of its own for each of the screen's, so that its
        // lines are fine; the other look two to a tile, enlarged.
        const shown = inkedNow ? shownSide() : laidOut;
        const pixels = inkedNow
          ? Math.max(side, Math.round(shown * devicePixelRatio))
          : side;
        if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
        const scene: MinimapScene = {
          map: source.world.map,
          viewer: source.viewer,
          fog: source.fog(),
          // Gone through more than once by the ink.
          buildings: [...source.buildings().values()],
          units: source.units.latest,
          overlay:
            kind === 'traffic'
              ? {kind, heat: traffic.heat}
              : kind === 'resources'
                ? {kind}
                : undefined,
        };
        if (inkedNow) {
          ink.paint(
            context,
            scene,
            {
              side: pixels,
              tilePx: (shown * TURNED.scale) / source.world.map.play,
            },
            now,
          );
        } else {
          paintMinimap(picture.data, scene);
          context.putImageData(picture, 0, 0);
        }
      }
      const next = source
        .viewCorners()
        .map(c => `${c.x - origin()},${c.y - origin()}`)
        .join(' ');
      if (next !== corners) {
        corners = next;
        outline.setAttribute('points', next);
        halo?.setAttribute('points', next);
      }
      // North is as far to the left of up as the camera has turned right.
      const turned = source.heading();
      if (turned !== heading) {
        heading = turned;
        needle.style.rotate = `${-turned}rad`;
        turn = -turned;
        box.style.rotate = `${turn}rad`;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    onCleanup(() => cancelAnimationFrame(frame));
  });

  /** The turned and shrunk picture's side on the screen, from the width of
   * the box round it: a square turned by `turn` is |cos| + |sin| of its
   * side across. */
  const drawnSide = (boxWidth: number): number =>
    boxWidth / (Math.abs(Math.cos(turn)) + Math.abs(Math.sin(turn)));

  const pointed = (e: PointerEvent): {x: number; y: number} => {
    // The box round the turned square, whose middle is the picture's. The
    // picture is turned and shrunk with the frame it sits in.
    const rect = canvas.getBoundingClientRect();
    const {across, down} = unturned(
      e.clientX - (rect.left + rect.width / 2),
      e.clientY - (rect.top + rect.height / 2),
      // The side as it is drawn, in the pointer's own pixels: the HUD may be
      // drawn smaller than it is laid out (hud.css), so not offsetWidth.
      drawnSide(rect.width),
      turn,
      1,
    );
    return tileAt(map(), across, down);
  };
  const go = (e: PointerEvent): void => {
    const {x, y} = pointed(e);
    props.source.focusOn(x, y);
  };

  return (
    <>
      <Legend />
      <div class="minimap-dock">
        <div class="minimap-tools">
          <div class="overlays" role="group" aria-label="Minimap overlay">
            <For each={OVERLAYS}>
              {o => (
                <TipButton
                  aria-pressed={minimapOverlay() === o.kind}
                  aria-label={o.name}
                  tip={{title: o.name, text: o.about}}
                  onClick={() =>
                    setMinimapOverlay(on => (on === o.kind ? null : o.kind))
                  }
                >
                  <Glyph name={o.glyph} />
                </TipButton>
              )}
            </For>
          </div>
          <TipButton
            class="compass"
            aria-label="Turn back"
            tip={{
              title: 'Turn back',
              shortcut: 'N',
              text: 'The needle points north. Turn back to the starting view, centred on your headquarters.',
            }}
            onClick={() => props.source.faceHome()}
          >
            <span ref={needle} class="needle">
              <Glyph name="compass" />
            </span>
          </TipButton>
        </div>
        <div ref={box} class="minimap panel" style={turnedStyle}>
          <canvas
            ref={canvas}
            width={minimapSide(map())}
            height={minimapSide(map())}
            aria-label="Minimap: click or drag to move the camera"
            onPointerDown={e => {
              const secondary = e.button === 2;
              if (!secondary && e.button !== 0) return;
              if (secondary || props.source.orderArmed()) {
                // Not a camera gesture: no capture, so a drag moves nothing.
                const {x, y} = pointed(e);
                props.source.order(
                  x,
                  y,
                  secondary,
                  e.clientX,
                  e.clientY,
                  e.shiftKey,
                );
                return;
              }
              capturePointer(e.currentTarget, e);
              go(e);
            }}
            onPointerMove={e => {
              if (pointerHeld(e.currentTarget, e)) go(e);
            }}
          />
          <svg viewBox={`0 0 ${map().play} ${map().play}`} aria-hidden="true">
            {/* Paper round the ink of the camera's outline, so that it
                reads over a wash. Only where there is ink. */}
            <Show when={inked()}>
              <polygon
                ref={el => {
                  halo = el;
                  el.setAttribute('points', corners);
                }}
                class="halo"
              />
            </Show>
            <polygon ref={outline} />
            <Show when={weather().typhoon}>
              {storm => (
                <circle
                  class="storm"
                  cx={storm().x + 0.5 - origin()}
                  cy={storm().y + 0.5 - origin()}
                  r={storm().radius}
                />
              )}
            </Show>
          </svg>
        </div>
      </div>
    </>
  );
}
