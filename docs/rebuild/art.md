# Art: first buildings and units from the Synty pack

The preview is in [tools/art](../../tools/art). Read
[asset-licence.md](asset-licence.md) first: **no file from the pack, and
nothing derived from it, goes into this repository.** What is committed here is
our own code and recipes: piece names and where to put them.

## Running it

The art lives in `synty/`, a clone of the private `arv/fire-and-rice-art`
that this repository ignores (`synty.lock.json` names the commit). The default
is `synty/glb` (a copy of the converted export, with `manifest.json` and
`textures/`); `SERF_ART_DIR` points somewhere else. A worktree, which has no
`synty/` of its own, reads the main checkout's copy.

```bash
pnpm exec vite --config tools/art/vite.config.ts
```

The server listens on this machine only, on port 5190 unless `PORT` is set.
It serves `.glb`, `.gltf`, `.png` and `.json` from that folder under `/art/`
(and [the animals](#the-other-animals) under `/animals/`), with no
listings, and only while developing. Nothing here is part of a build.

| Address | Shows |
|---|---|
| `/?view=lineup&zoom=34` | every building in a row for its tier, through the game camera (`&tier=2` shows one tier close, `&labels=0` hides the names) |
| `/?view=lineup&show=units&zoom=34` | every job, the soldiers, the pack horse and the boat at true scale |
| `/?view=lineup&show=harbour` | the harbour with the boat in its berth |
| `/` | every building on its footprint, at the game's 45° pitch |
| `/?focus=fort,market` | some of them up close (`&roof=tile` or `shingle` tries another tier) |
| `/?view=units` | the workers, soldiers, pack horse and boat (`&focus=`, `&turn=`, `&height=` looks higher or lower) |
| `/?view=town&zoom=34&people=1` | a town with every design in it, through the game camera (`zoom` is the distance in tiles; `&pitch=90` looks straight down) |
| `/?view=compare&distance=12` | the woodcutter as the pack comes, beside the painted style |
| `/?view=animals` | the twelve animals beside a worker |
| `/?view=pieces&match=^SM_Bld_Roof` | raw pieces with their pivots, for writing recipes |

Drag to orbit, right-drag to pan, wheel to zoom.

```bash
pnpm exec tsc -p tools/art --noEmit
```

`pnpm typecheck` runs it too.

## What is in it

| File | What it holds |
|---|---|
| `recipes/types.ts`, `recipes/unitTypes.ts` | the shape of a recipe: plain data |
| `recipes/kit.ts` | the one kit: walls, posts, roof, plus palisade and log stack. Helpers return plain parts |
| `recipes/buildings.ts` | the ten tier I buildings |
| `recipes/units.ts` | nine workers and three soldiers |
| `lib/artLibrary.ts` | loads a piece by name, binds materials by name, paints skin |
| `lib/assemble.ts`, `lib/roof.ts`, `lib/surfaces.ts` | recipe to three.js group |
| `paint/` | painting code copied from the `japan` branch |
| `lib/unit.ts`, `lib/animals.ts`, `lib/tack.ts` | static poses, things in hands, the animal pack, reins and stirrups |
| `lib/horse.ts`, `lib/horseShape.ts`, `lib/horseRig.ts`, `lib/horseTack.ts`, `lib/surfaceNet.ts` | [the horse](#the-horse): its mesh and paint, skeleton and tack |

**Scale.** Recipes are in metres from the middle of the footprint, door to
the south (+z). One tile is `METRES_PER_TILE` = 4 m, so S is 4 m, M 8 m and
L 12 m. The game scales a group by 1/4.

**Kit.** `house()` builds walls from the pack's 2.5 × 3 m modules
(`SM_Bld_Wall_01`, `_Doorway_02`, `_Window_01`, `_07`, `_08`), corner posts
from `SM_Bld_Wall_Pillar_01`, and a gabled roof made by code. A doorway gets a
dark box behind it so it does not show the grass beyond.

**Tiers.** A roof is `{roof: 'thatch' | 'shingle' | 'tile'}`. Tile lays the
plain tiles of the pack's `MI_Roof_01` texture on our roof shape (the rest of
that image is planks and trim); thatch and shingle textures are
drawn by code on a canvas. Changing that one word changes a building's tier.
The shrine uses the pack's ready-made shrine, which is tiled at every tier. A
piece with `roofing` has its tiled roof covered in ours instead: the temple's
bell tower is shingled this way.

## The look: Synty's own, for now

**Erik's decision (2026-11-30), after seeing the painted example:** "Let's use
Synty's default look for now... there is room for improvements later." So
**do not restyle anything**: buildings and units keep the pack's own materials
and the preview's plain light, as the catalogue, units and town views show
them. We read "default look" as the pack untouched, not the lighting in Synty's
store pictures. The tier I thatch, which he chose to keep earlier the same day,
stays, since the pack has none.

The painted example below is kept for those later improvements. It is not what
the game should use.

### Painted example

Erik, 2026-11-30: Battle Realms is the inspiration for look and feel. Earlier,
on the `japan` branch, he approved a landscape and a painted peasant hut after
it, wanted each building its own shape built round what it does, rejected comic
ink outlines for good, and complained of floating things, wrongly held tools
(a blade's edge faces down at rest) and oversized hammers and axes.

`?view=compare` shows the woodcutter twice through the game camera: left as
the pack comes, right restyled. Only that one building was restyled.

What makes the right-hand side:

| Layer | Where |
|---|---|
| Warm, strong light: exposure 1.34, hemisphere 1.25, sun `#ffe6bd` at 2.95 | `lib/stage.ts` (`japan`'s numbers) |
| Painted grass and worn earth, with grass tufts | `paint/ground.ts` (from `japan`), `lib/paintedGround.ts` |
| Amber thatch that swells and frays, a swept ridge beam, crossed gable timbers | `lib/sweptRoof.ts` |
| Painted straw, grain and boards on code-built parts | `src/render/paintKit.ts`, `paint/surfacePaint.ts` (from `japan`) |
| Pack pieces and people warmed, grained and darkened at the foot; leaves left alone | `lib/paintOver.ts` |
| Its own shape: raised house, gable to the front, saw shed, log stack, axe in the block | `recipes/styled.ts` |
| Bushes, ferns, grass, rocks and a bucket from the pack | `recipes/styled.ts` |
| Red for the owner | `views/compare.ts` |

What was looked at: the Battle Realms: Zen Edition screenshots on Steam, and
the pack's own screenshots on
[Synty's store](https://syntystore.com/products/polygon-samurai-empire),
which Erik asked us to look at. None were saved to the repository. The store
shots show what the export lost or we have not yet used: **tile roofs in
several colours with gilt ridge ends and ornaments, paper windows lit from
inside, golden evening light with haze and glow, and ground crowded with
plants, rocks and props.** Only the crowding is tried so far.

The paint shader works in tiles, so it assumes the scene's unit is a tile.
Merging for the game (below) must keep it, or bake the shading.

## What was used

The pack has **no ready-made houses**: Unreal's pre-assembled buildings did
not survive the export. The only whole structures are shrines, a pagoda and
gates. We use one of them (`SM_Bld_Shrine_01`).

| Building | Told apart by | From the pack, besides the kit |
|---|---|---|
| Headquarters | two storeys, drum, banners | drum and stand, straw bags, barrels |
| Woodcutter | log stack, chopping block | axe (generic pack) |
| Charcoal kiln | clay mound with chimney (code) | straw bag, basket |
| Quarry | rock face, cut blocks | two rocks and gravel (recoloured), pickaxe |
| Rice paddy | flooded field in banks | `SM_Env_Rice_01` |
| Fishery | drying rack, jetty out on the real water | fish, basket, barrel |
| Market | cloth stalls, parasol | stalls, parasol, bench, sign, bags, barrels, baskets |
| Shrine | red torii | shrine, torii, stone lanterns |
| Watchtower | height | posts, railing, ladder |
| Fort | palisade, gate, raised keep | stairs, target, barrel |

Units use three bodies: `SK_Chr_Generic_Male_01` for every worker,
`SK_Chr_Soldier_Male_01` for ashigaru and musketeer, and
`SK_Chr_Samurai_Male_01`. They share one skeleton (49 joints, same names,
order and offsets), so **one animation bake serves all three**.

| Unit | Hat | Carries |
|---|---|---|
| Carrier | flat straw | yoke with two buckets |
| Builder | red | hammer |
| Woodcutter | brown | axe |
| Charcoal burner | black | black sack on the back |
| Quarry worker | white | pickaxe |
| Rice farmer | wide pointed straw | sickle |
| Fisher | brown pointed | fish, basket at the hip |
| Merchant | none | pack frame |
| Priest | tall white cap (code) | staff |
| Ashigaru | black war hat | spear, back banner |
| Musketeer | black war hat | matchlock, back banner |
| Mounted samurai | crested helmet | sword, back banner, horse |

In all: 50 pieces, 5.4 MB of GLB and eight textures, 13.2 MB as PNG.

**Pivots.** Pack pieces do not share one: the market counter's is at a corner,
its produce is modelled already at counter height on that same pivot, and
`SM_Prop_Food_Fish_01` is a skewer that stands in the ground. Check a new
piece in `?view=pieces` before placing it.

## The roof kit: the pack's own tiles

Until the castle, nearly every roof was a straight gable made by our code. The
pack has a full tiled-roof kit, and the castle is laid from it with
`recipes/roofKit.ts`: `tileGable({at, turn, length, run, rise, overhang,
ends})` returns the plain parts of one gabled roof. Read it before laying the
next one. Everything below was measured from the GLBs (bounds, vertices) and
checked on screen.

**Frame.** Pieces are in metres, y up, and a roof piece's pivot is on its
**eave line**. A south-facing slope (the way the door faces) has its eave at
z = 0 and climbs towards -z; to face north, turn the piece 180° about its
pivot (so its x range flips to -2.5..0: move the pivot one step along).

| Piece | Size (x, y, z) | Use |
|---|---|---|
| `Roof_01` | 2.5 × 2.12 × 2.5 | Tile slope, eave at z = 0, ridge row at z = -2.5 (41°). 36 triangles: scale it freely in x (length), y (rise), z (run); the tile rows stretch, which is not noticed up to about ±30% |
| `Roof_Half_01` / `_02` | half height / half length | Half a slope, for hoods and short runs |
| `Roof_Edge_01` | 2.5 × 1.5 × 2.48 | The **eave skirt**: starts at the eave pivot, runs 2.48 m out and drops 1.37 m, the front tile plate (the round crests) curling at its lip. This is what makes the roof read as Synty's. Scale z to set the overhang (0.9 m is skirt scale 0.36) |
| `Roof_Edge_Trim_End_01` / `_02` | 0.37 × 1.5 × 2.6 | The cap at the end of a skirt, on a gable end. `_02` is gilt |
| `Roof_Trim_Top_01` | 2.5 × 0.3 × 0.26 | Ridge cap; put it at the ridge height, scale z 1.3 to cover both slopes |
| `Roof_End_0N` and `_Alt_01` | 2 N/2 high, run 2.5 N/2 | Gable **boards** for ridge-along-x roofs: a triangle thick in x, eave at the pivot, climbing towards -z, 2.0 high on a 2.5 run (slightly flatter than `Roof_01`, so scale y by 2.12/2.0 to meet the ridge). `_Alt_01` carries the plaster infill (`MI_Wall_02`) and is the one to use |
| `Roof_Corner_01` / `_02` | 2.7 square | A **valley** (inside corner, V-shaped), pivot at the low end, ridge rows along x = -2.5 and z = -2.5. Not used yet; it is the piece for where a cross gable meets a main roof |
| `Roof_Corner_Small_*`, `Roof_Edge_Corner_*` | | Corner and eave-corner bits for hips. Not used yet; **hipped roofs are not built**, only gables |
| `Roof_Cap_01`, `Roof_Trim_Cap_01..06` | | Ornamental ridge ends and hip tops, some gilt |
| `Ornament_01`, `_02` | 3.5 × 3.7, 3.6 × 3.1 | The big **horns** that stand on the ends of a keep's ridge in Synty's pictures. Pivot at the foot, curving to -x; mirror with a 180° turn. They are `MI_Roof_Gold_01`, which the export left black, so the castle gives them `surface: 'straw'` |
| `Wall_Slope_02`, `_Corner_02`, `_Edge_02` | 2.5 × 3 × 1.46 | The stone base (pivot at the top edge, falls to +z) |
| `Steps_02` | 3.1 × 0.53 × 1.4 | Wide steps, pivot at the middle of the foot, rising towards -z |
| `Railing_01`, `Prop_Brazier_01`, `Prop_Lantern_06`, `Prop_Barrel_0N` | | Pivots are at the foot, middle |

**One roof**, ridge along x, centred on `at` (the eave line height at the middle
of the ridge): per 2.5 m of ridge, two `Roof_01` and two `Roof_Edge_01` (south
and the turned north one), one `Roof_Trim_Top_01`; at each closed end, two
`Roof_End_02_Alt_01` and two `Roof_Edge_Trim_End_01`. That is about 640
triangles a metre of ridge. A roof's eave line must sit **just under the top of
its walls** and its run reaches just past the wall face, or the wall top shows
above the tiles.

**Set the eave with `eaveY`**, not by eye: a roof must pass over the wall tops and
over the corner posts, which are 0.45 m thick and reach 0.25 m past the wall, so
`run` is at least the wall's half-depth plus 0.35. Set lower, the plaster top
and the post ends show through the tiles as pale strips with dark blocks.
`src/render/art/roofClearance.test.ts` checks every design that lays pack
slopes.

**Stacking storeys** (castle): each upper storey stands on a hidden floor
inside the roof below it. The roof below hides the lower part of its walls, so
make storeys 2.4 to 2.6 m high and give every roof a ridge along the same axis
(x) so the slopes step back and each storey's walls show above the one under it.
A cross gable (ridge turned 90°, `ends: [true, false]`, its far end buried in
the main slope) breaks the front over the door. Its ridge must stay below the
main roof where the far end ends, or it pokes out of the back.

**Banners.** A building's banner is the pack's own nobori pole, `SM_Prop_Banner_04`
(4.66 m, a cross-bar reaching 1.22 m along its +z, cords), scaled to the flag's
height, with a plain whole cloth of the owner's colour hung from the bar (coloured
by `team`), edged with thin cream bands, and the pack's own family crest on it, one for each seat: the ring of lozenges for
seat 0 (blue), the tomoe for 1 (red), the star in a ring for 2 (purple) and the
reel for 3 (amber). `tools/art/cutCrests.py` cuts the four out of the atlas
`T_PolygonSamuraiEmpire_01_A.png` once, into `synty/glb/textures/Serf_Crests_01.png`
(a 1024 px sheet, cream on clear, in the private art folder like the rest of the
pack's textures; run it again if the atlas changes). The banner's crest quad is
flagged (`userData.crest`, which `bake.ts` writes as `aArt.z` = 2), and the art
material's shader (`artMaterial.ts`) moves it to the cell of the seat whose
colour the instance has, so one baked building shows each owner's own crest. In
the preview the crest follows the `team` colour. The sheet is one more layer of
the game's texture array. `dropCloth` in `lib/assemble.ts` removes the pack's own
cloth from the mesh (the triangles in the plane x = 0 with UVs under 0.2 and v
0.3 to 0.5 of the atlas). Keeping it was tried and looked broken from the game
camera: its quad and crest panel are offset from each other, and the navy is
fixed. `Banner_02`/`_10` are 8.3 m, `_03` 5.2 m, `_05` is the fan standard, `_01`,
`_06`..`_08` hang cloth only. Soldiers' back banners (`unit.ts`) are the
old box flag with the same crest on the cloth in place of the square mark
(`crestMon`, two quads): hundreds are drawn at once, and the pole alone costs 752.
The walkers' shader (`walker/instancedAnimation.ts`) picks the crest's seat from
the instance's tint, as buildings do from the instance colour.

**The tile colour** is set in one place, `ROOF_COLOUR` in `recipes/roofKit.ts`
(`slate` is the pack's own, `blue`, `green`, `red` are factors the pack's
texture is multiplied by; `?roof=red` tries another in the preview and the dev
scene). Erik chose to colour the castle's and the headquarters' roofs
(2026-12-02); the other tiled buildings stay slate. Blue-grey was picked from
four: green-teal vanishes into the grass, red-brown merges with the village's
thatch and timber and with the red seat, and blue-grey keeps the tile shading,
stands out from ground, thatch and timber, and is muted beside the seat blue.
The texture's slate is dark, so the factors run above 1 and rely on the game's
vertex colour passing them through.

**The pack has only slate** (`T_Roof_01_TGA.png` holds only slate and planks).
Synty's screenshots show red and green roofs: those are Unreal material
variants that the export did not carry, so our roofs are dark where theirs
are mixed.

## Missing from the pack

| Missing | What stands in |
|---|---|
| **A horse** (there are no animals at all) | our own, built in code, [below](#the-horse) |
| Thatch and shingle roofs | our roof shape with drawn textures |
| Charcoal kiln | code-built dome and chimney (`SM_Prop_Furnace_01` is there for the tatara later) |
| Fishing net | the fisher holds a fish; the fishery has a rack |
| Priest's cap | a code-built drum |
| A fish that reads as one | `lib/fish.ts` (the pack's two are a skewer and a split dried fish) |
| Solid timber palisade | code-built stakes (the pack's bamboo fence reads as a ranch fence) |
| Paddy water and banks, quarry blocks, stall awnings, team banners | code-built blocks |
| Water, glass and other Unreal-only materials | flat colours (the game's water is [our shader](#the-landscape)) |
| Character skin and colour variants | see below |
| Animations for these characters | see below |

Things the export lost, and what `artLibrary.ts` does about them:

- **Skin.** Faces and hands map to a patch of the palette that Unreal tinted;
  it is white in the palette variants checked. For skinned meshes only, we
  paint one skin colour on that patch of a copy of the palette, in memory.
  Everyone has the same tone.
- **Foliage** is flat cards that light nearly black. It gets a little
  self-light.
- **Rocks** came out nearly black. A recipe part can set `surface` to replace
  a piece's materials with a plain colour.

## Animations

The characters have none. In the preview, poses are static (the game's clips are
in [In the game](#in-the-game)): `applyPose` turns each limb to
point where the recipe says. A hand with something on it then closes into a
`fist`, its thumb on top. The wrist turns after everything is placed, so no
recipe's things move: the elbow bends to bring the closed hand round the
handle. Put a handle about 5.5 cm along the flat hand from the wrist and
1 cm out from the palm (`HANDLE` in `lib/unit.ts`).
A recipe's `hands` can ask instead for `bar` (closed, wrist as posed: the
carrier's yoke, poses made to fit), `clasp` or `under` (cupped beside or below
a load) or `open`, also for a hand on something that hangs from another bone.

The export includes seven Epic mannequin clips. **Do not use them:** Epic's
own sample content is normally licensed for Unreal only (not checked against
this project's copy), and it is a different skeleton.

The game's clips are simple ones made in code. These would be better ones to
get, likely from Mixamo. **Nothing has been signed up for or downloaded; ask
Erik first.** The names below describe what is needed, not Mixamo's clip names,
which have not been searched.

| Who | Clips |
|---|---|
| Everyone | idle, walk |
| Carriers | walk holding a load in both arms, walk with a shoulder yoke |
| Workers | chop (woodcutter), pick swing (quarry), reap bent over (farmer), hammer (builder), haul or cast from the water (fisher), talk and trade (merchant), pray (priest), tend a fire (charcoal burner) |
| Ashigaru | spear idle, walk, run, thrust, braced spear wall, hit, death |
| Musketeer | idle, walk, aim, fire, reload, club or short-sword attack, hit, death |
| Samurai | seated idle, seated slash, seated charge, fall, death |
| Horse | none to get: [the horse](#the-horse)'s are made in code |

Mixamo files must be kept with the private art, not in the repository.

## The horse

The samurai's mount, the pack horse and the horse as a good are one horse,
**built in code** (2026-12-03): a stocky Japanese horse like the Kiso, with a
deep barrel, a thick arched neck, a big head, short sturdy legs with feathered
hooves, a standing mane and forelock and a full tail. It replaced Quaternius's
horse, which Erik found ugly and badly moving: 2,182 flat facets cannot be
made smooth, and its hooves hang from IK control bones outside the legs, so
its knees and hocks could not be folded properly.

- **Shape** (`lib/horseShape.ts`): tapered capsules and ellipsoids melted into
  one distance field, skinned by surface nets, thinned to 2,900 triangles
  (`lib/surfaceNet.ts`) and drawn back onto the field, so its normals are
  smooth. Hooves, mane, tail, ears and eyes are added as their own pieces:
  3,850 triangles in all.
- **Paint** is in vertex colours: brush strokes along the body, shade in the
  hollows, a pale belly and muzzle, legs darkening to the points. Three coats,
  `bay`, `black` (with a star and one sock) and `dun` (with a stripe down the
  back). A unit's number picks its coat (`coatOf`, `peopleLayer.ts`).
- **Skeleton** (`lib/horseRig.ts`): 34 bones, all children of the model and
  bound with no turn of their own, so a pose is each bone's whole place. Each
  leg is upper, middle, cannon, pastern and hoof.
- **Tack** (`lib/horseTack.ts`): for the rider, a woven cloth in the owner's
  colour with a fringed edge, a lacquered saddle with gilded bows, a breast
  strap and crupper with red tassels and a bridle; for a pack horse, a straw
  mat, the owner's cloth, a wooden pack saddle, tassels in the owner's colour
  and a lead rope. Reins and stirrups are in `lib/tack.ts`.

Its size follows `SADDLE_HEIGHT`, 1.6 m. It was 1.37 m until Erik found the
horse a bit small for the samurai, so it is bigger than Japan's small horses
really were.

**Motion** (`src/render/art/horseGait.ts`) is all posed in code and baked once
for the three coats. In a gait each hoof has its own path, flat on the ground
and going back at the horse's pace while down (`horseGait.test.ts`), and the
leg is solved to meet it: a fore leg is a straight strut while it bears and
folds at the knee in the air; a hind leg folds at stifle and hock together.

| Clip | What moves | Tiles a cycle |
|---|---|--:|
| `Walk` | four beats, hind then fore on each side; quarters and forehand rise in turn, hips and shoulders swing, the head nods | 0.42 |
| `Trot` | diagonal pairs with a moment in the air between; the body bounces, the neck stays arched, tail and mane lag behind | 0.76 |
| `Gallop` | hind, hind, fore, fore, then nothing on the ground; the horse rocks | 1.05 |
| `Idle` | 11 s: rests a hind leg, looks round, flicks ears and tail, lowers its head to graze, shakes it, paws | |
| `Death` | the forehand goes first, then it rolls onto its off side | |

The game picks the gait by pace (`HORSE_UP`, `HORSE_DOWN`): it walks below
about 0.6 tiles a second and gallops above about 1.7. At the sim's paces,
which are unchanged, a pack horse (1.35) trots at about 1.8 strides a second
and a samurai's horse (2.16) gallops at about 2.1; with the foot it trots. So
**the walk shows only while a horse is slow**: at a pack horse's usual pace it
would have to take over three strides a second.

The strides, the share of each on the ground and how far the legs swing were
set against measured horses (2026-12-04): legs reach about 25° either side of
upright, the knee folds about 90° in the air and the hock about 55°, the body
rises and falls about 7 cm in the trot, and a hoof is highest early in its
swing and low as it reaches forward to land.

**Cost** (2026-12-03, one Mac, headless Chrome): the horse mesh went from
2,182 to 3,850 triangles, the ridden horse from 3,398 to 5,776 and the loaded
pack horse's from 4,342 to 6,332. Sixty horses drew in about the same GPU time
as before (2.8 to 3.0 ms a frame against 2.8). Assembling the art cold takes
about 0.8 s longer (3.0 s against 2.2), nearly all meshing the horse, and the
pack is 144 MB against 142.

Looking: `cast.html?keys=packHorse&clip=run&frames=8&wrap=4&turn=90&coat=bay`
films a cycle side on (`walk`, `run` for the trot, `charge` on `samurai` for
the gallop, `idle`, `death`). `?view=units&focus=samurai&clip=Gallop&time=0.15`
holds a moment in the preview.

**Quaternius's pack.** The horse used until 2026-12-03 is from
[Quaternius's Ultimate Animated Animal Pack](https://quaternius.com/packs/ultimateanimatedanimals.html).
That page gives the pack as **CC0**. Erik downloaded `Horse.gltf` from the
official Google Drive folder on 2026-11-30, after the same folder refused our
download for being over its limit. The pack's `License.txt` was **not**
obtained, so the licence rests on the page. Erik then sent all twelve of the
pack's glTF models as a zip, "in case we want to use them as doodads or some
other reason". They live with the private art, in `synty/animals`
(`SERF_ANIMALS_DIR` moves it), and the dev server serves them under
`/animals/`. CC0 would allow committing them; we have not. **The game draws only the
deer, the stag and the fox**, as wandering scenery ("Wildlife" below);
`?view=animals` loads all twelve.

## The other animals

`?view=animals` shows all twelve beside a worker (`&clip=Walk&time=0.3` holds a
moment). Each is one self-contained file: 1,848 to 3,670 triangles, 38 to 51
joints, four to eight flat colours, no textures.

| Models | Clips |
|---|---|
| Horse, white horse, donkey, cow, bull, deer, stag, alpaca | 13: `Idle`, `Idle_2`, `Idle_Headlow`, two `Idle_HitReact`, `Eating`, `Walk`, `Gallop`, `Gallop_Jump`, `Jump_toIdle`, two `Attack`, `Death` |
| Fox, wolf, husky, Shiba Inu | 12: one `Attack` in place of the two, and `Idle_2_HeadLow`, `Jump_ToIdle` spelled their own way. No kick |

**They are not to one scale.** At the horse's scale the fox is nearly as tall
as the deer, so `ANIMAL_SIZE` in `lib/animals.ts` shrinks some. Those numbers
were judged by eye.

Decided (Erik, 2026-12-10): deer, stag and fox as wildlife, below. Possible
uses, none decided and none in the design: the wolf as wildlife; the Shiba Inu
around villages; donkey, ox (the bull) or white horse as pack and cart animals.
The alpaca and husky do not belong in this setting.
Skeletons differ (at least by joint count), so expect one bake per kind used.

**Wildlife.** View only: the sim never hears of them, they block nobody and
nobody can target them. `render/wildlife/wander.ts` is the pure logic (groups
of deer with the odd stag, lone foxes; on open ground off trails, buildings and
water; they graze, stand, amble, and bolt at a gallop when a person is within a
few tiles), `kinds.ts` their sizes and gaits (true scale: backs 0.95, 1.1 and
0.40 m), `art/wildlifeKit.ts` bakes the three models into the unit kit
(`UnitKit.wildlife`: one geometry and one bone bake each, 1.8 to 2.1 thousand
triangles, about 3 MB in the pack) and `art/wildlifeLayer.ts` draws them as
instanced crowds like the people, only those in view and on ground the viewer
has seen. A pack made before them has no `wildlife`, and the map has none.

## Triangle counts

As the preview counts them, without ground or shadows. "Draws now" is one per
mesh. "Materials" is the draw calls one building would cost once its parts are
merged by material.

| Building | Triangles | Draws now | Materials |
|---|--:|--:|--:|
| Headquarters (manor of the pack's tiles; 18,045 and 110 meshes when thatched) | 28,221 | 152 | 12 |
| Woodcutter | 1,638 | 44 | 10 |
| Charcoal kiln | 2,278 | 17 | 6 |
| Quarry | 5,524 | 18 | 5 |
| Rice paddy | 1,990 | 83 | 6 |
| Fishery | 3,530 | 42 | 11 |
| Market | 20,616 | 52 | 8 |
| Shrine | 6,422 | 9 | 5 |
| Watchtower | 3,300 | 25 | 5 |
| Fort | 8,989 | 231 | 12 |
| Castle (laid from the pack's roof pieces) | 29,902 | 215 | 15 |

| Unit | Triangles |
|---|--:|
| Villagers, dressed (2026-12-03) | 3,500 – 4,500; the fisher, with net and cape, 7,270 |
| Ashigaru, musketeer | 5,328, 5,478 |
| Mounted samurai with horse and saddle, as the game draws them | 16,142 (rider 10,366, horse and tack 5,776) |
| Pack horse with its tack; a horse alone | 6,332; 3,850 |

The crowd test held 60 fps with 1000 people of 3,264 triangles, and 33 M
triangles was far too many ([crowd.md](crowd.md)). These units fit. The
market is the one building worth slimming.

The town view (15 buildings, 72 people, nothing merged or instanced) drew
about 790,000 triangles in about 2,900 draw calls, shadows included. Frame
rate was **not** measured.

## In the game

The game draws everything from this art, and cannot start without it. If it does
not arrive, the player gets a message with a way to try again. The dev server
reads it from the private folder; a production build carries it as finished files
(below). The tests need none of it.

```bash
pnpm dev
```

The server hands `/art/` and `/animals/` to this machine only
(`build/privateArtPlugin.ts`).
macOS may ask once whether `node` may read the Documents folder. Until that is
answered, every request to the server hangs.

The code is in [src/render/art](../../src/render/art). It imports the recipes
from `tools/art`.

- **One material for all static art.** Every texture is a layer of one 1024²
  texture array, and each vertex says its layer and whether it takes the
  owner's colour. A building is then one geometry, drawn instanced. See-through
  texels are filled from their neighbours, or leaves filter to black.
- **Relief** is the pack's own normal maps, paired with its pictures by
  `materials.json`: a second array of the same layers, 512² and two bytes a
  texel (`ArtAtlas.relief`), level where a texture has none. The shader works
  out which way a picture runs from pixel to pixel (`RELIEF` in
  `artMaterial.ts`), so no vertex carries a tangent. Measured, the maps' green
  leans up, not down as Unreal's own do. Where the roofs' is see-through it is
  black, so it is laid on level first. Snow fills three quarters of it. Leaves
  have none (flat cards that light themselves), nor do the surfaces our code
  paints: thatch, shingles, the horses, people's clothes.
- **Roughness.** Lacquer, fired tiles, planed boards and polished steel gleam
  in the sun; thatch, plaster, cloth, leaves and snow do not. A layer with no
  holes keeps its roughness in its alpha, so it costs no texture and no read.
  The pack has no maps for it (`T_Roof_01_Spec.png` only marks the gilt eave,
  and what `materials.json` calls `metallicRoughness` on the generic material
  is a sheet of glowing colours), so `src/render/art/roughness.ts` reads them
  off the paint: a rule for each texture, by the texel's colour. A texture
  with no rule is dull and is drawn as if there were no roughness. The
  pack's shared colour sheets are nearly all dull, as one grey is steel on one
  piece and stone on the next: the blades and the gilt horns do not gleam.
  What is coloured by vertex and smooth takes the `glazed()` texture
  (`tools/art/lib/surfaces.ts`). The light is Lambert's with a GGX term added
  (`artMaterial.ts`), not three's standard material, which would pay for
  reflections there is nothing to make. The preview does not show it.
- **Buildings** stand on the highest corner of their ground (raised at most
  0.3 tiles over the mean), with an earth footing below, so that flat yards and
  paddies are not buried. One going up is clipped at the height reached, inside
  a scaffold of bamboo and timber lashed with rope. The scaffold is made for
  each design from its model (`scaffold.ts`, `massing.ts`): its poles stand a
  step outside the widest the walls and eaves get and stop where the roof
  closes, a tower over a hall gets a ring of its own standing on the roof
  below, and a lift is 1.8 m. Its feet go deep enough for the shader to set
  them on the ground of a slope. It is put up one lift ahead of the walls. A
  site has no pad of earth: only the owner's banner, staked.
- **Fields are dug, not raised.** A design with a field (`FieldPart`) has no
  scaffold; it says how it looks at each stage of the work (`dug` in
  `recipes/types.ts`, built from `recipes/earthwork.ts`): plots or rows marked
  with pegs and string, then dug or tilled one after another, with no crop and
  no water until it is done. A paddy's year (`paddyLook`) begins when it is
  built.
- Designs without a banner of their own got a small one (21 of
  the 26; **Erik has not seen this decided**).
- **People** are one `WalkerCrowd` per design. The pack has no clips, so each
  is posed in code from the design's pose (`clips.ts`) and baked. The horse
  has [clips of its own](#the-horse), and the rider follows a bone of its back
  until either dies. The stirrups belong to the horse.
- **Tools and weapons move on bones of their own** (`toolSwing.ts`): the axe,
  pick, spade, hammers, sickle, spear, matchlock and sword. A design holds each
  in the right hand, as it is carried. A clip says where it goes, and each
  arm brings its fist round a set place on the handle; the dead let it fall.
  The places are per piece, so a new tool needs a row there. The ashigaru's
  spear is 3.6 m (Erik, 2026-12-15, picked from five side by side): the pack's
  2.5 m piece with its shaft drawn out under the collar (`drawn` on an item)
  and its head left as it was. Grown whole to 4 m it had a blade a metre long
  on a shaft 8 cm thick. Its hands' places are measured from the butt. What a design
  builds out of rods (the net, wand, staves, oar, pestle) stays in the hand.
- **The clips** are in `clips.ts` (walking, standing, falling),
  `workClips.ts` (each trade) and `soldierClips.ts`, with `poseHelpers.ts`
  to keep feet on the ground. A musketeer loads for as long as the frame says
  his ability is cooling, and clubs with the stock when fighting goes on. A
  spearman ordered to attack runs with his spear levelled, as does a charging
  samurai with his sword. A hit rocks whoever takes it. `cast.html?clip=fight&
  frames=6` shows moments of a clip side by side.
- **Strides grow with pace** (`gait.ts`). Each gait is baked twice, at its
  shortest stride and its longest, with the same share of the cycle on the
  ground; the crowd draws the two in step, blended by pace (the shader's
  second row), so cadence stays near a real runner's (about 3 steps a second
  at 5.4 m/s, 3.6 on a road) and no foot slides (`gait.test.ts`). A clip
  being left goes on playing under the new one while it fades.
- **No crouch** (`gait.ts`, 2026-12-08, Erik: the walking "still does not
  look natural"). The hips are worked out moment by moment, as high as the
  legs reach less what a foot that is down sinks them, and rounded off: a
  walker vaults over a near-straight leg, a runner lands on a bent knee and
  sinks. Before, one height for the whole cycle, set by its worst moment,
  held everyone 5 to 10 cm low with the knees bent 40 to 60 degrees over the
  foot. A load on the back keeps the shoulders still (it swung 25 degrees a
  step), the arms swing more back than forward (the free arm punched), and
  the run lifts its knees less. `gait.test.ts` holds the knees and hips to it.
- **Walk or run by the pace evened out** (`peopleLayer.ts`, 2026-12-08, Erik:
  the start screen's villagers were "half running", one "floating"). The
  choice went by each frame's step, which jumps round bends and on trails,
  so those at a walking pace broke into a run and back again; and a run's
  shortest stride (2.6 m) was played at 2 m a second, hanging in the air
  between steps. Now the pace is evened out over 0.4 s, people walk up to
  2.6 m a second and run down to 2.2, and a run's shortest stride is a 1.7 m
  jog that steps at least four fifths as quick as people do there.
- **One pace drawn as one pace** (`steadyClock.ts`, 2026-12-08, Erik: "why
  are they changing speed"). People were placed between the two newest
  publishes by the time since the newest was seen, which is up to a frame
  late and by a different amount each time: a walker took one long step and
  two short ones, over and over, and the legs sped up and slowed with it.
  Now a clock of its own runs at the frames' pace and is drawn gently to the
  publishes. The start screen walks its village on a steady 50 ms beat, as
  the game's sim does; it walked by however long the frame had been. Frame
  to frame, a start-screen walker's drawn speed changed by a median 11% (36%
  at the 90th percentile); now 1% (5%).
- **A walk that is not stiff** (`gait.ts`, 2026-12-08, Erik: "walking very
  stiff", then "like a marching soldier"). The hips sat low through the
  change of feet and then snapped up onto the straight leg, a pogo stick; a
  walk's hips now rise and fall as one smooth wave, twice a cycle, the
  smallest the legs allow and never above what they reach. The arms swung
  ±30–38° about a point well behind the hip, exactly against the legs; now
  ±16–20°, nearly even each way, a moment after the legs and the forearm a
  moment after that (`back`, `ARM_LAG`). A run keeps its arms as they were.
- **Fighting.** Spearman, musketeer and rider each have two blows (`fight`,
  `fight2`) picked blow by blow; both start and end on the same guard and
  land at the same moment. Whoever is struck flinches (`hit`, blended in for
  a third of a second) as the blow lands, 0.15 s after the sim strikes. A
  shot leaves a flash and a cloud where it was fired. The dead fall a little
  turned from one another.
- **Streaks** (`art/streaks.ts`) follow what is too quick for the eye: an
  arrow, and the end of a soldier's weapon as it comes down. There is no blur
  over the picture. Each is a ribbon worked out afresh from the shot's moment
  or the baked clip, so it keeps no history, and all are one draw call. A
  thrust leaves none: a spear driven out goes along its own shaft.
- **Villagers are dressed by code** (Erik, 2026-12-03: "more Battle
  Realms/Northgard"). `tools/art/lib/dress.ts` takes the pack's thin body in
  one set of clothes and gives it a sturdier build on the same skeleton,
  bigger head and hands, a coat with a skirt to it, a sash, wound shins, and
  painted light and dark; `head.ts` gives it a lean sculpted head in place of
  the pack's box, `face.ts` a face on that, and `headwear.ts` plaited hats and
  head cloths. Each trade says what it wears (`outfit` in
  `designs/units/worker.ts`). The whole coat is the owner's colour. Soldiers
  are dressed the same way, with armour over the coat (`armour.ts`); what the
  pack made for its own wider head, such as hair and the samurai's helmet, is
  drawn in to fit (`squeeze` on an item).
- **Soldiers fly a banner half again as big** as first designed, and both
  horses' saddle cloths take the owner's colour (Erik, 2026-12-01). Their
  navy clothing stays. Health bars sit over the banners.
- **A carrier** has three looks (Erik, 2026-12-01). He wears a wooden back
  frame, empty or loaded. He takes up a carrying pole only for goods that suit
  it: with two tubs for what is small or loose (fish, charcoal, ash, iron
  sand, sulfur, saltpetre), and without them for sake and tea, which hang from
  the cords. `POLE_GOODS` and `SLUNG_GOODS` in `peopleLayer.ts` are the
  lists.
### Start-up, and the pack

Assembling the art from the pieces is the slow part of a start (2026-12-02,
tools/perf/startup.mjs): about 880 requests and 50 MB of GLB and PNG, 28
textures of 4096² and 65 of 2048² decoded and drawn into 1024² layers, 3.3
million vertices merged, every clip baked. It ran in five steps, one after the
other, on the main thread, and the shaders were compiled after it.

`loadArt()` now asks the dev server for a **pack**: the finished result, as it
stands in memory, in two files under `.cache/art-pack/` (git-ignored: they hold
the licensed art, so they are never committed, and a deployed build will need a
form of its own, see below).

- `<key>.pack`: the merged geometry of every building, person, horse, boat,
  good and landscape design, the baked bone textures, the painted woods'
  textures, the anchors; JSON, then every typed array on an 8-byte boundary
  (`src/render/art/pack.ts`). Reading it makes views into one buffer, so nothing
  is parsed or copied. Whole-number attributes (`aArt`, `skinIndex`,
  `tintMask`, `aFit` where it is all 0) are kept in the smallest integer
  array that holds them exactly, about a sixth off the file; the GPU reads the
  same floats.
- `<key>.atlas`: the 1024² layers, RGBA, end to end (84 MB, 20 layers). It is
  asked for in the same breath as the pack and arrives apart from it: until it
  has, the texture array is one white texel a layer, so that the layers can be
  made and their shaders compiled (they do not depend on the pixels); the first
  frame waits for it (`GameArt.ready`).
- **The key** is a hash of every source the kits import (`sourcesOf` in
  `build/artPackPlugin.ts` follows the imports of the four kits, so a recipe,
  a design, `lib/`, the defs and `paintedTrees.ts` are all in it, and the layers
  that only draw the art are not), the pack's `manifest.json` and
  `materials.json`, the name and size of every texture, and three.js's
  version. A changed design is a new key, so there is nothing stale to show. The
  page that finds no pack for the key assembles the art the old way, and sends
  it four seconds after the match is up (`PUT /artpack/current?key=`; the
  server takes only the current key, atlas first, and drops the packs of
  other keys). That is the one slow start after an edit.
- Loopback only, dev server only, like `/art/`. A production build sends the
  art in a form of its own ([below](#in-a-production-build)).
- `?pack=0` assembles the long way and keeps no pack, for comparing the two.
  The art preview (tools/art) does not use the pack: live editing there is as
  it was.

Other changes to the start:
the art starts loading with the world (a page that comes straight to a match
no longer waits for the menu to ask); the three layers' shaders compile
together (`compileAsync` in parallel, so the driver works on them side by
side); the ground's three paintings, a one-off, are painted by a worker each,
asked for as the page starts (`src/render/groundBytes.ts`), instead of on the
page's thread.

**The sky** is a photographed one, CC0 from Poly Haven, baked into two small
pictures by `tools/art/sky.ts` (`src/render/sky/`, 38 KB). No match looks up
at it: its camera stops short of the horizon, and the black that a low one
sees far off is unexplored ground. The menu's village stands before one
picture, and rivers and paddies mirror the other. Both hold only how the sky
differs from its own mean, so the scene's sky light still gives the colour,
and winter and rain need no picture of their own. The bake turns the sky so
that its sun stands where the scene's does (`SUN_FROM`, palette.ts): bake it
again if that changes.

**The menu gets the match ready** (`src/app/warmStart.ts`, 2026-12-02). Shader
programs belong to the WebGL context that compiled them, so the menu draws a
rehearsal: a 32-tile world of its own, made by a worker of its own, in a view
made exactly as a match's (`createMatchView`). Since 2026-12-03 that world is
the village seen behind the menu (`src/render/menuVillage.ts`): its canvas is
shown once everything is ready, drawn at 30 frames a second (60 while the
camera leans after the mouse), and still under reduced motion. Step by step, each when the page is idle and shown: the
ground's pictures, the match's sim worker (its code loaded, waiting for a
world), the rehearsal's world, the view, its art compiled, the rest of the
scene compiled (`WorldView.compile`), each texture uploaded, and one frame into
a 1×1 buffer for the shadow pass's programs and the shapes' buffers. After each
upload it waits on a GPU fence, so that no queue is left behind. Start takes
the canvas, the renderer and the worker (`takeWarm`); the match's view is made
on that renderer and finds every program compiled; after its first frame the
rehearsal is taken apart (`WorldView.release`), sparing what the match draws
with. A Start pressed early takes what is there; a match that comes another way
(a link, a reload) makes its own as before. The editor and the replay shelf drop
it all (`coolDown`), and the menu makes it again when shown. A context lost
during the rehearsal starts it over.

How to see it: `node tools/perf/startup.mjs http://localhost:5173 <first|reload|menu|second> 3`
prints the phases (the `serf:*` marks in `src/render/startMark.ts`), requests,
bytes, main-thread work and programs per run, and the best of them; add
`--check` for the ceilings in `tools/perf/budget.json` (requests, bytes and
programs do not move with load: raise one on purpose, with the reason, when
the art really grows). `tools/perf/shots.mjs` takes the same seed and camera
from the pack and from the pieces.

A build ships the pack in a form of its own: see [In a production
build](#in-a-production-build).

Measured on 2026-12-02 in a quiet minute (load average 10 to 17, the Mac was
at 300 to 1000 for hours before), one fresh Chrome per run, three runs each,
`?seed=1&size=32&ai=1`; before is the commit this branch started from with only
the marks added. Times are to the first frame with the art, from the start of
the navigation (first, reload) or from pressing Start (menu); the runs, then the
best.

| | before | after | what moved |
|---|---|---|---|
| (a) first ever: new profile, nothing cached | 5.3, 5.4, 5.5 s | 2.7, 2.4, 2.7 s (**2.4**) | 212 art requests and 37 MB become 4 and 185 MB (the pack is raw, the PNGs were compressed); main thread 4.8 s becomes 1.7 s |
| (b) reload, warm cache | 4.2, 4.1, 4.0 s | 1.4, 2.0, 1.7 s (**1.4**) | 212 art requests become 4 and 308 KB (the pack is cached for good, named by its hash); main thread 3.7 s becomes 1.2 s |
| (c) Start from the menu, art already loaded | 1.4, 1.1, 1.1 s | 1.0, 0.7, 0.7 s (**0.7**) | ground paint moved out of the match, shaders compiled together; main thread 1.0 s becomes 0.6 s |

Under load 750 to 1000 the same runs gave 18.2 / 16.6 / 3.9 s before and
13.2 / 6.6 / 3.0 s after, and 53 s to assemble the art. So: (c) is under a
second, (b) is 1.4 s and (a) 2.4 s, not yet. What remains in (b) and (a), in
the order met: loading the page's modules (0.4 to 0.7 s, dev server, 350
requests), the world's first message from the worker (0.3 s), making the view
(0.3 s), compiling the shaders (0.2 s), and the first frame (0.5 to 0.8 s: 84
MB of atlas into the texture array through `texSubImage3D`, 105 MB of vertices,
four shadow shader programs compiled then and there, which `compileAsync` does
not reach). Each match is a new canvas, so the last is paid in every match.
Next to try: layers in BC7 or ASTC (a fifth of the bytes, and 185 MB off the
first-ever fetch), and compiling the shadow programs ahead. Memory went down:
the renderer process holds 700 to 900 MB with the pack against 1.3 GB
assembled (no decoded 4096² images, canvases or merge copies left behind), the
GPU process 220 to 250 MB against 290 to 300.
The pictures match: the same seed and camera give 0 differing pixels in the
buildings and ground, and 680 below the top bar, in the soldiers' pose and the
trees at the edge, which are probably the time they were drawn at (`shots.mjs`, 1280x800).

### In a production build

`pnpm build` carries the art (`build/shipArtPlugin.ts`): four files committed
in the art repository's `built`, so that a builder with no Chrome (CI)
can fetch them (`pnpm art`) and build what is checked out. A build has no loose pieces, so the art holds every stage of a
paddy and joins the upgrades on. Without the files the build fails.

`node tools/art/shipArt.mjs --make` makes them: a headless Chrome on a dev
server of its own assembles the art (about 25 s; `CHROME` names another
browser), and `build/compressArt.ts` packs it (about 45 s).

**A file is named by the hash of its own bytes** (2026-12-07), not by a hash
of its sources as before. That name was a hash of 271 files, every one the
kits lead to by any import: 139 of them under `src/sim`, most reached through
`import type` alone, which the page never loads. A fix to the computer
player's routing changed the name and nothing drawn, and had to carry the art
again; two branches that each carried it left main, merged, with art under
neither's name. Nor did the list hold all that matters: the split of the pack
reads `designOf` in `peopleLayer.ts`, which was not in it. Now art that comes
out the same keeps its name, needs no commit, and stays in the browsers that
have it.

- **Whole** is what a build asks of the folder (`node tools/art/shipArt.mjs`,
  which `pnpm build` runs, and needs no Chrome): one file for each part, each
  under the name of its bytes.
- **The art of these sources** is asked by making it again:
  `node tools/art/shipArt.mjs --remake` makes the art, with the pieces handed
  over in a shuffled order, and says whether the files come out under the
  committed names. CI's `remake` job runs it, and a merge waits for it (three
  minutes, beside the tests). Where it fails, run `--make` and commit.

**The same sources make the same files, to the byte** (2026-12-07), on a
developer's machine and on CI's runner alike, which is what the above rests
on. A kit asks for the pieces of all its designs at once and bakes them in a
fixed order (`BuildingKit`'s `#bake`, as `LandscapeKit` did): baking is what
gives a texture its layer of the atlas and a model its place in the pack.
Before, each building was baked as its pieces arrived, so both followed the
network: five makings of one checkout gave five packs and two atlases, and
every art commit rewrote `rest` (12 MB) whether or not a design had changed.

**What is sent** (2026-12-03), under `dist/art/`, each named by a hash of its
bytes:

| File | Holds | Sent | Unpacked |
|---|---|---|---|
| `<hash>.pack.bin` | the pack, as far as the menu's village needs it, with all the goods and the landscape | 3.4 MB | |
| `<hash>.low.bin` | the atlas's 33 layers at 256² | 1.3 MB | 9 MB |
| `<hash>.rest.bin` | every other building and person | 9.3 MB | |
| `<hash>.atlas.bin` | the layers at 1024², as they were | 10.1 MB | 138 MB |

Before, it was the two unpacked files, 302 MB (61 MB through `vite preview`,
which gzips them as they go; the game's own server sent all of it).

- **The form** (`src/render/art/shipCodec.ts`): zstd, level 19 with a 128 MB
  window, after two rewrites that leave each array the same length. Positions,
  normals, colours, the art's UVs and the baked bones are rounded (positions to
  an eighth of a millimetre, UVs to a sixteenth of a texel) and written as
  steps between neighbours (the same bone a frame before, for the bake). The
  rest only has its bytes gathered into lanes, which loses nothing. The atlas
  is not rounded at all: its pixels are the same to the byte.
- **The names end `.bin`** so that a plain file server leaves them alone
  (`vite preview` gzips what it has no type for). The game's server
  (`server/src/index.ts`) lets the browser keep them for good.
- **The pack is in two parts** (`artSplit.ts`, after Erik, 2026-12-03: "maybe
  only load the models needed for the start screen initially"). The first holds
  the buildings and people of `menuVillage.ts`, which `build/compressArt.ts`
  reads when a build is made. The village is drawn with the first alone; a
  match waits for both. A village that has gained a design since the art was
  made waits for both too (`GameArt.covers`), so it is never drawn with one
  missing. Compressed apart, the two come to 0.9 MB more than one did. The menu
  fetches them one after the other; a page that opens on a match fetches both at
  once. The second part's bake textures go to the chip while the menu is idle.
- **The page asks for them as it starts** (`fetchShippedArt` in
  `shippedArt.ts`, called by `main.ts`), not after the match's code has come.
  Each is fetched and unpacked in a worker of its own (`artWorker.ts`, with
  the zstd decoder three.js carries), about 0.2 s for the pack.
- **The relief comes with the second part** (17 MB unpacked, 1.0 MB sent), so
  the first picture waits for no more than it did. It goes to the chip after
  the whole textures, a layer a frame like them (`ArtAtlas.raise`); a village
  or a match is lit without it until then.
- **Soft textures first.** The whole atlas is asked for once the pack is in.
  The village, or a match, is first drawn with the 256² layers, however fast the
  line: handing the chip all 138 MB at once took a quarter of a second of the
  wait. After that first frame `ArtAtlas.sharpen` writes the whole ones a layer
  a frame, makes the mipmaps and swaps the arrays, about half a second after
  they are all here. Nothing stops or moves.
- **A sign of waiting** (`#village-wait` in `index.html`, set by
  `warmStart.ts`): a small brush circle in the menu's bottom right corner while
  the village is on its way, seen only after a second, still under reduced
  motion, and gone when the village shows. It has a corner of its own, so
  nothing moves.
- The warm-up's uploads go 8 MB to a step; one texture to a step spent 0.6 s
  waiting between forty small ones.

#### Times

Measured with `node tools/perf/prod.mjs <dist>`, which serves a build, paces it
through a proxy of its own (DevTools' throttling does not reach what a worker
fetches), and drives headless Chrome with a new profile.

Medians of three runs each, before and after in turn, on 2026-12-03 (load
average 1.5 to 6), 2560×1440, served by `vite preview` as the playtest build is.
"Village" is from asking for the page to the village's first presented frame;
"files in" is from the last file it needs being fetched, which is what the one
second Erik allows is held against.

| Visit | Line | Before | After | Files in to picture | Sent, before and after |
|---|---|---|---|---|---|
| first: village | localhost | 2.99 s | **0.79 s** | 0.59 s | 61 MB, 24 MB |
| first: village | 200 Mbit/s | 4.31 s | **0.92 s** | 0.52 s | the same |
| first: village | 50 Mbit/s | 12.35 s | **1.61 s** | 0.50 s | the same |
| repeat: village | cached | 1.77 s | **0.74 s** | 0.60 s | 0, 0 |
| match's address: first frame | localhost | 2.24 s | **0.57 s** | 0.21 s | 61 MB, 24 MB |
| match's address: first frame | 200 Mbit/s | 3.54 s | **1.12 s** | 0.19 s | the same |
| match's address: first frame | 50 Mbit/s | 11.58 s | **3.01 s** | 0.18 s | the same |
| Start from the menu | all | 0.14 s | 0.14 s | | 0, 0 |

From the game's own server, which sent the old files as they were (297 MB): the
village 15.0 s to 0.90 s at 200 Mbit/s, 54 s to 1.8 s at 50, and 1.9 s to
0.81 s on localhost. The textures are whole 0.4 to 0.5 s after the village on a
fast line or from the cache, and at about 5.3 s on 50 Mbit/s.

The page's process holds 0.66 to 0.70 GB once settled, from 0.84 to 0.95; its
highest while starting is about what it was (up to 0.95 GB, from 0.93), and the
graphics process is unchanged at about 0.33 GB. A match runs at 60 frames a
second before and after.

Again after the new villagers and horse (same day, `localhost` and 50 Mbit/s,
three runs): the art sent grew to 25.8 MB (first part 3.2 MB, rest 9.7, small
textures 1.6, whole 12.5); first visit 0.70 s and 1.55 s, repeat 0.65 s, a
match's address 0.52 s and 3.09 s; textures whole at 5.8 s on 50 Mbit/s. On a
dev server with no pack (`?pack=0`) the art takes 6.6 s to assemble, from 2.2 s
before them, 5.4 s of it the people and horses.
Since then the villagers' skin weights are found without sorting the body for
each place (`weightsNear` in `dress.ts`), and the whole of it takes 3.4 s.

What would help next, on a 50 Mbit/s line: the first part and the small
textures, 4.7 MB, still take most of a second to arrive; the landscape, a fifth
of the first part, has more kinds than the village shows. Once the files are here, what is left of the half second is making
the view (the ground's mesh and its colours), uploading the shapes and small
textures, and the first frame.

Weighed and not taken. GPU-compressed layers (KTX2, BC7 or ASTC): at 8
bits a texel they would be more to download than the lossless atlas is now, and
they change the paint. Lossless WebP came to 11.1 MB against zstd's 10.1; lossy
WebP to 3 MB, but its halved colour shifts texels of the palette sheet by up to
142 steps of 255. gzip, which the browser has built in, came to twice zstd's
size.

### Goods

Every good is drawn from `recipes/goods.ts` wherever it shows: stacks at
doors, materials at sites, store samples, backs, pole tubs and cords, pack
horses and boats. **One thing drawn is one good.** They are at life size.
`src/render/art/goodsKit.ts` bakes each into one geometry; `goodsLayer.ts`
draws one instanced mesh a good, and one more for the six that show as loose
heaps in tubs.

From the pack: stone (a small rock, in a plain grey), rice (straw bale), ash
(sack, grey), charcoal's basket, sulfur's box, saltpetre's pot, tea's jar,
sake (cask), armour (armour chest with a helmet on it), axe, shovel, pick,
sickle, hammer, spear, matchlock and sword. The fish is our code fish.

**Built by code** (`lib/madeGoods.ts`), since the pack has no single one: the
log, the straw sheaf, the lumps of charcoal and sulfur, the heaps of ash,
saltpetre and iron sand, iron sand's tub, pig iron, the steel billet, the net,
the powder keg, the tea jar's cloth and the gold coin (a koban, drawn larger
than a real one). The horse is [ours](#the-horse), standing, without a saddle.

- **Stacks** (`piles.ts`) say how many of a good lie side by side and how high.
  Long thin things lie in one layer, so that each can be counted from above.
  With the art, every stack stands just outside the front wall: yards and
  palisades fill their footprints and hid what stood inside.
- **A horse** that is a good is never on a back: it walks beside whoever
  brings it, and a pack horse leads its own in a string.
- **A pack horse** wears its saddle alone, and its load is drawn on it. The
  design's three lashed bales are no longer used by the game.
- **A boat** is drawn without its design's fixed load, and what is aboard
  stands on its deck. A unit row cannot say that, so the slow update carries
  `cargo` (protocol/messages.ts).
- `/src/render/dev/goods.html` shows every good, or stacks of them
  (`?count=6`); `cast.html` takes `good=` and `cargo=`.
- Some building designs have bales, casks, logs, fish and tools in their
  yards as props, which look the same as goods and are not. **Erik keeps them**
  (2026-12-01), after seeing the buildings without them and with real stock on
  a platform. Real stacks stand just outside the front wall.

- **The fishery's stage and jetty** (`jetty.ts`, `art/jettyPieces.ts`). The
  design has no water and no ground of its own: the hut stands on a plank
  stage, with no footing of earth (`noFooting`) and no pad while it is built.
  As in the first game (its `pierFit.ts`), the whole hut turns in steps of 15
  degrees until its door looks out over the real lake, river or sea. It moves
  on its tile up to the bank, the game drives piles under the stage down to
  the ground, and a level jetty on piles runs from the stage out over the
  water, as long as that shore needs. The planks clear the highest ground
  under them and stand at least half a metre over the water. The ghost, the
  site and the finished hut share one fit (`stances.ts`), laid once. The jetty
  crosses only the hut's own tile and water tiles (and brushes past a corner
  where the water lies cornerwise), so it never meets a path or another
  building, and it keeps off older fisheries' jetties where it can. It aims
  past the line where the art's water is first seen, which is well out from
  where the ground goes under. Where no turn reaches water (31 of 2,622 sites
  on five made maps), there is a stage and no jetty. A fisher at work within
  about two tiles of its hut walks out and fishes from near the tip
  (`jettyWalk.ts`); farther off it stands at the bank. Carriers and door goods
  stay on the sim's door tile. A player's door is always south, so a player
  cannot build where water lies directly south. **Erik approved the look** (2026-12-01).

- **The harbour's jetty** (`pier.ts`, `art/jettyPieces.ts`). The design has
  no water, no quay and no yard of its own: a storehouse on a low stone
  plinth, cargo and a night lantern standing on the ground, and the rest of
  the square left as the ground is, with no footing of earth (`noFooting`)
  and no pad while it is built. Erik found a stone quay, filling the square
  or half of it, too much of a slab (2026-12-01). The harbour turns by quarter
  turns to the side with the most sea, as before. A plank jetty runs from
  before the storehouse's door, across the bank, toward the tile the boats
  berth on (`sim/sea.ts`), out to where the water is deep enough to be seen,
  and well on, and there bends, as the first design's did. It is 2.2 m wide,
  of weathered boards of several kinds laid in no order, on piles that differ
  in height, lean a little and are here and there missing. Where the sea
  touches only a corner of the square it runs aslant past that corner. It
  crosses only the harbour's own tiles and water. A boat at the berth is
  drawn lying along the outside of the bend, and every boat floats at the water's surface (they were
  drawn on the bed). The ghost and the site show the same jetty. An inlet one
  tile wide is drawn too shallow to show as water, by the water's own art;
  the jetty still runs up it. **Erik: good enough** (2026-12-01).

### Taking up and setting down

A load is taken out of its pile by hand and set down by hand (Erik,
2026-12-04). The sim gives it the time (`sim/defs/handling.ts`, in
[contracts](contracts.md#the-wire-and-the-screen)); the view draws it.

- **The sim** stops whoever handles a load at the pile's door: it bends
  (`reach`, 2 ticks; the good is still the pile's), has the load in hand
  (`lift`, 4 ticks, 6 for what is heavy: timber, stone, metal, bales, casks
  and kegs), and walks. At the other end it lowers it (`lower`, 2 or 3
  ticks, and until its seat's carriers are next handed work), and the good
  joins the pile as its hands leave it. A gatherer does the same with what it
  won, out of its working time, so its cycle is no longer. What it won is its
  own from the moment its work is done, as it was before loads took time:
  only its row has none in hand until the hand closes. (For those 6 or 8
  ticks the tree was down and the log nobody's: closing the post just then
  lost it.) One who works under its own roof, the iron-sand pit's, then has
  a second and a half to carry its load to the stack (`HOME_CARRY_TICKS`),
  and is drawn standing there with it until its rows have it lower it; it
  used to be bent over the stack 0.77 s before. Whoever is handed
  a load at the very door it stands at (a new worker fetching its tool, a
  carrier who has just set down there) first has a second to step round to
  the pile (`STEP_TO_PILE`, 20 ticks): it has no last steps to be drawn
  coming to the pile in. A load in hand
  when its carrier dies, is called up or loses its building is dropped or
  returned as a carried load always was; one not yet in hand is still the
  pile's (`handlingTime.test.ts`).
- **The view** (`render/handover.ts`) follows each unit's rows through
  bending, lifting, lowering and straightening. Over its last tile and a half
  it draws the unit off the sim's way to the door and on to where it stands
  at the pile, a little ahead of the sim, and it lets it finish there a
  little after the sim has walked it off: that is the time the stoop and the
  rise are seen in, and it costs the sim nothing. One sent to another pile at
  once finishes at this one first; if that pile is at the same door it then
  steps round to it (`PILE_PACE` in `people.ts`) and bends as the sim has
  it reach. Its rows name the pile from four tiles off; out there its way is
  still the sim's. All the way it keeps the trail and makes room for others
  as any walker does, eased on its own; and with the step to its stand it is
  drawn going no faster than 1.4 times its pace (`SHORE_CATCH_UP`), though it
  may stand still while the sim walks it. Once turned to the pile it has its
  stand there and stays turned, also where the best stand was taken and its
  own is further off.
- **One thing drawn is one good, throughout.** The pile is told the moment
  the hand closes (`Piles.correct`, one fewer) and the moment it opens (one
  more), ahead of the buildings' next slow update; the object is then drawn
  with the unit, from where it lay, in the hand, to its place on the back
  frame, in the tub or on the cord, and the other way round. At four times
  speed the sim runs four ticks to each set of rows, and a reach is two: in
  a village of 30 the rows of 47% of pick-ups and 11% of set-downs were
  never sent (none at normal or double speed). The pile is told all the
  same, by the load being in hand, or gone, at the door its rows named; the
  stoop for it is not drawn.
- **Where it stands** (`standSide` in `render/pileSlot.ts`): before the
  pile, facing the wall, a hand's reach (`STOOP_REACH`, 0.46 m) from the
  load. At a door that looks toward the camera that would turn its back on
  the camera, so it stands at an end of the pile and looks along the wall: at
  the end it comes to, if nothing lies beyond the load there and the load is
  short enough to take by its middle from its end (a log is not); never at an
  end that asks more than about 110 degrees of turn from the way it came.
  Where neither end will do it stands before the pile after all, but 40
  degrees round to the side it came from (`placeStand`), so that its body
  hides neither its hands nor the load. It begins to turn over its last
  steps, and whoever then finds somebody standing there has the next stand:
  55 degrees round the load to one side, then the other, as near it and
  still before the pile (`STANDS`, three to a load; in at a store's door, a
  body's room to either side). A fourth at one load at once stands in the
  first.
- **Piles grow toward one end, and are built up two abreast**
  (`piles.ts`): the last laid is the first taken, so it lies at the end of
  its row with nothing beyond it, and in a stack it has at most one of its
  fellows between it and whoever stands before the pile. A stack of nine logs
  used to fill its bottom row of three first; now it is two wide to its full
  height, then the third. Piles are where they were.
- **Two held clips** (`art/carryClips.ts`, made in code, baked with the
  rest): `stoop`, empty hands going down to a load at any height from the
  ground to a stack's top, and `hoist`, the load coming from there to its
  place. They are not played at a rate: the view says how far through each
  is drawn (`Hands.stoop`, `Hands.hoist`), so the same clip serves a tea jar
  and a stone, the game's pace and the menu's. The hoist is two movements:
  the hand brings the load to its place, a beat, then the body comes up
  under it, slower under what is heavy.
  - **Back frame** (`frame`, and a worker's `back`): down on one knee, the
    load from the pile over the shoulder on to the frame, up.
  - **Pole with tubs** (`tubs`): the pole stays on the shoulder and the tubs
    come down to the ground as it squats. The right hand takes the load by
    its top, over the rim and into the right tub, where it becomes that tub's
    load (the basket, sack or pot stays the pile's look; what is in a tub is
    the loose good). The right tub is filled first, then the left.
  - **Pole with cords** (`slings`): the same, hung under the pole's end.
  - **A horse that is a good** is led from its place in the row and to it,
    in the coat it stood in: nobody stoops for it.
  - **A pack horse's load** does not go through these hands. Whoever leads
    it stands at its head while its goods are lashed on or taken off, one a
    second (`logisticsTrains.ts`), and they appear on its back or leave it
    (`cargo`); nobody is drawn loading it. See [Not verified](#not-verified).
- **Behind the menu** the town's people handle loads the same way
  (`town.ts`: its buildings have counted piles, and a carrier's rounds take
  from one and add to the next), three times as slowly
  (`MatchViewInit.unhurried`), since they walk at their ease. Each keeps to
  one side of its way and goes round a bend on that side: put across the
  bend in one step, as it was, a carrier swung 40 degrees the wrong way
  before it turned (Erik: "turns left before turning right"). The smelter
  has some of everything brought to it from the start, and an odd count of
  charcoal: a kind more in a pile, or a column more, moves over what lies
  beside it (`layPile` centres each row), and whoever was bending to it
  slid after its place, 1.4 m once. Two loads of charcoal close together
  still start or end a column, there and at the kiln: a shift of 0.05
  tiles, 30 times in five minutes, where the smelter's pile moved up to
  0.44 tiles 61 times in two.
- `/src/render/dev/haul.html` is one building, a store and a few carriers:
  `good=`, `n=`, `from=`, `facing=`, `manual=1` to step it. `dev/menu.html` is
  the menu's town from any eye.

### The landscape

Resources, ground growth, water and smoke have art
([landscape.ts](../../tools/art/recipes/landscape.ts) holds the pieces and
sizes; `landscape*.ts`, `chunked.ts`, `shoal.ts`, `water.ts` and `smoke.ts` in
`src/render/art` draw them).

| What | Drawn as |
|---|---|
| Tree | **painted by code, brought over from `japan`** (`paintedTrees.ts`): three broadleaves, a black pine, a cedar and bamboo, in groves. Two to a tree tile, 1–2.1 tiles tall (4–8.5 m); lower just south of a building or a resource, where the crown would hide it, and beside one or a path. The sun shows through a crown's shaded side (`leafLight.ts`, 2026-12-29; **Erik has not seen it in a match**) |
| Sapling | a small pointed cedar, whatever it grows into. One planted while you watch grows in four steps; one already there (a loaded game) is drawn at the third, because the view is not sent a sapling's growth |
| Felled tree | a stump for 150 s. **The sim has no stumps:** the tile is free, a save forgets them, and anything new on the tile removes them |
| Rock | pale grey rocks, about chest high at most |
| Sulfur vent | yellow crust round a dark mouth in a scorched ring, with yellow fumes |
| Iron sand | a black bed with black and rust heaps |
| Fish | three circling fish (`lib/fish.ts` laid flat) under a spreading ring. A fished-out stock looks the same |
| Water | a shader of ours: ripples, darker shallows, a broken line of foam, a bank that fades out. It mirrors what stands over it (`reflection.ts`, **Erik has not seen it**): the scene drawn again from under the surface, at half the resolution, with the shader programs the match has already. The sky behind them is the photographed one; not mirrored are grass, weather, smoke, dust, chips, fire and marks. Drawn only with water in view, and faded out from 17 to 23 tiles off, where the triangles are most and it shows least. `?reflections=0` leaves it out, to compare |
| Smoke | **Particles** (`smoke.ts`, 2026-12-03, after Erik: "redo the smoke that comes out of Smith and smelter. Use particle effects"; **Erik has not seen it**): soft painted puffs, one camera-facing quad each, placed by the vertex shader from a hash of each puff's birth and the game's clock, as the rain is (no work a puff on the processor). A puff leaves the flue dark and warmed underneath by the fire, rises and slows, swells, rolls, and thins into wisps; puffs made about the same time sway together, so a column bends as one; all drift east on one gusting village wind. Each is lit by the scene's own sun and sky in two soft tones, so it follows the season and the weather. A fire that lights climbs out puff by puff; one that banks stops making smoke at the flue while what it made rises away. Looks by kind (`LOOKS`): the tatara a heavy dark column (44 puffs over 8 s, rising 3.2 tiles) with a spark now and then; the smithy (36) and swordsmith (32) lighter plumes that swell with the bellows; the charcoal kiln pale, slow smoke that lies on the wind; the sulfur vents thin yellow wisps. Two draw calls for all smoke in view (puffs, and added-light sparks), at most 48 fires. Not picked by clicks. Only the smithy, swordsmith, tatara and charcoal kiln have a flue in their recipe; the sake brewery and powder mill have no chimney to put one on |
| Chips, sparks and dust | **Particles** (`effects.ts`, asked for by Erik; **not seen by Erik yet**). Blows at work throw off what they hit, at the moment and the spot the clip lands them (`blows.ts`): wood off the axe and the builder's hammer, stone, iron sand and earth off the pick and spades, sparks off the two anvils, black dust out of the mortar. A hit throws sparks off a soldier and dust off anyone else, and a soldier's blow on a building splinters. Horses and soldiers raise dust off dry earth (little off turf), mud where it is wet and snow where it lies, at their drawn footfalls; nobody else does. A building finished in view shakes out a low cloud, as one coming down raises a big one. Fords are bridged, so nobody splashes. Chips are drawn 1.8 times life size. Two draw calls for all of it (`dust.ts`, `flecks.ts`), 4096 slots each, the oldest overwritten |
| Ground | grass, plumed grass, reeds, flowers, pebbles and lily pads from the pack, and `japan`'s painted ferns and shrubs (shrubs on forest ground and along woods, casting shadows); none on resources, buildings, paths or doorsteps |

- **Erik, 2026-12-01: the forest should look denser, and `japan`'s Battle
  Realms inspired look was much better.** So the woods are that branch's own
  trees (nothing of the pack in them), not the pack's: its Samurai trees run to
  15,000 triangles and came out nearly black or white, and its low-poly ones,
  tried first, made a thin wood. A painted tree casts a plain stand-in shape's
  shadow and takes none (`castOnly` in `instances.ts`). **Erik has not seen
  this version decided.**
- **Its rocks came out nearly black**, so each takes a plain faceted colour.
- **Everything still is instanced by 12-tile chunks** (`chunked.ts`): one mesh
  a design, holding only the chunks in view.
- The painted ground and paths are as before.

Trails are drawn much as the `main` branch drew them, painted into
the ground itself: `pathRibbon.ts` says what each path tile covers,
`pathPaint.ts` keeps that as a texture of 8 texels a tile and repaints round
whatever changed, and the ground's shader (`groundTexture.ts`) lays worn earth
by it. They are meant to look worn, not laid
out: the cover fades slowly, and the shader breaks that fade up with
`wearNoise.ts`'s noise and the grass's own blades, so edges are bitten and
tufts grow back into a track, with thinned yellow grass beside it. A square of
four trail tiles is not filled: the paths go round it and its middle is only
scuffed. The texture's 8 texels are too coarse for ragged edges, so keep that
grain in the shader.

**Trails and prints redone, 2026-12-04** (branch `trails-footprints`, after
Erik: "improve the foot steps / improve the trails"; **Erik has not decided
on it**):

- A trail has a profile: a darker, packed line down the middle where people
  walk single file, paler loose earth at its shoulders, and a shallow hollow
  that takes the sun's light (the bump the snow already used, now for every
  season). Where trails gather (`pathPaint.ts`'s green) it is wider, darker
  and has fewer tufts. A few pebbles show close up.
- The grass beside it is trodden duller and paler in patches, not yellow
  (`TRAMPLE` and `TRAMPLE_TINT` in `groundTexture.ts`; it was 0.55 of the
  full yellow).
- Rain: the view soaks the ground over 40 s and dries it over 120
  (`Ground.wet`, from `RainFall.raining`). Wet trails are dark, with water
  standing in hollows down the middle.
- The centre line wanders less (`pathRibbon.ts`), since walkers keep to the
  middle of the tiles and were being left on the grass beside their own trail.
- A walker keeps to a track that goes its way beside it (`trailSpot`, since
  2026-12-07), and is moved to its side only. One it crosses, the end of one
  and a lone worn tile leave it where it is. They used to draw it on to the
  nearest of their line, hold it there and let it go behind the sim: at four
  tenths over or under its pace, and at two and a half times its pace once
  its rows named a pile, which the first worn tiles are at the doors of. It
  steps aside for those it meets square to its own way (`people.ts`), not to
  the way it is drawn going, which the step itself turned.
- A trail the sim wears in or gives up eases in the paint over 14 s, and out
  over 24 (`PathPaint.step`), thin and broken on the way. Trails there at the
  start are full. How busy a trail is still snaps.
- Footprints (`footprints.ts`) are dents, not stains: the picture holds a
  straw sandal's shape (left and right, toes past the sole) and a horse's
  straw shoe, and is multiplied over the ground, so a print is the ground's
  own colour with a lit and a shaded wall. Dark and earthy in turf, crisp in
  earth, deep in mud, blue-shaded in snow, where it lasts 90 s and fills in
  as snow falls. They are drawn at life size, the sole as long as the foot
  that made it (Erik, 2026-12-08): faint in turf, plain in earth, mud and
  snow.
- A print lands when and where the drawn foot does: `PeopleLayer.footing`
  gives each walker's gait clock and stride, and each hoof's beat for pack
  horses and samurai. Someone out of view keeps a guessed stride. Before,
  prints were 1.1 m apart whatever the gait, and horses left none.
- Prints thin out into a dry trail, which takes none; trodden snow and mud
  take half of them. The fog map dims them as it dims the ground.
- Not measured on a real graphics chip: the cloud machine has none. The
  prints are still one draw call and cheaper to shade than before (no
  lighting); the ground's shader gains no texture reads, but now always does
  the bump's derivatives and a little more arithmetic.

### Looking and measuring

| Address (dev server) | Shows |
|---|---|
| `/src/render/dev/scene.html?view=near&walkers=500` | a made-up busy town (`view=mid`, `view=far`, `at=x,y`) |
| `/src/render/dev/cast.html?keys=ashigaru&clip=fight&t=0.5` | people close up, one clip at one moment |
| `/src/render/dev/battle.html?volley=1` | a real fight: the sim runs in the page, two lines of soldiers attack each other (`a=`, `b=`, `charge=1`, `road=1`; `manual=1` steps the clock for filming) |

```bash
node tools/art/bench.ts http://localhost:3000 'view=near&walkers=500'
```

The tool counts the frames drawn by headless Chrome on the Mac's own graphics
chip, and prints how much of that chip other programs took meanwhile. Trust a
run only while that is low: the Claude desktop app alone has taken two thirds
of it in bursts. `--setup file.js` runs a script first, and a query starting
`/?` measures the game itself.

**Measured on 2026-12-01** on one Mac on battery, at twice the pixel density,
where other programs took at most 16% of the chip unless marked. Frames a
second, then the chip's time for a frame. The 60 is the display's cap.

| 500 people in the test town | Near | Middle | Far |
|---|--:|--:|--:|
| 1440×900, art | 60, 10.0 ms | 60, 11.1 ms | 60, 10.9 ms |
| 2560×1440, art | 60, 11.6 ms | 60, 13.5 ms | 60, 13.9 ms |

- With the frame cap off, at 1440×900: 95 frames a second near, 76 far.
- The game itself, with 18 buildings, 130 units and a fight: 60 (others 22%).
- **1,500 people do not hold 60** (1440×900, far): 42 to 44. Without people's shadows it was 48. The rest of the way
  would likely take a simpler model of each person for far off, which has not
  been built or measured. People are most of the triangles.
- At 2560×1440, far, leaving out people's shadows gained nothing.

**Loading.** The test town was ready with its art 1.6 to 1.8 s after the page
was asked for, from a dev server that had served
it before. About 1 s of that is building the models: 6.0 MB in 138 files was
fetched in about half a second. The menu starts loading it.

**Readability** (`?view=town`). People are drawn **at life size** (Erik,
2026-11-30), and the game does not zoom out to the whole map: its camera stops
about 45 tiles of ground deep, a camera distance of roughly 55 (our estimate
from the pitch then, 55°, and the 35° field of view; it is 45° since 2026-12-02,
and the camera stops at 36). Judge art no farther out than that.
At 34 tiles a person is about 16 px tall in an 800 px high view. Buildings stay
apart by shape and props; the small thatched huts are the closest pair.
Ashigaru and musketeers look alike from far off; a marker would help (not
decided). Whose they are is settled (see [In the game](#in-the-game)).

Also decided that day: **keep the code-drawn thatch** for tier I, and **look
for a rigged horse** (found, and since replaced: [the horse](#the-horse)).

**Shipping.** The licence asks that players cannot easily extract the art.
Do not copy this preview's way of serving loose files. A build step reading the
private folder should pack only what the recipes name (merged, with file names
stripped) and the deploy should fetch it from private storage. See
[asset-licence.md](asset-licence.md).

## Not verified

- Memory use, in any browser. Load time away from a dev server.
- Any browser but headless Chrome and the desktop app's built-in one, and any
  machine but one Mac.
- The scaffolds and the fields' stages of digging were looked at in the test
  town only (headless Chrome, software drawing), not in a played match, and
  not for every design: the smithy, woodcutter, market, temple, castle,
  watchtower, castle town and a fort's upgrade were.
- Seen in the game's drawing: the paddy flooded, young, and ripe part-reaped.
  Its stubble and winter ice have not been looked at.
- Hats were reseated by each hat's shape and checked from a few angles at
  head height, not from every side.
- Poses and hand grips beyond a few moments from a few angles. There are only
  two shapes of closed hand, so a thick or thin handle may not sit snugly, and
  some tools may pass through a hand or leg.
- Footprints: nothing checks that a recipe stays inside its square. Roof
  eaves and a few props reach the edge or just past it.
- The harbour and its boat on a real coast: the test town puts it on grass.
- Loads changing hands were judged frame by frame in `dev/haul.html` and
  `dev/menu.html`, at one door each way, not in a long match. Not looked at:
  a harbour's quay pile, and an upgrade's materials. Nobody is drawn
  loading a pack horse. Carriers at one pile stand beside each other only
  while they handle a load: walking to it and from it, and idle at a door,
  they pass through each other as before. A carrier's pole or frame is whichever its load asks for, as
  before: it changes as the load it is sent for does, which may now be
  while it stands at a pile.
- A pile whose row gains or loses a column is laid afresh about its spot,
  and somebody bending to it is drawn after the place that moved. A match's
  piles do this as the menu's smelter did; nothing was done about it there.
- Somebody is drawn off its way and on to its stand by how far it is from
  the door in a straight line. Where the way bends close to the door it is
  turned toward the stand before the bend and back at it: at the menu's
  kiln 16 degrees the wrong way for a second, coming and going. Going by
  how far it has to walk would mend it, which the rows do not say.
- Winter and damage have no art.
