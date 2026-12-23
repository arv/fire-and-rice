/**
 * A reload that never cuts a match or the editor short. Asked for while
 * one of those is on the page, it waits until the router moves to a
 * screen that holds nothing a reload would lose, and reloads instead of
 * showing it. The sync asks for one when it finds the player signed out
 * (account/sync.ts): the page then reloads as the guest.
 */

/** Whether the screen `key` names (see screenKey in main.ts) holds what a
 * reload would lose: a match in play, or the editor's work. */
export function holdsWork(key: string): boolean {
  return key === 'editor' || key.startsWith('match:');
}

export interface HeldReload {
  /** Reload now, or, where `screen` (the key of the screen on the page,
   * null for none) holds work, once the page leaves it. */
  request(screen: string | null): void;
  /** The router is about to show `key`: answers whether the page reloaded
   * instead, which it does once a reload is owed and `key` holds no work. */
  moving(key: string): boolean;
}

export function heldReload(
  reload: () => void = () => location.reload(),
): HeldReload {
  let owed = false;
  return {
    request(screen) {
      if (screen !== null && holdsWork(screen)) owed = true;
      else reload();
    },
    moving(key) {
      if (!owed || holdsWork(key)) return false;
      reload();
      return true;
    },
  };
}
