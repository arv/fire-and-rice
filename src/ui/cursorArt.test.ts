import {describe, expect, it} from 'vitest';
import {
  cursorArt,
  cursorCss,
  cursorNamed,
  type CursorName,
} from './cursorArt.ts';

const NAMES: CursorName[] = [
  'default',
  'pointer',
  'help',
  'grab',
  'grabbing',
  'crosshair',
  'attack',
  'move',
  'patrol',
  'volley',
  'raid',
];

describe('cursorNamed', () => {
  it('reads the shape off the keyword that closes a computed cursor', () => {
    // What getComputedStyle hands back for `var(--cur-pointer, pointer)`.
    expect(cursorNamed('url("data:image/svg+xml,x") 7 2, pointer')).toBe(
      'pointer',
    );
    expect(cursorNamed('help')).toBe('help');
    expect(cursorNamed('attack')).toBe('attack');
  });

  it('has no answer for a cursor that is not one of ours', () => {
    expect(cursorNamed('text')).toBe(null);
    expect(cursorNamed('auto')).toBe(null);
  });
});

describe('cursorCss', () => {
  it('gives every cursor a picture, a hotspot and its own keyword back', () => {
    for (const name of NAMES) {
      const css = cursorCss(name);
      expect(css).toMatch(
        /^url\("data:image\/svg\+xml,[^"]+"\) \d+ \d+, [a-z]+$/,
      );
      // The keyword at the end is how the drawn cursor tells which one this
      // is, so it has to read back as a cursor of the same picture.
      expect(cursorArt(cursorNamed(css)!).svg).toBe(
        cursorArt(name).fallback === 'crosshair' && name !== 'crosshair'
          ? cursorArt('crosshair').svg
          : cursorArt(name).svg,
      );
    }
  });

  it('keeps every hotspot inside its picture', () => {
    // A CSS cursor whose hotspot falls outside the image is refused whole.
    for (const name of NAMES) {
      const {svg, hot} = cursorArt(name);
      const w = Number(/width="([\d.]+)"/.exec(svg)![1]);
      const h = Number(/height="([\d.]+)"/.exec(svg)![1]);
      // Whole pixels, so the system's cursor and the drawn one point at
      // the same place.
      expect(Number.isInteger(hot[0]) && Number.isInteger(hot[1])).toBe(true);
      expect(hot[0]).toBeGreaterThanOrEqual(0);
      expect(hot[1]).toBeGreaterThanOrEqual(0);
      expect(hot[0]).toBeLessThan(w);
      expect(hot[1]).toBeLessThan(h);
      // And within what a browser will take as a cursor at all.
      expect(Math.max(w, h)).toBeLessThanOrEqual(128);
    }
  });

  it('keeps the everyday cursors within 32 pixels', () => {
    // A browser drops a custom cursor larger than 32 by 32 wherever it
    // would reach past the viewport, and shows the keyword's own instead:
    // the hand over a button at the foot of the screen would be the
    // system's. (An order's reticle is larger, for its glyph.)
    for (const name of NAMES) {
      const {svg, fallback} = cursorArt(name);
      if (fallback === 'crosshair' && name !== 'crosshair') continue;
      const w = Number(/width="([\d.]+)"/.exec(svg)![1]);
      const h = Number(/height="([\d.]+)"/.exec(svg)![1]);
      expect(Math.max(w, h), name).toBeLessThanOrEqual(32);
    }
  });
});
