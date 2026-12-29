/**
 * The replay compatibility version. A replay is a command log re-run through
 * the sim, so it plays back faithfully only on a build whose sim ticks like
 * the one that recorded it, and this number says which that is. One number
 * for the file format and the sim's behaviour: a change to either
 * invalidates old replays alike.
 *
 * 100 starts the Sengoku rebuild. The version is hand-bumped, and
 * replayVersion.test.ts holds it to account: it pins a hash of the tracked
 * sim files and the end state of a scripted match in replayPin.json, and
 * fails until someone decides whether to bump (instructions in the test).
 *
 * 101: a campaign mission refuses the buildings and policies it does not
 * allow, and a new mission moved the last one's number.
 *
 * 102: trails count in travel-time routes, so walkers go other ways.
 *
 * 103: smaller generated maps, an 8-minute year, halved production times,
 * stipends and recruiting, and the computer seat's faster schedule.
 *
 * 104: a person builds only where its seat can see, so a recorded build
 * order on hidden ground is now refused.
 *
 * 105: a computer seat down to its castle rebuilds its economy instead of
 * stalling.
 *
 * 106: levelling a site eases a steep hill round it toward its height.
 *
 * 107: idle carriers gather at spots nobody else stands on or walks to, and
 * share a tile (at distinct places) only when every spot is taken.
 *
 * 108: the famine warning waits until no rice is left that the headquarters
 * could be fed with (granary shelves it can be carried from, rice in hand),
 * not just its own shelf; the news is told at different ticks.
 *
 * 109: Easy and Hard computer seats play their own game: a different plan,
 * pace and army, and for Hard the seasons, muskets and sieges. Normal is
 * unchanged.
 *
 * 110: demolishing a building that a mission started with gives back half its
 * materials, as one built in the match always did.
 *
 * 111: a paused building's worker leaves, and takes the tool back to a store.
 * Pack horses take the nearest full load, not the longest haul.
 *
 * 112: markets can buy goods for coin.
 *
 * 113: the work areas of the woodcutter, quarry, forester and fishery can be
 * moved, and are circles holding as many tiles as the old squares, and a quarry
 * needs its rock within the circle.
 *
 * 114: a building may be placed at any angle (256 steps to a turn). A turned
 * one keeps the tiles along its sides clear of buildings, trees and rocks,
 * and a build order carries the angle.
 *
 * 115: everyone walks a tenth slower (WALK_SPEED 1.35 tiles a second, from
 * 1.5), and trails fade a tenth slower to match.
 *
 * 116: scarce goods go to sites and upgrades before the workshops that stand
 * behind them in the player's order, however empty those are.
 *
 * 117: the reaches of shrines, temples, scribe houses, castle towns and the
 * garrisons that raise paddies are circles holding about as many tiles as the
 * old square rings.
 *
 * 118: loaded musketeers fire by themselves at enemy soldiers in range, and
 * samurai charge by themselves unless an enemy spear wall is near.
 *
 * 119: sending soldiers out of a building may empty it; one no longer has to
 * stay, for the computer either.
 *
 * 120: a person carrying something walks at 0.8 of their pace (LOADED_SPEED),
 * and a gatherer's cycle and the work-area preview allow for the slower walk
 * home.
 *
 * 121: a samurai goes right up to the enemy to strike (SWORD_REACH), where it
 * stood off at a spear's length.
 *
 * 122: small buildings may stand on open forest ground, and any building over
 * a sapling, which it clears.
 *
 * 123: a generated map's shores are gentle, by the home pond, the rivers and
 * the sea: shallower water by the bank and the meadow sinking a little
 * towards it.
 *
 * 124: with no store left, a carrier puts down a load nobody wants, where it
 * was held for ever.
 *
 * 125: a generated map has lone trees and small groves out on the meadow, and
 * a building may stand over a tree off forest ground, which it clears.
 *
 * 126: trails wear in by steps (a faint track, a trail, a beaten trail), each
 * drawing routes more strongly than the last, and of equally short routes a
 * walker takes the one that makes for the door, so walkers go other ways.
 * A beaten trail is walked a little faster than a trail.
 *
 * 127: a pack horse goes nowhere alone. A carrier leads it on foot, at 0.9 of
 * a person's pace and slowed by slopes like anyone; it takes 6 goods of any
 * kinds at once, to one door or several, a second each to put on or take
 * off, and stands at its stable with nobody to lead it. It takes no orders.
 *
 * 128: a load takes a moment to change hands. A carrier stands at the pile
 * while it takes hold of its load and lifts it, and while it sets it down;
 * a gatherer does the same with what it won, out of its working time.
 *
 * 129: where soldiers stand. A push from another soldier never leaves one
 * closer to the water than half a body (systems/separation.ts), and two
 * riders keep a horse's width apart whichever side each rides for, also
 * where a standing enemy holds one off.
 *
 * 130: what a demolished building gives back is left at its door and carried
 * to a store like any other load, not put on the shelves at once.
 *
 * 131: a generated map has fish only in open water under low banks, where a
 * school shows (mapGen.ts placeNodes), so some fishing grounds lie elsewhere.
 *
 * 132: rice paddies and tea plantations may be placed at any angle, as other
 * buildings may; only fisheries and harbours keep to quarter turns.
 *
 * 133: a seat opens with no ashigaru (START_ASHIGARU 0, was 5), and the
 * House Laws mission keeps 11 spears in store for its 10 instead of 6.
 *
 * 134: a harbour's boat fetches the saltpetre the harbour buys: it sails out
 * and back over the buying, and buying waits for a boat that is elsewhere.
 *
 * 135: a carrier carries two goods (Erik, 2026-12-09). Two of a good when
 * two lie ready for the same door and it has room for both; and with a
 * hand still free, a second errand of any good on the same walk, from
 * another door to another, where that adds less walking than the errand
 * alone would cost. It fetches at both doors, then brings to the nearer
 * first. It waits for no second good.
 *
 * 136: musket volleys deal 80 damage (was 60), and a building with a
 * garrison keeps 3 gunpowder (was 6), so that powder reaches musketeers
 * (Erik, 2026-12-09).
 *
 * 137: a seat can order every soldier out of all its buildings at once (a
 * new command, ungarrisonAll).
 *
 * 138: computer seats choose both policies when tier II opens them, and play
 * to them (sim/ai/policies.ts). Playback runs no brain, but the golden
 * match's seats now choose, so the golden changes.
 *
 * 139: a quarry shares its trips between rock and sulfur vent by two whole
 * numbers its owner sets (setQuarryMix, command 30): one to three is a trip
 * to the rock for three to the vent. It used to take the vent only when the
 * rock was out of reach, so a quarry in reach of both never worked sulfur;
 * now every quarry opens at one to one (Erik, 2026-12-09).
 *
 * 140: the town tells its owner what it lost: food gone bad at doors,
 * stipends fallen into arrears, and as spring comes the year's rice. New
 * slices hold what has not been told yet and the tally's counts.
 *
 * 141: raids for rice. A new order, `plunder` (31), sends soldiers to a
 * rival's paddy or store to take up its rice, two bags each, and bring it
 * home; a soldier with rice on its back walks at a loaded pace, and one
 * killed drops it for the seat that killed it. The computer seat at Normal
 * and Hard sends a party each autumn, and runs raiders with its rice down.
 *
 * 142: a watchtower keeps bows (Erik, 2026-12-10). An enemy soldier within
 * 12 tiles sends the nearest workers running to it while it has places;
 * everyone inside but a musketeer shoots 12 every 2 s within 8 tiles. A
 * tower that falls kills nobody inside: its workers run to the
 * headquarters. A watchtower has 600 hit points (was 300).
 *
 * 143: the computer counts the workers at a tower's bows against its
 * places, so it no longer sends soldiers to shelter in a manned tower. A
 * worker whose workplace burns while it is at the bows stays there, and
 * gives up its trade when it comes down.
 *
 * 144: the prestige goal is 200, not 300 (Erik, 2026-12-09).
 *
 * 145: the story campaign (sim/defs/crow.ts). A mission can script arrivals
 * and a levy, give a seat a band with no town, open two seats in a truce,
 * and spare whoever cannot fight. A new system (scenario.ts) runs a mission's
 * script. Matches that are no such mission tick as before.
 *
 * 146: a generated map's ford is a causeway one tile wide straight across
 * the river, drawn as a bridge, not a strip of land five tiles wide; no
 * tree or other node stands on it or at its ends, and no sapling is
 * planted within three tiles of one.
 *
 * 147: a tea ceremony raises nobody while its seat owes its soldiers rice,
 * as sake already did not; the prestige is earned all the same (Erik,
 * 2026-12-14).
 *
 * 148: computer seats at Normal and Hard raise two tea gardens and a tea
 * house from the third tier, so their ceremonies earn prestige; a tea
 * garden's site must be hillside, as the sim requires.
 *
 * 149: a match may have a time limit (WorldConfig.deadlineMinutes): when it
 * falls due, the prestige leader wins, then the stronger army. A replay
 * that has one would run on past it in an older build.
 *
 * 150: a matchlock takes 1 pig iron, not 2 (Erik, 2026-12-18).
 *
 * 151: a computer seat of the warrior class no longer raises paddies and a
 * fishery of its own to pay stipends: their workers filled the population
 * cap its soldiers needed.
 *
 * 152: stipends rank in the distribution order for rice: a seat's stores
 * keep back what its soldiers will draw until the next harvest from every
 * consumer ranked below stipends. A computer seat of the warrior class puts
 * stipends first.
 *
 * 153: a match may name a home layout and omens (sim/defs/variety.ts), and
 * its replay carries them. A match that names neither plays as before, but
 * an older build would play a new replay that names them as a plain valley.
 *
 * 154: Normal and Hard arm a first guard early and hold it by their
 * headquarters, but for a warrior class; Normal builds its fort and smithy
 * first (Erik, 2026-12-18).
 *
 * 155: hills and mountains on a generated map are uneven (sim/mapGen.ts,
 * `relief`), which moves where a building may stand on them.
 *
 * Lives in shared/ because both recorders read it: the client bundles it and
 * the server imports it.
 */
export const REPLAY_VERSION = 155;
