/**
 * The map editor screen: the match's world view over an authored map, with
 * no sim. A slim version of the screen: paint, undo, slots, export, import
 * and play-test. Task 1A grows it (brush cursor, start dragging, symmetry
 * guides).
 */
import {goto} from '../app/router';
import type {Screen} from '../app/screen';
import {stashSet} from '../app/stash';
import type {BuildingSnap} from '../protocol/messages';
import {SAB_BYTES, SabReader} from '../protocol/sabLayout';
import {previewBuilding} from '../protocol/snapshot';
import {createMatchView} from '../render/matchView';
import * as BuildingTypeId from '../sim/ids/buildingTypeIdEnum.ts';
import * as PlayerKind from '../sim/ids/playerKindEnum.ts';
import * as Terrain from '../sim/ids/terrainIdEnum.ts';
import {serializeWorld} from '../sim/save';
import {applyStroke, type BrushOptions, type Tool} from './brush';
import {
  createBlankMap,
  validateForPlay,
  type EditorMapState,
} from './editorMap';
import {mountEditorPanel} from './EditorPanel';
import {parseEditorMap, serializeEditorMap} from './format';
import {EditorHistory} from './history';
import {worldFromEditor} from './playWorld';
import {loadDraft, loadMap, saveDraft, saveMapAs} from './storage';

/** What the panel can ask of the screen. */
export interface EditorHooks {
  setTool(tool: Tool): void;
  setBrush(brush: BrushOptions): void;
  newMap(size: number, players: number): void;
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

export async function mountEditor(canvas: HTMLCanvasElement): Promise<Screen> {
  let state = loadDraft() ?? createBlankMap({size: 96, players: 2});
  let tool: Tool = {kind: 'terrain', terrain: Terrain.water};
  let brush: BrushOptions = {radius: 3, folds: 1};
  const history = new EditorHistory();
  /** Where the stroke in hand began, and where it has got to. */
  let stroke: {
    anchor: {x: number; y: number};
    last: {x: number; y: number};
  } | null = null;

  let current = canvas;
  const units = new SabReader(new ArrayBuffer(SAB_BYTES));
  const open = () => {
    const world = {map: state.map, buildings: startMarkers(state)};
    const view = createMatchView({canvas: current, world, units, viewer: 0});
    view.focusOn(state.map.size / 2, state.map.size / 2);
    return view;
  };
  let view = open();

  /** A new map is a new set of buffers, so the view is rebuilt. */
  const replace = (next: EditorMapState): void => {
    state = next;
    history.clear();
    view.dispose();
    const fresh = current.cloneNode(false) as HTMLCanvasElement;
    current.replaceWith(fresh);
    current = fresh;
    listen();
    view = open();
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
    const paint = (e: PointerEvent): void => {
      const at = view.pick(e.clientX, e.clientY);
      if (!at || !stroke) return;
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
        current.setPointerCapture(e.pointerId);
        history.record(state);
        stroke = {anchor: {x: at.x, y: at.y}, last: {x: at.x, y: at.y}};
        paint(e);
      },
      {signal},
    );
    current.addEventListener(
      'pointermove',
      e => {
        if (stroke) paint(e);
      },
      {signal},
    );
    current.addEventListener(
      'pointerup',
      () => {
        if (stroke) saveDraft(state);
        stroke = null;
      },
      {signal},
    );
  };
  listen();

  const step = (result: {tiles: number[]} | null): void => {
    if (!result) return;
    changed(result.tiles);
    saveDraft(state);
  };

  const hooks: EditorHooks = {
    setTool: next => (tool = next),
    setBrush: next => (brush = next),
    newMap: (size, players) => replace(createBlankMap({size, players})),
    undo: () => step(history.undo(state)),
    redo: () => step(history.redo(state)),
    save(name) {
      if (!name.trim()) return 'Name the map first.';
      state.name = name.trim();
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
  const unmountPanel = mountEditorPanel(document.getElementById('ui')!, hooks);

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
      listeners.abort();
      unmountPanel();
      view.dispose();
      current.replaceWith(current.cloneNode(false));
    },
  };
}
