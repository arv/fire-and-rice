/**
 * Pointer and keys into selection, control groups and orders. The camera's
 * gestures are the view's (render/viewApi.ts).
 *
 * - Click or drag selects your people; Shift adds or takes out. A second
 *   click on one selects all of its kind in view. A click on a building
 *   opens its panel.
 * - Right-click sends the selected units, or its soldiers at an enemy under
 *   the pointer or into a military building of yours. W braces a spear wall,
 *   C charges, and V arms a volley. A, M and P arm an attack-move, a move or a patrol for the
 *   next click; the right button or Escape disarms. Shift on either queues
 *   the order behind the route being walked. S stops them, H holds them.
 *   The minimap takes the same orders.
 * - With a woodcutter, quarry, forester or fishery of yours selected, the
 *   right button moves its work area to the ground under it (held, it is
 *   shown first), and so does dragging the ring's edge with the left. On the
 *   building itself it goes back home. Escape leaves it where it was.
 * - A tap selects; with people selected, a tap on the ground is a half
 *   attack-move, and a second one there a full one (orders.ts). A dragging
 *   finger is the camera's, and so are two, but for one turning a building
 *   it has pinned, or drawing the band it was armed for (the HUD's button),
 *   which hold the camera still; a second finger calls either off.
 * - With a building in hand a finger's tap pins it there, to be seen before
 *   it is built, and another tap moves it. A drag that starts on the pinned
 *   building turns it; a tap on it, or the HUD's button, builds it.
 * - Ctrl+1…0 makes a control group, Shift+1…0 adds to one, 1…0 selects it,
 *   and the same number again goes there.
 * - B, a category's letter, then a building's picks it up to be placed
 *   (buildKeys.ts). The chord takes every letter until it ends; a locked
 *   building says what it needs instead. R turns the one in hand a quarter.
 *   (Q, E and N do nothing in a chord: Q is the quarry's there.)
 *   A click puts it down; a press and a drag holds it on the spot and turns
 *   its door after the pointer, to go down at that angle when let go. Escape
 *   or the right button calls the drag off.
 * - Q and E turn the camera fifteen degrees to the left and to the right about
 *   what it looks at, and N takes it back to look at the headquarters as it
 *   did at the start (render/viewApi.ts START_HEADING; `faceHome`). They are
 *   here, not with the camera's other keys, because a build chord takes
 *   letters first.
 * - Space pauses; Escape backs out a step, as the HUD's button does for a
 *   finger, and with nothing left to back out of leaves full screen
 *   (ui/fullscreen.ts).
 */
import type {WorldMirror} from '../app/mirror';
import type {BuildingSnap} from '../protocol/messages';
import {
  auxByte,
  FLAG_ABILITY,
  FLAG_COOLING,
  type SabReader,
} from '../protocol/sabLayout';
import type {MatchView} from '../render/viewApi';
import type {SimCommand} from '../sim/commands';
import {buildingDef} from '../sim/defs/buildings';
import {unitDef} from '../sim/defs/units';
import {
  ANGLE_STEPS,
  facingOfAngle,
  footprintCentre,
  footprintOf,
  forEachFootprintTile,
  placementProblem,
  QUARTER_STEPS,
  type PlacementProblem,
  turnsFreely,
} from '../sim/footprint';
import * as Ability from '../sim/ids/abilityIdEnum.ts';
import * as BuildingState from '../sim/ids/buildingStateEnum.ts';
import * as B from '../sim/ids/buildingTypeIdEnum.ts';
import * as CommandKind from '../sim/ids/commandKindEnum.ts';
import type {
  BuildingTypeId,
  EntityId,
  Owner,
  UnitTypeId,
} from '../sim/ids/types';
import {playMax, playMin} from '../sim/map';
import {isAttackable} from '../sim/systems/combatRules';
import {clampWorkCentre, workCentre} from '../sim/workArea';
import {buildingLock, menuBuildings, NOT_IN_MISSION} from '../ui/buildLock';
import {cursorArt, type CursorName} from '../ui/cursorArt.ts';
import {guardEsc, leaveFullscreen} from '../ui/fullscreen';
import {reachArea, reachOf, type ReachSubject} from '../ui/reachView';
import {standingNow} from '../ui/standing';
import {
  bandArm,
  buildChord,
  buildOpen,
  myPlayerId,
  orderMode,
  placing,
  placingAngle,
  placingPin,
  rotatePlacing,
  players,
  selectedBuilding,
  selectedUnits,
  setBandArm,
  setBuildChord,
  setBuildOpen,
  setGroupChips,
  setMenuTab,
  setNotice,
  setOrderMode,
  setPlacing,
  setPlacingAngle,
  setPlacingPin,
  setPlacingProblem,
  setSelectedBuilding,
  setSelectedUnits,
  setUnitFaces,
  setUnitSummary,
  setArmy,
  setWorkAim,
  workAim,
  type ArmyRow,
  type UnitFace,
  type UnitSummary,
} from '../ui/store';
import {WORK_AREA_FAR_WORDS} from '../ui/tooltipText';
import {isVassal, isVassalOf} from '../ui/vassalView';
import {windowIsOpen} from '../ui/Window';
import {aimedBuilding, workPreview, type WorkAim} from '../ui/workAreaView';
import {
  BUILD_CHORD_KEY,
  buildTab,
  chordStep,
  ROTATE_KEY,
  type BuildChord,
} from './buildKeys';
import {ControlGroups, keyDigit, type ControlGroup} from './groups';
import {capturePointer} from './mouseCapture.ts';
import {
  armedOrder,
  CHARGE_KEY,
  HOLD_KEY,
  keyLetter,
  ORDER_KEYS,
  rightClickOrder,
  SEND_OUT_KEY,
  SPEAR_WALL_KEY,
  STOP_KEY,
  tapOrder,
  type Aim,
  type MoveTap,
  type Order,
  type OrderMode,
  type Pulse,
  type Squad,
} from './orders';
import {showPulse} from './pulse';
import {combine} from './selection';
import {typingInto} from './typing';

/** A press that travels less than this is a click, not a band. */
const CLICK_SLOP = 5;
/** The same for a finger, which wavers more. */
const TOUCH_SLOP = 12;
/** A drag this near a quarter turn goes to it, in the angle's 256 steps:
 * rows of buildings stay easy to lay, and only a turn that is meant claims
 * the room round it. */
const QUARTER_SNAP = 5;
/** A pointer this near the middle of the building being turned, in tiles,
 * says nothing about which way: the angle stays. */
const TURN_DEAD = 0.2;
/** A second click, or a second press of a group's number, within this. */
const REPEAT_MS = 400;
/** How near the first click the second must land, with a mouse and with a
 * finger. */
const DOUBLE_CLICK_PX = 8;
const DOUBLE_TAP_PX = 24;
/** The letters that turn the camera: steps to the right, or 0 for back to
 * the start's heading. No order has them; outside a build chord they are the camera's. */
export const TURN_KEYS: Readonly<Record<string, number>> = {Q: -1, E: 1, N: 0};

/** The right button's bit in `PointerEvent.buttons`. */
const RIGHT_HELD = 2;
/** How near the pointer an enemy must be drawn to be the one clicked. */
const ENEMY_REACH_PX = 16;
/** How often the unit card, the group bar and the army are brought up to
 * date. */
const REFRESH_MS = 250;
/** The most selected units the card shows one by one. */
const MOST_FACES = 24;
/** How often the building under the pointer is looked up for its reach. */
const HOVER_MS = 100;
/** How near a work area's ring, in tiles, a press takes hold of it. */
const RING_GRIP = 0.7;
/** How far outside the square of a pinned building, in tiles, a finger still
 * has hold of it: less than would reach the middle of the next tile, where
 * a tap moves the pin. */
const PIN_GRIP = 0.25;
/** The longest that Send out waits for its soldiers to come out, to be
 * selected; some may never (killed inside, or the building lost). */
const SALLY_MS = 10_000;

export interface ControlsInit {
  canvas: HTMLCanvasElement;
  view: MatchView;
  /** N: turn back to the start's heading and go home. Left out, N only
   * turns (`view.faceStart`). */
  faceHome?: () => void;
  mirror: WorldMirror;
  units: SabReader;
  send: (commands: SimCommand[]) => void;
  togglePause: () => void;
  /** False in playback, which takes no orders and must not look as if it
   * did. */
  canOrder: boolean;
}

/** A building held on its spot by a press. */
interface Turning {
  type: BuildingTypeId;
  /** Its footprint's corner. */
  x: number;
  y: number;
  /** The press, in pixels. */
  px: number;
  py: number;
  /** The angle in hand before it. */
  was: number;
  dragged: boolean;
}

export class Controls {
  #init: ControlsInit;
  #off = new AbortController();
  /** The left button or a finger down on the map with nothing in hand.
   * `band` is whether its drag draws the band: a mouse's does, a finger's
   * only when armed for it, being the camera's otherwise. */
  #press: {x: number; y: number; band: boolean} | null = null;
  #pointer: {x: number; y: number} | null = null;
  #band = document.createElement('div');
  #groups = new ControlGroups();
  #lastClick: {id: EntityId; at: number; x: number; y: number} | null = null;
  /** The ground a tap last sent people to: a second tap there changes the
   * order. */
  #lastTap: MoveTap | null = null;
  /** A finger down while an order or a building in hand waits for it: it
   * takes the spot only if it lifts without having travelled. */
  #aimingTouch: {x: number; y: number} | null = null;
  /** The button or a finger down with a building in hand: where it will go,
   * and how it stood before. It turns once the pointer has travelled, and is
   * put down on release. */
  #turning: Turning | null = null;
  #lastRecall: {digit: number; at: number} | null = null;
  /** The building the ghost shows. */
  #ghostAt: ReachSubject | undefined;
  /** Whether the pointer is a mouse or pen: a finger does not hover. */
  #hovering = false;
  #hoveredId: EntityId = -1;
  /** The hover the view was last told of. */
  #shownHover: EntityId = -1;
  #hoveredAt = 0;
  #reachKey = '';
  #reachAt = 0;
  #refreshedAt = 0;
  /** After Send out: the soldiers who were already outside, how many are
   * coming out, those who have (dead since or not), the selection made of
   * them, and until when to wait for the rest. */
  #sally: {
    before: Set<EntityId>;
    coming: number;
    out: Set<EntityId>;
    picked: readonly EntityId[];
    until: number;
  } | null = null;
  /** A work area being moved, with the pointer's offset from its middle. */
  #moving: {
    id: EntityId;
    button: 0 | 2;
    dx: number;
    dy: number;
    /** An order for it still unanswered when this move began. */
    ordered: WorkAim | null;
  } | null = null;
  /** A left press on a ring, which is a click until it travels. */
  #onRing: {id: EntityId; dx: number; dy: number} | null = null;
  #overRing = false;
  #marksKey = '';
  #marksAt = 0;

  constructor(init: ControlsInit) {
    this.#init = init;
    const {canvas} = init;
    const signal = this.#off.signal;
    this.#band.className = 'select-band';
    this.#band.hidden = true;
    document.body.append(this.#band);
    canvas.addEventListener('pointerdown', e => this.#down(e), {signal});
    canvas.addEventListener('pointermove', e => this.#move(e), {signal});
    canvas.addEventListener('pointerup', e => this.#up(e), {signal});
    canvas.addEventListener('pointercancel', () => this.#abort(), {signal});
    // The browser took the capture without a pointerup (it is also sent after
    // a normal one, when there is nothing left to call off).
    canvas.addEventListener('lostpointercapture', () => this.#abort(), {
      signal,
    });
    // A pointerup never comes to a page that is no longer looked at.
    window.addEventListener('blur', () => this.#abort(), {signal});
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) this.#abort();
      },
      {signal},
    );
    canvas.addEventListener('pointerleave', () => (this.#pointer = null), {
      signal,
    });
    window.addEventListener('keydown', e => this.#key(e), {signal});
    signal.addEventListener('abort', guardEsc(), {once: true});
  }

  /** Once a frame: keep the ghost under the pointer and drop what died. */
  frame(now: number): void {
    // A building picked from the menu takes the next click from any armed
    // order, and the next drag from an armed band: two things cannot both
    // claim it.
    if (placing() !== null) {
      if (orderMode() !== null) setOrderMode(null);
      setBandArm(false);
    }
    this.#canvasCursor();
    this.#ghost();
    this.#aimArea();
    this.#showMarks(now);
    this.#showReach(now);
    const held = selectedUnits();
    const alive = held.filter(id => this.#unitRow(id) !== undefined);
    if (alive.length !== held.length) this.#select(alive, -1);
    if (this.#sally) this.#gatherSally(now);
    if (now - this.#refreshedAt >= REFRESH_MS) {
      this.#refreshedAt = now;
      this.#prune();
      this.#publish();
    }
  }

  /** Draw the reach of the building being placed; or else of the selected
   * one; or else of the one under the pointer. Only the watching seat's own:
   * what helps a rival's is not ours to know. */
  #showReach(now: number): void {
    const me = myPlayerId();
    const {mirror, view} = this.#init;
    const own = (id: EntityId): BuildingSnap | undefined => {
      const b = mirror.buildings.get(id);
      return b?.owner === me && reachArea(b) ? b : undefined;
    };
    let subject: ReachSubject | undefined;
    // What is under the pointer, found a few times a second.
    if (now - this.#hoveredAt >= HOVER_MS) {
      this.#hoveredAt = now;
      const at =
        this.#hovering && this.#pointer && !this.#press
          ? view.pick(this.#pointer.x, this.#pointer.y)
          : null;
      this.#hoveredId = at && at.unitId < 0 ? at.buildingId : -1;
    }
    const hovering = placing() === null ? this.#hoveredId : -1;
    if (hovering !== this.#shownHover) {
      this.#shownHover = hovering;
      view.setHover(hovering);
    }
    if (placing() !== null) {
      subject = this.#ghostAt;
    } else {
      const selected = own(selectedBuilding()?.id ?? -1);
      const found = selected ?? own(this.#hoveredId);
      subject = found && aimedBuilding(found, workAim());
    }
    // Worked out anew when what is asked after changes, and now and then for
    // the buildings round it.
    const key = subject
      ? [
          subject.id,
          subject.type,
          subject.x,
          subject.y,
          subject.workX,
          subject.workY,
        ].join()
      : '';
    if (key === this.#reachKey && now - this.#reachAt < REFRESH_MS) return;
    this.#reachKey = key;
    this.#reachAt = now;
    const policy = players().find(p => p.id === me)?.economyPolicy ?? 0;
    view.setReach(
      subject ? reachOf(subject, mirror.buildings.values(), policy) : null,
    );
  }

  /** The selected building as the newest frame has it. */
  refreshSelection(): void {
    const selected = selectedBuilding();
    if (!selected) return;
    const now = this.#init.mirror.buildings.get(selected.id);
    if (!now) this.#select([], -1);
    else if (now !== selected) setSelectedBuilding(now);
  }

  /** Select a control group; the same number again goes to it. */
  /** Select a building the interface points at (a notice, a link). */
  showBuilding(id: EntityId): void {
    this.#select([], id);
  }

  recall(digit: number): void {
    const group = this.#groups.get(digit);
    if (!group) return;
    this.#lastTap = null;
    const now = performance.now();
    const again =
      this.#lastRecall?.digit === digit &&
      now - this.#lastRecall.at < REPEAT_MS;
    this.#lastRecall = again ? null : {digit, at: now};
    if ('units' in group) {
      this.#select(
        group.units.filter(id => this.#unitRow(id) !== undefined),
        -1,
      );
    } else this.#select([], group.building);
    if (again) this.#goTo(group);
  }

  /** Arm an order for the next click, or disarm. The keys and the command
   * card's buttons both come here. */
  arm(mode: OrderMode | null): void {
    // With nobody to order, an armed order would only eat the click that was
    // going to select somebody.
    if (mode !== null) {
      if (!this.#init.canOrder || selectedUnits().length === 0) return;
      if (mode === 'volley' && this.#squad().gunners.length === 0) return;
      if (mode === 'raid' && this.#squad().soldiers.length === 0) return;
      setBuildChord(null);
      setPlacing(null);
      setBandArm(false);
      this.#lastTap = null;
    }
    setOrderMode(mode);
  }

  /** Arm a finger's next drag to draw the band, or disarm. It takes the
   * place of whatever else was waiting for the map to be touched. */
  armBand(on: boolean): void {
    if (on) {
      setBuildChord(null);
      setBuildOpen(false);
      setPlacing(null);
      this.arm(null);
      this.#lastTap = null;
    }
    setBandArm(on);
  }

  /** One step back out of what is under way: a drag, a build chord, the
   * build menu where it opens over the map, an armed band or order, the
   * building in hand, then what is selected. False
   * with nothing to back out of. Escape and the HUD's button both come here. */
  back(): boolean {
    // A drag of ours is the first thing it calls off. A finger that only
    // rests on the map, or drags it, is not in the way of the next step.
    if (this.#press?.band || this.#moving || this.#turning) {
      this.#abort();
      return true;
    }
    const chord = buildChord();
    // One step at a time: the category first, then the chord.
    if (chord) setBuildChord(chord.tab === null ? null : {tab: null});
    else if (buildOpen()) setBuildOpen(false);
    else if (bandArm()) setBandArm(false);
    else if (orderMode() !== null) this.arm(null);
    else if (placing() !== null) setPlacing(null);
    else if (selectedUnits().length > 0 || selectedBuilding() !== null) {
      this.#select([], -1);
    } else return false;
    return true;
  }

  /** The selected soldiers hold where they stand. */
  hold(): void {
    const ids = [...this.#squad().soldiers];
    this.#atOnce(ids, {kind: CommandKind.holdPosition, unitIds: ids}, 'hold');
  }

  /** Brace the selected spearmen in a spear wall, or stand them down. */
  spearWall(): void {
    this.#ability(Ability.spearWall, 'hold');
  }

  /** The selected samurai charge. */
  charge(): void {
    this.#ability(Ability.charge, 'attack');
  }

  /** A portrait on the card: that one alone, or with Shift, without it. */
  pickUnit(id: EntityId, shift: boolean): void {
    // The next tap is a new order: this is another squad.
    this.#lastTap = null;
    if (this.#unitRow(id) === undefined) return;
    this.#select(
      shift ? selectedUnits().filter(other => other !== id) : [id],
      -1,
    );
  }

  /** Select every soldier of yours on the map, or all of one type. */
  selectArmy(kind?: UnitTypeId): void {
    this.#lastTap = null;
    this.#select(this.#ownSoldiers(kind), -1);
  }

  /** Your soldiers on the map, or those of one type. */
  #ownSoldiers(kind?: UnitTypeId): EntityId[] {
    const {latest} = this.#init.units;
    const ids: EntityId[] = [];
    for (let i = 0; i < latest.count; i++) {
      const id = latest.ids[i]!;
      if (!this.#isOwn(id)) continue;
      const found = this.#kindOf(id)!;
      if (unitDef(found).soldier && (kind === undefined || found === kind)) {
        ids.push(id);
      }
    }
    return ids;
  }

  /** Everybody selected stops. */
  stop(): void {
    const ids = [...selectedUnits()];
    this.#atOnce(ids, {kind: CommandKind.stopUnits, unitIds: ids}, 'stop');
  }

  /** Every soldier of yours inside a building comes out at its door, and
   * those who come out are selected, ready for the next order. */
  sendOut(): void {
    // The mirror, not the army row, which is a quarter second behind.
    let inside = 0;
    for (const b of this.#init.mirror.buildings.values()) {
      if (b.owner === myPlayerId()) inside += b.garrison;
    }
    if (!this.#init.canOrder || inside === 0) return;
    this.#init.send([{kind: CommandKind.ungarrisonAll}]);
    this.#lastTap = null;
    this.#select([], -1);
    this.#sally = {
      before: new Set(this.#ownSoldiers()),
      coming: inside,
      out: new Set(),
      picked: selectedUnits(),
      until: performance.now() + SALLY_MS,
    };
  }

  /** Select the soldiers who have come out since Send out. Inside, a unit
   * has no row; out, it has one that was not there before. It ends once
   * they are all out; a selection the player has changed since is theirs,
   * and ends it too. The dead drop out of the selection without that being
   * a change (frame() takes them out). */
  #gatherSally(now: number): void {
    const sally = this.#sally!;
    const living = sally.picked.filter(id => this.#unitRow(id) !== undefined);
    if (now > sally.until || !same(selectedUnits(), living)) {
      this.#sally = null;
      return;
    }
    const before = sally.out.size;
    for (const id of this.#ownSoldiers()) {
      if (!sally.before.has(id)) sally.out.add(id);
    }
    if (sally.out.size === before) return;
    sally.picked = [...sally.out].filter(id => this.#unitRow(id) !== undefined);
    this.#select(sally.picked, -1);
    if (sally.out.size >= sally.coming) this.#sally = null;
  }

  /** Whether a plain click is an order just now. The minimap asks before it
   * decides whether a press moves the camera. */
  orderArmed(): boolean {
    return orderMode() !== null;
  }

  /**
   * A press on the minimap, as an order at the tile it points to. The right
   * button is a plain move, or disarms; any other click spends the armed
   * order. `px`/`py` are the press itself, where the ring blooms.
   */
  orderAtMapPoint(
    x: number,
    y: number,
    secondary: boolean,
    px: number,
    py: number,
    queue: boolean,
  ): void {
    const mode = orderMode();
    if (secondary && mode !== null) {
      this.arm(null);
      return;
    }
    const aim: Aim = {
      ...this.#playTile(x, y),
      enemyId: -1,
      remembered: false,
      shelterId: -1,
      riceId: -1,
    };
    const squad = this.#squad();
    if (secondary) {
      this.#give(rightClickOrder(squad, aim, queue), px, py);
    } else if (mode !== null) {
      this.#give(armedOrder(mode, squad, aim, queue), px, py);
      this.arm(null);
    }
  }

  dispose(): void {
    this.#off.abort();
    this.#band.remove();
  }

  /** Send an order, and show that it went. */
  #give(order: Order | null, px: number, py: number): void {
    if (!order || !this.#init.canOrder) return;
    this.#init.send([order.command]);
    showPulse(order.pulse, px, py);
  }

  #ability(
    ability: typeof Ability.spearWall | typeof Ability.charge,
    pulse: Pulse,
  ): void {
    const ids = this.#bearers(ability);
    this.#atOnce(
      ids,
      {kind: CommandKind.useAbility, ability, unitIds: ids, x: 0, y: 0},
      pulse,
    );
  }

  /** Those selected whose ability this is. */
  #bearers(ability: number): EntityId[] {
    return selectedUnits().filter(id => {
      const kind = this.#kindOf(id);
      return kind !== undefined && unitDef(kind).ability === ability;
    });
  }

  /** Hold, stop and the abilities used on the spot name no place: the press
   * is the order, and it takes back whatever was waiting for a click. */
  #atOnce(
    unitIds: readonly EntityId[],
    command: SimCommand,
    pulse: Pulse,
  ): void {
    if (!this.#init.canOrder || unitIds.length === 0) return;
    this.#init.send([command]);
    this.arm(null);
    this.#lastTap = null;
    // There is no click to bloom at, so the ring goes over the squad.
    const spots = unitIds.flatMap(id => this.#init.view.screenOf(id) ?? []);
    if (spots.length === 0) return;
    showPulse(
      pulse,
      spots.reduce((sum, s) => sum + s.x, 0) / spots.length,
      spots.reduce((sum, s) => sum + s.y, 0) / spots.length,
    );
  }

  #squad(): Squad {
    const all = selectedUnits();
    const soldiers = all.filter(id => {
      const kind = this.#kindOf(id);
      return kind !== undefined && unitDef(kind).soldier;
    });
    return {all, soldiers, gunners: this.#bearers(Ability.volley)};
  }

  /** A tile held inside the play square: the margin cannot be walked. */
  #playTile(x: number, y: number): {x: number; y: number} {
    const {map} = this.#init.mirror;
    const clamp = (v: number): number =>
      Math.max(playMin(map), Math.min(Math.floor(v), playMax(map) - 1));
    return {x: clamp(x), y: clamp(y)};
  }

  /** The enemy unit drawn nearest the pointer, or -1. */
  #enemyUnitAt(px: number, py: number): EntityId {
    const {view} = this.#init;
    let best = -1;
    let bestDistance = ENEMY_REACH_PX;
    const near = view.unitsInRect(
      px - ENEMY_REACH_PX,
      py - ENEMY_REACH_PX,
      px + ENEMY_REACH_PX,
      py + ENEMY_REACH_PX,
    );
    for (const id of near) {
      const i = this.#unitRow(id);
      if (i === undefined) continue;
      if (!this.#isFoe(auxByte(this.#init.units.latest, i, 'owner'))) continue;
      const at = view.screenOf(id);
      const distance = at ? Math.hypot(at.x - px, at.y - py) : Infinity;
      if (distance <= bestDistance) {
        best = id;
        bestDistance = distance;
      }
    }
    return best;
  }

  /** Whose this is can be attacked: not yours, and not your vassal's, which
   * a click only walks to (sim/systems/peace.ts). */
  #isFoe(owner: Owner): boolean {
    const me = myPlayerId();
    return owner !== me && !isVassalOf(players(), owner, me);
  }

  /** What an order given at this point is aimed at. A person standing before
   * a wall is the one meant. A building anywhere on its walls is aimed at
   * its middle. */
  #aimAt(px: number, py: number): Aim | null {
    const {view, mirror} = this.#init;
    const at = view.pick(px, py);
    if (!at) return null;
    const building = mirror.buildings.get(at.buildingId);
    const centre = building
      ? footprintCentre(footprintOf(building))
      : {x: at.tileX, y: at.tileY};
    const tile = this.#playTile(centre.x, centre.y);
    let enemyId = this.#enemyUnitAt(px, py);
    let remembered = false;
    if (
      enemyId < 0 &&
      building &&
      this.#isFoe(building.owner) &&
      isAttackable(building) &&
      this.#covers(building, 'explored')
    ) {
      enemyId = building.id;
      remembered = !this.#covers(building, 'visible');
    }
    const shelter =
      enemyId < 0 &&
      building !== undefined &&
      building.owner === myPlayerId() &&
      building.state === BuildingState.built &&
      buildingDef(building.type).garrison > 0;
    const shelterId = shelter ? building.id : -1;
    // Rice is taken only from what is in sight, and a vassal takes none
    // (sim/systems/peace.ts).
    const rice =
      building !== undefined &&
      this.#isFoe(building.owner) &&
      !isVassal(players(), myPlayerId()) &&
      building.state === BuildingState.built &&
      (building.type === B.ricePaddy ||
        buildingDef(building.type).store !== 'none') &&
      this.#covers(building, 'visible');
    const riceId = rice ? building.id : -1;
    return {...tile, enemyId, remembered, shelterId, riceId};
  }

  /** Whether any of a building's ground is in this part of the fog: ground
   * never seen holds nothing a click may name. */
  #covers(
    building: {type: BuildingTypeId; x: number; y: number},
    part: 'visible' | 'explored',
  ): boolean {
    const fog = this.#init.view.fog();
    if (!fog) return true;
    const {size} = this.#init.mirror.map;
    let found = false;
    forEachFootprintTile(footprintOf(building), (x, y) => {
      found ||= fog[part][y * size + x] === 1;
    });
    return found;
  }

  /** The selected building, if its work area is the player's to move just
   * now. */
  #movable(): BuildingSnap | undefined {
    if (!this.#init.canOrder || selectedUnits().length > 0) return undefined;
    if (placing() !== null || orderMode() !== null) return undefined;
    const b = this.#init.mirror.buildings.get(selectedBuilding()?.id ?? -1);
    return b?.owner === myPlayerId() && buildingDef(b.type).movableArea
      ? b
      : undefined;
  }

  /** The ring's edge under a pointer, as the offset from the area's middle;
   * null anywhere else, and on somebody or another building. */
  #ringAt(px: number, py: number): {dx: number; dy: number} | null {
    const b = this.#movable();
    if (!b) return null;
    const at = this.#init.view.pick(px, py);
    if (!at || at.unitId >= 0) return null;
    if (at.buildingId >= 0 && at.buildingId !== b.id) return null;
    const area = reachArea(aimedBuilding(b, workAim()))!;
    const dx = at.x - (area.x0 + area.x1) / 2;
    const dy = at.y - (area.y0 + area.y1) / 2;
    const off = Math.hypot(dx, dy) - (area.x1 - area.x0) / 2;
    return Math.abs(off) > RING_GRIP ? null : {dx, dy};
  }

  #startMoving(
    id: EntityId,
    button: 0 | 2,
    offset: {dx: number; dy: number},
    px: number,
    py: number,
  ): void {
    const b = this.#init.mirror.buildings.get(id);
    if (!b) return;
    const pending = workAim();
    const shown = aimedBuilding(b, pending);
    const ordered = pending?.buildingId === id ? pending : null;
    this.#moving = {id, button, ...offset, ordered};
    setWorkAim({
      buildingId: id,
      ...workCentre(shown),
      moving: true,
      clamped: false,
      was: {workX: b.workX, workY: b.workY},
    });
    this.#pointer = {x: px, y: py};
    this.#aimArea();
  }

  /** Keep the area being moved under the pointer; and let go of one that was
   * ordered once the sim has answered. */
  #aimArea(): void {
    const aim = workAim();
    if (!aim) return;
    const {mirror, view} = this.#init;
    const b = mirror.buildings.get(aim.buildingId);
    const move = this.#moving;
    if (!move) {
      const answered =
        !b ||
        aim.moving ||
        b.workX !== aim.was.workX ||
        b.workY !== aim.was.workY ||
        (workCentre(b).x === aim.x && workCentre(b).y === aim.y);
      if (answered) setWorkAim(null);
      return;
    }
    // Gone, or no longer the one in hand.
    if (!b || this.#movable()?.id !== move.id) {
      this.#dropMove();
      return;
    }
    const at = this.#pointer && view.pick(this.#pointer.x, this.#pointer.y);
    if (!at) return;
    // The right button on the building itself means home.
    const home = move.button === 2 && at.buildingId === b.id;
    const wanted = home
      ? {x: b.x, y: b.y}
      : {x: Math.floor(at.x - move.dx), y: Math.floor(at.y - move.dy)};
    const to = clampWorkCentre(mirror.map, b, wanted.x, wanted.y);
    const clamped = to.x !== wanted.x || to.y !== wanted.y;
    if (to.x === aim.x && to.y === aim.y && clamped === aim.clamped) return;
    setWorkAim({...aim, ...to, clamped});
  }

  /** Order the area to where it has been put. */
  #putArea(px: number, py: number): void {
    this.#pointer = {x: px, y: py};
    this.#aimArea();
    const aim = workAim();
    const b = aim && this.#init.mirror.buildings.get(aim.buildingId);
    const ordered = this.#moving?.ordered ?? null;
    this.#moving = null;
    if (!aim || !b) {
      setWorkAim(null);
      return;
    }
    // Where it already is, or has last been told to go.
    const now = ordered ?? workCentre(b);
    if (aim.x === now.x && aim.y === now.y) {
      setWorkAim(ordered);
    } else {
      setWorkAim({...aim, moving: false});
      this.#init.send([
        {kind: CommandKind.setWorkArea, buildingId: b.id, x: aim.x, y: aim.y},
      ]);
      showPulse('move', px, py);
    }
    if (aim.clamped) this.#say(WORK_AREA_FAR_WORDS);
  }

  #dropMove(): void {
    this.#onRing = null;
    if (!this.#moving) return;
    const {ordered} = this.#moving;
    this.#moving = null;
    setWorkAim(ordered);
  }

  /** While an area is moved, light what it would cover. */
  #showMarks(now: number): void {
    const aim = workAim();
    const b = aim?.moving && this.#init.mirror.buildings.get(aim.buildingId);
    const key = b ? `${b.id},${aim.x},${aim.y}` : '';
    if (key === this.#marksKey && now - this.#marksAt < REFRESH_MS) return;
    if (key === '' && this.#marksKey === '') return;
    this.#marksKey = key;
    this.#marksAt = now;
    const {map, buildings} = this.#init.mirror;
    const preview = b
      ? workPreview(
          {map, buildings: buildings.values()},
          aimedBuilding(b, aim),
          {winter: false, bonus: 0},
        )
      : null;
    this.#init.view.setWorkMarks(preview?.tiles ?? null);
  }

  /** The canvas's cursor (ui/cursorArt.ts): the armed order's own, or the
   * work area's while it can be moved. Named in data-cursor too, since an
   * order's CSS falls back to a plain crosshair and the drawn cursor has to
   * tell the four apart. */
  #canvasCursor(): void {
    const name: CursorName | null = this.#moving
      ? 'grabbing'
      : (orderMode() ?? (this.#overRing && this.#movable() ? 'grab' : null));
    const {canvas} = this.#init;
    if ((canvas.dataset.cursor ?? null) === name) return;
    if (name === null) {
      delete canvas.dataset.cursor;
      canvas.style.cursor = '';
    } else {
      canvas.dataset.cursor = name;
      canvas.style.cursor = `var(--cur-${name}, ${cursorArt(name).fallback})`;
    }
  }

  /** Where a living unit is in the newest publish. */
  #unitRow(id: EntityId): number | undefined {
    const {latest} = this.#init.units;
    const i = latest.index.get(id);
    return i !== undefined && auxByte(latest, i, 'hpPct') > 0 ? i : undefined;
  }

  #isOwn(id: EntityId): boolean {
    const i = this.#unitRow(id);
    return (
      i !== undefined &&
      auxByte(this.#init.units.latest, i, 'owner') === myPlayerId()
    );
  }

  #kindOf(id: EntityId): UnitTypeId | undefined {
    const i = this.#unitRow(id);
    return i === undefined
      ? undefined
      : (auxByte(this.#init.units.latest, i, 'kind') as UnitTypeId);
  }

  #goTo(group: ControlGroup): void {
    const {view, mirror, units} = this.#init;
    if ('building' in group) {
      const b = mirror.buildings.get(group.building);
      if (!b) return;
      const centre = footprintCentre(footprintOf(b));
      view.focusOn(centre.x, centre.y);
      return;
    }
    let x = 0;
    let y = 0;
    let n = 0;
    for (const id of group.units) {
      const i = this.#unitRow(id);
      if (i === undefined) continue;
      x += units.latest.xs[i]!;
      y += units.latest.ys[i]!;
      n++;
    }
    if (n > 0) view.focusOn(x / n, y / n);
  }

  /** A group forgets the dead. Someone merely out of sight, such as a
   * soldier inside a fort, is not published and stays in. */
  #prune(): void {
    const {latest} = this.#init.units;
    this.#groups.prune(
      id => {
        const i = latest.index.get(id);
        return i === undefined || auxByte(latest, i, 'hpPct') > 0;
      },
      id => this.#init.mirror.buildings.has(id),
    );
  }

  /** The unit card, the army and the group bar. */
  #publish(): void {
    const {mirror} = this.#init;
    const selected = selectedUnits();
    this.#publishCard(selected);
    this.#publishArmy();

    const building = selectedBuilding()?.id ?? -1;
    const chips = this.#groups.list().map(({digit, group}) => {
      if ('units' in group) {
        const set = new Set(group.units);
        return {
          digit,
          count: group.units.length,
          building: null,
          current:
            selected.length === set.size && selected.every(id => set.has(id)),
        };
      }
      return {
        digit,
        count: 0,
        building: (mirror.buildings.get(group.building)?.type ??
          null) as BuildingTypeId | null,
        current: building === group.building,
      };
    });
    setGroupChips(old => (same(old, chips) ? old : chips));
  }

  #publishCard(selected: readonly EntityId[]): void {
    const {latest} = this.#init.units;
    const byKind = new Map<UnitTypeId, UnitSummary>();
    const faces: UnitFace[] = [];
    const showFaces = selected.length > 1 && selected.length <= MOST_FACES;
    for (const id of selected) {
      const i = this.#unitRow(id);
      if (i === undefined) continue;
      const kind = this.#kindOf(id)!;
      const row = byKind.get(kind) ?? {
        kind,
        count: 0,
        health01: 0,
        active: 0,
        ready: 0,
        ammo: 0,
      };
      const health01 = auxByte(latest, i, 'hpPct') / 255;
      const flags = auxByte(latest, i, 'flags');
      const ammo = auxByte(latest, i, 'ammo');
      row.count++;
      // A sum until every one is in.
      row.health01 += health01;
      row.active += flags & FLAG_ABILITY ? 1 : 0;
      const spent = unitDef(kind).ability === Ability.volley && ammo === 0;
      row.ready += flags & FLAG_COOLING || spent ? 0 : 1;
      row.ammo += ammo;
      byKind.set(kind, row);
      if (showFaces) {
        faces.push({id, kind, health01, rank: auxByte(latest, i, 'rank')});
      }
    }
    const summary = [...byKind.values()]
      .sort((a, b) => a.kind - b.kind)
      .map(row => ({...row, health01: row.health01 / row.count}));
    setUnitSummary(old => (same(old, summary) ? old : summary));
    faces.sort((a, b) => a.kind - b.kind || a.id - b.id);
    setUnitFaces(old => (same(old, faces) ? old : faces));
  }

  /** The watching seat's soldiers by type and rank. */
  #publishArmy(): void {
    const {mirror, units} = this.#init;
    const {latest} = units;
    const rows = new Map<UnitTypeId, ArmyRow>();
    for (let i = 0; i < latest.count; i++) {
      const id = latest.ids[i]!;
      if (!this.#isOwn(id)) continue;
      const kind = this.#kindOf(id)!;
      const def = unitDef(kind);
      if (!def.soldier) continue;
      let row = rows.get(kind);
      if (!row) {
        row = {kind, ranks: Array.from({length: def.maxRank + 1}, () => 0)};
        rows.set(kind, row);
      }
      row.ranks[Math.min(auxByte(latest, i, 'rank'), def.maxRank)]!++;
    }
    let inside = 0;
    let away = 0;
    for (const b of mirror.buildings.values()) {
      if (b.owner !== myPlayerId()) continue;
      inside += b.garrison;
      away += b.away;
    }
    const next = {
      rows: [...rows.values()].sort((a, b) => a.kind - b.kind),
      inside,
      away,
    };
    setArmy(old => (same(old, next) ? old : next));
  }

  #ghost(): void {
    const {view} = this.#init;
    const type = placing();
    view.setPlacing(type);
    this.#ghostAt = undefined;
    // Picked up another, or put down, in the middle of a drag.
    if (this.#turning && this.#turning.type !== type) this.#setTurning(null);
    // One being turned stays where it was pressed, and a pinned one where
    // it was pinned. A finger has no pointer to keep the building under.
    let site: {x: number; y: number} | null = this.#turning ?? placingPin();
    if (!site && type !== null && this.#pointer && this.#hovering) {
      const at = view.pick(this.#pointer.x, this.#pointer.y);
      if (at) site = this.#siteAt(type, at);
    }
    if (type === null || !site) {
      view.setGhost(null);
      setPlacingProblem(null);
      return;
    }
    const {x, y} = site;
    const angle = placingAngle();
    const problem = this.#problemAt(type, site);
    setPlacingProblem(problem);
    this.#ghostAt = {id: -1, type, owner: myPlayerId(), x, y};
    view.setGhost({
      building: type,
      x,
      y,
      facing: facingOfAngle(angle),
      angle,
      ok: problem === null,
    });
  }

  /** Why this building cannot stand on this site as it is turned now; null
   * if it can. */
  #problemAt(
    type: BuildingTypeId,
    {x, y}: {x: number; y: number},
  ): PlacementProblem | null {
    const {mirror} = this.#init;
    const angle = placingAngle();
    return placementProblem(
      {map: mirror.map, buildings: mirror.buildings.values()},
      myPlayerId(),
      type,
      x,
      y,
      facingOfAngle(angle),
      angle,
    );
  }

  /** A footprint centred on the pointer. */
  #siteAt(
    type: BuildingTypeId,
    at: {x: number; y: number},
  ): {x: number; y: number} {
    const side = buildingDef(type).size;
    return {
      x: Math.max(0, Math.round(at.x - side / 2)),
      y: Math.max(0, Math.round(at.y - side / 2)),
    };
  }

  #select(unitIds: readonly EntityId[], buildingId: EntityId): void {
    setSelectedUnits(unitIds);
    setSelectedBuilding(this.#init.mirror.buildings.get(buildingId) ?? null);
    this.#init.view.setSelection({unitIds, buildingId});
    // Nobody left for an armed order to command.
    if (unitIds.length === 0) setOrderMode(null);
    this.#publish();
  }

  /** Pin the building in hand to the ground under this point. */
  #pinTo(px: number, py: number): void {
    const type = placing();
    const at = this.#init.view.pick(px, py);
    if (type !== null && at) setPlacingPin(this.#siteAt(type, at));
  }

  /** The pinned building, if this point is on it. */
  #pinAt(px: number, py: number): {x: number; y: number} | null {
    const pin = placingPin();
    const type = placing();
    const at = pin && this.#init.view.pick(px, py);
    if (!at || type === null) return null;
    // Its footprint is a square.
    const half = buildingDef(type).size / 2;
    const off = Math.max(
      Math.abs(at.x - pin.x - half),
      Math.abs(at.y - pin.y - half),
    );
    return off <= half + PIN_GRIP ? pin : null;
  }

  /** The button came down with a building in hand, or a finger on the one
   * it has pinned. */
  #startTurning(e: PointerEvent, pin: {x: number; y: number} | null): void {
    const type = placing();
    if (type === null) return;
    const at = this.#init.view.pick(e.clientX, e.clientY);
    if (!at) return;
    capturePointer(this.#init.canvas, e);
    // A mouse takes over from a pin a finger left.
    setPlacingPin(pin);
    this.#setTurning({
      type,
      ...(pin ?? this.#siteAt(type, at)),
      px: e.clientX,
      py: e.clientY,
      was: placingAngle(),
      dragged: false,
    });
  }

  #setTurning(turning: Turning | null): void {
    this.#turning = turning;
    this.#claimDrag();
  }

  /** The drag that turns a building or draws the band is not also the
   * camera's. */
  #claimDrag(): void {
    this.#init.view.holdCamera(
      this.#turning !== null || this.#press?.band === true,
    );
  }

  /** Once it has travelled, turn the door after the pointer. */
  #turn(e: PointerEvent): void {
    const turning = this.#turning!;
    // The right button, pressed while the left is held, comes as a move.
    if (e.buttons & RIGHT_HELD) {
      this.#abort();
      return;
    }
    if (!turning.dragged) {
      const slop = e.pointerType === 'touch' ? TOUCH_SLOP : CLICK_SLOP;
      const travelled = Math.hypot(
        e.clientX - turning.px,
        e.clientY - turning.py,
      );
      if (travelled <= slop) return;
      turning.dragged = true;
    }
    const at = this.#init.view.pick(e.clientX, e.clientY);
    if (!at) return;
    const half = buildingDef(turning.type).size / 2;
    const dx = at.x - turning.x - half;
    const dy = at.y - turning.y - half;
    if (Math.hypot(dx, dy) < TURN_DEAD) return;
    setPlacingAngle(dragAngle(turning.type, dx, dy));
  }

  /** Put the building down where it was pressed, as it stands now. */
  #putDown(keepArmed: boolean): void {
    const turning = this.#turning;
    this.#setTurning(null);
    if (turning && placing() === turning.type) this.#build(turning, keepArmed);
  }

  /** Build the building a finger has pinned, if it can stand there: a tap
   * on it and the HUD's button both come here. One that cannot stays in
   * hand, to be moved to where it can. */
  buildPinned(): void {
    const pin = placingPin();
    const type = placing();
    if (pin && type !== null && this.#problemAt(type, pin) === null) {
      this.#build(pin, false);
    }
  }

  /** Order the building in hand built on this site, as it stands now. */
  #build(site: {x: number; y: number}, keepArmed: boolean): void {
    const building = placing();
    if (building === null) return;
    const angle = placingAngle();
    this.#init.send([
      {
        kind: CommandKind.build,
        building,
        x: site.x,
        y: site.y,
        facing: facingOfAngle(angle),
        angle,
      },
    ]);
    setPlacingPin(null);
    if (!keepArmed) setPlacing(null);
  }

  /** Spend the armed order here. It is spent or it is not, and it disarms
   * either way. */
  #spend(mode: OrderMode, px: number, py: number, queue: boolean): void {
    const aim = this.#aimAt(px, py);
    if (aim) {
      this.#give(armedOrder(mode, this.#squad(), aim, queue), px, py);
    }
    this.arm(null);
  }

  #down(e: PointerEvent): void {
    // A second finger belongs to the camera, and calls off the first.
    if (e.pointerType === 'touch' && !e.isPrimary) {
      this.#abort();
      return;
    }
    // The mouse has taken over from a half-typed chord. The middle button
    // only moves the camera.
    if (e.button === 0 || e.button === 2) setBuildChord(null);
    const mode = orderMode();
    if (e.button === 2) {
      // A building being turned is let go of, and stays in hand.
      if (this.#turning) {
        this.#abort();
        return;
      }
      if (mode !== null) this.arm(null);
      else if (placing() !== null) setPlacing(null);
      else if (this.#movable()) {
        this.#dropMove();
        capturePointer(this.#init.canvas, e);
        const b = this.#movable()!;
        this.#startMoving(b.id, 2, {dx: 0, dy: 0}, e.clientX, e.clientY);
      } else {
        const aim = this.#aimAt(e.clientX, e.clientY);
        if (!aim) return;
        this.#give(
          rightClickOrder(this.#squad(), aim, e.shiftKey),
          e.clientX,
          e.clientY,
        );
      }
      return;
    }
    if (e.button !== 0) return;
    if (mode !== null) {
      // A finger may be starting a drag, so it takes the spot on release.
      if (e.pointerType === 'touch') {
        this.#aimingTouch = {x: e.clientX, y: e.clientY};
      } else this.#spend(mode, e.clientX, e.clientY, e.shiftKey);
      return;
    }
    if (placing() !== null) {
      // A finger's drag is the camera's with a building in hand too, and
      // its tap pins the building; on the one it has pinned, it turns it.
      const finger = e.pointerType === 'touch';
      const pin = finger ? this.#pinAt(e.clientX, e.clientY) : null;
      if (finger && !pin) this.#aimingTouch = {x: e.clientX, y: e.clientY};
      else this.#startTurning(e, pin);
      return;
    }
    // A second button during a move is nothing.
    if (this.#moving) return;
    capturePointer(this.#init.canvas, e);
    // A finger's drag is the camera's, unless the band was armed for it.
    const finger = e.pointerType === 'touch';
    this.#press = {x: e.clientX, y: e.clientY, band: !finger || bandArm()};
    this.#claimDrag();
    const grip = finger ? null : this.#ringAt(e.clientX, e.clientY);
    this.#onRing = grip && {id: this.#movable()!.id, ...grip};
  }

  #move(e: PointerEvent): void {
    this.#pointer = {x: e.clientX, y: e.clientY};
    this.#hovering = e.pointerType !== 'touch';
    if (this.#turning) {
      this.#turn(e);
      return;
    }
    if (this.#moving) return;
    this.#overRing =
      !this.#press && this.#hovering
        ? this.#ringAt(e.clientX, e.clientY) !== null
        : false;
    const ring = this.#onRing;
    if (ring && this.#press) {
      const {x, y} = this.#press;
      if (Math.hypot(e.clientX - x, e.clientY - y) <= CLICK_SLOP) return;
      this.#onRing = null;
      this.#endBand();
      this.#lastClick = null;
      this.#startMoving(ring.id, 0, ring, e.clientX, e.clientY);
      return;
    }
    if (!this.#press?.band) return;
    const {x, y} = this.#press;
    this.#band.hidden = false;
    Object.assign(this.#band.style, {
      left: `${Math.min(x, e.clientX)}px`,
      top: `${Math.min(y, e.clientY)}px`,
      width: `${Math.abs(e.clientX - x)}px`,
      height: `${Math.abs(e.clientY - y)}px`,
    });
  }

  #endBand(): void {
    this.#press = null;
    this.#band.hidden = true;
    this.#claimDrag();
  }

  /** The gesture was taken away: nothing it was building up happens. */
  #abort(): void {
    this.#dropMove();
    if (this.#turning) {
      setPlacingAngle(this.#turning.was);
      this.#setTurning(null);
    }
    this.#aimingTouch = null;
    this.#endBand();
  }

  #up(e: PointerEvent): void {
    if (this.#moving && e.button === this.#moving.button) {
      this.#putArea(e.clientX, e.clientY);
      return;
    }
    if (e.button !== 0) return;
    this.#onRing = null;
    if (this.#turning) {
      if (e.pointerType === 'touch') {
        // A finger that has turned its pinned building leaves it there to
        // be seen: its tap builds it.
        const {dragged} = this.#turning;
        this.#setTurning(null);
        if (!dragged) this.buildPinned();
      } else this.#putDown(e.shiftKey);
      return;
    }
    const aiming = this.#aimingTouch;
    if (aiming) {
      this.#aimingTouch = null;
      const travelled = Math.hypot(e.clientX - aiming.x, e.clientY - aiming.y);
      if (travelled > TOUCH_SLOP) return;
      const mode = orderMode();
      if (mode !== null) this.#spend(mode, e.clientX, e.clientY, false);
      else this.#pinTo(e.clientX, e.clientY);
      return;
    }
    const press = this.#press;
    if (!press) return;
    this.#endBand();
    const finger = e.pointerType === 'touch';
    const still =
      Math.hypot(e.clientX - press.x, e.clientY - press.y) <=
      (finger ? TOUCH_SLOP : CLICK_SLOP);
    // Armed for one drag, which this was, or a tap in its place.
    if (finger && press.band) setBandArm(false);
    if (!still && press.band) {
      // A band is not the first half of a double click or a second tap.
      this.#lastClick = null;
      this.#lastTap = null;
      const caught = this.#init.view
        .unitsInRect(press.x, press.y, e.clientX, e.clientY)
        .filter(id => this.#isOwn(id));
      this.#select(combine(selectedUnits(), caught, e.shiftKey, false), -1);
      return;
    }
    if (finger) {
      if (still) this.#tap(e.clientX, e.clientY);
      return;
    }
    const at = this.#init.view.pick(e.clientX, e.clientY);
    if (at && at.unitId >= 0 && this.#isOwn(at.unitId)) {
      this.#pickOwn(
        at.unitId,
        e.clientX,
        e.clientY,
        DOUBLE_CLICK_PX,
        e.shiftKey,
      );
      return;
    }
    this.#lastClick = null;
    // Shift on empty ground keeps what is selected.
    if (e.shiftKey) return;
    this.#select(
      [],
      at && this.#init.mirror.buildings.has(at.buildingId) ? at.buildingId : -1,
    );
  }

  /** A click or a tap on one of yours: it alone, or, the second time, all of
   * its kind in view. */
  #pickOwn(
    id: EntityId,
    x: number,
    y: number,
    radius: number,
    shift: boolean,
  ): void {
    const now = performance.now();
    const last = this.#lastClick;
    const again =
      last?.id === id &&
      now - last.at < REPEAT_MS &&
      Math.hypot(x - last.x, y - last.y) <= radius;
    this.#lastClick = {id, at: now, x, y};
    if (!again) {
      this.#select(combine(selectedUnits(), [id], shift, true), -1);
      return;
    }
    const kind = this.#kindOf(id);
    const alike = this.#init.view
      .unitsInRect(0, 0, window.innerWidth, window.innerHeight)
      .filter(other => this.#isOwn(other) && this.#kindOf(other) === kind);
    // The one clicked comes along even if its middle is just off the screen.
    this.#select(combine(selectedUnits(), [...alike, id], shift, false), -1);
  }

  /** One finger for everything: a tap on one of yours selects it, on your
   * building opens it, and anywhere else sends the selected people there. */
  #tap(px: number, py: number): void {
    const {view, mirror} = this.#init;
    const at = view.pick(px, py);
    if (!at) return;
    if (at.unitId >= 0 && this.#isOwn(at.unitId)) {
      this.#lastTap = null;
      this.#pickOwn(at.unitId, px, py, DOUBLE_TAP_PX, false);
      return;
    }
    this.#lastClick = null;
    // Your own building outranks the order, or the buildings could only be
    // opened by first letting the squad go.
    if (mirror.buildings.get(at.buildingId)?.owner === myPlayerId()) {
      this.#lastTap = null;
      this.#select([], at.buildingId);
      return;
    }
    if (this.#init.canOrder) {
      const tap = {px, py, at: performance.now()};
      const sent = tapOrder(this.#squad(), this.#lastTap, tap, () =>
        this.#aimAt(px, py),
      );
      if (sent) {
        this.#lastTap = sent.last;
        this.#give(sent.order, px, py);
        return;
      }
    }
    this.#select([], -1);
  }

  #key(e: KeyboardEvent): void {
    // Chords with Meta or Alt are the browser's; Ctrl is ours only with a
    // number.
    if (typingInto(e.target) || e.metaKey || e.altKey || e.isComposing) return;
    // A dialog over the match keeps its keys, Escape and Space among them.
    if (inDialog(e.target)) return;
    const digit = keyDigit(e);
    if (digit !== null) {
      // A number is a control group, chord or no chord.
      setBuildChord(null);
      e.preventDefault();
      const selection = {
        unitIds: selectedUnits(),
        buildingId: selectedBuilding()?.id ?? -1,
      };
      if (e.ctrlKey) this.#groups.assign(digit, selection);
      else if (e.shiftKey) this.#groups.add(digit, selection);
      else if (!e.repeat) this.recall(digit);
      this.#publish();
      return;
    }
    if (e.ctrlKey) return;
    // `key` too: some input paths leave `code` empty, and Escape is how every
    // mode is left.
    if (e.code === 'Escape' || e.key === 'Escape') {
      // An open window takes it: the browser closes the window.
      if (windowIsOpen()) return;
      // Not on a repeat: a key held down is the browser's way out.
      if (!this.back() && !e.repeat) leaveFullscreen();
    } else if (e.code === 'Space') {
      // A focused button answers Space by itself.
      if (e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      this.#init.togglePause();
    } else {
      const letter = keyLetter(e);
      // Shift, an arrow and the like leave a chord as it is.
      if (letter === '') return;
      const chord = buildChord();
      if (chord || (letter === BUILD_CHORD_KEY && this.#init.canOrder)) {
        e.preventDefault();
        // A key held a moment too long is one press.
        if (e.repeat) return;
        if (chord) this.#chordKey(chord, letter);
        else setBuildChord({tab: null});
        return;
      }
      if (letter === ROTATE_KEY && placing() !== null) {
        if (!e.repeat) rotatePlacing();
        return;
      }
      const turn = TURN_KEYS[letter];
      if (turn !== undefined) {
        e.preventDefault();
        // Held, it goes on turning a step at a time.
        if (turn === 0) {
          if (this.#init.faceHome) this.#init.faceHome();
          else this.#init.view.faceStart();
        } else this.#init.view.turn(turn);
        return;
      }
      if (letter === SEND_OUT_KEY) {
        if (!e.repeat) this.sendOut();
        return;
      }
      if (selectedUnits().length === 0) return;
      const mode = (Object.keys(ORDER_KEYS) as OrderMode[]).find(
        m => ORDER_KEYS[m] === letter,
      );
      if (mode !== undefined) this.arm(mode);
      else if (letter === SPEAR_WALL_KEY) this.spearWall();
      else if (letter === CHARGE_KEY) this.charge();
      else if (letter === HOLD_KEY) this.hold();
      else if (letter === STOP_KEY) this.stop();
    }
  }

  /** The next letter of a build chord. A building or a letter that means
   * nothing ends it. */
  #chordKey(chord: BuildChord, letter: string): void {
    const step = chordStep(chord, letter);
    if (step.kind === 'tab') {
      // A tab the mission leaves empty is not there to be opened.
      if (menuBuildings(step.tab, standingNow().mission).length === 0) {
        setBuildChord(null);
        this.#say(`${buildTab(step.tab).name}: ${NOT_IN_MISSION}`);
        return;
      }
      setMenuTab(step.tab);
      setBuildChord({tab: step.tab});
    } else if (step.kind === 'restart') setBuildChord({tab: null});
    else {
      setBuildChord(null);
      if (step.kind === 'building') this.#pickBuilding(step.building);
    }
  }

  #say(notice: string): void {
    // Cleared first: the same line twice must show twice.
    setNotice('');
    setNotice(notice);
  }

  /** Pick a building up to be placed, under the same lock as its card. A
   * locked one says why, and what was in hand stays. */
  #pickBuilding(type: BuildingTypeId): void {
    const def = buildingDef(type);
    const lock = buildingLock(def, standingNow());
    if (lock !== null) {
      this.#say(`${def.name}: ${lock}`);
      return;
    }
    this.arm(null);
    this.#lastTap = null;
    setPlacing(type);
  }
}

/** The angle that turns a building's door toward a pointer this far from its
 * middle, in tiles: near a quarter turn, that quarter, and always a quarter
 * for one the water holds square. */
function dragAngle(type: BuildingTypeId, dx: number, dy: number): number {
  const steps = (Math.atan2(dx, dy) / (2 * Math.PI)) * ANGLE_STEPS;
  const angle = (Math.round(steps) + ANGLE_STEPS) % ANGLE_STEPS;
  const quarter = Math.round(angle / QUARTER_STEPS) * QUARTER_STEPS;
  const near = !turnsFreely(type) || Math.abs(angle - quarter) <= QUARTER_SNAP;
  return near ? quarter % ANGLE_STEPS : angle;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function inDialog(target: EventTarget | null): boolean {
  return (
    typeof Element !== 'undefined' &&
    target instanceof Element &&
    target.closest('dialog') !== null
  );
}
