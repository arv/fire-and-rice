# The interface's look

Every screen (the match, the start menu, the map editor, the replay list)
wears one look, slate (One look, below), after Erik's "more game like UI and
less finance app... more like battle realms / northgard / warcraft"
(2026-12-04). The tokens and what the screens share are in
`src/ui/theme.css`; restyle through them, not per panel.

| Material | Job | Tokens and classes |
|---|---|---|
| Slate | Every panel over the map: dark, so it holds over snow, grass and dusk alike. Slate `#2b3547`, a 3px ink edge `#161b26`, a pale line inside it; pale words `#f3e8c8` | `--slate`, `--slate-lit`, `--slate-dark`, `--slate-ink`, `--slate-line`, `--slate-hair`; `--slate-edge` and `--slate-inset` for a rule that takes the edge alone. The slate rule in `hud.css` and `.hud .panel` wear them |
| Lit slate | What is pressed: buttons, keys. A hairline round it, the pale line under the pointer | `--board`, `--board-lit`, `--raised` |
| Washi paper | What is written to the player, and what the match asks: tooltips, notices, a mission's orders, a rival's offer, the question before a surrender, the end of the match. Ink text, ruled in ink (`--ruled`), its corners scooped (`corner-shape: scoop`). The rule redefines `--ink`, `--faint`, `--warn`, `--good`, `--board` and the rest on paper, so what lies on it is inked | `--paper`, `--fibre`, `--paper-ink`, `--paper-soft`, `--paper-faint`, `--paper-warn`, `--paper-danger`, `--paper-good`, `--paper-line` |

The tokens the panels wore before slate keep their names (`--lacquer`,
`--lacquer-solid`, `--gloss`, `--speck`, `--board`, `--sealed`, `--brass`,
`--gilt`, `--well`, `--line`, `--edge`) and now hold slate's values, so that
nothing that still names them shows brown or gilt. The lacquer frame
(`--frame`), the brocade mount (`--mount`), the torn edge of paper
(`--deckle`), the cedar's grain (`--grain`) and the seigaiha in window heads
(`--seigaiha`) are gone, with their drawings.

## What is drawn

| Token | Worn by | What it is |
|---|---|---|
| `--brush` | A building's name (under it), a section's head (beside it), the settings' title | A rule drawn with a brush: pressed down at the left, lifted as it goes |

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
| `--art-fusuma` | A mission's orders | A sliding door's painting of maple and iris, under a wash of paper (94% to 88%) | Plain paper |

Paper's inks are not far over 4.5:1 on the flat token (5.4 to 11.8, less at
a sheet's foot), so what lies under them has little room.
`src/ui/uiArt.test.ts` measures every pixel of the paper and of the painting
under its wash against every ink, and fails under 4.5:1. The texture as it
comes from the pack fails it (3.5); so does the painting under a wash of 87%,
and so does the slate spec's faint ink `#5a6478` (4.5): paper's faint is
`#4a5366`.

**Vermilion** (`--sealed`, with `--on-accent` for words on it) marks what is
chosen, as a seal does: a pressed button, the open tab, the one to press in a
dialog; it is the only accent, and words on it are `#fbecd4`. **Gold**
(`--gold`, the default `--warn`) is a warning on slate;
**leaf** (`--leaf`, the default `--good`) is what goes well.

- **Type.** Shippori Mincho B1 (`--display`, `--serif`) for a name or a
  title, a window's and a dialog's too; Fira Sans Condensed (`--text`) for
  everything read or counted, and in capitals for a label. Fira's figures
  are all one width (`tabular-nums`); the serif's are not, so never set a
  changing number in it. Lilita One and Nunito are no longer used by any
  screen; their files and `@font-face` are still there.
- A key's corners are nearly square (`--radius`); a slate's are rounded
  (9px), paper's scooped. Round only what is round besides: the season
  crest, a medal, the well behind a figure.
- No pattern on a panel: slate is flat.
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
- Text is 4.5:1 or better on its ground: pale on slate 10.1:1, faint on
  slate 6.5:1, faint on a key 4.9:1 (4.5:1 lit), gold on slate 8.7:1, ink on
  paper 11.8:1, faint on paper 5.9:1, words on vermilion 4.7:1, a sign on
  its medal 5.9:1.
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
- The map editor and the replay list wore the same tokens (lacquer panels,
  cedar buttons, wells for fields) until they went to slate: One look,
  below. Space Grotesk is no longer used by any screen;
  its files and `@font-face` are still there.
- Going to slate moved a window, Menu's list and the account's dialogs by
  2px a side (a 3px ink edge where the lacquer had 1px), and paper by half a
  pixel (a 1.5px rule where the torn edge kept 1px).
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

## One look

There is one look, and nothing to choose (Erik, 2026-12-15: "Remove the look
setting"). The 3D view is lit, with its own lights and filters, and the HUD
floats on it (`float.css` over `hud.css`), with the slates below for the
build fan, the minimap, the top bar and what is selected.

The map editor, the guide and the replay shelf are in slate too (Erik,
2026-12-15: "The editor and the guide should also use Slate", then "Restyle
replay shelf"). Each sheet names its own slate inks over the base theme's
names, so nothing of the lacquer shows:

- The editor (`src/editor/editor.css`): a panel is a slate as the match's
  are (slate, a 3px ink edge, a pale line inside it), its name in the serif
  with a vermilion rule under it, a section's head in the labels' condensed
  capitals. A key is lit slate in a hairline; what is chosen, and Play, is
  vermilion. The question it asks is a sheet of washi ruled in ink, as the
  settings are.
- The guide (`src/areas/docs/docs.css`): the ground, the bar and the side
  list are slate, written in pale; the name stands beside a vermilion seal;
  what is read is a sheet of washi in an ink edge, in the menu's serif; a
  card is ruled in ink with scooped corners. What is open, or under the
  pointer, is a block of vermilion.
- The replay shelf (`src/areas/replays/styles.ts`): the guide's slate bar
  for a head; each replay is a slate, a quit one darker; Refresh is a key
  of lit slate and Watch a block of vermilion.
- The rest of the match (2026-12-16): the base theme's tokens hold slate's
  values, so every panel that was lacquer is a slate. The windows from the
  top bar (distribution, statistics, policies), Menu's list and the watch
  panel are slates with the serif for a title; a key is lit slate, what is
  chosen vermilion. What the match asks or tells (the question before a
  surrender, the end of the match, a mission's orders, notices, a rival's
  offer, tooltips) is washi ruled in ink, scooped at the corners, as the
  editor's question and the guide's cards are. The editor and the replay
  shelf read and count in Fira Sans Condensed, as the match does.

There were two, Floating and Woodblock print, chosen under Interface in the
settings. The print drew the view in flat shaders and the HUD, the editor,
the shelf and the guide as indigo plates and washi cards. Its shaders were
taken out first (Erik, 2026-12-15: "The 3D graphics engine with the shader
trick that we did for print can go away"), then the choice and its sheets. A
`look` in settings saved before is dropped as they are read
(`viewSettings.ts`). What is left of the print is the start menu's layout
(below).

## The start menu

The start menu, its pages and the lobby have one look (`menu-slate.css`
over `menu.css`), which is the print's start screen in the slate's inks
(Erik, 2026-12-15: "Take the existing print look start screen and make it
fit with the slate theme. I want that to be the only start screen"): a sheet
of washi down the left in a slate frame, its words in slate ink, what is
pressed ruled in ink with scooped corners, vermilion for what is chosen and
for the rules, and the lit village clear beside it. Round the page is an ink
edge with a pale line inside it, as round a panel of the HUD. Its frames are
in `src/ui/art/slate`.

## The build fan

The build menu is a fan in the screen's lower left corner (`src/ui/BuildFan.tsx`,
`src/ui/fan/`), the same on every screen (Erik, 2026-12-15:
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

The minimap's face is round (Erik, 2026-12-15: "Now do the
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

The top bar is a slate, after the build fan and the minimap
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

The panel for a selected building is one slate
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
  look's sheet and names the panel as closely as their rules, so that it
  wins by coming later.

## The people selected and their orders

What is drawn for the people selected is a slate too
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
  ability is vermilion. The full name and the key are in the tooltip, and where
  there is a mouse the key's letter is gold in the word itself (Erik,
  2026-12-16: "the mnemonics should be on the text labels").
- While an order waits for its click, what the click does is said over the
  slate, on the map with a shadow under it. The old line that always said
  "Right-click to send" is gone.
- The army's keys are one slate with a hairline between keys. The groups
  are small slates, and the group selected is vermilion. Both stand in a
  row of their own under the top bar, at the left, where the open build fan
  does not cover them (Erik, 2026-12-16: on the bottom edge "they get
  covered by the build menu"). The row keeps its height while it is empty,
  so the news under it does not move when the first soldier comes. A small
  screen still has both on its bottom edge, under the thumb, and the open
  fan covers them there.
- A finger's rail is a slate of 44px squares on the bottom edge. Where the
  orders are up, the rail and a placing hint stop short of them and wrap
  upward instead. On a small screen the orders stand on the same row,
  against the people selected at the right rather than in the middle, so
  that they clear the army.
- The build fan is unchanged: the mock-up's "← Build" key was not built.
