import {describe, expect, it} from 'vitest';

/**
 * Tooltips have one home, ui/Tooltip.tsx. The browser's own, from a `title`
 * attribute or an SVG <title>, comes late, cannot be styled, never shows for
 * a keyboard or a finger, and would lie over ours.
 *
 * A component's own `title` prop is fine: only elements (lower-case tags)
 * are looked at.
 */
const SOURCES = import.meta.glob(
  ['/src/**/*.ts', '/src/**/*.tsx', '!/src/**/*.test.*'],
  {query: '?raw', import: 'default', eager: true},
) as Record<string, string>;

/** Where the opening tag that starts at `from` ends, and its attribute names:
 * what stands outside every brace and quote. */
function attributesOf(source: string, from: number): string {
  let depth = 0;
  let quote = '';
  let names = '';
  for (let i = from; i < source.length; i++) {
    const c = source[i]!;
    if (quote) {
      if (c === quote) quote = '';
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 0) {
      if (c === '>' || c === '<') break;
      names += c;
    }
  }
  return names;
}

/** The native tooltips a piece of source asks for. */
function nativeTitles(source: string, jsx: boolean): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\/|(?<![:\\])\/\/.*$/gm, '');
  const found: string[] = [];
  if (jsx) {
    for (const m of code.matchAll(/<([a-z][a-z0-9-]*)(?=[\s/>])/g)) {
      if (m[1] === 'title') found.push('<title>');
      const attributes = attributesOf(code, m.index + m[0].length);
      if (/(^|\s)(attr:)?title\s*(=|(?=\s|\/|$))/.test(attributes)) {
        found.push(`<${m[1]} title>`);
      }
    }
  }
  // By hand: element.title = …, or setAttribute('title', …).
  for (const m of code.matchAll(
    /(?<!\bdocument)\.title\s*=(?!=)|setAttribute(NS)?\([^)]*['"]title['"]/g,
  )) {
    found.push(m[0]);
  }
  return found;
}

describe('native tooltips', () => {
  it('are used nowhere: use TipButton or Info from ui/Tooltip.tsx', () => {
    const found = Object.entries(SOURCES).flatMap(([path, source]) =>
      nativeTitles(source, path.endsWith('.tsx')).map(t => `${path}: ${t}`),
    );
    expect(found).toEqual([]);
  });

  it('are noticed in each of the ways of asking for one', () => {
    for (const source of [
      '<div title="a">',
      '<button\n  class="x"\n  title={`${n} left`}\n>',
      '<button onClick={() => go(a > 1)} title="a">',
      '<span {...props} title={name()}/>',
      '<svg><title>Log</title></svg>',
    ]) {
      expect(nativeTitles(source, true), source).not.toEqual([]);
    }
    for (const source of [
      "el.title = 'a';",
      "el.setAttribute('title', 'a');",
    ]) {
      expect(nativeTitles(source, false), source).not.toEqual([]);
    }
  });

  it('leave alone what only looks like one', () => {
    for (const source of [
      '<Shelf title="Saved games" rows={rows()} />',
      '<h3>{props.title}</h3>',
      '<TipButton tip={{title: name, text: about}}>',
      '<div data-tip-title="a" class="title">',
      '// <div title="a">',
    ]) {
      expect(nativeTitles(source, true), source).toEqual([]);
    }
    expect(nativeTitles("document.title = 'Serf';", false)).toEqual([]);
    expect(nativeTitles('if (a.title === b) return;', false)).toEqual([]);
  });

  it('have plenty of interface to hide in', () => {
    expect(
      Object.keys(SOURCES).filter(p => p.endsWith('.tsx')).length,
    ).toBeGreaterThan(10);
  });
});
