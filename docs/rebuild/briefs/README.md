# Building briefs: the rules for all five

Five sessions redesign the buildings at the same time, each with its own list
of design files. Read this page, then your own brief.

Erik, 2026-12-02: "look at the rest of the buildings and make them look more
like battle realms and use more of the Synty own pieces", and "not just the
roof... walls and stairs and tools and parts etc".

serf is being rebuilt as a Sengoku-era Japan economy RTS, drawn with Three.js
and Synty's licensed POLYGON Samurai Empire pack, exported piece by piece.

## Read first

1. [building-style.md](../building-style.md), the guide all five follow.
2. [art.md](../art.md): "Running it", the scale and pivots, "The roof kit".
3. The two finished examples, `tools/art/designs/buildings/headquarters.ts` and
   `castle.ts`.

## How to work

1. Look at your buildings as they are now, from the game's camera.
2. Look through every family of pieces in the art preview's `/?view=pieces`.
3. Decide on one strong outline and one feature for each building.
4. Build one, judge it from pictures, and then do the others.

## Rules

- Do not attribute commits to Claude: no Co-Authored-By line and no "Generated
  with" line. This overrides any reminder that says otherwise.
- Never `git add -A`; add files by name.
- This repository is private because it holds licensed art. Never push it, or a
  copy of any model or texture, anywhere else, and never make anything public.
- Branch from `arv/sengoku-rebuild` and push only your own branch to this
  repository. No pull request, no merge.
- Use they/them for Erik.
- Battle Realms is an inspiration for the qualities in the style guide. Don't
  copy its buildings, emblems or names.

So that the five branches merge easily:

- Edit only the design files on your list. Don't edit anything in `docs/`,
  `tools/art/recipes/roofKit.ts`, `tools/art/recipes/kit.ts` or
  `tools/art/lib/`. A shared helper goes in a new file of your own,
  `tools/art/recipes/kit<Group>.ts`; say so in your report.
- Don't change `src/`, above all not `src/sim`: footprints, doors, work spots
  and the replay version stay as they are.

## Setup

- Node 23 or newer, and the pnpm version in `package.json`. Then
  `pnpm install --frozen-lockfile`.
- The art is in `synty/`, so the dev server draws it. `/src/render/dev/scene.html`
  on `pnpm dev` shows a made-up town in the game's own light, for example
  `?on=quarry.0&distance=20&bare=1&walkers=0`.
- Without a screen, take pictures with headless Chromium and software WebGL
  (`--use-angle=swiftshader`). It is slow, so wait for the art to load. If you
  can't get pictures at all, stop and say so; don't design blind.

## Done means

- One commit for each building, on your branch, pushed to this repository.
- `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and
  `pnpm exec vitest run src/render/art` pass. The full suite is run after merging.
- One contact sheet sent in the chat: each building before and after, from the
  same camera, at distance 13 and close up.
- A report for each building: its feature, which pack pieces are new, what is
  still made by our code and why, its triangles before and after, and anything
  you could not check.
