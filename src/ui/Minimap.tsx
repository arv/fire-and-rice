/**
 * The minimap: the whole map from above (minimapPaint.ts), with the camera's
 * outline over it. A click or a drag takes the camera there. It also takes
 * orders as the map does: the right button, or any click while an order is
 * armed.
 *
 * It is turned as the camera is at the start (START_HEADING), a diamond with
 * north-east up as in Age of Empires II, and stays so however the camera is
 * turned after: only the outline turns. Beside it a compass needle points
 * where north is in the view, and a press on it turns the camera back to
 * look as it did at the start.
 */
import {For, onCleanup, onMount, Show, type JSX} from 'solid-js';
import type {SabReader} from '../protocol/sabLayout';
import {START_HEADING, type MatchView, type ViewWorld} from '../render/viewApi';
import type {Owner} from '../sim/ids/types';
import {playMin} from '../sim/map';
import {Glyph, type GlyphName} from './icons';
import {
  HEAT_STEPS,
  minimapSide,
  paintMinimap,
  RESOURCES,
  tileAt,
  unturned,
  type MinimapOverlay,
} from './minimapPaint';
import {minimapOverlay, setMinimapOverlay, weather} from './store';
import {Info, TipButton} from './Tooltip';
import {TrafficHeat} from './traffic';

/** The match screen's live handles; the minimap reads them on its own
 * clock. */
export interface MinimapSource {
  world: ViewWorld;
  viewer: Owner;
  /** Polled by the view; the minimap only reads what it holds. */
  units: SabReader;
  fog: MatchView['fog'];
  viewCorners: MatchView['viewCorners'];
  focusOn: MatchView['focusOn'];
  heading: MatchView['heading'];
  faceStart: MatchView['faceStart'];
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

/** The picture and its outline turned to look as the camera does at the
 * start: anticlockwise, so that what the camera looks toward is up. Shrunk
 * so that the diamond's corners touch the square's sides: the box keeps its
 * size, and nothing beside it moves. */
const DIAMOND = {turn: -START_HEADING, scale: Math.SQRT1_2};
const diamondStyle = {
  rotate: `${DIAMOND.turn}rad`,
  scale: `${DIAMOND.scale}`,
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
    about:
      'Show where your carriers have crowded lately. It builds up over a minute of play.',
  },
];

const hex = (colour: number): string =>
  `#${colour.toString(16).padStart(6, '0')}`;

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
                    {step => <i style={{background: hex(step.colour)}} />}
                  </For>
                </span>
                <span>Crowded</span>
              </>
            }
          >
            <For each={RESOURCES}>
              {r => (
                <span>
                  <i style={{background: hex(r.colour)}} />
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

export function Minimap(props: {
  source: MinimapSource;
  /** Whether it takes orders: not in a playback. */
  orders: boolean;
}): JSX.Element {
  let canvas!: HTMLCanvasElement;
  let outline!: SVGPolygonElement;
  let needle!: HTMLSpanElement;
  const map = (): MinimapSource['world']['map'] => props.source.world.map;
  const origin = (): number => playMin(map());

  onMount(() => {
    const context = canvas.getContext('2d')!;
    const side = minimapSide(map());
    const picture = context.createImageData(side, side);
    let paintedAt = -Infinity;
    let corners = '';
    let heading = 0;
    let frame = 0;
    // Kept whether or not it shows, so that turning it on shows the past.
    const traffic = new TrafficHeat(props.source.world.map);
    let shownOverlay: MinimapOverlay['kind'] | null = null;
    const loop = (now: number): void => {
      const {source} = props;
      traffic.add(source.units.latest, source.viewer, source.units.tick);
      const kind = minimapOverlay();
      if (now - paintedAt >= PAINT_MS || kind !== shownOverlay) {
        paintedAt = now;
        shownOverlay = kind;
        paintMinimap(picture.data, {
          map: source.world.map,
          viewer: source.viewer,
          fog: source.fog(),
          buildings: source.world.buildings.values(),
          units: source.units.latest,
          overlay:
            kind === 'traffic'
              ? {kind, heat: traffic.heat}
              : kind === 'resources'
                ? {kind}
                : undefined,
        });
        context.putImageData(picture, 0, 0);
      }
      const next = source
        .viewCorners()
        .map(c => `${c.x - origin()},${c.y - origin()}`)
        .join(' ');
      if (next !== corners) {
        corners = next;
        outline.setAttribute('points', next);
      }
      // North is as far to the left of up as the camera has turned right.
      const turned = source.heading();
      if (turned !== heading) {
        heading = turned;
        needle.style.rotate = `${-turned}rad`;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    onCleanup(() => cancelAnimationFrame(frame));
  });

  const pointed = (e: PointerEvent): {x: number; y: number} => {
    // The box round the diamond, whose middle is the picture's.
    const rect = canvas.getBoundingClientRect();
    const {across, down} = unturned(
      e.clientX - (rect.left + rect.width / 2),
      e.clientY - (rect.top + rect.height / 2),
      canvas.offsetWidth,
      DIAMOND.turn,
      DIAMOND.scale,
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
          <Info
            class="minimap-help"
            tip={{
              title: 'Minimap',
              text: props.orders
                ? 'Click or drag to move the camera. Right-click sends the selected people there, as does a click while an order waits. North-east is up, as the camera looks at the start, however it is turned after.'
                : 'Click or drag to move the camera. North-east is up, as the camera looks at the start, however it is turned after.',
            }}
          >
            ?
          </Info>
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
              text: 'The needle points north in the view. Press it, or N, to turn the camera back to look as it did at the start, as the minimap does. Q and E turn it, as do the wheel with Option (Alt) held and a twist of two fingers.',
            }}
            onClick={() => props.source.faceStart()}
          >
            <span ref={needle} class="needle">
              <Glyph name="compass" />
            </span>
          </TipButton>
        </div>
        <div class="minimap panel">
          <canvas
            ref={canvas}
            style={diamondStyle}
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
              e.currentTarget.setPointerCapture(e.pointerId);
              go(e);
            }}
            onPointerMove={e => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) go(e);
            }}
          />
          <svg
            viewBox={`0 0 ${map().play} ${map().play}`}
            style={diamondStyle}
            aria-hidden="true"
          >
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
