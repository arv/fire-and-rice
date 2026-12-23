/** Whether a key event is going somewhere that wants the key itself: a
 * field being typed in, or a control that answers to letters and arrows. */
export function typingInto(target: EventTarget | null | undefined): boolean {
  const el = target as
    | {tagName?: unknown; isContentEditable?: unknown}
    | null
    | undefined;
  if (!el || typeof el.tagName !== 'string') return false;
  if (el.isContentEditable === true) return true;
  const tag = el.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}
