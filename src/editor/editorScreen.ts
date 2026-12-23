/**
 * The map editor screen: the match's world view over an authored map, with
 * no sim: paint, move starts, undo, check, save and play-test.
 */
import {createEffect, createRoot} from 'solid-js';
import {LOAD_PENDING} from '../account/activeAccount';
import {goto} from '../platform/router';
import type {Screen} from '../platform/screen';
import {stashSet} from '../platform/stash';
import type {BuildingSnap} from '../protocol/messages';
import {SAB_BYTES, SabReader} from '../protocol/sabLayout';
import {previewBuilding} from '../protocol/snapshot';
import {loadWholeArt} from '../render/art/gameArt';
import {createMatchView} from '../render/matchView';
import {MAP_SIZE_BY_SEATS} from '../sim/defs/mapGen';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import type {StartSpot} from '../sim/map';
import {serializeWorld} from '../sim/save';
import {artFailed} from '../ui/fatalScreen';
import {hideLoading, showLoading} from '../ui/loadingScreen';
import {analyse, siteTiles, sitesFor, type SiteKind} from './analysis';
import {applyStroke, levelTarget} from './brush';
import {
  createBlankMap,
  createGeneratedMap,
  validateForPlay,
  type EditorMapState,
} from './editorMap';
import {mountEditorPanel} from './EditorPanel';
import {exportName, matchesSlot} from './files';
import {parseEditorMap, serializeEditorMap} from './format';
import {EditorHistory} from './history';
import {editorOverlay} from './overlay';
import {worldFromEditor} from './playWorld';
import {groundToScreen} from './project';
import {copyToAllSeats, setSeats, shapeToTerrain} from './reshape';
import {
  deleteMap,
  loadBoundName,
  loadDraft,
  loadMap,
  saveBoundName,
  saveDraft,
  saveMapAs,
} from './storage';
import {moveStart} from './symmetry';
import {CHOICES, MAX_RADIUS} from './tools';
import {createEditorUi, type EditorUi} from './uiState';

export interface PlayOptions {
  /** Who sits at the other seats: the computer, or nobody. */
  opponents: 'computer' | 'idle';
  seed: number;
}

/** What the panel can ask of the screen. Those that return words return
 * what to tell the author. */
export interface EditorHooks {
  newMap(size: number, players: number): void;
  generate(size: number, players: number, seed: number): void;
  rename(name: string): void;
  undo(): void;
  redo(): void;
  save(): string;
  open(slot: string): string;
  remove(slot: string): void;
  exportFile(): void;
  importFile(file: File): Promise<string>;
  setSeats(players: number): void;
  /** Turn one seat's share of the map onto every other seat's. */
  copySeat(seat: number): void;
  shapeHeights(): void;
  /** Bring a seat's start into view, close up. */
  showSeat(seat: number): void;
  /** Zoom out until the whole map is in view. */
  showWholeMap(): void;
  /** Start a match on this map; returns why not, if it cannot. */
  play(options: PlayOptions): string;
  leave(): void;
}

/** How long after the last change the checks wait. */
const CHECK_DELAY_MS = 250;
/** The camera distance "Show" brings a start to. */
const SEAT_VIEW_DISTANCE = 34;
/** The view clamps this to the distance that takes in the whole map. */
const WHOLE_MAP = Number.MAX_SAFE_INTEGER;

/** The starts, shown as the headquarters a match would stand on them. */
function startMarkers(state: EditorMapState): Map<number, BuildingSnap> {
  return new Map(
    state.starts.map((start, seat) => [
      seat,
      previewBuilding(
        seat,
        BuildingTypeId.headquarters,
        seat,
        start.x,
        start.y,
      ),
    ]),
  );
}

/** How far from a headquarters' middle a click still takes hold of it: its
 * walls stand above the ground, so its roof is a tile or two off it. */
const GRAB_REACH = 3;

/** The start nearest a point and within reach of it, or -1. */
function startNear(starts: readonly StartSpot[], x: number, y: number): number {
  let best = -1;
  let nearest = GRAB_REACH;
  starts.forEach((s, seat) => {
    const d = Math.hypot(s.x + 1.5 - x, s.y + 1.5 - y);
    if (d <= nearest) {
      nearest = d;
      best = seat;
    }
  });
  return best;
}

export async function mountEditor(canvas: HTMLCanvasElement): Promise<Screen> {
  const claim = showLoading();
  const art = await loadWholeArt().catch(artFailed);
  const draft = loadDraft();
  let state =
    draft ?? createBlankMap({size: MAP_SIZE_BY_SEATS[2]!, players: 2});
  /** The slot Save writes to. */
  let slot = draft ? loadBoundName() : null;
  let unsaved = draft !== null && !matchesSlot(state, slot);
  const history = new EditorHistory();
  /** The seat whose headquarters is being dragged, or -1. */
  let dragging = -1;
  let pointer: {x: number; y: number} | null = null;
  /** The pointer that paints or moves a start. Another finger that comes
   * down meanwhile has no part in it, and the camera is held from both. */
  let hand: number | null = null;
  /** The stroke in hand: where it began, where it has got to, the height
   * the level tool keeps to, and whether undo has been given a step. */
  let stroke: {
    anchor: {x: number; y: number};
    last: {x: number; y: number};
    target: number;
    recorded: boolean;
  } | null = null;

  const facts = () => ({
    name: state.name,
    size: state.map.play,
    players: state.players,
    slot,
    unsaved,
    canUndo: history.canUndo(),
    canRedo: history.canRedo(),
  });
  const ui: EditorUi = createEditorUi(facts());
  const publish = (): void => void ui.setFacts(facts());

  let current = canvas;
  const markers = startMarkers(state);
  const units = new SabReader(new ArrayBuffer(SAB_BYTES));
  const open = () => {
    const world = {map: state.map, buildings: markers};
    const view = createMatchView({
      canvas: current,
      world,
      art,
      units,
      viewer: 0,
      wholeMapZoom: true,
    });
    view.focusOn(state.map.size / 2, state.map.size / 2);
    view.setDistance(WHOLE_MAP);
    return view;
  };
  let view = open();
  await view.ready.catch((error: unknown) => {
    view.dispose();
    artFailed(error);
  });
  hideLoading(claim);

  /** The tiles the site view marks, worked out when first wanted after the
   * map changes. */
  let sites: {kind: SiteKind; tiles: number[]} | null = null;
  const sitesShown = (): readonly number[] => {
    const kind = ui.siteView();
    if (kind === null) return [];
    if (sites?.kind !== kind) {
      sites = {kind, tiles: siteTiles(state.map.size, sitesFor(state, kind))};
    }
    return sites.tiles;
  };
  /** The overlay is rebuilt once a frame at the most. */
  let overlayStale = true;
  const redrawOverlay = (): void => void (overlayStale = true);
  const stopWatching = createRoot(dispose => {
    createEffect(() => {
      ui.choice();
      ui.radius();
      ui.folds();
      ui.siteView();
      redrawOverlay();
    });
    return dispose;
  });

  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  const check = (): void => {
    clearTimeout(checkTimer);
    checkTimer = setTimeout(() => {
      // Not in the middle of a stroke, which it would make stutter.
      if (stroke || dragging >= 0) return check();
      ui.setReport(analyse(state));
      sites = null;
      redrawOverlay();
    }, CHECK_DELAY_MS);
  };

  /** The starts moved: redraw their headquarters. */
  const refreshMarkers = (): void => {
    markers.clear();
    for (const [id, marker] of startMarkers(state)) markers.set(id, marker);
    view.update({tiles: [], allTiles: false, buildings: true});
  };

  const changed = (tiles: readonly number[]): void => {
    view.update({tiles, allTiles: false, buildings: false});
    redrawOverlay();
  };

  /** The map has been edited: keep it, and look it over again. */
  const edited = (): void => {
    unsaved = true;
    saveDraft(state);
    publish();
    check();
  };

  /** A new map is a new set of buffers, so the view is rebuilt. */
  const replace = (next: EditorMapState, from: string | null): void => {
    state = next;
    slot = from;
    unsaved = false;
    stroke = null;
    dragging = -1;
    hand = null;
    sites = null;
    history.clear();
    view.dispose();
    markers.clear();
    for (const [id, marker] of startMarkers(state)) markers.set(id, marker);
    const fresh = current.cloneNode(false) as HTMLCanvasElement;
    current.replaceWith(fresh);
    current = fresh;
    listen();
    view = open();
    redrawOverlay();
    saveDraft(state);
    saveBoundName(slot);
    ui.setFolds(Math.max(1, state.players));
    publish();
    ui.setReport({checks: [], metrics: []});
    check();
  };

  let listeners = new AbortController();
  const listen = (): void => {
    listeners.abort();
    listeners = new AbortController();
    const {signal} = listeners;
    const apply = (at: {x: number; y: number}): void => {
      if (dragging >= 0) {
        const to = {x: Math.floor(at.x) - 1, y: Math.floor(at.y) - 1};
        const from = state.starts[dragging]!;
        if (to.x === from.x && to.y === from.y) return;
        state.starts = moveStart(
          state.starts,
          dragging,
          to,
          state.map.size,
          ui.folds(),
        );
        refreshMarkers();
        return;
      }
      const {tool} = ui.choice();
      if (!stroke || tool.kind === 'start') return;
      // Undo gets its step before the first change, and none for a stroke
      // that changes nothing.
      if (!stroke.recorded) history.record(state);
      const tiles = applyStroke(
        state,
        tool,
        stroke.last.x,
        stroke.last.y,
        at.x,
        at.y,
        {
          radius: ui.radius(),
          folds: ui.folds(),
          anchor: stroke.anchor,
          target: stroke.target,
        },
      );
      stroke.last = {x: at.x, y: at.y};
      if (tiles.length === 0) {
        if (!stroke.recorded) history.forget();
        return;
      }
      stroke.recorded = true;
      changed(tiles);
    };
    current.addEventListener(
      'pointerdown',
      e => {
        if (e.button !== 0 || hand !== null) return;
        const at = view.pick(e.clientX, e.clientY);
        if (!at) return;
        if (ui.choice().tool.kind === 'start') {
          dragging = startNear(state.starts, at.x, at.y);
          if (dragging < 0) return;
          history.record(state);
        } else {
          stroke = {
            anchor: {x: at.x, y: at.y},
            last: {x: at.x, y: at.y},
            target: levelTarget(state, at),
            recorded: false,
          };
        }
        hand = e.pointerId;
        current.setPointerCapture(e.pointerId);
        // A finger that paints or moves a start does not drag the map too.
        view.holdCamera(true);
        apply(at);
      },
      {signal},
    );
    current.addEventListener(
      'pointermove',
      e => {
        if (hand !== null && e.pointerId !== hand) return;
        const at = view.pick(e.clientX, e.clientY);
        pointer = at;
        redrawOverlay();
        if (at) apply(at);
      },
      {signal},
    );
    /** The stroke is over, however it ended: nothing if there is none. */
    const letGo = (): void => {
      if (hand === null) return;
      const did = stroke?.recorded === true || dragging >= 0;
      stroke = null;
      dragging = -1;
      hand = null;
      view.holdCamera(false);
      if (did) edited();
    };
    const release = (e: PointerEvent): void => {
      if (e.pointerId === hand) letGo();
    };
    current.addEventListener('pointerup', release, {signal});
    current.addEventListener('pointercancel', release, {signal});
    // The browser took the capture without a pointerup.
    current.addEventListener('lostpointercapture', release, {signal});
    // A pointerup never comes to a page that is no longer looked at.
    window.addEventListener('blur', letGo, {signal});
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) letGo();
      },
      {signal},
    );
    current.addEventListener(
      'pointerleave',
      () => {
        pointer = null;
        redrawOverlay();
      },
      {signal},
    );
  };
  listen();

  /** A change made all at once, as one step of undo. */
  const wholeEdit = (edit: () => readonly number[]): void => {
    history.record(state);
    const seats = JSON.stringify([state.players, state.starts]);
    const tiles = edit();
    if (
      tiles.length === 0 &&
      seats === JSON.stringify([state.players, state.starts])
    ) {
      history.forget();
      publish();
      return;
    }
    changed(tiles);
    refreshMarkers();
    edited();
  };

  const step = (result: {tiles: number[]; starts: boolean} | null): void => {
    if (!result) return;
    changed(result.tiles);
    refreshMarkers();
    if (ui.facts().players !== state.players) ui.setFolds(state.players);
    edited();
  };

  const hooks: EditorHooks = {
    newMap: (size, players) => replace(createBlankMap({size, players}), null),
    generate: (size, players, seed) =>
      replace(createGeneratedMap({size, players, seed}), null),
    rename(name) {
      state.name = name;
      edited();
    },
    undo: () => step(history.undo(state)),
    redo: () => step(history.redo(state)),
    save() {
      const name = state.name.trim();
      if (!name) return 'Name the map first.';
      state.name = name;
      if (!saveMapAs(name, state)) {
        return 'Could not save: the browser’s storage is full.';
      }
      slot = name;
      unsaved = false;
      saveDraft(state);
      saveBoundName(slot);
      publish();
      return `Saved “${name}”.`;
    },
    open(name) {
      const loaded = loadMap(name);
      if (!loaded) return `Could not open “${name}”.`;
      replace(loaded, name);
      return `Opened “${name}”.`;
    },
    remove(name) {
      deleteMap(name);
      if (slot === name) {
        slot = null;
        unsaved = true;
        saveBoundName(null);
      }
      publish();
    },
    exportFile() {
      const link = document.createElement('a');
      const url = URL.createObjectURL(
        new Blob([serializeEditorMap(state)], {type: 'application/json'}),
      );
      link.href = url;
      link.download = exportName(state.name);
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },
    async importFile(file) {
      try {
        // A file is no slot: the first Save says where it goes.
        replace(parseEditorMap(await file.text()), null);
        return `Imported “${state.name}”.`;
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    },
    setSeats(players) {
      wholeEdit(() => {
        setSeats(state, players);
        return [];
      });
      ui.setFolds(state.players);
    },
    copySeat: seat => wholeEdit(() => copyToAllSeats(state, seat)),
    shapeHeights: () => wholeEdit(() => shapeToTerrain(state)),
    showSeat(seat) {
      const start = state.starts[seat];
      if (!start) return;
      view.setDistance(SEAT_VIEW_DISTANCE);
      view.focusOn(start.x + 1.5, start.y + 1.5);
    },
    showWholeMap() {
      view.focusOn(state.map.size / 2, state.map.size / 2);
      view.setDistance(WHOLE_MAP);
    },
    play({opponents, seed}) {
      const problems = validateForPlay(state);
      if (problems.length > 0) return problems.join('; ');
      saveDraft(state);
      const world = worldFromEditor(state, {
        seed,
        players: state.starts.map((_, seat) => ({
          kind:
            seat > 0 && opponents === 'computer'
              ? PlayerKind.ai
              : PlayerKind.human,
        })),
      });
      // The match screen picks the world up from here, as it would a save.
      stashSet('session', LOAD_PENDING, serializeWorld(world));
      goto('/', {force: true});
      return '';
    },
    leave: () => goto('/', {force: true}),
  };

  const onKey = (e: KeyboardEvent): void => {
    if (e.altKey || document.querySelector('dialog[open]')) return;
    // A slider takes no letters, so the shortcuts work over one.
    const typing =
      (e.target instanceof HTMLInputElement && e.target.type !== 'range') ||
      e.target instanceof HTMLSelectElement;
    const command = e.metaKey || e.ctrlKey;
    if (command && e.code === 'KeyS') {
      e.preventDefault();
      // A name still being typed takes effect first.
      if (e.target instanceof HTMLInputElement) e.target.blur();
      // The panel asks first where this would replace another map.
      document.getElementById('editor-save')?.click();
      return;
    }
    if (typing) return;
    if (command) {
      if (e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) hooks.redo();
        else hooks.undo();
      } else if (e.code === 'KeyY') {
        e.preventDefault();
        hooks.redo();
      }
      return;
    }
    const key = e.key.toUpperCase();
    const picked = CHOICES.find(c => c.key === key);
    if (picked) ui.setChoice(picked);
    else if (key === '[') ui.setRadius(r => Math.max(0, r - 1));
    else if (key === ']') ui.setRadius(r => Math.min(MAX_RADIUS, r + 1));
    else if (key === '0') hooks.showWholeMap();
    else if (key === 'H') ui.setHidden(h => !h);
    else if (key === 'K') {
      ui.setFolds(f => (f > 1 ? 1 : Math.max(2, state.players)));
    }
  };
  window.addEventListener('keydown', onKey);

  const unmountPanel = mountEditorPanel(
    document.getElementById('ui')!,
    hooks,
    ui,
  );
  check();

  /** Keep each seat's name over its headquarters as the view moves. */
  let labelsAt = '';
  const placeLabels = (): void => {
    const toScreen = groundToScreen(view.viewCorners());
    const labels = state.starts.map(s =>
      toScreen({x: s.x + 1.5, y: s.y + 1.5}),
    );
    const at = labels.map(p => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).join();
    if (at === labelsAt) return;
    labelsAt = at;
    ui.setLabels(labels);
  };

  let frame = requestAnimationFrame(function loop() {
    if (overlayStale) {
      overlayStale = false;
      view.setDebugOverlay(
        editorOverlay({
          map: state.map,
          tool: ui.choice().tool,
          folds: ui.folds(),
          radius: ui.radius(),
          pointer,
          sites: sitesShown(),
        }),
      );
    }
    view.frame(performance.now());
    placeLabels();
    frame = requestAnimationFrame(loop);
  });
  const onResize = (): void => view.resize();
  window.addEventListener('resize', onResize);

  return {
    key: 'editor',
    dispose() {
      cancelAnimationFrame(frame);
      clearTimeout(checkTimer);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      listeners.abort();
      stopWatching();
      unmountPanel();
      view.dispose();
      current.replaceWith(current.cloneNode(false));
    },
  };
}
