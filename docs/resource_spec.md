# Resource, Unit & Economy Specification (Age-by-Age Vertical Slice)

## 1. Data-Driven Factories (`createResource` & `createUnit`)
All resources live in `/shared/config/resources.js` via `createResource()`, and all units live in `/shared/config/units.js` via `createUnit()`. Settlement inventories store `{ resourceId -> quantity }` maps so new era content never requires database migrations.

---

## 2. Stage 3 — Stone Age Resources, Water Jars & Yields

### Starting Stockpile (`MAIN` Building)
- **General Storage (`60/250`):** `10 sticks` (`20` space), `10 pelts` (`20` space), `5 small_stones` (`10` space), `5 berries` (`10` space) — each `small` (`sizeClass: 2`).
- **Food (`5` stored):** Derived from edible inventory (`5 berries × 1 = 5` rations) plus fractional ration carry; consumed automatically in **FEFO** order.
- **Water (`10/25` Water Jars at starter Cistern):** Each `1` Water unit is **`1 Water Jar`** (`1` hauler collects `10` Water Jars on a water tile; `Water Barrel` packs `100` Water Jars).
- **Starter Tech:** `wood_tools` (technology tree node, not stored as a physical inventory item).
- **Population (`0/10`):** `10` available population capacity, `0` units trained at spawn.

### Gathering (`gatherer` & `hunter` Teams — Timed, Slowest Speed & Return Reveal)
Teams (`1+` Gatherers and/or Hunters) march at the **slowest unit's speed** (`km/h`; `1 territory sub-tile = 500m` / `0.5 km`). Total action lifecycle = **`Traveling (MAIN → tile) → Working (action) → Returning (tile → MAIN)`**. Quick dispatch rows send solo specialty squads in one click, while the **`Team`** submenu mixes Gatherers, Hunters, and assigned water haulers (`10` Water Jars each) on a single trip at the slowest unit's speed. Newly discovered `3×3` terrain is revealed once the team (or Builder) returns to `MAIN`:

| Territory Tile Type | Action | Possible Yields |
| :--- | :--- | :--- |
| **Fields (Open Land)** | `Gather` | `small_stones`, `roots` (Wild Roots), `straw` |
| **Water (Lake / River / Spring)** | `Gather` (Panning) | `clay`, `ore_nuggets` from **any ore except `flux` and `coal`** (`copper`, `iron`, `tin`, `nickel`, `silver`, `gold`, `gems`) |
| **Water (Lake / River / Spring)** | `Collect Water` (`Gatherer` + `Hunter`) | **`10` Water Jars** per unit into water storage |
| **Forest** | `Gather` | `berries`, `sticks` |

### Hunting (`hunter` Unit — Timed & Probabilistic)
Round-trip timed action (`outbound + hunt + return`) with probabilistic yields:

| Territory Tile Type | Possible Yields |
| :--- | :--- |
| **Fields (Open Land)** | `grain` |
| **Forest** | `meat`, `pelt` |
| **Water (Lake / River / Spring)** | `fish` |

### Stone Age Crafted Items & Age Evolution Trigger
- **Cooked, Dried/Cured Food & Fertilizers/Containers:**
  - **`FIREPIT`:** Raw `meat` → `cooked_meat`, raw `fish` → `cooked_fish`, **`boil_salt`** (`2 sticks + 10 Water Jars` → `2 salt`, `1.0h`), **`burn_wood_ash`** (`2 sticks` → `1 wood_ash` `[K]`), **`bake_bread`** / **`bake_honey_bread`** (at T3+ Kitchen).
  - **`WORKSHOP`:** **`saw_planks`**, **`crush_bone_meal`** (`1 bone` → `2 bone_meal` `[P]`), **`craft_leather`**, **`braid_rope`**, and **`fill_water_barrel`** (`2 planks + 100 Water Jars` → `1 water_barrel`, `0.4h`).
  - **`KILN`:** Charcoal (`+wood_ash`), Bricks, Lime Mortar (`4 Water Jars`), Boiling Tar, Glass (`Foundry` handles metal smelting).
- **Salt Acquisition (`Salt-A`):** Boiled from water at a Stone Age **`FIREPIT`** and mined later in the Copper Age from `limestone` and `shale` ore veins (never dropped from river panning).
- **Timed Unit Recruitment, Costs & Dismissal:** Unit recruitment is queued in real time (`trainingTimeHours`: `0.05h` for `Gatherer`/`Hunter`/`Builder`, `0.2–0.35h` for Copper/Barracks troops, `0.4–0.6h` for Bronze naval vessels), reserving `popUsed` immediately until completion and cancellable inside the first `10%` of task duration. `Gatherer` & `Builder` are free (`{}`); `Hunter` costs `1 stick` (`1 stick + 1 small_stone` once `stone_tools` unlocks); `Prospector`, `Scout`, `Caravan`, Barracks troops, and Port ships consume configured material/livestock costs. Idle units can be dismissed anytime via `dismissUnit` (`Dispense -1` / `-1`).
- **Crop Field Harvest & Secondary Straw:** Harvesting mature `Grain` (`CROPS.grain`) drops `grain` plus `0.6×` (`Math.max(1, Math.round(qty * 0.6))`) `straw`.
- **Forest Predator Encounters:** Forest operations roll `Wolf` (`10%`) or `Bear` (`4%`) encounters — unescorted Gatherers risk 1 death, while Hunters and Barracks escorts (`Spearman`, `Swordsman`, `Archer`, `Cavalry`) slay predators for bonus `meat`, `bones`, and `pelts`.
- **Fuel:** `sticks` and `charcoal` (crafted at the **`KILN`** or **`FORGE`**).
- **Copper & Bronze Age Progression:** Smelting `copper_ingot` passively unlocks **`copper_age`** (`MAIN` Tier 2); smelting `bronze_ingot` at `KILN` or `FORGE` passively unlocks **`bronze_age`** (`MAIN` Tier 3); smelting `iron_ingot` at `BLOOMERY` passively unlocks **`iron_age`** (`MAIN` Tier 4).

### 2.4 Technology Tree (`/shared/config/technologies.js`)
Tools are **permanent, player-persistent technologies** rather than physical storage items (`researchMode`: `'starter' | 'passive' | 'research'`), auto-applying `getBestUnlockedTool` and moving completed researches out of active research lists:

| Tech Node | Tier / Mode | Trigger to Unlock Branch | Research Cost & Time | Modifiers & Unlocks |
| :--- | :--- | :--- | :--- | :--- |
| **`wood_tools`** | T1 Starter | Unlocked at spawn (`starter`) | Free (starter tech) | `1.0×` work speed, `0` loot bonus |
| **`stone_tools`** | T2 Research | Build **`1 FIREPIT`** | At `FIREPIT`: `{ small_stones: 3, sticks: 2 }`, `1.0h` | **`+20%`** work speed, **`+1`** max loot, **`-50%`** empty weight, unlocks **`KILN`** |
| **`basket_weaving`** | T1 Research | Build **`1 FIREPIT`** | At `FIREPIT` / `WORKSHOP` / `SMOKEHOUSE` | `[Research] -> [Craft]` `woven_basket` (`+15` general storage bulk each) |
| **`clay_vessels`** | T2 Research | Build **`1 KILN`** | At `KILN` / `FORGE` | `[Research] -> [Craft]` `clay_vessel` (`+10` water cap & `+20` preserved food cap) |
| **`copper_age`** | T2 Passive | Craft **`1 copper_ingot`** at `KILN` | Automatic passive unlock | Upgrades `MAIN` to Tier 2 + unlocks **`SMITHY`** |
| **`stone_axe`..`stone_hammer`**, **`stone_knife`**, **`stone_sickle`** | T2 Research | Build **`SMITHY`** | At `SMITHY` / `FORGE` (`bones` + `sticks`/`small_stones`) | Unlocks Copper Age extraction, `N/P/K` farming, wells, granaries, walls, markets, outposts |
| **`copper_*`**, **`wood_bow`**, **`copper_sword`**, **`wood_shield`** | T2 Research | Prerequisite starter tool | `{ copper_ingot, sticks, ... }` at `SMITHY` / `FORGE` | **`+35%`** work speed, `Workshop` (`copper_saw`), `Smokehouse` (`copper_knife`), `Barracks` troops |
| **`bronze_age`** | T3 Passive | Smelt **`1 bronze_ingot`** at `KILN` / `FORGE` | Automatic passive unlock | Upgrades `MAIN` to Bronze Age (`Tier 3`) + unlocks **`FORGE`** (`copper_hammer`) |
| **`bronze_*`**, **`composite_bow`**, **`bronze_sword`**, **`bronze_shield`**, **`bronze_armor`** | T3 Research | Upgrade `SMITHY` to T3 (`Bronze Forge`) | At `SMITHY` T3 (`bronze_ingot`, `planks`, `leather`) | Unlocks `Port` (`bronze_saw`), `Watchtower` (`bronze_spear`), Barracks Bronze refits |
| **`leather_working`**, **`leather_armor`**, **`saddle`** | T2 Research | Build **`WORKSHOP`** | At `WORKSHOP` | `[Research] -> [Craft]` `leather`; unlocks `Cavalry` (`saddle`) & unit armors |
| **`iron_age`** | T4 Passive | Smelt **`1 iron_ingot`** at `KILN` T3 (`Bloomery`) | Automatic passive unlock | Unlocks Iron Age (`MAIN` Tier 4) |
| **`iron_*`**, **`longbow`**, **`crossbow`** *(Blueprint)*, **`iron_sword`**, **`iron_shield`**, **`iron_armor`** | T4 Research | Upgrade `SMITHY` to T4 (`Iron Blacksmith`) | At `SMITHY` T4 (`iron_ingot`, `planks`, `leather`, `rope`) | Unlocks `Knight`, `Heavy Wagon`, `Merchant Ship`, Iron refits, `Windmill`/`Watermill` (`iron_saw` + Blueprint) |
| **`steel_age`** | T5 Passive | Smelt **`1 steel_ingot`** at `KILN` T4 (`Blast Furnace`) | Automatic passive unlock | Unlocks Steel Age (`MAIN` Tier 5); separately unlocks optional **Promote to Capital** |
| **`steel_*`**, **`steel_sword`**, **`steel_shield`**, **`steel_armor`** | T5 Research | Upgrade `SMITHY` to T5 (`Steel Master Arsenal`) | At `SMITHY` T5 (`steel_ingot`, `planks`, `leather`, `rope`) | Upgrades all `9` tools to Steel and refits `Spearman`/`Swordsman`/`Cavalry`/`Knight` to Tier 5 Steel |
| **`black_steel_alloy`**, **`red_steel_alloy`**, **`blue_steel_alloy`** | T5 Mythic | Discover Obelisk Blueprint (`Outer Ring`, `Inner Sanctum`, or `Obelisk Core`) | Decrypt at `ACADEMY` T5 (`glass`, `beeswax`, `steel_ingot`) | Unlocks Mythic Steel smelting at `KILN` T5, `Smithy` active tool infusion, and `Barracks` T5 division infusions |

### 2.1 Endgame Wild-Resource Automation & Regional Livestock Trade
- **Timber Camp Daily Forest Discoveries (`TIMBER_FOREST_DISCOVERY_BALANCE`):** Active `Timber Camp`s with remaining AoE forest roll a deterministic daily find chance (`15% / 22% / 30% / 40%` across `T2..T5`) with category weights **`predator: 40`**, **`animal: 36`**, **`sapling: 12`**, **`queen_bee: 12`** (Forest Gather `biome_sapling` weight reduced to **`1`**) for biome-matched orchard saplings, `queen_bee` (once `copper_age` is unlocked), wild livestock (`chicken`, `goat`, `sheep`, `donkey`, `horse`) when Pen/Stables capacity is available, and zero-casualty Wolf/Bear drops (`meat`, `pelts`, `bones`).
- **Regional Market Livestock & Water Barrel Trading:** `Market` **Regional Caravan Trade** allows player-priced offers of live animals (`horse`, `donkey`, `goat`, `sheep`, `chicken` stored in `state.animals`), `queen_bee` (stored in `state.inventory`), and `water_barrel` (`100` Water Jars each, `sizeClass: 4`), enforcing Pen/Stables capacity on livestock offers/deliveries. **Local Barter (`1:1`)** strictly excludes all `livestock` items and `water_barrel`.

---

## 3. Survival, Spoilage, Split Storage & Bulk Mechanics
- **Strict Split Storage (`Option S1`):** `GRANARY` holds strictly **`category === 'food'`** items (raw + cooked; excludes `salt`, `water_barrel`, materials) using per-tier spoilage multipliers (`T2: 0.55` `-45%`, `T3: 0.45` `-55%`, `T4: 0.35` `-65%`, `T5: 0.25` `-75%`), filled **best-tier first** with fastest-spoiling food. `WAREHOUSE` holds all non-food resources plus unpreserved overflow food (`1.0×` spoilage). Non-food items never spill into Granary space.
- **Warehouse-First Auto-Feeding (`C1` / FEFO) & Daily Consumption (`popUsed`):** Consumes **`1 food` and `1 water jar` per `popUsed`** per in-game day (`1 day = 4h` real time; `28 days = 1 lunar month`; `3 months = 1 season`; `4 seasons = 1 year`). Both Villagers and Rats consume **Warehouse overflow food first**, then weakest-tier Granary, then best-tier Granary (highest `spoilRatePerDay` first within each tier), preserving excess rations in `foodCarry` and unpacking emergency `water_barrel` items if `water` runs short. Unused housing capacity consumes nothing (`0/10` consumes `0`).
- **Per-Type Fractional Spoilage (`S1`):** Each food type defines `spoilRatePerDay`; partial losses accumulate lazily in `spoilageCarry` across days so small stacks do not vanish immediately on day 1.
- **5-Stage Starvation/Dehydration Debuff & Recovery:** Missing food or water triggers sequential daily penalties (**Day 1 Hunger I** `-10%`, **Day 2 Hunger II** `-30%`, **Day 3 Hunger III** `-50%`, **Day 4 Sickness** `-80%` work/travel speed, lower gather/hunt success & yield, **Day 5+ Death** `-80%` + `-10% maxPop/day`), collapsing into an **Abandoned Village** if effective max population reaches `0`. Fed/hydrated days recover **`+20%` efficiency/day** and **`+10%` max population/day**.
- **Day / Night Cycle:** Tracked continuously within each 4-hour in-game day (visual/clock only in Stone Age; no gameplay penalty yet).
- **Linear `sizeClass` (1–5) Bulkiness:** Linearly scales warehouse capacity and caravan/expedition carry limits (`1` = 1 unit, `2` = 2 units, ..., `5` = 5 units):
  - `1` (**Tiny**): Salt, eggs, gems, coins, ancient relics.
  - `2` (**Small**): Sticks, straw, pelts, small stones, wild roots, ingots, ore nuggets, berries, rations.
  - `3` (**Medium**): Logs, raw ores, clay.
  - `4` (**Big**): Cut stone blocks, timber beams, barrels.
  - `5` (**Large**): Heavy machinery parts, monolith blocks.
- **Future Ages (Copper → Bronze → Iron → Steel):** Add `geologyTags` underground mining, `Tribal Wars`-style marketplace caravans, and Obelisk expedition supplies.

---

## Stage 9 Economy, Food, Rats & Flux Updates
- **Strict Daily Survival Order:** `Crop/Greenhouse/Orchard/Apiary/Livestock auto-deposit → Villager FEFO consumption → Rat growth & consumption → Overnight Spoilage on remainder`.
- **Rats Infestation:** When overall average active building condition drops below **`70%`**, rats multiply (`2.5` per deficit point, capped at **`5,000` rats**) and consume **`1 food / 10 rats/day`** (up to `500 food/day`) via FEFO. Keeping average condition `>= 70%` decays rats back to `0`.
- **Continuous Diurnal Farming, Cotton & Cloth:** Crop Fields, Greenhouses, Orchards, and Apiaries deposit output **continuously** via fractional `productionCarry`, evaluating climate pauses against `O(1)` **Day/Night diurnal temperature windows** (`splitDaylightAndNightMs`, running at **`50%`** when only Day or Night is in range; paused plots keep their planted crop sprite and show the `status_paused` badge). Adds **`cotton`** (`11` total crops; warm-climate `10°C–38°C`, nutrient `K`) and **`cloth`** (`Workshop T2+`: **`1 Wool → 1 Cloth`** or **`10 Cotton → 1 Cloth`**, grouped under `primaryOutputId: 'cloth'`), used for ships, wagons, windmills, saddles, and Steel Armor. **`Harvest Field / Greenhouse / Orchard`** collects `1:1` crop or fruit and empties the plot (preserving `N/P/K`).
- **Independent Weapon, Shield & Armor Gear Slots (`shared/utils/unitGearMath.js`, Option A + A2):** Combat units (`spearman`, `swordsman`, `archer`, `cavalry`, `knight`) use independent `weapon`, `shield`, and `armor` tracks (`Attack = Base + Weapon`, `Defense = Base + Armor [+ Shield]`, with Weapons giving `0` Defense and Shields/Armor giving `0` Attack). Each gear slot costs **`1` primary tier material + secondary material** (e.g., Spears/Swords `{ ingot: 1, sticks/planks: 1 }`, Shields `{ ingot: 1, planks: 1 }`, `leather_armor: { leather: 1 }`, `bronze/iron_armor: { ingot: 1, leather: 1 }`, `steel_armor: { steel_ingot: 1, leather: 1, cloth: 1 }`). **`leather_armor` → `steel_armor`** applies to **all** combat units once researched. New recruits (`count === 0`) automatically use the best unlocked gear; standing troops (`count > 0`) retain their equipped `unitGear` until upgraded via **Barracks Refit** (charging only upgraded slot(s) × `count`). `UnitCard` hover tooltips read live `getUnitCombatStats` and equipped gear names.
- **Unit Carry Capacity, Woven Baskets (`baskets`) & Option 1A Fill-to-Bag:** Workers and combat units carry bulk (`gatherer: 16`, `hunter: 14`, `spearman: 18`, `swordsman: 20`, `archer: 14`, `cavalry: 35`, `knight: 40`; `builder`/`prospector`/`scout` = `0`). Researching **`Woven Baskets` (`baskets`)** at the `Firepit` (`4 Straw + 3 Sticks`) doubles `Gatherer` (**`32`**) and `Hunter` (**`28`**) carry capacity and unlocks **`Caravans`**. Territory `Send Team` rolls up to `ceil(carry / 3)` attempts per unit (**Option 1A Fill-to-Bag**), stopping once bags are full. Carry stacks additively with `Caravan`/`Wagon` on **Expeditions** (`100 Spearman + 10 Caravan = 3,300 bulk`).
- **Rich Meals (High Nutrition / Fast Spoilage):** Added `hunters_stew` (`12` food), `meat_pie` (`20`), `seafood_platter` (`32`), and `royal_banquet` (`50`), lasting ~2–3 days with high spoilage (`35%–45%/day`).
- **Reduced Finite Deposit Caps:** `ore: 12,000`, `stone: 8,000`, `clay: 5,000`, `forest: 5,000` (1:1 deduction across all output streams including `small_stones` from Mines).
- **Increased Flux Sinks:** `mix_mortar` (`2 flux -> 3 mortar`), Glass (`+2 flux`), Bronze (`+2 flux`), Iron (`2 flux`), Steel (`3 flux`), and Mythic alloys (`+5 flux`). Stone Age `smelt_copper_ingot` stays flux-free.
- **Combat Unit Labor & Teams:** `Spearman`, `Swordsman`, `Archer`, `Cavalry`, and `Knight` can gather, hunt, collect water (`1×`), and join Teams.
- **Market Rules (Offline vs. Sandbox):** Local Barter uses `sizeClass` bulk ratios and is **Sandbox-only** (removed from Offline `/`). Regional Caravan Trade supports player-scoped offers (`@username`), distance/ETA preview, `My Active Offers & Caravans` (`Cancel`), and `World Offers`.

---

## Stage 10 Phase 1 Crafting & Storage Updates
- **Flexible Auto-Select Recipes (`Option R1`):** Canonical recipes resolve inputs automatically via priority slots with partial-stack mixing: Smelting/Kiln fuel `Coal → Charcoal → Wood Logs → Sticks` (raw wood/sticks restricted to Tier `<=` Bronze; Iron/Glass/Steel/Mythic Steel accept `Coal`/`Charcoal` only), Cooking fuel `Sticks → Wood Logs → Charcoal → Coal`, Metals `Ore → Nugget` (+ `Ingot` for Bronze copper), 4-grain flour/cooking slots (`grain / rye / rice / millet`), and conditional `wood_ash` byproduct on wood-fueled batches.

---

## Stage 10 Phase 2 Updates (Raid Looting, Excess Returns & Manual Deposit Deductions)
- **Split-Storage Raid Looting (`Option S1`):** Successful attacks loot from targeted `Warehouse`, `Granary`, or `Main` capacity shares first (`calculateBuildingStorageShare`) before spilling into remaining defender inventory, bounded by surviving attacker carry capacity.
- **Resource Convoy Storage-Cap Overflow:** Deliveries via `send_resources` enforce split `Warehouse`/`Granary` capacity (`addItemsToSplitStorage`). Overflow cargo that does not fit is recorded as `returnedExcess` and automatically refunded to the sender when the convoy returns home.
- **Manual Gatherer / Team Deposit Deductions:** Territory `Gather` / `Team` harvests (`resolveTeamActionYield`) cap yields against live `tileDetail` reserves and deduct `forest`, `stone`, `clay`, and `ores` directly from `tileDetails`. Drained forest tiles (`forestLeft === 0`) are treated as `'fields'` and displayed as `Cleared forest (depleted)` in `TileInspector`. Mines continue extracting `small_stones` while `stoneLeft > 0`.
- **Climate & Travel Modifiers:** Manual team actions apply `climateYieldMult`, and all expedition planners (`Colonize`, `Conquer Abandoned`, `Obelisk`, `Support`, `Send Resources`) forward `travelSpeedMult`.
