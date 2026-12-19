# Hand-off: feudal Japan economy RTS (working title)

This document hands the game design to a new session that will implement it.
It describes **what the game is and how it plays**, in enough detail to build a
first playable version. It deliberately says nothing about code architecture:
that is the implementing session's call.

All numbers are **starting values for tuning**, not final balance. Keep them in
data, not scattered through code, because they will change after the first
playtests.

Design board (visual overview of tiers and buildings):
https://claude.ai/artifact/CnuyN3wbMPzNeSY1wdDPi2
Where this document and the board disagree, **this document wins** (it adds
the iron-sand pit, ash and several rules the board does not show).

---

## 1. The game in one paragraph

A Settlers-style economy and logistics game set in Sengoku-era Japan
(c. 1467–1615). Each player starts with a headquarters and a handful of
settlers, builds production chains, grows rice through the seasons,
smelts iron in tatara furnaces, and turns all of it into soldiers who claim
territory. About **70–80% of play is economy, 20–30% is fighting**. Combat is
real-time and directly controlled (Warcraft III style), but fights are short;
most of the skill is in building an economy that can field and feed an army. Matches are against other humans or 1–3 AI opponents, everyone using
the same rules and the same tech tree.

Design pillars:
1. **Visible logistics.** Every good is a physical object carried across the map.
   A player can look at the map and see why something is stuck.
2. **Rice is the master resource.** It feeds workers, recruits settlers, pays
   samurai, brews sake. Most hard decisions are about rice.
3. **Seasons create rhythm.** Rice arrives in an autumn burst; winter is lean;
   summer brings typhoons and rain.
4. **The army is an output of the economy.** Soldiers are assembled from goods,
   promoted with luxury goods, and paid in rice.
5. **No hidden state, no busywork.** Policies are rare strategic decisions, not
   sliders to tweak every minute.

---

## 2. Map, territory and construction

- The map is a grid of tiles with terrain types: flat land, wet flat land
  (paddy-capable), hillside, mountain (steep), forest, water (river, coast,
  lake), plus resource nodes: rock, sulfur vent, iron sand (river banks and
  some mountains), fish stock (water tiles).
- **Construction:** the player places a building site. A builder (settler +
  hammer) walks to it, flattens the ground if needed, and builds as materials
  arrive. Build time = 20 s per unit of material, after the last unit
  arrives. A site carriers cannot reach never starts; the UI must say so.
- Building sizes: **S** (1 tile), **M** (2×2), **L** (3×3). Larger buildings
  need flatter ground.

---

## 3. How goods move (the core system)

This is the heart of the game; get it right before anything else.

### Pack horses and boats
- A pack horse from a **stable** goes nowhere alone: a free carrier walks to
  it and leads it on foot, and it stands at its stable while nobody is free
  (Erik, 2026-12-04; it walked by itself, with 3 goods, at full speed on
  steep ground). Its worth is the load, not the pace: **6 goods** a trip, of
  any kinds together, fetched at one door or several and brought to one or
  several (at most 4 doors a trip), a second each to lash on or take off.
  Led, the pair walk at 0.9 of a person's pace, slopes and all. It still
  takes the nearest full load first (Erik, 2026-12-02), and a horse standing
  alone is fetched only for 3 goods or more.
- **Harbours** let boats move goods between the player's own harbours, 10 goods
  per trip, faster than carriers over long coastal distances.
- A harbour's boat also **fetches what the harbour buys** (Erik, 2026-12-08):
  it sails out to sea as the coin is paid, about 15 s each way, and the
  saltpetre is landed when it is back. Nothing is bought while the boat is
  elsewhere, and a boat that has sailed comes home even if the harbour is
  paused. Buying goes before taking on goods.

### Who decides where a good goes
- Goods move on **demand**. Every building with inputs, every construction
  site and every military building (for promotions/ammunition) requests what it
  is missing. A new good goes to the nearest requester by travel time.
- If nobody needs a good, it goes to the nearest **storehouse** (HQ for
  everything, granary for food).
- The player sets **distribution priorities** per good where several kinds of
  building compete. Default distribution conflicts:
  - charcoal: tatara furnace / smithy / swordsmith / powder mill
  - pig iron: smithy (tools/spears/armour) / smithy (matchlocks) / castle upgrade
  - rice: settler recruitment / brewery / food for heavy workers / stipends
  - logs and stone: construction sites, with a per-site priority toggle
- A workshop out of a good waits behind the sites and upgrades that stand ahead
  of it in that good's list: scarce logs finish a house before they feed a
  charcoal kiln.
- The smithy has its own **production priority** list (tools, spears, armour,
  matchlocks); the player sets the mix. If a building lacks a worker because no
  tool is in stock, the matching tool is requested from the smithy at top
  priority automatically.

### Storage
- **HQ** stores any good in unlimited quantity, and is where new settlers
  appear.
- **Granary** stores food only, near where it is produced or needed. It also
  heals castle defenders under siege (see combat).
- Food waiting outside a storehouse for more than 2 minutes **spoils**. Food in
  HQ/granary does not.

---

## 4. Population, workers and units

### Settlers
- The HQ recruits **1 settler every 30 s** while it holds rice and the
  population is under its cap. Each settler costs **1 rice**.
- Population cap: **30** + 10 per fort + 20 per castle + 15 per castle town.
  (Watchtowers add nothing.)
- Settlers become carriers (no tool) or workers (with a tool).

### Workers and tools
A building's worker is a settler plus a tool, taken from HQ stock when the
building finishes. Tools are made in the smithy.

| Tool | Used by |
|---|---|
| Axe | Woodcutter |
| Shovel | Forester, iron-sand digger |
| Pick | Quarry worker |
| Sickle | Rice farmer, tea farmer |
| Net | Fisher |
| Hammer | Builder, smith, swordsmith |
| (none) | Carrier, charcoal burner, brewer, merchant, priest, scribe, smelter, groom, tea master, monk |

Start stock: 3 axes, 2 shovels, 2 picks, 3 sickles, 2 nets, 3 hammers.

### Food for heavy work
"Heavy" workers (quarry, iron-sand digger, tatara smelter, smith, swordsmith)
consume **1 food per 2 production cycles**. Food is **rice or fish**, whichever
arrives first. Without food they stop. Everyone else works without food (they
are paid by being settlers, which already cost rice).

### Soldiers
Soldiers are **assembled from goods** at the HQ or a castle, by combining a
settler with equipment. They then walk to a military building that requests
them.

| Unit | Made from | Upkeep (stipend) | Role |
|---|---|---|---|
| Ashigaru (spearman) | settler + spear | none, or 1 rice / 4 min under "warrior class" | cheap line infantry |
| Musketeer | settler + matchlock (needs gunpowder to fire) | as ashigaru | ranged first strike, strong in defence |
| Samurai | settler + sword + armour + horse | **1 rice / 2 min always** | elite, expensive |

Samurai are deliberately expensive to keep: **10 samurai eat 5 rice/min, about
seven paddies' output**. An elite army requires a big rice economy.

### Promotion (how units improve)
- Ranks: ashigaru and musketeers **0–3**, samurai **0–4**. Each rank gives
  **+15% HP and attack**.
- A military building that receives **1 sake** promotes one soldier from rank 0
  to 1 or 1 to 2.
- A **tea ceremony** at a tea house promotes one samurai in the nearest military
  building from rank 2 to 3 or 3 to 4.
- Ashigaru and musketeers reach rank 3 with a second sake once the player holds
  a castle.
- Swords made with the **folded steel** upgrade produce samurai who start at
  rank 1.
- Units never change type (an ashigaru never becomes a samurai). "Transition"
  in this game means rank-up through luxury goods.

---

## 5. Tiers and how to unlock them

There is **no research screen**. Tiers are unlocked by owning military buildings:

| Tier | Name | Unlocked by |
|---|---|---|
| I | Village | start |
| II | Domain | owning at least one **fort** |
| III | Province | owning at least one **castle** |

If a player loses their last fort or castle, the tier stays unlocked, but new
buildings of that tier can only be placed while a building of that kind is
held again. (Prevents a single raid from crippling a player, but still rewards
defending.)

---

## 6. Buildings

Cycle times are for one production cycle with all inputs present. Costs are
paid in goods delivered to the site (L = logs, S = stone, PI = pig iron,
C = coin).

### Tier I: Village

| Building | Size | Worker | Produces | Cycle | Cost |
|---|---|---|---|---|---|
| Headquarters | L | — | storage, settlers, assembles soldiers | — | start only |
| Woodcutter | S | woodcutter + axe | 1 log from a mature tree within 6 tiles | 40 s | 2 L |
| Charcoal kiln | S | burner | 2 logs → 1 charcoal + 1 ash | 60 s | 2 L, 1 S |
| Quarry | S | worker + pick (eats) | 1 stone from rock, or 1 sulfur from a sulfur vent | 50 s / 60 s | 2 L |
| Rice paddy | M, wet flat | farmer + sickle | seasonal: **12 rice + 12 straw per year** at harvest | year | 2 L |
| Fishery | S, by water | fisher + net | 1 fish (fish stock regrows) | 45 s, 90 s in winter | 2 L |
| Market | M | merchant | sells chosen goods for coin | 30 s per sale | 3 L, 2 S |
| Shrine | S | priest | buildings within 6 tiles work **10% faster** | — | 2 L, 1 S |
| Watchtower | S | 2 soldiers | territory radius 6 | — | 2 L, 1 S |
| Fort | M | 5 soldiers | territory radius 9, **unlocks tier II** | — | 4 L, 4 S (or upgrade a watchtower) |

### Tier II: Domain

| Building | Size | Worker | Produces | Cycle | Cost |
|---|---|---|---|---|---|
| Forester | S | forester + shovel | plants 1 tree within 6 tiles; trees mature in 6 min | 25 s | 2 L |
| Iron-sand pit | S, on iron-sand node | digger + shovel (eats) | 1 iron sand | 45 s | 2 L |
| Tatara furnace | M | smelter (eats) | 2 iron sand + 2 charcoal → **2 pig iron + 1 steel** | 120 s | 3 L, 4 S |
| Smithy | S | smith + hammer (eats) | 1 pig iron + 1 charcoal → 1 tool / spear / armour | 60 s | 3 L, 2 S |
| Granary | M | — | stores food; heals castle defenders | — | 4 L, 3 S |
| Sake brewery | S | brewer | 2 rice → 1 sake | 90 s | 3 L, 2 S |
| Stable | M | groom | 4 straw → 1 horse | 180 s | 4 L, 2 S |
| Scribe house | S | scribe | surveys paddies within 8 tiles: **+25% yield** | one-off per paddy, 60 s | 2 L, 1 S |
| Temple | M | monks | buildings within 9 tiles work **20% faster** (does not stack with shrine; the higher one applies) | — | 4 L, 4 S, 10 C |
| Castle | L | 10 soldiers | territory radius 12, recruits settlers like the HQ, **unlocks tier III** | — | 6 L, 8 S, 2 PI (or upgrade a fort) |

Also unlocked at tier II: both **policy choices** (section 8).

### Tier III: Province

| Building | Size | Worker | Produces | Cycle | Cost |
|---|---|---|---|---|---|
| Swordsmith | S | swordsmith + hammer (eats) | 1 steel + 1 charcoal → 1 sword | 90 s | 3 L, 3 S, 1 PI |
| Smithy (matchlocks) | — | existing smithy | 1 pig iron + 1 charcoal → 1 matchlock (Erik, 2026-12-18; it was 2 pig iron) | 90 s | (unlocks in existing smithies) |
| Powder mill | S | miller | 1 saltpetre + 1 sulfur + 1 charcoal → 2 gunpowder | 90 s | 3 L, 3 S |
| Harbour | L, coast | harbour master | boats between own harbours; **buys saltpetre** for 3 coin each, which its boat sails out to fetch | — | 6 L, 4 S |
| Tea plantation | M, hillside | farmer + sickle | seasonal: **6 tea per year** (spring + summer picks) | year | 3 L |
| Tea house | S | tea master | 1 tea → ceremony: **+5 prestige**, promotes a samurai (rank 2→3 or 3→4) | 60 s | 3 L, 2 S, 5 C |
| Castle town | L, next to a castle | merchants | **+2 coin/min**; market sales in its territory +25%; requires the *warrior class* policy | — | 8 L, 6 S, 20 C |

### Upgrades (no new building, no new art beyond a visual variant)
Select the building and choose **Upgrade**. The building keeps working at 50%
speed while a builder installs the upgrade, with materials delivered to it.

| Upgrade | On | Tier | Cost | Effect |
|---|---|---|---|---|
| Fort | Watchtower | I | 2 L, 3 S | becomes a fort, garrison stays |
| Castle | Fort | II | 3 L, 5 S, 2 PI | becomes a castle, garrison stays |
| Irrigation weir | Rice paddy | II | 2 L, 2 S | +50% yield; typhoon damage reduced (see seasons) |
| Fertilising | Rice paddy | II | 1 L | consumes 2 ash per year: +25% yield |
| Folded steel | Swordsmith | III | 2 steel | samurai made with these swords start at rank 1 |
| Stone walls | Castle | III | 6 S | defenders get +25% HP |
| Volley drill | Castle (once per player) | III | 4 gunpowder, 10 C | volley reload 8 s → 5 s |

Yield bonuses on a paddy multiply: survey ×1.25, irrigation ×1.5,
fertilising ×1.25, shrine/temple speed does not apply to seasonal crops.

---

## 7. Goods

| Good | From | Used by | Market value (coin) |
|---|---|---|---|
| Log | woodcutter | construction, charcoal kiln | 1 |
| Stone | quarry | construction | 1 |
| Charcoal | kiln | tatara, smithy, swordsmith, powder mill | 2 |
| Ash | kiln (by-product) | paddy fertilising | — |
| Rice | paddy | settlers, food, sake, stipends | 2 |
| Straw | paddy (by-product) | stable | — |
| Fish | fishery | food | 1 |
| Iron sand | iron-sand pit | tatara | 2 |
| Sulfur | quarry on sulfur vent | powder mill | 2 |
| Pig iron | tatara | smithy, castle upgrade | 4 |
| Steel | tatara | swordsmith, folded steel | 8 |
| Tools (6 kinds) | smithy | workers | 3 |
| Spear | smithy | ashigaru | 3 |
| Armour | smithy | samurai | 4 |
| Matchlock | smithy (tier III) | musketeers | 8 |
| Sword | swordsmith | samurai | 15 |
| Horse | stable | samurai, pack horses | 12 |
| Sake | brewery | promotions, trade | 6 |
| Saltpetre | harbour import (3 coin) | powder mill | — |
| Gunpowder | powder mill | musket volleys, volley drill | 5 |
| Tea | tea plantation | tea ceremonies | 8 |
| Coin | market, castle town | temple, tea house, castle town, imports | — |

**Market pricing:** each sale of a good lowers its price by 2%, recovering by 1%
per minute. This stops a player from winning by spamming one good. Policies
change this (section 8).

**Buying:** a market also buys, at twice the market value, until the seat's
stores (and what is on its way to them) hold the number the player set. It
sells and buys the same goods, and a seat trades one only once it could make
it: the tier it holds (and a mission) let it raise a building that does,
whether or not it has. So logs, stone, charcoal, rice, fish and sulfur from the
start; with a fort iron sand, pig iron, steel, tools, spears, armour, horses
and sake; with a castle swords, matchlocks, gunpowder and tea. A seat that
loses the tier keeps its settings and coin; nothing is traded until it holds it
again, and goods brought to sell go back to the stores. Each purchase raises
the price by 3%, recovering by 1% per minute. One trade takes as long as a
sale. Policies and castle towns do not change purchase prices, so buying to
sell again always loses. A good is never bought and sold by one seat at once.
Computer players do not buy.

---

## 8. Policies (the two permanent choices)

Both unlock at tier II, are chosen once and cannot be undone. Both choices are
**visible to opponents** (shown on the player's banner), so each has a counter.

### Guilds or free markets
| | Guilds (*za*) | Free markets (*rakuichi*) |
|---|---|---|
| Market prices | no price drop from repeated sales | all prices +50%, still drop with repeated sales |
| Crafted goods (sake, swords, tea) | +30% sale value | normal |
| Imports | normal | saltpetre 30% cheaper |
| Temples and shrines | normal | speed bonus **halved** (temples resent you) |
| Counter | outgrow them on volume | out-produce them; their workers are slower |

### Warrior-farmers or a warrior class
| | Warrior-farmers | Warrior class (*heinō bunri*) |
|---|---|---|
| Ashigaru/musketeer stipend | none | 1 rice / 4 min each |
| Paddy bonus | each garrisoned ashigaru: +5% yield to paddies in that building's radius (max +25%) | none |
| Autumn | **half the ashigaru in each building leave to harvest** for the whole autumn season | full garrisons all year |
| Samurai | at most 6 in total | unlimited |
| Castle town | not available | available |
| Counter | attack them in autumn | out-eat them: their army costs rice every minute |

---

## 9. Seasons and weather

- **One year = 16 minutes**: four seasons of 4 minutes each. A 60-minute match
  lasts a little under four years.
- **Spring:** paddies are planted (a paddy built after spring has started
  waits until next spring). Tea's first pick.
- **Summer:** rice grows. Tea's second pick. **Rain days** (musket volleys hit
  30% instead of 70%). **Typhoons:** 1–2 per summer, announced 30 s ahead, hit
  a random area of about 15 tiles radius. Unirrigated paddies in the area lose
  50% of this year's crop, irrigated ones 15%.
- **Autumn:** harvest. Each paddy delivers its whole year's rice and straw in
  one go, which swamps the carriers. Players who planned granaries and enough
  carriers cope; others fall behind. Warrior-farmer garrisons are halved.
- **Winter:** paddies dormant, fishing at half speed, **snow slows carriers and
  construction by 30%**. The lean season: rice stocks have to last until next
  autumn.

---

## 10. Combat

Combat is **real-time and directly controlled, in the style of Warcraft III**:
the player selects soldiers and gives orders, and good micro (focus fire,
pulling back wounded units, flanking, timing abilities) wins fights. Fights
should be short and decisive, so they stay around 20–30% of play time and the
player can return to the economy.

### Control
- Box-select or click to select; **control groups** (Ctrl+1…9, then 1…9).
- Orders: move, attack (a unit or building), **attack-move**, hold position,
  patrol, stop. Right-click does the context-appropriate order.
- Soldiers garrisoned in a military building defend it from inside. The player
  can order them out (keeping at least one inside) and back in.
- Each unit type has one active ability (below), on the command card and a
  hotkey.

### Units and counters
The three soldier types form a **triangle**: spears beat cavalry, muskets beat
massed spears, cavalry beats muskets.

| Unit | HP | Damage | Attack every | Range | Speed | Notes |
|---|---|---|---|---|---|---|
| Ashigaru | 120 | 10 | 1.2 s | melee | 1.0 | **×2 damage vs mounted** |
| Musketeer | 80 | 6 melee; volley 60 | 1.5 s melee; volley reload 8 s | volley 6 tiles | 0.9 | volley hits 70%, 30% on rain days |
| Samurai (mounted) | 300 | 25 | 1.3 s | melee | 1.6 | mounted |

Abilities:
- **Ashigaru – Spear wall:** stand still in formation: +50% armour and the first
  hit on a charging enemy deals triple damage. Cannot move while active.
- **Musketeer – Volley:** every selected musketeer fires at once at the target
  area. Each shot uses **1 gunpowder** carried by the musketeer (they carry 3,
  refilled at any military building holding gunpowder). Without gunpowder they
  can only fight in melee.
- **Samurai – Charge:** double speed for 3 s and +100% damage on the first hit;
  cooldown 20 s.

Rules of thumb at rank 0:
- About **3 ashigaru trade evenly with 1 samurai** (without the spear bonus it
  would take 6). Ashigaru are far cheaper, so spears are the answer to cavalry.
- Two volley hits kill an ashigaru; ten musketeers volleying together usually
  kill one samurai outright.
- A samurai kills a musketeer in melee in about 3 s, so cavalry that reaches the
  gunline wins.

Ranks (from sake and tea, section 4) are veterancy: +15% HP and damage each.

### Buildings in combat
- Military buildings and the HQ have HP: **watchtower 300, fort 800,
  castle 2,000, HQ 2,500**. Musketeer damage against buildings is halved.
- Garrisoned musketeers shoot from their building with +2 range.
- When its HP reaches 0 the building is **destroyed**, with its garrison
  ejected. Buildings are never captured. When the HQ is destroyed, all stock in
  it is lost.
- Soldiers inside a military building heal 2 HP per second.
- **Siege:** a castle only heals its garrison and repairs itself while it
  receives rice (from a granary or the HQ). Stop rice from reaching it and it
  slowly wears down. This is the economic way to take a castle.

---

## 11. Winning

Default match setting: **conquest + prestige**. The lobby can also pick
conquest only.

1. **Conquest.** A player is eliminated when they hold **neither an HQ nor a
   castle**. The last player (or team) standing wins.
2. **Prestige (the shogunate).** Prestige comes from:
   - each tea ceremony: +5
   - each samurai promoted to rank 4: +20
   - each castle held: +1 per minute

   The first player to reach **1,000 prestige** triggers a 5-minute countdown
   announced to everyone. If they still lead in prestige and still hold a
   castle when it ends, they win. That gives opponents a last chance to strike.
3. **Submission (AI opponents only).** An AI whose army strength and yearly
   rice output have **both been under one third of yours for two consecutive
   seasons** offers to become your vassal. If you accept, it stops fighting,
   sends you 20% of its rice harvest, and counts as defeated for victory. You
   may refuse and keep fighting. A human player may surrender at any time.

### The AI opponent
Same rules, same tree, no resource cheats on Easy or Normal.
- **Easy:** never attacks before minute 30; builds slowly; does not use the
  autumn weakness.
- **Normal:** expands toward resources, builds chains roughly to the ratios in
  section 12, attacks the weakest border building when its local strength is at
  least 1.5× yours, raids watchtowers.
- **Hard:** plans for seasons (stockpiles rice before winter), attacks
  warrior-farmer players in autumn, times musket attacks for dry days, cuts
  supply to castles to besiege them. An optional "Hard+" may get a production
  bonus; say so in the lobby.

### Multiplayer
2–4 players, free-for-all or teams, symmetric maps, fog of war (you only see
your territory and what your soldiers see). Same rules for humans and AI.

---

## 12. Ratios and reference economies

Per-minute rates at full speed, no bonuses:

| Building | Consumes / min | Produces / min |
|---|---|---|
| Woodcutter | trees 1.5 | logs 1.5 |
| Forester | — | trees planted 2.4 (mature after 6 min) |
| Charcoal kiln | logs 2 | charcoal 1, ash 1 |
| Quarry (rock) | food 0.6 | stone 1.2 |
| Rice paddy | — | rice 0.75, straw 0.75 (averaged over a year; really an autumn burst of 12 + 12) |
| Fishery | — | fish 1.33 (0.67 in winter) |
| Iron-sand pit | food 0.67 | iron sand 1.33 |
| Tatara furnace | iron sand 1, charcoal 1, food 0.25 | pig iron 1, steel 0.5 |
| Smithy | pig iron 1, charcoal 1, food 0.5 | tool/spear/armour 1 |
| Swordsmith | steel 0.67, charcoal 0.67, food 0.33 | swords 0.67 |
| Sake brewery | rice 1.33 | sake 0.67 |
| Stable | straw 1.33 | horses 0.33 |
| Powder mill | saltpetre, sulfur, charcoal 0.67 each | gunpowder 1.33 |
| Tea plantation | — | tea 0.375 (two picks a year) |

Rules of thumb:
- **3 woodcutters : 2 foresters** is sustainable forestry.
- **1 charcoal kiln needs about 1.3 woodcutters.**
- **One iron line** = 1 iron-sand pit + 1 tatara + 1 smithy + 2 kilns +
  3 woodcutters + 2 foresters → **1 spear, tool or armour per minute + 0.5 steel
  per minute**. It eats about 1.4 food/min (2 paddies or 1 fishery).
- **1 tatara feeds 1 smithy and about 0.75 of a swordsmith.**
- **2 paddies' straw feeds about 1 stable.**
- **One samurai** costs 1 settler (1 rice) + sword (1 steel) + armour
  (1 pig iron) + horse (4 straw), plus 0.5 rice/min for life.
- **One brewery** (0.67 sake/min ≈ 4 coin/min) pays for the saltpetre of about
  two powder mills.
- Settler recruitment at full rate costs 2 rice/min.

Reference economy at about minute 25 (late tier I), for testing the pace:
4 woodcutters, 2 foresters, 2 charcoal kilns, 1 quarry, 6 paddies,
2 fisheries, 1 market, 1 shrine, 3 watchtowers, 1 fort, ~45 population.

Starting stock in the HQ: 30 logs, 20 stone, 25 rice, 10 fish, the tools listed
in section 4, 20 settlers, no ashigaru (Erik, 2026-12-07; was 5) and 3 spare spears.

**Pacing target:** a typical player reaches tier II around minute 12–18 and
tier III around minute 30–40, in a 45–75 minute match. Tune cycle times and
costs toward that.

---

## 13. User interface

The interface must make the economy readable at a glance; the player should
rarely need a spreadsheet-like panel.

- **Top bar:** season and year (with a progress ring and the next typhoon
  warning), rice, coin, prestige, population / cap, current tier, policies
  chosen.
- **Build menu:** five tabs matching the design board's columns: **Food,
  Materials and iron, Trade and logistics, Military, Culture and admin.**
  Locked buildings are shown greyed with what unlocks them. Valid placement is
  shown on the map by size (S/M/L) and by terrain fit (wet flat, hillside, by
  water, on a node).
- **Building panel (on click):** worker and tool, inputs present / missing (with
  the missing good's icon), output stock, cycle progress, productivity over the
  last 5 minutes, Upgrade button with its cost, pause, demolish.
- **On the map:** goods are visible on carriers and stacked beside doors. Working
  buildings show activity (smoke, a turning wheel); an idle building shows a
  floating icon of what it is missing. Buildings stopped because their goods
  are not being collected are highlighted.
- **Distribution window:** the priority lists from section 3, and the smithy's
  production mix.
- **Military:** selection, control groups, unit portraits with HP and rank, a
  command card with orders and the unit's ability, garrison size per building,
  and an army overview by type and rank.
- **Statistics:** graphs per good over time (produced, consumed, stock), and a
  comparison with opponents (army strength, rice per year, prestige).
- **Notifications** (clickable, jump to the place): under attack, building
  destroyed, building idle for 60 s, goods not being collected, typhoon coming, famine
  (HQ out of rice), policy available.
- **Minimap** with territory colours, plus overlays for resources and for
  traffic (carrier congestion heat map).
- Camera: top-down, angled, zoomable; the game must be playable mostly zoomed
  out, so silhouettes and goods need to read at small size.

---

## 14. Assets: current state

- Rendering is **three.js** (TypeScript).
- Art: **POLYGON – Samurai Empire by Synty** was bought on **Fab** (Epic's store)
  at 70% off. The Fab download only comes in **Unreal Engine format**.
- Plan: install Unreal Engine 5 (in progress on Erik's Mac), create a blank
  project, add the pack from the Fab library, and **bulk-export meshes and
  textures to FBX**. Then convert FBX → GLB with the Blender script
  `fbx_to_glb.py` (already written; see below).
  - Run it as:
    `/Applications/Blender.app/Contents/MacOS/Blender -b -P fbx_to_glb.py -- IN_DIR OUT_DIR [--scale S] [--keep-images]`
  - It mirrors the folder layout, **does not embed textures** by default, and
    writes `manifest.json` with each model's materials, whether it is skinned,
    its animation clips and its bounding-box size in metres.
  - It has only been syntax-checked, not run on real Synty files. Check the
    sizes in the manifest first: Unreal works in centimetres, so if models come
    out 100× too big or small, rerun with `--scale 0.01` or `--scale 100`.
- POLYGON models are coloured by **one shared palette texture**. Load it once
  and assign it by material name, instead of loading a texture per model.
- **What does not survive the export:** Unreal material settings (tints,
  emissive, transparency for water and paper screens, character colour
  variants), Blueprints/prefabs (pre-assembled buildings), the demo level,
  visual effects and sounds. These have to be rebuilt or replaced.
- Untested alternative: UE5's built-in **glTF exporter** might export straight
  to GLB with textures. Worth trying on one building and one character and
  comparing with the FBX route.
- Synty characters usually ship **without animations**; plan on Mixamo clips
  retargeted in Blender for workers and soldiers.
- Licence: Fab's Standard License applies (not Synty's own store licence).
  Confirm it allows use outside Unreal before relying on the assets.
- Until the conversion works, build with **placeholder shapes**. The game must
  be fun as coloured boxes first.

Art budget principles (to keep the asset list small):
- One building kit (walls, posts, three roof types) assembled into most
  buildings; one distinctive prop per building (kiln chimney, water wheel,
  drying racks, furnace stack).
- Tiers shown by roof material: thatch (I), wooden shingles (II), ceramic
  tile (III).
- One worker body for every profession, told apart by hat and tool; the three
  soldier types share a skeleton and animations.
- The heavy art cost is worker animations and goods props, not buildings.

---

## 15. Getting a running start

**Suggested order of work** (gameplay milestones, not architecture):
1. Map with terrain, carriers and one chain (**woodcutter → kiln**)
   with visible goods and jams. If this is not satisfying to watch, stop and fix
   it before anything else.
2. Rice with seasons, settlers, food for heavy workers, the HQ.
3. Territory, military buildings, tiers, the iron line, soldiers and real-time
   combat with unit control.
4. One AI opponent at Normal.
5. Tier III, policies, prestige, multiplayer.
6. Replace placeholder shapes with converted Synty art.

**Risks to test early:**
- **Hundreds of animated workers in three.js.** A Settlers-style map can have
  300–500 walking, animated people at once. Measure this with box-shaped
  workers in the first weeks, before committing to an animation approach.
- **Multiplayer against humans is a requirement.** Decide early how it works,
  because it constrains how the simulation is written.
- **Autumn harvest traffic.** The rice burst is meant to stress logistics, but it
  must not make the game unplayable.

**Open decisions (not yet made):**
- Target match length (proposed: 45–75 min) and map sizes.
- Exact grid shape (square vs. hex vs. Settlers-style triangles) and camera.
- How carriers move goods (there are no roads or flags; the exact carrier
  model is still to be designed).
- Whether players can trade with each other.
- Game name.
- What remains for later or an expansion: silk, cotton, lacquerware, the mint
  and gold/silver mines, the Nanban (Portuguese) trade port, Christian
  missionaries as a policy, sword hunt, toll barriers, court rank in Kyoto.

**Erik's conventions:**
- TypeScript. Do **not** use the `export const X = { … }` namespace-object
  pattern; use plain top-level functions and literals.
- Conventional commit messages, e.g. `feat(economy): add charcoal kiln`.
- Branch/PR names prefixed `arv/`, describing the change.
- Do not attribute commits to Claude.
- Look at the big picture and simplify where possible.

---

## 16. Glossary

| Term | Meaning |
|---|---|
| Ashigaru | foot soldier, usually a spearman |
| Heinō bunri | separation of warriors from farmers (the "warrior class" policy) |
| Kenchi | land survey (the scribe house) |
| Koku | the unit rice wealth was counted in (about one person's rice for a year) |
| Rakuichi-rakuza | free markets, Oda Nobunaga's policy |
| Sengoku | the "warring states" period, c. 1467–1615 |
| Tamahagane | high-grade steel from the tatara |
| Tatara | traditional clay furnace smelting iron sand with charcoal |
| Za | merchant and craft guilds |
