import {onMount} from 'solid-js';

/**
 * Opens a dialog as a modal one once it is on the page, which showModal()
 * asks for. Where it is taller than the screen, the focus on its button
 * has scrolled it to its end, and it is read from the top.
 */
export function openModalOnMount(dialog: () => HTMLDialogElement): void {
  onMount(() =>
    queueMicrotask(() => {
      const it = dialog();
      if (!it.isConnected) return;
      it.showModal();
      it.scrollTop = 0;
    }),
  );
}
