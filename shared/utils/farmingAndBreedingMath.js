/**
 * Pure deterministic Stage 8 farming, orchard, Apiary, livestock, and Stables breeding math.
 *
 * Isomorphic & environment-agnostic: never uses Node/DOM APIs or Math.random().
 */

import { BUILDINGS, getBuildingTierConfig } from '../config/buildings.js';
import { CROPS, LIVESTOCK, ORCHARD_TREES } from '../config/farming.js';
import { BREEDING_BALANCE, FARMING_BALANCE, WATER_BARREL_BALANCE } from '../config/gameBalance.js';
import { GRAIN_ITEM_IDS } from '../config/resources.js';
import { HOURS_PER_INGAME_DAY } from '../config/worldConstants.js';
import { calculateScaledActionHours, calculateTierLevelValue, getBestUnlockedTool } from './stoneAgeMath.js';

/** Species housed inside standalone Stables vs Farmstead Animal Pens. */
export const STABLES_SPECIES = Object.freeze(['horse', 'donkey']);
export const ANIMAL_PEN_SPECIES = Object.freeze(['goat', 'sheep', 'chicken']);

/** Maps fertilizer resource IDs to Crop Field nutrients: N (Manure), P (Bone Meal), K (Wood Ash). */
export const FERTILIZER_TO_NUTRIENT = Object.freeze({
  manure: 'N',
  bone_meal: 'P',
  wood_ash: 'K',
});

/** Normalizes legacy `A/B/C` soil nutrient keys into `N/P/K`. */
function normalizeCropNutrients(raw) {
  return {
    N: raw?.N ?? raw?.A ?? 100,
    P: raw?.P ?? raw?.B ?? 100,
    K: raw?.K ?? raw?.C ?? 100,
  };
}

/** Creates a default empty Crop Field plot state (nutrients N/P/K at 100). */
export function createEmptyCropPlot() {
  return {
    cropId: null,
    plantedSlots: 0,
    survivingSlots: 0,
    grownDays: 0,
    matureDays: 0,
    status: 'empty',
    nutrients: { N: 100, P: 100, K: 100 },
  };
}

/** Creates a default empty Orchard plot state (default apple_tree). */
export function createEmptyOrchardPlot() {
  return {
    treeId: 'apple_tree',
    plantedSlots: 0,
    survivingSlots: 0,
    grownDays: 0,
    stressedDays: 0,
    deepFreezeDays: 0,
    lastHarvestYear: 0,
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

/** Returns total concurrent breeding slots across all active Stables (`level` slots per Stables). */
export function getTotalStablesBreedingSlots(buildings = []) {
  let slots = 0;
  for (const b of buildings ?? []) {
    if (b.buildingId === 'stables' && (!b.status || b.status === 'active')) {
      slots += Math.max(1, Math.floor(b.level ?? 1)) * BREEDING_BALANCE.slotsPerStablesLevel;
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
      if (!hasGrain || nextWater < spec.dailyWaterBowls) {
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
      nextWater -= spec.dailyWaterBowls;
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
 * Advances all Crop Fields and Orchards by `elapsedDays` in-game days:
 * - Crop Fields grow all year, **pause** (never die) when required `N/P/K` reaches `0`,
 *   scale growth time by `-10%/level`, and lose slots if ambient temperature OR tile moisture
 *   is outside the crop's safe range.
 * - Orchards take `336` days to mature and **never die** from climate stress (tracking `stressedDays`
 *   and `deepFreezeDays` for `-50%` or `0%` harvest yield penalties).
 *
 * @param {object} params
 * @returns {Record<string, object>} Updated sparse tileDetails map.
 */
export function advanceCropFieldsAndOrchards({
  buildings = [],
  territory = null,
  tileDetails = {},
  ambientTempC = 15,
  moistureOffset = 0,
  cropGrowthMult = 1,
  dailyPotassiumBonus = 0,
  elapsedDays = 1,
}) {
  if (elapsedDays <= 0) return tileDetails;
  const nextDetails = { ...tileDetails };
  const size = territory?.size ?? 25;

  for (const bld of buildings) {
    if (bld.status && bld.status !== 'active') continue;
    const key = `${bld.x},${bld.y}`;
    const tile = territory?.tiles?.[bld.y * size + bld.x];
    const effectiveMoisture = Math.max(
      0,
      Math.min(1, (Number(tile?.moisture ?? 0.5) || 0.5) + (Number(moistureOffset) || 0)),
    );

    if (bld.buildingId === 'crop_field') {
      const detail = { ...(nextDetails[key] ?? {}) };
      const plot = detail.cropPlot
        ? { ...detail.cropPlot, nutrients: normalizeCropNutrients(detail.cropPlot.nutrients) }
        : createEmptyCropPlot();
      const levelSpeedFactor = Math.max(
        0.5,
        1 - Math.max(0, (bld.level ?? 1) - 1) * FARMING_BALANCE.cropGrowthLevelStep,
      );

      for (let d = 0; d < elapsedDays; d += 1) {
        if (dailyPotassiumBonus > 0) {
          plot.nutrients.K = Math.min(100, Math.round((plot.nutrients.K + dailyPotassiumBonus) * 10) / 10);
        }

        const crop = plot.cropId ? CROPS[plot.cropId] : null;
        for (const nKey of ['N', 'P', 'K']) {
          if (!crop || crop.nutrientType !== nKey || plot.status === 'empty' || plot.status === 'withered') {
            plot.nutrients[nKey] = Math.min(100, Math.round((plot.nutrients[nKey] + 2) * 10) / 10);
          }
        }

        if (!crop || plot.survivingSlots <= 0 || plot.status === 'empty' || plot.status === 'withered') continue;

        const outOfTemp = ambientTempC < crop.minTempC || ambientTempC > crop.maxTempC;
        const outOfMoist =
          effectiveMoisture < (crop.minMoisture ?? 0) || effectiveMoisture > (crop.maxMoisture ?? 1);
        if (outOfTemp || outOfMoist) {
          plot.survivingSlots = Math.max(
            0,
            Math.floor(plot.survivingSlots * (1 - FARMING_BALANCE.cropDailyClimateLossRate)),
          );
          if (plot.survivingSlots === 0) {
            plot.status = 'withered';
            continue;
          }
        }

        const requiredGrowthDays = Math.max(1, Math.round(crop.growthDays * levelSpeedFactor));
        if (plot.status === 'growing') {
          const curNutrient = plot.nutrients[crop.nutrientType] ?? 0;
          // Pause cleanly when required nutrient hits 0 (crops stay alive until fertilized).
          if (curNutrient > 0) {
            plot.pausedByNutrient = false;
            const growthStep = Math.max(0.5, Number(cropGrowthMult) || 1);
            plot.grownDays = Math.round((plot.grownDays + growthStep) * 100) / 100;
            const drainPerDay = crop.nutrientCost / requiredGrowthDays;
            plot.nutrients[crop.nutrientType] = Math.max(0, curNutrient - drainPerDay);
            if (plot.grownDays >= requiredGrowthDays) {
              plot.status = 'ready';
            }
          } else {
            plot.pausedByNutrient = true;
          }
        } else if (plot.status === 'ready') {
          plot.matureDays += 1;
          if (plot.matureDays >= crop.harvestWindowDays) {
            plot.status = 'withered';
            plot.survivingSlots = 0;
          }
        }
      }

      detail.cropPlot = plot;
      nextDetails[key] = detail;
    }

    if (bld.buildingId === 'orchard') {
      const detail = { ...(nextDetails[key] ?? {}) };
      const plot = detail.orchardPlot ? { ...detail.orchardPlot } : createEmptyOrchardPlot();
      const tree = ORCHARD_TREES[plot.treeId] ?? ORCHARD_TREES.apple_tree;

      for (let d = 0; d < elapsedDays; d += 1) {
        if (plot.survivingSlots <= 0) break;
        const deepFreeze = ambientTempC < tree.minTempC - FARMING_BALANCE.orchardDeepFreezeOffsetC;
        const outOfTemp = ambientTempC < tree.minTempC || ambientTempC > tree.maxTempC;
        const outOfMoist =
          effectiveMoisture < (tree.minMoisture ?? 0) || effectiveMoisture > (tree.maxMoisture ?? 1);

        if (deepFreeze) {
          plot.deepFreezeDays = (plot.deepFreezeDays ?? 0) + 1;
        } else if (outOfTemp || outOfMoist) {
          plot.stressedDays = (plot.stressedDays ?? 0) + 1;
        }

        if (plot.grownDays < tree.matureDays) {
          plot.grownDays += 1;
        }
      }

      detail.orchardPlot = plot;
      nextDetails[key] = detail;
    }
  }

  return nextDetails;
}

/**
 * Harvests a ready `Crop Field`, returning produced crop units + optional Straw byproduct.
 *
 * @param {object} params
 * @returns {object}
 */
export function resolveCropHarvest({ plot, unlockedTechs = [], activeMythicSteel = null }) {
  if (!plot || plot.status !== 'ready' || !plot.cropId || plot.survivingSlots <= 0) {
    return {
      harvestedQty: 0,
      itemId: null,
      secondaryItemId: null,
      secondaryQty: 0,
      items: {},
      plot: plot ?? createEmptyCropPlot(),
    };
  }
  const crop = CROPS[plot.cropId];
  const normalizedNutrients = normalizeCropNutrients(plot.nutrients);
  const hoeTool = getBestUnlockedTool(unlockedTechs, 'hoe', activeMythicSteel);
  const sickleTool = getBestUnlockedTool(unlockedTechs, 'sickle', activeMythicSteel);
  const toolBonus = (hoeTool?.modifiers?.yieldBonus ?? 0) + (sickleTool?.modifiers?.yieldBonus ?? 0);
  const nutrientFactor = Math.max(0.35, Math.min(1, 0.35 + (normalizedNutrients[crop.nutrientType] ?? 0) / 150));
  const avgYield = (crop.yieldMin + crop.yieldMax) / 2 + toolBonus;
  const harvestedQty = Math.max(1, Math.round(plot.survivingSlots * avgYield * nutrientFactor));

  const secondaryItemId = crop.secondaryHarvestItemId ?? null;
  const secondaryQty =
    secondaryItemId && crop.secondaryYieldRatio > 0
      ? Math.max(1, Math.round(harvestedQty * crop.secondaryYieldRatio))
      : 0;
  const items = { [crop.harvestItemId]: harvestedQty };
  if (secondaryItemId && secondaryQty > 0) {
    items[secondaryItemId] = (items[secondaryItemId] ?? 0) + secondaryQty;
  }

  return {
    harvestedQty,
    itemId: crop.harvestItemId,
    secondaryItemId,
    secondaryQty,
    items,
    plot: {
      ...createEmptyCropPlot(),
      nutrients: normalizedNutrients,
    },
  };
}

/**
 * Seeds up to `slotsByTier[tier]` (`64 -> 100 -> 144 -> 256`) slots of a Crop Field in any season.
 *
 * @param {object} params
 * @returns {{ planted: number, plot: object }}
 */
export function plantCropPlot({ plot, cropId, availableSeedQty, buildingTier = 2 }) {
  const crop = CROPS[cropId];
  const current = plot ?? createEmptyCropPlot();
  if (!crop || current.status !== 'empty' || availableSeedQty <= 0) {
    return { planted: 0, plot: current };
  }
  const maxSlots = BUILDINGS.crop_field.slotsByTier?.[buildingTier] ?? crop.slotsPerField ?? 64;
  const planted = Math.min(maxSlots, Math.max(0, Math.floor(availableSeedQty)));
  if (planted <= 0) return { planted: 0, plot: current };

  return {
    planted,
    plot: {
      ...current,
      cropId,
      plantedSlots: planted,
      survivingSlots: planted,
      grownDays: 0,
      matureDays: 0,
      status: 'growing',
    },
  };
}

/**
 * Clears all live or withered crops from a Crop Field plot while preserving current N/P/K soil nutrients.
 *
 * @param {object | null} plot - Existing Crop Field plot state.
 * @returns {object} Empty Crop Field plot with preserved nutrients.
 */
export function clearCropPlot(plot) {
  const nutrients = normalizeCropNutrients(plot?.nutrients);
  return {
    cropId: null,
    plantedSlots: 0,
    survivingSlots: 0,
    grownDays: 0,
    matureDays: 0,
    status: 'empty',
    pausedByNutrient: false,
    nutrients,
  };
}

/**
 * Clears all live or dead trees from an Orchard plot so a new species or fresh grove can be planted.
 *
 * @returns {object} Fresh empty Orchard plot state.
 */
export function clearOrchardPlot() {
  return createEmptyOrchardPlot();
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
    nutrients: {
      ...nutrients,
      [targetKey]: Math.min(100, Math.round(((nutrients[targetKey] ?? 0) + 25) * 10) / 10),
    },
  };
}

/**
 * Plants saplings into up to `slotsByTier[tier]` (`9 -> 16 -> 25 -> 36`) empty Orchard slots.
 *
 * @param {object} params
 * @returns {{ planted: number, plot: object }}
 */
export function plantOrchardPlot({
  plot,
  treeId = 'apple_tree',
  availableSaplings = 0,
  buildingTier = 2,
}) {
  const tree = ORCHARD_TREES[treeId] ?? ORCHARD_TREES.apple_tree;
  const current = plot ?? createEmptyOrchardPlot();
  if (current.survivingSlots > 0 && current.treeId && current.treeId !== tree.id) {
    return { planted: 0, plot: current };
  }
  const maxSlots = BUILDINGS.orchard.slotsByTier?.[buildingTier] ?? tree.slotsPerOrchard ?? 9;
  const freeSlots = Math.max(0, maxSlots - current.survivingSlots);
  const planted = Math.min(freeSlots, Math.max(0, Math.floor(availableSaplings)));
  if (planted <= 0) return { planted: 0, plot: current };

  return {
    planted,
    plot: {
      ...current,
      treeId: tree.id,
      plantedSlots: current.plantedSlots + planted,
      survivingSlots: current.survivingSlots + planted,
      // Reset growth cycle whenever new saplings are added so mature trees don't instant-mature new ones
      grownDays: 0,
      stressedDays: 0,
      deepFreezeDays: 0,
      lastHarvestYear: 0,
    },
  };
}

/**
 * Harvests an annual yield from a mature Orchard during its matching harvest seasons.
 * Applies `+10%/level` Orchard yield bonus and climate stress/deep-freeze modifiers (`50%` / `0%`).
 *
 * @param {object} params
 * @returns {{ harvestedQty: number, itemId: string | null, plot: object }}
 */
export function resolveOrchardHarvest({
  plot,
  season,
  year,
  buildingLevel = 1,
  unlockedTechs = [],
  activeMythicSteel = null,
}) {
  const current = plot ?? createEmptyOrchardPlot();
  const tree = ORCHARD_TREES[current.treeId] ?? ORCHARD_TREES.apple_tree;
  if (
    current.survivingSlots <= 0 ||
    current.grownDays < tree.matureDays ||
    !tree.harvestSeasons.includes(season) ||
    current.lastHarvestYear >= year
  ) {
    return { harvestedQty: 0, itemId: null, plot: current };
  }

  let climateMult = 1;
  if ((current.deepFreezeDays ?? 0) > 10) {
    climateMult = 0;
  } else if ((current.stressedDays ?? 0) > 15) {
    climateMult = FARMING_BALANCE.orchardStressYieldMult;
  }

  const hoeBonus = getBestUnlockedTool(unlockedTechs, 'hoe', activeMythicSteel)?.modifiers?.yieldBonus ?? 0;
  const levelMult = 1 + Math.max(0, buildingLevel - 1) * FARMING_BALANCE.orchardYieldLevelStep;
  const harvestedQty = Math.round(current.survivingSlots * (tree.yieldPerTree + hoeBonus) * levelMult * climateMult);

  return {
    harvestedQty,
    itemId: harvestedQty > 0 ? tree.outputItemId : null,
    plot: {
      ...current,
      stressedDays: 0,
      deepFreezeDays: 0,
      lastHarvestYear: year,
    },
  };
}
