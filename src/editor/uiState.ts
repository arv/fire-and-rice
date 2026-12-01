/**
 * What the panel and the screen share: the tool in hand and what to show,
 * which either may set, and the facts about the map that the screen reports.
 * One per visit to the editor.
 */
import {createSignal} from 'solid-js';
import type {Report, SiteKind} from './analysis.ts';
import type {Point} from './project.ts';
import {CHOICES, type Choice} from './tools.ts';

/** The map's facts the panel shows. */
export interface MapFacts {
  name: string;
  size: number;
  players: number;
  /** The slot Save writes to, or null for a map never saved here. */
  slot: string | null;
  unsaved: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export function createEditorUi(initial: MapFacts) {
  const [choice, setChoice] = createSignal<Choice>(CHOICES[5]!);
  const [radius, setRadius] = createSignal(3);
  const [folds, setFolds] = createSignal(Math.max(1, initial.players));
  const [siteView, setSiteView] = createSignal<SiteKind | null>(null);
  const [facts, setFacts] = createSignal(initial);
  const [report, setReport] = createSignal<Report>({checks: [], metrics: []});
  const [message, setMessage] = createSignal('');
  /** The panels are put away to see all of the map. */
  const [hidden, setHidden] = createSignal(false);
  /** Where each seat's name goes, as shares of the view's width and
   * height. */
  const [labels, setLabels] = createSignal<readonly Point[]>([]);
  return {
    choice,
    setChoice,
    radius,
    setRadius,
    folds,
    setFolds,
    siteView,
    setSiteView,
    facts,
    setFacts,
    report,
    setReport,
    message,
    setMessage,
    hidden,
    setHidden,
    labels,
    setLabels,
  };
}

export type EditorUi = ReturnType<typeof createEditorUi>;
