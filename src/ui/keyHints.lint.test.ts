import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';

/**
 * Where there is no keyboard, the HUD does not speak of keys. No media query
 * sees a keyboard; a mouse or a trackpad is the sign of one, so the hints go
 * where nothing points finely (`not (any-pointer: fine)`). Not under
 * `pointer: coarse` (data-touch), which asks only of the first way to point:
 * an iPad with a keyboard case and its trackpad keeps its keys.
 */
const sheet = (name: string): string =>
  readFileSync(new URL(name, import.meta.url), 'utf8');
const SHEETS: Record<string, string> = {
  hud: sheet('./hud.css'),
  tooltip: sheet('./tooltip.css'),
};

const NO_KEYBOARD = '@media not (any-pointer: fine)';

/** The rules inside every `@media not (any-pointer: fine)` of a sheet. */
function noKeyboardRules(css: string): string {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  let rules = '';
  for (let at = code.indexOf(NO_KEYBOARD); at >= 0;) {
    const open = code.indexOf('{', at);
    let depth = 1;
    let i = open + 1;
    for (; i < code.length && depth > 0; i++) {
      if (code[i] === '{') depth++;
      else if (code[i] === '}') depth--;
    }
    rules += code.slice(open + 1, i - 1);
    at = code.indexOf(NO_KEYBOARD, i);
  }
  return rules;
}

/** The declarations of the first rule in `rules` whose selector names
 * `selector`. */
function declarationsFor(rules: string, selector: string): string {
  for (const m of rules.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1]!.includes(selector)) return m[2]!;
  }
  return '';
}

describe('key hints without a keyboard', () => {
  const hud = noKeyboardRules(SHEETS['hud']!);
  const tooltip = noKeyboardRules(SHEETS['tooltip']!);

  it('drop the build chord line and the caps on buttons', () => {
    expect(declarationsFor(hud, '.build-head')).toMatch(/display:\s*none/);
    expect(declarationsFor(hud, 'button:not(.group) > kbd')).toMatch(
      /display:\s*none/,
    );
  });

  it('leave a name’s letter unmarked, at its width', () => {
    const letter = declarationsFor(hud, '.hotkey');
    expect(letter).toMatch(/text-decoration:\s*none/);
    expect(letter).toMatch(/color:\s*inherit/);
    expect(letter).not.toMatch(/display|width|padding|margin|font/);
  });

  it('drop the cap in a tooltip', () => {
    expect(declarationsFor(tooltip, 'kbd')).toMatch(/display:\s*none/);
  });

  it('are not tied to the first pointer alone', () => {
    const touch = SHEETS['hud']!.match(
      /\.hud\[data-touch\]\s*\{[\s\S]*?\n\}/,
    )?.[0];
    expect(touch).toBeDefined();
    expect(touch).not.toMatch(/kbd|\.hotkey|\.build-head/);
  });
});
