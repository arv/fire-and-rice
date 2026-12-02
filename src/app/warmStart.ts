import {loadGameArt} from '../render/art/gameArt';
import {warmGroundTextures} from '../render/groundTexture';
import {createMatchView, type WorldView} from '../render/matchView';
import {startMark} from '../render/startMark';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import type {GameConfig} from './gameConfig';
import {WorldMirror} from './mirror';
import {WorkerSimHost} from './simHost';

/**
 * What a match needs that can be had before the player presses Start, got
 * ready while the menu is up: a sim worker that has loaded its code, and a
 * renderer that has drawn a match already.
 *
 * Shader programs belong to the WebGL context they were compiled in, so a
 * throwaway context would teach the match nothing. Instead the menu draws a
 * rehearsal: a small world of its own (made by a worker of its own, then let
 * go), in a view made exactly as the match's is, on a canvas kept hidden
 * under the menu. The match then takes that canvas and that renderer, and
 * its own view finds the programs compiled, the art's pictures on the chip
 * and the shadow map made. Once the match has drawn its first frame the
 * rehearsal is taken apart, sparing what the match draws with too.
 *
 * Each step waits for the page to be idle and visible, so the menu keeps
 * answering at once. A Start pressed early takes what is ready and the rest
 * is left to the match, which shares anything already under way rather than
 * doing it again.
 */

/** The rehearsal's world: the smallest map, a seat and a rival, so that it
 * is made quickly and has a little of everything a match draws. */
const REHEARSAL: GameConfig = {
  seed: 1,
  mapSize: 32,
  players: [{kind: PlayerKind.human}, {kind: PlayerKind.ai}],
  myPlayerId: 0,
  adminEnabled: false,
};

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
  /** The worker making the rehearsal's world, while it does. */
  maker: WorkerSimHost | null;
  canvas: HTMLCanvasElement | null;
  rehearsal: WorldView | null;
}

let warming: Warming | null = null;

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
    maker: null,
    canvas: null,
    rehearsal: null,
  };
  warming = w;
  void rehearse(w).catch((error: unknown) => {
    // Nothing is lost: the match makes what it is not handed.
    console.warn('[warm] the rehearsal failed:', error);
    if (warming === w) coolDown();
  });
}

async function rehearse(w: Warming): Promise<void> {
  await calm();
  if (w.cancelled) return;
  warmGroundTextures();
  await calm();
  if (w.cancelled) return;
  // The match's own worker, its code loaded and waiting for a world.
  w.host = new WorkerSimHost('sim');
  await calm();
  if (w.cancelled) return;
  w.maker = new WorkerSimHost('sim');
  startMark('warm-world', true);
  const init = await w.maker.start(REHEARSAL);
  w.maker.dispose();
  w.maker = null;
  if (w.cancelled) return;
  // The view takes the art in as soon as it is there, so have it first.
  await loadGameArt();
  await calm();
  if (w.cancelled) return;
  // Laid out, so that it has the window's size, but never seen.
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
  w.rehearsal = createMatchView({
    canvas,
    world: new WorldMirror(init.map, init.buildings),
    units: init.reader,
    viewer: REHEARSAL.myPlayerId,
    rehearsal: true,
  });
  startMark('warm-view', true);
  const gl = w.rehearsal.renderer.getContext() as WebGL2RenderingContext;
  // The art's programs, compiled side by side where the driver can.
  await w.rehearsal.ready;
  startMark('warm-art', true);
  await calm();
  if (w.cancelled) return;
  // And the rest of the scene's: the ground, the grass, the stand-ins.
  await w.rehearsal.compile();
  await drained(gl);
  startMark('warm-compiled', true);
  // The pictures up to the chip, one to a step: the atlas is large.
  for (const texture of w.rehearsal.holds().textures) {
    await calm();
    if (w.cancelled) return;
    w.rehearsal.renderer.initTexture(texture);
    await drained(gl);
  }
  startMark('warm-uploaded', true);
  await calm();
  if (w.cancelled) return;
  // What is left: the shadow pass's programs and the shapes' buffers. Drawn
  // into a speck, as what it draws is never seen: the match's view sizes
  // the canvas again.
  w.rehearsal.renderer.setSize(1, 1, false);
  w.rehearsal.frame(performance.now());
  await drained(gl);
  startMark('warm-done', true, {
    programs: w.rehearsal.renderer.info.programs?.length ?? 0,
  });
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
  if (!w) return {host: null, stage: null};
  w.cancelled = true;
  w.maker?.dispose();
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
  if (!w) return;
  w.cancelled = true;
  w.maker?.dispose();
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
