/**
 * The minimap: the whole map from above (minimapPaint.ts), with the camera's
 * outline over it. A click or a drag takes the camera there. It also takes
 * orders as the map does: the right button, or any click while an order is
 * armed.
 */
import {For, onCleanup, onMount, Show, type JSX} from 'solid-js';
import type {SabReader} from '../protocol/sabLayout';
import type {MatchView, ViewWorld} from '../render/viewApi';
import type {Owner} from '../sim/ids/types';
import {playMin} from '../sim/map';
import {Glyph, type GlyphName} from './icons';
import {
  HEAT_STEPS,
  minimapSide,
  paintMinimap,
  RESOURCES,
  tileAt,
  type MinimapOverlay,
} from './minimapPaint';
import {floatHud} from './screen';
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
  const map = (): MinimapSource['world']['map'] => props.source.world.map;
  const origin = (): number => playMin(map());

  onMount(() => {
    const context = canvas.getContext('2d')!;
    const side = minimapSide(map());
    const picture = context.createImageData(side, side);
    let paintedAt = -Infinity;
    let corners = '';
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
          clearUnknown: floatHud,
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
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    onCleanup(() => cancelAnimationFrame(frame));
  });

  const pointed = (e: PointerEvent): {x: number; y: number} => {
    const rect = canvas.getBoundingClientRect();
    return tileAt(
      map(),
      (e.clientX - rect.left) / rect.width,
      (e.clientY - rect.top) / rect.height,
    );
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
                ? 'Click or drag to move the camera. Right-click sends the selected people there, as does a click while an order waits.'
                : 'Click or drag to move the camera.',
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
        </div>
        <div class="minimap panel">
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
              e.currentTarget.setPointerCapture(e.pointerId);
              go(e);
            }}
            onPointerMove={e => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) go(e);
            }}
          />
          <svg viewBox={`0 0 ${map().play} ${map().play}`} aria-hidden="true">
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
