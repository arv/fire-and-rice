# Brief: Village and mines

Read [README.md](README.md) first: it has the rules, the setup and what done
means. Redesign these buildings:

- `tools/art/designs/buildings/woodcutter.ts`
- `tools/art/designs/buildings/forester.ts`
- `tools/art/designs/buildings/charcoalKiln.ts`
- `tools/art/designs/buildings/quarry.ts`
- `tools/art/designs/buildings/ironSandPit.ts`

Branch: `arv/buildings-village`. Shared helper, if you need one: `tools/art/recipes/kitVillage.ts`.

## Notes

- They are the first buildings every player makes. The village ones keep their
  thatch. The forester comes with tier II, so it gets `red` tiles.
- Woodcutter: the saw and chopping place is the feature, with stacked logs and
  cut wood.
- Forester: a hut among saplings, with tools and seedlings.
- Charcoal kiln: the big earth mound with its chimney is the feature. The pack
  has no kiln, so the mound stays ours; everything round it is the pack's.
- Quarry and iron-sand pit: mines that blend into the hillside. Erik disliked
  one that "looks like a tower", so don't add height, and don't change how they
  meet the ground. Better sheds, ladders, hoists, baskets and tools.
