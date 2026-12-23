import {readRow, type SabReader} from '../protocol/sabLayout';
import type {WorldMirror} from '../render/mirror';
import {START_HEADING, type MatchView} from '../render/viewApi';
import {inBounds, tileIdx} from '../shared/grid';
import {footprintCentre, footprintOf} from '../sim/footprint';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import type {Spot} from '../ui/alertView';

type View = Pick<
  MatchView,
  'heading' | 'focusOn' | 'faceStart' | 'fog' | 'viewCorners'
>;

/** Where to centre the view for a spot to stand a little above the middle:
 * three tiles nearer the camera than it, looking `heading`. */
function below(spot: Spot, heading: number): {x: number; y: number} {
  return {
    x: spot.x - Math.sin(heading) * 3,
    y: spot.y + Math.cos(heading) * 3,
  };
}

/** The watched seat's home, and the camera's way back to it. */
export class HomeView {
  readonly #view: View;
  readonly #mirror: Pick<WorldMirror, 'map' | 'buildings'>;
  readonly #units: Pick<SabReader, 'latest'>;
  readonly #me: () => number;
  #opened = false;

  constructor(
    view: View,
    mirror: Pick<WorldMirror, 'map' | 'buildings'>,
    units: Pick<SabReader, 'latest'>,
    me: () => number,
  ) {
    this.#view = view;
    this.#mirror = mirror;
    this.#units = units;
    this.#me = me;
  }

  /** The seat's headquarters, while it stands. For a band with no town (a
   * mission's camp), where its people stand. */
  spot(): Spot | undefined {
    const me = this.#me();
    const hq = [...this.#mirror.buildings.values()].find(
      b => b.owner === me && b.type === BuildingTypeId.headquarters,
    );
    if (hq) return {...footprintCentre(footprintOf(hq)), buildingId: hq.id};
    let n = 0;
    let x = 0;
    let y = 0;
    const people = this.#units.latest;
    for (let i = 0; i < people.count; i++) {
      if (readRow(people, i).owner !== me) continue;
      n++;
      x += people.xs[i]!;
      y += people.ys[i]!;
    }
    return n > 0 ? {x: x / n, y: y / n} : undefined;
  }

  /** Open the match on it, once: asked each frame, since a band with no town
   * is not known of until the first word of its people is in. */
  open(): void {
    if (this.#opened) return;
    const home = this.spot();
    if (!home) return;
    this.#lookAbove(home);
    this.#opened = true;
  }

  /** The compass and N: turn back to the start's heading and glide to the
   * headquarters, where a match opens (Erik, 2026-12-08). The zoom stays as
   * the player left it. Without a headquarters standing, only the turn. */
  face(): void {
    const home = this.spot();
    this.#view.faceStart(home && below(home, START_HEADING));
  }

  /** Where the camera is, the seat now watched may never have been: go to
   * its home. */
  leaveTheDark(): void {
    const fog = this.#view.fog();
    const corners = this.#view.viewCorners();
    const mid = (of: 'x' | 'y'): number =>
      Math.floor(corners.reduce((sum, c) => sum + c[of], 0) / corners.length);
    const {size} = this.#mirror.map;
    const [x, y] = [mid('x'), mid('y')];
    const dark =
      fog && !(inBounds(x, y, size) && fog.explored[tileIdx(x, y, size)]);
    const home = this.spot();
    if (dark && home) this.#lookAbove(home);
  }

  /** So that the spot stands a little above the middle of the view, whichever
   * way the camera looks. */
  #lookAbove(spot: Spot): void {
    const at = below(spot, this.#view.heading());
    this.#view.focusOn(at.x, at.y);
  }
}
