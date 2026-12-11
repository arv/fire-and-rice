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
| Gilt | Titles (`--title`), the medals behind the top bar's signs, section heads, the fittings on the frames. Small cards have a gilt hairline only | `--brass`, `--gilt` |
| Cedar | What is picked up or pressed: buttons, building cards, keys | `--board`, `--board-lit` (under the pointer), `--grain`, `--raised` |
| Washi paper | What is written to the player: tooltips, notices, a mission's orders, a rival's offer. The rule redefines `--ink`, `--faint`, `--warn`, `--good`, `--board` and the rest on paper, so what lies on it is inked. Its edge is torn, not ruled (`--deckle`) | `--paper`, `--fibre`, `--paper-ink`, `--paper-faint`, `--paper-warn`, `--paper-danger`, `--paper-good`, `--paper-line`, `--deckle` |

## What is drawn

Frames and edges are border images: SVG files in `src/ui/art`, one unit to
the pixel, each wrapped in a token that is a whole `border-image` value
(`border-image: var(--frame)`). They hang over and outside the edge of what
wears them, so they take no room and move nothing. Two things follow:

- `border` (the shorthand) resets `border-image`. Set it before the image, or
  set widths only. This is what took the torn edge off the tooltip at first.
- What hangs outside is cut off by a scrolling or clipping parent. The news
  column and the offers' stack keep 4px of padding (and as much negative
  margin) for it.
- Two sheets of paper in a stack each hang their torn edge into the room
  between them. Under 8px the edges overlap and the two read as one sheet;
  stacks keep `--sheets` (10px).

| Token | Worn by | What it is |
|---|---|---|
| `--frame` | The panels over the map (build menu, building panel, minimap; the top bar, which lies against the top of the screen from side to side, wears the lower bar alone), the start menu's boards, the editor's panels | The bar of a folding screen in red lacquer (bengara: darker than the vermilion of what is chosen), a gilt line, and a gilt fitting (kazari-kanagu) nailed over each corner. 3px of it hangs outside |
| `--mount` | What lies over everything: windows, dialogs, the policy sheet | The same, with a band of indigo brocade in shippo (the seven treasures) between gilt lines. All 14px hang outside, so nothing inside can cover it |
| `--deckle` | Paper | The torn edge of a handmade sheet. `deckle.svg` was drawn by a throwaway script, not by hand: every side is the same ragged line, turned, starting and ending at one depth so that the sides tile. The rim is one flat colour and the sheet is not, so the rim stops at the sheet's box and thins to nothing over the 2px inside it: no line where they meet. The paper's `background-origin` is `border-box` for the same reason |
| `--brush` | A building's name (under it), a section's head (beside it) | A rule drawn with a brush: pressed down at the left, lifted as it goes |

The brocade's indigo is the cloth of the banners by the headquarters; the
start menu's banner (nobori) is the same cloth.

Three things are cut from the art pack's own textures, so that the interface
is made of what the valley is made of. `python3 tools/art/cutUi.py` cuts them
into one file of packed pixels, `synty/ui/ui.bin`; `src/ui/uiArt.ts` fetches
it as the page starts and names each to the style sheets as a custom
property. A sheet gives its own stand-in (`var(--art-washi, none)`), which is
what shows until the file is here, and for good if it never comes.

| Property | Worn by | What it is | Until it is here |
|---|---|---|---|
| `--art-washi` | Paper | The creases of a paper window, laid on `--paper`: the sheet's colour is the token's, and no crease goes more than 6 below it | Drawn fibre (`--fibre`) |
| `--art-crests` | A seat's mark (`Crest.tsx`) wherever a player is named | The seats' family crests, as their banners fly them, on a disc of the seat's colour | The disc alone |
| `--art-fusuma` | A mission's orders | A sliding door's painting of maple and iris, under a wash of paper (94% to 88%), in the brocade mount: a hanging scroll | Plain paper |

Paper's inks are not far over 4.5:1 on the flat token (5.5 to 5.9, less at a
sheet's foot), so what lies under them has little room. `src/ui/uiArt.test.ts`
measures every pixel of the paper and of the painting under its wash against
every ink, and fails under 4.5:1. The texture as it comes from the pack fails
it (3.5); so does the painting under a wash of 87%.

**Vermilion** (`--sealed`, with `--on-accent` for words on it) marks what is
chosen, as a seal does: a pressed button, the open tab, the one to press in a
dialog. **Gold** (`--gold`, the default `--warn`) is a warning on lacquer;
**leaf** (`--leaf`, the default `--good`) is what goes well.

- **Type.** Lilita One (`--display`) for a name or a title; Nunito (`--text`)
  for everything read or counted. Nunito's figures are all one width; Lilita's
  are not, so never set a changing number in it.
- Corners are nearly square (`--radius`). Round only what is round: the season
  crest, a medal, the well behind a figure.
- Pattern is seigaiha (`--seigaiha`), faint, in window headers, and only
  where nothing small is written over it. Cedar's grain is kept quiet for the
  same reason.
- A seal (`Seal.tsx`) sets a word in Japanese beside a heading that says the
  same in English: 配分 Distribution, 帳 Statistics, 法度 Policies, 勝
  Victory, 敗 Defeat. The game's name, 火米, is written down a war banner
  (nobori) beside the start menu's title. Both are ornament: hidden from
  screen readers, never needed.
- Japanese is written with a brush (`--brushed`): Yuji Boku, cut down to the
  characters the interface sets, which its `unicode-range` in `index.html`
  names. Any other character falls to a system Mincho, in another hand.
  `build/sealFont.test.ts` fails when the interface sets one the file does
  not hold. To add one, cut the font again from
  [YujiBoku-Regular.ttf](https://github.com/google/fonts/tree/main/ofl/yujiboku)
  and add its code point to the range:
  `pyftsubset YujiBoku-Regular.ttf --text="火米配分帳法度勝敗" --flavor=woff2 --output-file=public/fonts/yuji-boku-seals.woff2`
  (fonttools and brotli, from pip).
- Text is 4.5:1 or better on its ground: ink on lacquer 15:1, faint on lacquer
  9:1, faint on a cedar board 5.1:1 (4.5:1 lit), ink on paper 12:1, faint on
  paper 5.9:1, words on vermilion 5.4:1, a sign on its medal 5.9:1.
- The restyles that dressed the panels (the materials, then the drawn frames,
  paper and brush) moved no control and changed no size: the panels measure
  what they did (the army strip is half a pixel wider). The start menu's
  title is a little smaller, to stand beside its banner.
- What came after does move things, on purpose. The top bar lies against the
  top of the screen from side to side, so the rows under it stand 9px
  higher. The minimap is a square that the map fills, with its help and its
  overlay buttons in a column beside it and the overlay's legend as wide as
  it is. Sheets of paper in a stack keep 10px between them where they kept
  4px.
- The map editor (`src/editor/editor.css`) and the replay list
  (`src/areas/replays/styles.ts`) wear the same tokens: lacquer panels, cedar
  buttons, wells for fields. Space Grotesk is no longer used by any screen;
  its files and `@font-face` are still there.
- The phone layout is looked after again (Erik, 2026-12-05: "Now do the
  HUD/UI", then "scale down/redo the whole UI for mobile. Stay with
  something minimal"), by two attributes on `.hud` that `src/ui/screen.ts`
  keeps and the end of `hud.css` reads; no other rule asks about the screen.
  - `data-touch`, where the first pointer is a finger: every button is at
    least 44px each way, and a button does not show the key that nobody
    there can press.
  - `data-compact`, where the screen is at most 540px tall or 700px wide.
    The whole HUD is drawn at four fifths (`zoom`, as `index.html` draws it
    larger on a large screen), so a button is 35px on the glass and a window
    made for a desk has a quarter more room each way. What a camera hole
    and the home bar take (`--safe-*`) is divided by the scale, so it stays
    what the hardware says; a length of the screen is `--screen-w` or
    `--screen-h`, never `vw` or `dvh`, which the scale would shrink.
  - A small screen starts from nothing (Erik, 2026-12-05: "Maybe no ui at
    all... And then add what we need"). With nothing selected it shows the
    figures (season, rice, coin, prestige, people, and the weather when
    there is some) in the top left corner, Menu in the top
    right, and on the bottom edge the build menu's button and the army's.
    Nothing is framed: no beam, no rail, no strip. What is not there:
    - Pause and the paces are the first line of Menu's list, and Goods,
      Statistics and Policies the second. Menu is gold while a policy
      waits to be chosen.
    - The minimap, its overlays and the tier's name are nowhere; the band
      is not drawn, as a tap selects one and the army's buttons the
      soldiers.
    - Back is shown only while there is something to back out of, after
      the army's buttons, so that nothing moves under a finger.
    - Build here is beside Rotate, while a building is in hand.
    The build menu is two lines of bare buttons over the bottom edge, the
    categories and the open one's buildings, each pushed along with a
    finger; a building's is its name and its price, or what would open it.
    The painted scroll and black lacquer keep their cards there, each as
    wide as its words and a little lower than on a large screen.
    A building a mission leaves out is not in its line at all, where the
    palette of a large screen keeps its place. A category it leaves out
    stays in the line, unlit and not to be opened, and says "Not in this
    mission" (Erik, 2026-12-07: "The tabs are not visible"; "Show them,
    dimmed"); a large screen keeps its gap.
    It is opened by its button and put away by picking from it or by Back. What is selected has its panel on the side; a
    window or a dialog takes the screen, and a dialog opens at its top.
    Upright, the side column comes down under the map.
  - A phone's or a tablet's match is full screen, always (Erik, 2026-12-05:
    "Let's always go Fullscreen on mobile"; "The start screen can be non
    fullscreen"). A browser grants it only to a touch, so the screen is
    filled by the tap that begins the match, under the loading screen. A
    match that began otherwise (a link, a reload, the host's start) is
    filled as the first finger is lifted, and so is one whose full screen
    was left (`fillScreen`, `bindFullscreenTouch`). A mouse does none of
    this, beside a tablet either. The start screen is
    left as it is, with its Full screen button; coming back from a match
    it is still full screen. An installed app is full screen by its
    manifest.
  - It is held sideways where the browser can be told so (Erik,
    2026-12-05: "Can we force landscape?"): the installed app by its
    manifest (`orientation: 'landscape'`), and a browser that has
    `screen.orientation.lock` while it is full screen.
    Safari on an iPhone can do neither, so there the browser's bars and
    the upright layout stay.
    Turning the page with CSS instead was weighed and left (Erik,
    2026-12-07: "Let's not rotate then"): dialogs and popovers do not turn
    with the page, and every pointer position would have to be mapped.
  - The start menu's controls are 44px tall for a finger too (`menu.css`).
    On a screen no taller than 540px (a phone held sideways) it is at the
    HUD's phone scale, a page's name and its way back share a line, and
    from 640px wide the start page has the name beside the ways in (Erik,
    2026-12-05: "The start screen does not fit on my screen"). It keeps
    clear of the hole and the home bar, and what is still too long is
    scrolled. Measured at 844×340, 750×340, 667×375 and 932×430: every
    control of the start page and of Single player and Multiplayer is on
    the screen; at 568×320 the start page is one column and is scrolled.
  - Measured in headless Chrome, not on a device: 844×390 with a hole's
    insets (47px each side, 21px below), 390×844 with them above and below,
    and 568×320 with none. No control is in the hole or under the home bar
    in any state tried (idle, a squad, a building, the build sheet, placing,
    the windows, the menu, a briefing).

## The painted scroll

The match has a second look, chosen under Interface in the settings
(`viewSettings.ts`, `look: 'scroll'`): ink on cream paper, and one vermilion.
`Hud.tsx` writes the choice on its root as `data-look`, and every rule of the
look is under `.hud[data-look='scroll']` in `scroll.css` and the four sheets
it brings in (`scroll-top.css`, `scroll-side.css`, `scroll-bottom.css`,
`scroll-sheets.css`). The floating look reads none of them, and the start
menu and the map editor are outside `.hud`. Other sheets load after these, so
a rule there wins by naming more, never by coming later.

- **Tokens.** The look sets the inks again (`--ink`, `--faint`, `--paper`,
  `--accent`, `--warn` and the rest), on `.hud` and once more on what the
  lacquer look calls paper (a notice, a tooltip), which sets them on itself.
- **Paper.** Every panel is a plain sheet: `art/scroll/deckle.svg` as a
  border image hung 6px outside the box (`tear.svg` for a notice), a light
  lip along its top, a soft shadow. The two rollers of the top strip are the
  only wood.
- **Ink.** Rules are brushed strokes (`rule.svg`, `vrule.svg`); a title has
  a short flick under it (`flick.svg`); a button's outline is `box.svg` as a
  border image, and what is pressed, or the one to press, is `block.svg`
  with the paper's colour written on it. A bar is one dry stroke
  (`tail.svg`) over a faint line. What destroys is ink, not red.
- **Vermilion** is for warnings, the stamp of a building's trouble
  (`stamp.svg`), the seal on a chosen policy (`seal.svg`) and the sun in the
  season's ring (`enso.svg` as a mask over a conic gradient that follows
  `--p`).
- **Type.** `--display`, `--text` and `--label` name the faces the design
  was drawn with first (Zen Antique, Shippori Mincho B1, Zen Kaku Gothic
  New). Their Latin subsets are in `public/fonts` and declared in
  `index.html`; none is preloaded, so they load only when this look is
  worn. A system Mincho and Nunito follow them in the stack.
- **Icons.** `brushIcons.ts` has a brush-drawn shape for every glyph and
  every good. `mount.tsx` wraps the HUD in `<BrushIcons>` (a Solid context
  in `icons.tsx`), and `Glyph` and `GoodIcon` draw the brushed shape while
  the look is on. Outside that provider, and in the floating look, they draw
  as they always did.
- **The build menu.** Each building is a card: a box inked by hand with its
  name over its price or what would open it, and no picture. Under the
  pointer a card is washed and lifts; in hand it is a block of ink; one not
  to be had yet has a faint line for a box.
- **Markup.** One addition: a figure of the top bar carries a short name
  (`.stat-label`, `hidden` and `aria-hidden`) that only this look shows
  under the number.

## Black lacquer

The third look (`look: 'lacquer'`, "Black lacquer" in the settings): every
group of controls is a made thing of black lacquer, with the depth of the
material and a few gilt features, so that it reads over bright grass and
snow. Every rule of it is under `.hud[data-look='lacquer']` in `lacquer.css`
and the four sheets it brings in (`lacquer-top.css`, `lacquer-side.css`,
`lacquer-bottom.css`, `lacquer-sheets.css`); the other two looks read none of
them. Two earlier forms were turned down, and it stays between them: fittings
and pattern on every edge were too busy, and a flat plate with one hairline
was too plain.

- **Tokens.** The look sets the theme's own tokens again (`--ink`, `--faint`,
  `--lacquer`, `--edge`, `--line`, `--well`, `--raised`, `--accent`, `--warn`
  and the paper ones), on `.hud` and once more on what the base theme calls
  paper. It adds the inks `--gold`, `--gold-lit`, `--title`, `--on-gold` and
  `--soft`, and the makes `--plate`, `--plate-edge`, `--key`, `--key-edge`,
  `--key-down`, `--leaf-fill` and `--leaf-edge`. Most of the look is these,
  not rules for each panel.
- **The plate.** A body from brown-black to black, a band of sheen along its
  top, a warm light from the upper left, a bevel (light upper edge, dark
  lower), a worn red-brown edge outside and a shadow. A large plate (the
  selected building, the build menu, the minimap, a window, the policies, a
  dialog, an offer, a mission) is framed twice: a dark edge, and a gilt
  hairline 4px inside it. A plate that wears more says so in `--plate-body`
  or `--plate-line`, which the one plate rule reads. A notice, a tooltip, a
  mission's orders and an offer are plates too: nothing is paper in this
  look, and no seal is stamped.
- **What is gilt.** Few things, each on purpose. The season's medallion at
  the head of the top bar, whose rim fills as the season runs. The band at
  the head of a titled plate, with a small mark (`art/lacquer/mon.svg`)
  before the title and a gilt rule under it. The open tab of the build menu.
  Gold dust (`art/lacquer/dust.svg`) in the bottom right corner of a window,
  the policies and a dialog only. No pattern across a plate and no fitting
  on a corner.
- **The top bar.** Not a strip from side to side: what the match tells is
  one plate, rounded at its head round the medallion, and what it is pressed
  for is another at the far end. A number is larger and bolder than the name
  after it. Below 1250px of width the names are left off.
- **Keys.** A button is raised lacquer with a gilt edge and sinks when
  pressed. What is on, or the one to press, is gold leaf with dark words.
  Pause and the paces are one row of keys joined edge to edge. A row in a
  list (the menu, orders, goods, a notice) is words alone, washed under the
  pointer. What destroys has vermilion words and a vermilion edge.
- **The build menu.** Its categories are words over a faint rule, the open one gold with a gilt bar under it. Each
  building is a key with its name and its price (or what would open it), in
  one row of cards of one size; the plate is as wide as the longest row.
  Under the pointer a card is lit and rises. There are
  no pictures of the buildings in this look. The one in hand is gold leaf; one
  not to be had yet is the same key, dimmed.
- **Bars.** A recessed well with a gilt cap at each end; the fill is gilt
  with a light along its top.
- **Notices and tooltips.** Small plates with a tab of coloured lacquer at
  the left for the kind: vermilion for trouble (a warning notice, a tooltip
  with a note), gold for the rest.
- **Ink.** Cream to read, a quieter cream to explain, small capitals for a
  section's label. Gold for titles, icons and fills. Vermilion for a warning
  and for what destroys. Every ink is at least 4.5:1 on the lightest part of
  what it is written on.
- **Type.** Titles in Shippori Mincho B1 800, gold, pressed a little into the
  lacquer; everything read in Fira Sans Condensed at 15px, since the whole
  HUD is drawn at three quarters.
- **Icons.** The stroked glyphs, as in the floating look; the brushed set
  stays with the painted scroll.
- **Minimap.** The default painter, in a recessed well lined with gilt on its
  own framed plate; its keys stand along the foot, the two overlays written
  out from their labels.

## The woodblock print look

A fourth look, "Woodblock print" (`print` in `viewSettings.ts`, offered in
Settings), after an Edo print in Hiroshige's manner (Erik, 2026-12-11: "Make
the menu and the UI elements use block art."). `print.css` and its four
sheets lay the match out exactly as black lacquer does (the boxes measure the
same, to the pixel) and ink it again: indigo plates shaded as a printer
shades a block (darker at the head), the grain of the wood in them, a
hand-cut paper line a hand's width inside the edge and, on the large plates,
a thin vermilion rule inside that; keys are a lighter block of the indigo;
building cards, notices and tooltips are aged washi framed by an ink line and
a vermilion rule printed a hair out of register; vermilion is what is
chosen. The textures are small SVGs in `src/ui/art/print`, drawn by a
throwaway script. The start menu (`print-menu.css`) wears it when the saved
look is print or when the root has `data-look='print'`, which the village
behind it sets for `?look=print`; the menu and lobby carry `data-look` from
the saved look. The map editor (`print-editor.css`) and the replay shelf
(`print-replays.css`) wear it too, from the same `data-look`. Every screen
takes the look's materials from `print-tokens.css`, loaded once from each
screen's script, never with `@import`, so that a copy loaded later cannot
undo what a screen says of its own (the menu's vermilion chosen, its indigo
plates); the match, the editor and the shelf take its paper inks too. Their boxes measure what
they do in every other look: what is read there keeps its face, since it
sizes their keys, and only titles and section labels take the print's.
