# The interface's look

Every screen (the match, the start menu, the map editor, the replay list)
wears one look: a sculpted game
interface in the materials of the period, after Erik's "more game like UI and
less finance app... more like battle realms / northgard / warcraft"
(2026-12-04). The tokens and what the screens share are in
`src/ui/theme.css`; restyle through them, not per panel.

| Material | Job | Tokens and classes |
|---|---|---|
| Black lacquer | Every panel: dark, so it holds over snow, grass and dusk alike | `--lacquer` (a little see-through), `--lacquer-solid` (windows and dialogs, which are read for a while), `--gloss`, `--speck`, `--well` (a hollow cut into it: figures, fields, slots, gauges), `--edge`, `--line` |
| Gilt | The frame of the big panels: two lines and a riveted plate on each corner, drawn as a border image (`--frame`), so it takes no room. Small cards have a hairline only. Also titles (`--title`), the medals behind the top bar's signs, section heads and their rules | `--brass`, `--gilt`, `--frame` |
| Cedar | What is picked up or pressed: buttons, building cards, keys | `--board`, `--board-lit` (under the pointer), `--grain`, `--raised` |
| Washi paper | What is written to the player: tooltips, notices, a mission's orders, a rival's offer. The rule redefines `--ink`, `--faint`, `--warn`, `--good`, `--board` and the rest on paper, so what lies on it is inked | `--paper`, `--fibre`, `--paper-ink`, `--paper-faint`, `--paper-warn`, `--paper-danger`, `--paper-good`, `--paper-line` |

**Vermilion** (`--sealed`, with `--on-accent` for words on it) marks what is
chosen, as a seal does: a pressed button, the open tab, the one to press in a
dialog. **Gold** (`--gold`, the default `--warn`) is a warning on lacquer;
**leaf** (`--leaf`, the default `--good`) is what goes well.

- **Type.** Lilita One (`--display`) for a name or a title; Nunito (`--text`)
  for everything read or counted. Nunito's figures are all one width; Lilita's
  are not, so never set a changing number in it. Both were already in
  `public/fonts`; nothing was added.
- Corners are nearly square (`--radius`). Round only what is round: the season
  crest, a medal, the well behind a figure.
- Pattern is seigaiha (`--seigaiha`), faint, in window headers and only where
  nothing small is written over it. Cedar's grain is kept quiet for the same
  reason.
- A seal (`Seal.tsx`) sets a word in Japanese beside a heading that says the
  same in English: 米鉄 the game's name, 配分 Distribution, 帳 Statistics,
  法度 Policies, 勝 Victory, 敗 Defeat. It is ornament: hidden from screen
  readers, never needed.
- Text is 4.5:1 or better on its ground: ink on lacquer 15:1, faint on lacquer
  9:1, faint on a cedar board 5.1:1 (4.5:1 lit), ink on paper 12:1, faint on
  paper 5.9:1, words on vermilion 5.4:1, a sign on its medal 5.9:1.
- The restyle moved no control and changed no size: the panels measure what
  they did (the army strip is half a pixel wider).
- The map editor (`src/editor/editor.css`) and the replay list
  (`src/areas/replays/styles.ts`) wear the same tokens: lacquer panels, cedar
  buttons, wells for fields. Space Grotesk is no longer used by any screen;
  its files and `@font-face` are still there.
- The phone layout is no longer looked after (Erik, 2026-12-04).
