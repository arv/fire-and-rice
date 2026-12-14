import {onCleanup, onMount, type JSX} from 'solid-js';
import type {Diorama} from './diorama';
import type {Subject} from './scene';

/** Loaded with the first picture, so a page of text comes without three.js. */
let diorama: Promise<Diorama> | null = null;
const theDiorama = (): Promise<Diorama> =>
  (diorama ??= import('./diorama').then(m => new m.Diorama()));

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
  onCleanup(() => void diorama?.then(d => d.hide(slot)));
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
  void diorama?.then(d => d.dispose());
  diorama = null;
}
