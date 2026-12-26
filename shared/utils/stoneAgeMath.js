/**
 * Pure deterministic Stone Age game math, timers, daily survival, yields, and fog rules.
 *
 * Isomorphic & environment-agnostic: never uses Node/DOM APIs or Math.random().
 * All probabilistic helpers accept an explicit seeded `rng()` callback.
 */

import { BUILDINGS, getBuildingTierConfig, getBuildingWorkersRequired } from '../config/buildings.js';
import {
  BUILDING_SCALING_BALANCE,
  CAPITAL_PROMOTION_BALANCE,
  CRAFT_LINES_BY_TIER,
  EXTRACTION_BALANCE,
  RATS_BALANCE,
  SEASONS_GATHER_BALANCE,
  SPEED_BALANCE,
} from '../config/gameBalance.js';
import { MYTHIC_STEEL_SPECS, PANNABLE_ORE_IDS, RESOURCES } from '../config/resources.js';
import { AGES, AGE_TIERS, STARTER_UNLOCKED_TECHS, TECHNOLOGIES } from '../config/technologies.js';
import { TEAM_ELIGIBLE_UNIT_IDS, UNITS, getUnitCarryCapacity } from '../config/units.js';
import {
  DAYS_PER_MONTH,
  DEFAULT_CONTINENT_SIZE,
  DEFAULT_TERRITORY_SIZE,
  EXPLORE_REVEAL_RADIUS,
  HOURS_PER_INGAME_DAY,
  INITIAL_TERRITORY_EXPLORE_SIZE,
  MAX_TEMP_CELSIUS,
  MIN_TEMP_CELSIUS,
  MONTHS_PER_SEASON,
  REAL_MS_PER_INGAME_HOUR,
  SEASONS_PER_YEAR,
  SEASON_NAMES,
  TERRITORY_TILE_DISTANCE_KM,
  WATER_BOWLS_PER_JAR,
} from '../config/worldConstants.js';
import { ORES } from '../config/worldGeology.js';
import { createPrng, hashSeed } from '../generators/prng.js';
import { TERRITORY_FOREST_THRESHOLD } from '../generators/territoryGenerator.js';
import {
  deriveUnitGearFromTier,
  getBestUnlockedUnitGear,
  getUnitGearTrainingCost,
} from './unitGearMath.js';

/** Seasonal temperature shifts in °C relative to tile baseline climate. */
export const SEASON_TEMP_OFFSET_C = Object.freeze({
  spring: 0,
  summer: 6,
  autumn: -1,
  winter: -8,
});

/**
 * Converts normalized [0, 1] climate temperature into degrees Celsius (`-20°C..+40°C`).
 *
 * @param {number} normalizedTemp - Normalized climate value in [0, 1].
 * @returns {number} Rounded temperature in degrees Celsius.
 */
export function normalizedTempToCelsius(normalizedTemp) {
  const clamped = Math.max(0, Math.min(1, Number(normalizedTemp) || 0));
  return Math.round(
    MIN_TEMP_CELSIUS + clamped * (MAX_TEMP_CELSIUS - MIN_TEMP_CELSIUS),
  );
}

/**
 * Computes ambient Celsius temperature combining tile base climate with season and day/night.
 *
 * @param {number} baseNormalizedTemp - Normalized tile temperature in [0, 1].
 * @param {{ season?: string, isDaylight?: boolean }} [calendar={}] - Active calendar state.
 * @returns {number} Ambient temperature in degrees Celsius.
 */
export function getAmbientTemperatureCelsius(baseNormalizedTemp, calendar = {}) {
  const baseC = normalizedTempToCelsius(baseNormalizedTemp);
  const seasonOffset = SEASON_TEMP_OFFSET_C[calendar.season] ?? 0;
  const diurnalOffset =
    calendar.isDaylight === undefined ? 0 : calendar.isDaylight ? 2 : -2;
  return baseC + seasonOffset + diurnalOffset;
}

/** Base river-panning weights by ore rarity tier (`common` > `uncommon` > `rare` > `very_rare`). */
export const ORE_RARITY_PANNING_WEIGHTS = Object.freeze({
  common: 40,
  uncommon: 16,
  rare: 6,
  very_rare: 2,
});

/** Weight multiplier applied when panning water tiles inside a rockType that hosts the ore. */
export const LOCAL_ROCK_ORE_MULTIPLIER = 2;

/**
 * Probabilistic gather and hunt tables keyed by unit -> biome category.
 * Weights sum cleanly so a non-zero roll can occasionally yield nothing (`itemId: null`).
 */
export const TILE_ACTION_TABLES = Object.freeze({
  gather: Object.freeze({
    fields: Object.freeze([
      { itemId: 'small_stones', min: 1, max: 2, weight: 24 },
      { itemId: 'roots', min: 1, max: 2, weight: 20 },
      { itemId: 'straw', min: 1, max: 2, weight: 20 },
      { itemId: 'flax', min: 1, max: 2, weight: 10 },
      { itemId: 'biome_seed', min: 1, max: 2, weight: 10 },
      { itemId: null, min: 0, max: 0, weight: 16 },
    ]),
    forest: Object.freeze([
      { itemId: 'sticks', min: 1, max: 3, weight: 45 },
      { itemId: 'berries', min: 1, max: 3, weight: 36 },
      { itemId: 'biome_sapling', min: 1, max: 1, weight: 1 },
      { itemId: null, min: 0, max: 0, weight: 18 },
    ]),
    water: Object.freeze([
      { itemId: 'reeds', min: 1, max: 2, weight: 24 },
      { itemId: 'clay', min: 1, max: 2, weight: 30 },
      { itemId: 'ore_nugget', min: 1, max: 1, weight: 32 },
      { itemId: null, min: 0, max: 0, weight: 14 },
    ]),
  }),
  hunt: Object.freeze({
    fields: Object.freeze([
      { itemId: 'biome_grain', min: 1, max: 2, weight: 75 },
      { itemId: null, min: 0, max: 0, weight: 25 },
    ]),
    forest: Object.freeze([
      { itemId: 'meat', min: 1, max: 2, weight: 40 },
      { itemId: 'pelts', min: 1, max: 2, weight: 26 },
      { itemId: 'bones', min: 1, max: 2, weight: 14 },
      { itemId: null, min: 0, max: 0, weight: 20 },
    ]),
    water: Object.freeze([
      { itemId: 'fish', min: 1, max: 2, weight: 78 },
      { itemId: null, min: 0, max: 0, weight: 22 },
    ]),
  }),
});

/** Picks a biome-matched crop seed ID for Field Gather (using real BIOMES IDs). */
function pickBiomeSeedId(rng, biome = 'grassland', tileMoisture = 0.5) {
  let pool;
  if (biome === 'tundra' || biome === 'taiga') {
    pool = ['rye', 'turnip', 'roots'];
  } else if (biome === 'tropical_forest' || tileMoisture >= 0.68) {
    pool = ['rice', 'melon', 'cabbage', 'cotton'];
  } else if (biome === 'savanna' || biome === 'desert') {
    pool = ['millet', 'chickpeas', 'melon', 'cotton'];
  } else {
    pool = ['grain', 'cabbage', 'flax', 'roots', 'cotton'];
  }
  return pool[Math.floor(rng() * pool.length)];
}

/** Picks a biome-matched wild grain ID for Field Hunt. */
function pickBiomeGrainId(rng, biome = 'grassland', tileMoisture = 0.5) {
  if (biome === 'tundra' || biome === 'taiga') return 'rye';
  if (biome === 'tropical_forest' || tileMoisture >= 0.68) return 'rice';
  if (biome === 'savanna' || biome === 'desert') return 'millet';
  return 'grain';
}

/** Picks a biome-matched Orchard sapling ID for Forest Gather. */
function pickBiomeSaplingId(rng, biome = 'grassland') {
  let pool;
  if (biome === 'tundra' || biome === 'taiga') {
    pool = ['pear_sapling'];
  } else if (biome === 'temperate_forest') {
    pool = ['sapling', 'pear_sapling'];
  } else if (biome === 'tropical_forest') {
    pool = ['citrus_sapling', 'sapling'];
  } else if (biome === 'desert') {
    pool = ['date_sapling'];
  } else if (biome === 'savanna') {
    pool = ['olive_sapling', 'date_sapling'];
  } else {
    pool = ['sapling', 'olive_sapling'];
  }
  return pool[Math.floor(rng() * pool.length)];
}

/**
 * Computes the in-game calendar date and continuous day/night phase from elapsed real ms.
 * Time runs at TIME_SCALE (6x): 1 in-game day = 4 real hours; 28 days/month; 3 months/season; 4 seasons/year.
 *
 * @param {number} elapsedRealMs - Real-time milliseconds elapsed since world epoch (>= 0).
 * @returns {{
 *   year: number,
 *   season: string,
 *   seasonIndex: number,
 *   monthOfSeason: number,
 *   monthOfYear: number,
 *   dayOfMonth: number,
 *   dayNumber: number,
 *   hourOfDay: number,
 *   isDaylight: boolean,
 *   daylightPhase: 'dawn' | 'day' | 'dusk' | 'night',
 * }} Calendar and continuous day/night state.
 * @throws {RangeError} When elapsedRealMs is negative or non-finite.
 */
export function getCalendarState(elapsedRealMs) {
  if (!Number.isFinite(elapsedRealMs) || elapsedRealMs < 0) {
    throw new RangeError(`elapsedRealMs must be a finite number >= 0, got ${elapsedRealMs}.`);
  }

  const totalIngameHours = elapsedRealMs / REAL_MS_PER_INGAME_HOUR;
  const totalDays = Math.floor(totalIngameHours / HOURS_PER_INGAME_DAY);
  const hourOfDay = totalIngameHours % HOURS_PER_INGAME_DAY;

  const isDaylight = hourOfDay >= 6 && hourOfDay < 18;
  const daylightPhase =
    hourOfDay >= 5 && hourOfDay < 7
      ? 'dawn'
      : hourOfDay >= 7 && hourOfDay < 17
        ? 'day'
        : hourOfDay >= 17 && hourOfDay < 19
          ? 'dusk'
          : 'night';

  const dayOfMonth = (totalDays % DAYS_PER_MONTH) + 1;
  const totalMonths = Math.floor(totalDays / DAYS_PER_MONTH);
  const monthOfSeason = (totalMonths % MONTHS_PER_SEASON) + 1;
  const monthOfYear = (totalMonths % (MONTHS_PER_SEASON * SEASONS_PER_YEAR)) + 1;
  const totalSeasons = Math.floor(totalMonths / MONTHS_PER_SEASON);
  const seasonIndex = totalSeasons % SEASONS_PER_YEAR;
  const season = SEASON_NAMES[seasonIndex];
  const year = Math.floor(totalSeasons / SEASONS_PER_YEAR) + 1;

  return {
    year,
    season,
    seasonIndex,
    monthOfSeason,
    monthOfYear,
    dayOfMonth,
    dayNumber: totalDays + 1,
    hourOfDay,
    isDaylight,
    daylightPhase,
  };
}

/**
 * Calculates total storage capacity consumed using each item's linear sizeClass (1..5).
 *
 * @param {Record<string, number> | Map<string, number>} inventory - Item counts by resourceId.
 * @returns {number} Sum of `quantity * sizeClass`.
 * @throws {Error} When an item ID is unknown or quantity is negative.
 */
export function calculateStorageUsed(inventory) {
  const entries = inventory instanceof Map ? inventory.entries() : Object.entries(inventory ?? {});
  let total = 0;

  for (const [resourceId, quantity] of entries) {
    if (quantity === 0) continue;
    if (!Number.isFinite(quantity) || quantity < 0) {
      throw new RangeError(`Invalid inventory quantity for "${resourceId}": ${quantity}.`);
    }
    const resource = RESOURCES[resourceId];
    if (!resource) {
      throw new Error(`Unknown resourceId "${resourceId}" in inventory.`);
    }
    total += quantity * resource.sizeClass;
  }

  return total;
}

/**
 * Computes fractional tier-and-level scaling strictly bounded below the next tier's base value:
 * `round(B_T + (B_{T+1} - B_T) * ((level - 1) / maxLevel))`.
 * Because `(level - 1) / maxLevel < 1`, maxLevel in Tier T can never exceed `B_{T+1}`.
 *
 * @param {Record<number, number> | null | undefined} tierBases - Base stat values keyed by integer tier.
 * @param {number} [tier=1] - Current building tier.
 * @param {number} [level=1] - Current building level within the tier.
 * @param {number} [maxLevel=3] - Maximum level permitted within the tier.
 * @returns {number} Scaled integer attribute value.
 */
export function calculateTierLevelValue(tierBases, tier = 1, level = 1, maxLevel = 3) {
  if (!tierBases) return 0;
  const safeMaxLevel = Math.max(1, maxLevel);
  const clampedLevel = Math.max(1, Math.min(level, safeMaxLevel));
  const sortedTiers = Object.keys(tierBases)
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const fallbackTier = sortedTiers[0] ?? 1;
  const curBase = tierBases[tier] ?? tierBases[fallbackTier] ?? 0;
  if (curBase <= 0) return 0;

  const nextBase = tierBases[tier + 1] ?? curBase * 3;
  return Math.round(curBase + (nextBase - curBase) * ((clampedLevel - 1) / safeMaxLevel));
}

/**
 * Returns true if the resource belongs to the strict Granary food bucket (`category === 'food'`).
 * Includes all raw and cooked food ingredients (meat, fish, flour, olive oil, grain, meals) and
 * excludes non-food items like salt, water barrels, ore, wood, textiles, gear, and livestock.
 *
 * @param {string} resourceId
 * @returns {boolean}
 */
export function isFoodResource(resourceId) {
  return RESOURCES[resourceId]?.category === 'food';
}

/**
 * Calculates split village storage capacities across all active buildings (Warehouses/Main vs Granaries).
 * Excludes specialized Farmstead seed vaults (`calculateFarmSeedCapacity`) and returns per-building
 * buckets so multi-tier Granaries apply their exact tier spoilage multiplier independently.
 *
 * @param {Array<{ instanceId?: string, buildingId: string, tier?: number, level?: number, status?: string }>} buildings - Placed buildings.
 * @returns {{
 *   generalCapacity: number,
 *   preservedFoodCapacity: number,
 *   totalCapacity: number,
 *   preservedSpoilageMultiplier: number,
 *   granaryBuckets: Array<{ instanceId: string | null, buildingId: string, tier: number, level: number, capacity: number, spoilageMultiplier: number }>,
 *   warehouseBuildings: Array<{ instanceId: string | null, buildingId: string, tier: number, level: number, capacity: number }>,
 * }} Pooled & per-building storage capacities and preservation modifiers.
 */
export function calculateStorageCapacity(buildings) {
  let generalCapacity = 0;
  let preservedFoodCapacity = 0;
  let bestSpoilageMultiplier = 1;
  const granaryBuckets = [];
  const warehouseBuildings = [];

  for (const instance of buildings ?? []) {
    if (instance.status && instance.status !== 'active') continue;
    const def = BUILDINGS[instance.buildingId];
    if (!def || def.id === 'farm') continue;
    const tier = instance.tier ?? def.tier;
    const tierCfg = getBuildingTierConfig(def.id, tier);
    const maxLv = tierCfg.maxLevel;
    const level = Math.max(1, Math.min(instance.level ?? 1, maxLv));

    let genCap = 0;
    if (def.storageTierBases) {
      genCap = calculateTierLevelValue(def.storageTierBases, tier, level, maxLv);
    } else if (def.storageBonusPerLevel > 0) {
      genCap = def.storageBonusPerLevel * level;
    }
    if (genCap > 0) {
      generalCapacity += genCap;
      warehouseBuildings.push({
        instanceId: instance.instanceId ?? null,
        buildingId: def.id,
        tier,
        level,
        capacity: genCap,
      });
    }

    let presCap = 0;
    if (def.preservedStorageTierBases) {
      presCap = calculateTierLevelValue(
        def.preservedStorageTierBases,
        tier,
        level,
        maxLv,
      );
    } else if (def.preservedStorageBonusPerLevel > 0) {
      presCap = def.preservedStorageBonusPerLevel * level;
    }
    if (presCap > 0) {
      const mult =
        def.tiers?.[tier]?.spoilageMultiplier ??
        tierCfg.spoilageMultiplier ??
        def.spoilageMultiplier ??
        1;
      preservedFoodCapacity += presCap;
      if (mult < bestSpoilageMultiplier) {
        bestSpoilageMultiplier = mult;
      }
      granaryBuckets.push({
        instanceId: instance.instanceId ?? null,
        buildingId: def.id,
        tier,
        level,
        capacity: presCap,
        spoilageMultiplier: mult,
      });
    }
  }

  // Sort best preservation (lowest spoilageMultiplier) first; tie-break by larger capacity then instanceId.
  granaryBuckets.sort(
    (a, b) =>
      a.spoilageMultiplier - b.spoilageMultiplier ||
      b.capacity - a.capacity ||
      String(a.instanceId ?? '').localeCompare(String(b.instanceId ?? '')),
  );

  return {
    generalCapacity,
    preservedFoodCapacity,
    totalCapacity: generalCapacity + preservedFoodCapacity,
    preservedSpoilageMultiplier: bestSpoilageMultiplier,
    granaryBuckets,
    warehouseBuildings,
  };
}

/**
 * Computes strict Warehouse vs Granary bulk usage (Option S1).
 * Granary holds strictly `category === 'food'` items. Warehouse holds all non-food items
 * plus any overflow food that exceeds total Granary capacity.
 *
 * @param {Record<string, number> | Map<string, number>} inventory
 * @param {Array<object>} [buildings=[]]
 * @returns {{
 *   nonFoodUsed: number,
 *   foodUsed: number,
 *   warehouseCapacity: number,
 *   granaryCapacity: number,
 *   granaryUsed: number,
 *   foodOverflowInWarehouse: number,
 *   warehouseUsed: number,
 *   totalUsed: number,
 *   totalCapacity: number,
 *   warehouseFree: number,
 *   granaryFree: number,
 *   preservedSpoilageMultiplier: number,
 * }}
 */
export function calculateSplitStorageUsage(inventory, buildings = []) {
  const cap = calculateStorageCapacity(buildings);
  const entries = inventory instanceof Map ? inventory.entries() : Object.entries(inventory ?? {});
  let nonFoodUsed = 0;
  let foodUsed = 0;

  for (const [resourceId, quantity] of entries) {
    if (!quantity || quantity <= 0) continue;
    const resource = RESOURCES[resourceId];
    if (!resource) continue;
    const bulk = quantity * resource.sizeClass;
    if (isFoodResource(resourceId)) {
      foodUsed += bulk;
    } else {
      nonFoodUsed += bulk;
    }
  }

  const granaryCapacity = cap.preservedFoodCapacity;
  const warehouseCapacity = cap.generalCapacity;
  const granaryUsed = Math.min(foodUsed, granaryCapacity);
  const foodOverflowInWarehouse = Math.max(0, foodUsed - granaryCapacity);
  const warehouseUsed = nonFoodUsed + foodOverflowInWarehouse;

  return {
    nonFoodUsed,
    foodUsed,
    warehouseCapacity,
    granaryCapacity,
    granaryUsed,
    foodOverflowInWarehouse,
    warehouseUsed,
    totalUsed: nonFoodUsed + foodUsed,
    totalCapacity: cap.totalCapacity,
    warehouseFree: Math.max(0, warehouseCapacity - warehouseUsed),
    granaryFree: Math.max(0, granaryCapacity - granaryUsed),
    preservedSpoilageMultiplier: cap.preservedSpoilageMultiplier,
  };
}

/**
 * Deterministically assigns stored food items across individual Granary buckets (best tier /
 * lowest `spoilageMultiplier` first, protecting fastest-spoiling foods first). Any excess food
 * spills into `warehouseFood` at full `1.0x` spoilage.
 *
 * @param {Record<string, number> | Map<string, number>} inventory
 * @param {Array<object>} [buildings=[]]
 * @returns {{
 *   granaryBuckets: Array<object>,
 *   granaryAllocations: Record<string, Array<{ bucketIndex: number, instanceId: string | null, count: number, spoilageMultiplier: number }>>,
 *   warehouseFood: Record<string, number>,
 *   bucketUsedBulk: Array<number>,
 * }}
 */
export function allocateFoodAcrossStorage(inventory, buildings = []) {
  const cap = calculateStorageCapacity(buildings);
  const granaryBuckets = cap.granaryBuckets;
  const bucketRemaining = granaryBuckets.map((b) => b.capacity);
  const bucketUsedBulk = granaryBuckets.map(() => 0);
  const granaryAllocations = {};
  const warehouseFood = {};

  const entries = inventory instanceof Map ? inventory.entries() : Object.entries(inventory ?? {});
  const foodItems = [];
  for (const [id, rawQty] of entries) {
    const qty = Math.floor(Number(rawQty) || 0);
    if (qty <= 0 || !isFoodResource(id)) continue;
    const def = RESOURCES[id];
    if (!def) continue;
    foodItems.push({ id, qty, def });
  }

  // Fastest-spoiling food receives highest-tier Granary protection first.
  foodItems.sort(
    (a, b) =>
      (b.def.spoilRatePerDay ?? 0) - (a.def.spoilRatePerDay ?? 0) ||
      a.id.localeCompare(b.id),
  );

  for (const { id, qty, def } of foodItems) {
    const unitBulk = Math.max(1, def.sizeClass ?? 1);
    let left = qty;
    const allocs = [];

    for (let i = 0; i < granaryBuckets.length && left > 0; i += 1) {
      const fit = Math.min(left, Math.floor(bucketRemaining[i] / unitBulk));
      if (fit <= 0) continue;
      bucketRemaining[i] -= fit * unitBulk;
      bucketUsedBulk[i] += fit * unitBulk;
      left -= fit;
      allocs.push({
        bucketIndex: i,
        instanceId: granaryBuckets[i].instanceId,
        count: fit,
        spoilageMultiplier: granaryBuckets[i].spoilageMultiplier,
      });
    }

    if (allocs.length > 0) {
      granaryAllocations[id] = allocs;
    }
    if (left > 0) {
      warehouseFood[id] = left;
    }
  }

  return { granaryBuckets, granaryAllocations, warehouseFood, bucketUsedBulk };
}

/**
 * Computes how many units of `resourceId` (up to `desiredQty`) fit under strict split storage:
 * non-food items can ONLY use free Warehouse space; food items fill free Granary space first
 * then overflow into free Warehouse space.
 *
 * @param {object} params
 * @param {Record<string, number>} params.inventory
 * @param {string} params.resourceId
 * @param {number} params.desiredQty
 * @param {Array<object>} [params.buildings=[]]
 * @returns {number} Integer quantity accepted (`0..desiredQty`).
 */
export function getFitQuantityInSplitStorage({ inventory, resourceId, desiredQty, buildings = [] }) {
  const want = Math.max(0, Math.floor(Number(desiredQty) || 0));
  if (want <= 0 || !resourceId || !RESOURCES[resourceId]) return 0;
  const usage = calculateSplitStorageUsage(inventory, buildings);
  const unitBulk = Math.max(1, RESOURCES[resourceId].sizeClass ?? 1);
  if (isFoodResource(resourceId)) {
    const freeBulk = usage.granaryFree + usage.warehouseFree;
    return Math.min(want, Math.floor(freeBulk / unitBulk));
  }
  return Math.min(want, Math.floor(usage.warehouseFree / unitBulk));
}

/**
 * Adds items to `inventory` while strictly enforcing Warehouse vs Granary buckets (Option S1):
 * - Non-food items (`category !== 'food'`) never enter Granary space.
 * - Food items (`category === 'food'`) fill Granary first, then overflow into Warehouse.
 *
 * @param {Record<string, number>} inventory - Existing items.
 * @param {Record<string, number>} additions - Items to add.
 * @param {Array<object>} [buildings=[]] - Placed buildings.
 * @returns {{
 *   inventory: Record<string, number>,
 *   added: Record<string, number>,
 *   dropped: boolean,
 *   storageUsage: ReturnType<typeof calculateSplitStorageUsage>,
 * }}
 */
export function addItemsToSplitStorage(inventory, additions, buildings = []) {
  const next = { ...(inventory ?? {}) };
  const added = {};
  let dropped = false;
  const cap = calculateStorageCapacity(buildings);

  let nonFoodUsed = 0;
  let foodUsed = 0;
  for (const [id, rawQty] of Object.entries(next)) {
    const q = Math.floor(Number(rawQty) || 0);
    if (q <= 0 || !RESOURCES[id]) continue;
    const bulk = q * RESOURCES[id].sizeClass;
    if (isFoodResource(id)) foodUsed += bulk;
    else nonFoodUsed += bulk;
  }

  for (const [id, rawQty] of Object.entries(additions ?? {})) {
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    if (qty <= 0 || !RESOURCES[id]) continue;
    const unitBulk = Math.max(1, RESOURCES[id].sizeClass ?? 1);
    const granaryFree = Math.max(0, cap.preservedFoodCapacity - Math.min(foodUsed, cap.preservedFoodCapacity));
    const foodOverflow = Math.max(0, foodUsed - cap.preservedFoodCapacity);
    const warehouseFree = Math.max(0, cap.generalCapacity - (nonFoodUsed + foodOverflow));

    const freeBulk = isFoodResource(id) ? granaryFree + warehouseFree : warehouseFree;
    const fit = Math.min(qty, Math.floor(freeBulk / unitBulk));
    if (fit > 0) {
      next[id] = (next[id] ?? 0) + fit;
      added[id] = (added[id] ?? 0) + fit;
      if (isFoodResource(id)) foodUsed += fit * unitBulk;
      else nonFoodUsed += fit * unitBulk;
    }
    if (fit < qty) {
      dropped = true;
    }
  }

  const granaryUsed = Math.min(foodUsed, cap.preservedFoodCapacity);
  const foodOverflowInWarehouse = Math.max(0, foodUsed - cap.preservedFoodCapacity);
  const warehouseUsed = nonFoodUsed + foodOverflowInWarehouse;

  return {
    inventory: next,
    added,
    dropped,
    storageUsage: {
      nonFoodUsed,
      foodUsed,
      warehouseCapacity: cap.generalCapacity,
      granaryCapacity: cap.preservedFoodCapacity,
      granaryUsed,
      foodOverflowInWarehouse,
      warehouseUsed,
      totalUsed: nonFoodUsed + foodUsed,
      totalCapacity: cap.totalCapacity,
      warehouseFree: Math.max(0, cap.generalCapacity - warehouseUsed),
      granaryFree: Math.max(0, cap.preservedFoodCapacity - granaryUsed),
      preservedSpoilageMultiplier: cap.preservedSpoilageMultiplier,
    },
  };
}

/**
 * Computes the virtual capacity-weighted lootable/destructible share of a specific storage building
 * (Option S1) so raiding a Granary steals strictly from its food slice while raiding a Warehouse
 * steals proportionally from non-food goods and unpreserved overflow food.
 *
 * @param {object} params
 * @param {string} params.buildingInstanceId
 * @param {Record<string, number>} [params.inventory={}]
 * @param {Array<object>} [params.buildings=[]]
 * @returns {{
 *   buildingType: 'granary' | 'warehouse' | 'main' | 'none',
 *   shareRatio: number,
 *   capacity: number,
 *   items: Record<string, number>,
 * }}
 */
export function calculateBuildingStorageShare({
  buildingInstanceId,
  inventory = {},
  buildings = [],
} = {}) {
  const cap = calculateStorageCapacity(buildings);
  const granaryIdx = cap.granaryBuckets.findIndex((b) => b.instanceId === buildingInstanceId);
  if (granaryIdx >= 0) {
    const bucket = cap.granaryBuckets[granaryIdx];
    const { granaryAllocations } = allocateFoodAcrossStorage(inventory, buildings);
    const items = {};
    for (const [id, allocs] of Object.entries(granaryAllocations)) {
      const count = allocs
        .filter((a) => a.bucketIndex === granaryIdx)
        .reduce((s, a) => s + a.count, 0);
      if (count > 0) items[id] = count;
    }
    return {
      buildingType: 'granary',
      shareRatio: cap.preservedFoodCapacity > 0 ? bucket.capacity / cap.preservedFoodCapacity : 0,
      capacity: bucket.capacity,
      items,
    };
  }

  const wh = cap.warehouseBuildings.find((b) => b.instanceId === buildingInstanceId);
  if (wh) {
    const shareRatio = cap.generalCapacity > 0 ? wh.capacity / cap.generalCapacity : 0;
    const { warehouseFood } = allocateFoodAcrossStorage(inventory, buildings);
    const items = {};
    for (const [id, rawQty] of Object.entries(inventory ?? {})) {
      const qty = Math.floor(Number(rawQty) || 0);
      if (qty <= 0 || isFoodResource(id)) continue;
      const share = Math.floor(qty * shareRatio);
      if (share > 0) items[id] = share;
    }
    for (const [id, qty] of Object.entries(warehouseFood)) {
      const share = Math.floor(qty * shareRatio);
      if (share > 0) items[id] = (items[id] ?? 0) + share;
    }
    return {
      buildingType: wh.buildingId === 'main' ? 'main' : 'warehouse',
      shareRatio,
      capacity: wh.capacity,
      items,
    };
  }

  return { buildingType: 'none', shareRatio: 0, capacity: 0, items: {} };
}

/**
 * Calculates total available food nutrition across edible items in storage plus fractional carry.
 *
 * @param {Record<string, number> | Map<string, number>} inventory - Item counts by resourceId.
 * @param {number} [foodCarry=0] - Leftover food fraction from multi-ration meals.
 * @returns {number} Total edible food rations available.
 */
export function calculateTotalStoredFood(inventory, foodCarry = 0) {
  const entries = inventory instanceof Map ? inventory.entries() : Object.entries(inventory ?? {});
  let total = Math.max(0, Number(foodCarry) || 0);

  for (const [resourceId, quantity] of entries) {
    if (!quantity || quantity <= 0) continue;
    const def = RESOURCES[resourceId];
    if (def?.edible && def.foodValue > 0) {
      total += quantity * def.foodValue;
    }
  }

  return Math.round(total * 1000) / 1000;
}

/**
 * Automatically feeds `foodNeeded` units from stored edible items using **Warehouse-first FEFO**:
 * 1) Consumes unpreserved overflow food sitting in the Warehouse first (highest `spoilRatePerDay` first).
 * 2) Then consumes food inside Granary buckets, draining the **highest `spoilageMultiplier`
 *    (lowest-tier Granary) first** so best-tier Granary reserves stay protected longest.
 * Multi-ration items (e.g., Cooked Meat = 3) retain leftover nutrition in `foodCarry`.
 *
 * @param {object} params
 * @param {Record<string, number>} [params.inventory={}] - Source inventory map.
 * @param {number} [params.foodCarry=0] - Existing fractional ration carry.
 * @param {number} [params.foodNeeded=0] - Total daily food rations required.
 * @param {Array<object>} [params.buildings=[]] - Placed buildings (used for Warehouse vs Granary order).
 * @returns {{
 *   inventory: Record<string, number>,
 *   foodCarry: number,
 *   consumed: Record<string, number>,
 *   foodDeficit: number,
 *   isStarving: boolean,
 * }} Updated inventory, leftover carry, consumed counts, and deficit status.
 */
export function consumeStoredFoodFEFO({
  inventory = {},
  foodCarry = 0,
  foodNeeded = 0,
  buildings = [],
} = {}) {
  if (foodNeeded < 0 || foodCarry < 0) {
    throw new RangeError('foodNeeded and foodCarry must be non-negative.');
  }

  const nextInventory = { ...inventory };
  let carry = Number(foodCarry) || 0;
  let needed = Number(foodNeeded) || 0;
  const consumed = {};

  if (carry > 0 && needed > 0) {
    const fromCarry = Math.min(carry, needed);
    carry -= fromCarry;
    needed -= fromCarry;
  }

  if (needed > 1e-9) {
    const { granaryAllocations, warehouseFood } = allocateFoodAcrossStorage(nextInventory, buildings);
    const consumePool = [];

    // Pool A: Warehouse overflow food (effective spoilageMultiplier = 1.0) — always eaten FIRST.
    for (const [id, count] of Object.entries(warehouseFood)) {
      const def = RESOURCES[id];
      if (count > 0 && def?.edible && def.foodValue > 0) {
        consumePool.push({ id, count, def, spoilageMultiplier: 1, inWarehouse: true });
      }
    }

    // Pool B: Granary food slices (eaten after Warehouse; weakest-tier Granary first).
    for (const [id, allocs] of Object.entries(granaryAllocations)) {
      const def = RESOURCES[id];
      if (!def?.edible || !(def.foodValue > 0)) continue;
      for (const alloc of allocs) {
        if (alloc.count > 0) {
          consumePool.push({
            id,
            count: alloc.count,
            def,
            spoilageMultiplier: alloc.spoilageMultiplier,
            inWarehouse: false,
          });
        }
      }
    }

    consumePool.sort(
      (a, b) =>
        Number(b.inWarehouse) - Number(a.inWarehouse) ||
        b.spoilageMultiplier - a.spoilageMultiplier ||
        (b.def.spoilRatePerDay ?? 0) - (a.def.spoilRatePerDay ?? 0) ||
        a.def.foodValue - b.def.foodValue ||
        a.id.localeCompare(b.id),
    );

    for (const slice of consumePool) {
      if (needed <= 1e-9) break;
      const availInInv = nextInventory[slice.id] ?? 0;
      const maxSlice = Math.min(slice.count, availInInv);
      if (maxSlice <= 0) continue;
      const unitsToConsume = Math.min(maxSlice, Math.ceil(needed / slice.def.foodValue));
      if (unitsToConsume <= 0) continue;

      const remaining = availInInv - unitsToConsume;
      if (remaining <= 0) {
        delete nextInventory[slice.id];
      } else {
        nextInventory[slice.id] = remaining;
      }
      consumed[slice.id] = (consumed[slice.id] ?? 0) + unitsToConsume;

      const gained = unitsToConsume * slice.def.foodValue;
      if (gained >= needed) {
        carry += gained - needed;
        needed = 0;
      } else {
        needed -= gained;
      }
    }
  }

  const normalizedCarry = carry <= 1e-9 ? 0 : Math.round(carry * 1000) / 1000;
  const foodDeficit = needed <= 1e-9 ? 0 : Math.round(needed * 1000) / 1000;

  return {
    inventory: nextInventory,
    foodCarry: normalizedCarry,
    consumed,
    foodDeficit,
    isStarving: foodDeficit > 0,
  };
}

/**
 * Applies fractional per-type daily food spoilage (`S1`), carrying partial losses across
 * days in `spoilageCarry` so small stacks do not vanish prematurely yet still converge cleanly.
 * Multi-tier Granary buckets each apply their own tier `spoilageMultiplier` strictly to the food
 * stored inside their capacity (best-tier Granary filled first with fastest-spoiling food);
 * overflow food in the Warehouse spoils at full `1.0x`.
 *
 * @param {object} params
 * @param {Record<string, number>} [params.inventory={}] - Source inventory counts.
 * @param {Record<string, number>} [params.spoilageCarry={}] - Fractional spoilage accumulators per resourceId.
 * @param {number} [params.elapsedDays=1] - Whole in-game days elapsed.
 * @param {Array<{ instanceId?: string, buildingId: string, tier?: number, level?: number, status?: string }>} [params.buildings=[]] - Placed buildings.
 * @returns {{
 *   inventory: Record<string, number>,
 *   spoilageCarry: Record<string, number>,
 *   spoiled: Record<string, number>,
 * }} Post-spoilage inventory, updated carry map, and removed item counts.
 */
export function applyDailySpoilage({
  inventory = {},
  spoilageCarry = {},
  elapsedDays = 1,
  buildings = [],
} = {}) {
  if (!Number.isFinite(elapsedDays) || elapsedDays < 0) {
    throw new RangeError('elapsedDays must be non-negative.');
  }

  const wholeDays = Math.floor(elapsedDays);
  const nextInventory = { ...inventory };
  const nextCarry = { ...spoilageCarry };
  const spoiled = {};
  if (wholeDays === 0) {
    return { inventory: nextInventory, spoilageCarry: nextCarry, spoiled };
  }

  for (let day = 0; day < wholeDays; day += 1) {
    const { granaryAllocations, warehouseFood } = allocateFoodAcrossStorage(nextInventory, buildings);
    const perishableItems = Object.entries(nextInventory)
      .filter(([id, qty]) => qty > 0 && (RESOURCES[id]?.spoilRatePerDay ?? 0) > 0)
      .map(([id]) => RESOURCES[id])
      .sort((a, b) => b.spoilRatePerDay - a.spoilRatePerDay || a.id.localeCompare(b.id));

    for (const def of perishableItems) {
      const qty = nextInventory[def.id] ?? 0;
      if (qty <= 0) continue;

      let rawDailyLoss = 0;
      if (isFoodResource(def.id)) {
        const allocs = granaryAllocations[def.id] ?? [];
        for (const alloc of allocs) {
          rawDailyLoss += alloc.count * def.spoilRatePerDay * alloc.spoilageMultiplier;
        }
        const inWh = warehouseFood[def.id] ?? 0;
        rawDailyLoss += inWh * def.spoilRatePerDay;
      } else {
        rawDailyLoss = qty * def.spoilRatePerDay;
      }

      const accumulated = (nextCarry[def.id] ?? 0) + rawDailyLoss;
      const lost = Math.min(qty, Math.floor(accumulated + 1e-9));

      if (lost > 0) {
        const remaining = qty - lost;
        spoiled[def.id] = (spoiled[def.id] ?? 0) + lost;
        if (remaining <= 0) {
          delete nextInventory[def.id];
          delete nextCarry[def.id];
          continue;
        }
        nextInventory[def.id] = remaining;
      }

      const leftoverCarry = Math.round((accumulated - lost) * 10000) / 10000;
      if (leftoverCarry > 1e-9) {
        nextCarry[def.id] = leftoverCarry;
      } else {
        delete nextCarry[def.id];
      }
    }
  }

  return { inventory: nextInventory, spoilageCarry: nextCarry, spoiled };
}

/**
 * Advances daily rat infestation based on overall average active building condition.
 * Below `RATS_BALANCE.conditionThreshold` (80%), rats grow and consume `1 food` per `10 rats/day`
 * via FEFO before overnight spoilage; above 80%, rat count decays back down to `0`.
 *
 * @param {object} params
 * @param {number} [params.rats=0]
 * @param {Array<object>} [params.buildings=[]]
 * @param {Record<string, number>} [params.inventory={}]
 * @param {number} [params.foodCarry=0]
 * @returns {{
 *   rats: number,
 *   avgCondition: number,
 *   foodNeeded: number,
 *   foodConsumed: number,
 *   inventory: Record<string, number>,
 *   foodCarry: number,
 * }}
 */
export function advanceDailyRats({
  rats = 0,
  buildings = [],
  inventory = {},
  foodCarry = 0,
} = {}) {
  const active = (buildings ?? []).filter((b) => !b.status || b.status === 'active');
  const avgCondition =
    active.length > 0
      ? active.reduce((sum, b) => sum + Math.max(0, Math.min(100, b.condition ?? 100)), 0) /
        active.length
      : 100;

  let nextRats = Math.max(0, Math.floor(Number(rats) || 0));
  if (avgCondition < RATS_BALANCE.conditionThreshold) {
    const deficit = RATS_BALANCE.conditionThreshold - avgCondition;
    const growth = Math.max(1, Math.ceil(deficit * RATS_BALANCE.growthPerDeficitPoint));
    nextRats = Math.min(RATS_BALANCE.maxRats, nextRats + growth);
  } else if (nextRats > 0) {
    const decay = Math.max(
      RATS_BALANCE.minCleanDecay,
      Math.ceil(nextRats * RATS_BALANCE.decayRateWhenClean),
    );
    nextRats = Math.max(0, nextRats - decay);
  }

  const foodNeeded = Math.floor(nextRats / RATS_BALANCE.ratsPerFood);
  if (foodNeeded <= 0) {
    return {
      rats: nextRats,
      avgCondition,
      foodNeeded: 0,
      foodConsumed: 0,
      inventory,
      foodCarry,
    };
  }

  const feed = consumeStoredFoodFEFO({
    inventory,
    foodCarry,
    foodNeeded,
    buildings,
  });
  return {
    rats: nextRats,
    avgCondition,
    foodNeeded,
    foodConsumed: Math.max(0, foodNeeded - feed.foodDeficit),
    inventory: feed.inventory,
    foodCarry: feed.foodCarry,
  };
}

/** 5-stage starvation & dehydration debuff progression table (Day 1..5+). */
export const STARVATION_DEBUFF_STAGES = Object.freeze([
  Object.freeze({ minDays: 0, id: 'healthy', label: 'Healthy', efficiencyPenalty: 0, popLossRatePerDay: 0 }),
  Object.freeze({ minDays: 1, id: 'hunger_1', label: 'Hunger I', efficiencyPenalty: 0.1, popLossRatePerDay: 0 }),
  Object.freeze({ minDays: 2, id: 'hunger_2', label: 'Hunger II', efficiencyPenalty: 0.3, popLossRatePerDay: 0 }),
  Object.freeze({ minDays: 3, id: 'hunger_3', label: 'Hunger III', efficiencyPenalty: 0.5, popLossRatePerDay: 0 }),
  Object.freeze({ minDays: 4, id: 'sickness', label: 'Sickness', efficiencyPenalty: 0.8, popLossRatePerDay: 0 }),
  Object.freeze({ minDays: 5, id: 'death', label: 'Death', efficiencyPenalty: 0.8, popLossRatePerDay: 0.1 }),
]);

/**
 * Classifies current starvation/dehydration debuff metadata for HUD badges and tooltips.
 *
 * @param {object} [params={}]
 * @param {number} [params.starvationDays=0]
 * @param {number} [params.efficiencyPenalty=0]
 * @param {number} [params.starvationPopLoss=0]
 * @param {boolean} [params.isAbandoned=false]
 * @returns {{ id: string, label: string, efficiencyPenalty: number, severity: string }}
 */
export function getStarvationStageInfo({
  starvationDays = 0,
  efficiencyPenalty = 0,
  starvationPopLoss = 0,
  isAbandoned = false,
} = {}) {
  if (isAbandoned) {
    return { id: 'abandoned', label: 'Abandoned', efficiencyPenalty: 0.8, severity: 'abandoned' };
  }
  if (starvationDays <= 0 && efficiencyPenalty <= 0 && starvationPopLoss <= 0) {
    return { id: 'healthy', label: 'Healthy', efficiencyPenalty: 0, severity: 'ok' };
  }
  if (starvationDays >= 5) {
    return { id: 'death', label: 'Death', efficiencyPenalty, severity: 'critical' };
  }
  if (efficiencyPenalty >= 0.79) {
    return { id: 'sickness', label: 'Sickness', efficiencyPenalty, severity: 'danger' };
  }
  if (efficiencyPenalty >= 0.49) {
    return { id: 'hunger_3', label: 'Hunger III', efficiencyPenalty, severity: 'warning' };
  }
  if (efficiencyPenalty >= 0.29) {
    return { id: 'hunger_2', label: 'Hunger II', efficiencyPenalty, severity: 'warning' };
  }
  if (efficiencyPenalty > 0) {
    return { id: 'hunger_1', label: 'Hunger I', efficiencyPenalty, severity: 'caution' };
  }
  return { id: 'recovering', label: 'Recovering', efficiencyPenalty: 0, severity: 'caution' };
}

/**
 * Advances daily starvation/dehydration debuffs on deficit days or recovers efficiency (+20%/day)
 * and max population (+10%/day) when fed & hydrated.
 *
 * @param {object} params
 * @param {number} [params.starvationDays=0] - Prior consecutive/adjusted deficit day counter.
 * @param {number} [params.efficiencyPenalty=0] - Current penalty fraction (0..0.8).
 * @param {number} [params.starvationPopLoss=0] - Cumulative max population slots lost to Death days.
 * @param {boolean} [params.isAbandoned=false] - Whether village has already collapsed.
 * @param {boolean} [params.hasDeficit=false] - True when food OR water fell short on the day.
 * @param {number} [params.buildingMaxPop=10] - Structural max pop capacity from active Main + Houses.
 * @param {number} [params.elapsedDays=1] - Whole in-game days to simulate.
 * @returns {{
 *   starvationDays: number,
 *   efficiencyPenalty: number,
 *   starvationPopLoss: number,
 *   effectiveMaxPop: number,
 *   isAbandoned: boolean,
 *   stage: { id: string, label: string, efficiencyPenalty: number, severity: string },
 * }} Updated affliction and effective population cap state.
 */
export function advanceStarvationState({
  starvationDays = 0,
  efficiencyPenalty = 0,
  starvationPopLoss = 0,
  isAbandoned = false,
  hasDeficit = false,
  buildingMaxPop = 10,
  elapsedDays = 1,
} = {}) {
  if (isAbandoned) {
    return {
      starvationDays,
      efficiencyPenalty: 0.8,
      starvationPopLoss: Math.max(starvationPopLoss, buildingMaxPop),
      effectiveMaxPop: 0,
      isAbandoned: true,
      stage: getStarvationStageInfo({
        starvationDays,
        efficiencyPenalty: 0.8,
        starvationPopLoss,
        isAbandoned: true,
      }),
    };
  }

  let days = starvationDays;
  let penalty = efficiencyPenalty;
  let popLoss = starvationPopLoss;
  let abandoned = false;
  const popStep = buildingMaxPop > 0 ? Math.max(1, Math.round(buildingMaxPop * 0.1)) : 0;

  for (let i = 0; i < Math.max(0, Math.floor(elapsedDays)); i += 1) {
    if (hasDeficit) {
      days += 1;
      const stagePenalty = STARVATION_DEBUFF_STAGES[Math.min(days, 5)].efficiencyPenalty;
      penalty = Math.max(penalty, stagePenalty);

      if (days >= 5 && popStep > 0) {
        popLoss = Math.min(buildingMaxPop, popLoss + popStep);
        if (buildingMaxPop - popLoss <= 0) {
          abandoned = true;
          break;
        }
      }
    } else if (penalty > 0 || popLoss > 0 || days > 0) {
      penalty = Math.max(0, Math.round((penalty - 0.2) * 100) / 100);
      popLoss = Math.max(0, popLoss - popStep);
      days = penalty === 0 && popLoss === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil(penalty * 5)));
    }
  }

  const effectiveMaxPop = abandoned ? 0 : Math.max(0, buildingMaxPop - popLoss);
  const nextAbandoned = abandoned || (days >= 5 && effectiveMaxPop <= 0);

  return {
    starvationDays: days,
    efficiencyPenalty: nextAbandoned ? 0.8 : penalty,
    starvationPopLoss: popLoss,
    effectiveMaxPop,
    isAbandoned: nextAbandoned,
    stage: getStarvationStageInfo({
      starvationDays: days,
      efficiencyPenalty: nextAbandoned ? 0.8 : penalty,
      starvationPopLoss: popLoss,
      isAbandoned: nextAbandoned,
    }),
  };
}

/**
 * Calculates total village water bowl storage across all active Cistern and Well buildings.
 *
 * @param {Array<{ buildingId: string, tier?: number, level?: number, status?: string }>} buildings - Placed buildings.
 * @returns {number} Total water bowl storage capacity.
 */
export function calculateWaterCapacity(buildings) {
  let total = 0;

  for (const instance of buildings ?? []) {
    // Buildings under construction do not expand village water reserves yet.
    if (instance.status && instance.status !== 'active') continue;
    const def = BUILDINGS[instance.buildingId];
    if (!def) continue;
    const tier = instance.tier ?? def.tier;
    const maxLv = getBuildingTierConfig(def.id, tier).maxLevel;
    const level = Math.max(1, Math.min(instance.level ?? 1, maxLv));

    if (tier === 1 && Array.isArray(def.waterCapacityByLevel) && def.waterCapacityByLevel.length > 0) {
      const idx = Math.min(level - 1, def.waterCapacityByLevel.length - 1);
      total += def.waterCapacityByLevel[idx];
    } else if (def.waterTierBases) {
      total += calculateTierLevelValue(def.waterTierBases, tier, level, maxLv);
    } else if (def.waterCapacity > 0) {
      total += def.waterCapacity * level;
    }
  }

  return total;
}

/**
 * Resolves unit training resource cost dynamically (`gatherer`/`builder` remain free to avoid
 * Returns the resource training cost for a unit given unlocked technologies and gear state.
 * Combat units with independent `gearSlots` dynamically sum `baseTrainingCost` + active
 * weapon, shield, and armor material costs (Option A + A2).
 *
 * @param {string} unitId
 * @param {string[] | Set<string>} [unlockedTechs=[]]
 * @param {Record<string, number>} [unitTiers={}] - Legacy active unit equipment tiers keyed by unitId.
 * @param {Record<string, object> | null} [unitGear=null] - Per-unit `{ weapon, shield, armor }` gear state.
 * @param {Record<string, number> | null} [units=null] - Current owned unit counts keyed by unitId.
 * @returns {Record<string, number>} Resource requirements keyed by resourceId.
 */
export function getUnitTrainingCost(
  unitId,
  unlockedTechs = [],
  unitTiers = {},
  unitGear = null,
  units = null,
) {
  const def = UNITS[unitId];
  if (!def) return {};
  const unlocked = unlockedTechs instanceof Set ? unlockedTechs : new Set(unlockedTechs);

  if (unitId === 'hunter') {
    return unlocked.has('stone_tools')
      ? { sticks: 2, small_stones: 1 }
      : { sticks: 2 };
  }

  if (def.gearSlots) {
    let gear;
    if (unitGear && unitGear[unitId] && (units?.[unitId] ?? 1) > 0) {
      gear = unitGear[unitId];
    } else if (units && (units[unitId] ?? 0) === 0) {
      gear = getBestUnlockedUnitGear(unitId, unlocked);
    } else if (unitTiers && unitTiers[unitId] !== undefined && !unitGear) {
      gear = deriveUnitGearFromTier(unitId, unitTiers[unitId]);
    } else {
      gear = getBestUnlockedUnitGear(unitId, unlocked);
    }
    return getUnitGearTrainingCost(unitId, gear);
  }

  return def.trainingCost ?? {};
}

/**
 * Distributes famine population losses equally by removing whole units starting from
 * the role carrying the highest current population (`count * popCost`, tie-breaking
 * `gatherer` -> `hunter` -> `builder`). Never removes fractional ("half") units.
 *
 * @param {Record<string, number>} [units={}] - Current unit counts keyed by unitId.
 * @param {number} [excessPopToTrim=0] - Population slots above `effectiveMaxPop` to trim.
 * @param {Record<string, number>} [unitPopCosts={}] - Optional popCost overrides keyed by unitId.
 * @returns {{
 *   units: Record<string, number>,
 *   trimmedTotal: number,
 *   trimmedByUnit: Record<string, number>,
 * }} Post-trim unit counts and casualty summary.
 */
export function trimUnitsBalanced(units = {}, excessPopToTrim = 0, unitPopCosts = {}) {
  const nextUnits = { ...units };
  const trimmedByUnit = {};
  let trimmedTotal = 0;
  let remaining = Math.max(0, Math.floor(excessPopToTrim));

  const baseOrder = ['gatherer', 'hunter', 'builder'];
  const extraIds = Object.keys(nextUnits).filter((id) => !baseOrder.includes(id));
  const candidateOrder = [...baseOrder, ...extraIds];

  while (remaining > 0) {
    const activeIds = candidateOrder.filter((unitId) => (nextUnits[unitId] ?? 0) > 0);
    if (activeIds.length === 0) break;

    const getPopCost = (unitId) => unitPopCosts?.[unitId] ?? UNITS[unitId]?.popCost ?? 1;

    // Prefer whole units whose popCost fits within remaining excess; fall back to any active role so partial units never occur.
    const fittingIds = activeIds.filter((unitId) => getPopCost(unitId) <= remaining);
    const pool = fittingIds.length > 0 ? fittingIds : activeIds;

    let picked = pool[0];
    let highestPop = (nextUnits[picked] ?? 0) * getPopCost(picked);

    for (let i = 1; i < pool.length; i += 1) {
      const unitId = pool[i];
      const rolePop = (nextUnits[unitId] ?? 0) * getPopCost(unitId);
      if (rolePop > highestPop) {
        highestPop = rolePop;
        picked = unitId;
      }
    }

    nextUnits[picked] -= 1;
    trimmedByUnit[picked] = (trimmedByUnit[picked] ?? 0) + 1;
    trimmedTotal += 1;
    remaining = Math.max(0, remaining - getPopCost(picked));
  }

  return { units: nextUnits, trimmedTotal, trimmedByUnit };
}

/**
 * Calculates total maximum village population from active Main + House buildings.
 *
 * @param {Array<{ buildingId: string, level?: number, status?: string }>} buildings - Placed buildings.
 * @returns {number} Maximum available population slots.
 */
export function calculateMaxPopulation(buildings) {
  let maxPop = 0;

  for (const instance of buildings ?? []) {
    // Unfinished buildings under construction do not grant housing capacity yet.
    if (instance.status && instance.status !== 'active') continue;
    const def = BUILDINGS[instance.buildingId];
    if (!def) continue;
    const tier = instance.tier ?? def.tier;
    const maxLv = getBuildingTierConfig(def.id, tier).maxLevel;
    const level = Math.max(1, Math.min(instance.level ?? 1, maxLv));

    if (def.popTierBases) {
      maxPop += calculateTierLevelValue(def.popTierBases, tier, level, maxLv);
    } else if (def.popBonusPerLevel > 0) {
      maxPop += def.popBonusPerLevel * level;
    }
  }

  return maxPop;
}

/**
 * Calculates combined Market transport unit capacity (`caravan` + `wagon`) across active Markets.
 *
 * @param {Array<{ buildingId: string, tier?: number, level?: number, status?: string }>} buildings
 * @returns {number} Maximum transport units supported.
 */
export function calculateMarketTransportCap(buildings = []) {
  let cap = 0;
  for (const instance of buildings ?? []) {
    if (instance.status && instance.status !== 'active') continue;
    if (instance.buildingId !== 'market') continue;
    const def = BUILDINGS.market;
    const tier = instance.tier ?? def.tier;
    const maxLv = getBuildingTierConfig('market', tier).maxLevel;
    cap += calculateTierLevelValue(def.transportCapTierBases, tier, instance.level ?? 1, maxLv);
  }
  return cap;
}

/**
 * Counts owned plus currently recruiting `caravan` and `wagon` transport units.
 *
 * @param {Record<string, number>} [units={}]
 * @param {Array<object>} [tasks=[]]
 * @returns {number}
 */
export function getActiveTransportUnitCount(units = {}, tasks = []) {
  let total = Math.max(0, Math.floor(units?.caravan ?? 0)) + Math.max(0, Math.floor(units?.wagon ?? 0));
  for (const task of tasks ?? []) {
    if (
      task?.kind === 'train_unit' &&
      !task.resolvedTrain &&
      (task.unitId === 'caravan' || task.unitId === 'wagon')
    ) {
      total += Math.max(1, Math.floor(task.quantity ?? 1));
    }
  }
  return total;
}

/**
 * Calculates active used population across trained units, building workers, and in-progress recruits.
 * Daily survival scales with `popUsed`, not unused `popCapacity`.
 *
 * @param {object} params - Village population inputs.
 * @param {Record<string, number>} [params.units={}] - Unit counts keyed by unitId.
 * @param {Array<{ buildingId: string, status?: string }>} [params.buildings=[]] - Village buildings.
 * @param {Array<object>} [params.tasks=[]] - Active tasks reserving population (unit recruitment queues).
 * @returns {number} Total `popUsed`.
 */
export function calculatePopUsed({ units = {}, buildings = [], tasks = [] } = {}) {
  let total = 0;

  for (const [unitId, count] of Object.entries(units)) {
    if (count <= 0) continue;
    const def = UNITS[unitId];
    if (!def) {
      throw new Error(`Unknown unitId "${unitId}" in unit counts.`);
    }
    total += count * def.popCost;
  }

  for (const instance of buildings) {
    if (instance.status && instance.status !== 'active') continue;
    const def = BUILDINGS[instance.buildingId];
    if (!def) continue;
    total += getBuildingWorkersRequired(
      instance.buildingId,
      instance.tier ?? def.tier,
      instance.level ?? 1,
    );
  }

  for (const task of tasks ?? []) {
    if (task?.kind === 'train_unit' && !task.resolvedTrain) {
      const def = UNITS[task.unitId];
      if (def) {
        total += Math.max(1, task.quantity ?? 1) * def.popCost;
      }
    }
  }

  return total;
}

/**
 * Lazily evaluates food and water consumption over `elapsedDays` using `popUsed`.
 * At spawn with 0 active units/workers (`popUsed === 0`), daily drain is 0.
 *
 * @param {object} params - Survival calculation inputs.
 * @param {number} params.popUsed - Active used population consuming rations.
 * @param {number} params.food - Available food count.
 * @param {number} params.water - Available water bowls.
 * @param {number} [params.elapsedDays=1] - Elapsed in-game days (whole or fractional).
 * @returns {{
 *   foodNeeded: number,
 *   waterNeeded: number,
 *   foodRemaining: number,
 *   waterRemaining: number,
 *   foodDeficit: number,
 *   waterDeficit: number,
 *   isStarving: boolean,
 *   isDehydrated: boolean,
 * }} Post-consumption sustenance state.
 */
export function calculateDailySurvival({ popUsed, food, water, elapsedDays = 1 }) {
  if (popUsed < 0 || food < 0 || water < 0 || elapsedDays < 0) {
    throw new RangeError('Daily survival inputs must be non-negative.');
  }

  const foodNeeded = popUsed * elapsedDays;
  const waterNeeded = popUsed * elapsedDays;
  const foodRemaining = Math.max(0, food - foodNeeded);
  const waterRemaining = Math.max(0, water - waterNeeded);
  const foodDeficit = Math.max(0, foodNeeded - food);
  const waterDeficit = Math.max(0, waterNeeded - water);

  return {
    foodNeeded,
    waterNeeded,
    foodRemaining,
    waterRemaining,
    foodDeficit,
    waterDeficit,
    isStarving: foodDeficit > 0,
    isDehydrated: waterDeficit > 0,
  };
}

/**
 * Computes physical Euclidean distance in kilometers between two grid coordinates.
 *
 * @param {{ x: number, y: number }} from - Origin tile coordinates.
 * @param {{ x: number, y: number }} to - Target tile coordinates.
 * @param {number} [tileDistanceKm=0.5] - Kilometers per tile (default 500m territory tile).
 * @returns {number} Distance in kilometers.
 */
export function calculateTileDistanceKm(from, to, tileDistanceKm = TERRITORY_TILE_DISTANCE_KM) {
  return Math.hypot(to.x - from.x, to.y - from.y) * tileDistanceKm;
}

/**
 * Computes multiplicative duration scaling for crafting, recruiting, research, and breeding:
 * `baseHours * (0.85 ** tierDelta) * (0.90 ** levelDelta) * (isCapital ? 1 / 1.15 : 1)`,
 * clamped safely above `minDurationFactor * baseHours`.
 *
 * @param {object} params
 * @param {number} params.baseHours - Base duration in in-game hours.
 * @param {number} [params.buildingTier=1] - Active building tier.
 * @param {number} [params.minTier=1] - Minimum tier unlocking this action.
 * @param {number} [params.buildingLevel=1] - Active building level within tier.
 * @param {boolean} [params.isCapital=false] - Whether village has Capital promotion speed bonus.
 * @returns {number} Scaled duration in in-game hours.
 */
export function calculateScaledActionHours({
  baseHours,
  buildingTier = 1,
  minTier = 1,
  buildingLevel = 1,
  isCapital = false,
}) {
  if (!Number.isFinite(baseHours) || baseHours <= 0) return 0;
  const tierDelta = Math.max(0, Math.floor((buildingTier ?? 1) - (minTier ?? 1)));
  const levelDelta = Math.max(0, Math.floor((buildingLevel ?? 1) - 1));
  const tierFactor = SPEED_BALANCE.tierDurationStep ** tierDelta;
  const levelFactor = SPEED_BALANCE.levelDurationStep ** levelDelta;
  const capitalFactor = isCapital ? 1 / SPEED_BALANCE.capitalSpeedMultiplier : 1;
  const rawFactor = tierFactor * levelFactor * capitalFactor;
  const clampedFactor = Math.max(SPEED_BALANCE.minDurationFactor, rawFactor);
  return Math.round(baseHours * clampedFactor * 10000) / 10000;
}

/**
 * Computes deterministic material cost for upgrading an active building from `level` to `nextLevel`
 * within its current Tier (`round(tierCfg.cost * 0.5 * nextLevel)`, min 1, no double-tier scaling).
 *
 * @param {string} buildingId
 * @param {number} [tier]
 * @param {number} [nextLevel=2]
 * @returns {Record<string, number>} Required upgrade resources.
 */
export function calculateLevelUpgradeCost(buildingId, tier, nextLevel = 2) {
  const def = BUILDINGS[buildingId];
  if (!def) return {};
  const t = Number(tier ?? def.tier) || def.tier;
  const tierCfg = getBuildingTierConfig(buildingId, t);
  const baseCost = tierCfg?.cost ?? def.cost ?? {};
  const mult = BUILDING_SCALING_BALANCE.levelCostFactor * Math.max(1, nextLevel);
  return Object.fromEntries(
    Object.entries(baseCost).map(([id, q]) => [id, Math.max(1, Math.round(q * mult))]),
  );
}

/**
 * Computes deterministic build duration (in-game hours) for upgrading an active building to `nextLevel`
 * within its current Tier (`tierCfg.buildTimeHours * 0.5 * nextLevel`).
 *
 * @param {string} buildingId
 * @param {number} [tier]
 * @param {number} [nextLevel=2]
 * @returns {number} Upgrade duration in in-game hours.
 */
export function calculateLevelUpgradeTimeHours(buildingId, tier, nextLevel = 2) {
  const def = BUILDINGS[buildingId];
  if (!def) return 1;
  const t = Number(tier ?? def.tier) || def.tier;
  const tierCfg = getBuildingTierConfig(buildingId, t);
  const baseHours = tierCfg?.buildTimeHours ?? def.buildTimeHours ?? 1;
  return Math.round(baseHours * BUILDING_SCALING_BALANCE.levelTimeFactor * Math.max(1, nextLevel) * 1000) / 1000;
}

/**
 * Computes deterministic round-trip construction timestamps for a building.
 * Builders travel MAIN -> tile, construct for tier/Hammer/Capital-scaled `buildTimeHours`,
 * then stay locked on the return trip tile -> MAIN before becoming available again.
 *
 * @param {object} params - Build timing parameters.
 * @returns {{
 *   distanceKm: number,
 *   oneWayTravelMs: number,
 *   buildMs: number,
 *   arrivesAtMs: number,
 *   completedAtMs: number,
 *   builderAvailableAtMs: number,
 * }} Construction lifecycle timestamps in real milliseconds.
 */
export function calculateBuildTimestamps({
  from = { x: 12, y: 12 },
  to,
  buildingId,
  tier,
  buildTimeHours,
  nowMs = 0,
  speedKmPerHour = UNITS.builder.speedKmPerHour,
  unlockedTechs = STARTER_UNLOCKED_TECHS,
  activeMythicSteel = null,
  isCapital = false,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
}) {
  const def = BUILDINGS[buildingId];
  if (!def) {
    throw new Error(`Unknown buildingId "${buildingId}".`);
  }

  const tierCfg = getBuildingTierConfig(buildingId, tier ?? def.tier);
  const rawHours = buildTimeHours ?? tierCfg.buildTimeHours ?? def.buildTimeHours;
  const hammerMult = SPEED_BALANCE.hammerBuildSpeedEnabled
    ? (getBestUnlockedTool(unlockedTechs, 'hammer', activeMythicSteel)?.modifiers?.workSpeedMultiplier ?? 1)
    : 1;
  const capitalMult = isCapital ? SPEED_BALANCE.capitalSpeedMultiplier : 1;
  const efficiencyMult = Math.max(0.2, 1 - efficiencyPenalty);
  const safeTravelMult = Math.max(0.2, Number(travelSpeedMult) || 1);

  const distanceKm = calculateTileDistanceKm(from, to);
  const oneWayTravelMs = Math.round(
    (distanceKm / (speedKmPerHour * efficiencyMult * safeTravelMult)) * REAL_MS_PER_INGAME_HOUR,
  );
  const buildMs = Math.round(
    (rawHours / (efficiencyMult * hammerMult * capitalMult)) * REAL_MS_PER_INGAME_HOUR,
  );
  const arrivesAtMs = nowMs + oneWayTravelMs;
  const completedAtMs = arrivesAtMs + buildMs;

  return {
    distanceKm,
    oneWayTravelMs,
    buildMs,
    arrivesAtMs,
    completedAtMs,
    builderAvailableAtMs: completedAtMs + oneWayTravelMs,
  };
}

/**
 * Selects the highest-tier unlocked tool technology matching `toolType`.
 * Workers always benefit automatically without equipping tool items.
 *
 * @param {string[] | Set<string>} [unlockedTechs=STARTER_UNLOCKED_TECHS] - Player unlocked tech IDs.
 * @param {string} [toolType='general'] - Tool specialization ('general' in Stone Age).
 * @returns {Readonly<object> | null} Highest-tier unlocked tool tech node, or null if none.
 */
export function getBestUnlockedTool(
  unlockedTechs = STARTER_UNLOCKED_TECHS,
  toolType = 'general',
  activeMythicSteel = null,
) {
  let best = null;
  const unlockedSet = unlockedTechs instanceof Set ? unlockedTechs : new Set(unlockedTechs ?? []);

  for (const techId of unlockedSet) {
    const tech = TECHNOLOGIES[techId];
    if (!tech || tech.category !== 'tool' || tech.toolType !== toolType) continue;
    if (!best || tech.tier > best.tier) {
      best = tech;
    }
  }

  const mythicSpec = activeMythicSteel ? MYTHIC_STEEL_SPECS[activeMythicSteel] : null;
  if (best && mythicSpec && best.age === 'steel' && unlockedSet.has(mythicSpec.techId)) {
    return Object.freeze({
      ...best,
      mythicSteel: mythicSpec.id,
      name: `${mythicSpec.name} ${best.name.replace(/^Steel\s+/, '')}`,
      modifiers: mythicSpec.toolModifiers,
    });
  }

  return best;
}

/**
 * Checks whether a technology branch's gameplay trigger condition has been satisfied.
 *
 * @param {string} techId - Technology node identifier.
 * @param {object} [progress={}] - Observed player/village progression metrics.
 * @param {Array<{ buildingId: string, status?: string }>} [progress.builtBuildings=[]] - Active/placed buildings.
 * @param {Record<string, number>} [progress.craftedCounts={}] - Lifetime or trigger craft counts by itemId.
 * @returns {boolean} True when the technology's branch trigger condition is met.
 * @throws {Error} When `techId` does not exist in `TECHNOLOGIES`.
 */
export function isTechTriggerSatisfied(
  techId,
  { builtBuildings = [], craftedCounts = {}, unlockedBlueprints = [] } = {},
) {
  const tech = TECHNOLOGIES[techId];
  if (!tech) {
    throw new Error(`Unknown techId "${techId}".`);
  }

  const trigger = tech.unlockTrigger;
  if (trigger.type === 'starter') return true;

  if (trigger.type === 'blueprint') {
    return (unlockedBlueprints ?? []).includes(trigger.blueprintId);
  }

  if (trigger.type === 'build') {
    const requiredBuildingTier = AGE_TIERS[tech.age] ?? 1;
    const equivalentIds =
      trigger.buildingId === 'smithy'
        ? ['smithy', 'forge']
        : trigger.buildingId === 'firepit'
          ? ['firepit', 'smokehouse']
          : trigger.buildingId === 'kiln'
            ? ['kiln', 'forge']
            : [trigger.buildingId];
    const activeMatches = builtBuildings.filter(
      (b) =>
        equivalentIds.includes(b.buildingId) &&
        (!b.status || b.status === 'active') &&
        (b.tier ?? BUILDINGS[b.buildingId]?.tier ?? 1) >=
        (trigger.buildingId === 'smithy' && requiredBuildingTier >= 3 ? requiredBuildingTier : 1),
    ).length;
    return activeMatches >= (trigger.count ?? 1);
  }

  if (trigger.type === 'craft') {
    return (craftedCounts[trigger.itemId] ?? 0) >= (trigger.count ?? 1);
  }

  return false;
}

/**
 * Validates whether a building can be constructed or upgraded given Main Tier, unlocked techs, & blueprints.
 * Existing higher-tier buildings remain intact when Main is downgraded, but cannot upgrade
 * further until Main advances back to >= their tier. Newly constructed buildings automatically spawn
 * at Main's current Age tier (capped by `def.maxTier`), so their relative display tier equals `MainTier - def.tier + 1`.
 *
 * @param {object} params - Validation inputs.
 * @param {string} params.buildingId - Target building template ID.
 * @param {number} [params.currentLevel=0] - 0 for new construction, >=1 for existing building.
 * @param {number} [params.targetLevel=1] - Desired post-build/upgrade level.
 * @param {number} [params.buildingTier] - Existing instance tier (defaults to template base tier).
 * @param {number} [params.mainTier=1] - Current Age Tier of the village's Main building.
 * @param {string[] | Set<string>} [params.unlockedTechs=STARTER_UNLOCKED_TECHS] - Player unlocked tech IDs.
 * @param {string[] | Set<string>} [params.unlockedBlueprints=[]] - Player unlocked Ruin blueprint IDs.
 * @param {number | null} [params.targetTier=null] - Optional requested starting Tier for new construction (`def.tier..mainTier`).
 * @returns {{ allowed: boolean, reason: string | null, spawnTier: number, spawnDisplayTier: number }} Permission and resulting tier.
 */
export function canBuildOrUpgradeBuilding({
  buildingId,
  currentLevel = 0,
  targetLevel = 1,
  buildingTier,
  targetTier = null,
  mainTier = 1,
  unlockedTechs = STARTER_UNLOCKED_TECHS,
  unlockedBlueprints = [],
}) {
  const def = BUILDINGS[buildingId];
  if (!def) {
    throw new Error(`Unknown buildingId "${buildingId}".`);
  }

  const unlockedSet = new Set(unlockedTechs ?? []);
  const blueprintSet = new Set(unlockedBlueprints ?? []);
  const minTier = def.tier ?? 1;
  const maxBuildingTier = def.maxTier ?? 5;

  let effectiveTier =
    currentLevel === 0
      ? Math.min(maxBuildingTier, Math.max(minTier, mainTier))
      : (buildingTier ?? minTier);

  if (currentLevel === 0 && targetTier !== null && targetTier !== undefined) {
    const reqTier = Math.floor(Number(targetTier));
    if (!Number.isFinite(reqTier) || reqTier < minTier) {
      return {
        allowed: false,
        reason: `Minimum tier is Tier ${minTier}.`,
        spawnTier: minTier,
        spawnDisplayTier: 1,
      };
    }
    if (reqTier > maxBuildingTier) {
      return {
        allowed: false,
        reason: `Maximum tier is Tier ${maxBuildingTier}.`,
        spawnTier: maxBuildingTier,
        spawnDisplayTier: Math.max(1, maxBuildingTier - minTier + 1),
      };
    }
    if (reqTier > mainTier) {
      return {
        allowed: false,
        reason: `Requires Main Tier ${reqTier}.`,
        spawnTier: reqTier,
        spawnDisplayTier: Math.max(1, reqTier - minTier + 1),
      };
    }
    effectiveTier = reqTier;
  }

  const spawnDisplayTier = Math.max(1, effectiveTier - minTier + 1);
  const tierConfig = getBuildingTierConfig(buildingId, effectiveTier);

  if (currentLevel === 0) {
    if (!def.buildable) {
      return {
        allowed: false,
        reason: 'Building is not constructible.',
        spawnTier: effectiveTier,
        spawnDisplayTier,
      };
    }
    if (mainTier < minTier) {
      return {
        allowed: false,
        reason: `Requires Main Tier ${minTier}.`,
        spawnTier: effectiveTier,
        spawnDisplayTier,
      };
    }
  } else if (mainTier < effectiveTier || mainTier < minTier) {
    return {
      allowed: false,
      reason: 'Cannot upgrade while Main is downgraded below building tier.',
      spawnTier: effectiveTier,
      spawnDisplayTier,
    };
  }

  if (def.requiredBlueprint && !blueprintSet.has(def.requiredBlueprint)) {
    return {
      allowed: false,
      reason: `Requires Ruin blueprint: ${def.requiredBlueprint}.`,
      spawnTier: effectiveTier,
      spawnDisplayTier,
    };
  }

  const missingTech = def.requiredTechs.find((techId) => !unlockedSet.has(techId));
  if (missingTech) {
    return {
      allowed: false,
      reason: `Requires technology: ${missingTech}.`,
      spawnTier: effectiveTier,
      spawnDisplayTier,
    };
  }

  if (currentLevel === 0) {
    if (targetLevel < 1 || targetLevel > tierConfig.maxLevel) {
      return {
        allowed: false,
        reason: `Invalid level ${targetLevel} (max ${tierConfig.maxLevel}).`,
        spawnTier: effectiveTier,
        spawnDisplayTier,
      };
    }
  } else if (targetLevel <= currentLevel || targetLevel > tierConfig.maxLevel) {
    return {
      allowed: false,
      reason: `Invalid upgrade target level ${targetLevel} from ${currentLevel} (max ${tierConfig.maxLevel}).`,
      spawnTier: effectiveTier,
      spawnDisplayTier,
    };
  }

  return { allowed: true, reason: null, spawnTier: effectiveTier, spawnDisplayTier };
}

/**
 * Resolves how many parallel craft lanes a building operates (`1` T1–T3, `2` Iron T4, `3` Steel T5).
 * Training-only structures (`barracks`, `market`, `port`) remain `1` sequential line.
 *
 * @param {string} buildingId - Building template identifier.
 * @param {number} [buildingTier=1] - Current building Tier (`1..5`).
 * @returns {number} Parallel craft processing line count (`1 | 2 | 3`).
 */
export function getBuildingCraftLines(buildingId, buildingTier = 1) {
  const def = BUILDINGS[buildingId];
  if (!def?.craftsRecipes || def.craftsRecipes.length === 0) {
    return 1;
  }
  const tier = Math.max(1, Math.min(5, Math.floor(Number(buildingTier) || 1)));
  return CRAFT_LINES_BY_TIER[tier] ?? 1;
}

/**
 * Evaluates a village Main Age Tier transition (`downgrade` is free; `upgrade` always costs
 * normal materials and builder time once unlocked by Age trigger tech). Enforces max 1 upgraded Capital (Tier 5).
 *
 * @param {object} params - Main tier transition inputs.
 * @param {number} params.currentMainTier - Current village Main Tier (1..5).
 * @param {number} params.targetMainTier - Desired village Main Tier (1..5).
 * @param {string[] | Set<string>} [params.unlockedTechs=STARTER_UNLOCKED_TECHS] - Player unlocked tech IDs.
 * @param {boolean} [params.hasExistingCapital=false] - Whether player already owns a Tier 5 Capital.
 * @returns {{
 *   allowed: boolean,
 *   direction: 'upgrade' | 'downgrade' | 'none',
 *   isFree: boolean,
 *   cost: Record<string, number>,
 *   buildTimeHours: number,
 *   buildersRequired: number,
 *   targetAge: string | null,
 *   reason: string | null,
 * }} Transition rules and costs.
 * @throws {RangeError} When either tier is outside 1..5.
 */
export function getMainTierChangeRule({
  currentMainTier,
  targetMainTier,
  unlockedTechs = STARTER_UNLOCKED_TECHS,
}) {
  if (
    !Number.isInteger(currentMainTier) ||
    currentMainTier < 1 ||
    currentMainTier > AGES.length ||
    !Number.isInteger(targetMainTier) ||
    targetMainTier < 1 ||
    targetMainTier > AGES.length
  ) {
    throw new RangeError(
      `Main tiers must be integers 1..${AGES.length}, got ${currentMainTier} -> ${targetMainTier}.`,
    );
  }

  if (targetMainTier === currentMainTier) {
    return {
      allowed: false,
      direction: 'none',
      isFree: false,
      cost: {},
      buildTimeHours: 0,
      buildersRequired: 0,
      targetAge: AGES[targetMainTier - 1],
      reason: 'Main is already at target tier.',
    };
  }

  if (targetMainTier < currentMainTier) {
    return {
      allowed: false,
      direction: 'downgrade',
      isFree: false,
      cost: {},
      buildTimeHours: 0,
      buildersRequired: 0,
      targetAge: AGES[targetMainTier - 1],
      reason: 'Tier downgrade is disabled. Construct earlier-tier buildings directly from the Build menu.',
    };
  }

  if (targetMainTier !== currentMainTier + 1) {
    return {
      allowed: false,
      direction: 'upgrade',
      isFree: false,
      cost: {},
      buildTimeHours: 0,
      buildersRequired: 0,
      targetAge: AGES[targetMainTier - 1],
      reason: 'Main must upgrade one tier at a time.',
    };
  }

  const upgradeDef = BUILDINGS.main.tierUpgrades?.[targetMainTier];
  if (!upgradeDef) {
    return {
      allowed: false,
      direction: 'upgrade',
      isFree: false,
      cost: {},
      buildTimeHours: 0,
      buildersRequired: 0,
      targetAge: AGES[targetMainTier - 1],
      reason: `Tier ${targetMainTier} upgrade is not yet unlocked in this stage.`,
    };
  }

  const unlockedSet = new Set(unlockedTechs ?? []);
  const missingTech = upgradeDef.requiredTechs.find((techId) => !unlockedSet.has(techId));
  if (missingTech) {
    return {
      allowed: false,
      direction: 'upgrade',
      isFree: false,
      cost: upgradeDef.cost,
      buildTimeHours: upgradeDef.buildTimeHours,
      buildersRequired: upgradeDef.buildersRequired,
      targetAge: upgradeDef.targetAge,
      reason: `Requires technology: ${missingTech}.`,
    };
  }

  return {
    allowed: true,
    direction: 'upgrade',
    isFree: false,
    cost: upgradeDef.cost,
    buildTimeHours: upgradeDef.buildTimeHours,
    buildersRequired: upgradeDef.buildersRequired,
    targetAge: upgradeDef.targetAge,
    reason: null,
  };
}

/**
 * Evaluates whether a Tier 5 (Steel Age) settlement can be promoted to the player's
 * Capital (`7x7` / `49`-tile City Zone + `+15%` global build/craft/recruit/research speed).
 * Steel Age (`Main` Tier 5) is available to every settlement; manual Capital Promotion is capped at 1.
 *
 * @param {object} params
 * @returns {{
 *   allowed: boolean,
 *   canAfford: boolean,
 *   cost: Record<string, number>,
 *   buildTimeHours: number,
 *   cityZoneTiles: number,
 *   speedMultiplier: number,
 *   reason: string | null,
 * }}
 */
export function getCapitalPromotionRule({
  mainTier = 1,
  isCapital = false,
  unlockedTechs = STARTER_UNLOCKED_TECHS,
  hasExistingCapital = false,
  inventory = {},
}) {
  const cfg = CAPITAL_PROMOTION_BALANCE;
  const unlockedSet = new Set(unlockedTechs ?? []);
  const canAfford = Object.entries(cfg.cost).every(([id, q]) => (inventory?.[id] ?? 0) >= q);

  let reason = null;
  if (isCapital) {
    reason = 'Settlement is already your Capital.';
  } else if (hasExistingCapital) {
    reason = 'You already own a promoted Capital (max 1).';
  } else if (mainTier < cfg.requiredMainTier) {
    reason = `Requires Main Tier ${cfg.requiredMainTier} (Steel Age) first.`;
  } else {
    const missingTech = cfg.requiredTechs.find((t) => !unlockedSet.has(t));
    if (missingTech) {
      reason = `Requires technology: ${missingTech}.`;
    } else if (!canAfford) {
      reason = 'Insufficient resources for Capital promotion.';
    }
  }

  return {
    allowed: reason === null,
    canAfford,
    cost: cfg.cost,
    buildTimeHours: cfg.buildTimeHours,
    cityZoneTiles: cfg.cityZoneTiles,
    speedMultiplier: cfg.speedMultiplier,
    reason,
  };
}

/**
 * Computes round-trip timestamps for unit field actions (gather, collect_water, hunt),
 * scaling base work duration by the best unlocked tool technology.
 *
 * @param {object} params - Action timing inputs.
 * @param {{ x: number, y: number }} [params.from={ x: 12, y: 12 }] - Main village tile.
 * @param {{ x: number, y: number }} params.to - Target action tile.
 * @param {string} params.unitId - Dispatched unit ID.
 * @param {number} [params.workDurationHours] - Optional work time override in in-game hours.
 * @param {string[] | Set<string>} [params.unlockedTechs=STARTER_UNLOCKED_TECHS] - Player unlocked techs.
 * @param {number} [params.nowMs=0] - Real-time epoch timestamp when dispatched.
 * @param {number} [params.efficiencyPenalty=0] - Active village hunger/sickness penalty fraction (0..0.8).
 * @returns {{
 *   distanceKm: number,
 *   oneWayTravelMs: number,
 *   workMs: number,
 *   arrivesAtMs: number,
 *   workCompletedAtMs: number,
 *   returnsAtMs: number,
 * }} Action lifecycle timestamps in real milliseconds.
 */
export function calculateUnitActionTimestamps({
  from = { x: 12, y: 12 },
  to,
  unitId,
  workDurationHours,
  unlockedTechs = STARTER_UNLOCKED_TECHS,
  activeMythicSteel = null,
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
}) {
  const unitDef = UNITS[unitId];
  if (!unitDef) {
    throw new Error(`Unknown unitId "${unitId}".`);
  }

  const efficiencyMult = Math.max(0.2, 1 - efficiencyPenalty);
  const safeTravelMult = Math.max(0.2, Number(travelSpeedMult) || 1);
  const bestTool = getBestUnlockedTool(unlockedTechs, 'general', activeMythicSteel);
  const speedMult = bestTool?.modifiers?.workSpeedMultiplier ?? 1.0;
  const hours =
    (workDurationHours !== undefined
      ? workDurationHours
      : unitDef.workDurationHours / speedMult) / efficiencyMult;

  const distanceKm = calculateTileDistanceKm(from, to);
  const oneWayTravelMs = Math.round(
    (distanceKm / (unitDef.speedKmPerHour * efficiencyMult * safeTravelMult)) * REAL_MS_PER_INGAME_HOUR,
  );
  const workMs = Math.round(hours * REAL_MS_PER_INGAME_HOUR);
  const arrivesAtMs = nowMs + oneWayTravelMs;
  const workCompletedAtMs = arrivesAtMs + workMs;

  return {
    distanceKm,
    oneWayTravelMs,
    workMs,
    arrivesAtMs,
    workCompletedAtMs,
    returnsAtMs: workCompletedAtMs + oneWayTravelMs,
  };
}

/**
 * Computes round-trip timestamps for a multi-unit team (`e.g. 2 Gatherers + 1 Hunter`),
 * marching together at the slowest active unit's movement speed.
 *
 * @param {object} params - Team dispatch parameters.
 * @param {{ x: number, y: number }} [params.from={ x: 12, y: 12 }] - Main village tile.
 * @param {{ x: number, y: number }} params.to - Target action tile.
 * @param {Record<string, number>} [params.units={}] - Unit counts in the team (`{ gatherer, hunter }`).
 * @param {number} [params.workDurationHours] - Optional work duration override in in-game hours.
 * @param {string[] | Set<string>} [params.unlockedTechs=STARTER_UNLOCKED_TECHS] - Player unlocked techs.
 * @param {number} [params.nowMs=0] - Virtual clock timestamp when dispatched.
 * @param {number} [params.efficiencyPenalty=0] - Active village hunger/sickness penalty fraction (0..0.8).
 * @returns {{
 *   distanceKm: number,
 *   teamSpeedKmPerHour: number,
 *   oneWayTravelMs: number,
 *   workMs: number,
 *   arrivesAtMs: number,
 *   workCompletedAtMs: number,
 *   returnsAtMs: number,
 * }} Synchronized team lifecycle timestamps in virtual milliseconds.
 * @throws {RangeError} When team contains zero units.
 */
export function calculateTeamActionTimestamps({
  from = { x: 12, y: 12 },
  to,
  units = {},
  workDurationHours,
  unlockedTechs = STARTER_UNLOCKED_TECHS,
  activeMythicSteel = null,
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
}) {
  const activeEntries = Object.entries(units ?? {}).filter(
    ([unitId, count]) => UNITS[unitId] && Number(count) > 0,
  );
  if (activeEntries.length === 0) {
    throw new RangeError('Team action requires at least 1 active unit.');
  }

  const teamSpeedKmPerHour = Math.min(
    ...activeEntries.map(([unitId]) => UNITS[unitId].speedKmPerHour),
  );
  const baseWorkHours = Math.max(
    ...activeEntries.map(([unitId]) => UNITS[unitId].workDurationHours),
  );

  const efficiencyMult = Math.max(0.2, 1 - efficiencyPenalty);
  const safeTravelMult = Math.max(0.2, Number(travelSpeedMult) || 1);
  const bestTool = getBestUnlockedTool(unlockedTechs, 'general', activeMythicSteel);
  const speedMult = bestTool?.modifiers?.workSpeedMultiplier ?? 1.0;
  const hours =
    (workDurationHours !== undefined ? workDurationHours : baseWorkHours / speedMult) /
    efficiencyMult;

  const distanceKm = calculateTileDistanceKm(from, to);
  const oneWayTravelMs = Math.round(
    (distanceKm / (teamSpeedKmPerHour * efficiencyMult * safeTravelMult)) * REAL_MS_PER_INGAME_HOUR,
  );
  const workMs = Math.round(hours * REAL_MS_PER_INGAME_HOUR);
  const arrivesAtMs = nowMs + oneWayTravelMs;
  const workCompletedAtMs = arrivesAtMs + workMs;

  return {
    distanceKm,
    teamSpeedKmPerHour,
    oneWayTravelMs,
    workMs,
    arrivesAtMs,
    workCompletedAtMs,
    returnsAtMs: workCompletedAtMs + oneWayTravelMs,
  };
}

/**
 * Classifies a running asynchronous task into its current lifecycle phase and countdown.
 *
 * @param {{ arrivesAtMs?: number | null, completedAtMs: number, returnsAtMs?: number | null }} task
 * @param {number} nowMs - Current virtual simulation timestamp.
 * @returns {{
 *   phase: 'going' | 'doing' | 'returning' | 'done',
 *   phaseLabel: 'Traveling' | 'Working' | 'Returning' | 'Done',
 *   phaseRemainingMs: number,
 *   totalRemainingMs: number,
 * }} Current phase metadata and remaining milliseconds.
 */
export function getTaskPhase(task, nowMs) {
  const returnsAtMs = task.returnsAtMs ?? task.completedAtMs;
  const totalRemainingMs = Math.max(0, returnsAtMs - nowMs);

  if (typeof task.startedAtMs === 'number' && nowMs < task.startedAtMs) {
    const itemDurationMs = Math.max(
      0,
      (task.nextItemCompletedAtMs ?? task.completedAtMs) - task.startedAtMs,
    );
    return {
      phase: 'queued',
      phaseLabel: 'Queued',
      phaseRemainingMs: itemDurationMs || Math.max(0, task.startedAtMs - nowMs),
      totalRemainingMs,
    };
  }

  if (typeof task.arrivesAtMs === 'number' && nowMs < task.arrivesAtMs) {
    return {
      phase: 'going',
      phaseLabel: 'Traveling',
      phaseRemainingMs: task.arrivesAtMs - nowMs,
      totalRemainingMs,
    };
  }

  if (nowMs < task.completedAtMs) {
    const itemEndMs = task.nextItemCompletedAtMs ?? task.completedAtMs;
    return {
      phase: 'doing',
      phaseLabel: 'Working',
      phaseRemainingMs: Math.max(0, itemEndMs - nowMs),
      totalRemainingMs,
    };
  }

  if (nowMs < returnsAtMs) {
    return {
      phase: 'returning',
      phaseLabel: 'Returning',
      phaseRemainingMs: returnsAtMs - nowMs,
      totalRemainingMs,
    };
  }

  return {
    phase: 'done',
    phaseLabel: 'Done',
    phaseRemainingMs: 0,
    totalRemainingMs: 0,
  };
}

/** Fraction of total task duration during which a player may cancel cleanly (first 10%). */
export const TASK_CANCEL_WINDOW_RATIO = 0.1;

/**
 * Evaluates full cancellation eligibility for a task or sequential stacked queue entry.
 * - Waiting tasks (`nowMs < currentItemStartedAtMs`) can always be cancelled in full (`'all'`).
 * - Active single items inside their first 10% (`started` -> `nextItemCompletedAtMs`) cancel in full (`'all'`).
 * - Multi-item consecutive stacks past the first 10% allow cancelling waiting items `2..N` (`'waiting_only'`).
 *
 * @param {object} task - Pending task descriptor.
 * @param {number} [nowMs=0] - Current virtual simulation timestamp.
 * @returns {{
 *   allowed: boolean,
 *   remainingCancelVirtualMs: number,
 *   cancelMode: 'all' | 'waiting_only' | null,
 * }} Detailed cancellation mode & remaining cancel window.
 */
export function getTaskCancelInfo(task, nowMs = 0) {
  if (
    task?.resolvedArrive ||
    task?.resolvedWork ||
    task?.resolvedBuild ||
    task?.resolvedUpgrade ||
    task?.resolvedTierReset
  ) {
    return { allowed: false, remainingCancelVirtualMs: 0, cancelMode: null };
  }
  const itemStartMs = task?.currentItemStartedAtMs ?? task?.startedAtMs;
  const itemEndMs = task?.nextItemCompletedAtMs ?? task?.returnsAtMs ?? task?.completedAtMs;
  if (!Number.isFinite(itemStartMs) || !Number.isFinite(itemEndMs) || itemEndMs <= itemStartMs) {
    return { allowed: false, remainingCancelVirtualMs: 0, cancelMode: null };
  }

  if (nowMs < itemStartMs) {
    return {
      allowed: true,
      remainingCancelVirtualMs: Math.max(0, itemStartMs - nowMs),
      cancelMode: 'all',
    };
  }

  const singleTotalMs = itemEndMs - itemStartMs;
  const windowMs = singleTotalMs * TASK_CANCEL_WINDOW_RATIO;
  const elapsedMs = nowMs - itemStartMs;
  if (elapsedMs >= 0 && elapsedMs <= windowMs) {
    return {
      allowed: true,
      remainingCancelVirtualMs: Math.max(0, windowMs - elapsedMs),
      cancelMode: 'all',
    };
  }

  const remainingQty = Math.max(1, Math.floor(task?.quantity ?? 1));
  if (remainingQty > 1 && Number.isFinite(task?.completedAtMs) && nowMs < task.completedAtMs) {
    return {
      allowed: true,
      remainingCancelVirtualMs: Math.max(0, task.completedAtMs - itemEndMs),
      cancelMode: 'waiting_only',
    };
  }

  return { allowed: false, remainingCancelVirtualMs: 0, cancelMode: null };
}

/**
 * Checks whether an active or queued task can still be cancelled (`'all'` or `'waiting_only'`).
 *
 * @param {object} task - Pending task descriptor.
 * @param {number} [nowMs=0] - Current virtual simulation timestamp.
 * @returns {{ allowed: boolean, remainingCancelVirtualMs: number }} Cancellation eligibility & window left.
 */
export function canCancelTask(task, nowMs = 0) {
  const info = getTaskCancelInfo(task, nowMs);
  return {
    allowed: info.allowed,
    remainingCancelVirtualMs: info.remainingCancelVirtualMs,
  };
}

/**
 * Classifies a Territory tile into Stone Age gather/hunt terrain categories.
 *
 * @param {{ isWater?: boolean, forestDensity?: number }} tile - Territory sub-tile object.
 * @returns {'water' | 'forest' | 'fields'} Terrain category.
 */
export function classifyTerritoryTile(tile) {
  if (tile?.isWater) return 'water';
  if ((tile?.forestDensity ?? 0) >= TERRITORY_FOREST_THRESHOLD) return 'forest';
  return 'fields';
}

/**
 * Draws an inclusive integer between `min` and `max` from a caller-provided PRNG.
 *
 * @param {() => number} rng - Seeded RNG returning [0, 1).
 * @param {number} min - Inclusive minimum.
 * @param {number} max - Inclusive maximum.
 * @returns {number} Integer within [min, max].
 */
function rollInt(rng, min, max) {
  if (min >= max) return min;
  return min + Math.floor(rng() * (max - min + 1));
}

/**
 * Selects which ore nugget drops when panning water tiles using ore rarity weights
 * and a 2x bonus when the ore is natively hosted by the Territory's rockType.
 * Never returns flux or coal; can roll any ore in `PANNABLE_ORE_IDS`.
 *
 * @param {() => number} rng - Seeded PRNG function returning [0, 1).
 * @param {string[]} [availableOres=[]] - Optional regional ores present in the Territory rock.
 * @returns {string} Nugget resourceId (e.g. 'copper_nugget').
 */
function pickPannableNuggetId(rng, availableOres = []) {
  const localSet = new Set(availableOres);
  let totalWeight = 0;

  const weighted = PANNABLE_ORE_IDS.map((oreId) => {
    const rarity = ORES[oreId]?.rarity ?? 'common';
    const baseWeight = ORE_RARITY_PANNING_WEIGHTS[rarity] ?? 10;
    const weight = localSet.has(oreId) ? baseWeight * LOCAL_ROCK_ORE_MULTIPLIER : baseWeight;
    totalWeight += weight;
    return { oreId, weight };
  });

  let cursor = rng() * totalWeight;
  for (const entry of weighted) {
    if (cursor < entry.weight) {
      return `${entry.oreId}_nugget`;
    }
    cursor -= entry.weight;
  }

  return `${weighted[weighted.length - 1].oreId}_nugget`;
}

/**
 * Resolves a probabilistic yield roll for a Gatherer or Hunter acting on a tile.
 * Applies the best unlocked tool modifiers (`nothingWeightMultiplier`, `yieldBonus`).
 *
 * @param {object} params - Action resolution inputs.
 * @param {string} params.unitId - 'gatherer' | 'hunter'.
 * @param {string} params.action - 'gather' | 'collect_water' | 'hunt'.
 * @param {{ isWater?: boolean, forestDensity?: number }} params.tile - Target Territory tile.
 * @param {string[]} [params.availableOres=[]] - Regional Territory ores for panning bias.
 * @param {string[] | Set<string>} [params.unlockedTechs=STARTER_UNLOCKED_TECHS] - Player unlocked techs.
 * @param {number} [params.efficiencyPenalty=0] - Active village hunger/sickness penalty fraction (0..0.8).
 * @param {() => number} params.rng - Explicit seeded PRNG returning [0, 1) (Math.random is never called).
 * @returns {{
 *   terrain: 'water' | 'forest' | 'fields',
 *   items: Record<string, number>,
 *   waterBowls: number,
 *   foundNothing: boolean,
 * }} Deterministic action yield.
 * @throws {Error} When unit cannot perform the action, tile biome is invalid, or `rng` is missing.
 */
export function rollTileActionYield({
  unitId,
  action,
  tile,
  biome = 'grassland',
  season = 'spring',
  climateYieldMult = 1,
  availableOres = [],
  unlockedTechs = STARTER_UNLOCKED_TECHS,
  activeMythicSteel = null,
  efficiencyPenalty = 0,
  rng,
}) {
  const unitDef = UNITS[unitId];
  if (!unitDef) {
    throw new Error(`Unknown unitId "${unitId}".`);
  }
  if (!unitDef.allowedActions.includes(action)) {
    throw new Error(`Unit "${unitId}" cannot perform action "${action}".`);
  }

  const terrain = classifyTerritoryTile(tile);
  const efficiencyMult = Math.max(0.2, 1 - efficiencyPenalty);

  if (action === 'collect_water') {
    if (terrain !== 'water') {
      throw new RangeError('Action "collect_water" can only target a water tile.');
    }
    return {
      terrain,
      items: {},
      waterBowls: Math.max(1, Math.round(WATER_BOWLS_PER_JAR * efficiencyMult)),
      foundNothing: false,
    };
  }

  if (typeof rng !== 'function') {
    throw new TypeError('rollTileActionYield requires a seeded rng() function.');
  }

  const table = TILE_ACTION_TABLES[action]?.[terrain];
  if (!table) {
    throw new Error(`No yield table configured for action "${action}" on "${terrain}".`);
  }

  const bestTool = getBestUnlockedTool(unlockedTechs, 'general', activeMythicSteel);
  const seasonMods = SEASONS_GATHER_BALANCE[season] ?? SEASONS_GATHER_BALANCE.spring;
  const nothingMult =
    (bestTool?.modifiers?.nothingWeightMultiplier ?? 1.0) * (seasonMods.nothingMult ?? 1.0);
  const yieldBonus = bestTool?.modifiers?.yieldBonus ?? 0;

  const adjustedEntries = table.map((entry) => ({
    ...entry,
    effectiveWeight:
      entry.itemId === null ? entry.weight * nothingMult : entry.weight * efficiencyMult,
  }));

  const totalWeight = adjustedEntries.reduce((sum, entry) => sum + entry.effectiveWeight, 0);
  let cursor = rng() * totalWeight;
  let picked = adjustedEntries[adjustedEntries.length - 1];

  for (const entry of adjustedEntries) {
    if (cursor < entry.effectiveWeight) {
      picked = entry;
      break;
    }
    cursor -= entry.effectiveWeight;
  }

  if (!picked.itemId) {
    return { terrain, items: {}, waterBowls: 0, foundNothing: true };
  }

  let itemId = picked.itemId;
  if (itemId === 'ore_nugget') {
    itemId = pickPannableNuggetId(rng, availableOres);
  } else if (itemId === 'biome_seed') {
    itemId = pickBiomeSeedId(rng, biome, tile?.moisture ?? 0.5);
  } else if (itemId === 'biome_grain') {
    itemId = pickBiomeGrainId(rng, biome, tile?.moisture ?? 0.5);
  } else if (itemId === 'biome_sapling') {
    itemId = pickBiomeSaplingId(rng, biome);
  }

  const isWinterExempt =
    season === 'winter' && SEASONS_GATHER_BALANCE.winterExemptItems.includes(itemId);
  const effectiveSeasonYield = isWinterExempt ? 1.0 : (seasonMods.yieldMult ?? 1.0);
  const rawQty = rollInt(rng, picked.min, picked.max + yieldBonus);
  const qty = Math.max(
    1,
    Math.round(rawQty * efficiencyMult * effectiveSeasonYield * (Number(climateYieldMult) || 1)),
  );

  return {
    terrain,
    items: { [itemId]: qty },
    waterBowls: 0,
    foundNothing: false,
  };
}

/**
 * Deterministically resolves wild Wolf (10%) or Bear (4%) encounters in forests.
 * Unescorted Gatherers risk 1 death; Hunters slay the predator for bonus Meat, Bones & Pelts.
 *
 * @param {object} params
 * @param {{ gatherer?: number, hunter?: number }} [params.units={}]
 * @param {string[] | Set<string>} [params.unlockedTechs=[]]
 * @param {() => number} params.rng - Seeded PRNG function.
 * @returns {{
 *   predator: 'wolf' | 'bear' | null,
 *   killedPredator: boolean,
 *   casualties: { gatherer: number, hunter: number },
 *   bonusLoot: Record<string, number>,
 * }} Predator encounter resolution.
 */
export function rollForestPredatorEncounter({
  units = {},
  unlockedTechs = [],
  activeMythicSteel = null,
  rng,
}) {
  if (typeof rng !== 'function') {
    return {
      predator: null,
      killedPredator: false,
      casualties: { gatherer: 0, hunter: 0 },
      bonusLoot: {},
    };
  }

  const gatherers = Math.max(0, Math.floor(units.gatherer ?? 0));
  const hunters = Math.max(0, Math.floor(units.hunter ?? 0));
  const armedEscorts =
    Math.max(0, Math.floor(units.spearman ?? 0)) +
    Math.max(0, Math.floor(units.swordsman ?? 0)) +
    Math.max(0, Math.floor(units.archer ?? 0)) +
    Math.max(0, Math.floor(units.cavalry ?? 0)) +
    Math.max(0, Math.floor(units.knight ?? 0));
  const roll = rng();
  const predator = roll < 0.04 ? 'bear' : roll < 0.14 ? 'wolf' : null;
  if (!predator) {
    return {
      predator: null,
      killedPredator: false,
      casualties: { gatherer: 0, hunter: 0 },
      bonusLoot: {},
    };
  }

  if (hunters === 0 && armedEscorts === 0) {
    const deathChance = predator === 'bear' ? 0.7 : 0.35;
    const gDead = gatherers > 0 && rng() < deathChance ? 1 : 0;
    return {
      predator,
      killedPredator: false,
      casualties: { gatherer: gDead, hunter: 0 },
      bonusLoot: {},
    };
  }

  const unlocked = unlockedTechs instanceof Set ? unlockedTechs : new Set(unlockedTechs);
  const knifeYield = getBestUnlockedTool(unlocked, 'knife', activeMythicSteel)?.modifiers?.yieldBonus ?? 0;
  const hDead =
    armedEscorts === 0 &&
      predator === 'bear' &&
      hunters === 1 &&
      !unlocked.has('copper_spear') &&
      !unlocked.has('bronze_spear') &&
      !unlocked.has('iron_spear') &&
      !unlocked.has('steel_spear') &&
      rng() < 0.2
      ? 1
      : 0;
  const baseLoot =
    predator === 'bear'
      ? { meat: 5, bones: 4, pelts: 3 }
      : { meat: 2, bones: 2, pelts: 1 };
  const bonusLoot =
    knifeYield > 0
      ? { ...baseLoot, meat: baseLoot.meat + knifeYield, pelts: baseLoot.pelts + knifeYield }
      : baseLoot;

  return {
    predator,
    killedPredator: true,
    casualties: { gatherer: 0, hunter: hDead },
    bonusLoot,
  };
}

/**
 * Resolves combined yields for a dispatched unit team (`{ gatherer, hunter, water }`).
 * - `'team'`: Smart Role Assignment — Gatherers roll `'gather'`, Hunters roll `'hunt'`, and Water collectors gather `10` bowls each.
 * - `'collect_water'`: All Gatherers and Hunters collect `1` jar (`10` bowls) each on water tiles.
 * - `'gather'` / `'hunt'`: Only units matching the chosen specialty execute yield rolls.
 *
 * @param {object} params - Team resolution inputs.
 * @param {Record<string, number>} [params.units={}] - Assigned role counts `{ gatherer, hunter, water }`.
 * @param {'team' | 'gather' | 'hunt' | 'collect_water'} params.action - Selected team action.
 * @param {{ isWater?: boolean, forestDensity?: number }} params.tile - Target Territory tile.
 * @param {string[]} [params.availableOres=[]] - Regional Territory ores.
 * @param {string[] | Set<string>} [params.unlockedTechs=STARTER_UNLOCKED_TECHS] - Player unlocked techs.
 * @param {number} [params.efficiencyPenalty=0] - Active village hunger/sickness penalty fraction (0..0.8).
 * @param {() => number} params.rng - Explicit seeded PRNG function.
 * @returns {{
 *   terrain: 'water' | 'forest' | 'fields',
 *   items: Record<string, number>,
 *   waterBowls: number,
 *   rollsExecuted: number,
 *   emptyRolls: number,
 *   encounter: object | null,
 * }} Aggregated team yields and optional predator outcome.
 */
const GATHER_FOREST_RESOURCES = new Set([
  'wood_logs',
  'sticks',
  'bark',
  'resin',
  'sapling',
]);
const GATHER_STONE_RESOURCES = new Set([
  'small_stones',
  'stone_blocks',
  'sand',
  'gravel',
]);

/**
 * Caps manually gathered items against persistent `tileDetail` deposit counters
 * (when provided) and returns `{ items, depositDeductions }`.
 */
function capAndTrackDepositDeductions(items, tile, tileDetail) {
  const emptyDeductions = { forest: 0, stone: 0, clay: 0, ores: {} };
  if (!tileDetail || typeof tileDetail !== 'object') {
    return { items, depositDeductions: emptyDeductions };
  }
  const caps = EXTRACTION_BALANCE.depositCaps;
  const hasForestDeposit = tileDetail.forestLeft !== undefined;
  const hasStoneDeposit = tileDetail.stoneLeft !== undefined;
  const hasClayDeposit = tileDetail.clayLeft !== undefined;
  const hasOreDeposit = tileDetail.oreLeft && typeof tileDetail.oreLeft === 'object';

  const avail = {
    forest: hasForestDeposit
      ? Math.max(0, tileDetail.forestLeft)
      : Math.round((BUILDINGS.timber_camp?.baseDepositAmount ?? caps.forest) * Math.max(0, tile?.forestDensity ?? 0)),
    stone: hasStoneDeposit
      ? Math.max(0, tileDetail.stoneLeft)
      : (BUILDINGS.quarry?.baseDepositAmount ?? caps.stone),
    clay: hasClayDeposit
      ? Math.max(0, tileDetail.clayLeft)
      : (BUILDINGS.clay_pit?.baseDepositAmount ?? caps.clay),
    ores: hasOreDeposit ? { ...tileDetail.oreLeft } : {},
  };

  const deductions = { forest: 0, stone: 0, clay: 0, ores: {} };
  const capped = {};

  for (const [resId, rawQty] of Object.entries(items ?? {})) {
    const qty = Math.max(0, Math.floor(rawQty ?? 0));
    if (qty <= 0) continue;

    if (GATHER_FOREST_RESOURCES.has(resId)) {
      const take = Math.min(qty, avail.forest);
      if (take > 0) {
        avail.forest -= take;
        deductions.forest += take;
        capped[resId] = take;
      }
      continue;
    }
    if (GATHER_STONE_RESOURCES.has(resId)) {
      const take = Math.min(qty, avail.stone);
      if (take > 0) {
        avail.stone -= take;
        deductions.stone += take;
        capped[resId] = take;
      }
      continue;
    }
    if (resId === 'clay') {
      const take = Math.min(qty, avail.clay);
      if (take > 0) {
        avail.clay -= take;
        deductions.clay += take;
        capped[resId] = take;
      }
      continue;
    }
    const oreId = resId.endsWith('_ore') ? resId.slice(0, -4) : resId;
    if (hasOreDeposit && Object.prototype.hasOwnProperty.call(avail.ores, oreId)) {
      const take = Math.min(qty, Math.max(0, avail.ores[oreId] ?? 0));
      if (take > 0) {
        avail.ores[oreId] = Math.max(0, (avail.ores[oreId] ?? 0) - take);
        deductions.ores[oreId] = (deductions.ores[oreId] ?? 0) + take;
        capped[resId] = take;
      }
      continue;
    }
    capped[resId] = qty;
  }

  return { items: capped, depositDeductions: deductions };
}

export function resolveTeamActionYield({
  units = {},
  action,
  tile,
  tileDetail = null,
  biome = 'grassland',
  season = 'spring',
  climateYieldMult = 1,
  availableOres = [],
  unlockedTechs = STARTER_UNLOCKED_TECHS,
  activeMythicSteel = null,
  efficiencyPenalty = 0,
  rng,
}) {
  const gatherers = Math.max(0, Math.floor(units.gatherer ?? 0));
  const hunters = Math.max(0, Math.floor(units.hunter ?? 0));
  const waterCollectors = Math.max(0, Math.floor(units.water ?? 0));
  const combatEscorts =
    Math.max(0, Math.floor(units.spearman ?? 0)) +
    Math.max(0, Math.floor(units.swordsman ?? 0)) +
    Math.max(0, Math.floor(units.archer ?? 0)) +
    Math.max(0, Math.floor(units.cavalry ?? 0)) +
    Math.max(0, Math.floor(units.knight ?? 0));
  const otherEligible = TEAM_ELIGIBLE_UNIT_IDS.reduce((sum, id) => {
    if (id === 'gatherer' || id === 'hunter') return sum;
    return sum + Math.max(0, Math.floor(units[id] ?? 0));
  }, 0);
  const totalAssignedUnits = gatherers + hunters + otherEligible;
  const rawTerrain = classifyTerritoryTile(tile);
  const forestDrained =
    rawTerrain === 'forest' &&
    tileDetail &&
    tileDetail.forestLeft !== undefined &&
    tileDetail.forestLeft <= 0;
  const terrain = forestDrained ? 'fields' : rawTerrain;
  const effectiveTile = forestDrained ? { ...tile, forestDensity: 0 } : tile;
  const efficiencyMult = Math.max(0.2, 1 - efficiencyPenalty);
  const bowlsPerJar = Math.max(1, Math.round(WATER_BOWLS_PER_JAR * efficiencyMult));

  if (action === 'collect_water') {
    const totalCollectors = waterCollectors > 0 ? waterCollectors : totalAssignedUnits;
    if (totalCollectors < 1) {
      throw new Error('Collect Water requires at least 1 unit.');
    }
    if (terrain !== 'water') {
      throw new RangeError('Action "collect_water" can only target a water tile.');
    }
    return {
      terrain,
      items: {},
      waterBowls: totalCollectors * bowlsPerJar,
      rollsExecuted: totalCollectors,
      emptyRolls: 0,
      encounter: null,
    };
  }

  const items = {};
  let waterBowls = 0;
  let rollsExecuted = 0;
  let emptyRolls = 0;

  const runRolls = (unitId, rollAction, count) => {
    for (let i = 0; i < count; i += 1) {
      const res = rollTileActionYield({
        unitId,
        action: rollAction,
        tile: effectiveTile,
        biome,
        season,
        climateYieldMult,
        availableOres,
        unlockedTechs,
        activeMythicSteel,
        efficiencyPenalty,
        rng,
      });
      rollsExecuted += 1;
      if (res.foundNothing) {
        emptyRolls += 1;
      } else {
        for (const [id, qty] of Object.entries(res.items)) {
          items[id] = (items[id] ?? 0) + qty;
        }
      }
    }
  };

  let encounter = null;
  const applyForestEncounter = (teamUnits) => {
    if (terrain !== 'forest' || typeof rng !== 'function') return;
    encounter = rollForestPredatorEncounter({
      units: teamUnits,
      unlockedTechs,
      activeMythicSteel,
      rng,
    });
    for (const [id, qty] of Object.entries(encounter.bonusLoot ?? {})) {
      items[id] = (items[id] ?? 0) + qty;
    }
  };

  if (action === 'team') {
    const totalUnits = totalAssignedUnits + waterCollectors;
    if (totalUnits < 1) {
      throw new Error('Team action requires at least 1 assigned unit.');
    }
    if (waterCollectors > 0 && terrain !== 'water') {
      throw new RangeError('Water collection inside a team can only target a water tile.');
    }

    // Effective squad carry capacity (baskets doubles gatherer 16->32 and hunter 14->28).
    let squadCarryCapacity = 0;
    for (const [id, rawQty] of Object.entries(units)) {
      const qty = Math.max(0, Math.floor(rawQty ?? 0));
      if (qty <= 0) continue;
      const carryUnitId = id === 'water' ? 'gatherer' : id;
      squadCarryCapacity += getUnitCarryCapacity(carryUnitId, unlockedTechs) * qty;
    }

    if (waterCollectors > 0) {
      // Legacy explicit role breakdown (kept for backwards compatibility with older callers/tests).
      const gatherRolls = gatherers + otherEligible;
      if (gatherRolls > 0) runRolls('gatherer', 'gather', gatherRolls);
      if (hunters > 0) runRolls('hunter', 'hunt', hunters);
      waterBowls = waterCollectors * bowlsPerJar;
      rollsExecuted += waterCollectors;
      applyForestEncounter({ ...units, gatherer: gatherers, hunter: hunters });

      let usedCarry = 0;
      let carryCapped = false;
      const cappedItems = {};
      for (const [resId, rawQty] of Object.entries(items)) {
        const qty = Math.max(0, Math.floor(rawQty ?? 0));
        if (qty <= 0) continue;
        const unitBulk = Math.max(1, RESOURCES[resId]?.sizeClass ?? 1);
        const fit = Math.floor(Math.max(0, squadCarryCapacity - usedCarry) / unitBulk);
        if (fit < qty) carryCapped = true;
        if (fit > 0) {
          const take = Math.min(qty, fit);
          cappedItems[resId] = take;
          usedCarry += take * unitBulk;
        }
      }
      const legacyDep = capAndTrackDepositDeductions(cappedItems, effectiveTile, tileDetail);
      return {
        terrain,
        items: legacyDep.items,
        depositDeductions: legacyDep.depositDeductions,
        waterBowls,
        rollsExecuted,
        emptyRolls,
        encounter,
        carryCapacity: squadCarryCapacity,
        carryUsed: usedCarry,
        carryCapped,
      };
    }

    // Option 1A Fill-to-Bag: roll up to ceil(unitCarry / 3) attempts per unit, stopping once bag is full.
    let usedCarry = 0;
    let carryCapped = false;
    const cappedItems = {};
    const fitLootIntoBag = (lootMap) => {
      for (const [resId, rawQty] of Object.entries(lootMap ?? {})) {
        const qty = Math.max(0, Math.floor(rawQty ?? 0));
        if (qty <= 0) continue;
        const unitBulk = Math.max(1, RESOURCES[resId]?.sizeClass ?? 1);
        const fit = Math.floor(Math.max(0, squadCarryCapacity - usedCarry) / unitBulk);
        if (fit < qty) carryCapped = true;
        if (fit > 0) {
          const take = Math.min(qty, fit);
          cappedItems[resId] = (cappedItems[resId] ?? 0) + take;
          usedCarry += take * unitBulk;
        }
      }
    };
    const runFillRoll = (unitId, rollAction) => {
      const res = rollTileActionYield({
        unitId,
        action: rollAction,
        tile: effectiveTile,
        biome,
        season,
        climateYieldMult,
        availableOres,
        unlockedTechs,
        activeMythicSteel,
        efficiencyPenalty,
        rng,
      });
      rollsExecuted += 1;
      if (res.foundNothing) {
        emptyRolls += 1;
      } else {
        fitLootIntoBag(res.items);
      }
    };

    const attemptsFor = (uid, qty) =>
      qty * Math.max(1, Math.ceil(getUnitCarryCapacity(uid, unlockedTechs) / 3));

    const gAttempts = gatherers > 0 ? attemptsFor('gatherer', gatherers) : 0;
    const hAttempts = hunters > 0 ? attemptsFor('hunter', hunters) : 0;
    const cAttempts = TEAM_ELIGIBLE_UNIT_IDS.reduce((sum, uid) => {
      if (uid === 'gatherer' || uid === 'hunter') return sum;
      const qty = Math.max(0, Math.floor(units[uid] ?? 0));
      return sum + (qty > 0 ? attemptsFor(uid, qty) : 0);
    }, 0);

    if (terrain === 'water') {
      // Option T1 auto-role on water: every eligible unit collects 1 water jar and pans/gathers until bag fills.
      waterBowls = totalAssignedUnits * bowlsPerJar;
      rollsExecuted += totalAssignedUnits;
      const totalAttempts = gAttempts + hAttempts + cAttempts;
      for (let i = 0; i < totalAttempts && usedCarry < squadCarryCapacity; i += 1) {
        runFillRoll('gatherer', 'gather');
      }
    } else {
      // Option T1 auto-role on land: Gatherer -> gather, Hunter -> hunt, Combat -> alternating gather/hunt.
      for (let i = 0; i < gAttempts && usedCarry < squadCarryCapacity; i += 1) {
        runFillRoll('gatherer', 'gather');
      }
      for (let i = 0; i < hAttempts && usedCarry < squadCarryCapacity; i += 1) {
        runFillRoll('hunter', 'hunt');
      }
      for (let i = 0; i < cAttempts && usedCarry < squadCarryCapacity; i += 1) {
        runFillRoll(i % 2 === 0 ? 'gatherer' : 'hunter', i % 2 === 0 ? 'gather' : 'hunt');
      }
    }

    if (terrain === 'forest' && typeof rng === 'function') {
      encounter = rollForestPredatorEncounter({
        units: { ...units, gatherer: gatherers, hunter: hunters },
        unlockedTechs,
        activeMythicSteel,
        rng,
      });
      fitLootIntoBag(encounter.bonusLoot);
    }

    const dep = capAndTrackDepositDeductions(cappedItems, effectiveTile, tileDetail);
    return {
      terrain,
      items: dep.items,
      depositDeductions: dep.depositDeductions,
      waterBowls,
      rollsExecuted,
      emptyRolls,
      encounter,
      carryCapacity: squadCarryCapacity,
      carryUsed: usedCarry,
      carryCapped,
    };
  }

  const actingUnitId = action === 'gather' ? 'gatherer' : action === 'hunt' ? 'hunter' : null;
  if (!actingUnitId) {
    throw new Error(`Unsupported team action "${action}".`);
  }

  const actingCount =
    actingUnitId === 'gatherer'
      ? gatherers + combatEscorts + (units.prospector ?? 0) + (units.scout ?? 0)
      : hunters + combatEscorts;
  if (actingCount < 1) {
    throw new Error(`Action "${action}" requires at least 1 ${UNITS[actingUnitId].name} or combat unit.`);
  }

  runRolls(actingUnitId, action, actingCount);
  applyForestEncounter({
    ...units,
    gatherer: actingUnitId === 'gatherer' ? gatherers : 0,
    hunter: actingUnitId === 'hunter' ? hunters : 0,
  });

  const singleDep = capAndTrackDepositDeductions(items, effectiveTile, tileDetail);
  return {
    terrain,
    items: singleDep.items,
    depositDeductions: singleDep.depositDeductions,
    waterBowls,
    rollsExecuted,
    emptyRolls,
    encounter,
  };
}

/**
 * Creates a Territory exploration bitmask initialized to 0 with a centered 7x7 starter region set to 1.
 *
 * @param {number} [size=25] - Territory grid width/height.
 * @returns {Uint8Array} Row-major exploration mask (`1` = explored, `0` = fogged).
 */
export function createInitialTerritoryFog(size = DEFAULT_TERRITORY_SIZE) {
  if (!Number.isInteger(size) || size < 1) {
    throw new RangeError(`Territory size must be a positive integer, got ${size}.`);
  }

  const fog = new Uint8Array(size * size);
  const center = Math.floor(size / 2);
  const half = Math.floor(INITIAL_TERRITORY_EXPLORE_SIZE / 2);
  const minCoord = Math.max(0, center - half);
  const maxCoord = Math.min(size - 1, center + half);

  for (let y = minCoord; y <= maxCoord; y += 1) {
    for (let x = minCoord; x <= maxCoord; x += 1) {
      fog[y * size + x] = 1;
    }
  }

  return fog;
}

/**
 * Reveals the `(2*radius + 1) x (2*radius + 1)` box (default 3x3) around a target tile.
 * Matches border-pushing exploration (`[[1,1,1],[1,1,1],[1,1,x]] -> reveals outer border around x`).
 *
 * @param {Uint8Array} fogGrid - Current exploration bitmask (`1` = explored, `0` = fogged).
 * @param {number} size - Square grid dimension.
 * @param {number} centerX - Action tile X coordinate.
 * @param {number} centerY - Action tile Y coordinate.
 * @param {object} [options] - Optional constraints.
 * @param {boolean} [options.requireCenterExplored=true] - Require `(centerX, centerY)` already be `1`.
 * @param {number} [options.radius=1] - Reveal radius around `(centerX, centerY)`.
 * @returns {{
 *   fog: Uint8Array,
 *   newlyRevealedCount: number,
 *   totalExplored: number,
 *   isFullyExplored: boolean,
 * }} Updated fog copy and coverage counters.
 */
export function revealBox3x3(
  fogGrid,
  size,
  centerX,
  centerY,
  { requireCenterExplored = true, radius = EXPLORE_REVEAL_RADIUS } = {},
) {
  if (centerX < 0 || centerX >= size || centerY < 0 || centerY >= size) {
    throw new RangeError(`Reveal center (${centerX}, ${centerY}) out of bounds for size ${size}.`);
  }

  const centerIdx = centerY * size + centerX;
  if (requireCenterExplored && fogGrid[centerIdx] !== 1) {
    throw new Error(`Target tile (${centerX}, ${centerY}) must be explored before revealing around it.`);
  }

  const nextFog = new Uint8Array(fogGrid);
  let newlyRevealedCount = 0;

  const minY = Math.max(0, centerY - radius);
  const maxY = Math.min(size - 1, centerY + radius);
  const minX = Math.max(0, centerX - radius);
  const maxX = Math.min(size - 1, centerX + radius);

  for (let y = minY; y <= maxY; y += 1) {
    for (let x = minX; x <= maxX; x += 1) {
      const idx = y * size + x;
      if (nextFog[idx] === 0) {
        nextFog[idx] = 1;
        newlyRevealedCount += 1;
      }
    }
  }

  let totalExplored = 0;
  for (let i = 0; i < nextFog.length; i += 1) {
    if (nextFog[i] === 1) totalExplored += 1;
  }

  return {
    fog: nextFog,
    newlyRevealedCount,
    totalExplored,
    isFullyExplored: totalExplored === size * size,
  };
}

/**
 * Unlocks the 1-tile (3x3) Continent ring around the player's home village once all
 * tiles of their home Territory (`25x25 = 625`) have been explored.
 *
 * @param {object} params - Continent fog unlock inputs.
 * @param {Uint8Array} params.continentFog - Current Continent exploration mask.
 * @param {number} [params.continentSize=100] - Continent grid dimension.
 * @param {number} params.villageX - Home village X coordinate on the Continent.
 * @param {number} params.villageY - Home village Y coordinate on the Continent.
 * @param {number} params.territoryExploredCount - Explored count in home Territory.
 * @param {number} [params.territoryTotalTiles=625] - Total tiles in home Territory.
 * @returns {{ unlocked: boolean, fog: Uint8Array, newlyRevealedCount: number }} Continent unlock result.
 */
export function unlockContinentRingIfTerritoryComplete({
  continentFog,
  continentSize = DEFAULT_CONTINENT_SIZE,
  villageX,
  villageY,
  territoryExploredCount,
  territoryTotalTiles = DEFAULT_TERRITORY_SIZE * DEFAULT_TERRITORY_SIZE,
}) {
  if (territoryExploredCount < territoryTotalTiles) {
    return { unlocked: false, fog: new Uint8Array(continentFog), newlyRevealedCount: 0 };
  }

  const res = revealBox3x3(continentFog, continentSize, villageX, villageY, {
    requireCenterExplored: false,
    radius: 1,
  });

  return {
    unlocked: true,
    fog: res.fog,
    newlyRevealedCount: res.newlyRevealedCount,
  };
}

/**
 * Selects a deterministic starter village coordinate on the Continent inside the
 * central North-South band (30%..70% height) across the full West-East range.
 * Guarantees the chosen tile is buildable, skips `excludedCoords`, and never overlaps The Obelisk.
 *
 * @param {{ size: number, tiles: Array<object>, obeliskCoords?: { x: number, y: number } }} continent
 * @param {string | number} [seed='obelisk-alpha'] - World seed used for deterministic tie-breaking.
 * @param {Array<{ x: number, y: number }>} [excludedCoords=[]] - Previously abandoned village coords to skip.
 * @returns {object} Selected starter Continent tile.
 * @throws {Error} When no buildable non-Obelisk tile exists on the Continent.
 */
export function pickStarterSpawnTile(continent, seed = 'obelisk-alpha', excludedCoords = []) {
  const { size, tiles, obeliskCoords } = continent;
  const minY = Math.floor(size * 0.3);
  const maxY = Math.max(minY, Math.ceil(size * 0.7) - 1);
  const excludedSet = new Set((excludedCoords ?? []).map((c) => `${c.x},${c.y}`));

  const isEligible = (tile, ignoreExcluded = false) =>
    Boolean(tile?.buildable) &&
    !tile.isObelisk &&
    !tile.isRuin &&
    !(obeliskCoords && tile.x === obeliskCoords.x && tile.y === obeliskCoords.y) &&
    (ignoreExcluded || !excludedSet.has(`${tile.x},${tile.y}`));

  const bandCandidates = tiles.filter(
    (tile) => isEligible(tile) && tile.y >= minY && tile.y <= maxY,
  );
  const pool =
    bandCandidates.length > 0
      ? bandCandidates
      : tiles.filter((t) => isEligible(t)).length > 0
        ? tiles.filter((t) => isEligible(t))
        : tiles.filter((t) => isEligible(t, true));

  if (pool.length === 0) {
    throw new Error('No buildable non-Obelisk, non-Ruin Continent tile available for starter spawn.');
  }

  const rng = createPrng(hashSeed(`${String(seed)}:starter_spawn`));
  return pool[Math.floor(rng() * pool.length)];
}

/**
 * Computes the inclusive explored bounding box and tile count from a fog bitmask.
 * Used to auto-zoom and center Territory (7x7 -> 25x25) and Continent (1x1 -> 3x3) canvases.
 *
 * @param {Uint8Array | ArrayLike<number>} fogGrid - Row-major exploration bitmask (`1` = revealed).
 * @param {number} size - Square grid dimension.
 * @returns {{
 *   minX: number,
 *   maxX: number,
 *   minY: number,
 *   maxY: number,
 *   width: number,
 *   height: number,
 *   exploredCount: number,
 * }} Bounding box metrics around revealed tiles.
 */
export function getExploredBounds(fogGrid, size) {
  let minX = size;
  let maxX = -1;
  let minY = size;
  let maxY = -1;
  let exploredCount = 0;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (fogGrid[y * size + x] === 1) {
        exploredCount += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (exploredCount === 0) {
    return { minX: 0, maxX: 0, minY: 0, maxY: 0, width: 0, height: 0, exploredCount: 0 };
  }

  return {
    minX,
    maxX,
    minY,
    maxY,
    width: maxX - minX + 1,
    height: maxY - minY + 1,
    exploredCount,
  };
}
