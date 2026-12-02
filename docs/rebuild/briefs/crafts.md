# Brief: Iron and crafts

Read [README.md](README.md) first: it has the rules, the setup and what done
means. Redesign these buildings:

- `tools/art/designs/buildings/tatara.ts`
- `tools/art/designs/buildings/smithy.ts`
- `tools/art/designs/buildings/swordsmith.ts`
- `tools/art/designs/buildings/powderMill.ts`

Branch: `arv/buildings-crafts`. Shared helper, if you need one: `tools/art/recipes/kitCrafts.ts`.

## Notes

- Workshops of fire and iron, with open fronts, so that the
  fire and the work are seen from the south. The tatara and smithy have `red`
  (brown) tiles, the swordsmith and powder mill `blue` ones.
- Tatara: the tallest of the four, a steep furnace house with its smoke opening
  high in the gable, and the great bellows and fire below.
- Smithy: wide, low and open, with the forge, anvil and tools in a row.
- Swordsmith: smaller and finer than the smithy, with finished blades on racks,
  a screen and an ornament or two.
- Powder mill: set apart and careful: grinding, drying trays, barrels, buckets
  of water, and no open fire.
- Today much of these is code-built, so there is the most to gain here.
- Chimney smoke comes out where the design says. If you move a flue, move its
  smoke with it.
