import {PUBLISH_INTERVAL_MS, SAB_BYTES} from '../protocol/sabLayout';
import {SabReader, SabWriter} from '../protocol/sabLayout';
import {loadGameArt} from '../render/art/gameArt';
import {FrameMeter} from '../render/frameMeter';
import {FramePacer} from '../render/framePacer';
import {readyGroundTextures} from '../render/groundTexture';
import {createMatchView, type WorldView} from '../render/matchView';
import {menuVillage, VILLAGE_TICK} from '../render/menuVillage';
import {startMark} from '../render/startMark';
import {setFrameReading} from '../ui/store';
import {printAsked, wantsPrint} from './printSwitch';
import {WorkerSimHost} from './simHost';

/**
 * What a match needs that can be had before the player presses Start, got
 * ready while the menu is up: a sim worker that has loaded its code, and a
 * renderer that has drawn a match already.
 *
 * Shader programs belong to the WebGL context they were compiled in, so a
 * throwaway context would teach the match nothing. Instead the menu draws a
 * rehearsal: a village of its own (render/menuVillage.ts), in a view made
 * exactly as the match's is, on a canvas under the menu. Once it is all there
 * it is shown, and is the menu's backdrop. The match then takes that canvas
 * and that renderer, and its own view finds the programs compiled, the art's pictures on the chip
 * and the shadow map made. Once the match has drawn its first frame the
 * rehearsal is taken apart, sparing what the match draws with too.
 *
 * Each step waits for the page to be idle and visible, so the menu keeps
 * answering at once. A Start pressed early takes what is ready and the rest
 * is left to the match, which shares anything already under way rather than
 * doing it again.
 */

/** How often the village is drawn. A menu left open has nothing to gain from
 * more, and a battery to lose. */
const VILLAGE_FPS = 30;
/** And while its camera follows the mouse, which shows every step. */
const LEANING_FPS = 60;
/** How long the camera takes to come most of the way to the mouse, in
 * seconds. */
const LEAN_EASE = 0.35;

/** About how much goes up to the chip in one step of the warm-up. */
const STEP_BYTES = 8 * 1024 * 1024;

/** A texture's pixels, in bytes, near enough. */
function sizeOf(texture: {image: unknown}): number {
  const image = texture.image as {
    data?: ArrayBufferView;
    width?: number;
    height?: number;
  } | null;
  return (
    image?.data?.byteLength ?? (image?.width ?? 0) * (image?.height ?? 0) * 4
  );
}

/** The canvas and renderer a match may take, and the view that warmed them. */
export interface Stage {
  readonly canvas: HTMLCanvasElement;
  /** The rehearsal's renderer, for the match's view. */
  readonly renderer: WorldView['renderer'];
  /** Settles once the rehearsal's own compiles are done: before that it
   * cannot be taken apart. */
  readonly ready: Promise<void>;
  /** Done with the rehearsal: released to `next`, the view made on its
   * renderer, or, with none, disposed of with its renderer. Once only. */
  retire(next?: WorldView): void;
}

interface Warming {
  cancelled: boolean;
  host: WorkerSimHost | null;
  canvas: HTMLCanvasElement | null;
  rehearsal: WorldView | null;
  /** Stops drawing the village. */
  still: AbortController;
}

let warming: Warming | null = null;

/** The page's small sign that the village is on its way (index.html). */
function awaited(on: boolean): void {
  const sign = document.getElementById('village-wait');
  if (sign) sign.hidden = !on;
}

/** Wait until the page is shown and has a moment to spare. */
async function calm(): Promise<void> {
  while (document.hidden) {
    await new Promise(resolve =>
      document.addEventListener('visibilitychange', resolve, {once: true}),
    );
  }
  await new Promise<void>(resolve => {
    // Safari has no idle callback: a short wait spaces the steps out instead.
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(() => resolve(), {timeout: 1000});
    } else setTimeout(resolve, 50);
  });
}

/**
 * Wait until the graphics chip has done what it was given. Uploads queue up
 * behind the call that makes them, and a queue left behind would stall the
 * match's first calls if Start came in the middle of it: so each step waits
 * for the one before to be done, and no more than one is ever waiting.
 */
async function drained(gl: WebGL2RenderingContext): Promise<void> {
  const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!sync) return;
  gl.flush();
  while (
    !gl.isContextLost() &&
    gl.getSyncParameter(sync, gl.SYNC_STATUS) !== gl.SIGNALED
  ) {
    await new Promise(resolve => setTimeout(resolve, 8));
  }
  gl.deleteSync(sync);
}

/**
 * Start getting a match ready, a step at a time. The menu calls this; it
 * does nothing while a warm-up is under way or done and not yet taken.
 */
export function warmUp(): void {
  if (warming) return;
  const w: Warming = {
    cancelled: false,
    host: null,
    canvas: null,
    rehearsal: null,
    still: new AbortController(),
  };
  warming = w;
  awaited(true);
  void rehearse(w).catch((error: unknown) => {
    // Nothing is lost: the match makes what it is not handed.
    console.warn('[warm] the rehearsal failed:', error);
    if (warming === w) coolDown();
  });
}

async function rehearse(w: Warming): Promise<void> {
  await calm();
  if (w.cancelled) return;
  // Painted beside the page, by workers of their own, while the rest comes.
  const ground = readyGroundTextures();
  // The match's own worker, its code loaded and waiting for a world.
  w.host = new WorkerSimHost('sim');
  await calm();
  if (w.cancelled) return;
  // The view takes the art in as soon as it is there, so have it first.
  const [art] = await Promise.all([loadGameArt(), ground]);
  await calm();
  if (w.cancelled) return;
  const village = menuVillage();
  const buffer = new ArrayBuffer(SAB_BYTES);
  const people = new SabWriter(buffer);
  const rows = village.step(0);
  people.publish(rows, village.tick);
  // The first part of the art is cut to this village (artSplit.ts). Should it
  // have gained a design since the art was made, all of it is waited for.
  if (!art.covers(village.world, rows)) await art.complete;
  if (w.cancelled) return;
  // Laid out, so that it has the window's size, but not seen yet.
  const canvas = document.createElement('canvas');
  canvas.className = 'rehearsal';
  w.canvas = canvas;
  document.getElementById('canvas')!.before(canvas);
  canvas.addEventListener('webglcontextlost', () => {
    // A rehearsal is not worth nursing through a loss: start over.
    if (warming !== w) return;
    coolDown();
    setTimeout(warmUp, 1000);
  });
  startMark('warm-start', true);
  // The menu reads the saved look from its own data-look, which follows
  // Settings; the root's is for an address that asks for the print, and
  // the address may have stopped asking since the last village.
  const print = wantsPrint();
  if (printAsked()) document.documentElement.dataset['look'] = 'print';
  else delete document.documentElement.dataset['look'];
  w.rehearsal = createMatchView({
    canvas,
    world: village.world,
    art,
    units: new SabReader(buffer),
    viewer: 0,
    backdrop: village.eye,
    unhurried: village.unhurried,
    // An experiment: ?look=print draws the menu as a woodblock print.
    look: print ? 'print' : undefined,
  });
  w.rehearsal.watch(0, false);
  w.rehearsal.setYear(VILLAGE_TICK);
  startMark('warm-view', true);
  const gl = w.rehearsal.renderer.getContext() as WebGL2RenderingContext;
  // The art's programs, compiled side by side where the driver can.
  await w.rehearsal.ready;
  startMark('warm-art', true);
  await calm();
  if (w.cancelled) return;
  // And the rest of the scene's: the ground and the grass.
  await w.rehearsal.compile();
  await drained(gl);
  startMark('warm-compiled', true);
  // The pictures up to the chip, a step's worth at a time: the atlas is
  // large and goes alone, the rest are small and many.
  let given = 0;
  for (const texture of w.rehearsal.holds().textures) {
    if (given === 0) {
      await calm();
      if (w.cancelled) return;
    }
    // The atlas may have been put in another's place meanwhile.
    const large = sizeOf(texture) >= STEP_BYTES;
    if (large && !w.rehearsal.holds().textures.has(texture)) continue;
    w.rehearsal.renderer.initTexture(texture);
    given += sizeOf(texture);
    if (given < STEP_BYTES) continue;
    await drained(gl);
    given = 0;
  }
  await drained(gl);
  startMark('warm-uploaded', true);
  await calm();
  if (w.cancelled) return;
  // What is left: the shadow pass's programs and the shapes' buffers.
  w.rehearsal.frame(performance.now());
  await drained(gl);
  startMark('warm-done', true, {
    programs: w.rehearsal.renderer.info.programs?.length ?? 0,
  });
  if (w.cancelled) return;
  awaited(false);
  const view = w.rehearsal;
  const redraw = show(w, view, canvas, dt => {
    people.publish(village.step(dt), village.tick);
    view.carrying(village.cargo());
    // A load has left a pile or joined one.
    if (village.restocked()) {
      view.update({tiles: [], allTiles: false, buildings: true});
    }
  });
  // Drawn again when its textures come whole, which a still village (reduced
  // motion) would else never show.
  await art.sharpen(w.rehearsal.renderer);
  redraw();
  // What the village does not show comes after it: handed to the chip now,
  // so that a match finds it there.
  await art.complete;
  for (const texture of art.laterTextures()) {
    await calm();
    if (w.cancelled) return;
    w.rehearsal.renderer.initTexture(texture);
    await drained(gl);
  }
}

/** Show the village and keep it going, until the match takes it. */
function show(
  w: Warming,
  view: WorldView,
  canvas: HTMLCanvasElement,
  walk: (dt: number) => void,
): () => void {
  const {signal} = w.still;
  canvas.classList.add('lit');
  const calmly = matchMedia('(prefers-reduced-motion: reduce)');
  const pacer = new FramePacer(VILLAGE_FPS, LEANING_FPS);
  // The start screen's frame counter reads the village; it is not the
  // match's once the village stops.
  const meter = new FrameMeter();
  signal.addEventListener('abort', () => setFrameReading(null));
  let walked = performance.now();
  let leaned = walked;
  let drawn = false;
  /** Where the mouse is, from the middle of the window, and how far the
   * camera has followed it. */
  const mouse = {x: 0, y: 0};
  const lean = {x: 0, y: 0};
  const loop = (now: number): void => {
    if (signal.aborted) return;
    requestAnimationFrame(loop);
    const leaning =
      Math.abs(mouse.x - lean.x) + Math.abs(mouse.y - lean.y) > 0.002;
    if ((drawn && calmly.matches) || !pacer.due(now, leaning)) return;
    if (leaning && !calmly.matches) {
      const dt = Math.min(0.1, (now - leaned) / 1000);
      const share = 1 - Math.exp(-dt / LEAN_EASE);
      lean.x += (mouse.x - lean.x) * share;
      lean.y += (mouse.y - lean.y) * share;
      view.lean(lean.x, lean.y);
    }
    leaned = now;
    // On a steady beat, as the game's sim publishes: each walk is as long
    // as the people layer takes it to be. Far behind (a hidden page), it
    // goes on from now.
    if (now - walked > 5 * PUBLISH_INTERVAL_MS)
      walked = now - PUBLISH_INTERVAL_MS;
    while (now - walked >= PUBLISH_INTERVAL_MS) {
      walk(PUBLISH_INTERVAL_MS / 1000);
      walked += PUBLISH_INTERVAL_MS;
    }
    if (view.frame(now)) {
      drawn = true;
      const reading = meter.drawn(now);
      if (reading) setFrameReading(reading);
    }
  };
  requestAnimationFrame(loop);
  window.addEventListener(
    'pointermove',
    e => {
      // A finger on the menu is pressing something, not looking round.
      if (e.pointerType !== 'mouse') return;
      mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.y = 1 - (e.clientY / window.innerHeight) * 2;
    },
    {signal, passive: true},
  );
  window.addEventListener(
    'resize',
    () => {
      view.resize();
      drawn = false;
    },
    {signal},
  );
  return () => {
    drawn = false;
  };
}

/**
 * What is ready for a match of `kind`, taken: the caller owns it. The
 * warm-up stops there; the menu starts another when it is next shown.
 */
export function takeWarm(kind: 'sim' | 'net'): {
  host: WorkerSimHost | null;
  stage: Stage | null;
} {
  const w = warming;
  warming = null;
  awaited(false);
  if (!w) return {host: null, stage: null};
  w.cancelled = true;
  w.still.abort();
  const host = kind === 'sim' ? w.host : null;
  if (kind !== 'sim') w.host?.dispose();
  const {canvas, rehearsal} = w;
  if (!canvas || !rehearsal) {
    canvas?.remove();
    return {host, stage: null};
  }
  // In the place of the page's canvas, as it.
  const page = document.getElementById('canvas')!;
  canvas.className = '';
  canvas.id = 'canvas';
  page.replaceWith(canvas);
  let done = false;
  return {
    host,
    stage: {
      canvas,
      renderer: rehearsal.renderer,
      ready: rehearsal.ready,
      retire(next) {
        if (done) return;
        done = true;
        if (next) rehearsal.release(next);
        else rehearsal.dispose();
      },
    },
  };
}

/** Let all of it go: the page is going somewhere no match is drawn (the
 * editor, the replay shelf), which wants the graphics chip to itself. */
export function coolDown(): void {
  const w = warming;
  warming = null;
  awaited(false);
  // No village, no print behind the menu: also when a match took the
  // village and left the mark.
  delete document.documentElement.dataset['look'];
  if (!w) return;
  w.cancelled = true;
  w.still.abort();
  w.host?.dispose();
  w.rehearsal?.dispose();
  w.canvas?.remove();
}

if (import.meta.env.DEV) {
  // For tools/perf/startup.mjs: the programs compiled ahead so far.
  Object.assign(window, {
    __serfWarm: {
      programs: () => warming?.rehearsal?.renderer.info.programs?.length ?? 0,
    },
  });
}
