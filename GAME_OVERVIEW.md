# Obelisk — Game Overview & Build Plan

**Obelisk** is an asynchronous, browser-based MMORTS built on the **MERN stack + Socket.io**. It blends the persistent world map, timed expeditions, and marketplace trading of *Tribal Wars* with the geological scarcity, seasonal survival, and progression depth of *TerraFirmaCraft (TFC)*—shifting the core focus from war and conquest to **survival, exploration, and trading**.

---

## 1. Core Pillars
- **Exploration & The Obelisk:** A single ancient ruined city of magic—**The Obelisk**—exists on the `100×100` continent. Players prepare and dispatch timed expeditions to explore both their local `25×25` regional territories and distant world tiles, culminating in expeditions to the Obelisk to uncover lost technologies and treasures.
- **TFC-Inspired Survival & Scarcity:** Resources are not uniform. Ores and minerals follow geological rock strata, food spoils over time, fuel is required for warmth and smelting, and seasons cycle continuously.
- **Tribal Wars-Style Trading:** Regional geological scarcity drives trade. Players use marketplaces and timed caravans to exchange surplus resources for what they lack.
- **Asynchronous MMORTS:** No twitch combat or 1-second server ticks. Actions resolve via discrete timestamps and lazy state evaluation.

---

## 2. Time, Calendar & Day/Night Scale (`6×` Real Time)
| Unit | In-Game Duration | Real-Time Equivalent |
| :--- | :--- | :--- |
| **1 Day** | 1 in-game day (1 Day/Night cycle) | **4 hours** |
| **1 Real Day** | 6 in-game days | **24 hours** |
| **1 Lunar Month** | 28 in-game days (1 lunar cycle) | **112 hours** (~4.67 real days) |
| **1 Season** | 3 lunar months (84 days) | **14 real days** (2 real weeks) |
| **1 Year** | 4 seasons / 12 months (336 days) | **56 real days** (~8 real weeks) |

- **Seasons:** Cycle continuously through **Spring → Summer → Autumn → Winter**, affecting temperature, crop growth, spoilage rates, and expedition preparation requirements.
- **Day / Night Cycle:** Continuous cycle inside each 4-hour in-game day (visual/state clock only in Stone Age; no gameplay penalty yet).
- **Daily Survival Tick (Lazy Evaluation):** Food consumption, water consumption, and perishable decay are calculated per in-game day from `lastUpdated` timestamps. Consumption equals **`popUsed`** (active units + workers employed in buildings), not `popCapacity` (e.g., `7/10` pop consumes `7` food and `7` water jars per day; `0/10` consumes `0`).

---

## 3. Settlements, Map Exploration & Auto-Zoom
- **Age-Scaled Active City Zone & Radial Masks (`getCityZoneTileCount`):** Terrain generation reserves a dry, forest-free `7×7` central pad (`inSettlementZone`), while the active protected City area centered on `MAIN` scales symmetrically across Tiers (**`1 → 5 → 9 → 13 → 21`** tiles across Stone–Steel `T1–T5`), expanding to **`49` tiles (`7×7`)** only upon **Capital Promotion**. Built `City Wall` perimeters protect tiles inside this active zone; `Watchtower` radial auras (**`9 → 13 → 21`** tiles across `T3–T5`) project protection around any placement via `max()` overlap.
- **Capital (`7×7` grid) vs. Cities (`5×5` grid):** Endgame settlement ownership rules restrict players to **1** upgraded Capital while supporting multiple Colonies / Cities (`+ Spawn Colony` in Sandbox).
- **Territory Exploration (`25×25`, `1 tile = 500m` [`0.5 km`]):** Starts with the central **`7×7`** revealed (viewport zoomed in to the explored area). Actions target an **already-explored (`1`) tile `x`** and upon the team or builder returning to `MAIN` reveal the **`3×3` box `[x-1..x+1, y-1..y+1]`** around `x` (`[[1,1,1],[1,1,1],[1,1,x]] → [[1,1,1,0],[1,1,1,1],[1,1,x,1],[0,1,1,1]]`), zooming out dynamically.
- **Continent Exploration (`100×100`, `1 tile = 12.5 km`):** Starts with **`1` tile** (the player's village, zoomed in). Fully exploring all `25×25` tiles of the home Territory unlocks a **`1`-tile ring (`3×3`)** around the village on the Continent. Each subsequent Continent tile explored (via expeditions) unlocks a **`3×3` area** and zooms out dynamically.
- **3 Acquisition Paths** *(mechanics deferred to a later stage)*:
  1. Conquer another player's city/village.
  2. Conquer an abandoned village.
  3. Found a new settlement (requires an expensive expedition).
- **Open Design Edge Case:** Keeping a conquered enemy Capital conflicts with the strict 1-Capital-per-player rule and introduces an alt-account Capital-farming exploit. Resolution (e.g., auto-downgrade to `5×5` on capture vs. hard cap) will be finalized when conquest is designed.

---

## 4. Tech Stack & Free-Tier Hosting
| Layer | Technology | Hosting (Free Tier) |
| :--- | :--- | :--- |
| **Frontend (`/client`)** | React, Vite, Tailwind CSS | **Vercel** (separate instance attached to personal domain via subdomain) |
| **Shared Logic (`/shared`)** | Pure ES6+ JS (no Node/DOM APIs) | Bundled into both `/client` and `/server` |
| **Backend (`/server`)** | Node.js, Express, Socket.io | **Render** (persistent web service) |
| **Database** | MongoDB (Mongoose) | **MongoDB Atlas** (M0 512MB) |
| **Job Queue (Stage 9+)** | BullMQ + Redis | **Upstash** or **Render Redis** |
| **Testing** | Vitest | Local / CI |

---

## 5. Staged Build Roadmap (Age-by-Age Vertical Slices)
We build strictly **one stage/age at a time**—completing buildings, units, resources, recipes, and gameplay mechanics together for each era so players always have a complete playable progression loop:

0. **Stage 0 — Monorepo & Tooling Bootstrap** *(Complete)*
   - npm workspaces (`shared`, `client`, `server`), pure ESM, Vitest, ESLint (`Math.random` ban in `/shared/generators/`), Vite + React + Tailwind CSS.
1. **Stage 1 — World & Territory Generation (`/shared`)** *(Complete)*
   - Deterministic `N×N` Continent generator (default `100×100`: elevation, temperature, moisture, single-layer rock provinces, biomes, single buildable Obelisk).
   - Deterministic `M×M` Territory generator (default `25×25`: neighbor-interpolated terrain, rivers/lakes, `>= 1` water tile, water-distance moisture, `>= 1` forest tile, rarity-scaled per-ore layers, dry `7×7` settlement zone).
2. **Stage 2 — Map Viewport & Dev Visualizer (`/client`)** *(Complete)*
   - Dual **Gameplay** (surface tile sprites) & **Dev** (heatmap layers, `10×` Territory contrast, `60%` red unbuildable overlay) HTML5 Canvas views with on-screen `+1` frustum culling and clamped pan/zoom.
3. **Stage 3 — Stone Age Vertical Slice** *(Complete — v0.3.0)*
   - **Starter Spawn:** Central N-S band (`30%–70%`) across full W-E range with a 5-building cardinal starter cross (`MAIN`, `HOUSE`, `BARRACKS`, `WAREHOUSE`, `CISTERN`) at `(12, 12)` (`storage: 250`, `pop: 0/10`, `water: 10/25` water jars) and starter **`wood_tools`** technology (`STARTER_UNLOCKED_TECHS`).
   - **`MAIN` Age Controller (`Tier 1..5`) vs. Building `Level` (`1..3`):** `MAIN` Tier controls the village Age. Players may **downgrade `MAIN` Tier for free** to return to a prior Age; existing buildings keep their built Tier while newly built structures default to the current `MAIN` Tier (or any unlocked previous Tier selected in the `Build` menu). Higher-tier upgrades remain blocked until `MAIN` advances again. Upgrading `MAIN` always consumes normal materials and builder time.
   - **Stone Age Buildings (`MAIN`, `FIREPIT`, `HOUSE`, `WAREHOUSE`, `CISTERN`, `BARRACKS`, `KILN`, `FOUNDRY`):** Timed construction (`outbound travel MAIN→tile + buildTime + return travel tile→MAIN`, `1 tile = 500m` / `0.5 km`); `CISTERN` scales water jar reserves (`25+` jars across T1–T5), `WAREHOUSE` scales bulk storage (`250+` up to `300k` tier base), and `KILN`/`FOUNDRY` require `stone_tools`.
   - **Unified Storage, FEFO Survival, Fractional Spoilage & Starvation Debuffs:** Active buildings pool village bulk capacity (`M1`), villagers automatically consume `1 food + 1 water jar` per `popUsed`/day in **fastest-spoiling-first (`C1`/FEFO)** order, leftovers decay via per-type fractional spoilage carry (`S1`), salt comes from boiling water at `FIREPIT`, and ration deficits trigger 5 debuff stages (**Hunger I/II/III → Sickness → Death** with balanced cross-role casualty trimming → **Abandoned Village** at `0` max pop), recovering `+20%` eff and `+10%` maxPop/day when fed.
   - **Stone Age Units (`gatherer`, `hunter`, `builder`):** Speed-based (`km/h`) solo or mixed teams (`Traveling → Working → Returning`, slowest unit speed) with probabilistic tile-specific yields across Fields, Water (including `1 jar` water collection by Gatherers or Hunters & non-flux/coal/salt ore panning), and Forest.
   - **Offline vs. Sandbox UI Split:** Sticky Top Navbar (`react-router`) switches between **Offline (`/`)** (speed locked at `6x`) and **Sandbox (`/sandbox`)** (with `1×–3600×` speed selector plus **`+ Spawn Colony` & Territory Switcher**, **Unlock Map**, **Unlock Continent**, **`+1 Day`/`+1 Month`/`+1 Year`** time jumps, and **Add Resource** controls) and a **How to Play** modal above a sticky Village Header Bar (threshold-colored `Storage`/`Pop` `>90%` orange & `100%` red, `Food`/`Water` `<10%` orange & `0%` red, debuff stage badge, and modal triggers for **Stockpile**, **Unlocked Technologies**, and **Village Log**), full-size `672×672` **Territory ↔ Continent** map toggling (dynamic City/Watchtower yellow aura + tier-colored `City Wall` border), right-sidebar panels (**Production (`/day`)** → **Units** with white names, color-coded `Free / Total` counters, and idle `-1` dispense → **Active Timers** with real-time `Conclusion: HH:MM:SS` & **10%-window `Cancel` button**), left-click `BuildingModal` (`CostInline`, upgrade previews, real-time `HH:MM:SS` unit/recipe/build durations), and right-click Quick Action menus.
   - **Technology Tree & Copper Age Trigger:** Tools live in the **Technology Tree** (`/shared/config/technologies.js`, player-persistent across claimed villages) and distinguish passive vs. active research unlocks (`researchMode`): building `FIREPIT` unlocks researching **`stone_tools`** and **`basket_weaving`** (`[Research] -> [Craft]` `woven_basket` `+15` general storage bulk), `KILN` unlocks **`clay_vessels`** (`clay_vessel` `+10` water cap & `+20` preserved food at `0.7×` spoilage), and smelting **`1 copper_ingot`** triggers passive **`copper_age`** to unlock upgrading **`MAIN` to Tier 2** (`{ small_stones: 8, sticks: 8, straw: 6, pelts: 4, clay: 6 }`, `4.0h`).
4. **Stage 4 — Copper Age Vertical Slice** *(Complete — v0.4.0)*
   - **`SMITHY`, Specialized Tool Branches & Timed Recruitment:** Building `SMITHY` unlocks researching the 6 starter tool branches plus `stone_knife`/`stone_sickle`, upgraded to Copper (`+35%` efficiency). Units train over speed-scaled real-time timers (`trainingTimeHours`: `0.05h` Stone, `0.2–0.35h` Copper/Military, `0.4–0.6h` Naval) reserving `popUsed` immediately; `Gatherer`/`Builder` remain free while `Hunter` (`1 stick` -> `1 stick + 1 small_stone`) and advanced units consume materials/livestock; any task is cancellable inside its first `10%` duration (`canCancelTask`) with full refunds.
   - **Fractional Tier-Level Math (`calculateTierLevelValue`):** Tiered stats compute smoothly below the next tier's base value (`round(B_T + (B_{T+1} - B_T) * ((L - 1) / L_max))`), and buildings reset to Lv 1 when advancing Tiers (without disabling active buildings while upgrading).
   - **Prospecting, Depleting Deposits & Continuous Auto-Production:** `Prospector` surveys tiles into qualitative sample reports (`Nothing Found`..`Very Large Sample`); `Mine` extracts all present ores simultaneously scaled by layer density (`100k × density`), `Timber Camp` fells forest logs by `forestDensity`, `Clay Pit` (`10k` near water), `Quarry` (`50k`), and `Well` (scaled by `0.5 + 0.7 * territoryMoisture + 0.3 * tileMoisture`) produce continuously until storage fills or deposits reach `0`.
   - **Farming (`N/P/K`), Grain + Straw, Livestock Slaughter & Predators:** `Farmstead` (`seedReserve` vault guarding `grain` & edible Wild `roots`) caps adjacent `Crop Field` (`8×8` = `64` Spring-planted slots, `Grain` yielding both `grain` and `0.6× straw`, `N` Manure / `P` Bone Meal / `K` Wood Ash nutrients), `Animal Pen` (livestock capture + `Kill -1` slaughter), and `Orchard` (`9` Sapling slots). Forest operations risk `Wolf`/`Bear` encounters (`10%`/`4%`; Hunters and Barracks escorts slay predators cleanly for extra Meat, Bones & Pelts).
   - **Degradation, City Walls, Destruction & Abandonment:** Buildings start with a `3`-day grace buffer before decaying `2%/day` (`4%/day` in Winter, reduced up to `80%` inside active `City Wall` bounds or `Watchtower` `3×3` auras without stacking); players repair individually or via `Repair All`, safely demolish non-Main buildings, or relocate via **Start New Village** when average condition `< 20%`.
   - **`Market`, `Expedition Outpost`, Grouped Crafting & Continent Expeditions:** `Market` crafts `Caravan` (`1 donkey + 1 pop`, `150` bulk); `Expedition Outpost` trains `Scout` (`1 horse + 1 pop`); multi-recipe outputs share 1 `Craft` button (`via Ore` / `via Nuggets`), Continent expeditions scale by `distance × 25` Territory tiles, and smelting **`1 bronze_ingot`** triggers **`bronze_age`** (`Main` Tier 3).
5. **Stage 5 — Bronze Age Vertical Slice** *(Complete — v0.5.0)*
   - **Evolving Tiers & Military/Trade Expansion (`Workshop`, `Barracks`, `Watchtower`, `Port`):** `Workshop` (`Planks`, `Leather`, `Rope`, `Leather Armor`, `Saddle`); `Firepit` evolves into `Hearth & Drying Rack` (T2) and `Smokehouse & Kitchen` (T3); `Kiln` evolves into `Bloomery Furnace` (T3) to smelt `iron_ingot`; `Smithy` evolves into `Bronze Forge` (T3); `Barracks` trains `Spearman`, `Swordsman`, `Archer` & `Cavalry` with Bronze refits; `Watchtower` unlocks at Bronze (`T3`, `3` pop) with a yellow `3×3` protection aura; `Port` (`near_water`) fishes and builds `Fishing Boat` & `Transport Ship`; `Market` separates **`1:1 Local Barter`** and **`Regional Caravan Trade`**.
6. **Stage 6 — Iron Age Vertical Slice** *(Complete — v0.6.0)*
   - **Building Lineage Evolution & 50 Continent Ruins:** `House` (`Tent`→`Brick House`), `Warehouse` (`Storage Pit`→`Brick Warehouse`), `Firepit` (`T1–T4`), `Kiln` (`T1–T4 Blast Furnace`), `Smithy` (`T2–T4 Iron Blacksmith`), and `Watchtower` (`T3–T5`) use per-tier names, max levels, and costs; `50` deterministic Ruins yield treasure loot and unique Blueprints (`Crossbow`, `Windmill`, `Watermill`).
   - **Automation, Colonization & Conquest:** `Windmill` (`50%–150%` elevation scaling) & `Watermill` (`100%` steady) auto-craft up to `1–3` unlocked recipes per building level; `Kiln` T4 smelts `steel_ingot` (`Coal`/`Charcoal`) to unlock `steel_age`; settlements can colonize empty tiles (starts at Copper Age with all techs + starter buffer) or conquer Bandit-held Abandoned Villages (`1 Knight` consumed + squad power; conquered Capitals retain Tier 5 while manual `T5` upgrades remain capped at 1).
7. **Stage 7 — Steel Age Vertical Slice** *(Complete — v0.7.0)*
   - **Tier 5 Buildings & Steel Tools/Combat:** Unlocks Tier 5 evolutions (`maxTier: 5`) for `Firepit`, `Kiln` (`Crucible Furnace`), `Smithy` (`Steel Master Arsenal`), `Storage`, `Market`, `Windmill`, `Watermill`, and `Wall`, plus `9` Steel tool upgrades (`steel_axe`..`steel_saw`) and Steel weapon/armor/tier-5 combat unit refits (plus refit-bound `+Atk`/`+Def` combat gear bonuses).
   - **Mythic Steels (`Black`, `Red`, `Blue`) & 3-Depth Obelisk:** Repeatable expeditions to **The Obelisk** (`Outer Ring` 150, `Inner Sanctum` 300, `Obelisk Core` 500) wipe out underpowered forces (`Attack < Guardian Power`) or yield rare treasure + 1-time Obelisk Blueprints (`blueprint_black_steel`, `blueprint_red_steel`, `blueprint_blue_steel`) unlocking Nickel/Gold/Silver/Gem Mythic Steel smelting, `Smithy` tool infusions, and `Barracks` division infusions.
   - **Inter-Settlement Support, Resource Convoys & HUD/Sandbox Calibration:** *Tribal Wars*-style 1-way Support Garrisons (tracked under Origin pop/rations; recalled from Origin or sent back from Target), 2-way bulk Resource Convoys, persistent tile deposit reserves (`Rem. Wood/Stone/Clay/Ores` Dev layers), Sandbox `Test Mode` (free/instant builds, upgrades, crafts, research, training, and repairs), top-bar average building condition/degradation indicator, sent group unit composition in Active Timers, relative age-scaled new building spawn tiers, and expedition `Add All`/`Remove All` squad controls.
8. **Stage 8 — Economy, Costs, Times & Content Calibration (`/shared` & `/client`)** *(Complete — v0.8.0)*
   - **Master Balance Registry & Starter Cross:** Centralized [`shared/config/gameBalance.js`](file:///mnt/storage/Projects/Dev/Web/Obelisk/shared/config/gameBalance.js) (`SAVE_STORAGE_VERSION = 'v2'`), `5`-building cardinal starter cross (`Main`, `House`, `Barracks`, `Warehouse`, `Cistern`), and symmetric radial tile masks (`1 / 5 / 9 / 13 / 21 / 49`).
   - **Decoupled Steel Age vs. Capital Promotion & Previous-Tier Construction:** Smelting `steel_ingot` unlocks **`MAIN` Tier 5** (`Steel Age`), while **Capital Promotion** (`49`-tile `7×7` zone, `+15%` speed, permanent, max 1 manual) is a separate project unlocked at Steel Age. Players may build any previously unlocked building Tier (`def.tier .. mainTier`, defaulting to `mainTier`) via the Build sub-menu Tier selector—preventing processed-material soft-locks (`Workshop T2` vs `T3` planks, `Kiln T1`, `Foundry T1`).
   - **Pooled AoE Extraction, Contextual AoE Overlay & Timber Camp Forest Finds:** `Timber Camp`, `Mine`, `Quarry`, and `Clay Pit` (`20k` cap) pool deposits across expanding AoE footprints (`1 → 5 → 9 → 13` tiles across T2–T5), while `Watchtower` projects `9 → 13 → 21` tiles across T3–T5; `TerritoryCanvas` renders contextual AoE footprints on hover, selection, and Build hover preview. Active non-depleted `Timber Camp`s also roll deterministic daily forest discoveries (`TIMBER_FOREST_DISCOVERY_BALANCE`: biome saplings, `queen_bee`, wild livestock into free Pen/Stables housing, and zero-casualty Wolf/Bear `meat`/`pelts`/`bones`).
   - **Expanded Farming, Multi-Line Crafting, Water Barrels, Climate & Endgame Rebalance:**
     - **Parallel Craft Lines (`CRAFT_LINES_BY_TIER`):** Crafting buildings (`Firepit/Kitchen`, `Kiln`, `Foundry`, `Workshop`) run `1` craft at a time through Bronze (`T1–T3`), `2` parallel lines at Iron (`T4`), and `3` parallel lines at Steel (`T5`) from one shared FIFO queue (training remains `1` sequential line).
     - **Late-Game Capacity & Food Balance (Option 6A):** `6× House T5 Lv5` (`11,880` pop), `4× Warehouse + 2× Granary` (`~1.32M` total storage), `4× Cistern + 3× Well` (`~136k` water jars cap; `~20.8k–38.6k/day` well output across arid→wet), `smithy` capped at `1`, `Farmstead` placement zone scaled (`5 → 9 → 13 → 21` tiles across T2–T5) with `8× Crop Fields` (`512` max slots), `3× Orchards` (`81` max slots, `Clear Field` / `Clear Orchard`, Orchard timer reset on replant), `Apiary`, `Stables` breeding, and true **parallel `1..5` slot** `Windmill`/`Watermill` auto-crafting.
     - **`Water Barrel` & Regional Trade (Option W1):** `Workshop` (`T2+`) fills `Water Barrels` (`2 Planks + 100 Water Jars`); barrels and live livestock (`Horse`, `Donkey`, `Goat`, `Sheep`, `Chicken` + `Queen Bee`) trade at player-defined prices in **Regional Caravan Trade** (with Pen/Stables checks; `1:1 Local Barter` stays resources-only), unpack in `Cistern`/`Stockpile`, and auto-unpack in water emergencies.
     - **Obelisk Raid Rebalance (`OBELISK_DEPTHS`) & Sandbox Tools:** Obelisk depths require **`10,000 / 35,000 / 80,000`** power (`4× / 10× / 20×` loot), Abandoned conquest bandit power scales **`40 / 120 / 350 / 1,000 / 3,000`**, seasonal **Climate Events** (`~2%/season`) can be triggered on demand in Sandbox alongside **Revive Village**, and `TileActionMenu` uses a compact navigable Preview-3 layout with dynamic viewport auto-flip/clamping.
     - **3/4 Hybrid Sprite Sheets, 4-Stage Resource Depletion & Continent Neutral Villages:** Generated 5 deterministic zero-dependency PNG sprite atlases under `client/public/sprites/` using Design B Option 3 silhouettes (`48×48` `buildings.png`: `121` building tiers + `9` states including explicit empty `Crop Field` & `Orchard` sprites; `48×48` `terrain.png`: `53` sprites covering `9` biomes, `3` waters, treeless woodland floor variants, 4-stage Forest canopies [`Full/Med/Low/Depleted` trees→stumps/roots], worked-only 4-stage `Quarry`/`Mine`/`Clay Pit` tiles, fog, `9` POIs including `neutral`/`ally`/`enemy` villages, and `wall_edge_t2..t5` edges; `32×32` `units.png`: `15` units; `16×16` `overlays.png`: stackable Territory/Continent mission badges including `status_depleted`, `7` Climate Events & `73` Tech icons) plus smooth supersampled Design C icons (`32×32` `items.png`: `106` visually distinct icons for all `105` resources + `Water Jar`), integrated with non-passive wheel zoom, a fixed-height icon+name Build cost footer, Obelisk/Ruin spawn & colonization guards, Fog-safe `ContinentExpeditionModal` checks, and Continent discovery/rendering of other saved settlements as Neutral villages.
9. **Stage 9 — Backend Persistence, Multiplayer & PvP War** *(Planned)*
   - Express/MongoDB sparse delta API, Socket.io live sync, BullMQ scheduled events, and multiplayer settlement conquest.

---

## 6. Domain Specifications & Player Guide
- [how_to_play.md](./docs/how_to_play.md)
- [architecture_spec.md](./docs/architecture_spec.md)
- [world_spec.md](./docs/world_spec.md)
- [building_spec.md](./docs/building_spec.md)
- [resource_spec.md](./docs/resource_spec.md)
