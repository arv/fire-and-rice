/**
 * A design of its own for one building or unit lives in one file under
 * ../designs/, so that designers working side by side never edit the same
 * file. It replaces the recipe here with the same key, or is added after them.
 */
export function withDesigns<T extends {key: string}>(
  base: readonly T[],
  files: Record<string, unknown>,
): T[] {
  const designs = new Map<string, T>();
  for (const path of Object.keys(files).sort()) {
    const made = (files[path] as {default: T | readonly T[]}).default;
    for (const recipe of [made].flat() as T[]) {
      designs.set(recipe.key, recipe);
    }
  }
  const known = new Set(base.map(r => r.key));
  return [
    ...base.map(r => designs.get(r.key) ?? r),
    ...[...designs.values()].filter(r => !known.has(r.key)),
  ];
}
