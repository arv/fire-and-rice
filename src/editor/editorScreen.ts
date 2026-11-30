/**
 * The map editor screen: the match's world view over an authored map, with
 * no sim: paint, move starts, undo, slots, export, import and play-test.
 */
import {goto} from '../app/router';
import type {Screen} from '../app/screen';
import {stashSet} from '../app/stash';
import type {BuildingSnap} from '../protocol/messages';
import {SAB_BYTES, SabReader} from '../protocol/sabLayout';
import {previewBuilding} from '../protocol/snapshot';
import {createMatchView} from '../render/matchView';
import {MAP_SIZE_BY_SEATS} from '../sim/defs/mapGen';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import type {StartSpot} from '../sim/map';
import {serializeWorld} from '../sim/save';
import {applyStroke, type BrushOptions, type Tool} from './brush';
import {
  createBlankMap,
  createGeneratedMap,
  validateForPlay,
  type EditorMapState,
} from './editorMap';
import {mountEditorPanel} from './EditorPanel';
import {parseEditorMap, serializeEditorMap} from './format';
import {EditorHistory} from './history';
import {editorOverlay} from './overlay';
import {worldFromEditor} from './playWorld';
import {loadDraft, loadMap, saveDraft, saveMapAs} from './storage';
import {moveStart} from './symmetry';

/** A brush, or dragging a headquarters to a new start. */
export type EditorTool = Tool | {kind: 'start'};

/** What the panel can ask of the screen. */
export interface EditorHooks {
  setTool(tool: EditorTool): void;
  setBrush(brush: BrushOptions): void;
  newMap(size: number, players: number): void;
  generate(size: number, players: number, seed: number): void;
  /** The map's name, side and seats, for the panel to show. */
  describe(): {name: string; size: number; players: number};
  undo(): void;
  redo(): void;
  save(name: string): string;
  open(name: string): string;
  exportFile(): void;
  importFile(file: File): Promise<string>;
  /** Start a match on this map; returns why not, if it cannot. */
  play(): string;
  leave(): void;
}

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
  let state =
    loadDraft() ?? createBlankMap({size: MAP_SIZE_BY_SEATS[2]!, players: 2});
  let tool: EditorTool = {kind: 'terrain', terrain: Terrain.water};
  let brush: BrushOptions = {radius: 3, folds: Math.max(1, state.players)};
  const history = new EditorHistory();
  /** The seat whose headquarters is being dragged, or -1. */
  let dragging = -1;
  let pointer: {x: number; y: number} | null = null;
  /** Where the stroke in hand began, and where it has got to. */
  let stroke: {
    anchor: {x: number; y: number};
    last: {x: number; y: number};
  } | null = null;

  let current = canvas;
  const markers = startMarkers(state);
  const units = new SabReader(new ArrayBuffer(SAB_BYTES));
  const open = () => {
    const world = {map: state.map, buildings: markers};
    const view = createMatchView({
      canvas: current,
      world,
      units,
      viewer: 0,
      wholeMapZoom: true,
    });
    view.focusOn(state.map.size / 2, state.map.size / 2);
    return view;
  };
  let view = open();

  const showCursor = (): void => {
    view.setDebugOverlay(
      editorOverlay(
        state.map.size,
        brush.folds,
        tool.kind === 'start' ? 1.5 : brush.radius,
        pointer,
      ),
    );
  };

  /** The starts moved: redraw their headquarters. */
  const refreshMarkers = (): void => {
    markers.clear();
    for (const [id, marker] of startMarkers(state)) markers.set(id, marker);
    view.update({tiles: [], allTiles: false, buildings: true});
  };

  /** A new map is a new set of buffers, so the view is rebuilt. */
  const replace = (next: EditorMapState): void => {
    state = next;
    history.clear();
    view.dispose();
    markers.clear();
    for (const [id, marker] of startMarkers(state)) markers.set(id, marker);
    const fresh = current.cloneNode(false) as HTMLCanvasElement;
    current.replaceWith(fresh);
    current = fresh;
    listen();
    view = open();
    showCursor();
    saveDraft(state);
  };

  const changed = (tiles: readonly number[]): void => {
    view.update({tiles, allTiles: false, buildings: false});
  };

  let listeners = new AbortController();
  const listen = (): void => {
    listeners.abort();
    listeners = new AbortController();
    const {signal} = listeners;
    const apply = (at: {x: number; y: number}): void => {
      if (dragging >= 0) {
        const to = {x: Math.floor(at.x) - 1, y: Math.floor(at.y) - 1};
        state.starts = moveStart(
          state.starts,
          dragging,
          to,
          state.map.size,
          brush.folds,
        );
        refreshMarkers();
        return;
      }
      if (!stroke || tool.kind === 'start') return;
      changed(
        applyStroke(state, tool, stroke.last.x, stroke.last.y, at.x, at.y, {
          ...brush,
          anchor: stroke.anchor,
        }),
      );
      stroke.last = {x: at.x, y: at.y};
    };
    current.addEventListener(
      'pointerdown',
      e => {
        if (e.button !== 0) return;
        const at = view.pick(e.clientX, e.clientY);
        if (!at) return;
        if (tool.kind === 'start') {
          dragging = startNear(state.starts, at.x, at.y);
          if (dragging < 0) return;
          history.record(state);
        } else {
          history.record(state);
          stroke = {anchor: {x: at.x, y: at.y}, last: {x: at.x, y: at.y}};
        }
        current.setPointerCapture(e.pointerId);
        apply(at);
      },
      {signal},
    );
    current.addEventListener(
      'pointermove',
      e => {
        const at = view.pick(e.clientX, e.clientY);
        pointer = at;
        showCursor();
        if (at) apply(at);
      },
      {signal},
    );
    const release = (): void => {
      if (stroke || dragging >= 0) saveDraft(state);
      stroke = null;
      dragging = -1;
    };
    current.addEventListener('pointerup', release, {signal});
    current.addEventListener('pointercancel', release, {signal});
    current.addEventListener(
      'pointerleave',
      () => {
        pointer = null;
        showCursor();
      },
      {signal},
    );
  };
  listen();
  showCursor();

  const step = (result: {tiles: number[]; starts: boolean} | null): void => {
    if (!result) return;
    changed(result.tiles);
    if (result.starts) refreshMarkers();
    saveDraft(state);
  };

  const onKey = (e: KeyboardEvent): void => {
    if (!(e.metaKey || e.ctrlKey) || e.code !== 'KeyZ') return;
    if (e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    step(e.shiftKey ? history.redo(state) : history.undo(state));
  };
  window.addEventListener('keydown', onKey);

  const hooks: EditorHooks = {
    setTool: next => {
      tool = next;
      showCursor();
    },
    setBrush: next => {
      brush = next;
      showCursor();
    },
    newMap: (size, players) => replace(createBlankMap({size, players})),
    generate: (size, players, seed) =>
      replace(createGeneratedMap({size, players, seed})),
    describe: () => ({
      name: state.name,
      size: state.map.play,
      players: state.players,
    }),
    undo: () => step(history.undo(state)),
    redo: () => step(history.redo(state)),
    save(name) {
      if (!name.trim()) return 'Name the map first.';
      state.name = name.trim();
      saveDraft(state);
      return saveMapAs(state.name, state) ? 'Saved.' : 'Could not save.';
    },
    open(name) {
      const loaded = loadMap(name);
      if (!loaded) return 'No such map.';
      replace(loaded);
      return `Opened ${name}.`;
    },
    exportFile() {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(
        new Blob([serializeEditorMap(state)], {type: 'application/json'}),
      );
      link.download = `${state.name}.map.json`;
      link.click();
      URL.revokeObjectURL(link.href);
    },
    async importFile(file) {
      try {
        replace(parseEditorMap(await file.text()));
        return 'Imported.';
      } catch (err) {
        return err instanceof Error ? err.message : String(err);
      }
    },
    play() {
      const problems = validateForPlay(state);
      if (problems.length > 0) return problems.join('; ');
      saveDraft(state);
      const world = worldFromEditor(state, {
        seed: 17,
        players: state.starts.map((_, seat) => ({
          kind: seat === 0 ? PlayerKind.human : PlayerKind.ai,
        })),
      });
      // The match screen picks the world up from here, as it would a save.
      stashSet('session', 'serf-load-pending', serializeWorld(world));
      goto('/', {force: true});
      return '';
    },
    leave: () => goto('/', {force: true}),
  };
  const unmountPanel = mountEditorPanel(
    document.getElementById('ui')!,
    hooks,
    brush,
  );

  let frame = requestAnimationFrame(function loop() {
    view.frame(performance.now());
    frame = requestAnimationFrame(loop);
  });
  const onResize = (): void => view.resize();
  window.addEventListener('resize', onResize);

  return {
    key: 'editor',
    dispose() {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      listeners.abort();
      unmountPanel();
      view.dispose();
      current.replaceWith(current.cloneNode(false));
    },
  };
}
