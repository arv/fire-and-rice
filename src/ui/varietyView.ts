/**
 * What the screen says of the match's home layout and omens
 * (sim/defs/variety.ts): a card when the match opens, and a mark on the top
 * bar for as long as it lasts. The classic valley under no omen is the
 * match as it always was, and says nothing.
 */
import {
  HOME_LAYOUTS,
  homeLayout,
  OMENS,
  omenDef,
  type OmenDef,
} from '../sim/defs/variety';
import type {Variety} from '../sim/systems/variety';
import type {Alert, Spot} from './alertView';

/** The match's omens, then its home ground, one line each; empty for the
 * classic valley under no omen. */
export function varietyLines(v: Variety): {name: string; about: string}[] {
  const omens = v.omens.flatMap((id): OmenDef[] => {
    const def = omenDef(id);
    return def ? [def] : [];
  });
  const lines = omens.map(({name, about}) => ({name, about}));
  if (v.home !== 0) {
    const {name, about} = homeLayout(v.home);
    lines.push({name, about});
  }
  return lines;
}

/** The top bar's words: the omens by name, or the home ground's when there
 * is none; '' when there is nothing to tell. */
export function varietyLabel(v: Variety): string {
  const omens = v.omens.flatMap(id => omenDef(id)?.name ?? []);
  if (omens.length > 0) return omens.join(' · ');
  return v.home === 0 ? '' : homeLayout(v.home).name;
}

/** The card the match opens with, or null for the classic valley under no
 * omen. */
export function varietyAlert(v: Variety, home: Spot | undefined): Alert | null {
  const lines = varietyLines(v);
  if (lines.length === 0) return null;
  return {
    key: 'omens',
    tone: 'warn',
    glyph: 'omen',
    title: v.omens.length > 0 ? 'Omens for these years' : 'Your home ground',
    text: lines.map(l => `${l.name}: ${l.about}`).join(' '),
    at: home,
  };
}

/** What a match asks of the omens, as the settings name them. */
export type OmensRequest = readonly string[] | 'random';

/** The one omen the settings' select shows: "none", an omen's key, or
 * "random". The select names one at a time; of several, the first. */
export function omenChoice(omens: OmensRequest | undefined): string {
  if (omens === 'random') return omens;
  return omens?.[0] ?? 'none';
}

/** What the select's choice asks for; undefined for none. */
export function omensOfChoice(choice: string): OmensRequest | undefined {
  if (choice === 'none') return undefined;
  return choice === 'random' ? choice : [choice];
}

/** What the chosen home ground and omen do, in a line each. */
export function choiceBlurb(home: string, omen: string): string {
  const ground =
    home === 'random'
      ? 'A home ground drawn by chance.'
      : (HOME_LAYOUTS.find(h => h.key === home)?.about ?? '');
  const years =
    omen === 'none'
      ? 'No omen: the years run as they always have.'
      : omen === 'random'
        ? 'One or two omens drawn by chance.'
        : (OMENS.find(o => o.key === omen)?.about ?? '');
  return `${ground} ${years}`;
}
