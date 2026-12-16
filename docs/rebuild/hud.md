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
| Gilt | Titles (`--title`), section heads, the fittings on the frames. Small cards have a gilt hairline only | `--brass`, `--gilt` |
| Cedar | What is picked up or pressed: buttons, keys | `--board`, `--board-lit` (under the pointer), `--grain`, `--raised` |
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
| `--frame` | The panels over the map that are not slates (the top bar, the build fan, the minimap, what is selected, the orders, the army and the groups are), the start menu's boards, the editor's panels | The bar of a folding screen in red lacquer (bengara: darker than the vermilion of what is chosen), a gilt line, and a gilt fitting (kazari-kanagu) nailed over each corner. 3px of it hangs outside |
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
    right, and on the bottom edge the build fan's seal and the army's buttons.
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
    The build menu is the fan (below), drawn smaller where it must be to fit.
    What is selected has its panel on the side; a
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

## Two looks

The match is offered in two looks, chosen under Interface in the settings
(`viewSettings.ts`, `look`), and no more (Erik, 2026-12-11: "There should
only be 2 different options for the UI"):

- **Floating** (`float`, the default): the 3D view with its own lights and
  filters, and the HUD's words floating on the map (`float.css`).
- **Woodblock print** (`print`): the view in flat shaders
  (`render/printLook.ts`) and the HUD in the woodblock art (below).

`Hud.tsx` writes the choice on its root as `data-look`. A look saved before
these two were the only ones (the painted scroll, black lacquer, both taken
out) reads as the default.

The materials at the head of this page (lacquer, gilt, cedar, washi and
their tokens in `theme.css`) are not the black lacquer look: they are the
base theme, which the floating look wears as it is and the print inks again
(`print-tokens.css`).

## The woodblock print look

The second look, "Woodblock print" (`print` in `viewSettings.ts`, offered
in Settings), after an Edo print in Hiroshige's manner (Erik, 2026-12-11:
"Make the menu and the UI elements use block art."). `print.css` and its four
sheets lay the match out in plates and ink it: indigo plates shaded as a printer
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
they do in the floating look: what is read there keeps its face, since it
sizes their keys, and only titles and section labels take the print's.

## The build fan

The build menu is a fan in the screen's lower left corner (`src/ui/BuildFan.tsx`,
`src/ui/fan/`), the same in every look and on every screen (Erik, 2026-12-15:
"implement this now", after a prototype worked over in many rounds).

- A vermilion seal with a hammer sits on the corner, 8px in. It opens a ring
  of the five categories, icons alone. A category opens a second ring of its
  buildings, each a blade with its name; pressed again it folds them away.
  The menu first opens with the buildings folded, and after that as it was
  left: a category stays open through a pick.
- The blade under the pointer turns vermilion and, once the pointer rests,
  grows a head past its tip: the name, the chord's keys, a line or two on
  what the building does (Erik, 2026-12-15: "Shorten descriptions"; the
  figures are in the docs pages and in what a screen reader is told), who
  works there, its price, ground and size, and why it is locked.
  Seal, open category, blade and head are one solid piece, joined by a thin
  thread. There is no tooltip.
- Nothing moves under the pointer. A lit blade's edges move out a few pixels,
  parallel to themselves; what is pressed is decided by where things rest
  (`fan/shape.ts`), not by what is drawn.
- A click builds. A finger's first tap brings the head out and a second on
  the same blade builds. Picking a building closes the menu.
- B opens it, a category's letter opens that category and a building's
  letter picks it (`src/input/buildKeys.ts`). The building's letter is gold
  in its name, and a key cap while the chord waits for it. Escape goes back a
  step. No keys are shown where nothing points finely.
- A locked building is a shorter, darker blade with a lock; its head says
  what would open it. A mission shows only its own buildings; a category it
  leaves empty stays in the ring, unlit and not to be opened.
- The colours are the fan's own: slate, an ink edge with a pale line inside
  it, vermilion for what is chosen, gold for keys and warnings.
- Each solid piece is the union of its parts with every corner rounded,
  worked out with clipper-lib (`fan/outline.ts`) and kept while it rests.
- A screen reader and the Tab key have the same menu as buttons that are not
  drawn.

## The minimap

The minimap's face is round, in every look (Erik, 2026-12-15: "Now do the
minimap from this", of a mock-up with a round one). The map is still a square
that turns with the camera. A square that turns sweeps the circle through its
corners, so the map is drawn with its diagonal as the face's diameter
(`Minimap.tsx` shrinks it by 1/√2): the corners touch the rim at every
heading and none is hidden. What that costs is size, not corners: the map is
0.71 of the face's width, and the four segments between the map and the rim
show the dark of ground not yet seen. An earlier note here said a round one
would hide the corners; that is so only where the circle is drawn inside the
square.

The overlay buttons and the compass stand in a slate column at its left, and
the chosen overlay is vermilion. The colours are the build fan's.

## The top bar

The top bar is the same in every look, after the build fan and the minimap
(`src/ui/TopBar.tsx`, the "Top bar" section of `hud.css`; Erik, 2026-12-15,
from the slate mock-up). Its sizes are the HUD's own pixels, before
`--scale`.

- At the left, 14px in and 10px down, the season's seal: 46px, vermilion,
  a pale line inside its rim, its sign in pale. The rim is dark red and
  fills with gold as the season passes; the tooltip says how far.
- Beside it, on the map with no panel behind, the season's name in Shippori
  Mincho B1 and the year in small capitals, with a dark shadow under them so
  that they read on any ground.
- Then one slate of figures: rice, coin, prestige, people over their limit
  (the limit smaller and dimmer), and the tier by name. A hairline stands
  between neighbours. Each figure keeps room for more digits, so that
  nothing after it moves.
- The vassals and the weather (rain, or the typhoon's warning) follow on
  the map, the weather at the far end of the room the bar has to spare. On
  a narrow window that room is what gives way.
- The policies' key ends the figures' slate, after the tier, a hairline
  before it: the policies open with the tiers, and are no control of the
  game (Erik, 2026-12-16: "The policies should not be in here"). Its icon
  has the word Policies beside it, as the figures have theirs, and the word
  goes, whole, where the bar has too little room. It shows a gold dot while
  a choice waits, and its tooltip names the chosen policies.
- At the right, 14px in, the keys, icons alone: the windows (Goods,
  Statistics) on a slate of their own, then the paces and Menu on another,
  a hairline between those two. The pace that is on, an open window or
  sheet, and Menu with its list open are a vermilion square; the pointer
  lights a key. Every key keeps its name for a screen reader and its
  tooltip. With `?admin` the frame rate stands before the windows' slate.
- A slate is the minimap's tool column: slate, an ink edge, a pale line just
  inside it, a small shadow. Vermilion is the one accent.
- On a small screen the season's words and the tier go, the figures are
  pushed along with a finger where they do not fit, and the keys' slate holds
  Menu alone; the paces, the windows and the policies are in its list, with
  their words. A finger's keys keep the full tap size.

## What is selected

The panel for a selected building is one slate in every look
(`src/ui/buildingPanel.css`; Erik, 2026-12-15: "Do the selected building
slate look too"), after the top bar.

- Slate, an ink edge and a pale line inside it, a soft shadow. Its name is
  in Shippori Mincho B1 with a hairline under it; a section's head, and a
  bar's label, are small faint capitals.
- What it is doing is a line coloured by how it goes. A word about a worker
  or a good is a small pill sunk into the slate; a good it needs is its sign
  and its count, in the warning's colour while it is missing. A bar is a dark
  groove with a pale fill.
- Its keys (pause, demolish, the upgrades, an order) are a lighter slate with
  an ink edge, lighter still under the pointer; a key that is on, such as
  keeping the garrisons full, is vermilion. A row in a list (a soldier's
  order, a smith's good, a market's good) is words, washed with the lit slate
  under the pointer. A market's open side is vermilion.
- Its inks are the theme's tokens, set again on the panel, so that what it
  holds takes them without rules of its own. The sheet is loaded after the
  looks' sheets and names the panel as closely as their rules, so that it
  wins by coming later.

## The people selected and their orders

What is drawn for the people selected is a slate too, the same in every look
(`UnitPanel` and `Orders` in `src/ui/Hud.tsx`, the "The people selected"
and "The orders" sections of `hud.css`; Erik, 2026-12-15, from the slate mock-up).

- At the foot of the side column, above the minimap, one slate per
  selection. Each kind has its name in Shippori Mincho B1 with the count at
  the far end. Under it is one box per person, vermilion up to that person's
  health over the dark slate, with their rank as pale pips. Clicking a box
  selects that one alone, and Shift-clicking leaves it out. One person, or
  more than `MOST_FACES`, gets no boxes: the kind shows its mean health as a
  bar instead. The kind's line has the kind's words and mean health in its
  tooltip. There is no rank word.
- At the foot of the screen, in its middle and over the map, one slate holds
  the orders. Each key is its sign over its word in small capitals: Attack,
  Move, Patrol, Raid (soldiers only), Hold (soldiers only), Stop. With soldiers
  selected, a hairline is followed by the abilities: Wall, Volley, Charge. Each
  ability keeps its place, dimmed, where none of its kind is selected. The
  powder left stands in the Volley key's corner. An armed order or a pressed
  ability is vermilion. The full name and the key are in the tooltip, and a
  small gold letter sits in the key's corner where there is a mouse.
- While an order waits for its click, what the click does is said over the
  slate, on the map with a shadow under it. The old line that always said
  "Right-click to send" is gone.
- The army's keys on the bottom edge are one slate with a hairline between
  keys. The groups are small slates, and the group selected is vermilion.
  A finger's rail is a slate of 44px squares. Where the orders are up, the
  army and the groups stop short of them and wrap upward instead. On a small
  screen the orders stand on the same row, against the people selected at
  the right rather than in the middle, so that they clear the army.
- The build fan is unchanged: the mock-up's "← Build" key was not built.
