# Building System Specification (Age-by-Age Vertical Slice)

## 1. Universal Building Factory (`createBuilding`)
All buildings are defined in `/shared/config/buildings.js` via `createBuilding()` with normalized defaults:
- `id`, `name`, `age` (`'stone' | 'copper' | 'bronze' | 'iron' | 'steel'`)
- `maxLevel`, `buildTime` (duration in seconds/minutes), `buildersRequired` (min `1` available `builder` in Stone Age; scales in future ages), `workersRequired` (population used to operate the building)
- `cost` (`{ [resourceId]: amount }`)
- `storageBonusPerLevel`, `preservedStorageBonusPerLevel`, `spoilageMultiplier`, `waterCapacity`, `popBonusPerLevel`
- `recipes` (crafting/smelting IDs runnable inside the building)

MongoDB stores only dynamic building instances per settlement:
```js
// Conceptual instance stored in DB
{
  buildingId: 'main',
  gridX: 12,
  gridY: 12,
  level: 1,
  condition: 100,       // 0–100% durability
  buildEndsAt: null,    // Timestamp while under construction
  lastUpdated: Date
}
```

---

## 2. Stage 3 — Stone Age Buildings (Tier 1 Base, `MAIN` Tier Controls Age)

| Building | Role & Starting State | Levels | Requirements, Workers & Cost |
| :--- | :--- | :--- | :--- |
| **`MAIN`** | Pre-placed village center at `(12, 12)` (`tier: 1`, `level: 1`). Village Age controller, Repair All, City Wall builder, and Steel-Age Capital promotion seat (grants no pop, storage, water, or training directly). | `1` (maxLv 1) | Pre-built; evolves by Tier only (`2` Copper, `3` Bronze, `4` Iron, `5` Steel) |
| **`FIREPIT`** | Evolving kitchen lineage (`T1 Firepit` → `T2 Hearth & Drying Rack` → `T3 Smokehouse & Kitchen` → `T4 Iron Bakery & Kitchen` → `T5 Steel Culinary Kitchen`). Cooks, boils salt, cures/smokes rations, mills flour, and bakes Bread / Honey Bread (`1 / 2 / 3` craft lines at T1–3 / T4 / T5). | `1` (T1), `1..3` (T2+) | `workersRequired: 1`, `buildersRequired: 1`, Cost: `{ sticks: 4, small_stones: 3 }` (`1.5h`) |
| **`HOUSE`** | Evolving housing (`T1 Tent` → `T2 Mud Hut` → `T3 Wood House` → `T4 Stone House` → `T5 Brick House`) scaling Max Pop (`10/40/150/450/1100` tier bases; `6× T5 Lv5 = 11,880` pop). | `1..5` | `workersRequired: 0`, `buildersRequired: 1`, Cost: `{ sticks: 6, pelts: 4, straw: 4, reeds: 2 }` (`1.0h`) |
| **`WAREHOUSE`** | Evolving warehouse (`T1 Underground Pit` → `T2 Mud Warehouse` → `T3 Timber Warehouse` → `T4 Stone Warehouse` → `T5 Brick Warehouse`) scaling bulk capacity (`250/1.2k/10k/40k/150k` tier bases; `4× T5 Lv4 = 1.05M`). | `1..4` | `requiredTechs: []`; `workersRequired: 0`, Cost: `{ sticks: 8, small_stones: 4, straw: 6, pelts: 2 }` (`1.5h`) |
| **`KILN`** | Evolving furnace lineage (`T1 Clay Kiln` → `T2 Brick Kiln` → `T3 Bloomery Furnace` → `T4 Blast Furnace` → `T5 Crucible Furnace`). Fires Bricks, Glass, Mortar, Tar (`1 / 2 / 3` craft lines at T1–3 / T4 / T5). | `1..3` | Requires `stone_tools`; `workersRequired: 1`, `buildersRequired: 1`, Cost: `{ small_stones: 5, clay: 8, straw: 4, sticks: 4 }` (`3.0h`) |
| **`FOUNDRY`** | Dedicated metal smelting furnace (`T1–T5`) for ore/nugget ingots (`copper`, `bronze`, `iron`, `steel`, Mythic Steels; `1 / 2 / 3` craft lines at T1–3 / T4 / T5). | `1..3` | Requires `stone_tools`; `workersRequired: 0` at T1 (scales with tier) |
| **`CISTERN`** | Dedicated Village Water Reservoir (`T1–T5`) scaling water storage (`25/150/800/4k/16k` tier bases; `4× T5 Lv3 ≈ 106.7k` Jars) and unpacking `Water Barrels`. | `1..3` | `requiredTechs: []`; `workersRequired: 0` |
| **`SMITHY`** | Single evolving smithy (`maxCount: 1`: `T2 Copper Smithy` → `T3 Bronze Forge` → `T4 Iron Blacksmith` → `T5 Steel Master Arsenal`) researching Stone → Steel tools, bows, shields, armor & Mythic infusions (`T5`). | `1` (maxLv 1) | Tier 2 (`Main` T2); `workersRequired: 1`, Cost: `{ sticks: 10, small_stones: 8, clay: 6, copper_ingot: 1 }` (`2.5h`) |
| **`TIMBER_CAMP`** | Continuously extracts `wood_logs`, `sticks`, `tree_bark`, and `resin` across forest AoE (`1/5/9/13` tiles for T2–T5; `25k` deposit × density) until `0`, plus deterministic daily forest discoveries (biome saplings, `queen_bee`, wild livestock, and zero-casualty Wolf/Bear drops). | `1..3` | Requires `stone_axe`, `forest_only`; `workersRequired: 1` |
| **`MINE`** | Continuously extracts all hosted ores (`ore_ore`, `coal`, `flux`) across AoE (`1/5/9/13` tiles for T2–T5; `12k × d`) weighted by richness. | `1..3` | Requires `copper_age`; `workersRequired: 2` |
| **`QUARRY`** | Continuously cuts `stone_blocks`, `sand`, `gravel`, and `gems` across AoE (`1/5/9/13` tiles for T2–T5; `8k` deposit). | `1..3` | Requires `copper_age`; `workersRequired: 1` |
| **`CLAY_PIT`** | Continuously digs `clay` across AoE (`1/5/9/13` tiles for T2–T5; `20k` deposit) near water. | `1..3` | Requires `stone_shovel`, `near_water`; `workersRequired: 1` |
| **`WELL`** | Passively draws Water Jars/day (`50/200/750/2200` tier bases) scaled by `90%` continent + `10%` territory moisture & adds `100/500/2k/6k` tier-base cap. | `1..3` | Requires `copper_age`; `workersRequired: 0` |
| **`FARM` / `CROP_FIELD` / `ANIMAL_PEN` / `ORCHARD`** | `FARM` projects a radial placement zone (`5/9/13/21` tiles across T2–T5), displays combined `Stables + Animal Pen` Manure & attachment output (**Seed Vault removed**), & caps `Crop Field` (`11` year-round crops incl. `Cotton`, `64..512` slots, `N/P/K`, per-crop sprites + `status_paused`), `Animal Pen` (Goat, Sheep, Chicken housing + slaughter), and `Orchard` (`5` climate tree species, `9..81` slots). | `1..3` / `1..5` | Requires `copper_age`; attachments must lie inside active `FARM` zone |
| **`STABLES`** | Houses Cavalry/Scout mounts (`Horse`, `Donkey`), reports daily Manure (**counted inside Farmstead**), and runs the all-species Breeding Nursery (**`+1` slot per Tier**: `1 / 2 / 3 / 4` across `T2–T5`, `-10%` timers/Lv). | `1..3` | Tier 2 (`copper_age`); `workersRequired: 1` |
| **`APIARY`** | Populates `1 → 5 → 9 → 13` hives with `queen_bee` items to produce `honeycomb` daily (pauses below `5°C`). | `1..3` | Tier 2 (`stone_hoe`); `workersRequired: 1` |
| **`GRANARY`** | Dedicated food-only storage (`category === 'food'`, raw + cooked) with progressive per-tier spoilage reduction (`T2 -45% / T3 -55% / T4 -65% / T5 -75%`, `0.55 → 0.25`). | `1..3` | Requires `copper_age`; `preservedStorageTierBases: { 2: 600, 3: 5000, 4: 25000, 5: 80000 }` |
| **`MARKET`** | Crafts `Caravan`/`Heavy Wagon`, swaps goods `1:1` locally (resources-only), and runs player-priced `Regional Caravan Trade` (supports resources, `queen_bee`, and live livestock with Pen/Stables capacity checks). | `1..3` | Requires `stone_hammer`; `workersRequired: 1` |
| **`ACADEMY`** | Decrypts Ruin `ancient_blueprint` (T3+) and Obelisk `obelisk_blueprint` (T5 + `steel_age`) codices over time + resources into unique unlocks (`Crossbow`, `Windmill`, `Watermill`, Mythic Alloys). | `1..3` | Tier 3 (`requiredTechs: []`); `workersRequired: 1` |
| **`EXPEDITION_OUTPOST`** | Trains mounted `Scout` (`1 horse + 1 pop`, `0.25h`) & dispatches Continent expeditions. | `1..3` | Requires `stone_hammer`; `workersRequired: 1` |
| **`WALL`** | Internal perimeter fortification inside `MAIN` (Wood → Stone → Brick → Steel); protects active City zone tiles (`1 / 5 / 9 / 13 / 21 / 49` Capital) & cuts building degradation. | `1..3` | Requires `copper_age`; built inside `MAIN` |
| **`WORKSHOP`** | Saws `wood_logs` → `planks`, tans `pelts` → `leather`, weaves **`cloth`** (`1 wool` or `10 cotton`), braids `rope`, fills `water_barrel`, and crushes `bone_meal`. | `1..3` | Tier 2 (`copper_saw`); `workersRequired: 1` |
| **`WATCHTOWER`** | Unlocks at Bronze (`T3`, `T3–T5`): projects a radial protection aura (`9 / 13 / 21` tiles across T3–T5) reducing daily building degradation. | `1..3` | Tier 3 (`bronze_spear`); `aoeByTier: { 3: 9, 4: 13, 5: 21 }` |
| **`PORT`** | Coastal/river dock (`near_water`) producing fish from idle `Fishing Boat`s (`6/12/20/30` combined vessel cap) and building `Fishing Boat`, `Transport Ship`, and T4 `Merchant Ship` (`cloth` sails). | `1..3` | Tier 3 (`bronze_saw`); `workersRequired: 2` |
| **`BARRACKS`** | Trains `Spearman`, `Swordsman`, `Archer`, `Cavalry`, and T4 `Knight` using independent `weapon`/`shield`/`armor` gear slots (`1` primary tier material + secondary wood/leather/cloth); performs per-slot **Barracks Refit** for standing troops. | `1..3` | Tier 2 base (`copper_age`); `workersRequired: 1` |
| **`WINDMILL`** | Auto-crafts any unlocked Firepit/Workshop/Kiln recipe in parallel (`1..5` configurable slots, `1` per level; requires `cloth` sails); elevation efficiency scales `50%–150%` across buildable elevation. | `1..5` | Tier 4 (`iron_saw` + `tech_windmill`); `workersRequired: 1` |
| **`WATERMILL`** | Coastal/river (`near_water`) parallel auto-crafter (`1..5` configurable slots, `1` per level) operating at a steady `100%` speed. | `1..5` | Tier 4 (`iron_saw` + `tech_watermill`); `workersRequired: 1` |

### 2.1 `MAIN` Tier vs. Building Level & Age Downgrade Rules
- **Age Controller (`MAIN.tier`):** Each village tracks its own `MAIN` Tier (`1` Stone → `2` Copper → `3` Bronze → `4` Iron → `5` Steel), while `MAIN.level` (`1..3`) scales local storage and housing capacity.
- **Age-Matched Default, Previous-Tier Construction & Direct Tier Advancement:** Newly placed buildings default to the village's current `MAIN.tier` (capped by `maxTier`), while players may freely select **any unlocked lower Tier (`def.tier .. MAIN.tier`)** in the `Build` menu—allowing cheaper starter builds (`Workshop T2`, `Kiln T1`, `Foundry T1`) without processed-material soft-locks. Existing buildings can advance Tier directly at any level (`Lv 1..maxLevel`, resetting to `Lv 1`) whenever `MAIN.tier >= targetTier`.
- **Tier Downgrade Disabled:** `MAIN.tier` cannot be downgraded (`allowed: false`). Players can instead construct earlier-tier buildings directly via the `T1..T5` pills inside the `Build` menu whenever resources are constrained.
  - Existing buildings keep their higher Tier and stats.
  - Higher-tier upgrades remain locked while `MAIN.tier` is below the target Tier.
- **Upgrading `MAIN` Tier:** Always consumes normal materials and builder round-trip time (even after a prior downgrade), gated by the corresponding Age tech unlock (`copper_age` T2, `bronze_age` T3, `iron_age` T4, `steel_age` T5).

---

## 3. Core Building & Interaction Rules
1. **Round-Trip Construction Lifecycle, Population Usage & 10% Cancel Window:**
   - Creating a building consumes materials, employs `workersRequired` population, and locks `>= 1` `builder` across a round-trip lifecycle (`1 tile = 500m` / `0.5 km` from `MAIN (12, 12)` to target `(x, y)`):
     - **Traveling (`t_travel`):** Builder walks `MAIN → tile`.
     - **Working (`t_build`):** Building finishes and becomes active at `now + t_travel + t_build`.
     - **Returning (`t_travel`):** Builder walks `tile → MAIN`, unlocks availability, and reveals the `3×3` Territory border around `(x, y)` at `now + 2 * t_travel + t_build`.
   - Any active task (`build`, `upgrade`, `upgrade_main`, `upgrade_tier`, `upgrade_wall`, `craft`, `research`, `train_unit`, `unit_action`, `expedition`, `prospect`) can be cancelled cleanly via `canCancelTask` (`TASK_CANCEL_WINDOW_RATIO = 0.1`) during the **first `10%` of total virtual duration**, refunding spent materials, livestock, water jars, food, freed units/builders, and reverting incomplete buildings/walls.
2. **Left-Click Building Interaction (`BuildingModal`):**
   - **Initial Construction (`constructing`):** Displays `"Building..."`, real-time `HH:MM:SS` completion/return countdown timers, and a `Cancel` button while within the first `10%`.
   - **Parallel Craft Lines & Sequential Queue (`active`):** Crafting structures run `1` craft line in Stone–Bronze (`T1–T3`), **`2` parallel lines** in Iron (`T4`), and **`3` parallel lines** in Steel (`T5`), pulling `1` item per free lane from a shared FIFO queue (`Active Work Queue (X/Y Craft Lines)`). Research and unit training remain `1` sequential item at a time. Windmills & Watermills auto-craft **in parallel** across `1..5` independent slots (`1` slot per building level).
3. **Right-Click Navigable Menus (`TileActionMenu`):**
   - **Placed Buildings (`building` view):** Opens compact building actions (`Open`, `Repair`, `Repair All`, `Quick Harvest`, `Quick Craft`, `Upgrade`, `Advance to Tier X`, `Destroy Building` with confirmation) plus `Tile Actions (Gather / Hunt) →`.
   - **Empty Tiles (`quick` default -> `build` / `team` / `intel` sub-menus):** Compact quick-dispatch bar (`Gather`, `Hunt`, `Collect Water` on water, `Prospect Tile`) with single-view navigation into `Build` (`T1..T5` tier pills defaulting to `MAIN.tier`, category filters `All/Ext/Food/Craft/Infra/Mil`, 1-click build, `data-build-status` styling, AoE hover preview on `TerritoryCanvas`, and compact pinned cost footer), `Team`, and `Intel`. Uses `ResizeObserver` viewport clamping and upward auto-flip so menus opened near the bottom edge never clip.
4. **Safe Building Destruction (`demolishBuilding`):**
   - Permanently removes non-`MAIN` buildings with 0 material refund and clamps water, blocking demolition if `maxPop < popUsed` or dependent Farmstead attachments would be stranded.
5. **Settlement Limits (Capital vs. Villages, Colonization & Conquest):**
   - **Decoupled Capital Promotion (`49`-tile `7×7`):** Advancing `MAIN` to Tier 5 (`Steel Age`) unlocks a separate **Promote to Capital** action (`CAPITAL_PROMOTION_BALANCE`), limited to **1 manual Capital** per player (`hasExistingCapital === false`), permanently granting a `49`-tile City Zone and `+15%` build/craft/training speed. Conquering an Abandoned Capital retains its Capital status.
   - **Colonization:** Empty buildable Continent tiles can be colonized via a Continent expedition carrying `1 Builder` (returns home), transport carry capacity `>= 100`, `COLONY_STARTER_COST` supplies, and `2×` food/water rations; new colonies start at Copper Age (`MAIN` Tier 2, Level 1) with all global techs/blueprints and a starter buffer.
   - **Abandoned Village Conquest:** Bandit-held Abandoned Villages (`40 / 120 / 350 / 1,000 / 3,000` power across `T1..T5`) can be conquered by sending `>= 1 Knight` (consumed on victory) alongside troops whose attack strength meets or exceeds `banditPower`.
6. **Degradation, 3-Day Buffer, Repair & Abandonment:**
   - Active buildings start at `condition: 100` with `graceDaysRemaining: 3` (`BUILDING_DEGRADATION_GRACE_DAYS`), then lose `1%/day` (`2%/day` in Winter, plus active climate event modifiers, reduced up to `80%` by internal `City Wall` inside active City tiles or covering `Watchtower` auras `9/13/21` without additive stacking).
   - Degradation scales continuous production efficiency; players repair individual buildings or `Repair All` inside `MAIN`.
   - If average active building condition falls below `20%` (`VILLAGE_ABANDON_AVG_CONDITION`), the village becomes **Abandoned**; clicking **Start New Village** relocates to a fresh Continent tile while keeping the ruined village marked on the Continent map.

---

## Stage 9 Building & Production Changes
- **Daily Auto-Producing Crop Fields, Greenhouses & Orchards:** Growth/maturity timers are removed. Plant anytime (`1..freeSlots`); each planted seed/tree auto-deposits continuously using **Day/Night diurnal temperature windows** (`50%` active when only Day or Night is in range; `N/P/K` drains continuously; `0` nutrient cuts output to `25%`). Outside safe temperature/moisture range, plots pause safely (`0/day`, no plant death), keep their bespoke **`crop_field_<cropId>`** sprite (`11` crops incl. `Cotton`), and show the **`status_paused`** (`⏸`) badge. Use **`Harvest Field / Greenhouse / Orchard`** for a `1:1` crop or fruit collect that empties the plot (preserving `N/P/K`).
- **Farmstead Production & Stables Manure:** Farmstead **Seed Vault is removed**; the Farmstead panel displays combined and per-attachment daily output including **`Stables + Animal Pen` Manure** (omitted from the sidebar `Production (/day)` container; Stables modal also shows its own daily Manure total).
- **Greenhouse (`greenhouse`, T4–T5, `maxCount: 3`):** Iron Age Farmstead attachment (`128` T4 / `256` T5 slots) providing a **`±10°C` temperature buffer** around crop limits.
- **Well Moisture Formula:** Uses `90%` parent Continent tile moisture + `10%` local Territory tile moisture (`moistureMult = 0.5 + effectiveMoisture`).
- **Port & Combined Vessel Cap:** Port itself produces `0` base fish. Idle `fishing_boat` units produce fish/day scaling with Port tier/level (`10 / 16 / 24 / 36` per boat base). Combined cap (`6 / 12 / 20 / 30`) counts all boats/ships (`fishing_boat`, `transport_ship`, `merchant_ship`).
- **Mine Deep Stone & `small_stones`:** Mines extract Top ores at `T1–T3` and both Top + Deep ores at `T4–T5`, and emit `small_stones` (deducting from `stoneLeft`; removed from `Quarry`). Every output stream deducts 1:1 from remaining finite deposits.
- **Extraction `%` Readouts & DN3 Day/Night Visuals:** Gameplay UI (`BuildingModal` and sidebar `Production (/day)`) displays remaining extraction deposits as **`% left`**, while Dev view keeps exact raw numbers. `TerritoryCanvas` renders **DN3 Hybrid Day/Night lighting** (baked `_night` terrain/forest sprites + smooth Dawn/Dusk twilight + emissive building glows with crisp un-dimmed badges on top).
- **Condition Restore on Upgrade:** Upgrading Level, Tier, or `MAIN` Tier restores building `condition: 100` + `graceDaysRemaining: 3`.
- **Warehouse/Granary & Barracks UX:** Both Warehouse and Granary expose `Open Stockpile` quick actions. Unit `-1` dismissal stays inside the Barracks modal (removed from sidebar unit cards).
- **Worked-Only Excavation Overlays:** `quarry_tile_*`, `mine_tile_*`, and `clay_tile_*` remain-resource overlays render only when hovering/selecting a matching extractor or its AoE tiles; 4-stage Forest sprites stay always visible.

---

## Stage 10 Phase 1 Updates (Flexible Crafting, Split Storage & Continent UX)
- **Option R1 Slot-Based Flexible Crafting (`shared/utils/flexibleRecipeMath.js`):** Canonical recipes in `Firepit`, `Kiln`, `Foundry`, and `Workshop` accept ordered equivalent-resource slots with **partial-stack mixing** (e.g., `2 copper_ore + 6 copper_nugget = 10` copper units). Smelting/Kiln fuel follows `Coal → Charcoal → Wood Logs → Sticks`; raw wood/sticks are restricted to Tier `<=` Bronze (`Iron`, `Glass`, `Steel`, and `Mythic Steel` require `Coal`/`Charcoal`). `wood_ash` is emitted conditionally on wood-fueled batches (`0` on pure `Coal`). `BuildingModal` renders compact per-slot `Auto`/pin preference dropdowns; `Windmill`/`Watermill` auto-switch grains and fuels seamlessly.
- **Option S1 Split Storage (`Warehouse` vs Food-Only `Granary`):** Granary capacity strictly holds `category === 'food'` items (excluding `salt`, `water_barrel`, and materials). Multi-tier Granaries allocate food into individual tier buckets sorted best-preservation first (`T5 0.25 → T4 0.35 → T3 0.45 → T2 0.55`), protecting fastest-spoiling food first; overflow spills into `Warehouse` at `1.0×` spoilage. Non-food never enters Granary space. Raid-ready `calculateBuildingStorageShare` computes capacity-weighted building shares (`Granary` food slice vs `Warehouse`/`Main` non-food + overflow share).
- **Continent Left-Click Guard & Test Mode Instant Settlement:** Left-clicking the Continent Map only switches between already-owned settlements (never spawns a village). Random `+ Spawn Colony` initializes at **Copper Age (Tier 2)**, and right-clicking any empty buildable non-Obelisk/non-Ruin tile in Sandbox **Test Mode** exposes a free, instant Copper Age **`Create Settlement`** action (with `3×3` fog reveal).

---

## Stage 10 Phase 2 Updates (Siege Yard, Spies, Option A1 Decay & Repairs UI)
- **Siege Yard (`siege_yard`, T4–T5):** Unlocked by **`iron_saw`**. Trains **`Ram`** (`ram`, wall suppression & damage), plus Ruin-Blueprint **`Catapult`** (`catapult`, `tech_catapult`) and **`Trebuchet`** (`trebuchet`, `tech_trebuchet`).
- **Spy Unit (`spy`):** Trained at **`Expedition Outpost`** without requiring a horse. Handles standalone `Spy` missions and embedded post-battle recon (Phase 3E) reporting remaining troops, wall, loyalty, resources (`>=50%` survival), and buildings (`>=75%` survival, unlocking Option T-B catapult targeting).
- **Wall Daily Decay & Option A1 Abandonment:** City Walls undergo daily degradation alongside active buildings, with a strict **`0%` condition floor** (never downgrading tier or level). Under **Option A1**, villages become **Abandoned** only after **`5` consecutive days** with average active building condition `< 20%`.
- **`MAIN` Maintenance & Repairs Cards (`BuildingRepairTable.jsx`):** Upgraded to a **2-column tactile card grid** (`MAIN` modal widened to `max-w-3xl`) featuring a **pinned City Wall card**, Damaged/Disabled/Healthy & building-type filters, card-click multi-selection, single-card `Repair`, `Repair Selected`, and `Repair All`.
- **AoE Extractor & Mine Sprite Precision:** `CopperAgeBuildingPanels` passes live `tileDetails` and `climateModifiers` into `getBuildingDailyProduction` so depleted AoE tiles accurately halt at `0/day`. `TerritoryCanvas` passes `extractorTier` into `resolveExcavationSpriteKey` so T2–T3 Mines compute depletion strictly from mineable top-layer veins (`density >= 0.05`).
