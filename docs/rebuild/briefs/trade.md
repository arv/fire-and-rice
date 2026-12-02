# Brief: Food, water and trade

Read [README.md](README.md) first: it has the rules, the setup and what done
means. Redesign these buildings:

- `tools/art/designs/buildings/granary.ts`
- `tools/art/designs/buildings/fishery.ts`
- `tools/art/designs/buildings/harbour.ts`
- `tools/art/designs/buildings/boat.ts`
- `tools/art/designs/buildings/market.ts`
- `tools/art/designs/buildings/sakeBrewery.ts`

Branch: `arv/buildings-trade`. Shared helper, if you need one: `tools/art/recipes/kitTrade.ts`.

## Notes

- Granary: the pair of storehouses high on posts is the feature; `red` tiles,
  rice bales, a ladder and a winnowing machine.
- Fishery: keeps its thatch and stands on piles at the bank, with its jetty out
  in real water. Drying racks, nets and baskets. Don't move the jetty, the piles
  or the way it meets the water; Erik has approved them.
- Harbour: `blue` tiles, a big storehouse, cargo and a crane. Its pier and water
  side stay as they are.
- Boat: a unit written as a building design. It carries visible cargo, so keep
  the hold open. The pack has no hull, so that stays ours; better oars, ropes,
  a lantern and a small roof.
- Market: Erik likes it ("That's really cool"). Keep its striped stalls and its
  character, and only replace plain parts with better ones of the pack.
- Sake brewery: `red` (brown) tiles, the big vats, the fermentation barrels and a cedar
  ball over the door, if the pack has one.
