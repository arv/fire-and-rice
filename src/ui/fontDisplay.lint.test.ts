import {describe, expect, it} from 'vitest';

/**
 * A font that arrives after the words are first drawn sets them again,
 * wider or narrower, and everything beside them moves. Every face the page
 * declares waits for its file instead (`font-display: block`): they are
 * preloaded or small, and served from our own origin.
 */
const PAGE = import.meta.glob('/index.html', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('the fonts', () => {
  it('are never swapped in under the player’s eyes', () => {
    const html = PAGE['/index.html']!;
    const faces = html.match(/@font-face\s*{[^}]*}/g) ?? [];
    expect(faces.length).toBeGreaterThan(0);
    for (const face of faces) {
      expect(face, face).toMatch(/font-display:\s*block;/);
    }
  });
});
