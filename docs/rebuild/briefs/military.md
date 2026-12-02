# Brief: Military

Read [README.md](README.md) first: it has the rules, the setup and what done
means. Redesign these buildings:

- `tools/art/designs/buildings/watchtower.ts`
- `tools/art/designs/buildings/fort.ts`
- `tools/art/designs/buildings/stable.ts`

Branch: `arv/buildings-military`. Shared helper, if you need one: `tools/art/recipes/kitMilitary.ts`.

## Notes

- Watchtower and fort are tier I: rough timber and thatch, and dangerous to
  attack. They must be told from the castle at a glance, so no tiles and no
  stone base.
- Watchtower: height and a wide look-out roof, bracing, a ladder, a drum or
  bell, shields and a brazier.
- Fort: the palisade, a gatehouse and a keep that rises over it, with racks of
  spears, targets, armour stands and braziers. The palisade may stay ours if the
  pack's fences read as a garden or a ranch.
- Stable: long and low with an open front, so the horses show, with hay, tack,
  a trough and a fenced yard; `red` tiles.
- Soldiers stand on the watchtower and in the fort, and arrows start from there.
  Keep the platforms where they are, and check that nothing hides the men.
