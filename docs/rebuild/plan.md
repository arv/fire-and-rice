# Rebuild plan: Sengoku economy RTS

The design is [handoff.md](handoff.md), pasted by Erik on 2026-11-30 and
copied here word for word. Nothing in it is final. Where a decision below
disagrees with it, the decision wins. **When in doubt, ask Erik.**

## Decisions (2026-11-30)

- The game is called **Fire and Rice** (Erik, 2026-12-04; it was Rice and
  Iron for a day; a home screen's label is "Fire & Rice", and the seal reads
  火米). The repository, packages, saves and
  storage keys keep their old names.
- Only the **simulation architecture** survives from the current game.
- Work happens on **`main` of `arv/fire-and-rice`**, public since 2026-12-08
  and without the art (`docs/rebuild/asset-licence.md`). Until then it was the
  private repo `arv/serf-sengoku` (`main` its default
  branch since 2026-12-04, renamed from `arv/sengoku-rebuild`; the local
  checkout's branch keeps the old name, because its own `main` is the public
  repo's). It was cut from `japan`, and **ends up in
  `japan`**: merge it there when milestone 1 is ready, after asking Erik.
  `main` and `stable` are left alone.
- **Square grid.**
- **Kept** from the current game: saves and replays, the map editor, and a **new**
  campaign.
- **No roads** (2026-12-03): people wear trails, and nobody lays a road. Erik:
  "I don't think roads are in the game anymore", and "Yes, remove it" to the
  code left over from them. This replaces an earlier decision to bring roads
  back.
- **Dropped:** wheelbarrows and sleds. Pack horses and boats replace them.
- **Tier I stays tight**, as written: no tools or spears are made there.
- Multiplayer keeps today's design: one server owns the world, ticks it and
  sends each seat a fog-filtered view. Clients never simulate.
- Placeholder shapes first. Synty art comes last.
- **Map sizes:** 112, 128 and 144 playable tiles for 2, 3 and 4 players.
- **Match length:** 30 to 60 minutes, replacing the design's 45 to 75.
- **Look and feel:** Battle Realms is the inspiration.
- **Art, for now:** asked in the art task what to change on a painted
  restyle, Erik answered: "Let's use Synty's default look for now... there is
  room for improvements later".
- **Carriers** (2026-12-01): a wooden back frame, empty or loaded; a carrying
  pole only for goods that suit it, in tubs, except sake and tea, which hang
  from its cords. Asked about each, Erik answered "Looks right".
- **Owner colour** (2026-12-01): settlers show it on their jacket ("Jacket"),
  the one change to Synty's default look; soldiers by a bigger banner ("C:
  bigger banner"; since then by coloured armour, with flags on samurai only), with saddle cloths in the owner's colour.
- **Ground and light:** keep the warm light, darker greens and painted ground
  brought over from `japan` ("Keep it, stop there"). Japanese trees, water and
  grass tufts wait until after milestone 1.
- **Zoom:** people and goods are drawn at true scale, and zooming out to see
  the whole map is not expected or supported. This replaces the design's
  "playable mostly zoomed out" (section 13). An overview of the whole map is
  a minimap's job. The map editor is the one exception: it may zoom out until
  the whole map is in view.
- **Minimap:** milestone 1 includes a simple one.
- **No territory:** "There is no territory. Buildings work more like
  Warcraft 3." You build wherever the ground allows: no borders and no
  claiming. This replaces the hand-off's territory in sections 2, 6, 11 and 13,
  including territory colours on the minimap. The watchtower stays as a
  garrisoned lookout. 2C reads this as: a fort or castle unlocks its tier as
  soon as it is finished.
- **Upgrades stay** (watchtower, fort, castle), and all three take up the same
  space: "Can we have the watchtower and the fort, etc., take up the same
  space? It just makes things simpler." All are 2×2 (2C's choice of size), so
  an upgrade happens where the building stands and never needs more ground.
  This replaces the hand-off's S, M and L in section 6, and the earlier "Only
  allow upgrading the size permits".
- **No lines at doors:** goods change hands the moment a carrier arrives. This
  drops the door queues of the carrier model ("I don't like how they line up to
  drop off things"). Goods still pile up at doors.
- **Demolishing:** "Demolishing a building should recover 50% of its
  resources." The rest is not Erik's yet: it is half of each material that
  went into the building and its upgrades, rounded down; goods inside or at
  the door are lost as before; a building lost in a fight gives nothing; and
  the half goes straight into the headquarters' store, because goods can only
  lie at a building.
- **Soldiers do not stack:** "Attacking units should not stack on top of each
  other. They should stand next to each other." Soldiers keep each other off
  (systems/separation.ts), and two riders keep further apart for their
  horses, whichever side each rides for, and no push leaves a soldier
  with part of itself over the water. While squeezing into place two may overlap for a second or
  two.
- **Building time:** 5 s per unit of material, not the design's 20 s. At the
  milestone 1 playtest Erik said "building is too slow" and "fort takes
  minutes!". The 5 is a first guess.
- **Rice and horses:** 2A asked about the next three bullets, offering its
  pick for each; Erik answered "Keep all three". The times in them are first
  guesses.
- **Harvest:** the farmer reaps a paddy's 12 rice and 12 straw over about the
  first minute of autumn, onto the door stack, which grows past the output cap
  of 8. Rice not fetched in time spoils.
- **Planting:** all of spring is the planting window, so a paddy built and
  manned in time is harvested that autumn. This replaces section 9's "a paddy
  built after spring has started waits until next spring", under which the
  first harvest would come no sooner than minute 24.
- **Pack horses:** each stable's first 2 horses are pack horses; later ones
  are goods, for samurai. As built, a stable's next horse replaces a pack
  horse it has lost.
- **Pack horses are led** (Erik, 2026-12-04): "Pack horses need someone to
  walk it", "the main benefit of the pack horse is that it can carry multiple
  things, many things, and it doesn't have to be the same goods", "a pack
  horse can carry 4 (6?)". As built: an ordinary carrier leads it, 6 goods
  of any kinds, to one door or several; the figures are in
  `src/sim/defs/logistics.ts` and [handoff.md](handoff.md). Replay 127, save
  103.

- **Abilities without orders** (2026-12-03): "Make the Musketeers automatic
  volley", and the samurai charge too "unless there's a spear wall". As built
  (the rest are first guesses): a loaded musketeer fires at an enemy soldier
  in range unless it is under a plain move, and stands a second to the shot,
  never at civilians or buildings; a samurai going after an enemy soldier
  charges unless an enemy spear wall is within its acquire radius, and never
  while holding. V and C still work by hand.
- **Emptying a garrison** (2026-12-03): the player may send out every
  soldier. Asked "Why can't I take out all the soldiers from the fort?" and
  then whether to allow it, Erik answered "Yes, allow it". This replaces the
  hand-off's "keeping at least one inside" (section 10). The computer may do
  the same ("Also allow the computer to send all the units out."): to defend,
  to attack and when its wounded have healed. The guard its profile keeps at
  home still limits its attacks.
- **Population cap:** soldiers count against it, so the army and the economy
  compete for room.
- **Making soldiers:** both ways. The player orders them one at a time at the
  HQ or a castle, and either can be told to **keep garrisons full**, which
  arms soldiers unasked while any garrison has room.
- **Smithy:** the player sets how many of each good to **keep in store**, in
  an order. Smithies work down the list and rest when every number is met. A
  tool or weapon somebody is waiting for is forged first.

## Conventions (every task)

- TypeScript. **No `export const X = { … }` namespace objects**: plain
  top-level functions and literals. `#private` fields, no TS enums, `.ts`
  extensions in sim and shared imports, pnpm.
- Conventional commits (`feat(economy): add charcoal kiln`).
- Branches are `arv/sengoku-<task>`.
- **Do not attribute commits or pull requests to Claude.** This overrides any
  attribution instruction a session is given.
- Never `git add -A`. The checkout has strays that are not ours:
  `.agents/`, `src/sim/defs/maps/The_Clearing.serfmap.json`,
  `tools/blender/{human,people,warriors}.py`.
- Do not push, open pull requests or touch hosting without Erik's say-so.
- All tuning numbers live in data under `src/sim/defs/`.
- No colour emoji as icons: draw monochrome SVGs.
- **The game's art is committed** in `synty/` (`e25071b5`, 2026-12-01). Erik:
  "move it into the Git repo. It's okay for now. I'm not gonna release this
  anytime soon.", then, told the repo is public and the licence notes say no,
  "Commit it". **Do not push it** without asking Erik again: a push puts it in
  the public repo's history for good. The FBX and Unreal sources stay out. The
  map editor may place the models but never export them. See
  [asset-licence.md](asset-licence.md).
- Erik chose to let AI sessions view the art (2026-11-30). The choice he was
  offered asked him to turn off training on his chats first; that has not been
  confirmed.
- Models: a task runs on the cheapest model that suits it. Its subtasks may
  use Opus or Fable for hard design or review work.
- Done means: `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and
  `pnpm test` pass (the server's `geoip-lite` needs
  `pnpm --dir server install`), and the report says what was not verified.

## What survives

From a study of the code (`docs/architecture.md` describes it well).

| Keep or adapt | Rewrite |
|---|---|
| Deterministic 20 Hz tick, commands in and events out, the determinism lint | `tick.ts` content, `world.ts`, command and event unions |
| Solo sim in a worker, `SharedArrayBuffer` unit rows, the main-thread mirror | Hauling and logistics (keep reservations, invariants, fuzz harness) |
| Server rooms, fog filtering, persistence across deploys, replays | Production, staffing, construction, training, research, combat |
| A* pathfinding, visibility, shared RNG/grid/math | World generation, all `defs/` content, the AI (keep the `AiSeats` seam) |
| Save, clone and hash kept in step by one test | `protocol/snapshot.ts`, render, UI |

Already close to the new design: season clock (8 min year today, 16 wanted),
multi-load carriers, tools as worker requirements, paid recruiting, training
queues, control groups, hold and focus orders, fog, map editor.

## Technical risks to settle early

| Risk | Fact at the start | Settled by |
|---|---|---|
| 300–500 animated walkers | Never measured | T1, done: instanced walkers with baked bone textures held 60 fps with stand-ins ([crowd.md](crowd.md)) |
| Network size | About 23 bytes a unit at 20 Hz: roughly 230 KB/s per player with 500 units in view | 1D |
| Unit cap | `MAX_UNITS` is 1024: enough for 500, not for four large towns | T0, done: 4,096 |
| Id overflow | `buildingAt` is an `Int16Array` and ids are shared with units | T0, done: 32-bit |
| Travel time | Today's matcher uses straight-line (Manhattan) distance and scans every building | 1B |
| Map size | Playable size is capped at 128 tiles | 1A |
| Autumn burst | Meant to jam carriers without making the game unplayable | 1B, 2A |
| Asset licence | Whether Fab's Standard License allows use outside Unreal is unconfirmed | T2, done: use is allowed; serving models to browsers is unclear |
| Conversion script | `fbx_to_glb.py` is described but was not found on Erik's Mac | The art work; Erik says the export is done and is finding the files |

## Design conflicts to resolve in tuning

Build to the tables, keep the numbers in data, and raise these with Erik at
the playtest where each first matters.

1. **Combat. Settled (Erik, 2026-11-30): the samurai has 450 HP and 32
   damage**, not 300 and 25, with which 3 ashigaru beat one without loss. The
   spear bonus stays ×2. Simulated at rank 0: 3 ashigaru bring a samurai down
   and lose 2; 2 are not enough; a charging samurai beats 3; without the bonus
   it takes 5 (the hand-off says 6). The cost: ten musketeers volleying kill a
   fresh samurai 38% of the time, not "usually", and a samurai kills a
   musketeer in melee in 2.6 s. Since samurai charge by themselves
   (2026-12-03), 3 marching ashigaru fall just short of one (it is left with
   30 HP); 3 braced in a spear wall still bring it down and lose 2.
2. **Reference economy.** It needs 6 sickles (3 exist), 4 axes (3), 11
   garrison soldiers (at most 8), tier II foresters and a fort (which is tier
   II). Because tier I stays tight, treat it as an early tier II target.
3. **Population.** That economy has about 45 people against a cap of 40
   (30 + 10 for its fort). Soldiers count against the cap (decided
   2026-11-30, see above), so the reference economy needs a second fort or a
   higher cap: check at the playtest.
4. **Prestige. Settled (Erik, 2026-12-09): the goal is 200** for a start. It was 300
   (2026-12-01), down from the hand-off's 1,000, but headless matches ended
   with seats at 12 to 19 prestige, so the race never opened.
5. **Pacing.** The design aims for tier II at minute 12 to 18 and tier III at
   minute 30 to 40. Those were set for a 45 to 75 minute match and need
   rescaling for 30 to 60.
   Measured after the faster-pace change (2026-12-01: maps of 80, 80, 92 and
   100 tiles, recipe and gathering times halved, a year of 8 minutes, the
   computer seat's fort at 6 minutes and castle at 12), headless, two seats,
   seeds 1, 7 and 42: tier II at about 7:10 (was 11:48), first pig iron
   10:20 to 10:50 (was 18 to 20), first spear 12:40 to 13:30 (was 23 to 28),
   castle 16:30 to 19:20 (was 27 to 37), first attack 14:30 to 22:00 (was 25
   to 39): about half the hand-off's figures, which Erik's playtest asked for.

## Open questions (ask when the task reaches them)

- Carrier model (1B proposes it before building it).
- Game name, player trade.

## Tasks

`T` tasks start at once. Wave numbers follow the hand-off's milestones.
A wave starts when the one before it is merged and, where marked, played.

### First tasks (done and merged 2026-11-30)

Models: T0 and T1 run on Sonnet (T0 with an Opus subtask to design or review
the contracts). T2 runs on Sonnet at low effort.

**T0 · Foundation** (`arv/sengoku-foundation`) — everything else waits on it.
- Delete the old game's content. Keep what the table above keeps.
- Write the contracts other tasks build against: grid and footprint API;
  `World` skeleton; a system registry so tasks add files instead of editing
  `tick.ts`; save/clone/hash by field registration with the three-way test;
  id enums for goods, buildings, units, terrain, commands and events; `defs/`
  tables carrying the hand-off's numbers; command and snapshot types; unit
  row layout v2 with a higher unit cap; 32-bit building ids.
- Leave a directory owner for each wave 1 task and list it in this file.
- Done: checks pass, and an empty map ticks in the worker and draws as plain
  shapes in the browser.

**T1 · Crowd test** (`arv/sengoku-crowd`) — independent.
- Standalone page under `tools/crowd/`: 300, 500 and 1000 walking box people,
  some carrying a visible good, on a terrain of plausible size.
- Compare instanced meshes with shader or baked animation against skinned
  meshes. Measure on this Mac's real GPU.
- Done: numbers, a recommendation, and the winning walker as a module the
  renderer can reuse.

**T2 · Asset licence** — independent, small.
- Does Fab's Standard License allow the Synty pack in a three.js web game,
  with the models served to browsers? Quote the licence and link it.

### Wave 1 — milestone 1: carriers you want to watch (after T0)

| Task | Scope |
|---|---|
| 1A Map | Terrain types, resource nodes, generator, map file, editor brushes |
| 1B Carriers | Travel-time fields, roads, demand and reservations, stores, priorities, construction, staffing, woodcutter and charcoal kiln, jams, invariants and fuzz |
| 1C World view | Placeholder shapes, fog, goods on carriers and beside doors, camera, picking, idle markers, debug overlay; uses T1. People and goods stay true scale; 1C caps the camera's zoom-out (about 45 tiles deep) |
| 1D Shell | Snapshot v2, unit rows, wire size, top bar, build menu, building panel, control groups, solo save and load, a simple minimap (terrain, fog, buildings and people, the camera's outline, click to move there) |

#### Who owns what

What each file's contracts are is in [contracts.md](contracts.md). Paths are
under `src/` unless they start elsewhere.

| Task | Owns |
|---|---|
| 1A | `sim/map.ts`, `sim/mapFile.ts`, `sim/defs/terrain.ts`, `sim/systems/nature.ts`, `shared/grid.ts` and its test, `editor/` |
| 1B | `sim/path.ts`, new `sim/routing*.ts`, `sim/systems/{logistics,production,construction,staffing,movement}*.ts`, `sim/debug/`, `sim/defs/{buildings,economy,goods,professions,roads,units}.ts` and new defs of its own, `sim/tick.test.ts`, `busyWorld()` in `sim/schema.test.ts` |
| 1C | `render/` (`viewApi.ts` is a contract; keep `frameMeter.ts` and `framesInFlight.ts`) |
| 1D | `protocol/`, `app/`, `ui/`, `input/`, `net/`, `areas/`, `index.html`; and in `server/` whatever a wire change needs to keep it building and passing (its rebuild is 2E) |

Contract files belong to nobody: `sim/{schema,worldType,save,clone,hash,world,create,footprint,commands,events,tick,testUtils,aiSeats,visibility}.ts`
(other than the tests listed above), `sim/ids/`, `sim/systems/{system,index}.ts`,
the other `sim/defs/` files, `render/viewApi.ts`, and `shared/` apart from
`grid.ts`. The shape of `DebugOverlay` and the signatures named in
contracts.md count as contracts too. The other system stubs (`season`,
`weather`, `territory`, `population`, `spoilage`, `market`, `combat`,
`victory`, `admin`) wait for wave 2.

Checked when T0 wrote this: no file is in two rows, and the places where one
task's change used to force an edit in another's files are closed (map grids
are listed once; the editor's building markers come from the protocol; the
debug overlay passes through as data). Still shared in practice:

- 1B and 1D both depend on the `BUILDING` record. Wave 1's building panel
  fields are already in it and in `BuildingSnap`. If 1B needs another
  observable field, that is a contract commit.
- 1A raising the 128-tile cap changes `shared/grid.ts`, which sizes the
  command screen's coordinates, the path scratch and the wire's size check.
  All read it from there; 1C's camera limits should too.
- A new command or event is a contract commit (`commands.ts`, `events.ts`).

**Progress:** all of wave 1 is merged (2026-11-30). Milestone 1 is waiting
for Erik to play it. For that playtest: tier I has no forester, and 1B says a
woodcutter uses up the trees in reach in about 8 minutes; the carrying, production
and trail numbers are guesses.

**Gate:** Erik plays it. The hand-off: if watching the chain is not
satisfying, stop and fix it before anything else.

### Wave 2 — milestones 2 and 3

| Task | Scope |
|---|---|
| 2A Rice and seasons | Four seasons, paddies, harvest burst, spoilage, granary, rain, typhoons, pack horses, stable |
| 2B People | Settler recruiting, population cap, tools, food for heavy work, soldiers assembled from goods, sake ranks |
| 2C Territory | Watchtower, fort, castle, upgrades, tiers, territory, iron line, market, shrine, temple, scribe |
| 2D Combat | Direct control, control groups, abilities, charge and spear wall, building damage and siege |
| 2E Multiplayer | Server rooms, lobby, per-seat fog and replays on the new contracts |

**Wave 2 started 2026-11-30** (all five tasks). Paths are under `src/`
unless they start elsewhere.

| Task | Owns |
|---|---|
| 2A Rice and seasons | `sim/systems/{season,weather,spoilage}.ts`, `sim/defs/{seasons,production,logistics}.ts`, `sim/systems/{production,productionGather,logistics*}.ts` |
| 2B People | `sim/systems/{population,staffing}.ts`, new files for recruiting, training and heavy-work food, `sim/defs/{professions,economy}.ts` |
| 2C Territory | `sim/systems/{territory,market,construction}.ts`, `sim/defs/{buildings,upgrades,market}.ts`, `sim/footprint.ts`, `ui/{BuildMenu,buildLock,buildingView,BuildingPanel}*` |
| 2D Combat and orders | `sim/systems/{combat,movement}.ts`, `sim/defs/{combat,units}.ts`, `input/`, unit selection and command card UI in `ui/Hud.tsx` |
| 2E Multiplayer | `server/`, `net/`, `protocol/`, `ui/MenuApp.tsx`, `ui/menu.css`, `app/netWorker.ts`, replays in `app/` |

Everything else (the contract files in docs/rebuild/plan.md, `render/`, the rest
of `ui/` and `app/`) is shared.

Rules:
- Stay in your own files. If you must touch a shared file or another task's
  file, make it a small commit of its own and send the coordinator its hash at
  once, with one line on why.
- Others add UI to `BuildingPanel` (2A, 2B) or the HUD that way.
- `sim/commands.ts`, `sim/events.ts`, `sim/world.ts` and other contract
  changes: their own commit, reported at once.

**Progress:** all of wave 2 is merged (2026-12-01), on Erik's "merge wave 2".
(A besieged castle recruits and receives as any other: Erik, 2026-12-05. Unpaid stipends, stone
walls, fertilising and winning came later, in wave 4 and the playtest fixes.)
The demolish refund (half of each material, rounded down) is left at the
site's door and carried to a store like any other load, and waits there while
no store takes it (Erik's decision, 2026-12-05; the ground is free at once).
Mounted soldiers can still visibly overlap in crowds.

**Art in the game** (merged 2026-12-01): the designs for the 26 buildings and
the units, merged ahead of wave 5; how they are drawn and what that costs is in
[art.md](art.md), "In the game". Production builds carry it too, since
2026-12-03, and the stand-in shapes are gone: the game draws nothing else.
With 1,500 people at far zoom the art session measured 42–44 fps; with 500 it measured about 60. Both predate the jacket and banner changes.
Open: worker jobs and the dark tier III buildings are hard to tell apart at game
distance (not rechecked since the art went in); `src/render/art/` imports
recipes and builders from `tools/art/`.

**Gate:** Erik plays economy and a fight.

### Wave 3 and playtest requests (started 2026-12-01)

Erik: "Start wave 3 in the background. New sessions as needed." The limit is
5 side sessions at once; for the last three tasks below Erik chose "Start all
now", making 8. Where tasks touch the same files, the conflicts are settled
when their branches are merged.

| Task | State |
|---|---|
| Normal computer opponent (`src/sim/ai/`) | Merged 2026-12-01: builds to a castle, recruits spearmen, defends, raids watchtowers, attacks at 1.5×. Tier II about 11:50, castle about 34 min. Not yet played against by a human |
| Submission and vassals (`sim/systems/victory.ts`, the offer) | Merged 2026-12-01. Not Erik's choices: army = soldiers weighted 1/2/3 by type (+15% a rank), rice = a year's paddy harvest; refusing restarts the count; tribute goes straight to the HQ; lord and vassal never harm each other. Erik's: "Let it defend" (a vassal fights foes' soldiers within 10 tiles of its buildings, and nothing else) |
| Easy and Hard | Merged 2026-12-02: see "Merged 2026-12-02" below |
| Rice from granaries to the HQ ("Yes, fix it") | Merged 2026-12-01: the HQ keeps 3 rice on hand, as a castle does |
| Keyboard shortcuts for buildings | Merged 2026-12-01: B, a category's letter, then the building's (the old one-letter scheme ran out of letters); cards show size as 1×1/2×2/3×3 |
| A dead worker's tool goes back to the store (Erik: "return tools to the store") | Merged 2026-12-01: to the headquarters, or another store that takes it; lost only with no store |
| Paths as good as the old game's | Merged 2026-12-01: painted into the ground as main did, narrower, with half-size paving stones (Erik: "Yes, looks right") |
| Full-screen shortcut (Alt+Enter) | Merged 2026-12-01: Alt+Enter or Option+Return, and a start-screen button; Esc leaves it once nothing is left to cancel |
| Edge scrolling | Merged 2026-12-01: in full screen only, as in the old game (`?edge=window` on a dev server); no pointer lock |
| Tooltips on everything, from one shared class | Merged 2026-12-01: native popovers with anchor positioning (Erik); "Keep it native", so only Chrome and Edge show them. Shortcuts show in them |

Winning (conquest, prestige, an end screen, surrender) came with wave 4.

### Wave 4 (started 2026-12-01)

Erik: "start wave 4". Five sessions, Sonnet, each on its own branch.

| Task | State |
|---|---|
| Tier III economy: harbour, boats, saltpetre (with free markets' discount), powder, matchlocks, musketeers, tea | Merged 2026-12-01. Boats choose loads automatically (Erik: "Automatically"); not tried in multiplayer |
| Policies, and the castle town | Merged 2026-12-01. Unpaid stipend (Erik: "Army fights weaker"): −25% damage, no healing or ranks until paid |
| Winning: conquest, prestige and its countdown, surrender, end screen, server-decided matches | Merged 2026-12-01. Prestige goal 300 (Erik), lowered to 200 on 2026-12-09 |
| Replay pin and determinism golden (old-fixes lesson L1) | Merged. `src/shared/replayVersion.test.ts` pins a hash of the git-tracked sim files and the world hash of a scripted 20-minute three-seat match, in `src/shared/replayPin.json`. After a merge that touches the sim, re-pin: `REPLAY_PIN_UPDATE=1 pnpm exec vitest run src/shared/replayVersion.test.ts`; never hand-merge the hashes |
| Screens: distribution, statistics, clickable notifications, minimap overlays | Merged 2026-12-01. Rivals' army and rice stay hidden until the match ends (Erik: "Keep them hidden"); only prestige compares live. Known: the top bar wraps to two rows at 1280 px |
| Map editor finish | Merged 2026-12-01: map checks, fairness table, buildable-room view, new brushes, safe saving |
| New campaign | Merged 2026-12-01: five missions as outlined (Erik: "Build the five missions as outlined"), from The Mountain Valley to The Road to Kyoto. Only mission 1 has been played by hand; 2–5 are won by a headless stand-in. Mission 4 may be too easy. Erik then asked for a policy mission: "The House Laws" is merged as a sixth mission, with save and replay versions raised to 101 (old saves and replays are refused); not yet played by hand |

### Playtest fixes (2026-12-01)

| Task | State |
|---|---|
| The woodcutter holds the axe wrong (Erik) | Merged: axe, pick and spade swung with both hands on the handle |
| Fertilising and stone walls do nothing (Erik: "Build both in a new session") | Merged. Stone walls cover the player's soldiers within 10 tiles, not only the garrison. Folded steel waits on Erik's choice |
| Each mission offers only its own buildings (Erik: "disable the buildings that are not part of the campaign") | Merged; Erik approved the lists. Missions 1 to 4 have no policies; mission 5's briefing explains both |
| The fisher stands too far from the water (Erik) | Merged. Turning the fishery and its jetty waits until the game is fun |
| The game drops to 10 fps (Erik) | Merged. Culling was not the cause; the graphics chip is. Simpler shadow edges, no edge smoothing on a dense screen, cut-outs only where art has holes; half-built buildings draw both sides without dark filler blocks. Not tested in Dia |
| Folded steel does nothing | Merged: bought once, shared by every swordsmith; new samurai start at rank 1 |

### Wave 5 (started 2026-12-01)

| Task | State |
|---|---|
| Sound | Merged: all generated in code; nobody has listened yet. Muskets fired from inside buildings are silent |
| Worker and soldier animations | Merged; judged from still frames only |
| Goods | Merged: every good has its own life-size model; boats show their cargo. Erik first asked for the look-alike decorations to go, then chose to keep them after seeing both |
| Landscape | Merged: painted woods from `japan`, pale rocks, sulfur vents, iron sand, fish, water shader, ground growth, stumps for 150 s; chimney smoke after the old game's puffs (Erik approved) |
| Rougher paths (Erik: "too wide and too clean") | Merged: worn dirt tracks, ragged edges, no solid squares at crossings; paved roads narrower too (Erik approved) |
| Doubled trails (Erik: pathfinding ignores existing trails) | Merged: trails count in routing, a little less than roads; fields repaired when read, so no 45 ms update. 500-carrier town: slowest tick 53–59 ms against 45–49 before (Erik: merge). Replay version 102 |
| Statistics at the end of a match (Erik) | Merged: Statistics button and a summary on the end screen, now with soldiers killed and lost and peak population (new history fields: older saves are refused); the server sends statistics to a seat returning to a decided match |
| A shrine's reach and the buildings it helps (Erik) | Merged: selecting, hovering or placing draws the reach (the sim's square rule) and lights the buildings it helps; also temple, scribe, castle town, stone walls and land workers. Paddies, tea and castle towns were wrongly counted as shrine-helped in the panel; fixed |
| Pause badge stays after resuming (Erik) | Merged: buildings with no worker (headquarters, watchtower, fort, granary, castle) kept the paused status; the forester did not reproduce. The ⏸ on the Pause button stays (Erik) |
| Progress bars slide back down at a new cycle (Erik) | Fixed here (`9751a13c`): only filling is smoothed |
| Closer camera (Erik: "too much zoomed out") | Merged: starts at distance 20 (was 34), farthest 36 (was 55); Erik: "Looks right". Now starts at 13 and goes as near as 5 (Erik: "They look really small?") |
| Faster pace (Erik: "plays a little bit too slow") | Merged: maps 80/80/92/100 (were 112/112/128/144) with iron sand and sulfur near home; every production, gathering and growing time halved; a year of 8 minutes (2-minute seasons); stipends twice as often, a settler every 15 s; computer fort at 6 min, castle 12, first attack 6. Save 102, replay 103. Computer tier II 7:10, castle 16½–19 min |
| Look toward Battle Realms and Synty's promo shots (Erik) | Merged: golden low sun, cool shade, haze, colour grade, a lighter patchy meadow; buildings sit in packed earth (no headquarters slab); mines follow slopes on a skirt; rock, sulfur, iron sand and fishing spots restyled. Synty trees tried and reverted (Erik: painted only). Frame cost not measured |
| Doodads from the old game (Erik) | Merged: meadow scatter, pond plants, bank stones, butterflies at true size (Erik: "Real size") |
| Footprints from the old game (Erik) | Merged: prints on grass that fade; none on paved roads |
| Rice paddy, second try (Erik, on Fable) | Merged: cut into the ground and bending with the terrain, grassy banks, seasonal rice, sky-reflecting water, visible upgrades; one ground-fitting path shared with the look branch |
| Lessons from the old game's fixes (Erik) | Review done (`old-fixes-review.md` in the shared notes): 15 ranked lessons, run locally five at a time. Merged: replay pin and determinism golden; demolish/pause/market/harbour fuzz (no bugs found); lost WebGL context recovery and per-match GPU cleanup; fog leak test over every order kind (one fix: a person builds only where it sees; replay 104). AI stall watchdog too (below). The last four were merged on 2026-12-02 (below) |
| Market shows stock on each sale button (Erik) | Merged here (`7c3289f5`) |
| Fishery and harbour jetties into real water (Erik) | Merged: fishery on piles at the bank with a level jetty; harbour pier over the sea, boats moored afloat; no footing skirt (`noFooting`). Erik: "good enough" for the harbour |
| AI stall watchdog (lesson L6) | Merged: stall test over seeds and map sizes; a seat left with only its castle rebuilds. Replay 105 |
| Fisher wades in; fish under water (Erik) | Merged |
| Workers inside their building (Erik: kiln worker, temple monk) | Merged: workers at their post stand at per-design work spots; tatara, scribe, swordsmith, powder mill, tea house, stable, shrine and brewery spots unchecked in game; harbour and castle town have none |
| Chimney smoke, ported from main (Erik: "still looks bad") | Merged: six puffs per flue at main's timing, half main's size for this view |
| Fields without slabs (Erik: "No more slabs please") | Merged: paddy on the ground with no pad; tea as leafy clipped hedge rows with earth paths (Erik approved) |
| Iron sand pit on hills (Erik: "looks like a tower") | Merged: the sim eases the hillside into a levelled site instead of leaving a cliff; the footing bank stops at about 1 m. Replay 106 |
| Selection look from main (Erik: the selection rect "looks ugly") | Merged: a smooth, thin, round ring under people that does not turn (Erik; the first, scalloped one looked jagged up close); a glowing band on the ground for a selected building (new, main had none), a thin faint outline on hover (Erik: dim it); reach and helped buildings in a thin, see-through light blue (Erik: soften it); the drag box matches. Gold kept |
| Loading screen (Erik: box models show first) | Merged: ink circle and progress bar until the art, shaders and first frame are ready; skirmish, mission, save and replay hold their first tick, multiplayer runs on behind it; gives up after 20 s. Multiplayer and the 20 s limit not tried in a browser |
| Rice paddy farmer works in the field | Merged |
| Workers animate while paused (Erik) | Merged: the view runs on the game's pace; pause freezes, 2×/4× speed up |

### Merged 2026-12-02

| Task | State |
|---|---|
| Idle workers share a spot (Erik) | Merged: one spot each across stores, up to nine to a tile at offsets when all are taken. New settlers can still overlap at the headquarters door for about 8 s. Replay 107. The Harvest mission's headless player now attacks at 18 min (it lost at 20) |
| Input (lesson L7) | Merged: a drag that is taken away cancels; the camera lets go when the page is hidden; a building hides who stands behind it from clicks. The pick box stops at 85% of a building's height |
| Screen counts equal what the sim uses (lesson L5) | Merged: `src/protocol/hudCounts.test.ts`; the heavy-work food line said "Missing" too early |
| Old saves (lesson L11), and dragging saves and replays out and in (Erik: "got lost in the transition") | Merged: refused and damaged saves are kept and labelled, failed saves reported. No migration. A real drag to Finder is not tested |
| Carriers that cannot reach a pickup (lesson L4) | Merged: already held, tests only |
| Water showed through the fog of war (Erik) | Fixed here: the moving water never got the fog |
| False famine warning (Erik: fix it) | Merged: warns only when no rice can reach the headquarters, counting granaries and rice being carried. Who goes hungry is unchanged. Replay 108 |
| Iron sand deposit (Erik: "What is this dark blob?") | Merged: dark rippled sand that fades into the ground; sulfur has the same soft edge. Not checked on a slope |
| Grass, soil and mountains from the `japan` branch (Erik: they "look better" there) | Merged: muted green meadow with drier patches, orange-brown soil with ragged edges (looks only), smooth pale mountains, standing grass clumps (`?clumps=0` turns them off), a damp shore; slopes are shaded smoothly. The first round cost 0–5% of the frame rate; the second is not measured. The editor's terrain brush does not redraw the soil or clumps until a reload |
| Headquarters (Erik: "first impressions matter") and castle built from Synty's own pieces (Erik: the buildings "don't look very similar to the screenshots from Synty") | Merged: the pack's tiled roofs, walls and ornaments; roofs tinted blue-grey (Erik chose it of four; `ROOF_COLOUR` in `tools/art/recipes/roofKit.ts`), as the export has only slate. A test keeps walls from showing through roofs. The other tiled and shingled buildings could follow |
| Flags from the Synty pack (Erik) | Merged for buildings and boats: the pack's pole, bar and cords, a whole cloth in the owner's colour, and a family crest from the pack for each seat (`Serf_Crests_01.png`, cut by `tools/art/cutCrests.py`: lozenges, tomoe, ringed star, reel). Soldiers keep the plain back banner, as the pack's is too heavy by the hundred, with the crest on it |
| Easy and Hard opponents, the last part of waves 3 to 5 (Erik: "Start now") | Merged: Hard beats Normal 20 to 4, Normal beats Easy 16 to 0 with 8 undecided (24 matches each, seats swapped). Hard wins by an early fort, up to five forts and a later, stronger first attack; no resource bonus. Its muskets come too late to matter, and no test match had a siege or an autumn strike. Normal unchanged. Replay 109. `tools/ai/duel.ts` runs the series |
| New granary, fishery, harbour, boat, market, sake brewery, shrine, temple, tea house, scribe house and castle town (Erik: "Merge them all") | Merged, with more of the pack's own pieces. The castle town's street is emptier than before, the shrine's white gravel is close to a slab, and the scribe house's roof hides its front; Erik took them as they are |
| New woodcutter, forester, charcoal kiln, quarry, iron-sand pit, tatara, smithy, swordsmith, powder mill, watchtower, fort and stable | Merged: closer to Battle Realms, with more of the pack's own pieces (Erik: "not just the roof... walls and stairs and tools and parts"). Five went through a second round. The stable shows no horses |
| Roofs by tier (Erik: "thatch, brown tiles, grey-blue-black tiles") | Merged for every building; see [building-style.md](building-style.md) |
| Turning a building to any angle (Erik: "add free form rotate") | Done on its branch: press on the spot and drag; R still makes quarter turns. A turned building keeps the tiles along its sides clear of buildings, trees and rocks (see [contracts.md](contracts.md)). Paddy, tea, fishery and harbour keep quarters. Touch not tried on a device. Replay 114 |
| Demolishing gives back half (Erik) | It already did, rounded down, but not for buildings a mission starts with: fixed, and the button shows what comes back. Replay 110 |
| Buying at the market (Erik: "get out of the dilemma when I have no more logs and I have no more woodcutters") | Merged: Sell and Buy list the same 23 goods, each once the seat could make it (Erik: "we should be able to buy whatever we can sell"). Twice the market value, 3% dearer a purchase. Not built: a way on for a player with no logs, no woodcutter and no market. Replay 112 |
| Work areas that can be moved: woodcutter, quarry, forester and fishery (Erik: "you could retarget where the woodcutter goes") | Merged: right-click the ground or drag the ring, up to 12 tiles; the areas are circles of the old tile count. Not by touch, and the opponent does not move its own. Replay 113 |
| Camera at 45° (Erik chose it of 55, 50, 45 and 40, to see walls and fronts) | Done here: was 55. With 500 people at 2560×1440, about 24 fps at the starting zoom against 28, and 18 against 19 zoomed out. Fights not looked at |
| White snow, bare trees and thin shadows in winter (Erik) | Merged: the warm light made the snow beige |
| Crests on soldiers' back banners (Erik) | Merged: the plain banner with the seat's crest |
| The landscape follows the seasons (Erik: "make the whole landscape bloom") | Merged: cherry blossom and flowers in spring, red maples and gold ginkgos in autumn, falling and lying petals and leaves, bare trees and snowy crowns and roofs in winter; the grass follows. All from the tick alone (`src/render/seasonLook.ts`). |
| A game starts in under a second (Erik) | Merged: 0.7 s from the menu (was 1.1), 1.4 s on a reload (4.0), 2.4 s on a first load (5.3), best of three. The dev server keeps the assembled art in `.cache/art-pack`, never committed; `?pack=0` builds it the old way; `tools/perf/startup.mjs` measures. Compressed textures are the next step |
| A paused building lets its worker go (Erik) | Built: the worker leaves and takes the tool back to a store; resuming calls a new one. The opponent still counts its paused buildings as its own. Replay 111 |
| Pack horses fetch what is near (Erik) | Built: a horse takes the loads with the least walking per good, the way to them included, not the longest haul first. Replay 111 |
| Winter look (Erik) | Built in the cloud (`arv/winter-look`), shown to Erik on 2026-12-02; merged on the private repo by its own session (`a5f42347`). The blotchy spring snow, the flat grey bare ground and most of the dry tufts were fixed on 2026-12-03 (`SNOW_BANKS` in `src/render/wearNoise.ts`). Left: nearly bare roofs in midwinter. Bare trees had vanished whole, trunk and all; since 2026-12-03 they stand with crooked twigs and a dusting of snow |
| Turn buildings to any angle (Erik: "add free form rotate") | Merged: press, drag and release while placing. A turned building keeps the tiles along its sides clear. Paddies, plantations, fisheries and harbours turn by quarters. Untried on a touch screen. Saves from before still load. Replay 114 |
| Walking, turning and fighting (Erik: "it just looks very jerky", "the steps don't match the speed", "walking a little bit too fast") | Merged: eased turns and rounded corners, planted feet, people run at the normal pace and walk when slow, blows with a wind-up and recovery; `WALK_SPEED` 1.35, was 1.5. Not looked at in a real battle. Replay 115 |
| Scarce logs build before they feed the kiln (Erik: "I feel like the logs are not being prioritized for buildings") | Done: a workshop out of a good waits behind the sites and upgrades ahead of it in that good's list. Replay 116 |
| Round reaches for shrines, temples, scribe houses, castle towns and garrisons (Erik: true circles) | Merged: about as many tiles as the old squares. Over 160 seeds of the raid test the raided computer was overrun 19 times, 14 before: perhaps chance. Only the shrine's ring was looked at in game. Replay 117 |
| Watch a replay as any player, and without fog (Erik) | Merged: "Watch as" and "Fog of war" stand where the build menu does (`src/ui/WatchPanel.tsx`). Each seat keeps its own explored ground. A replay that starts from a save knows only the recorder's; the others' starts empty |
| What the smith is making (Erik) | Merged: the smithy's panel shows the good its smith is forging |
| Get the match ready on the menu (Erik: "preload the materials and stuff from the start screen") | Merged: the menu draws a rehearsal match (now the live village behind the menu) and hands its renderer and worker to the match ([art.md](art.md#start-up-and-the-pack)). On the Mac, Start to first picture is 0.35–0.5 s after 12 s on the menu (was 2.0–2.3); no faster on a first visit after 1.5–3 s there. A second match is not measured |
| Rain with particles (Erik) | Merged (`src/render/rainFall.ts`): streaks, splashes and rings on water, driven hard under a typhoon. No clear cost in frame rate at 1440p or 5K, but the zoomed-out runs were noisy. A typhoon's heavy rain, wind and dark keep to its circle; a rain day is darker than it was |
| Emptying a garrison (Erik) | Merged for the player and the computer. Replay 119 |
| Softer shadows | Merged: four reads of a shadow map half as fine, blurred together. No clear cost at 1440p or 5K, in noisy runs. The snow on trees from the same branch was left out: the winter look replaced it |
| Ambient occlusion (Erik) | `src/render/ambientOcclusion.ts`: shade under eaves, between bales and at the foot of things, worked out at half size before the picture and taken off by the lit materials, so there is no pass over the finished picture. It draws the solid things a second time: about half as many triangles again. Not on touch screens; `?ao=0` turns it off. **Not measured on a real graphics chip, and Erik has not seen it** |
| Soft shadows | An edge is sharp at the foot of what throws it and widens with the distance its shadow falls, more so on a rain day (`src/render/shadowEdges.ts`). About 9 reads of the shadow map a pixel where there were 4. **Its frame rate on a real graphics chip is not measured** |
| No roads (Erik) | Done: what was left of them is out of the rules, the drawing and the test scene |
| Smoother running and fighting (Erik) | Merged: strides that grow with pace, a second blow for each soldier, flinches as a blow lands, smoke from the guns, and a dev page with a real fight (`src/render/dev/battle.html`). People carrying something go at 0.8 of their pace. No clear cost at 1440p. Replay 120 |
| Samurai closer to the enemy (Erik: "it needs to get closer") | Done: `SWORD_REACH` 0.75 tiles from a man on foot, 1.1 between riders, where everyone stood off at a spear's 1.3. Under a hold order and at walls the old reach stays, and a musketeer's butt stroke still has it. Replay 121 |
| Livelier light (Erik: "it feels very sterile") | Merged: cloud shadows, wind in grass and trees, firelight at workshops that burn. No clear cost at 1440p. The sun itself is no warmer |
| Volumetric light (Erik) | Done here (`src/render/sunShafts.ts`): beams of sun through the breaks round the clouds' edges, drifting with them, out in rain. Drawn in every lit material's shader, with no pass of its own. Up to 36 more texture reads a pixel; **not measured on a real GPU**. Trees and buildings cast no shadow into the air |
| A smelter that clearly looks new (Erik) | Merged: a walled furnace yard under a smoke tower |

### What is left

Waves 3, 4 and 5 are merged; the tables above say what each part does and
what was not checked. Running since 2026-12-02, each on its own branch:

| Task | State |
|---|---|
| Particle smoke for the smithy and smelter (Erik) | Merged: soft puffs on the graphics chip; no cost at 1440p |
| A trot for the pack horse, hooves that stay put | Merged |
| Small buildings on sloped land (Erik) | Merged: also on open forest ground, and any building over a sapling (replay 122) |
| A flatter shore round the home pond (Erik) | Merged: rivers and the sea too, on newly made maps (replay 123) |
| A seat with no store left stood still for ever, tools in hand (found by `castleOnly.test.ts`) | Fixed: carriers put down what nobody wants (replay 124) |
| Fire that looks like fire in the smelter, smithy and swordsmith (Erik) | Merged: particle flames over glowing charcoal, the kiln's too (`src/render/art/forgeFire.ts`); no cost at 1440p |
| A UI where nothing jumps; updates through the service worker, with the version and Git hash on the menu and loading screen (Erik) | Merged on to the new HUD: the top bar keeps to one line, cards and numbers keep their room, the game menu is a menu, and a new version takes the page only at the menu or loading screen, never in a room with others |
| Winter again: trodden snow for paths, snow with form, yards, roofs (Erik: "it just doesn't look very good") | Merged 2026-12-03, with snow hanging over eaves and roofs that thaw over a hearth |
| A better start screen (Erik: "don't overdo it") | Merged: a live village behind the menu that leans with the mouse; Campaign, Single player, Multiplayer and Replays on screens of their own, with Back and Forward; a random seed, no victory choice, one computer player by default. The map editor's nearly black grass fixed with it. Not tried on a phone |
| Better-looking workers and fewer of them on the start screen; nobody backing into the kiln (Erik: "more Battle Realms/Northgard") | Merged: villagers with faces, clothes of their own for each trade and a sturdier build ([art.md](art.md)). Soldiers keep the old look |
| A better horse that trots properly (Erik) | Merged: our own stocky horse in three coats, with new tack and gaits. Pack horses always trot in a match, at the sim's pace |
| Villagers who do not all look yellow (Erik: "all the withers looked yellow") | Merged: carriers wear three sets of clothes, in cooler colours |
| Better soldiers (Erik: "Do the warriors too") | Merged: faces, and armour in the owner's colour |
| Better movement (Erik: "Fix his they move too") | Merged: walks with more weight, deeper wind-ups and harder blows, and horses that no longer graze in a fight |
| Flags and the horse's head (Erik: "Maybe no need for the flag", "could use some more work") | Merged: no flags on foot soldiers, a tall thin one on samurai (`tools/art/lib/backFlag.ts`), and a remodelled head for every horse |
| Rice paddies (Erik: "More organic natural") | Merged: winding, hand-dug plots drawn as outlines (`PADDY_PLOTS`, `tools/art/lib/outline.ts`), banks that fade into the ground, spider lilies in autumn, snow in winter |
| Workers who are clearly at their work, in the right spot, for each building (Erik) | Merged: every trade has motions of its own at the thing it works on, in five groups (land, fields and water, fire, trade, quiet); the rules are in [briefs/workers.md](briefs/workers.md). Judged from stills, not yet by Erik in play |
| A Japanese look for the HUD (Erik) | Merged: the match, the menu, the map editor and the replay list in lacquer, gilt, cedar and paper |
| Start screen: Replays as a small button, carriers on the trail, workers at their buildings (Erik) | Merged: Replays sits beside the map editor; carriers' ways run along the trail and stop on the side they came along; the kiln is turned so its burner is not in front of the fire. The village shows 0.8 to 1.0 s in (was 0.76) |
| The horse's gaits set against measured horses | Merged; judged from frame sequences |
| Trails and footprints (Erik) | Merged: trails with a packed middle, paler shoulders, a hollow, pebbles, and wet earth with puddles in rain; sandal and horseshoe prints stamped at the footfalls, lasting in snow. GPU time unchanged at 500 walkers. Not yet seen by Erik in daylight |
| Where trails go, and carriers on them (Erik: "improve the paths and the way that it determines where the paths go as well as making the carriers use the paths") | On `paths-carriers`, not merged: of equally short ways a walker takes the one nearest the straight line to where it is going, so trails bend at about 27 degrees where they bent at 45 and everyone bound for one door shares a line; trails come in three strengths (faint, trail, beaten) that widen with use and fade by steps; forks and bends are drawn as curves; carriers are drawn on the middle of the trail and keep left to pass. Paddies and buildings still block, so no trail crosses a field. Soldiers under orders go as before; a soldier walking to a garrison's door takes the same shared ways as everyone else. Replay 126 |
| Scaffolds fitted to each building, fields that are dug (Erik) | Merged 2026-12-04 on the private repo: bamboo and timber scaffolds made from each model, no cage on fields, a paddy site shows no crop or water. Scaffolds seen in play on a woodcutter and a kiln; a paddy being dug not yet seen |
| Painted colour grade (look build) | Merged 2026-12-04 on the private repo: deep greens, warm shade, a vignette |
| First spring without snow (Erik) | Merged 2026-12-04: a match opens in late spring, cherries out; later springs keep their lingering snow |
| Renamed to Fire and Rice (Erik, 2026-12-04) | Done: title, start screen, seal 火米, home-screen label |
| On Railway (Erik, 2026-12-04) | Live at https://fire-and-rice-sengoku.up.railway.app: project `serf`, environment `sengoku`, service `fire-and-rice`, rooms on its own volume. **A push to `main` deploys it** (connected 2026-12-04). Railway has no Chrome, so the finished art is committed, since 2026-12-08 in the private `arv/fire-and-rice-art` (`synty.lock.json` names the commit), and Railway and CI fetch it with `pnpm art` and `ART_TOKEN`; CI's `remake` job fails a pull request whose built art is not the art of its sources, and `main` requires CI to pass before a merge. After changing the art's sources: format, run `node tools/art/shipArt.mjs --make` where there is a Chrome, commit and push `synty/built` in the art repository, and put that commit in `synty.lock.json`. `tools/deploy/sengoku.mjs --go` still uploads a local build by hand. The other environments are untouched |
| Decided by Erik, 2026-12-05 | The top bar's rice is the rice free to use, without what a carrier is booked to lift (`freeRice` in the snapshot; rule 1b of `src/protocol/hudCounts.test.ts`). The market counts only what is in stores, as before. A siege cuts nothing off: carriers and recruits still walk in, and the rice inside decides healing, as before. A demolished building's refund is to lie at the site for carriers to haul (being built) |
| CI in two parts (Erik, 2026-12-04) | The required check `ci` is format, lint, the art check, typecheck with the build, and the smoke run: under a minute. The whole suite and the oracles run beside it as `tests`, which a merge does not wait for |
| HUD frames line up (Erik, 2026-12-04) | The minimap is as wide as the side panel and as tall as the build palette; the palette keeps one height on every tab; the Army bar sits on the bottom edge beside it. Full screen is a corner button on the start screen (a phone's match fills the screen by itself, 2026-12-05) |
| Frame rate (PR 2, merged 2026-12-04) | A reaper's swathe is cached, the ground skips trail and yard paint where there is none, ground bands of one style go out in one draw. Settings (in Menu) holds the frame counter and the sound; the top bar's Sound button is gone. The softer picture was tried and dropped. 5K zoomed out still runs at 40 to 55 frames a second |
| Workers pick up and put down what they carry (Erik) | On `pick-up-put-down` (pull request 6), not merged: every load is taken up and set down by hand, in sim time ([art.md](art.md#taking-up-and-setting-down)). Erik has seen films of every case ("looks great"), not yet a match in play; the start screen's carrier that turned left before it turned right is fixed. Pack horses, merged since, keep their own way of loading. Replay 128, save 104 |
| Graphics that appear within a second (Erik: "1 second is your screen budget") | Merged: the village shows 0.7 s into a first visit on the Mac (was 3.0) and 1.6 s at 50 Mbit/s (was 12.4); 26 MB sent in place of 61; a small sign in the corner past a second ([art.md](art.md#start-up-and-the-pack)) |
| Closer to Battle Realms and Northgard: a study with trials to switch on and off | In the cloud, `look-study`; not for merging as it is |
| Playable by touch again (Erik, 2026-12-05) | A finger drags the map and two pinch it, as in the old game (`src/render/camera.ts`), with a building in hand too (Erik: "dragging needs to pan"). So a finger turns a building after it is put on its spot: a tap pins it there to be seen, another tap moves it, a drag that starts on it turns it, and a tap on it or the Build button builds it. The drag that turns a building or draws a band holds the camera still (`holdCamera`). Where the first pointer is a finger the HUD has three buttons (`src/ui/Hud.tsx`): on the rail, Band select arms the next drag to draw the band and Back does what Escape does, which is also the only way a finger lets people go; beside Rotate, while a building is in hand, Build here builds the pinned building. On a phone the HUD is next to nothing (the figures, Menu, Build and the army; no minimap and no band there), is drawn at four fifths, and keeps out of a camera's hole; its hints speak of taps (`docs/rebuild/hud.md`). Erik found the frame rate good on a device; the gestures, the buttons and the phone layout were tried with touch events in headless Chrome only. Still to do: placing several, making groups and moving a work area without keys or a right button |
| Computer seats choose their policies (Erik, 2026-12-09: "AI should choose its policies, definitely") | On `arv/vibrant-shannon-l1z0j0`: Normal and Hard take both at tier II by their profile's odds and the match's dice (Normal half and half; Hard a warrior class one time in four), Easy always guilds and warrior-farmers. Warrior-farmers keep five ashigaru in each stronghold by their paddies and set out on nothing in autumn; a warrior class adds paddies, arms nobody its paddies cannot pay, keeps its steel and horses from the day it chooses, strikes a warrior-farmer in autumn, and from tier III arms samurai and raises a castle town; free markets build a market early, guilds late to sell sake. 80 matches of Hard against Normal: Hard 62, Normal 12, 6 open (64–11–5 before). A warrior class loses most matches to warrior-farmers (Normal against Normal 13–5, Hard against Normal 27–4): a question for Erik. Replay 138 |
| Hard beats Normal again, and a nightly check that it does | Merged (pull request 110). Normal's first guard and new plan (pull request 103) had turned it round: Hard lost 8 to 28. Now Hard 28, Normal 11, 1 open, and Normal beats Easy 40 to 0 (40 matches each, 80 tiles, seats swapped). Hard arms before it grows: a second smithy and a third kiln early, and the rest of its town and its line for muskets only behind an army (`army` on a plan step). Once it has broken an army it goes for the headquarters and the castle (`finishes`). A warrior class waits for an army only with its line for muskets (Erik, 2026-12-23), and for 14 soldiers there: its paddies pay for 16 or 17 at most. Left alone it has the line by minute 45; against Normal it seldom gets so far. When every Hard seat takes one, Hard loses 10 to 14, and 6 to 17 with 1 open before it waited. Its muskets still seldom come in time. `.github/workflows/difficulty.yml` plays both series each night and fails when the stronger side wins under half. Normal and Easy unchanged |
| Uneven hills and mountains (Erik, 2026-12-29) | On `arv/vigilant-cerf-fbehqb`: smooth noise roughens the rises of a generated map, the same for every seat (`relief` in `src/sim/mapGen.ts`); lowland, the campaign's maps and the editor's "shape heights" stay even. Large buildings fit on more of the hillside (26% of its sites, from 9%), medium ones on 99%, from 100%. Not judged on screen with the art. Replay 155 |

Not started:

- **A soldier a hair over the water's edge:** seen once in a test match (seed
  1, 80 tiles, Normal against an older Hard, 39:01). Movement or separation, not
  the opponent. Not fixed.
- **Putting the game online.** A production build has the art now (23 MB,
  compressed), but Fab or Synty has not been asked about the web
  ([asset-licence.md](asset-licence.md)).

Needs Erik, or a person at the screen:

- Listen to the sounds.
- Play missions 2 to 6 by hand. Mission 4 may be too easy.
- Judge the animations in motion.
- Try boats and the loading screen in multiplayer.

## Working together

- Each task runs in its own session and git worktree.
- Stay inside the directories you own. A change to a contract is a small
  commit of its own, reported so the others can pick it up.
- Rebase on `main` before reporting done.
- The coordinating session merges finished branches in, after Erik agrees,
  and reruns the checks on the result.
