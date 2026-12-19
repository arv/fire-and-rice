/**
 * What the screen says of the match's home layout and omens
 * (sim/defs/variety.ts): a card when the match opens, and a mark on the top
 * bar for as long as it lasts. The classic valley under no omen is the
 * match as it always was, and says nothing.
 */
import {homeLayout, omenDef, type OmenDef} from '../sim/defs/variety';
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
