# Fire and Rice

An economy and war game in the browser, set in Sengoku-era Japan
(c. 1467–1615). You start with a headquarters and a handful of carriers.
With a tool, a carrier becomes a worker; every good is carried by a
person, a led pack horse or a boat, so you can see on the map why something is
stuck. Rice feeds the workers, recruits carriers and pays the army; the
seasons bring an autumn harvest and a lean winter. Most of a match is the
economy, and the army is what the economy makes.

There is no research screen: the buildings come in three tiers, Village,
Domain and Province, and a fort or a castle of your own unlocks the next one.
There is no territory either: you build wherever the ground allows.

Play the campaign (six missions), a single-player match against one to three
computer players (Easy, Normal or Hard), or multiplayer, where one server owns
the world and sends each seat only what it can see. Matches can be saved and
replayed, and there is a map editor.

The game was rebuilt from the simulation of Serf Valley, a Settlers-like
game; the repository, packages and saves keep that name.

## Run it

Node 23 or later and pnpm.

```sh
pnpm install
pnpm --dir server install
pnpm dev
```

`pnpm dev` is the Vite dev server (set `PORT` to choose the port). Single
player and the campaign run in the browser. For multiplayer, start the server
beside it with `pnpm server` (port 8787); the dev client finds it there.

A production build:

```sh
pnpm build
pnpm server
```

`pnpm build` typechecks, checks the art in `synty/built`, and
builds `dist/`. `pnpm server` then serves that build and the multiplayer
rooms at `http://localhost:8787/`. The server's own notes are in
[server/README.md](server/README.md).

## Where it runs

The game is live at <https://fireandrice.app>, on Cloudflare: a Worker with
Durable Objects for the lobby and the matches, D1 for accounts and R2 for
saves and replays (`server/worker/`). CI deploys every push to `main` whose
jobs all pass (`tools/deploy/cloudflare.mjs`, the `deploy` job in
`.github/workflows/ci.yml`).

## Check

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test
pnpm oracles
pnpm smoke
```

- `pnpm typecheck` checks the game, the server, `build`, the tools and the
  oracles.
- `pnpm format` fixes what `pnpm format:check` finds; `pnpm lint:fix` fixes
  what it can of `pnpm lint`.
- `pnpm test` is the whole Vitest suite and takes minutes. Run one file with
  `pnpm exec vitest run <path>`, or leave the slow ones out with
  `--exclude <path>`, as CI's shards do (`.github/workflows/ci.yml` lists
  them). It does not run the oracles.
- `pnpm oracles` is the oracles' gap check (`@tanstack/oracles`, files in
  `oracles/`). Run them only through it, never with Vitest alone; `CLAUDE.md`
  says how the work with them goes.
- `pnpm smoke` boots a world in the server's process and ticks it.
- Whether Hard still beats Normal, and Normal Easy, is played out each night
  (`.github/workflows/difficulty.yml`), not in `pnpm test`. Run that workflow
  by hand on a branch that changes the computer player.

**Replays are pinned.** `src/shared/replayVersion.test.ts` fails when the
playback code (`src/sim`, `src/shared`, `src/protocol/replay.ts`) or a scripted
match no longer matches `src/shared/replayPin.json`. If the sim's behaviour
or the format moved, raise `REPLAY_VERSION`; either way, pin again with:

```sh
REPLAY_PIN_UPDATE=1 pnpm exec vitest run src/shared/replayVersion.test.ts
```

On a merge conflict in the pin, take either side and pin again.

**The art is in a private repository of its own**, `arv/fire-and-rice-art`,
because its licence keeps it out of a public one. Clone it to `synty/`, which
this repository ignores:

```sh
git clone https://github.com/arv/fire-and-rice-art synty
```

`synty.lock.json` names the commit of it that this checkout is built with. CI
has no clone: it fetches that commit with `pnpm art`, which reads a token for
the art repository from `ART_TOKEN` (an Actions secret).

**The art a build carries is committed there** in `synty/built`, one file per
part, named by the hash of its bytes, so a machine with no Chrome can build.

```sh
node tools/art/shipArt.mjs            # is the committed art whole? (pnpm build runs it)
node tools/art/shipArt.mjs --make     # make it anew from the sources (needs Chrome)
node tools/art/shipArt.mjs --remake   # does it match what the sources make? (CI runs it)
```

When a change moves the art, run `--make`, commit and push `synty/built` in
the art repository, and put that commit in `synty.lock.json`
(`git -C synty rev-parse HEAD`).

## Layout

From the bottom up; a directory imports only what is above it in this list
(`src/shared/layers.lint.test.ts` holds it to that):

- `src/shared`: arithmetic, the grid and other small things with no opinions.
- `src/platform`: the browser's services: storage, files, the address and the
  service worker. It knows nothing of the game.
- `src/sim`: the world and its rules, pure and deterministic; it runs in a
  worker, or on the server in multiplayer. Game data is in `src/sim/defs`.
- `src/protocol`: the messages and shared memory between the sim and the
  rest, and over the wire, and the replay format.
- `src/account`: what the player owns (saves, replays, settings, campaign
  progress), kept here and synced to the server.
- `src/net`: the lobby's socket, and prediction in multiplayer.
- `src/render`: the three.js view: ground, buildings, people, goods and the
  camera.
- `src/audio`: the sounds and where they are heard from.
- `src/ui`: the interface in SolidJS: menus, the HUD and the panels.
- `src/input`: pointer, touch and keys into selection and orders.
- `src/editor`: the map editor.
- `src/areas`: the pages beside the game: the docs and the replay shelf.
- `src/app`: starts the page and runs the match loop.

Beside them:

- `server`: the Node server: serves the build and runs the multiplayer
  rooms, with the computer players in process.
- `tools/art`: the art preview and recipes, and `shipArt.mjs`.
- `tools/ai`, `tools/campaign`: headless matches for the computer player and
  the missions.
- `oracles`: the oracle tests.

## Controls

**Mouse and keyboard**

- Click or drag to select; Shift adds or takes out. A second click on one
  selects all of its kind in view. Click a building to open its panel.
- Right-click to send the selected units, attack an enemy, or put soldiers
  into a military building of yours. Shift queues the order.
- A attack-moves, M moves and P patrols on the next click. R raids the rival
  rice paddy or store clicked next. S stops, H holds.
  W braces spearmen, C charges samurai, V fires a volley.
- Ctrl+1…0 makes a control group, Shift+1…0 adds to one, 1…0 selects it.
- B, then a category's letter, then a building's picks a building up; R
  turns it, a click puts it down, and a drag turns its door first.
- With a woodcutter, quarry, forester or fishery selected, right-click moves
  its work area.
- The wheel zooms. The arrow keys, a middle-button drag and, in full screen,
  the screen's edge pan. Q and E turn the camera, N turns it back, and the
  wheel with Alt turns it too.
- Space pauses. Escape backs out a step, then leaves full screen.

**Touch**

- Tap to select. With people selected, tap the ground once for a half
  attack-move, and again there for a full one. Tap your own building to open
  it.
- Drag one finger to pan; pinch to zoom, and twist to turn.
- With a building picked up, tap to place it where you can see it, tap again
  elsewhere to move it, drag it to turn it, and tap it (or the HUD's button)
  to build it.
- The HUD's back button does what Escape does.

## Docs

- [docs/rebuild/handoff.md](docs/rebuild/handoff.md): the design.
- [docs/rebuild/plan.md](docs/rebuild/plan.md): the decisions since, and what
  is done and left.
- [docs/rebuild/contracts.md](docs/rebuild/contracts.md): the code's
  contracts.
- [docs/rebuild/hud.md](docs/rebuild/hud.md): the interface's look.
- [docs/rebuild/art.md](docs/rebuild/art.md),
  [docs/rebuild/building-style.md](docs/rebuild/building-style.md): the art.
- [docs/rebuild/crowd.md](docs/rebuild/crowd.md): drawing many people.
- [docs/rebuild/asset-licence.md](docs/rebuild/asset-licence.md): what the
  art's licence allows.

## Licence

The code is Apache 2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE).

The art is not. The models and textures in `synty/` come from Synty Studios'
POLYGON packs, bought on Fab under its Standard License. They may be shared
only with collaborators, in a private repository: `arv/fire-and-rice-art`,
not this one. Never publish them, and do not extract or reuse them. The FBX exports and the Unreal
sources stay out of the repository. The animals are Quaternius' (CC0), and
the fonts are under the SIL Open Font License. NOTICE has the details.
