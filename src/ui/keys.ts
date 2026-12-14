/**
 * A shortcut as the keyboard in front of the player is marked. Shortcuts are
 * written as on a PC, modifiers first: 'Alt+Enter', 'Mod+Shift+Z'. `Mod` is
 * the command key: Ctrl, or ⌘ on a Mac. A Mac (an iPad or an iPhone with a
 * keyboard too) spells the modifiers as its keys are marked, in its own
 * order (⌃⌥⇧⌘) and with nothing between them: '⌥↩', '⇧⌘Z'. Anything that
 * is not modifiers and a key, 'A' or '[ ]', is left as it is.
 */
const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Mod'] as const;
type Modifier = (typeof MODIFIERS)[number];

const MAC_MODIFIER: Record<Modifier, string> = {
  Ctrl: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  Mod: '⌘',
};
const MAC_KEY: Record<string, string> = {Enter: '↩'};

const isModifier = (part: string): part is Modifier =>
  (MODIFIERS as readonly string[]).includes(part);

/** Whether the keyboard is marked as Apple marks it. */
export function onMac(
  nav: Pick<Navigator, 'platform'> | undefined = globalThis.navigator,
): boolean {
  return /^(Mac|iPhone|iPad|iPod)/.test(nav?.platform ?? '');
}

export function keys(chord: string, mac: boolean = onMac()): string {
  const parts = chord.split('+');
  const key = parts.pop()!;
  if (!parts.every(isModifier)) return chord;
  if (!mac) {
    return [...parts.map(m => (m === 'Mod' ? 'Ctrl' : m)), key].join('+');
  }
  const held = MODIFIERS.filter(m => parts.includes(m));
  return held.map(m => MAC_MODIFIER[m]).join('') + (MAC_KEY[key] ?? key);
}
