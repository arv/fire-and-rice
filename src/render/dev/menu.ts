/**
 * The village behind the menu (menuVillage.ts), without the menu, for
 * judging how its people take their loads up and set them down. Dev server
 * only: /src/render/dev/menu.html. Options in the address:
 *
 *   x=1.5&y=-1             the eye moved so many tiles
 *   distance=9.5           its distance
 *   pitch=12               degrees it looks down
 *   aside=0.42             how far right of the middle the scene stands
 *   manual=1               time stands still until window.menu.step() moves
 *                          it, for filming frame by frame
 *   bare=1                 no panel
 *   look=print             as a woodblock print (render/printLook.ts)
 */
import {SAB_BYTES, SabReader, SabWriter} from '../../protocol/sabLayout.ts';
import {loadWholeArt} from '../art/gameArt.ts';
import {createMatchView} from '../matchView.ts';
import {menuVillage, VILLAGE_TICK} from '../menuVillage.ts';

const params = new URLSearchParams(location.search);
if (params.has('bare')) document.body.classList.add('bare');
const number = (name: string, or: number): number =>
  params.has(name) ? Number(params.get(name)) : or;

if (params.get('look') === 'print') {
  document.documentElement.dataset['look'] = 'print';
}

const village = menuVillage();
const {eye} = village;
const buffer = new ArrayBuffer(SAB_BYTES);
const writer = new SabWriter(buffer);
writer.publish(village.step(0), village.tick);
const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const view = createMatchView({
  canvas,
  world: village.world,
  art: await loadWholeArt(),
  units: new SabReader(buffer),
  viewer: 0,
  backdrop: {
    x: eye.x + number('x', 0),
    y: eye.y + number('y', 0),
    distance: number('distance', eye.distance),
    pitch: (number('pitch', (eye.pitch * 180) / Math.PI) * Math.PI) / 180,
    aside: number('aside', eye.aside),
  },
  unhurried: village.unhurried,
  look: params.get('look') === 'print' ? 'print' : undefined,
});
view.watch(0, false);
view.setYear(VILLAGE_TICK);
view.resize();
window.addEventListener('resize', () => view.resize());

/** The page's own clock, in milliseconds: wall time, or stepped by hand. */
let now = 0;
let walked = 0;
/** The village walks every twentieth of a second, as the menu has it. */
const WALK_MS = 50;

function catchUp(): void {
  while (walked + WALK_MS <= now) {
    walked += WALK_MS;
    writer.publish(village.step(WALK_MS / 1000), village.tick);
    view.carrying(village.cargo());
    if (village.restocked()) {
      view.update({tiles: [], allTiles: false, buildings: true});
    }
  }
}

let wanted: ((url: string) => void) | null = null;
function draw(): boolean {
  catchUp();
  const drew = view.frame(now);
  if (drew) {
    wanted?.(canvas.toDataURL('image/jpeg', 0.92));
    wanted = null;
  }
  return drew;
}

const manual = params.has('manual');
const stats = document.getElementById('stats')!;
let wallLast = performance.now();
const loop = (): void => {
  const wall = performance.now();
  if (!manual) {
    now += Math.min(100, wall - wallLast);
    draw();
  }
  wallLast = wall;
  stats.textContent = `${(now / 1000).toFixed(1)} s`;
  requestAnimationFrame(loop);
};
requestAnimationFrame(loop);

Object.assign(window, {
  menu: {
    view,
    village,
    ready: () => view.stats().ready,
    /** Moves the clock on `ms` and draws, returning a picture of the frame
     * when `picture` is set. */
    step: async (ms: number, picture = false): Promise<string | null> => {
      now += ms;
      if (!picture) {
        draw();
        return null;
      }
      const shot = new Promise<string>(done => (wanted = done));
      if (draw()) return shot;
      wanted = null;
      return null;
    },
    /** The people's rows as last told. */
    rows: () => village.step(0),
  },
});
