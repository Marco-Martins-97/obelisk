/**
 * Pure deterministic Stage 8 farming, orchard, Apiary, livestock, and Stables breeding math.
 *
 * Isomorphic & environment-agnostic: never uses Node/DOM APIs or Math.random().
 */

import { BUILDINGS, getBuildingTierConfig } from '../config/buildings.js';
import { CROPS, LIVESTOCK, ORCHARD_TREES } from '../config/farming.js';
import {
  BREEDING_BALANCE,
  FARMING_BALANCE,
  GREENHOUSE_BALANCE,
  WATER_BARREL_BALANCE,
} from '../config/gameBalance.js';
import { GRAIN_ITEM_IDS } from '../config/resources.js';
import {
  HOURS_PER_INGAME_DAY,
  REAL_MS_PER_INGAME_DAY,
  REAL_MS_PER_INGAME_HOUR,
} from '../config/worldConstants.js';
import {
  calculateScaledActionHours,
  calculateStorageCapacity,
  calculateStorageUsed,
  calculateTierLevelValue,
} from './stoneAgeMath.js';
import { RESOURCES } from '../config/resources.js';

/** Species housed inside standalone Stables vs Farmstead Animal Pens. */
export const STABLES_SPECIES = Object.freeze(['horse', 'donkey']);
export const ANIMAL_PEN_SPECIES = Object.freeze(['goat', 'sheep', 'chicken']);

/** Maps fertilizer resource IDs to Crop Field nutrients: N (Manure), P (Bone Meal), K (Wood Ash). */
export const FERTILIZER_TO_NUTRIENT = Object.freeze({
  manure: 'N',
  bone_meal: 'P',
  wood_ash: 'K',
});

/** Returns a clamped N/P/K nutrient map for a plot. */
function normalizeCropNutrients(raw) {
  return {
    N: Math.max(0, Math.min(100, Number(raw?.N ?? 100))),
    P: Math.max(0, Math.min(100, Number(raw?.P ?? 100))),
    K: Math.max(0, Math.min(100, Number(raw?.K ?? 100))),
  };
}

/** Creates a default empty Crop Field / Greenhouse plot state (nutrients N/P/K at 100). */
export function createEmptyCropPlot() {
  return {
    cropId: null,
    plantedSlots: 0,
    survivingSlots: 0,
    status: 'empty',
    pausedByClimate: false,
    lowNutrient: false,
    nutrients: { N: 100, P: 100, K: 100 },
  };
}

/** Creates a default empty Orchard plot state (default apple_tree). */
export function createEmptyOrchardPlot() {
  return {
    treeId: 'apple_tree',
    plantedSlots: 0,
    survivingSlots: 0,
    status: 'empty',
    pausedByClimate: false,
  };
}

/**
 * Computes total housing capacity across active Animal Pens (Goats, Sheep, Chickens).
 *
 * @param {Array<{ buildingId: string, tier?: number, level?: number, status?: string }>} buildings
 * @returns {number}
 */
export function calculateAnimalPenCapacity(buildings) {
  let total = 0;
  for (const instance of buildings ?? []) {
    if (instance.status && instance.status !== 'active') continue;
    if (instance.buildingId !== 'animal_pen') continue;
    const def = BUILDINGS.animal_pen;
    const tier = instance.tier ?? def.tier;
    const maxLv = getBuildingTierConfig('animal_pen', tier).maxLevel;
    total += calculateTierLevelValue(def.penCapacityTierBases, tier, instance.level ?? 1, maxLv);
  }
  return total;
}

/**
 * Computes total mount housing capacity across active Stables (Horses, Donkeys).
 *
 * @param {Array<{ buildingId: string, tier?: number, level?: number, status?: string }>} buildings
 * @returns {number}
 */
export function calculateStablesCapacity(buildings) {
  let total = 0;
  for (const instance of buildings ?? []) {
    if (instance.status && instance.status !== 'active') continue;
    if (instance.buildingId !== 'stables') continue;
    const def = BUILDINGS.stables;
    const tier = instance.tier ?? def.tier;
    const maxLv = getBuildingTierConfig('stables', tier).maxLevel;
    total += calculateTierLevelValue(def.penCapacityTierBases, tier, instance.level ?? 1, maxLv);
  }
  return total;
}

/**
 * Summarizes current housing usage split cleanly between Animal Pen and Stables.
 *
 * @param {Record<string, number>} [animals={}]
 * @param {Array<object>} [buildings=[]]
 * @returns {{
 *   penUsed: number,
 *   penCap: number,
 *   stablesUsed: number,
 *   stablesCap: number,
 * }}
 */
export function getAnimalHousingStatus(animals = {}, buildings = []) {
  const penUsed = ANIMAL_PEN_SPECIES.reduce(
    (sum, id) => sum + Math.max(0, Math.floor(animals?.[id] ?? 0)),
    0,
  );
  const stablesUsed = STABLES_SPECIES.reduce(
    (sum, id) => sum + Math.max(0, Math.floor(animals?.[id] ?? 0)),
    0,
  );
  return {
    penUsed,
    penCap: calculateAnimalPenCapacity(buildings),
    stablesUsed,
    stablesCap: calculateStablesCapacity(buildings),
  };
}

/** Returns total concurrent breeding slots across all active Stables (+1 slot per Tier: 1..4). */
export function getTotalStablesBreedingSlots(buildings = []) {
  let slots = 0;
  for (const b of buildings ?? []) {
    if (b.buildingId === 'stables' && (!b.status || b.status === 'active')) {
      const tier = Math.max(2, Math.floor(b.tier ?? BUILDINGS.stables?.tier ?? 2));
      slots += BREEDING_BALANCE.slotsByStablesTier?.[tier] ?? Math.max(1, tier - 1);
    }
  }
  return slots;
}

/**
 * Checks whether an ID represents a live herd/mount animal stored in `state.animals`
 * (excludes `queen_bee`, which is stored in normal inventory).
 *
 * @param {string} itemId - Resource or livestock identifier.
 * @returns {boolean} True when `itemId` is stored in `animals`.
 */
export function isLiveAnimalResourceId(itemId) {
  return Boolean(itemId && LIVESTOCK[itemId] && itemId !== 'queen_bee');
}

/**
 * Computes remaining free Animal Pen or Stables housing slots for a specific livestock species.
 *
 * @param {string} speciesId - Target animal species (`horse`, `donkey`, `goat`, `sheep`, `chicken`).
 * @param {Record<string, number>} [animals={}] - Current animal herd counts.
 * @param {Array<object>} [buildings=[]] - Active village buildings.
 * @returns {number} Free housing slots available for `speciesId`.
 */
export function getAnimalHousingRemainingForSpecies(speciesId, animals = {}, buildings = []) {
  if (!isLiveAnimalResourceId(speciesId)) return 0;
  const status = getAnimalHousingStatus(animals, buildings);
  if (STABLES_SPECIES.includes(speciesId)) {
    return Math.max(0, status.stablesCap - status.stablesUsed);
  }
  if (ANIMAL_PEN_SPECIES.includes(speciesId)) {
    return Math.max(0, status.penCap - status.penUsed);
  }
  return 0;
}

/** Counts breeding parents currently locked in gestation per species. */
export function getLockedBreedingParents(breedingJobs = []) {
  const locked = {};
  for (const job of breedingJobs ?? []) {
    if (job?.phase === 'gestation' && job.species) {
      locked[job.species] = (locked[job.species] ?? 0) + 1;
    }
  }
  return locked;
}

/**
 * Validates whether a new breeding job can begin for `species` in Stables.
 * Requires >= 2 adults of `species` (with at least 1 unlocked parent) and an open breeding slot.
 *
 * @param {object} params
 * @returns {{ allowed: boolean, reason: string | null }}
 */
export function canStartStablesBreeding({
  species,
  animals = {},
  buildings = [],
  breedingJobs = [],
}) {
  if (!LIVESTOCK[species] || !BREEDING_BALANCE.speciesTimers[species]) {
    return { allowed: false, reason: 'Invalid livestock species.' };
  }
  const activeStables = (buildings ?? []).filter(
    (b) => b.buildingId === 'stables' && (!b.status || b.status === 'active'),
  );
  if (activeStables.length === 0) {
    return { allowed: false, reason: 'Build Stables first.' };
  }
  const totalSlots = getTotalStablesBreedingSlots(buildings);
  if ((breedingJobs ?? []).length >= totalSlots) {
    return { allowed: false, reason: `All Stables breeding slots occupied (${breedingJobs.length}/${totalSlots}).` };
  }
  const locked = getLockedBreedingParents(breedingJobs);
  const totalAdults = Math.max(0, Math.floor(animals?.[species] ?? 0));
  const freeAdults = totalAdults - (locked[species] ?? 0);
  if (totalAdults < 2 || freeAdults < 1) {
    return {
      allowed: false,
      reason: `Requires at least 2 mature ${LIVESTOCK[species].name}s (1 free for gestation).`,
    };
  }
  return { allowed: true, reason: null };
}

/**
 * Creates a new Stables breeding job with multiplicative Tier/Level/Capital duration scaling.
 *
 * @param {object} params
 * @returns {object} Serialized breeding nursery job.
 */
export function createBreedingJob({
  id,
  stablesBuilding,
  species,
  isCapital = false,
}) {
  const base = BREEDING_BALANCE.speciesTimers[species] ?? { gestationDays: 12, growthDays: 18 };
  const tier = stablesBuilding?.tier ?? 2;
  const level = stablesBuilding?.level ?? 1;
  const scaleDays = (d) =>
    Math.max(
      1,
      Math.round(
        (calculateScaledActionHours({
          baseHours: d * HOURS_PER_INGAME_DAY,
          buildingTier: tier,
          minTier: 2,
          buildingLevel: level,
          isCapital,
        }) /
          HOURS_PER_INGAME_DAY) *
          10,
      ) / 10,
    );

  return {
    id,
    species,
    stablesInstanceId: stablesBuilding?.instanceId ?? null,
    phase: 'gestation',
    gestationDaysRequired: scaleDays(base.gestationDays),
    gestationProgressDays: 0,
    growthDaysRequired: scaleDays(base.growthDays),
    growthProgressDays: 0,
    pausedByHunger: false,
  };
}

/**
 * Consumes `1` unit of any available grain (`grain`, `rye`, `rice`, `millet`) from inventory.
 *
 * @param {Record<string, number>} inventory
 * @returns {{ ok: boolean, consumedId: string | null }}
 */
function consumeAnyGrain(inventory) {
  for (const grainId of GRAIN_ITEM_IDS) {
    if ((inventory[grainId] ?? 0) >= 1) {
      inventory[grainId] -= 1;
      if (inventory[grainId] <= 0) delete inventory[grainId];
      return { ok: true, consumedId: grainId };
    }
  }
  return { ok: false, consumedId: null };
}

/**
 * Advances all Stables breeding jobs by `elapsedDays` (typically 1 day per daily tick):
 * - `gestation`: increments until reaching `gestationDaysRequired`, then transitions to `growth` (releasing parent).
 * - `growth`: consumes `1 any-grain + 1 water bowl` per day; pauses cleanly if rations are missing.
 * - Maturity: graduates directly into `animals[species]` if matching housing (`Stables` or `Animal Pen`) has space,
 *   otherwise waits in `phase: 'ready'` until space opens.
 *
 * @param {object} params
 * @returns {{
 *   breedingJobs: Array<object>,
 *   animals: Record<string, number>,
 *   inventory: Record<string, number>,
 *   water: number,
 *   matured: Record<string, number>,
 * }}
 */
export function advanceDailyBreedingJobs({
  breedingJobs = [],
  animals = {},
  buildings = [],
  inventory = {},
  water = 0,
  elapsedDays = 1,
}) {
  const nextInventory = { ...inventory };
  let nextWater = water;
  const nextAnimals = { ...animals };
  const matured = {};
  let nextJobs = (breedingJobs ?? []).map((j) => ({ ...j }));

  const hasHousingSpace = (species) => {
    const status = getAnimalHousingStatus(nextAnimals, buildings);
    if (STABLES_SPECIES.includes(species)) {
      return status.stablesUsed < status.stablesCap;
    }
    return status.penUsed < status.penCap;
  };

  for (let d = 0; d < Math.max(0, Math.floor(elapsedDays)); d += 1) {
    const survivingJobs = [];
    for (const job of nextJobs) {
      if (job.phase === 'gestation') {
        job.gestationProgressDays += 1;
        if (job.gestationProgressDays >= job.gestationDaysRequired) {
          job.phase = 'growth';
          job.growthProgressDays = 0;
        }
        survivingJobs.push(job);
        continue;
      }

      if (job.phase === 'growth') {
        const hasGrain = GRAIN_ITEM_IDS.some((id) => (nextInventory[id] ?? 0) >= 1);
        if (!hasGrain || nextWater < 1) {
          job.pausedByHunger = true;
          survivingJobs.push(job);
          continue;
        }
        consumeAnyGrain(nextInventory);
        nextWater -= 1;
        job.pausedByHunger = false;
        job.growthProgressDays += 1;

        if (job.growthProgressDays >= job.growthDaysRequired) {
          if (hasHousingSpace(job.species)) {
            nextAnimals[job.species] = (nextAnimals[job.species] ?? 0) + 1;
            matured[job.species] = (matured[job.species] ?? 0) + 1;
          } else {
            job.phase = 'ready';
            survivingJobs.push(job);
          }
        } else {
          survivingJobs.push(job);
        }
        continue;
      }

      if (job.phase === 'ready') {
        if (hasHousingSpace(job.species)) {
          nextAnimals[job.species] = (nextAnimals[job.species] ?? 0) + 1;
          matured[job.species] = (matured[job.species] ?? 0) + 1;
        } else {
          survivingJobs.push(job);
        }
      }
    }
    nextJobs = survivingJobs;
  }

  return {
    breedingJobs: nextJobs,
    animals: nextAnimals,
    inventory: nextInventory,
    water: nextWater,
    matured,
  };
}

/**
 * Feeds Livestock in active Animal Pens & Stables (1 any-grain + 1 water bowl/day)
 * and collects daily Manure plus Milk, Wool, and Eggs.
 *
 * @param {object} params
 * @returns {{
 *   inventory: Record<string, number>,
 *   water: number,
 *   produced: Record<string, number>,
 *   unfedAnimals: number,
 * }}
 */
export function advanceDailyLivestock({ animals = {}, inventory = {}, water = 0 }) {
  const nextInventory = { ...inventory };
  let nextWater = water;
  const produced = {};
  let unfedAnimals = 0;

  for (const [animalId, count] of Object.entries(animals ?? {})) {
    const qty = Math.max(0, Math.floor(count));
    if (qty <= 0) continue;
    const spec = LIVESTOCK[animalId];
    if (!spec) continue;

    let fedCount = 0;
    for (let i = 0; i < qty; i += 1) {
      const hasGrain = GRAIN_ITEM_IDS.some((id) => (nextInventory[id] ?? 0) >= spec.dailyFeedQty);
      const waterNeed = spec.dailyWaterJars ?? 1;
      if (!hasGrain || nextWater < waterNeed) {
        break;
      }
      // Consume feed unit(s)
      let remainingNeed = spec.dailyFeedQty;
      for (const grainId of GRAIN_ITEM_IDS) {
        if (remainingNeed <= 0) break;
        const avail = nextInventory[grainId] ?? 0;
        if (avail <= 0) continue;
        const take = Math.min(avail, remainingNeed);
        nextInventory[grainId] = avail - take;
        if (nextInventory[grainId] <= 0) delete nextInventory[grainId];
        remainingNeed -= take;
      }
      nextWater -= waterNeed;
      fedCount += 1;
    }

    unfedAnimals += qty - fedCount;
    if (fedCount > 0) {
      const manureQty = fedCount * spec.dailyManure;
      if (manureQty > 0) produced.manure = (produced.manure ?? 0) + manureQty;
      if (spec.dailyOutputId && spec.dailyOutputQty > 0) {
        const outQty = fedCount * spec.dailyOutputQty;
        produced[spec.dailyOutputId] = (produced[spec.dailyOutputId] ?? 0) + outQty;
      }
    }
  }

  return { inventory: nextInventory, water: nextWater, produced, unfedAnimals };
}

/**
 * Advances daily Apiary honeycomb production (`1/hive/day * level bonus`), pausing below `5°C`.
 *
 * @param {object} params
 * @returns {{ tileDetails: Record<string, object>, honeycombProduced: number, pausedByCold: boolean }}
 */
export function advanceDailyApiaries({
  buildings = [],
  tileDetails = {},
  ambientTempC = 15,
}) {
  if (ambientTempC < FARMING_BALANCE.apiaryMinTempC) {
    return { tileDetails, honeycombProduced: 0, pausedByCold: true };
  }

  const nextDetails = { ...tileDetails };
  let totalWhole = 0;

  for (const bld of buildings ?? []) {
    if (bld.buildingId !== 'apiary' || (bld.status && bld.status !== 'active')) continue;
    const key = `${bld.x},${bld.y}`;
    const detail = { ...(nextDetails[key] ?? {}) };
    const maxHives = BUILDINGS.apiary.beehivesByTier?.[bld.tier ?? 2] ?? 1;
    const activeHives = Math.min(maxHives, Math.max(0, Math.floor(detail.apiaryHives ?? 0)));
    if (activeHives <= 0) continue;

    const levelBonus = 1 + Math.max(0, (bld.level ?? 1) - 1) * FARMING_BALANCE.apiaryYieldLevelStep;
    const rawGain = activeHives * levelBonus + (detail.apiaryCarry ?? 0);
    const whole = Math.floor(rawGain + 1e-9);
    detail.apiaryCarry = Math.round((rawGain - whole) * 1000) / 1000;
    nextDetails[key] = detail;
    totalWhole += whole;
  }

  return { tileDetails: nextDetails, honeycombProduced: totalWhole, pausedByCold: false };
}

/**
 * Advances all active Crop Fields, Greenhouses, and Orchards by `elapsedDays` in-game days
 * using immediate daily auto-production (zero waiting/maturity timers):
 * - Planted slots produce `plantedSlots * baseDailyYield * levelMult * nutrientMult * climateMult` per day.
 * - Grain crops also produce daily Straw (`round(mainYield * secondaryYieldRatio)`).
 * - Outside temp/moisture comfort range: pauses cleanly (`0/day`, `status: 'paused'`) without killing plants.
 * - Greenhouses expand crop temp tolerance by `±10°C` and buffer moisture into `[0.15, 0.95]`.
 * - Required `N/P/K` drains daily proportional to planted fraction; at `0`, yield drops to `25%`.
 *
 * @param {object} params
 * @returns {{ tileDetails: Record<string, object>, inventory: Record<string, number>, produced: Record<string, number> }}
 */
export function advanceCropFieldsAndOrchards({
  buildings = [],
  territory = null,
  tileDetails = {},
  inventory = {},
  ambientTempC = 15,
  moistureOffset = 0,
  cropGrowthMult = 1,
  dailyPotassiumBonus = 0,
  elapsedDays = 1,
}) {
  if (elapsedDays <= 0) {
    return { tileDetails, inventory, produced: {} };
  }
  const nextDetails = { ...tileDetails };
  const nextInventory = { ...inventory };
  const produced = {};
  const size = territory?.size ?? 25;
  const maxStorage = calculateStorageCapacity(buildings).totalCapacity;
  let usedStorage = calculateStorageUsed(nextInventory);

  const creditItem = (resId, qty) => {
    const whole = Math.max(0, Math.floor(qty));
    if (!resId || whole <= 0) return;
    const bulk = RESOURCES[resId]?.sizeClass ?? 1;
    const fit = Math.min(whole, Math.floor(Math.max(0, maxStorage - usedStorage) / bulk));
    if (fit <= 0) return;
    nextInventory[resId] = (nextInventory[resId] ?? 0) + fit;
    usedStorage += fit * bulk;
    produced[resId] = (produced[resId] ?? 0) + fit;
  };

  for (const bld of buildings) {
    if (bld.status && bld.status !== 'active') continue;
    const key = `${bld.x},${bld.y}`;
    const tile = territory?.tiles?.[bld.y * size + bld.x];
    const rawMoist = Math.max(
      0,
      Math.min(1, (Number(tile?.moisture ?? 0.5) || 0.5) + (Number(moistureOffset) || 0)),
    );

    if (bld.buildingId === 'crop_field' || bld.buildingId === 'greenhouse') {
      const isGreenhouse = bld.buildingId === 'greenhouse';
      const detail = { ...(nextDetails[key] ?? {}) };
      const plot = detail.cropPlot
        ? { ...detail.cropPlot, nutrients: normalizeCropNutrients(detail.cropPlot.nutrients) }
        : createEmptyCropPlot();
      const bldDef = BUILDINGS[bld.buildingId];
      const maxSlots = bldDef?.slotsByTier?.[bld.tier ?? bldDef.tier] ?? 64;
      const levelMult = 1 + Math.max(0, (bld.level ?? 1) - 1) * FARMING_BALANCE.cropYieldLevelStep;
      const effMoist = isGreenhouse
        ? Math.max(GREENHOUSE_BALANCE.minMoisture, Math.min(GREENHOUSE_BALANCE.maxMoisture, rawMoist))
        : rawMoist;

      for (let d = 0; d < elapsedDays; d += 1) {
        if (dailyPotassiumBonus > 0) {
          plot.nutrients.K = Math.min(100, Math.round((plot.nutrients.K + dailyPotassiumBonus) * 10) / 10);
        }

        const crop = plot.cropId ? CROPS[plot.cropId] : null;
        const planted = Math.max(0, Math.floor(plot.plantedSlots ?? plot.survivingSlots ?? 0));

        for (const nKey of ['N', 'P', 'K']) {
          if (!crop || crop.nutrientType !== nKey || planted <= 0) {
            plot.nutrients[nKey] = Math.min(100, Math.round((plot.nutrients[nKey] + 2) * 10) / 10);
          }
        }

        if (!crop || planted <= 0) {
          plot.status = 'empty';
          plot.pausedByClimate = false;
          plot.lowNutrient = false;
          continue;
        }

        const minTemp = crop.minTempC - (isGreenhouse ? GREENHOUSE_BALANCE.tempBufferC : 0);
        const maxTemp = crop.maxTempC + (isGreenhouse ? GREENHOUSE_BALANCE.tempBufferC : 0);
        const outOfTemp = ambientTempC < minTemp || ambientTempC > maxTemp;
        const outOfMoist =
          effMoist < (crop.minMoisture ?? 0) || effMoist > (crop.maxMoisture ?? 1);

        if (outOfTemp || outOfMoist) {
          plot.status = 'paused';
          plot.pausedByClimate = true;
          continue;
        }

        plot.pausedByClimate = false;
        plot.status = 'producing';

        const curNutrient = plot.nutrients[crop.nutrientType] ?? 0;
        const lowNutrient = curNutrient <= 0;
        plot.lowNutrient = lowNutrient;
        const nutrientMult = lowNutrient ? FARMING_BALANCE.zeroNutrientYieldMult : 1;
        const basePerSeed = crop.dailyYieldPerPlant ?? FARMING_BALANCE.cropDailyBaseYieldPerSeed;
        const climMult = Math.max(0.25, Number(cropGrowthMult) || 1);
        const mainYield = Math.max(
          1,
          Math.round(planted * basePerSeed * levelMult * nutrientMult * climMult),
        );

        creditItem(crop.harvestItemId, mainYield);
        if (crop.secondaryHarvestItemId && crop.secondaryYieldRatio > 0) {
          const secYield = Math.max(1, Math.round(mainYield * crop.secondaryYieldRatio));
          creditItem(crop.secondaryHarvestItemId, secYield);
        }

        const drainFraction = Math.min(1, planted / Math.max(1, maxSlots));
        const drain = FARMING_BALANCE.cropDailyNutrientDrain * drainFraction;
        plot.nutrients[crop.nutrientType] = Math.max(
          0,
          Math.round((curNutrient - drain) * 10) / 10,
        );
      }

      plot.survivingSlots = Math.max(0, Math.floor(plot.plantedSlots ?? 0));
      detail.cropPlot = plot;
      nextDetails[key] = detail;
    }

    if (bld.buildingId === 'orchard') {
      const detail = { ...(nextDetails[key] ?? {}) };
      const plot = detail.orchardPlot ? { ...detail.orchardPlot } : createEmptyOrchardPlot();
      const tree = ORCHARD_TREES[plot.treeId] ?? ORCHARD_TREES.apple_tree;
      const levelMult = 1 + Math.max(0, (bld.level ?? 1) - 1) * FARMING_BALANCE.orchardYieldLevelStep;
      const planted = Math.max(0, Math.floor(plot.plantedSlots ?? plot.survivingSlots ?? 0));

      for (let d = 0; d < elapsedDays; d += 1) {
        if (planted <= 0) {
          plot.status = 'empty';
          plot.pausedByClimate = false;
          continue;
        }
        const outOfTemp = ambientTempC < tree.minTempC || ambientTempC > tree.maxTempC;
        const outOfMoist =
          rawMoist < (tree.minMoisture ?? 0) || rawMoist > (tree.maxMoisture ?? 1);

        if (outOfTemp || outOfMoist) {
          plot.status = 'paused';
          plot.pausedByClimate = true;
          continue;
        }

        plot.pausedByClimate = false;
        plot.status = 'producing';
        const basePerTree = tree.dailyYieldPerTree ?? FARMING_BALANCE.orchardDailyBaseYieldPerTree;
        const climMult = Math.max(0.25, Number(cropGrowthMult) || 1);
        const dailyFruit = Math.max(1, Math.round(planted * basePerTree * levelMult * climMult));
        creditItem(tree.outputItemId, dailyFruit);
      }

      plot.survivingSlots = planted;
      detail.orchardPlot = plot;
      nextDetails[key] = detail;
    }
  }

  return { tileDetails: nextDetails, inventory: nextInventory, produced };
}

/**
 * Computes active daily production streams (`/day`) for Crop Fields, Greenhouses, Orchards,
 * and Apiaries using daily mean ambient temperature (prevents diurnal pause flicker).
 *
 * @param {object} params
 * @returns {Array<{
 *   buildingKey: string,
 *   buildingId: string,
 *   buildingName: string,
 *   resourceId: string,
 *   name: string,
 *   ratePerDay: number,
 *   pausedByClimate: boolean,
 *   lowNutrient: boolean,
 * }>}
 */
/**
 * Splits a virtual-time interval `[startMs, endMs]` into exact `daylightMs` (`06:00–18:00`)
 * and `nightMs` (`18:00–06:00`) durations in `O(1)` time, matching `getCalendarState`.
 * Prevents login-timing exploits on borderline day/night crop temperatures.
 *
 * @param {number} startMs - Start timestamp in virtual ms.
 * @param {number} endMs - End timestamp in virtual ms.
 * @returns {{ daylightMs: number, nightMs: number }}
 */
export function splitDaylightAndNightMs(startMs, endMs) {
  const safeStart = Math.max(0, Number(startMs) || 0);
  const safeEnd = Math.max(safeStart, Number(endMs) || 0);
  const total = safeEnd - safeStart;
  if (total <= 0) return { daylightMs: 0, nightMs: 0 };

  const dayMs = REAL_MS_PER_INGAME_DAY;
  const dayStart = 6 * REAL_MS_PER_INGAME_HOUR;
  const dayEnd = 18 * REAL_MS_PER_INGAME_HOUR;
  const dayLen = dayEnd - dayStart;

  const daylightPrefix = (t) => {
    const fullDays = Math.floor(t / dayMs);
    const rem = t - fullDays * dayMs;
    const partial = Math.max(0, Math.min(rem, dayEnd) - dayStart);
    return fullDays * dayLen + partial;
  };

  const daylightMs = Math.max(0, Math.min(total, daylightPrefix(safeEnd) - daylightPrefix(safeStart)));
  return { daylightMs, nightMs: total - daylightMs };
}

/**
 * Computes active daily production streams (`/day`) for Crop Fields, Greenhouses, Orchards,
 * and Apiaries. When `dayTempC` and `nightTempC` are provided, evaluates both diurnal halves
 * so borderline tiles accurately report `50%` daily rate (`activeFraction: 0.5`).
 *
 * @param {object} params
 * @returns {Array<{
 *   buildingKey: string,
 *   buildingId: string,
 *   buildingName: string,
 *   resourceId: string,
 *   name: string,
 *   ratePerDay: number,
 *   pausedByClimate: boolean,
 *   lowNutrient: boolean,
 *   dayActive: boolean,
 *   nightActive: boolean,
 *   activeFraction: number,
 * }>}
 */
export function getFarmingDailyProductionStreams({
  buildings = [],
  territory = null,
  tileDetails = {},
  ambientTempC = 15,
  dayTempC = null,
  nightTempC = null,
  isDaylightNow = null,
  moistureOffset = 0,
  cropGrowthMult = 1,
}) {
  const streams = [];
  const size = territory?.size ?? 25;
  const climMult = Math.max(0.25, Number(cropGrowthMult) || 1);
  const useDiurnal = Number.isFinite(dayTempC) && Number.isFinite(nightTempC);

  const evalWindow = (minT, maxT, moistOk) => {
    if (!moistOk) {
      return { dayActive: false, nightActive: false, activeFraction: 0, pausedByClimate: true };
    }
    if (!useDiurnal) {
      const ok = ambientTempC >= minT && ambientTempC <= maxT;
      return { dayActive: ok, nightActive: ok, activeFraction: ok ? 1 : 0, pausedByClimate: !ok };
    }
    const dayActive = dayTempC >= minT && dayTempC <= maxT;
    const nightActive = nightTempC >= minT && nightTempC <= maxT;
    const activeFraction = (dayActive ? 0.5 : 0) + (nightActive ? 0.5 : 0);
    const pausedByClimate =
      isDaylightNow === null ? activeFraction === 0 : !(isDaylightNow ? dayActive : nightActive);
    return { dayActive, nightActive, activeFraction, pausedByClimate };
  };

  for (const bld of buildings ?? []) {
    if (bld.status && bld.status !== 'active') continue;
    const def = BUILDINGS[bld.buildingId];
    if (!def) continue;
    const key = `${bld.x},${bld.y}`;
    const detail = tileDetails?.[key] ?? {};
    const tile = territory?.tiles?.[bld.y * size + bld.x];
    const rawMoist = Math.max(
      0,
      Math.min(1, (Number(tile?.moisture ?? 0.5) || 0.5) + (Number(moistureOffset) || 0)),
    );

    if (bld.buildingId === 'apiary') {
      const maxHives = def.beehivesByTier?.[bld.tier ?? def.tier ?? 2] ?? 1;
      const activeHives = Math.min(maxHives, Math.max(0, Math.floor(detail.apiaryHives ?? 0)));
      if (activeHives <= 0) continue;
      const win = evalWindow(FARMING_BALANCE.apiaryMinTempC, Infinity, true);
      const lvMult = 1 + Math.max(0, (bld.level ?? 1) - 1) * FARMING_BALANCE.apiaryYieldLevelStep;
      const rate = Math.round(activeHives * lvMult * win.activeFraction * 100) / 100;
      streams.push({
        buildingKey: key,
        buildingId: bld.buildingId,
        buildingName: def.name,
        resourceId: 'honeycomb',
        name: RESOURCES.honeycomb?.name ?? 'Honeycomb',
        ratePerDay: rate,
        pausedByClimate: win.pausedByClimate,
        lowNutrient: false,
        dayActive: win.dayActive,
        nightActive: win.nightActive,
        activeFraction: win.activeFraction,
      });
      continue;
    }

    if (bld.buildingId === 'crop_field' || bld.buildingId === 'greenhouse') {
      const isGreenhouse = bld.buildingId === 'greenhouse';
      const plot = detail.cropPlot
        ? { ...detail.cropPlot, nutrients: normalizeCropNutrients(detail.cropPlot.nutrients) }
        : null;
      const crop = plot?.cropId ? CROPS[plot.cropId] : null;
      const planted = Math.max(0, Math.floor(plot?.plantedSlots ?? plot?.survivingSlots ?? 0));
      if (!crop || planted <= 0) continue;

      const effMoist = isGreenhouse
        ? Math.max(GREENHOUSE_BALANCE.minMoisture, Math.min(GREENHOUSE_BALANCE.maxMoisture, rawMoist))
        : rawMoist;
      const minTemp = crop.minTempC - (isGreenhouse ? GREENHOUSE_BALANCE.tempBufferC : 0);
      const maxTemp = crop.maxTempC + (isGreenhouse ? GREENHOUSE_BALANCE.tempBufferC : 0);
      const moistOk = effMoist >= (crop.minMoisture ?? 0) && effMoist <= (crop.maxMoisture ?? 1);
      const win = evalWindow(minTemp, maxTemp, moistOk);
      const curNutrient = plot.nutrients[crop.nutrientType] ?? 0;
      const lowNutrient = curNutrient <= 0;
      const nutrientMult = lowNutrient ? FARMING_BALANCE.zeroNutrientYieldMult : 1;
      const levelMult = 1 + Math.max(0, (bld.level ?? 1) - 1) * FARMING_BALANCE.cropYieldLevelStep;
      const basePerSeed = crop.dailyYieldPerPlant ?? FARMING_BALANCE.cropDailyBaseYieldPerSeed;
      const mainRate =
        Math.round(planted * basePerSeed * levelMult * nutrientMult * climMult * win.activeFraction * 100) / 100;

      streams.push({
        buildingKey: key,
        buildingId: bld.buildingId,
        buildingName: def.name,
        resourceId: crop.harvestItemId,
        name: RESOURCES[crop.harvestItemId]?.name ?? crop.harvestItemId,
        ratePerDay: mainRate,
        pausedByClimate: win.pausedByClimate,
        lowNutrient,
        dayActive: win.dayActive,
        nightActive: win.nightActive,
        activeFraction: win.activeFraction,
      });
      if (crop.secondaryHarvestItemId && crop.secondaryYieldRatio > 0) {
        const secRate = Math.round(mainRate * crop.secondaryYieldRatio * 100) / 100;
        streams.push({
          buildingKey: key,
          buildingId: bld.buildingId,
          buildingName: def.name,
          resourceId: crop.secondaryHarvestItemId,
          name: RESOURCES[crop.secondaryHarvestItemId]?.name ?? crop.secondaryHarvestItemId,
          ratePerDay: secRate,
          pausedByClimate: win.pausedByClimate,
          lowNutrient,
          dayActive: win.dayActive,
          nightActive: win.nightActive,
          activeFraction: win.activeFraction,
        });
      }
      continue;
    }

    if (bld.buildingId === 'orchard') {
      const plot = detail.orchardPlot ?? null;
      const planted = Math.max(0, Math.floor(plot?.plantedSlots ?? plot?.survivingSlots ?? 0));
      if (!plot || planted <= 0) continue;
      const tree = ORCHARD_TREES[plot.treeId] ?? ORCHARD_TREES.apple_tree;
      const moistOk = rawMoist >= (tree.minMoisture ?? 0) && rawMoist <= (tree.maxMoisture ?? 1);
      const win = evalWindow(tree.minTempC, tree.maxTempC, moistOk);
      const levelMult = 1 + Math.max(0, (bld.level ?? 1) - 1) * FARMING_BALANCE.orchardYieldLevelStep;
      const basePerTree = tree.dailyYieldPerTree ?? FARMING_BALANCE.orchardDailyBaseYieldPerTree;
      const fruitRate = Math.round(planted * basePerTree * levelMult * climMult * win.activeFraction * 100) / 100;
      streams.push({
        buildingKey: key,
        buildingId: bld.buildingId,
        buildingName: def.name,
        resourceId: tree.outputItemId,
        name: RESOURCES[tree.outputItemId]?.name ?? tree.outputItemId,
        ratePerDay: fruitRate,
        pausedByClimate: win.pausedByClimate,
        lowNutrient: false,
        dayActive: win.dayActive,
        nightActive: win.nightActive,
        activeFraction: win.activeFraction,
      });
    }
  }

  return streams;
}

/**
 * Continuously advances Crop Fields, Greenhouses, Orchards, and Apiaries by `deltaVirtualMs`
 * using fractional `productionCarry`. When diurnal parameters (`dayTempC`, `nightTempC`,
 * `daylightMs`, `nightMs`) are passed, credits production and drains active N/P/K separately
 * across daylight vs night halves to eliminate login-timing exploits.
 *
 * @param {object} params
 * @returns {{
 *   tileDetails: Record<string, object>,
 *   inventory: Record<string, number>,
 *   productionCarry: Record<string, number>,
 *   produced: Record<string, number>,
 * }}
 */
export function advanceContinuousFarming({
  buildings = [],
  territory = null,
  tileDetails = {},
  inventory = {},
  productionCarry = {},
  ambientTempC = 15,
  dayTempC = null,
  nightTempC = null,
  daylightMs = null,
  nightMs = null,
  isDaylightNow = null,
  moistureOffset = 0,
  cropGrowthMult = 1,
  dailyPotassiumBonus = 0,
  deltaVirtualMs = 0,
}) {
  const deltaDays = Math.max(0, (Number(deltaVirtualMs) || 0) / REAL_MS_PER_INGAME_DAY);
  if (deltaDays <= 0) {
    return { tileDetails, inventory, productionCarry, produced: {} };
  }

  const useDiurnal =
    Number.isFinite(dayTempC) &&
    Number.isFinite(nightTempC) &&
    Number.isFinite(daylightMs) &&
    Number.isFinite(nightMs);

  const nextDetails = { ...tileDetails };
  const nextInventory = { ...inventory };
  const nextCarry = { ...(productionCarry ?? {}) };
  const produced = {};
  const size = territory?.size ?? 25;
  const maxStorage = calculateStorageCapacity(buildings, nextInventory).totalCapacity;
  let usedStorage = calculateStorageUsed(nextInventory);
  const climMult = Math.max(0.25, Number(cropGrowthMult) || 1);

  const creditWholeFromCarry = (carryKey, resId, ratePerDay, activeDays) => {
    if (!resId || ratePerDay <= 0 || activeDays <= 0) return;
    const acc = (nextCarry[carryKey] ?? 0) + ratePerDay * activeDays;
    const whole = Math.floor(acc + 1e-9);
    let deposited = 0;
    if (whole > 0) {
      const bulk = Math.max(1, RESOURCES[resId]?.sizeClass ?? 1);
      const fit = Math.min(whole, Math.floor(Math.max(0, maxStorage - usedStorage) / bulk));
      if (fit > 0) {
        nextInventory[resId] = (nextInventory[resId] ?? 0) + fit;
        usedStorage += fit * bulk;
        produced[resId] = (produced[resId] ?? 0) + fit;
        deposited = fit;
      }
      // Cap uncollected overflow below 1.0 when storage is completely full so it doesn't spike later.
      const remainder = acc - deposited;
      nextCarry[carryKey] = fit < whole
        ? Math.min(0.999, Math.round(remainder * 10000) / 10000)
        : Math.round(remainder * 10000) / 10000;
    } else {
      nextCarry[carryKey] = Math.round(acc * 10000) / 10000;
    }
  };

  const evalDiurnalActive = (minT, maxT, moistOk) => {
    if (!moistOk) {
      return { dayOk: false, nightOk: false, activeDays: 0, pausedNow: true };
    }
    if (!useDiurnal) {
      const ok = ambientTempC >= minT && ambientTempC <= maxT;
      return { dayOk: ok, nightOk: ok, activeDays: ok ? deltaDays : 0, pausedNow: !ok };
    }
    const dayOk = dayTempC >= minT && dayTempC <= maxT;
    const nightOk = nightTempC >= minT && nightTempC <= maxT;
    const activeMs = (dayOk ? Math.max(0, daylightMs) : 0) + (nightOk ? Math.max(0, nightMs) : 0);
    const activeDays = activeMs / REAL_MS_PER_INGAME_DAY;
    const pausedNow =
      isDaylightNow === null ? activeDays <= 0 : !(isDaylightNow ? dayOk : nightOk);
    return { dayOk, nightOk, activeDays, pausedNow };
  };

  for (const bld of buildings ?? []) {
    if (bld.status && bld.status !== 'active') continue;
    const key = `${bld.x},${bld.y}`;
    const def = BUILDINGS[bld.buildingId];
    if (!def) continue;
    const tile = territory?.tiles?.[bld.y * size + bld.x];
    const rawMoist = Math.max(
      0,
      Math.min(1, (Number(tile?.moisture ?? 0.5) || 0.5) + (Number(moistureOffset) || 0)),
    );

    if (bld.buildingId === 'apiary') {
      const detail = { ...(nextDetails[key] ?? {}) };
      const maxHives = def.beehivesByTier?.[bld.tier ?? def.tier ?? 2] ?? 1;
      const activeHives = Math.min(maxHives, Math.max(0, Math.floor(detail.apiaryHives ?? 0)));
      if (activeHives <= 0) continue;
      const win = evalDiurnalActive(FARMING_BALANCE.apiaryMinTempC, Infinity, true);
      if (win.activeDays > 0) {
        const lvMult = 1 + Math.max(0, (bld.level ?? 1) - 1) * FARMING_BALANCE.apiaryYieldLevelStep;
        creditWholeFromCarry(`${key}:apiary:honeycomb`, 'honeycomb', activeHives * lvMult, win.activeDays);
      }
      nextDetails[key] = detail;
      continue;
    }

    if (bld.buildingId === 'crop_field' || bld.buildingId === 'greenhouse') {
      const isGreenhouse = bld.buildingId === 'greenhouse';
      const detail = { ...(nextDetails[key] ?? {}) };
      const plot = detail.cropPlot
        ? { ...detail.cropPlot, nutrients: normalizeCropNutrients(detail.cropPlot.nutrients) }
        : createEmptyCropPlot();
      const maxSlots = def.slotsByTier?.[bld.tier ?? def.tier] ?? 64;
      const crop = plot.cropId ? CROPS[plot.cropId] : null;
      const planted = Math.max(0, Math.floor(plot.plantedSlots ?? plot.survivingSlots ?? 0));

      for (const nKey of ['N', 'P', 'K']) {
        if (!crop || crop.nutrientType !== nKey || planted <= 0) {
          plot.nutrients[nKey] = Math.min(100, Math.round((plot.nutrients[nKey] + 2 * deltaDays) * 1000) / 1000);
        }
      }
      if (dailyPotassiumBonus > 0) {
        plot.nutrients.K = Math.min(
          100,
          Math.round((plot.nutrients.K + dailyPotassiumBonus * deltaDays) * 1000) / 1000,
        );
      }

      if (!crop || planted <= 0) {
        plot.status = 'empty';
        plot.pausedByClimate = false;
        plot.lowNutrient = false;
        plot.dayActive = false;
        plot.nightActive = false;
        plot.survivingSlots = 0;
        detail.cropPlot = plot;
        nextDetails[key] = detail;
        continue;
      }

      const effMoist = isGreenhouse
        ? Math.max(GREENHOUSE_BALANCE.minMoisture, Math.min(GREENHOUSE_BALANCE.maxMoisture, rawMoist))
        : rawMoist;
      const minTemp = crop.minTempC - (isGreenhouse ? GREENHOUSE_BALANCE.tempBufferC : 0);
      const maxTemp = crop.maxTempC + (isGreenhouse ? GREENHOUSE_BALANCE.tempBufferC : 0);
      const moistOk = effMoist >= (crop.minMoisture ?? 0) && effMoist <= (crop.maxMoisture ?? 1);
      const win = evalDiurnalActive(minTemp, maxTemp, moistOk);

      plot.dayActive = win.dayOk;
      plot.nightActive = win.nightOk;
      plot.pausedByClimate = win.pausedNow;
      plot.status = win.pausedNow ? 'paused' : 'producing';

      if (win.activeDays > 0) {
        const curNutrient = plot.nutrients[crop.nutrientType] ?? 0;
        const lowNutrient = curNutrient <= 0;
        plot.lowNutrient = lowNutrient;
        const nutrientMult = lowNutrient ? FARMING_BALANCE.zeroNutrientYieldMult : 1;
        const levelMult = 1 + Math.max(0, (bld.level ?? 1) - 1) * FARMING_BALANCE.cropYieldLevelStep;
        const basePerSeed = crop.dailyYieldPerPlant ?? FARMING_BALANCE.cropDailyBaseYieldPerSeed;
        const mainRate = planted * basePerSeed * levelMult * nutrientMult * climMult;

        creditWholeFromCarry(`${key}:crop:${crop.harvestItemId}`, crop.harvestItemId, mainRate, win.activeDays);
        if (crop.secondaryHarvestItemId && crop.secondaryYieldRatio > 0) {
          creditWholeFromCarry(
            `${key}:crop:${crop.secondaryHarvestItemId}`,
            crop.secondaryHarvestItemId,
            mainRate * crop.secondaryYieldRatio,
            win.activeDays,
          );
        }

        const drainFraction = Math.min(1, planted / Math.max(1, maxSlots));
        const drain = FARMING_BALANCE.cropDailyNutrientDrain * drainFraction * win.activeDays;
        plot.nutrients[crop.nutrientType] = Math.max(
          0,
          Math.round((curNutrient - drain) * 1000) / 1000,
        );
      }

      plot.survivingSlots = planted;
      detail.cropPlot = plot;
      nextDetails[key] = detail;
      continue;
    }

    if (bld.buildingId === 'orchard') {
      const detail = { ...(nextDetails[key] ?? {}) };
      const plot = detail.orchardPlot ? { ...detail.orchardPlot } : createEmptyOrchardPlot();
      const tree = ORCHARD_TREES[plot.treeId] ?? ORCHARD_TREES.apple_tree;
      const planted = Math.max(0, Math.floor(plot.plantedSlots ?? plot.survivingSlots ?? 0));

      if (planted <= 0) {
        plot.status = 'empty';
        plot.pausedByClimate = false;
        plot.dayActive = false;
        plot.nightActive = false;
        plot.survivingSlots = 0;
        detail.orchardPlot = plot;
        nextDetails[key] = detail;
        continue;
      }

      const moistOk = rawMoist >= (tree.minMoisture ?? 0) && rawMoist <= (tree.maxMoisture ?? 1);
      const win = evalDiurnalActive(tree.minTempC, tree.maxTempC, moistOk);
      plot.dayActive = win.dayOk;
      plot.nightActive = win.nightOk;
      plot.pausedByClimate = win.pausedNow;
      plot.status = win.pausedNow ? 'paused' : 'producing';

      if (win.activeDays > 0) {
        const levelMult = 1 + Math.max(0, (bld.level ?? 1) - 1) * FARMING_BALANCE.orchardYieldLevelStep;
        const basePerTree = tree.dailyYieldPerTree ?? FARMING_BALANCE.orchardDailyBaseYieldPerTree;
        const fruitRate = planted * basePerTree * levelMult * climMult;
        creditWholeFromCarry(`${key}:orchard:${tree.outputItemId}`, tree.outputItemId, fruitRate, win.activeDays);
      }

      plot.survivingSlots = planted;
      detail.orchardPlot = plot;
      nextDetails[key] = detail;
    }
  }

  return {
    tileDetails: nextDetails,
    inventory: nextInventory,
    productionCarry: nextCarry,
    produced,
  };
}

/**
 * Plants `1..freeSlots` seeds into a Crop Field or Greenhouse in any season.
 * Starts producing immediately on the next daily tick. Switching crop type requires Clear Field first.
 *
 * @param {object} params
 * @returns {{ planted: number, plot: object }}
 */
export function plantCropPlot({
  plot,
  cropId,
  count = null,
  availableSeedQty = 0,
  buildingTier = 2,
  buildingId = 'crop_field',
}) {
  const crop = CROPS[cropId];
  const current = plot
    ? { ...plot, nutrients: normalizeCropNutrients(plot.nutrients) }
    : createEmptyCropPlot();
  if (!crop || availableSeedQty <= 0) {
    return { planted: 0, plot: current };
  }
  const existingSlots = Math.max(0, Math.floor(current.plantedSlots ?? 0));
  if (existingSlots > 0 && current.cropId && current.cropId !== cropId) {
    return { planted: 0, plot: current };
  }
  const bldDef = BUILDINGS[buildingId] ?? BUILDINGS.crop_field;
  const maxSlots = bldDef.slotsByTier?.[buildingTier] ?? crop.slotsPerField ?? 64;
  const freeSlots = Math.max(0, maxSlots - existingSlots);
  const desired =
    count === null || count === undefined
      ? availableSeedQty
      : Math.max(0, Math.floor(Number(count) || 0));
  const planted = Math.min(freeSlots, Math.max(0, Math.floor(availableSeedQty)), desired);
  if (planted <= 0) return { planted: 0, plot: current };

  const totalSlots = existingSlots + planted;
  return {
    planted,
    plot: {
      ...current,
      cropId,
      plantedSlots: totalSlots,
      survivingSlots: totalSlots,
      status: current.pausedByClimate ? 'paused' : 'producing',
    },
  };
}

/**
 * Clears all planted crops from a Crop Field / Greenhouse while preserving N/P/K soil nutrients.
 *
 * @param {object | null} plot - Existing plot state.
 * @returns {object} Empty plot with preserved nutrients.
 */
export function clearCropPlot(plot) {
  return {
    ...createEmptyCropPlot(),
    nutrients: normalizeCropNutrients(plot?.nutrients),
  };
}

/**
 * Clears all planted trees from an Orchard plot so a new species or fresh grove can be planted.
 *
 * @returns {object} Fresh empty Orchard plot state.
 */
export function clearOrchardPlot() {
  return createEmptyOrchardPlot();
}

/**
 * Harvests a Crop Field or Greenhouse 1:1 (`plantedSlots` units of `crop.harvestItemId`,
 * zero bonus Straw or level multiplier) and empties the plot while preserving N/P/K nutrients.
 *
 * @param {object | null} plot - Current `cropPlot` state.
 * @returns {{ plot: object, itemId: string | null, quantity: number }}
 */
export function harvestCropPlot(plot) {
  const planted = Math.max(0, Math.floor(plot?.plantedSlots ?? plot?.survivingSlots ?? 0));
  const crop = plot?.cropId ? CROPS[plot.cropId] : null;
  const itemId = crop?.harvestItemId ?? null;
  return {
    plot: clearCropPlot(plot),
    itemId: planted > 0 ? itemId : null,
    quantity: itemId ? planted : 0,
  };
}

/**
 * Harvests an Orchard 1:1 (`plantedSlots` units of `tree.outputItemId` fruit, NOT saplings)
 * and empties the grove for replanting.
 *
 * @param {object | null} plot - Current `orchardPlot` state.
 * @returns {{ plot: object, itemId: string | null, quantity: number }}
 */
export function harvestOrchardPlot(plot) {
  const planted = Math.max(0, Math.floor(plot?.plantedSlots ?? plot?.survivingSlots ?? 0));
  const tree = plot?.treeId ? ORCHARD_TREES[plot.treeId] : null;
  const itemId = tree?.outputItemId ?? null;
  return {
    plot: clearOrchardPlot(),
    itemId: planted > 0 ? itemId : null,
    quantity: itemId ? planted : 0,
  };
}

/**
 * Unpacks sealed Water Barrels from inventory into active village water storage (`water`).
 * Consumes only barrels that contribute > 0 water (stops when storage hits `waterCapacity`).
 *
 * @param {object} params
 * @param {Record<string, number>} [params.inventory={}]
 * @param {number} [params.water=0]
 * @param {number} [params.waterCapacity=0]
 * @param {number | 'fill'} [params.count=1]
 * @returns {{ inventory: Record<string, number>, water: number, unpackedCount: number, waterAdded: number }}
 */
export function unpackWaterBarrels({ inventory = {}, water = 0, waterCapacity = 0, count = 1 }) {
  const perBarrel = WATER_BARREL_BALANCE.waterPerBarrel ?? 100;
  const owned = Math.max(0, Math.floor(Number(inventory?.water_barrel) || 0));
  const freeWaterSpace = Math.max(0, Math.floor((waterCapacity ?? 0) - (water ?? 0)));
  if (owned <= 0 || freeWaterSpace <= 0) {
    return { inventory, water, unpackedCount: 0, waterAdded: 0 };
  }

  const maxUsefulBarrels = Math.ceil(freeWaterSpace / perBarrel);
  const requested = count === 'fill' ? owned : Math.max(1, Math.floor(Number(count) || 1));
  const unpackedCount = Math.min(owned, requested, maxUsefulBarrels);
  if (unpackedCount <= 0) {
    return { inventory, water, unpackedCount: 0, waterAdded: 0 };
  }

  const nextInventory = { ...(inventory ?? {}) };
  const remainingBarrels = owned - unpackedCount;
  if (remainingBarrels > 0) {
    nextInventory.water_barrel = remainingBarrels;
  } else {
    delete nextInventory.water_barrel;
  }

  const waterAdded = Math.min(freeWaterSpace, unpackedCount * perBarrel);
  return {
    inventory: nextInventory,
    water: (water ?? 0) + waterAdded,
    unpackedCount,
    waterAdded,
  };
}

/**
 * Applies 1 organic fertilizer item (`manure -> N`, `bone_meal -> P`, `wood_ash -> K`).
 */
export function fertilizeCropPlot(plot, itemId = 'manure') {
  const current = plot ?? createEmptyCropPlot();
  const nutrients = normalizeCropNutrients(current.nutrients);
  const targetKey = FERTILIZER_TO_NUTRIENT[itemId] ?? 'N';

  return {
    ...current,
    lowNutrient: false,
    nutrients: {
      ...nutrients,
      [targetKey]: Math.min(100, Math.round(((nutrients[targetKey] ?? 0) + 25) * 10) / 10),
    },
  };
}

/**
 * Plants `1..freeSlots` saplings into an Orchard plot in any season.
 * Starts producing fruit immediately on the next daily tick.
 *
 * @param {object} params
 * @returns {{ planted: number, plot: object }}
 */
export function plantOrchardPlot({
  plot,
  treeId = 'apple_tree',
  count = null,
  availableSaplings = 0,
  buildingTier = 2,
}) {
  const tree = ORCHARD_TREES[treeId] ?? ORCHARD_TREES.apple_tree;
  const current = plot ?? createEmptyOrchardPlot();
  const existingSlots = Math.max(0, Math.floor(current.plantedSlots ?? current.survivingSlots ?? 0));
  if (existingSlots > 0 && current.treeId && current.treeId !== tree.id) {
    return { planted: 0, plot: current };
  }
  const maxSlots = BUILDINGS.orchard.slotsByTier?.[buildingTier] ?? tree.slotsPerOrchard ?? 9;
  const freeSlots = Math.max(0, maxSlots - existingSlots);
  const desired =
    count === null || count === undefined
      ? availableSaplings
      : Math.max(0, Math.floor(Number(count) || 0));
  const planted = Math.min(freeSlots, Math.max(0, Math.floor(availableSaplings)), desired);
  if (planted <= 0) return { planted: 0, plot: current };

  const totalSlots = existingSlots + planted;
  return {
    planted,
    plot: {
      ...current,
      treeId: tree.id,
      plantedSlots: totalSlots,
      survivingSlots: totalSlots,
      status: current.pausedByClimate ? 'paused' : 'producing',
    },
  };
}
