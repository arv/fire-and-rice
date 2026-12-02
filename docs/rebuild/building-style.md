# Building style

How the buildings should look. Erik, 2026-12-02: "make them look more like
Battle Realms and use more of the Synty own pieces". The headquarters and the
castle came first and are the standard to match.

**Inspiration, not copying.** We take Battle Realms' qualities: bold shapes,
rich colour, every building telling what it does. We don't copy any of its
buildings, clans, emblems or names.

## What makes a good one

1. **Its own outline.** From the game camera (45° down, distance 20 and 36) you know the
   building by its shape alone: a tall smoke roof, a wide open front, a stack of
   storeys. No two read the same.
2. **Big, simple masses.** A steep roof with deep eaves over a lower body, a
   little exaggerated. One strong feature, not ten small ones.
3. **The work shows.** The tool, fire, vat or stock of the trade stands in the
   open on the side the camera sees (south).
4. **The pack's own pieces** for walls, roofs, doors, windows, stairs, railings,
   fences, lanterns and props. Use a code-built part only where the pack has
   nothing, and note it in the design's comment.
5. **Colour in few, strong areas:** the roof, one accent (red railing, striped
   awning, hanging cloth), and the owner's flag.

## The whole building, not just the roof

Erik: "not just the roof... walls and stairs and tools and parts etc". Go
through every part of the design and replace what our code made, or what is
plain, with the pack's own piece wherever there is one:

| Part | Look at |
|---|---|
| Walls and corners | `SM_Bld_Wall_*`, `_Half_*`, `_Pillar_*`, `SM_Bld_Base_*`, `SM_Bld_Wall_Shop_Front_*` |
| Doors and windows | `SM_Bld_Sliding_Door_*`, `SM_Bld_Wall_Doorway_*`, `SM_Bld_Wall_Window_*`, `SM_Bld_Door_*` |
| Stairs, decks and railings | `SM_Bld_Stairs_*`, `SM_Bld_Steps_*`, `SM_Bld_Railing_*`, `SM_Bld_Base_Floor_*` |
| Fences, gates, screens and awnings | `SM_Bld_Fence_*`, `SM_Bld_Gate_*`, `SM_Bld_Awning_*` |
| Tools and workplaces | `SM_Prop_Tool_*`, `SM_Prop_Workbench_*`, `SM_Prop_Furnace_*`, `SM_Wep_*`, `SM_Prop_Rack_*` |
| Stock, vessels and furniture | `SM_Prop_Basket_*`, `_Barrel_*`, `_StrawBag_*`, `_Chest_*`, `_Sake_*`, `_Bowl_*`, `_Vase_*`, `_Rug_*` |
| Light, signs and ornament | `SM_Prop_Lantern_*`, `SM_Prop_Banner_*`, `SM_Bld_Ornament_*`, `SM_Prop_Sign_*` |
| Trees, rocks and plants in the yard | `SM_Env_*`, `SM_Gen_Env_*` (painted trees stay as they are) |

The names are families to look through in the art preview's `/?view=pieces`,
not a full list. `synty/glb/manifest.json` has every piece. Before finishing,
list what is still made by our code, and why.

The pack has made-for-the-job pieces for many trades: `SM_Prop_Anvil`,
`SM_Prop_Furnace`, `SM_Prop_Tongs`, `SM_Prop_Vat`, `SM_Prop_Fermentation`,
`SM_Prop_Winnowing`, `SM_Prop_Threshing`, `SM_Prop_Drying`, `SM_Prop_Grinding`,
`SM_Prop_Inkstone`, `SM_Prop_Scroll`, `SM_Prop_Tea*`, `SM_Prop_Hearth`,
`SM_Prop_Armor`, `SM_Prop_Target`, `SM_Prop_Well`, `SM_Prop_Dye`.

## Roofs

The roof's material shows the tier, as the design always said (Erik,
2026-12-02: "thatch, brown tiles, grey-blue-black tiles"). An earlier version of
this page coloured roofs by the kind of building; that was wrong.

| Tier | Roof | Buildings |
|---|---|---|
| I, village | The code-drawn thatch, as the pack has none: steep, thick, with a swept ridge and crossed gable timbers where it suits | Woodcutter, charcoal kiln, quarry, fishery, market, watchtower, fort |
| II, domain | The pack's tiles in brown, `red` | Forester, iron-sand pit, tatara, smithy, granary, sake brewery, stable, scribe house, temple |
| III, province | The pack's tiles in grey-blue-black, `blue` | Swordsmith, powder mill, harbour, tea house, castle town |

The headquarters and the castle also wear the grey-blue-black tiles. The shrine
keeps the pack's own shrine.

The pack has one roof tile, a dark slate, so both colours are tints of it. Tiles
come from `tileGable` in `tools/art/recipes/roofKit.ts`; pass `colour`. How the
pieces measure is in [art.md](art.md), "The roof kit".

## Rules that stand

- Keep the footprint, the door tile, the work spots and what the sim knows.
- No slabs: no raised pad, plinth or skirt under a building. It stands in its
  packed earth. A stone base is for the castle only.
- True scale next to people: doors and storeys fit a person, tools too.
- Nothing floats, no ink outlines, no emoji, no restyling of the pack's
  textures beyond a roof's colour.
- The goods-like things in the yard stay.
- Walls and posts never come through a roof (`roofClearance.test.ts`).
- Triangles: at most about twice what the building has today, and under 20,000
  for a one-tile building, 30,000 for a larger one.
