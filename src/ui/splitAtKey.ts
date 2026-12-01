/** A label cut around the first place it has the key's letter, in either
 * case; null if it has no such letter. */
export function splitAtKey(
  label: string,
  key: string,
): readonly [before: string, letter: string, after: string] | null {
  // `indexOf('')` is 0: no key must not mark the first letter.
  if (key === '') return null;
  const at = label.toLowerCase().indexOf(key.toLowerCase());
  if (at < 0) return null;
  return [label.slice(0, at), label.slice(at, at + 1), label.slice(at + 1)];
}
