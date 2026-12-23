# Contracts

What the wave 1 tasks build against, and where each piece lives. Changing a
contract is a small commit of its own, reported so the others can pick it up.
Who owns which file is the table in [plan.md](plan.md#who-owns-what).

## The world and its state

| Contract | Where | What to know |
|---|---|---|
| Value schema | `src/sim/schema.ts` | `int`, `record`, `list`, `dict`, `counts`, typed arrays. One description gives clone, hash, save and load. Numbers are finite; no optional fields (use -1, 0 or an empty list). |
| World and records | `src/sim/world.ts` | `UNIT`, `BUILDING`, `PLAYER`, `WORLD_CORE`. These are what a seat can observe: the snapshot and the screen read them. Also the shared operations: `spawnUnit`, `placeBuilding`, `destroyBuilding`, `killUnit`, `tileChanged`, `emit`. |
| A system's private state | `src/sim/systems/system.ts` | `defineSlice(name, type, init)`, listed in the system's `slices`. That is the whole registration: save, clone and hash pick it up. Jobs, reservations and timers go here, not in the records. |
| Rebuildable state | `derived()` in `world.ts` | For travel-time fields and indexes. Not saved. What you read must equal what a fresh build from saved state would give, or a loaded world ticks differently. `world.mapRevision` says when the map changed. |
| Save, clone, hash | `src/sim/worldType.ts` | `save.ts`, `clone.ts`, `hash.ts` are thin over it. A save carries a fingerprint of the world's shape, so changing a field refuses older saves with no version bump. |
| The three-way test | `src/sim/schema.test.ts` | Disturbs every leaf of a busy world and checks hash and clone; also that nothing is on a record outside its schema, and that a loaded world ticks like the original. **When you add state, make `busyWorld()` exercise it.** |
| Determinism lint | `src/sim/determinism.lint.test.ts` | No approximated maths, clocks or `Math.random` in `src/sim`. |

A system holds no state in its own closure or at module level: its factory
runs once per process and every world shares the result.

## The tick, commands and events

| Contract | Where | What to know |
|---|---|---|
| System registry | `src/sim/systems/index.ts` | The order of the tick. Every system the design calls for already has a file there, so a task fills in its own file and leaves the list alone. |
| A system | `systems/system.ts` | `{name, slices?, commands?, tick?, unitRemoved?, buildingRemoved?}`, returned by a function. |
| Commands | `src/sim/commands.ts` | All payloads, as schemas: the type and the screen for untrusted input are one thing. A system claims a kind by listing a handler; two claims throw. Handlers re-check ownership and legality, and get the tick's `rng`. |
| Events | `src/sim/events.ts` | A drained outbox, addressed by `playerId` (`EVERYONE` = all). The server filters on that alone. |
| Id enums | `src/sim/ids/` | One module per enum; types in `ids/types.ts`. Command values are replay format: append only. |

Handled today: `moveUnits`, `attackMove`, `attackTarget`, `patrol`,
`holdPosition`, `stopUnits`, `useAbility`, `garrison`, `ungarrison`,
`plunder` (orders.ts; the raid itself is systems/plunder.ts), `build`, `demolish` (construction),
`answerSubmission` (victory.ts), `choosePolicy` (policies.ts), `admin`. Other commands nobody lists in a system's `commands` are accepted and
ignored.

The orders carry `queue` (Shift: wait behind the route being walked), and
`attackMove` carries `half`. `unit.order` is the order being walked; the route
behind it, an attack-move's destination, the squad's pace and the arm's
cooldown are in the `unitOrders` slice (systems/ordersState.ts). A system that
takes a unit over (assembly, say) should clear its order and route.

A soldier inside a building has `inside` true and `homeId` the building.
`abilityOn` and `abilityCooldown` are on the unit record and go over the wire
as `FLAG_ABILITY` and `FLAG_COOLING`. All damage goes through
`systems/damage.ts`. What military buildings ask carriers for is
`militarySupplies` (systems/fortifications.ts). Who is inside, and how they
get in and out, is systems/garrisons.ts. `attackTarget` does nothing unless
the ordering seat sees the target (systems/sight.ts).

**Who may harm whom is systems/peace.ts, not "another owner".** A lord and
its vassal, and two vassals of one lord, are at peace (`atPeace`). A vassal
only defends itself: it strikes a foe's soldiers near its finished buildings
(`mayStrike`, which takes the unit, because where it stands matters) and
attacks no building (`mayAssault`). Anything new that does harm asks one of
the last two. `lord` on a player record names a vassal's lord;
`countsAsDefeated()` (systems/submission.ts) is for whoever judges the match.
A vassal is still `alive`, ticks and takes orders: a computer seat that is one
may send what it likes, and the sim does the refusing.

## How a match ends

`world.outcome` is public and goes over the wire whole (`OutcomeSnap`):
`state`, `winner`, the setting `conquestOnly` (`WorldConfig`, and
`LobbyConfig` in a lobby), and the prestige countdown, `countdownBy` and
`countdownEnd`. A player record has `fallenTick` and `surrendered`. Whoever
owns a world stops ticking it once the outcome is `over`.

## The campaign

A mission is a row of `MISSION_DEFS` (`sim/defs/missions.ts`): a recipe and a
list of objectives, each a label and an `ObjectiveGoal`. A goal is read off the
world (`sim/systems/objectives.ts`), and the only state a mission adds is
`world.missionId` and the latches in `world.objectivesDone`: a met objective
stays met. With a list, meeting all of it wins for seat 0, that seat's fall
loses, and the rivals' fall ends nothing by itself; a rival can still win by
prestige. The screen gets `StructuralUpdate.mission` (`protocol/
missionSnap.ts`). Campaign progress belongs to the browser, not to a world
(`ui/campaign.ts`), and is kept by mission key. The server plays no missions.

`setup` changes the player's opening only: settlers, ashigaru, the
headquarters' stock, and buildings that stand finished, counted from the
headquarters' corner. A building the map no longer takes is an error at boot.
The maps are `sim/defs/maps/*.map.json`, ordinary map files, made with the
editor's tools by `tools/campaign/makeMaps.ts`. `sim/ai/missionPlayer.ts` is a
stand-in that wins each mission with a player's orders alone: the tests use it,
and `tools/campaign/play.ts` prints when it meets each objective.

## The grid

`src/sim/footprint.ts`: sizes S, M and L are squares of 1, 2 and 3 tiles
(the enum's value is the side), named by the top-left tile.
`forEachFootprintTile`, `footprintDistance`, `footprintCentre`, `doorTile`
(outside the walls; carriers arrive and goods stack there) and
`placementProblem`, which the sim and the build ghost both call. It knows
ground, siting, steepness and doors. There is no territory. What a seat's
tier allows is `sim/tiers.ts`, which the sim and the build menu both ask. An
upgrade that changes a building's type keeps its footprint, so the two types
must be the same size.

A building also has an `angle`, 256 steps to a full turn, 0 with the door
south, as a unit's facing is shipped. The footprint stays square on the grid
and `facing`, the side with the door tile, is the quarter nearest the angle:
`resolveAngle` is the one place that derives and checks it. A build order or
save without an angle means the quarter turn of its `facing`. The opponents
build at quarters; fisheries and harbours only turn by quarters
(`turnsFreely`). The sim does no trigonometry. A turned building's corners
reach past its tiles, so the tiles along its four sides are kept clear of
buildings, trees and rocks (`forEachKeptTile`; diagonals are not needed).
People walk the middle of those tiles and clear the corners.

Tile (x, y) covers [x, x+1) × [y, y+1); index `y * size + x`; unit positions
are in the same units; in three.js tile y is world z. The map is a play
square inside a larger grid (`shared/grid.ts`).

`src/sim/map.ts` holds `GameMap`. The grids a client is sent are listed once,
in `MIRRORED_GRIDS`; tile deltas, snapshots, the binary init frame and the
shell's mirror derive from it. A new grid the client does not need stays out
of the list. One it does need goes in the list and `emptyGrid`.

Building ids are 32-bit (`buildingAt` is an `Int32Array`) and share one
counter with unit ids.

## Numbers

`src/sim/defs/` holds the hand-off's tables as data, durations in ticks via
`seconds()` and `minutes()`. A comment says "guess" where the hand-off gives
no number (HQ territory, walking speed, node amounts, rain frequency, siege
wear, output and input caps, slope limits, among others).

## The wire and the screen

| Contract | Where | What to know |
|---|---|---|
| Unit rows, version 2 | `src/protocol/sabLayout.ts` | `UnitRow`, `MAX_UNITS` 4096, `SabReader` (`poll`, `prev`, `latest`, `auxByte`, `readRow`). Task 1D may change the bytes; the reading side is used by render and the editor. Each published slot carries the sim tick its rows are the state of (`SlotCopy.tick`). |
| A load changing hands | `src/sim/systems/handling.ts`, `sim/defs/handling.ts`, `src/protocol/snapshot.ts` | The sim keeps no new action: `handled(world, unit)` derives from a unit's job what it is taking up, setting down or walking to. The row then says so. `action` is `pickUp` (5) or `putDown` (6), on the wire only. The flags above the two ability bits hold the `PileId` (outputs, inputs, stock, materials, quay, ground), also while the unit is within `PILE_APPROACH` (4) tiles of the door on its way there; `facing` and `targetDist` then point at that door's tile. `carryGood` is the good handled or sent for and `carryCount` is 0 until the hand has it, so a good with a count of 0 is not a load on a back. (What a gatherer has won is in its hands in the sim from the end of its work; its row has it there when its hand closes.) Times are `handlingOf(good, own)`; `setDownTick` is the tick a carrier's load is the pile's. A unit handed a load on the door's own tile stands `STEP_TO_PILE` (20) ticks first, its row naming the pile with no `pickUp` yet: the view has it step round to the pile in that time. A pack horse's load is not handled this way: its leader's `LEAD` job names no good, so neither has such a row, and its goods go on and off in the train's own time (`logisticsTrains.ts`). Replay version 128, save 104. |
| Snapshots and messages | `src/protocol/messages.ts`, `snapshot.ts` | `BuildingSnap`, `PlayerSnap`, `StructuralUpdate`. `previewBuilding()` makes a snapshot that belongs to no world. |
| Statistics | `src/protocol/statsFeed.ts` | The history lives in the world (`sim/systems/history.ts`, one sample each 30 s, thinned as it grows), so saves carry it. A seat's sample also has its soldiers lost in battle and killed, and the most people it has had; `hurtUnit` takes the seat the damage is dealt for, which is how a kill is credited. `StatsFeed` sends each sample once and strips a rival to its prestige until the seat sees everything; the server and the sim worker both go through it. |
| World view | `src/render/viewApi.ts` | `createMatchView` and `MatchView`. `MatchViewInit.unhurried` is for a town behind the menu only. The shell and the editor use nothing else in `render/` (but `frameMeter.ts`). The view owns the camera's gestures (wheel, arrows, middle drag, a finger's drag and two fingers' pinch); every letter key, the left and right buttons and a finger's tap are input's. A drag the shell wants for itself (a building being turned, the editor's brush) it takes with `holdCamera(true)` and gives back with `holdCamera(false)`. |
| Debug overlay | `src/sim/debug/overlay.ts` | `DebugOverlay`: lines, tile tints, arrows. Task 1B fills it, the view draws it, and nothing between needs to change. It takes a viewer, and then may hold only what that seat knows. The editor can draw its brush cursor and symmetry guides with it. |
| Computer seats | `src/sim/aiSeats.ts` | `AiBrain`: world in, commands out, and the world left as it was. The computer player is `sim/ai/`; its numbers, one profile per difficulty, are `sim/defs/ai.ts`. |

Paths another task calls, so keep their signatures or say so: `findPath`,
`nearestWalkable`, `tileSpeed` and `PathMap` in `path.ts` (the client's
movement prediction in `net/predict.ts` uses them), and `populationOf` /
`populationCapOf` in `systems/population.ts` (the snapshot uses them).

## Left for later, on purpose

- **Winning has gaps.** There are no teams, so "the last player standing"
  is one seat. The computer player neither seeks prestige nor answers a
  rival's countdown. A networked match whose people are all eliminated goes
  on until one computer seat is left, and only then is there a replay.
- **Computer seats play at three difficulties** (replay 109). Each is a
  profile in `sim/defs/ai.ts` (`aiProfile`); Normal's is the baseline the others are tuned against. Easy builds
  slowly and attacks only from minute 30. Hard plans for the seasons, attacks
  warrior-farmers in autumn, fields muskets and fires them on dry days, and
  besieges castles before storming them; it has no resource advantage.
  Normal and Hard send a few soldiers each autumn, from the first, to take
  up a rival's rice (`plunder`, replay 141), and run down a raider that
  carries theirs off (Easy too); Easy does not raid. What a
  brain knows of its rivals comes through `sim/ai/sight.ts` alone, which keeps
  to what the server would send that seat (`server/src/sync.ts`): a change
  there to what is hidden is a change here too. A rival's policy and the
  weather are public and are read there.
- **No chat during a match.** The server relays and records it, and the
  lobby has it; the HUD has no line for it.
- **Replay uploads are on, and disclosed.** Every decided match, and a solo
  match quit after half a minute (`worthUploading`), goes to the public
  shelf (`account/replayUpload.ts`, `server/worker/replayShelf.ts`: R2 under
  `shelf/`, 500 replays or 256 MB, readable by anyone at `/all-replays`).
  The start page says so in one line under the ways in, as does the lobby
  (an invitation's link opens it past the start page), and the line opens
  the replay notice (`ui/ReplayNotice.tsx`, also reached from the settings):
  what a replay holds, the location the server adds, who can read it, that
  pruning is not deletion, and that it may be used as training data. The
  setting `shareReplays` (`account/viewSettings.ts`, on by default) is read by
  `uploadReplay` itself, so off means nothing is sent from that browser.
  A change to what is uploaded, kept or published is a change to that
  notice's words in the same commit.
- **Replays are pinned, and the pin is strict.** `shared/replayVersion.test.ts`
  fails when the git-tracked playback surface (`src/sim`, `src/shared`,
  `protocol/replay.ts`, never a directory glob, so strays cannot move it) or a
  scripted 20-minute three-seat match (`hashWorld`) no longer matches
  `shared/replayPin.json`. Decide whether sim behaviour or the format moved;
  if so bump `REPLAY_VERSION`; either way re-pin with
  `REPLAY_PIN_UPDATE=1 pnpm exec vitest run src/shared/replayVersion.test.ts`.
  A merge that conflicts in the pin file, or merges two sim changes: take
  either side, then re-pin; never hand-merge a hash.
- The server keeps each seat's memory of the map (`SeatView.known`,
  server/src/sync.ts), so a new mirrored grid is filtered with the rest.
  The server passes on whatever id a client names, so **a handler for a
  command that names a target must check the fog itself**, as `attackTarget`
  does (systems/sight.ts; tested through the server in
  server/src/sync.test.ts).
  An order that names a *tile* leaks the same way when its answer depends on
  the ground as it is (`build` is refused over a hidden building, so for a
  person it needs the site in sight: `seesSite`). The test that holds every
  command kind to this is server/src/fogLeaks.test.ts: it compares what a
  seat is sent after an order at something hidden with the same order at
  nothing, and has a table with one entry per command kind, so a new kind
  fails to typecheck until it is classified there. The same file lists which
  fields of a rival's building and standing are public and which go out
  neutral; a new snapshot field must be put in one or the other.
- The panel's build and productivity bars read `buildTotal` and
  `productivity`, which nothing writes until task 1B does.

## Recovering old code

The tree before the rebuild is `047fc869`:
`git show 047fc869:<path>`. Likely wanted: the hauling fuzz harness and
invariants (`src/sim/logistics.test.ts`, `src/sim/debug/invariants.ts`), the
camera rig with its clamps (`src/render/cameraRig.ts`), control groups, edge
scroll and pointer capture (`src/input/`), the fog's look
(`src/render/fogOfWar.ts`), the editor's brush cursor and start dragging
(`src/editor/`), and the audio mixer (`src/audio/`).
