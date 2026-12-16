/**
 * The shelf's one sheet, in the slate look (docs/rebuild/hud.md), as the
 * guide's bar and the editor's panels are: a slate bar for a head, a slate
 * for each replay (slate, an ink edge, a pale line inside it), lit slate
 * for a key and vermilion for the one to press. It names its own inks over
 * the base theme's (ui/theme.css). Two rules
 * exist to undo the game's globals, for the same
 * reason DOCS_STYLE has them: index.html locks the document to
 * overflow:hidden and user-select:none because a game owns its gestures,
 * and this is a page to read and scroll.
 *
 * Written with native CSS nesting, so `#shelf` is said once and the shape
 * of the page is the shape of the sheet: the head, the body, and the row
 * with its cells inside it. The two breakpoint rules nest as well, which
 * puts a column's phone width and its desk width next to each other
 * instead of sixteen lines apart.
 */
export const SHELF_STYLE = `
#shelf {
  --slate: #2b3547; --slate-lit: #3a4760; --slate-dark: #252d3c; --slate-ink: #161b26;
  --pale-line: rgb(239 227 203 / 0.85); --hair: rgb(239 227 203 / 0.22);
  --vermilion: #b4472a; --on-block: #fbecd4;
  --ink: #f3e8c8; --faint: #b6bcc8; --title: #f8edcb;
  --radius: 2px;
  --display: 'Shippori Mincho B1', Georgia, serif;

  position: fixed; inset: 0; z-index: 20; overflow-y: auto; overflow-x: hidden;
  overscroll-behavior: contain; background: var(--slate-dark); color: var(--ink);
  font-family: var(--text); font-size: 14px; font-weight: 600; line-height: 1.5;
  scrollbar-color: var(--hair) transparent;
  user-select: text; -webkit-user-select: text;

  & * { box-sizing: border-box; }
  & code { font-family: ui-monospace, monospace; font-size: 12.5px; color: var(--faint); }

  & a {
    color: var(--ink); text-decoration: none;
    &:hover { text-decoration: underline; }
  }
  /* One ring for both kinds of control: the rows are anchors and the
     refresh is a button, and a keyboard walking the page must not be able
     to tell which is which. */
  & a:focus-visible, & button:focus-visible {
    outline: 2px solid var(--ink); outline-offset: 2px; border-radius: var(--radius);
  }

  & .shelf-head {
    /* Wraps rather than clips: the page sets overflow-x:hidden, so a head
       too wide for a phone does not scroll sideways to reach the way
       out — it simply loses it off the edge. */
    position: sticky; top: 0; z-index: 3; display: flex; flex-wrap: wrap;
    align-items: center; gap: 8px 14px;
    padding: calc(10px + var(--safe-top)) calc(18px + var(--safe-right)) 10px calc(18px + var(--safe-left));
    background: var(--slate);
    border-bottom: 3px solid var(--slate-ink);
    box-shadow: inset 0 -1.5px 0 var(--pale-line), 0 3px 5px rgb(0 0 0 / 0.5);

    /* The page's name, in the face of every title. */
    & .kicker {
      font-family: var(--display); font-size: 21px; font-weight: 800;
      color: var(--title); white-space: nowrap;
    }
    /* A key: lit slate in a hairline, as the editor's are. */
    & .refresh {
      margin-left: auto; font: inherit; font-size: 13px; font-weight: 700; color: var(--ink);
      background: var(--slate-lit); border: 1px solid var(--hair);
      border-radius: var(--radius); padding: 4px 12px; cursor: var(--cur-pointer, pointer);
      &:hover { background: #46546f; border-color: var(--pale-line); }
    }
    & .back { font-size: 13px; white-space: nowrap; }
  }

  & main {
    max-width: 1120px; margin: 0 auto;
    padding: 20px calc(18px + var(--safe-right)) calc(60px + var(--safe-bottom)) calc(18px + var(--safe-left));

    & .note { margin: 0 0 16px; color: var(--faint); max-width: 70ch; text-wrap: pretty; }
  }

  & .table { display: flex; flex-direction: column; gap: 8px; }

  & .row {
    /* Six columns on a desk, stacked on a phone: the widths are
       content-led (a date, the billing, three numbers, the buttons)
       rather than equal, because the middle column is the only one whose
       text varies in length. */
    display: grid; gap: 4px 16px; align-items: center; padding: 12px 16px;
    grid-template-columns: 1fr; grid-auto-rows: min-content;
    background: var(--slate);
    border: 3px solid var(--slate-ink); border-radius: 9px;
    box-shadow: inset 0 0 0 1.5px var(--pale-line), 0 3px 5px rgb(0 0 0 / 0.5);
    @media (min-width: 720px) {
      grid-template-columns: 150px minmax(0,1fr) 92px 84px 84px 150px;
    }

    /* Recorded under another sim, so this build cannot re-run it. */
    &.stale { opacity: 0.62; }
    /* A quit match is a quieter row than one played to a winner: still a
       game, still watchable, just the commoner event. */
    &.quit { background: var(--slate-dark); }

    & .cell {
      display: flex; flex-direction: column; min-width: 0;

      &.num {
        font-variant-numeric: tabular-nums;
        @media (min-width: 720px) { text-align: right; }
      }
      &.act {
        flex-direction: row; align-items: center; gap: 10px;
        @media (min-width: 720px) { justify-content: flex-end; }
      }
    }
    & .strong { color: var(--ink); font-size: 14px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
    & .sub { color: var(--faint); font-size: 11.5px; overflow: hidden; text-overflow: ellipsis; }

    /* The one to press in a row: a block of vermilion. */
    & .watch {
      padding: 5px 14px; border-radius: var(--radius); font-size: 13px; font-weight: 800;
      color: var(--on-block); background: var(--vermilion); border: 1px solid var(--slate-ink);
      &:hover { filter: brightness(1.1); text-decoration: none; }
    }
    & .raw { font-size: 11.5px; color: var(--faint); }
    & .no-watch { font-size: 12px; color: var(--faint); }
  }
}
`;
