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
