/**
 * The living picture at the head of a building's or a unit's page, drawn by
 * the game's own view (render/matchView.ts) as the menu's village is, so
 * that it looks as the game does.
 *
 * One canvas for the guide's whole life, moved into whichever page shows a
 * picture: a context is costly to stand up and browsers cap how many a page
 * may hold. Each page's view takes the last one's renderer and what it had
 * already compiled and uploaded (`WorldView.release`), so turning a page
 * costs a made-up place and a frame, not the shaders again.
 */
import {SAB_BYTES, SabReader, SabWriter} from '../../protocol/sabLayout.ts';
import {loadWholeArt} from '../../render/art/gameArt.ts';
import {createMatchView, type WorldView} from '../../render/matchView.ts';
import {VILLAGE_TICK} from '../../render/menuVillage.ts';
import {stepTown, TOWN_TICK, townCargo, UNHURRIED} from '../../render/town.ts';
import {sceneOf, type Scene, type Subject} from './scene.ts';

/** The town walks every twentieth of a second, as the menu's does. */
const WALK_MS = 50;
/** Seconds the camera takes to follow the mouse most of the way. */
const LEAN_EASE = 0.25;

interface Showing {
  scene: Scene;
  view: WorldView;
  writer: SabWriter;
}

export class Diorama {
  readonly canvas = document.createElement('canvas');
  #showing: Showing | null = null;
  /** Rises with every page turn, so a picture still loading for a page that
   * has been left is dropped. */
  #turn = 0;
  #frame = 0;
  #visible = false;
  /** The context is away (the view stops drawing and rebuilds on return). */
  #lost = false;
  /** The art's pictures did not come: only loading the page again mends
   * that, so no later picture is tried. */
  #broken = false;
  #mouse = {x: 0, y: 0};
  #lean = {x: 0, y: 0};
  #calm = matchMedia('(prefers-reduced-motion: reduce)');
  #observer = new IntersectionObserver(([entry]) => {
    this.#visible = entry?.isIntersecting ?? false;
    if (this.#visible) this.#run();
  });
  #sized = new ResizeObserver(() => {
    // Away, the context is drawn again when it comes back (onContextLoss).
    if (this.#lost) return;
    this.#showing?.view.resize();
    this.#draw(performance.now(), true);
  });

  constructor() {
    this.canvas.className = 'diorama-canvas';
    this.canvas.addEventListener('pointermove', e => {
      const r = this.canvas.getBoundingClientRect();
      this.#mouse.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      this.#mouse.y = 1 - ((e.clientY - r.top) / r.height) * 2;
      this.#run();
    });
    this.canvas.addEventListener('pointerleave', () => {
      this.#mouse = {x: 0, y: 0};
      this.#run();
    });
    this.#observer.observe(this.canvas);
    this.#sized.observe(this.canvas);
  }

  /** Put the picture of `subject` in `slot`; marks the slot `lit` once it is
   * drawn, or `bare` if it cannot be. */
  async show(slot: HTMLElement, subject: Subject): Promise<void> {
    const turn = ++this.#turn;
    const scene = sceneOf(subject);
    if (!scene || this.#broken) {
      slot.dataset['state'] = 'bare';
      return;
    }
    slot.append(this.canvas);
    let art;
    try {
      art = await loadWholeArt();
    } catch {
      // No art to draw with: the page reads as well without its picture.
      if (turn === this.#turn) slot.dataset['state'] = 'bare';
      return;
    }
    if (turn !== this.#turn) return;
    const buffer = new ArrayBuffer(SAB_BYTES);
    const writer = new SabWriter(buffer);
    writer.publish(stepTown(scene.town, 0), TOWN_TICK);
    const last = this.#showing;
    const view = createMatchView(
      {
        canvas: this.canvas,
        world: scene.town,
        art,
        units: new SabReader(buffer),
        viewer: 0,
        backdrop: scene.eye,
        unhurried: UNHURRIED,
        // Away, it stops drawing; back, it has rebuilt, and is drawn again.
        onContextLoss: lost => {
          this.#lost = lost;
          if (lost) return;
          this.#draw(performance.now(), true);
          this.#run();
        },
        // In the page's look, which is the game's (docsScreen.tsx).
        ...(slot.closest<HTMLElement>('[data-look]')?.dataset['look'] ===
          'print' && {look: 'print' as const}),
      },
      last?.view.renderer,
    );
    last?.view.release(view);
    this.#showing = {scene, view, writer};
    view.watch(0, false);
    view.setYear(VILLAGE_TICK);
    view.resize();
    this.#lean = {...this.#mouse};
    try {
      await view.ready;
    } catch (error) {
      // The page was left while this view was coming: the canvas, and the
      // view if it was handed on, are the newer page's now, and that page
      // finds out for itself whether the art will draw. The view is not
      // disposed here: that would lose the context of the canvas they share.
      if (turn !== this.#turn) return;
      console.warn('The guide’s pictures cannot be drawn:', error);
      this.#broken = true;
      if (this.#showing?.view === view) {
        view.dispose();
        this.#showing = null;
      }
      this.canvas.remove();
      slot.dataset['state'] = 'bare';
      return;
    }
    if (turn !== this.#turn) return;
    this.#draw(performance.now(), true);
    slot.dataset['state'] = 'lit';
    this.#run();
  }

  /** The page with the picture in `slot` is being left. Nothing to do if
   * the next page has the canvas already. */
  hide(slot: HTMLElement): void {
    if (this.canvas.parentElement !== slot) return;
    this.#turn++;
    this.canvas.remove();
  }

  dispose(): void {
    this.#turn++;
    cancelAnimationFrame(this.#frame);
    this.#observer.disconnect();
    this.#sized.disconnect();
    this.#showing?.view.dispose();
    this.#showing = null;
    this.canvas.remove();
  }

  #walked = 0;
  #last = 0;

  /** Keep drawing while there is somebody to see it move. */
  #run(): void {
    if (this.#frame || !this.#showing || this.#lost) return;
    this.#last = performance.now();
    this.#walked = this.#last;
    const loop = (now: number): void => {
      this.#frame = 0;
      if (
        !this.#showing ||
        !this.canvas.isConnected ||
        !this.#visible ||
        this.#lost
      ) {
        return;
      }
      const leaning = this.#draw(now, false);
      if (this.#calm.matches && !leaning) return;
      this.#frame = requestAnimationFrame(loop);
    };
    this.#frame = requestAnimationFrame(loop);
  }

  /** One frame; whether the camera is still on its way to the mouse. */
  #draw(now: number, still: boolean): boolean {
    const showing = this.#showing;
    if (!showing) return false;
    const {scene, view, writer} = showing;
    const dt = Math.min(0.1, (now - this.#last) / 1000);
    this.#last = now;
    const share = 1 - Math.exp(-dt / LEAN_EASE);
    this.#lean.x += (this.#mouse.x - this.#lean.x) * share;
    this.#lean.y += (this.#mouse.y - this.#lean.y) * share;
    view.lean(this.#lean.x * 0.6, this.#lean.y * 0.4);
    if (!still && !this.#calm.matches) {
      // Far behind (a hidden page), it goes on from now.
      if (now - this.#walked > 5 * WALK_MS) this.#walked = now - WALK_MS;
      while (this.#walked + WALK_MS <= now) {
        this.#walked += WALK_MS;
        writer.publish(stepTown(scene.town, WALK_MS / 1000), TOWN_TICK);
        view.carrying(townCargo(scene.town));
        if (scene.town.changed) {
          scene.town.changed = false;
          view.update({tiles: [], allTiles: false, buildings: true});
        }
      }
    }
    view.frame(now);
    return (
      Math.abs(this.#mouse.x - this.#lean.x) +
        Math.abs(this.#mouse.y - this.#lean.y) >
      0.002
    );
  }
}
