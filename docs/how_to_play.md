# How to Play Obelisk (Stone → Steel Age Guide)

> **Desktop Browser Notice:** Obelisk is built for Desktop web browsers (left/right-click canvas actions, hover AoE overlays, scroll-wheel zoom). Mobile/phone touch browsers are not fully supported.

## 1. Starting Your Village (5-Building Cross)
Every settlement begins at **(12, 12)** inside your `25×25` Territory with a **5-building cardinal starter cross**:
- **Main Village Hall `(12, 12)`:** Village Age controller (`Stone → Copper → Bronze → Iron → Steel`), `Repair All`, `City Wall` builder, and `Capital Promotion` seat.
- **Tent `(12, 11)`:** Scales Max Population (`10` at Stone T1 up to `2,200` per House tier base at Steel).
- **Campfire Yard `(12, 13)`:** Trains villagers (`Gatherer`, `Hunter`, `Builder`, `Prospector`) and military squads (`Spearman`, `Swordsman`, `Archer`, `Cavalry`, `Knight`).
- **Underground Pit `(11, 12)`:** Scales pooled bulk storage (`250` at T1 up to `300,000` tier base at Steel).
- **Lined Water Pit `(13, 12)`:** Dedicated Cistern reservoir (`25` Water Jars at T1; starter reserve `10/25` Water Jars).
- **Idle Settlement Safety:** While `Pop Used` is `0`, villagers consume `0` food and `0` water jars per day. Consumption only runs for active units and staffed T2+ buildings.

---

## 2. Units, Right-Click Menus & Exploration
1. **3×3 Radial Right-Click Menu (`TileActionMenu`):** Right-click any explored tile for the hollow-center **3×3 radial popup (`[[1,1,1],[1,0,1],[1,1,1]]`)**. Empty tiles expose **`Build`**, **`Send Team`**, **`Prospect`**, **`Tile Intel`**, and **`Stockpile`**; building tiles expose **`Open`**, **`Upgrade`**, **`Tier Up`**, **`Repair`**, **`Stockpile`/`Quick Craft`**, **`Send Team`**, **`Build`**, and **`Destroy`**. Standalone `Gather`, `Hunt`, and `Collect Water` buttons are replaced by **Option T1 `Send Team`** (eligible units only: `Gatherer`, `Hunter`, `Spearman`, `Swordsman`, `Archer`, `Cavalry`, `Knight` — automatic role assignment on land/water plus live slowest speed & carry capacity).
2. **Gather & Hunt Yields:**
   - *Fields:* Small Stones, Wild Roots, Straw, Wild Grain (`Hunt`).
   - *Forest:* Sticks, Berries (`Gather`); Raw Meat, Pelts, Bones, Wild Livestock, and Queen Bees (`Hunt`). Watch for Wolf/Bear ambushes when sending unescorted Gatherers!
   - *Water Tiles:* Clay, Ore Nuggets (`Gather` non-flux/coal/salt panning), Raw Fish (`Hunt`), and **`Collect Water`** (`10` Water Jars per hauler).
3. **Fog Exploration:** Returning teams and Builders reveal a `3×3` border around their target tile; reaching `100%` Territory exploration (`625/625`) unlocks the surrounding `3×3` Continent ring.

---

## 3. Food, Water Jars, Spoilage & Structural Decay
- **Daily Consumption:** Every in-game day (`4` real hours at `6×` Offline speed), active **`Pop Used`** consumes **`1 Food + 1 Water Jar` per pop**. Fastest-spoiling food is eaten first (`FEFO`), while uneaten food decays fractionally.
- **Starvation / Dehydration:** Missing rations stack **Hunger I (`-10%`) → Hunger II (`-30%`) → Hunger III (`-50%`) → Sickness (`-80%`) → Death (`-10% maxPop/day`)**. Fed days recover `+20%` efficiency and `+10%` maxPop/day.
- **Building Degradation & Defense:** New or repaired buildings get a `3`-day grace buffer before decaying **`1%/day`** (**`2%/day`** in Winter). Protect buildings inside your **City Wall** (`1 / 5 / 9 / 13 / 21 / 49` Capital tiles) or **Watchtower** auras (`9 / 13 / 21` tiles across T3–T5). Falling below `20%` average condition abandons the village.

---

## 4. Copper → Steel Age Progression & Crafting Systems
1. **1 Smithy & Tool Branches:** Build **1 Smithy** (`maxCount: 1`) to research Stone → Copper → Bronze → Iron → Steel tools, bows, shields, and armor.
2. **Previous-Tier Building (`T1..T5`):** Inside **`Build`**, new structures default to your current Main Hall Tier, and the top **`T1..T5`** pill selector lets you place any earlier unlocked tier (such as `Workshop T2 Carpenter Bench` without planks before upgrading to `T3`) whenever you want cheaper builds.
3. **Multi-Line Parallel Crafting (Iron T4 & Steel T5):** Crafting buildings (`Kitchen`, `Kiln`, `Foundry`, `Workshop`) process **1** craft at a time through Bronze (`T1–T3`), unlock **2 parallel lines** at Iron (`T4`), and **3 parallel lines** at Steel (`T5`), sharing one FIFO queue.
4. **Contextual AoE, Pooled Extraction & 4-Stage Depletion Visuals:** Hovering a placed **Mine**, **Timber Camp**, **Quarry**, **Clay Pit**, **Watchtower**, **Farmstead**, or a `Build` menu option previews its exact **Area of Effect** footprint on the Territory map (`1/5/9/13` extractors, `9/13/21` Watchtowers, `5/9/13/21` Farmsteads). Forest tiles visually thin out across `4` stages (`3 trees → 2 trees → 1 tree + log → stumps & roots` at `0%`), worked Quarry/Mine/Clay tiles show excavation wear, and exhausted extractors display a **`Depleted`** corner badge. Active non-depleted **Timber Camps** also make rare daily forest discoveries (biome orchard saplings, `Queen Bees`, wild livestock into free housing, and zero-casualty Wolf/Bear drops).

---

## 5. Expanding Farms, Orchards, Livestock & Water Barrels
- **Farmstead Attachment Zones (`5 → 9 → 13 → 21`):** Upgrade **Farmsteads** to expand their placement zone and attachment capacity (`up to 10` each / `20` across 2 T5 Lv3 Farms) for **Crop Fields** (up to `8`), **Animal Pens** (`3`), **Orchards** (`3`), and **Apiaries** (`3`).
- **Clear Field / Clear Orchard, Timer Reset & Parallel Mills:** Use **`Clear Field`** (instant on dead crops, confirmed on live crops) to free a Crop Field while **preserving N/P/K soil nutrients**, or **`Clear Orchard`** to clear trees for replanting. Planting additional saplings into an Orchard resets its maturity timer (`grownDays = 0`). **Windmills** & **Watermills** run up to **5 parallel** automated recipe slots (`1` slot per level).
- **Apiary & Stables Breeding:** Populate Apiary hives with `Queen Bees` (paused below `5°C`). House Goats, Sheep, and Chickens in **Animal Pens** and Horses/Donkeys in **Stables**; Stables unlock **`+1` breeding slot per Tier (`1 / 2 / 3 / 4` across T2–T5)** while Level scales mount capacity and `-10%` timers. Stables + Animal Pen **Manure** is totaled inside the **Farmstead** panel.
- **Water Barrels & 2-Tab Market:** Seal `2 Planks + 100 Water Jars` into a **Water Barrel** at the **Workshop** (`T2+`), trade barrels or live animals across settlements via **Regional Caravan Trade** (player-set prices with Pen/Stables housing checks; **1:1 Local Barter** stays resources-only), or ship barrels in Colony convoys and empty them inside your **Cistern** or **Stockpile** (auto-unpacked before dehydration).

---

## 6. Ruins, The Obelisk, Capital Promotion & Sandbox
- **Academy & Ruins:** Raid **50 Ruins** for `Ancient Blueprints` and decrypt them inside your **Academy (`T3+`)** to unlock `Crossbows`, `Windmills`, and `Watermills`.
- **Steel Age vs. Capital Promotion:** Smelt `1 Steel Ingot` to unlock **`Steel Age` (`MAIN` Tier 5)**. Separately, click **Promote to Capital** inside a T5 `Main Hall` (max 1 manual Capital) for a `7×7` (`49`-tile) City Zone and `+15%` speed.
- **The Obelisk (`10,000 / 35,000 / 80,000` Power):** Endgame raid depths (**Outer Ring**, **Inner Sanctum**, **Obelisk Core**) require massive Steel/Mythic armies and Cistern water logistics—underpowered squads are wiped out; victories drop `Obelisk Blueprints` for **Black**, **Red**, and **Blue** Mythic Steel infusions.
- **Colonization, Neutral Villages, Conquest & Support:** Colonize empty buildable Continent tiles (**Obelisks**, **Ancient Ruins**, and occupied **Neutral/Allied/Enemy** saved settlements cannot be colonized), conquer Bandit-held Abandoned Villages (`40 / 120 / 350 / 1,000 / 3,000` power across T1–T5 + `1 Knight`), and send **Support Garrisons** or **Resource Convoys** between owned towns.
- **Climate Events & Sandbox Tools (`/sandbox`):** Rare seasonal **Climate Events** periodically shift weather/speed/decay. Sandbox includes Dev heatmaps (`Top Stone` & `Deep Stone`), Username switcher (`User` default — isolates saves so prior usernames appear as Neutral villages), `1×–3600×` speed, **Test Mode**, time jumps, resource/water jar grants, **Trigger Event**, **+ Spawn Colony**, Sandbox-only `sizeClass` **Local Barter**, and **Revive Village** recovery for collapsed settlements.

---

## 7. Stage 9 Updates (Daily Farming, Rats, Deep Stone & Redesigned UX)
- **Daily Auto-Producing Farms, Cotton/Cloth & Greenhouses (Continuous Diurnal Trickle):** Crop Fields (`11` crops incl. warm-climate **Cotton**), **Greenhouses** (`T4–T5`, `max 3`, `±10°C` buffer), Orchards, and Apiaries trickle output **continuously** into storage per planted slot using **Day/Night diurnal temperature windows** (`50%` active when only Day or Night is in range). Paused plots keep their bespoke crop sprite and show the **`⏸` Paused** badge (`0/day`, no death); `0%` nutrient reduces output to `25%`. Weave **`Cloth`** at the **Workshop (`T2+`)** from **`1 Wool`** or **`10 Cotton`** for ships, wagons, windmills, saddles, and Steel Armor. Open the **Farmstead** to view combined and per-attachment **Farm Production (`/day`)** including `Stables + Barn` Manure (Seed Vault removed); the header **Net Daily Food Balance** always stays live. Use **Harvest Field / Greenhouse / Orchard** for a `1:1` crop or fruit collect that empties the plot (preserving `N/P/K`).
- **Independent Weapon, Shield & Armor Gear Slots (`Option A + A2`):** Combat units use independent **Weapon** (pure Attack), **Armor** (pure Defense; `leather_armor` → `steel_armor` applies to all combat units), and **Shield** (pure Defense) tracks costing **`1` primary tier material + secondary wood/leather/cloth** per slot. New recruits auto-equip your best unlocked gear; standing troops upgrade only their changed slot(s) via **Barracks Refit**. Hover **Unit Cards** for real `Base + Gear` stats and equipped gear names.
- **DN3 Day/Night Visuals, Extraction `%` & Animal Capture:** Territory maps render **DN3 Hybrid Day/Night** visuals (baked moonlit terrain/forests + Dawn/Dusk twilight + emissive building glows). Gameplay UI displays remaining extraction deposits as **`% left`** (exact raw counts remain in Dev view). Hunters and combat units capture wild livestock on both **Fields** and **Forest** tiles (`25%` base at `Copper Age`, up to `65%` with `Steel Spear`) whenever free Animal Pen or Stables space exists; Timber Camp daily discoveries run at `15%–40%` (`predator: 40`, `animal: 36`, `sapling: 12`, `queen_bee: 12`; Forest Gather sapling weight `1`).
- **Rats & Rich Meals:** Daily order is **Villager FEFO → Rats → Overnight Spoilage**. Keep average building condition at `>= 70%` to prevent rats (capped at **`5,000` rats**, `10 rats = 1 food/day`, up to `500 food/day`); upgrading any building restores it to **`100%` condition**. Cook **Hunter's Stew**, **Meat Pie**, **Seafood Platter**, and **Royal Banquet** at the Firepit/Kitchen.
- **Wells, Ports, Mines & Option E1 Overlays:** Wells scale on **`90%` Continent + `10%` Territory moisture**. Ports produce fish strictly from **idle Fishing Boats** within a combined vessel cap (`6/12/20/30`). Mines extract Top ores at `T1–T3`, both **Top & Deep Stone** ores at `T4–T5` (Prospector reveals Deep Stone with `Iron Pickaxe`), and yield `small_stones`. Hovering/selecting an extractor displays **only its own** 4-stage AoE depletion overlay (**Option E1**).
- **Per-User Persistence, Full-Seed Reset, Stockpile Option S1 & Sidebar Layout:** Progress saves per **`@username`** profile (`ownedCoords`, `abandonedCoords`, techs, blueprints, **per-user shared `continentFog`**) and villages save strictly by tile `(x, y)`. **`Reset Save`** uses two-step confirmation (`Confirm Wipe` / `Cancel`) to wipe all users/villages for the active seed. Toggle Sandbox controls between **Top Bar** and **Left Sidebar** (`Dock Left` / `Dock Top`). **Stockpile** uses a fixed **Pinned Item Details Bar** (`overflow-x-hidden`, zero row-1 clipping).
- **Combat Labor, Woven Baskets, Achievement Toasts & Upgrade Previews:** Research **`Woven Baskets`** at the **Firepit** to double **Gatherer** (`16 → 32`) and **Hunter** (`14 → 28`) carry capacity and unlock **Caravans**. Territory **`Send Team`** fills bags up to max capacity (**Option 1A**); unit carry stacks additively with transports on **Expeditions** (`100 Spearman + 10 Caravan = 3,300 bulk`). Unlocking any technology displays a non-blocking **achievement toast** (`5s` auto-dismiss, up to `3` stacked), and **BuildingModal** shows `current → next (delta)` previews for speeds, craft lines, yields, vessel caps, city zones, and tier unlocks. Hover **Unit Cards** for `km/h` speed, `bulk` carry, and combat stats. Trade via **Regional Caravan Trade** (Local Barter is Sandbox-only).

---

## 8. Stage 10 Phase 1 Updates (Flexible Crafting, Split Storage & Continent UX)
- **Flexible Auto-Crafting:** Crafting auto-picks and mixes equivalent materials (e.g., `2 Copper Ore + 6 Copper Nuggets`, any of 4 grains for Flour, or `Coal → Charcoal → Wood Logs → Sticks` fuel). Raw wood/sticks fuel applies only up to **Bronze**; Iron/Glass/Steel+ require **Coal** or **Charcoal**. Optional `Auto`/pin dropdowns override any slot, and **Windmills/Watermills** auto-switch grains and fuels seamlessly.
- **Separate Warehouse & Granary Storage:** The HUD displays **`Warehouse`** and **`Granary`** separately. **Granaries** hold food only (raw + cooked) with tier-based spoilage reduction (**`-45%` T2 → `-75%` T5**, filled best-tier first). Overflow food sits in the **Warehouse** at `100%` spoilage (amber warning badge) and is eaten **first** by Villagers and Rats.
- **Continent Left-Click & Test Mode Settlement:** Left-clicking the Continent Map only switches between your owned towns. In Sandbox with **Test Mode** ON, right-click any empty buildable non-Obelisk/non-Ruin tile to click **`Create Settlement (Test Mode)`** for a free, instant **Copper Age** village.
