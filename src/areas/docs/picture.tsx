import {onCleanup, onMount, type JSX} from 'solid-js';
import type {Diorama} from './diorama';
import type {Subject} from './scene';

/** Loaded with the first picture, so a page of text comes without three.js. */
let diorama: Promise<Diorama> | null = null;
const theDiorama = (): Promise<Diorama> => {
  if (diorama) return diorama;
  const loading = import('./diorama').then(m => new m.Diorama());
  // A load that failed (the network, say) is tried again by the next page
  // with a picture, not remembered.
  loading.catch(() => {
    if (diorama === loading) diorama = null;
  });
  return (diorama = loading);
};

/** Do `act` with the diorama if it came; a picture code that never came has
 * nothing to hide or give back. */
const withDiorama = (act: (d: Diorama) => void): void => {
  // The load's own failure was told where it happened (Picture); an error
  // in `act` is not caught here.
  void diorama?.then(act, () => {});
};

/** The page's subject, drawn live as the game draws it. */
export function Picture(props: {subject: Subject; label: string}): JSX.Element {
  let slot!: HTMLElement;
  onMount(() => {
    theDiorama()
      .then(d => d.show(slot, props.subject))
      .catch((error: unknown) => {
        // No context to be had, say: the page reads as well without it.
        console.warn('The guide’s picture cannot be drawn:', error);
        slot.dataset['state'] = 'bare';
      });
  });
  onCleanup(() => withDiorama(d => d.hide(slot)));
  return (
    <figure
      class="diorama"
      ref={slot}
      role="img"
      aria-label={props.label}
      data-state="loading"
    />
  );
}

/** The guide is closing: give the picture's context back for the match. */
export function disposePictures(): void {
  withDiorama(d => d.dispose());
  diorama = null;
}
