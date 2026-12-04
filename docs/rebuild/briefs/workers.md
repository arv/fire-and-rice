# Workers at their work: the rules for all five sessions

Erik, 2026-12-04: "for each building, improve the look and animation of the
worker. It should be clear what the worker is doing and they should be doing it
in the right spot".

Five sessions share the 21 buildings that have a worker:

| Group | Buildings |
|---|---|
| `Land` | woodcutter, forester, quarry, iron-sand pit |
| `Fields` | rice paddy, tea plantation, fishery, harbour |
| `Fire` | charcoal kiln, tatara, smithy, swordsmith, powder mill |
| `Trade` | sake brewery, stable, market, castle town |
| `Quiet` | tea house, scribe house, shrine, temple |

## What good looks like

From the game's camera (45 degrees down, distance about 8 to 13), without
reading a label, you can tell what the worker is doing.

- **Right spot.** They stand at the thing they work on, face it and reach it:
  the hammer's face lands on the anvil, the ladle goes in the vat, the brush
  meets the paper. Nobody stands in a wall, a prop or a fire, floats, or works
  with their back to the work. The roof does not hide them: if it would, move
  the work to the open front or the yard.
- **Right motion.** The motion belongs to that trade alone. Large, clear shapes
  that read small: wind-up, blow, rest. Weight in the hips and the knees, feet
  still on the ground. No gesture at the empty air.
- **Right things in the hands.** The tool of that moment, at true scale, held by
  its handle. What is worked on is there too: a log on the block, a glowing bar
  on the anvil, a net in the water.
- **A round where the trade has one.** Two or three places, each with a motion
  of its own, say more than one loop: the smith heats the bar, then hammers it,
  then quenches it. One place is fine where the trade is one thing.
- **Clothes.** Each trade can be told apart by hat, apron, sleeves and tool.
  The coat stays the owner's colour.

## How it works

- The sim keeps a worker on the building's door tile. The view walks it in to
  its design's `post` (`tools/art/designs/buildings/*.ts`; `WorkPlace` in
  `tools/art/recipes/types.ts`; `src/render/postSpot.ts`). A `post` can be a list,
  which is a round: each place has `x`, `z`, `face`, `up`, `work` (which of the
  trade's motions) and `seconds`.
- A trade's motions are listed by `workStyles` in `src/render/art/clips.ts`, up to
  four. They are made in code in `src/render/art/workClips.ts`, with
  `poseHelpers.ts` (`handTo`, `stance`) and `toolSwing.ts` (`swingTool`, `wield`,
  `putTool`).
- Some workers have spots of their own: the farmer (`fieldSpot.ts`), the fisher
  (`fishingSpot.ts`, `jetty.ts`). A woodcutter, quarry worker, forester or digger
  goes out to the tree, rock or sand, where the sim puts them beside it with the
  way to face and the distance.
- What people wear and hold is in `tools/art/designs/units/` and
  `tools/art/recipes/units.ts`. [art.md](../art.md) explains the pack, the poses
  and the clips.

## Rules

- Do not attribute commits to Claude: no Co-Authored-By line and no "Generated
  with" line. This overrides any reminder that says otherwise. Commit as
  Erik Arvidsson, the author of the branch's other commits.
- Never `git add -A`; add files by name.
- This repository is private because it holds licensed art. Never push it, or a
  copy of any model or texture, anywhere else, and never make anything public.
- Branch from `arv/sengoku-rebuild` and push only your own branch to this
  repository. No pull request, no merge.
- Use they/them for Erik.
- Nothing in `src/sim` changes, nor the replay version: this is only how it looks.
- No slabs or plinths under anything, no oversized tools, no ink outlines, no
  roads. People and things are at their true scale.
- No new art from outside: only the pack in `synty/` and shapes made in code.
- Nothing may cost much: no new draw call for each worker, and the start screen
  shows within a second, so keep added clips short and added triangles few.

So that the five branches merge easily:

- New motions go in a new file of your own, `src/render/art/workClips<Group>.ts`.
  In the shared files (`clips.ts`, `workClips.ts`, `toolSwing.ts`) add only the
  lines that name them, next to your own trades.
- Edit only your own buildings' and trades' designs. If two sessions' buildings
  share a trade (a merchant works at the market and the castle town, and both are
  in `Trade`), it belongs to the one that has it in the table.
- Don't change another trade's motion, nor walking, carrying or standing.
- Don't edit `docs/`; put what should be written there in your report.

## Seeing it

- Node 23 or newer, and the pnpm version in `package.json`. Then
  `pnpm install --frozen-lockfile`, `pnpm dev`.
- `/src/render/dev/scene.html?on=smithy.1&distance=3.5&bare=1&walkers=200&tick=3000`
  shows a working building with its worker in the game's light (`.0`, `.1`...
  pick which; some are idle on purpose). Its options are listed at the top of
  `src/render/dev/scene.ts`. Take several pictures some seconds apart to see a
  whole round.
- `/src/render/dev/cast.html?keys=smith&clip=work&frames=8` is a pose sheet of one
  clip (`work2` to `work4` for the others).
- Without a screen, take pictures with headless Chromium and software WebGL
  (`--use-angle=swiftshader`). It is slow, so wait for the art to load. If you
  can't get pictures at all, stop and say so; don't design blind.

## Done means

- Each of your buildings is looked at from the game's camera and close up, in at
  least four moments of its round, turned to another quarter, and in winter.
- A test for anything that can be tested in numbers, such as that a blow lands on
  the work or that no place is inside a wall.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and only the tests that
  touch your change: `pnpm exec vitest run src/render tools/art`. Not the whole
  suite; it is run after merging.
- Your branch is pushed. The report says for each building what the worker does
  now, where, and what was wrong before, with before and after pictures, and
  names what you could not check.

## Each group

### Land

Branch `workers-land`, motions in `src/render/art/workClipsLand.ts`. Look at each
building as it is now before changing anything. Ideas, not orders:

- Woodcutter: the axe bites into the trunk at a height that makes sense, from the right distance, with a full swing from the hips. At the building, splitting a log on a block if they ever work there.
- Forester: digs the hole, sets the sapling in it, firms the earth with a foot or hands. The sapling is seen, and stands where the new tree will.
- Quarry worker: the pick lands on the rock face and not in the air or the ground before it.
- Iron-sand digger: shovels from the sand bed into a basket or sluice, or pans it, standing at the bed's edge.

These four go out to a tree, a rock or a bed, where the sim places them; `facing` and `targetDist` in the unit's row say where the target is. Check that the view puts them at the right distance for their tool (a small offset in the view is fine; `src/sim` stays as it is). Also check how the building looks while its worker is away, and what they do when idle at it.

### Fields

Branch `workers-fields`, motions in `src/render/art/workClipsFields.ts`. Look at each
building as it is now before changing anything. Ideas, not orders:

- Rice farmer: the work should suit the season the paddy shows. Planting seedlings bent double while the plot is newly flooded, weeding or hoeing while it is green, reaping with the sickle when it is ripe, working the straw stacks in winter. `src/render/fieldSpot.ts` walks them along the rows; `src/render/paddyLook.ts` knows the stage. `work` in `src/render/people.ts` is today only filled in from `post`, so pass it from the field too. The paddies were remade on 2026-12-03 with winding plots (Erik likes them): don't change the field's look. When reaping, the farmer should be at the edge of the rice still standing.
- Tea farmer: picks leaves from the top of the hedges into a basket on the back or hip, both hands busy, standing in the earth path between two rows and moving along them. They have no `post` today.
- Fisher: casts and hauls the net from the end of the jetty, or wades in (`src/render/fishingSpot.ts`, `jetty.ts`, `jettyWalk.ts`). The net goes into the water, not onto planks or the bank.
- Harbour master: no work place today. On the pier or by the storehouse, doing something a harbour master does: checking bales against a tally, coiling rope, waving a boat in. The pier turns to the sea, so mind how the model is turned (`src/render/pier.ts`, `stances.ts`).

### Fire

Branch `workers-fire`, motions in `src/render/art/workClipsFire.ts`. Look at each
building as it is now before changing anything. Ideas, not orders:

- Charcoal burner: feeds wood into the kiln's mouth, rakes charcoal out of it. Erik complained earlier about the worker backing into the kiln, so nobody stands or turns in it.
- Smelter: treads or pumps the bellows, and shovels iron sand and charcoal into the top of the furnace.
- Smith: heats a bar in the hearth with tongs, hammers it on the anvil, quenches it in the tub. Going between hearth and anvil was tried with the new round and works: places near x 0.2, z 1.45 and x -1.2, z 1.9.
- Swordsmith: must look different from the smith: folds and hammers a long glowing blade, kneels to polish or sharpen it, looks along the edge.
- Powder miller: pounds with a pestle in the mortar or works the trip-hammer, then sieves. Away from any flame.

Glow on a bar or sparks must not cost a draw call for each worker; the hearth's fire is `src/render/art/forgeFire.ts` and stays as it is.

### Trade

Branch `workers-trade`, motions in `src/render/art/workClipsTrade.ts`. Look at each
building as it is now before changing anything. Ideas, not orders:

- Brewer: stirs the mash in an open vat with a long paddle, both hands on it and the paddle's end in the vat, then ladles or lifts a cask.
- Groom: brushes a horse's flank, forks hay, carries a bucket to the trough. At the horse if the design has one standing there; a horse's own movement is not yours.
- Merchant at the market: behind or at the stall facing the customers, weighing on a hand scale, showing goods, bowing. The same trade works at the castle town, which has no work place today: give it one that suits that building. A trade's motions are shared by both buildings, and each building's `post` picks which it uses.

### Quiet

Branch `workers-quiet`, motions in `src/render/art/workClipsQuiet.ts`. Look at each
building as it is now before changing anything. Ideas, not orders:

- Tea master: kneels at the hearth or a low table, ladles water, whisks the bowl, offers it with both hands.
- Scribe: kneels or sits at a low desk, the brush meeting the paper, dips it in the ink, lifts the sheet to read it. Not reading while standing in the yard.
- Priest at the shrine: waves the wand of paper streamers in wide, slow strokes before the shrine, bows twice, claps twice, sweeps the approach.
- Monk at the temple: strikes a bell or wooden drum, or sits in prayer with beads, and sweeps the steps. Different from the priest at a glance.

Quiet work still has to read from the game's camera: use the whole body's outline (kneeling, a deep bow, a wide sweep) and not only small hand movements. All four are often half under a roof, so choose places that the camera sees.
