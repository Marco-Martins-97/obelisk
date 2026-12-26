/**
 * Pure deterministic Stage 4 (Copper Age) game math:
 * - Building Tier upgrades (Lv max -> Next Tier Lv 1) & spatial placement validation
 * - Ore Prospector reports & sparse tile deposit depletion
 * - Tribal-Wars-style continuous production (Mine, Timber Camp, Quarry, Clay Pit, Well)
 * - Farming Seed Vaults, Crop Fields (8x8), A/B/C Soil Nutrients, Orchards (9 trees) & Livestock
 * - Wall fortification mitigation & Continent Map expedition planning/resolution
 *
 * Isomorphic & environment-agnostic: never uses Math.random() or Node/DOM APIs.
 */

import { BUILDINGS, getBuildingTierConfig, getBuildingWorkersRequired } from '../config/buildings.js';
import {
  LIVESTOCK,
  classifyOreDensitySample,
} from '../config/farming.js';
import {
  ACADEMY_BALANCE,
  BREEDING_BALANCE,
  BUILDING_SCALING_BALANCE,
  CITY_ZONE_TILES,
  COMBAT_DIFFICULTY_BALANCE,
  FARMING_BALANCE,
  SPEED_BALANCE,
  WAR_BALANCE,
} from '../config/gameBalance.js';
import {
  COLONY_STARTER_COST,
  MYTHIC_STEEL_SPECS,
  OBELISK_DEPTHS,
  RESOURCES,
} from '../config/resources.js';
import { RECIPES } from '../config/recipes.js';
import { AGES, AGE_TIERS, TECHNOLOGIES } from '../config/technologies.js';
import { UNITS, getUnitCarryCapacity } from '../config/units.js';
import {
  CONTINENT_TILE_DISTANCE_KM,
  HOURS_PER_INGAME_DAY,
  REAL_MS_PER_INGAME_HOUR,
} from '../config/worldConstants.js';
import { ELEVATION_BANDS, ORES } from '../config/worldGeology.js';
import { TERRITORY_FOREST_THRESHOLD } from '../generators/territoryGenerator.js';
import {
  getCityZoneTileCount,
  getWatchtowerMaskTileCount,
  isOffsetInTileMask,
} from './tileMasks.js';
import {
  deriveUnitGearFromTier,
  getUnitGearCombatBreakdown,
  getUnitGearRefitRule,
} from './unitGearMath.js';
import {
  advanceContinuousProduction,
  getBuildingDailyProduction,
  getExtractionAoeTiles,
  getTileRemainingResources,
  initializeAreaTileDeposits,
  initializeTileDeposit,
  resolveMinedOreResourceId,
} from './extractionMath.js';
import {
  ANIMAL_PEN_SPECIES,
  FERTILIZER_TO_NUTRIENT,
  STABLES_SPECIES,
  advanceContinuousFarming,
  advanceCropFieldsAndOrchards,
  advanceDailyApiaries,
  advanceDailyBreedingJobs,
  advanceDailyLivestock,
  calculateAnimalPenCapacity,
  calculateStablesCapacity,
  canStartStablesBreeding,
  createBreedingJob,
  createEmptyCropPlot,
  createEmptyOrchardPlot,
  fertilizeCropPlot,
  getAnimalHousingStatus,
  getFarmingDailyProductionStreams,
  getLockedBreedingParents,
  getTotalStablesBreedingSlots,
  harvestCropPlot,
  harvestOrchardPlot,
  plantCropPlot,
  plantOrchardPlot,
  splitDaylightAndNightMs,
} from './farmingAndBreedingMath.js';
import {
  addItemsToSplitStorage,
  calculateMaxPopulation,
  calculatePopUsed,
  calculateScaledActionHours,
  calculateStorageUsed,
  calculateTierLevelValue,
  getBestUnlockedTool,
  getBuildingCraftLines,
  revealBox3x3,
} from './stoneAgeMath.js';
import { resolveRecipeInputs } from './flexibleRecipeMath.js';

export {
  ANIMAL_PEN_SPECIES,
  FERTILIZER_TO_NUTRIENT,
  STABLES_SPECIES,
  advanceContinuousFarming,
  advanceContinuousProduction,
  advanceCropFieldsAndOrchards,
  advanceDailyApiaries,
  advanceDailyBreedingJobs,
  advanceDailyLivestock,
  calculateAnimalPenCapacity,
  calculateStablesCapacity,
  canStartStablesBreeding,
  createBreedingJob,
  createEmptyCropPlot,
  createEmptyOrchardPlot,
  fertilizeCropPlot,
  getAnimalHousingStatus,
  getBuildingDailyProduction,
  getExtractionAoeTiles,
  getFarmingDailyProductionStreams,
  getLockedBreedingParents,
  getTileRemainingResources,
  getTotalStablesBreedingSlots,
  harvestCropPlot,
  harvestOrchardPlot,
  initializeAreaTileDeposits,
  initializeTileDeposit,
  plantCropPlot,
  plantOrchardPlot,
  resolveMinedOreResourceId,
  splitDaylightAndNightMs,
};

/**
 * Computes material cost and validation for advancing an active building from
 * `tier` (at any level) to `level = 1` in `tier + 1`.
 *
 * @param {object} params
 * @param {{ buildingId: string, tier?: number, level?: number, status?: string }} params.building
 * @param {number} params.mainTier - Current Main Hall Age tier.
 * @returns {{
 *   allowed: boolean,
 *   targetTier: number,
 *   targetName: string,
 *   cost: Record<string, number>,
 *   buildTimeHours: number,
 *   buildersRequired: number,
 *   reason: string | null,
 * }} Tier upgrade rule & cost summary.
 */
export function getBuildingTierUpgradeRule({ building, mainTier = 1 }) {
  const def = building ? BUILDINGS[building.buildingId] : null;
  if (!building || !def) {
    return {
      allowed: false,
      targetTier: 1,
      targetName: 'Unknown',
      cost: {},
      buildTimeHours: 0,
      buildersRequired: 0,
      reason: 'Invalid building.',
    };
  }

  const currentTier = building.tier ?? def.tier;
  const targetTier = currentTier + 1;
  const curTierCfg = getBuildingTierConfig(building.buildingId, currentTier);
  const nextTierCfg = getBuildingTierConfig(building.buildingId, targetTier);

  if (currentTier >= def.maxTier) {
    return {
      allowed: false,
      targetTier,
      currentDisplayTier: curTierCfg.displayTier,
      targetDisplayTier: curTierCfg.displayTier,
      maxDisplayTier: curTierCfg.maxDisplayTier,
      targetName: curTierCfg.name,
      cost: {},
      buildTimeHours: 0,
      buildersRequired: 0,
      reason: 'Building is already at max Tier.',
    };
  }

  const explicitTierCost = def.tiers?.[targetTier]?.cost;
  const cost = explicitTierCost
    ? { ...explicitTierCost }
    : Object.fromEntries(
      Object.entries(def.cost ?? {}).map(([id, q]) => [id, Math.max(1, Math.round(q * targetTier))]),
    );
  const buildTimeHours = nextTierCfg.buildTimeHours ?? def.buildTimeHours;
  const buildersRequired = Math.max(1, def.buildersRequired);
  const currentWorkers = getBuildingWorkersRequired(
    building.buildingId,
    currentTier,
    building.level ?? 1,
  );
  const nextWorkers = getBuildingWorkersRequired(building.buildingId, targetTier, 1);
  const workerDelta = nextWorkers - currentWorkers;

  if (building.status && building.status !== 'active') {
    return {
      allowed: false,
      targetTier,
      currentDisplayTier: curTierCfg.displayTier,
      targetDisplayTier: nextTierCfg.displayTier,
      maxDisplayTier: curTierCfg.maxDisplayTier,
      targetName: nextTierCfg.name,
      cost,
      buildTimeHours,
      buildersRequired,
      workerDelta,
      reason: 'Finish current work first.',
    };
  }
  if (mainTier < targetTier) {
    return {
      allowed: false,
      targetTier,
      currentDisplayTier: curTierCfg.displayTier,
      targetDisplayTier: nextTierCfg.displayTier,
      maxDisplayTier: curTierCfg.maxDisplayTier,
      targetName: nextTierCfg.name,
      cost,
      buildTimeHours,
      buildersRequired,
      workerDelta,
      reason: `Requires Main Tier ${targetTier}.`,
    };
  }

  return {
    allowed: true,
    targetTier,
    currentDisplayTier: curTierCfg.displayTier,
    targetDisplayTier: nextTierCfg.displayTier,
    maxDisplayTier: curTierCfg.maxDisplayTier,
    targetName: nextTierCfg.name,
    cost,
    buildTimeHours,
    buildersRequired,
    workerDelta,
    reason: null,
  };
}

/**
 * Computes dedicated seed vault storage capacity from active Farmsteads.
 *
 * @param {Array<{ buildingId: string, tier?: number, level?: number, status?: string }>} buildings
 * @returns {number} Total farm seed storage capacity.
 */
export function calculateFarmSeedCapacity(buildings) {
  let total = 0;
  for (const instance of buildings ?? []) {
    if (instance.status && instance.status !== 'active') continue;
    if (instance.buildingId !== 'farm') continue;
    const def = BUILDINGS.farm;
    total += calculateTierLevelValue(
      def.storageTierBases,
      instance.tier ?? def.tier,
      instance.level ?? 1,
      def.maxLevel,
    );
  }
  return total;
}

/**
 * Computes maximum allowed Farm attachments (`crop_field`, `animal_pen`, `orchard`, `apiary`) across active Farmsteads.
 *
 * @param {Array<{ buildingId: string, tier?: number, level?: number, status?: string }>} buildings
 * @returns {number} Total attachment slots allowed.
 */
export function calculateFarmMaxAttachments(buildings) {
  let total = 0;
  for (const instance of buildings ?? []) {
    if (instance.status && instance.status !== 'active') continue;
    if (instance.buildingId !== 'farm') continue;
    const def = BUILDINGS.farm;
    total += calculateTierLevelValue(
      def.attachmentTierBases,
      instance.tier ?? def.tier,
      instance.level ?? 1,
      def.maxLevel,
    );
  }
  return total;
}

/**
 * Computes active City Wall defense % and building degradation reduction fraction,
 * scaled linearly by `wallState.condition` (`0..100%`).
 *
 * @param {{ tier?: number, level?: number, status?: string, condition?: number } | null} wallState
 * @returns {{ defensePercent: number, degradationReduction: number }}
 */
export function getWallBonuses(wallState) {
  if (!wallState || (wallState.level ?? 0) <= 0) {
    return { defensePercent: 0, degradationReduction: 0 };
  }
  const condFactor = Math.max(0, Math.min(100, wallState.condition ?? 100)) / 100;
  if (condFactor <= 0) {
    return { defensePercent: 0, degradationReduction: 0 };
  }
  const def = BUILDINGS.wall;
  const rawDefensePercent = calculateTierLevelValue(
    def.defenseTierBases,
    wallState.tier ?? def.tier,
    wallState.level,
    def.maxLevel,
  );
  const defensePercent = Math.round(rawDefensePercent * condFactor * 100) / 100;
  return {
    defensePercent,
    degradationReduction: Math.min(0.8, defensePercent / 100),
  };
}

/**
 * Evaluates the strongest active `Watchtower` radial aura (`9 -> 13 -> 21` tiles) covering tile `(x, y)`.
 *
 * @param {Array<{ buildingId: string, x: number, y: number, tier?: number, level?: number, status?: string }>} buildings
 * @param {number} x
 * @param {number} y
 * @returns {number} Highest Watchtower defense percentage covering `(x, y)` (0 if uncovered).
 */
export function getWatchtowerTileDefense(buildings = [], x = 0, y = 0) {
  const towerDef = BUILDINGS.watchtower;
  if (!towerDef) return 0;

  let best = 0;
  for (const bld of buildings ?? []) {
    if (bld.buildingId !== 'watchtower') continue;
    if (bld.status && bld.status !== 'active') continue;
    const towerTier = bld.tier ?? towerDef.tier;
    const maskTiles = towerDef.aoeByTier?.[towerTier] ?? getWatchtowerMaskTileCount(towerTier);
    if (isOffsetInTileMask(x - bld.x, y - bld.y, maskTiles)) {
      const condFactor = Math.max(0, Math.min(100, bld.condition ?? 100)) / 100;
      const pct =
        calculateTierLevelValue(
          towerDef.defenseTierBases,
          towerTier,
          bld.level ?? 1,
          getBuildingTierConfig('watchtower', towerTier).maxLevel,
        ) * condFactor;
      if (pct > best) best = pct;
    }
  }
  return best;
}

/** Active city tile count keyed by Main Village Hall tier (`1..5`) before Capital promotion (`49`). */
export const CITY_SIZE_BY_MAIN_TIER = Object.freeze({
  1: 1,
  2: 5,
  3: 9,
  4: 13,
  5: 21,
});

/**
 * Computes the inclusive bounding box & radial mask tile count centered on `Main Village Hall`:
 * `T1: 1` -> `T2: 5 (+)` -> `T3: 9 (3x3)` -> `T4: 13 (diamond)` -> `T5: 21 (5x5-corners)` -> `Capital: 49 (7x7)`.
 *
 * @param {object} [params={}]
 * @param {Array<object>} [params.buildings=[]]
 * @param {number | null} [params.mainTier=null]
 * @param {boolean} [params.isCapital=false]
 * @param {number} [params.centerX=12]
 * @param {number} [params.centerY=12]
 * @returns {{
 *   tileCount: number,
 *   isCapital: boolean,
 *   size: number,
 *   halfRadius: number,
 *   centerX: number,
 *   centerY: number,
 *   minX: number,
 *   maxX: number,
 *   minY: number,
 *   maxY: number,
 * }} Bounding box & mask metadata.
 */
export function getCityZoneBounds({
  buildings = [],
  mainTier = null,
  isCapital = false,
  centerX = 12,
  centerY = 12,
} = {}) {
  const main = (buildings ?? []).find((b) => b.buildingId === 'main');
  const tier = Math.min(5, Math.max(1, Number(mainTier ?? main?.tier ?? 1) || 1));
  const cx = main?.x ?? centerX;
  const cy = main?.y ?? centerY;
  const tileCount = getCityZoneTileCount(tier, isCapital);
  const halfRadius = tileCount >= 49 ? 3 : tileCount >= 13 ? 2 : tileCount >= 5 ? 1 : 0;
  const size = halfRadius * 2 + 1;

  return {
    tileCount,
    isCapital: Boolean(isCapital && tier >= 5),
    size,
    halfRadius,
    centerX: cx,
    centerY: cy,
    minX: cx - halfRadius,
    maxX: cx + halfRadius,
    minY: cy - halfRadius,
    maxY: cy + halfRadius,
  };
}

/**
 * Checks whether tile `(x, y)` lies inside the active village radial City Zone mask.
 *
 * @param {object} [params={}]
 * @returns {boolean}
 */
export function isTileInCityZone({
  x = 0,
  y = 0,
  buildings = [],
  mainTier = null,
  isCapital = false,
  centerX = 12,
  centerY = 12,
} = {}) {
  const bounds = getCityZoneBounds({ buildings, mainTier, isCapital, centerX, centerY });
  return isOffsetInTileMask(x - bounds.centerX, y - bounds.centerY, bounds.tileCount);
}

/**
 * Computes effective fortification & degradation reduction at `(x, y)`.
 * `City Wall` applies inside the active City mask while covering `Watchtower`
 * radial auras apply around each tower — the single highest active protection value prevails.
 *
 * @param {object} params
 * @returns {{ defensePercent: number, degradationReduction: number, wallDefense: number, towerDefense: number }}
 */
export function getEffectiveTileProtection({
  buildings = [],
  wall = null,
  isCapital = false,
  x = 0,
  y = 0,
} = {}) {
  const main = (buildings ?? []).find((b) => b.buildingId === 'main');
  const effectiveMainTier = main?.tier ?? wall?.tier ?? 1;
  const inCity = isTileInCityZone({ x, y, buildings, mainTier: effectiveMainTier, isCapital });
  const wallDefense = inCity ? getWallBonuses(wall).defensePercent : 0;
  const towerDefense = getWatchtowerTileDefense(buildings, x, y);
  const defensePercent = Math.max(wallDefense, towerDefense);
  return {
    defensePercent,
    degradationReduction: Math.min(BUILDING_SCALING_BALANCE.maxProtectionReduction, defensePercent / 100),
    wallDefense,
    towerDefense,
  };
}

/**
 * Validates tile placement rules for Copper Age buildings (`timber_camp` forest-only,
 * `clay_pit` near water, `crop_field`/`animal_pen`/`orchard` adjacent to active Farmstead).
 *
 * @param {object} params
 * @param {string} params.buildingId
 * @param {number} params.x
 * @param {number} params.y
 * @param {object} params.territory
 * @param {Array<{ buildingId: string, x: number, y: number, status?: string, tier?: number, level?: number }>} params.buildings
 * @returns {{ allowed: boolean, reason: string | null }} Placement validation verdict.
 */
export function validateBuildingPlacement({ buildingId, x, y, territory, buildings = [] }) {
  const def = BUILDINGS[buildingId];
  if (!def) return { allowed: false, reason: 'Unknown building.' };

  const size = territory?.size ?? 25;
  const tile = territory?.tiles?.[y * size + x];
  if (!tile || tile.isWater || !tile.buildable) {
    return { allowed: false, reason: 'Terrain is unbuildable.' };
  }

  if (def.placementRule === 'forest_only') {
    if ((tile.forestDensity ?? 0) < TERRITORY_FOREST_THRESHOLD) {
      return { allowed: false, reason: 'Must be built on a Forest tile.' };
    }
    return { allowed: true, reason: null };
  }

  if (def.placementRule === 'near_water') {
    let nearWater = false;
    for (let dy = -1; dy <= 1 && !nearWater; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
        if (territory.tiles[ny * size + nx]?.isWater) {
          nearWater = true;
          break;
        }
      }
    }
    return nearWater
      ? { allowed: true, reason: null }
      : { allowed: false, reason: 'Must be placed next to a Water tile.' };
  }

  if (def.placementRule === 'adjacent_to_farm') {
    const activeFarms = buildings.filter(
      (b) => b.buildingId === 'farm' && (!b.status || b.status === 'active'),
    );
    if (activeFarms.length === 0) {
      return { allowed: false, reason: 'Build a Farmstead first.' };
    }

    const nearFarm = activeFarms.some((farm) => {
      if (farm.x === x && farm.y === y) return false;
      const farmAoe = BUILDINGS.farm?.aoeByTier?.[farm.tier ?? 2] ?? 5;
      return isOffsetInTileMask(x - farm.x, y - farm.y, farmAoe);
    });
    if (!nearFarm) {
      return { allowed: false, reason: 'Must be inside an active Farmstead zone.' };
    }

    const attachmentCount = buildings.filter(
      (b) =>
        b.buildingId === 'crop_field' ||
        b.buildingId === 'greenhouse' ||
        b.buildingId === 'animal_pen' ||
        b.buildingId === 'orchard' ||
        b.buildingId === 'apiary',
    ).length;
    const maxAttachments = calculateFarmMaxAttachments(buildings);
    if (attachmentCount >= maxAttachments) {
      return {
        allowed: false,
        reason: `Farmstead attachment limit reached (${attachmentCount}/${maxAttachments}). Upgrade Farmstead.`,
      };
    }
    return { allowed: true, reason: null };
  }

  return { allowed: true, reason: null };
}

/**
 * Analyzes a Territory tile's mineral layers and builds a Prospector survey report.
 *
 * Analyzes a Territory tile's mineral layers and builds a Prospector survey report.
 * Deep-layer ores (`coal`, `nickel`, `silver`, `gold`, `gems`) remain hidden until the player
 * unlocks `iron_pickaxe` or `steel_pickaxe`.
 *
 * @param {object} tile - Territory sub-tile with `ores` dictionary.
 * @param {string | object} [rockTypeOrTerritory='rock'] - Territory stone layer name or full Territory object.
 * @param {string[] | Set<string>} [unlockedTechs=[]] - Player unlocked techs gating Deep Stone visibility.
 * @returns {{
 *   rockType: string,
 *   deepRockType: string | null,
 *   deepLayerUnlocked: boolean,
 *   forestDensity: number,
 *   ores: Array<{ oreId: string, name: string, layer: 'top' | 'deep', density: number, sampleLabel: string, estimatedDeposit: number }>,
 * }} Prospection survey report.
 */
export function buildProspectionReport(tile, rockTypeOrTerritory = 'rock', unlockedTechs = []) {
  const isTerritoryObj = rockTypeOrTerritory && typeof rockTypeOrTerritory === 'object';
  const rockType = isTerritoryObj ? (rockTypeOrTerritory.rockType ?? 'rock') : String(rockTypeOrTerritory ?? 'rock');
  const rawDeepRock = isTerritoryObj ? (rockTypeOrTerritory.deepRockType ?? null) : null;
  const techSet = unlockedTechs instanceof Set ? unlockedTechs : new Set(unlockedTechs ?? []);
  const deepLayerUnlocked = techSet.has('iron_pickaxe') || techSet.has('steel_pickaxe');

  const oreEntries = Object.entries(tile?.ores ?? {})
    .filter(([oreId]) => deepLayerUnlocked || ORES[oreId]?.layer !== 'deep')
    .map(([oreId, density]) => {
      const cleanDensity = Math.max(0, Math.min(1, Number(density) || 0));
      const sampleLabel = classifyOreDensitySample(cleanDensity);
      const estimatedDeposit =
        cleanDensity >= 0.05 ? Math.round(BUILDINGS.mine.baseDepositAmount * cleanDensity) : 0;

      return {
        oreId,
        name: ORES[oreId]?.name ?? oreId,
        layer: ORES[oreId]?.layer ?? 'top',
        density: cleanDensity,
        sampleLabel,
        estimatedDeposit,
      };
    });

  return {
    rockType,
    deepRockType: deepLayerUnlocked ? rawDeepRock : null,
    deepLayerUnlocked,
    forestDensity: Math.max(0, Math.min(1, Number(tile?.forestDensity) || 0)),
    ores: oreEntries,
  };
}

/** Grace days after construction or full repair before daily building decay begins. */
export const BUILDING_DEGRADATION_GRACE_DAYS = BUILDING_SCALING_BALANCE.graceDays;

/** Average active building condition (%) below which a village collapses as Abandoned. */
export const VILLAGE_ABANDON_AVG_CONDITION = BUILDING_SCALING_BALANCE.abandonAvgCondition;

/**
 * Deterministically rolls a wild animal capture during a Forest Hunt when the village
 * owns free Animal Pen (Goats/Sheep/Chickens) or Stables (Horses/Donkeys) space and a Spear tech.
 *
 * @param {object} params
 * @returns {{ captured: boolean, animalId: string | null }}
 */
export function rollWildAnimalCapture({ unlockedTechs = [], eligibleSpecies = null, rng }) {
  const unlocked = new Set(unlockedTechs);
  const captureChance = unlocked.has('steel_spear')
    ? 0.65
    : unlocked.has('iron_spear')
      ? 0.55
      : unlocked.has('bronze_spear')
        ? 0.45
        : unlocked.has('copper_spear')
          ? 0.35
          : unlocked.has('copper_age')
            ? 0.25
            : 0;
  if (captureChance <= 0 || typeof rng !== 'function' || rng() >= captureChance) {
    return { captured: false, animalId: null };
  }

  const allowedSet = Array.isArray(eligibleSpecies) ? new Set(eligibleSpecies) : null;
  const speciesList = Object.values(LIVESTOCK).filter(
    (s) => s.id !== 'queen_bee' && (!allowedSet || allowedSet.has(s.id)),
  );
  if (speciesList.length === 0) {
    return { captured: false, animalId: null };
  }
  const totalWeight = speciesList.reduce((sum, s) => sum + s.captureWeight, 0);
  let cursor = rng() * totalWeight;
  for (const spec of speciesList) {
    if (cursor < spec.captureWeight) {
      return { captured: true, animalId: spec.id };
    }
    cursor -= spec.captureWeight;
  }
  return { captured: true, animalId: speciesList[0].id };
}

/**
 * Deterministically rolls capturing a wild Queen Bee during a Forest Hunt (`Hunter` only).
 *
 * @param {object} params
 * @returns {boolean} True when 1 `queen_bee` is captured.
 */
export function rollQueenBeeCapture({ unlockedTechs = [], rng }) {
  const unlocked = new Set(unlockedTechs);
  if (!unlocked.has('copper_age') || typeof rng !== 'function') return false;
  return rng() < FARMING_BALANCE.queenBeeCaptureChance;
}

/**
 * Plans a Continent Map expedition from `from` to `to`, calculating scaled distance
 * (`tileDistance * 25 * 0.5 km`), travel duration, food/water ration cost, and Caravan capacity.
 *
 * @param {object} params
 * @returns {{
 *   distanceTiles: number,
 *   distanceKm: number,
 *   slowestSpeedKmPerHour: number,
 *   totalPop: number,
 *   carryCapacity: number,
 *   foodNeeded: number,
 *   waterNeeded: number,
 *   oneWayTravelMs: number,
 *   workMs: number,
 *   arrivesAtMs: number,
 *   completedAtMs: number,
 *   returnsAtMs: number,
 * }} Expedition cost, capacity, and round-trip timestamps.
 */
export function calculateContinentExpeditionPlan({
  from,
  to,
  units = {},
  unitMythicSteels = {},
  unlockedTechs = [],
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
}) {
  const activeEntries = Object.entries(units ?? {}).filter(
    ([id, q]) => UNITS[id] && Number(q) > 0,
  );
  if (activeEntries.length === 0) {
    throw new RangeError('Continent expedition requires at least 1 unit.');
  }

  const distanceTiles = Math.hypot(to.x - from.x, to.y - from.y);
  const distanceKm = distanceTiles * CONTINENT_TILE_DISTANCE_KM;
  const effMult = Math.max(0.2, 1 - efficiencyPenalty);
  const safeTravelMult = Math.max(0.2, Number(travelSpeedMult) || 1);

  const unitEffectiveSpeed = (id) => {
    const base = UNITS[id].speedKmPerHour;
    return unitMythicSteels?.[id] === 'blue' ? base * MYTHIC_STEEL_SPECS.blue.speedMult : base;
  };
  const slowestSpeedKmPerHour = Math.min(...activeEntries.map(([id]) => unitEffectiveSpeed(id)));
  const maxWorkHours = Math.max(
    1,
    ...activeEntries.map(([id]) => UNITS[id].workDurationHours || 1),
  );

  const totalPop = activeEntries.reduce(
    (sum, [id, q]) => sum + Math.floor(q) * UNITS[id].popCost,
    0,
  );
  const carryCapacity = activeEntries.reduce((sum, [id, q]) => {
    const baseCarry = getUnitCarryCapacity(id, unlockedTechs);
    const mythicMult = unitMythicSteels?.[id] === 'blue' ? MYTHIC_STEEL_SPECS.blue.carryMult : 1;
    return sum + Math.floor(q) * Math.round(baseCarry * mythicMult);
  }, 0);

  const oneWayHours = distanceKm / (slowestSpeedKmPerHour * effMult * safeTravelMult);
  const workHours = maxWorkHours / effMult;
  const totalHours = oneWayHours * 2 + workHours;
  const totalDays = Math.max(1, Math.ceil(totalHours / HOURS_PER_INGAME_DAY));

  const oneWayTravelMs = Math.round(oneWayHours * REAL_MS_PER_INGAME_HOUR);
  const workMs = Math.round(workHours * REAL_MS_PER_INGAME_HOUR);
  const arrivesAtMs = nowMs + oneWayTravelMs;
  const completedAtMs = arrivesAtMs + workMs;

  return {
    distanceTiles,
    distanceKm,
    slowestSpeedKmPerHour,
    totalPop,
    carryCapacity,
    foodNeeded: totalPop * totalDays,
    waterNeeded: totalPop * totalDays,
    oneWayTravelMs,
    workMs,
    arrivesAtMs,
    completedAtMs,
    returnsAtMs: completedAtMs + oneWayTravelMs,
  };
}

/**
 * Resolves completing a Continent Map expedition upon return:
 * - Scouts reveal a `3x3` Continent fog ring around `(targetX, targetY)`.
 * - Scouts / Prospectors record target tile `rockType` and `availableOres`.
 * - Gatherers / Hunters / Prospectors collect loot, ONLY bringing physical items home when `caravan > 0` (bounded by Caravan carry capacity).
 *
 * @param {object} params
 * @returns {{
 *   continentFog: Uint8Array,
 *   newlyRevealedCount: number,
 *   tileIntel: { biome: string, rockType: string, availableOres: string[] },
 *   itemsBroughtBack: Record<string, number>,
 *   capturedAnimal: string | null,
 *   intelOnly: boolean,
 * }} Expedition outcome payload.
 */
export function resolveContinentExpedition({
  continentFog,
  continentSize,
  targetTile,
  targetRockOres = [],
  units = {},
  unitMythicSteels = {},
  unlockedTechs = [],
  unlockedBlueprints = [],
  rng,
}) {
  const scouts = Math.max(0, Math.floor(units.scout ?? 0));
  const cavalry = Math.max(0, Math.floor(units.cavalry ?? 0));
  const knights = Math.max(0, Math.floor(units.knight ?? 0));
  const caravans =
    Math.max(0, Math.floor(units.caravan ?? 0)) +
    Math.max(0, Math.floor(units.wagon ?? 0));
  const boats =
    Math.max(0, Math.floor(units.fishing_boat ?? 0)) +
    Math.max(0, Math.floor(units.transport_ship ?? 0)) +
    Math.max(0, Math.floor(units.merchant_ship ?? 0));
  const gatherers = Math.max(0, Math.floor(units.gatherer ?? 0));
  const hunters = Math.max(0, Math.floor(units.hunter ?? 0));
  const soldiers =
    Math.max(0, Math.floor(units.spearman ?? 0)) +
    Math.max(0, Math.floor(units.swordsman ?? 0)) +
    Math.max(0, Math.floor(units.archer ?? 0)) +
    cavalry +
    knights;
  const prospectors = Math.max(0, Math.floor(units.prospector ?? 0));

  let nextFog = new Uint8Array(continentFog);
  let newlyRevealedCount = 0;

  if (scouts > 0 || cavalry > 0 || knights > 0) {
    const rev = revealBox3x3(continentFog, continentSize, targetTile.x, targetTile.y, {
      requireCenterExplored: false,
      radius: 1,
    });
    nextFog = rev.fog;
    newlyRevealedCount = rev.newlyRevealedCount;
  }

  const rawLoot = {};
  const addLoot = (id, qty) => {
    rawLoot[id] = (rawLoot[id] ?? 0) + qty;
  };

  if (gatherers > 0) {
    addLoot('wood_logs', gatherers * (1 + Math.floor(rng() * 3)));
    addLoot('small_stones', gatherers * (1 + Math.floor(rng() * 2)));
  }

  if (prospectors > 0 && targetRockOres.length > 0) {
    const oreId = targetRockOres[Math.floor(rng() * targetRockOres.length)];
    addLoot(resolveMinedOreResourceId(oreId), prospectors * (2 + Math.floor(rng() * 3)));
  }

  let capturedAnimal = null;
  if (hunters > 0 || soldiers > 0) {
    const huntCount = hunters + Math.floor(soldiers / 2);
    if (huntCount > 0) {
      addLoot('meat', huntCount * (2 + Math.floor(rng() * 2)));
      addLoot('pelts', huntCount * (1 + Math.floor(rng() * 2)));
    }
    if (caravans > 0 && (hunters > 0 || soldiers > 0) && rng() < 0.35) {
      const animalIds = Object.keys(LIVESTOCK);
      capturedAnimal = animalIds[Math.floor(rng() * animalIds.length)];
    }
  }

  if (boats > 0 && (targetTile?.isWater || targetTile?.biome === 'ocean' || targetTile?.biome === 'coast')) {
    addLoot('fish', boats * (4 + Math.floor(rng() * 4)));
  }

  // Repeatable Ruin exploration yields rich relics/ores plus up to 1 of each unique Blueprint.
  let blueprintDropped = null;
  if (targetTile?.isRuin) {
    const ruinLootPool = ['iron_ore', 'coal', 'silver_ore', 'gold_ore', 'gems', 'iron_ingot'];
    const explorers = Math.max(1, scouts + prospectors + soldiers + gatherers);
    for (let i = 0; i < Math.min(4, explorers); i += 1) {
      const pick = ruinLootPool[Math.floor(rng() * ruinLootPool.length)];
      addLoot(pick, pick === 'iron_ingot' || pick === 'gems' ? 1 : 2 + Math.floor(rng() * 3));
    }

    const unlockedTechSet = new Set([...(unlockedTechs ?? []), ...(unlockedBlueprints ?? [])]);
    const remainingRuinTechs = ACADEMY_BALANCE.ruin.pool.filter((tId) => !unlockedTechSet.has(tId));
    if (remainingRuinTechs.length > 0 && scouts + prospectors + soldiers > 0) {
      blueprintDropped = ACADEMY_BALANCE.ruin.itemId;
    }
  }

  const maxCarryBulk = Object.entries(units ?? {}).reduce((sum, [id, q]) => {
    const baseCarry = getUnitCarryCapacity(id, unlockedTechs);
    const mythicMult = unitMythicSteels?.[id] === 'blue' ? MYTHIC_STEEL_SPECS.blue.carryMult : 1;
    return sum + Math.max(0, Math.floor(Number(q) || 0)) * Math.round(baseCarry * mythicMult);
  }, 0);
  const itemsBroughtBack = {};
  let usedCarry = 0;

  if (maxCarryBulk > 0) {
    for (const [id, qty] of Object.entries(rawLoot)) {
      const bulk = RESOURCES[id]?.sizeClass ?? 2;
      for (let i = 0; i < qty; i += 1) {
        if (usedCarry + bulk <= maxCarryBulk) {
          itemsBroughtBack[id] = (itemsBroughtBack[id] ?? 0) + 1;
          usedCarry += bulk;
        }
      }
    }
  }

  return {
    continentFog: nextFog,
    newlyRevealedCount,
    tileIntel: {
      biome: targetTile.biome,
      rockType: targetTile.rockType,
      availableOres: [...targetRockOres],
      isRuin: Boolean(targetTile.isRuin),
    },
    itemsBroughtBack,
    capturedAnimal,
    blueprintDropped,
    intelOnly: maxCarryBulk === 0,
  };
}

/** Validates building tech prerequisite names safely against TECHNOLOGIES registry. */
export function hasUnlockedTechForBuilding(buildingId, unlockedTechs = []) {
  const def = BUILDINGS[buildingId];
  if (!def) return false;
  const unlockedSet = new Set(unlockedTechs);
  return def.requiredTechs.every((t) => unlockedSet.has(t) && Boolean(TECHNOLOGIES[t]));
}

/**
 * Computes normalized static attribute totals for a building at a specific `(tier, level)` state.
 * Matches `calculateMaxPopulation`, `calculateStorageCapacity`, `calculateWaterCapacity`,
 * `calculateFarmSeedCapacity`, `calculateFarmMaxAttachments`, `calculateAnimalPenCapacity`, and `getWallBonuses`.
 *
 * @param {object} def - Building template from `BUILDINGS`.
 * @param {number} tier - Tier to evaluate.
 * @param {number} level - Level within tier (0 supported for unbuilt City Wall).
 * @returns {Record<string, number>} Normalized attribute snapshot.
 */
function computeBuildingStatsSnapshot(def, tier, level) {
  if (!def || level <= 0) {
    return {
      popCap: 0,
      storage: 0,
      preservedStorage: 0,
      waterCap: 0,
      productionPerDay: 0,
      seedVault: 0,
      maxAttachments: 0,
      penCapacity: 0,
      breedingSlots: 0,
      wallDefensePercent: 0,
    };
  }

  const maxLv = getBuildingTierConfig(def.id, tier).maxLevel;
  const clampedLevel = Math.max(1, Math.min(level, maxLv));

  const popCap = def.popTierBases
    ? calculateTierLevelValue(def.popTierBases, tier, clampedLevel, maxLv)
    : def.popBonusPerLevel > 0
      ? def.popBonusPerLevel * clampedLevel
      : 0;

  const storage =
    def.id !== 'farm' && def.storageTierBases
      ? calculateTierLevelValue(def.storageTierBases, tier, clampedLevel, maxLv)
      : def.id !== 'farm' && def.storageBonusPerLevel > 0
        ? def.storageBonusPerLevel * clampedLevel
        : 0;

  const preservedStorage = def.preservedStorageTierBases
    ? calculateTierLevelValue(def.preservedStorageTierBases, tier, clampedLevel, maxLv)
    : def.preservedStorageBonusPerLevel > 0
      ? def.preservedStorageBonusPerLevel * clampedLevel
      : 0;

  let waterCap = 0;
  if (tier === 1 && Array.isArray(def.waterCapacityByLevel) && def.waterCapacityByLevel.length > 0) {
    waterCap = def.waterCapacityByLevel[Math.min(clampedLevel - 1, def.waterCapacityByLevel.length - 1)];
  } else if (def.waterTierBases) {
    waterCap = calculateTierLevelValue(def.waterTierBases, tier, clampedLevel, maxLv);
  } else if (def.waterCapacity > 0) {
    waterCap = def.waterCapacity * clampedLevel;
  }

  const productionPerDay = def.productionTierBases
    ? calculateTierLevelValue(def.productionTierBases, tier, clampedLevel, maxLv)
    : 0;

  const maxAttachments = def.attachmentTierBases
    ? calculateTierLevelValue(def.attachmentTierBases, tier, clampedLevel, maxLv)
    : 0;

  const penCapacity = def.penCapacityTierBases
    ? calculateTierLevelValue(def.penCapacityTierBases, tier, clampedLevel, maxLv)
    : 0;

  const breedingSlots =
    def.id === 'stables'
      ? (BREEDING_BALANCE.slotsByStablesTier?.[tier] ?? Math.max(1, tier - 1))
      : 0;

  const wallDefensePercent = def.defenseTierBases
    ? calculateTierLevelValue(def.defenseTierBases, tier, clampedLevel, maxLv)
    : 0;

  const workers = getBuildingWorkersRequired(def.id, tier, clampedLevel);
  const transportCap = def.transportCapTierBases
    ? calculateTierLevelValue(def.transportCapTierBases, tier, clampedLevel, maxLv)
    : 0;
  const cropSlots =
    def.id === 'crop_field' || def.id === 'greenhouse' ? (def.slotsByTier?.[tier] ?? 64) : 0;
  const orchardSlots = def.id === 'orchard' ? (def.slotsByTier?.[tier] ?? 9) : 0;
  const beehives = def.id === 'apiary' ? (def.beehivesByTier?.[tier] ?? 1) : 0;
  const aoeTiles = def.aoeByTier?.[tier] ?? 0;
  const millSlots = def.autoCraftSlotsPerLevel > 0 ? def.autoCraftSlotsPerLevel * clampedLevel : 0;
  const vesselCap = def.vesselCapTierBases?.[tier] ?? def.vesselCapByTier?.[tier] ?? 0;
  const cityZoneTiles = def.id === 'main' ? (CITY_ZONE_TILES[tier] ?? 0) : 0;
  const deepStoneAccess = def.id === 'mine' && tier >= 4 ? 1 : 0;
  const hasCraftRecipes = Array.isArray(def.craftsRecipes) && def.craftsRecipes.length > 0;
  const craftLines = hasCraftRecipes ? getBuildingCraftLines(def.id, tier) : 0;
  const hasFarmYieldScale =
    def.id === 'crop_field' || def.id === 'greenhouse' || def.id === 'orchard' || def.id === 'apiary';
  const farmYieldStep =
    def.id === 'apiary'
      ? FARMING_BALANCE.apiaryYieldLevelStep
      : def.id === 'orchard'
        ? FARMING_BALANCE.orchardYieldLevelStep
        : FARMING_BALANCE.cropYieldLevelStep;
  const farmYieldPct = hasFarmYieldScale
    ? Math.round((1 + Math.max(0, clampedLevel - 1) * farmYieldStep) * 100)
    : 0;
  const hasTimedActions =
    hasCraftRecipes ||
    (Array.isArray(def.researchesTechs) && def.researchesTechs.length > 0) ||
    (Array.isArray(def.trainsUnits) && def.trainsUnits.length > 0) ||
    def.id === 'main' ||
    def.id === 'academy' ||
    def.id === 'stables';
  const speedFactor = hasTimedActions
    ? calculateScaledActionHours({
        baseHours: 1,
        buildingTier: tier,
        minTier: def.tier,
        buildingLevel: clampedLevel,
      })
    : 0;
  const actionSpeedPct = hasTimedActions
    ? Math.round((1 / Math.max(SPEED_BALANCE.minDurationFactor, speedFactor)) * 100)
    : 0;

  return {
    popCap,
    storage,
    preservedStorage,
    waterCap,
    productionPerDay,
    maxAttachments,
    penCapacity,
    breedingSlots,
    wallDefensePercent,
    workers,
    transportCap,
    vesselCap,
    cityZoneTiles,
    deepStoneAccess,
    craftLines,
    farmYieldPct,
    actionSpeedPct,
    cropSlots,
    orchardSlots,
    beehives,
    aoeTiles,
    millSlots,
  };
}

function getBuildingSpeedLabel(buildingId) {
  if (buildingId === 'main') return 'Build Speed';
  if (buildingId === 'smithy' || buildingId === 'academy') return 'Research Speed';
  if (
    buildingId === 'barracks' ||
    buildingId === 'market' ||
    buildingId === 'port' ||
    buildingId === 'expedition_outpost' ||
    buildingId === 'stables'
  ) {
    return 'Train Speed';
  }
  return 'Craft Speed';
}

function computeTierUnlocks(def, targetTier) {
  const unlocks = [];
  if (def.id === 'main') {
    const ageName = AGES[targetTier - 1];
    if (ageName) {
      unlocks.push(`${ageName[0].toUpperCase()}${ageName.slice(1)} Age buildings & Tier ${targetTier} upgrades`);
    }
  }
  if (def.id === 'mine' && targetTier === 4) {
    unlocks.push('Deep Stone Ores');
  }
  const newRecipes = (def.craftsRecipes ?? [])
    .map((id) => RECIPES[id])
    .filter((r) => r && (r.minTier ?? 1) === targetTier);
  if (newRecipes.length > 0) {
    if (newRecipes.length <= 2) {
      for (const r of newRecipes) unlocks.push(r.name);
    } else {
      unlocks.push(`${newRecipes.length} new recipes`);
    }
  }
  const newUnits = (def.trainsUnits ?? [])
    .map((id) => UNITS[id])
    .filter((u) => u && (u.tier ?? 1) === targetTier);
  for (const u of newUnits) unlocks.push(u.name);
  const newTechs = (def.researchesTechs ?? [])
    .map((id) => TECHNOLOGIES[id])
    .filter((t) => t && (AGE_TIERS[t.age] ?? 1) === targetTier);
  if (newTechs.length > 0) {
    if (newTechs.length <= 2) {
      for (const t of newTechs) unlocks.push(t.name);
    } else {
      unlocks.push(`${newTechs.length} new techs`);
    }
  }
  return unlocks;
}

const PREVIEW_METRIC_SPECS = [
  { key: 'actionSpeedPct', label: 'Speed', unit: '%' },
  { key: 'craftLines', label: 'Craft Lines', unit: '' },
  { key: 'popCap', label: 'Max Pop', unit: '' },
  { key: 'storage', label: 'Storage', unit: '' },
  { key: 'preservedStorage', label: 'Granary Storage', unit: '' },
  { key: 'waterCap', label: 'Water Cap', unit: ' jars' },
  { key: 'productionPerDay', label: 'Base Output', unit: '/day' },
  { key: 'farmYieldPct', label: 'Yield Bonus', unit: '%' },
  { key: 'maxAttachments', label: 'Farm Attachments', unit: '' },
  { key: 'penCapacity', label: 'Animal Capacity', unit: '' },
  { key: 'breedingSlots', label: 'Breeding Slots', unit: '' },
  { key: 'transportCap', label: 'Transport Cap', unit: '' },
  { key: 'vesselCap', label: 'Vessel Cap', unit: '' },
  { key: 'cityZoneTiles', label: 'City Zone', unit: ' tiles' },
  { key: 'cropSlots', label: 'Crop Slots', unit: '' },
  { key: 'orchardSlots', label: 'Tree Slots', unit: '' },
  { key: 'beehives', label: 'Beehives', unit: '' },
  { key: 'aoeTiles', label: 'AoE Tiles', unit: '' },
  { key: 'millSlots', label: 'Auto Slots', unit: '' },
  { key: 'wallDefensePercent', label: 'Protection', unit: '%' },
];

function diffBuildingStatSnapshots(currentStats, targetStats, buildingId = '') {
  const speedLabel = getBuildingSpeedLabel(buildingId);
  const metrics = [];
  for (const spec of PREVIEW_METRIC_SPECS) {
    const curVal = currentStats[spec.key] ?? 0;
    const nextVal = targetStats[spec.key] ?? 0;
    const delta = nextVal - curVal;
    if (delta !== 0) {
      metrics.push({
        key: spec.key,
        label: spec.key === 'actionSpeedPct' ? speedLabel : spec.label,
        current: curVal,
        next: nextVal,
        delta,
        unit: spec.unit,
      });
    }
  }
  const summary =
    metrics.length > 0
      ? metrics
        .map((m) => `${m.delta > 0 ? `+${m.delta}` : m.delta}${m.unit} ${m.label}`)
        .join(' · ')
      : 'Updates building structure for this Tier';
  return { metrics, summary };
}

/**
 * Computes exact stat deltas (`+pop`, `+storage`, `+water`, `+rate/day`, speed `%`, craft lines, etc.)
 * for a building's next Level upgrade and next Tier advancement so the UI displays transparent gains.
 *
 * @param {{ building: { buildingId: string, tier?: number, level?: number } }} params
 * @returns {{
 *   current: Record<string, number>,
 *   speedLabel: string,
 *   nextLevel: { targetLevel: number, metrics: Array<object>, summary: string, workerDelta: number } | null,
 *   nextTier: { targetTier: number, resetLevel: number, metrics: Array<object>, summary: string, unlocks: string[], workerDelta: number } | null,
 * }} Upgrade preview summary.
 */
export function getBuildingUpgradePreview({ building }) {
  const def = building ? BUILDINGS[building.buildingId] : null;
  if (!building || !def) {
    return { current: {}, speedLabel: 'Speed', nextLevel: null, nextTier: null };
  }

  const currentTier = building.tier ?? def.tier;
  const currentLevel = building.level ?? 0;
  const curMaxLv = getBuildingTierConfig(def.id, currentTier).maxLevel;
  const current = computeBuildingStatsSnapshot(def, currentTier, currentLevel);
  const speedLabel = getBuildingSpeedLabel(def.id);

  let nextLevel = null;
  if (currentLevel < curMaxLv) {
    const targetLevel = currentLevel + 1;
    const nextStats = computeBuildingStatsSnapshot(def, currentTier, targetLevel);
    nextLevel = {
      targetLevel,
      workerDelta: (nextStats.workers ?? 0) - (current.workers ?? 0),
      ...diffBuildingStatSnapshots(current, nextStats, def.id),
    };
  }

  let nextTier = null;
  if (currentTier < def.maxTier) {
    const targetTier = currentTier + 1;
    // Main Age advances keep its current level, whereas production/housing structures reset to Lv 1.
    const resetLevel = def.id === 'main' ? Math.max(1, currentLevel) : 1;
    const nextStats = computeBuildingStatsSnapshot(def, targetTier, resetLevel);
    nextTier = {
      targetTier,
      resetLevel,
      workerDelta: (nextStats.workers ?? 0) - (current.workers ?? 0),
      ...diffBuildingStatSnapshots(current, nextStats, def.id),
      unlocks: computeTierUnlocks(def, targetTier),
    };
  }

  return { current, speedLabel, nextLevel, nextTier };
}

/**
 * Aggregates all active daily village resource production streams (`/day`) across extraction
 * buildings (Mine, Timber Camp, Quarry, Clay Pit, Well) and livestock in Animal Pens.
 *
 * @param {object} params
 * @returns {Array<{
 *   resourceId: string,
 *   name: string,
 *   ratePerDay: number,
 *   remaining: number | null,
 *   sources: string[],
 * }>} Sorted daily production summary entries.
 */
export function getVillageDailyProductionSummary({
  buildings = [],
  territory,
  tileDetails = {},
  unlockedTechs = [],
  activeMythicSteel = null,
  efficiencyPenalty = 0,
  animals = {},
  ambientTempC = 15,
  dayTempC = null,
  nightTempC = null,
  isDaylightNow = null,
  climateModifiers = {},
  idleFishingBoats = 0,
  includeFarmAttachments = true,
}) {
  const map = new Map();
  const addEntry = (
    resourceId,
    name,
    ratePerDay,
    sourceLabel,
    remaining = null,
    remainingMax = null,
  ) => {
    if (!ratePerDay || ratePerDay <= 0) return;
    const existing = map.get(resourceId) ?? {
      resourceId,
      name,
      ratePerDay: 0,
      remaining: null,
      remainingMax: null,
      remainingPct: null,
      sources: [],
    };
    existing.ratePerDay = Math.round((existing.ratePerDay + ratePerDay) * 100) / 100;
    if (remaining !== null && remaining !== undefined) {
      existing.remaining = (existing.remaining ?? 0) + remaining;
    }
    if (remainingMax !== null && remainingMax !== undefined && remainingMax > 0) {
      existing.remainingMax = (existing.remainingMax ?? 0) + remainingMax;
    }
    existing.remainingPct =
      existing.remainingMax !== null && existing.remainingMax > 0
        ? Math.max(0, Math.min(100, Math.round(((existing.remaining ?? 0) / existing.remainingMax) * 100)))
        : null;
    if (sourceLabel && !existing.sources.includes(sourceLabel)) {
      existing.sources.push(sourceLabel);
    }
    map.set(resourceId, existing);
  };

  const size = territory?.size ?? 25;
  const activePorts = (buildings ?? []).filter(
    (b) => b.buildingId === 'port' && (!b.status || b.status === 'active'),
  );
  const boatsTotal = Math.max(0, Math.floor(Number(idleFishingBoats) || 0));
  const portBoatShare = new Map();
  if (activePorts.length > 0 && boatsTotal > 0) {
    const baseShare = Math.floor(boatsTotal / activePorts.length);
    let rem = boatsTotal % activePorts.length;
    for (const p of activePorts) {
      portBoatShare.set(p.instanceId, baseShare + (rem > 0 ? 1 : 0));
      if (rem > 0) rem -= 1;
    }
  }
  if (includeFarmAttachments) {
    const farmingStreams = getFarmingDailyProductionStreams({
      buildings,
      territory,
      tileDetails,
      ambientTempC,
      dayTempC,
      nightTempC,
      isDaylightNow,
      moistureOffset: climateModifiers?.moistureOffset ?? 0,
      cropGrowthMult: climateModifiers?.cropGrowthMult ?? 1,
    });
    for (const fs of farmingStreams) {
      if (fs.ratePerDay > 0) {
        addEntry(fs.resourceId, fs.name, fs.ratePerDay, fs.buildingName);
      }
    }
  }

  for (const building of buildings ?? []) {
    if (building.status && building.status !== 'active') continue;
    const def = BUILDINGS[building.buildingId];
    if (!def) continue;
    const tile = territory?.tiles?.[building.y * size + building.x];
    const detail = tileDetails?.[`${building.x},${building.y}`] ?? {};

    if (!def.productionTierBases && def.id !== 'port') continue;
    if (!tile) continue;
    const streams = getBuildingDailyProduction({
      building,
      tile,
      tileDetail: detail,
      tileDetails,
      territory,
      unlockedTechs,
      activeMythicSteel,
      efficiencyPenalty,
      climateModifiers,
      idleFishingBoats: def.id === 'port' ? (portBoatShare.get(building.instanceId) ?? 0) : 0,
    });
    for (const s of streams) {
      const displayName = s.resourceId === 'water' ? 'Water (Well)' : (RESOURCES[s.resourceId]?.name ?? s.resourceId);
      addEntry(s.resourceId, displayName, s.ratePerDay, def.name, s.remaining, s.remainingMax);
    }
  }

  const hasAnimalPen = (buildings ?? []).some((b) => b.buildingId === 'animal_pen' && (!b.status || b.status === 'active'));
  const hasStables = (buildings ?? []).some((b) => b.buildingId === 'stables' && (!b.status || b.status === 'active'));
  if (includeFarmAttachments && (hasAnimalPen || hasStables)) {
    for (const [animalId, rawCount] of Object.entries(animals ?? {})) {
      const qty = Math.max(0, Math.floor(rawCount));
      const spec = LIVESTOCK[animalId];
      if (!spec || qty <= 0) continue;
      const isMount = animalId === 'horse' || animalId === 'donkey';
      if (isMount && !hasStables) continue;
      if (!isMount && !hasAnimalPen) continue;
      const sourceLabel = isMount ? 'Stables' : 'Animal Pen';
      if (spec.dailyManure > 0) {
        addEntry('manure', RESOURCES.manure?.name ?? 'Manure', qty * spec.dailyManure, sourceLabel);
      }
      if (spec.dailyOutputId && spec.dailyOutputQty > 0) {
        addEntry(
          spec.dailyOutputId,
          RESOURCES[spec.dailyOutputId]?.name ?? spec.dailyOutputId,
          qty * spec.dailyOutputQty,
          sourceLabel,
        );
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => b.ratePerDay - a.ratePerDay);
}

/**
 * Advances daily structural wear across active buildings after their 3-day grace buffer expires.
 * Winter doubles wear (4%/day vs 2%/day), reduced up to -80% by City Walls.
 * Collapses the village as Abandoned when average active building condition drops below `20%`.
 *
 * @param {object} params
 * @returns {{ buildings: Array<object>, averageCondition: number, abandonedByDegradation: boolean }}
 */
export function advanceDailyBuildingDegradation({
  buildings = [],
  wall = null,
  isCapital = false,
  season = 'spring',
  extraDecayPerDay = 0,
  elapsedDays = 1,
  lowConditionDays = 0,
}) {
  const days = Math.max(0, Math.floor(elapsedDays));
  const winterMult = season === 'winter' ? BUILDING_SCALING_BALANCE.winterDecayMultiplier : 1;

  let activeCount = 0;
  let condSum = 0;
  const nextBuildings = (buildings ?? []).map((b) => {
    if (b.status && b.status !== 'active') return b;
    const def = BUILDINGS[b.buildingId];
    const baseDecay = def?.baseDecay ?? BUILDING_SCALING_BALANCE.baseDecayPerDay;
    const dailyBase = baseDecay * winterMult + Math.max(0, Number(extraDecayPerDay) || 0);
    const protection = getEffectiveTileProtection({
      buildings,
      wall,
      isCapital,
      x: b.x ?? 12,
      y: b.y ?? 12,
    }).degradationReduction;
    const wearPerDay = Math.round(dailyBase * (1 - protection) * 100) / 100;
    let grace = b.graceDaysRemaining ?? BUILDING_DEGRADATION_GRACE_DAYS;
    let cond = b.condition ?? 100;

    for (let d = 0; d < days; d += 1) {
      if (grace > 0) {
        grace -= 1;
      } else {
        cond = Math.max(0, Math.round((cond - wearPerDay) * 100) / 100);
      }
    }

    activeCount += 1;
    condSum += cond;
    return { ...b, condition: cond, graceDaysRemaining: grace };
  });

  // Decay City Wall condition daily alongside buildings (Wall wears at baseDecay * winterMult).
  let nextWall = wall;
  if (wall && (wall.level ?? 0) > 0 && wall.status !== 'constructing') {
    const wallBaseDecay = BUILDINGS.wall?.baseDecay ?? BUILDING_SCALING_BALANCE.baseDecayPerDay;
    const wallWear =
      Math.round((wallBaseDecay * winterMult + Math.max(0, Number(extraDecayPerDay) || 0)) * 100) /
      100;
    let wGrace = wall.graceDaysRemaining ?? BUILDING_DEGRADATION_GRACE_DAYS;
    let wCond = wall.condition ?? 100;
    for (let d = 0; d < days; d += 1) {
      if (wGrace > 0) wGrace -= 1;
      else wCond = Math.max(0, Math.round((wCond - wallWear) * 100) / 100);
    }
    nextWall = { ...wall, condition: wCond, graceDaysRemaining: wGrace };
  }

  const averageCondition =
    activeCount > 0 ? Math.round((condSum / activeCount) * 100) / 100 : 100;

  // Option A1: require `abandonmentLowConditionDays` (6 consecutive in-game days = 24h real time)
  // below 20% average condition before triggering abandonment; repairing above 20% resets counter.
  let nextLowConditionDays = Math.max(0, Math.floor(Number(lowConditionDays) || 0));
  if (days > 0) {
    if (activeCount > 0 && averageCondition < VILLAGE_ABANDON_AVG_CONDITION) {
      nextLowConditionDays += days;
    } else {
      nextLowConditionDays = 0;
    }
  }
  const abandonedByDegradation =
    activeCount > 0 && nextLowConditionDays >= WAR_BALANCE.abandonmentLowConditionDays;

  return {
    buildings: nextBuildings,
    wall: nextWall,
    averageCondition,
    lowConditionDays: nextLowConditionDays,
    abandonedByDegradation,
  };
}

/**
 * Computes material cost to repair a single damaged building back to 100% condition.
 * Cost scales linearly with missing durability, level, and the building's current Tier cost
 * (without double-multiplying by Tier).
 *
 * @param {object} building
 * @returns {Record<string, number>} Required repair items.
 */
export function calculateBuildingRepairCost(building) {
  if (!building) return {};
  const cond = Math.max(0, Math.min(100, building.condition ?? 100));
  const missing = 100 - cond;
  if (missing <= 0) return {};

  const def = BUILDINGS[building.buildingId];
  if (!def) return {};
  const tierCfg = getBuildingTierConfig(building.buildingId, building.tier ?? def.tier);
  const rawCost = tierCfg?.cost ?? def.cost ?? {};
  const baseCost =
    Object.keys(rawCost).length > 0 ? rawCost : { sticks: 8, pelts: 5, straw: 5 };
  const scale =
    Math.max(1, building.level ?? 1) *
    (missing / 100) *
    BUILDING_SCALING_BALANCE.repairCostScale;

  const repairCost = {};
  for (const [resId, qty] of Object.entries(baseCost)) {
    const needed = Math.max(1, Math.ceil(qty * scale));
    if (needed > 0) repairCost[resId] = needed;
  }
  return repairCost;
}

/**
 * Computes material cost to repair the internal City Wall back to 100% condition.
 *
 * @param {{ tier?: number, level?: number, status?: string, condition?: number } | null} wall
 * @returns {Record<string, number>}
 */
export function calculateWallRepairCost(wall) {
  if (!wall || (wall.level ?? 0) <= 0 || wall.status === 'constructing') return {};
  const cond = Math.max(0, Math.min(100, wall.condition ?? 100));
  const missing = 100 - cond;
  if (missing <= 0) return {};
  const def = BUILDINGS.wall;
  const tierCfg = getBuildingTierConfig('wall', wall.tier ?? def.tier);
  const baseCost = tierCfg?.cost ?? def.cost ?? {};
  const scale =
    Math.max(1, wall.level ?? 1) *
    (missing / 100) *
    BUILDING_SCALING_BALANCE.repairCostScale;
  const repairCost = {};
  for (const [resId, qty] of Object.entries(baseCost)) {
    const needed = Math.max(1, Math.ceil(qty * scale));
    if (needed > 0) repairCost[resId] = needed;
  }
  return repairCost;
}

/**
 * Aggregates material costs to repair every damaged active building (and optional City Wall).
 *
 * @param {Array<object>} buildings
 * @param {object | null} [wall=null]
 * @returns {Record<string, number>} Combined repair cost map.
 */
export function calculateRepairAllCost(buildings = [], wall = null) {
  const combined = {};
  for (const bld of buildings ?? []) {
    const cost = calculateBuildingRepairCost(bld);
    for (const [resId, qty] of Object.entries(cost)) {
      combined[resId] = (combined[resId] ?? 0) + qty;
    }
  }
  if (wall) {
    const wallCost = calculateWallRepairCost(wall);
    for (const [resId, qty] of Object.entries(wallCost)) {
      combined[resId] = (combined[resId] ?? 0) + qty;
    }
  }
  return combined;
}

/**
 * Aggregates material costs for a selected subset of damaged buildings (use `'__wall__'` for City Wall).
 *
 * @param {Array<object>} buildings
 * @param {Iterable<string>} selectedIds
 * @param {object | null} [wall=null]
 * @returns {Record<string, number>}
 */
export function calculateSelectedRepairCost(buildings = [], selectedIds = [], wall = null) {
  const idSet = new Set(selectedIds ?? []);
  const combined = {};
  if (idSet.has('__wall__') && wall) {
    for (const [resId, qty] of Object.entries(calculateWallRepairCost(wall))) {
      combined[resId] = (combined[resId] ?? 0) + qty;
    }
  }
  for (const bld of buildings ?? []) {
    if (!idSet.has(bld.instanceId)) continue;
    for (const [resId, qty] of Object.entries(calculateBuildingRepairCost(bld))) {
      combined[resId] = (combined[resId] ?? 0) + qty;
    }
  }
  return combined;
}

/**
 * Validates whether a building can be demolished cleanly without dropping population housing below
 * active `popUsed` or stranding attached Crop Fields / Animal Pens / Orchards.
 *
 * @param {object} params
 * @returns {{ allowed: boolean, reason: string | null }} Demolish permission check.
 */
export function canDemolishBuilding({
  building,
  buildings = [],
  units = {},
  starvationPopLoss = 0,
}) {
  if (!building || building.buildingId === 'main') {
    return { allowed: false, reason: 'Cannot destroy Main Village Hall.' };
  }

  const after = buildings.filter((b) => b.instanceId !== building.instanceId);
  if (
    (building.buildingId === 'barracks' ||
      building.buildingId === 'house' ||
      building.buildingId === 'warehouse' ||
      building.buildingId === 'cistern') &&
    !after.some((b) => b.buildingId === building.buildingId)
  ) {
    return {
      allowed: false,
      reason: `Cannot destroy your last ${BUILDINGS[building.buildingId]?.name ?? building.buildingId}.`,
    };
  }

  const afterMaxPop = Math.max(0, calculateMaxPopulation(after) - starvationPopLoss);
  const afterPopUsed = calculatePopUsed({ units, buildings: after });
  if (afterPopUsed > afterMaxPop) {
    return {
      allowed: false,
      reason: 'Insufficient remaining housing capacity for active population.',
    };
  }

  if (building.buildingId === 'farm') {
    const attachmentsUsed = after.filter(
      (b) =>
        b.buildingId === 'crop_field' ||
        b.buildingId === 'animal_pen' ||
        b.buildingId === 'orchard' ||
        b.buildingId === 'apiary',
    ).length;
    if (attachmentsUsed > calculateFarmMaxAttachments(after)) {
      return {
        allowed: false,
        reason: 'Destroy attached Fields, Pens, Orchards, or Apiaries first.',
      };
    }
  }

  return { allowed: true, reason: null };
}

/**
 * Slaughters `count` animals of `animalId` from Animal Pens, returning butchered Meat, Bones & Pelts.
 *
 * @param {object} params
 * @returns {{ animals: Record<string, number>, slaughtered: number, yields: Record<string, number> }}
 */
export function slaughterLivestock({
  animals = {},
  animalId,
  count = 1,
  unlockedTechs = [],
  activeMythicSteel = null,
}) {
  const spec = LIVESTOCK[animalId];
  const have = Math.max(0, Math.floor(animals?.[animalId] ?? 0));
  const slaughtered = spec ? Math.min(have, Math.max(0, Math.floor(Number(count) || 0))) : 0;
  if (!spec || slaughtered <= 0) {
    return { animals: { ...animals }, slaughtered: 0, yields: {} };
  }

  const knifeYield = getBestUnlockedTool(unlockedTechs, 'knife', activeMythicSteel)?.modifiers?.yieldBonus ?? 0;
  const nextAnimals = { ...animals, [animalId]: have - slaughtered };
  const yields = {};
  for (const [resId, qty] of Object.entries(spec.slaughterYield ?? {})) {
    if (qty > 0) yields[resId] = qty * slaughtered;
  }
  if (knifeYield > 0 && yields.meat) {
    yields.meat += knifeYield * slaughtered;
  }

  return { animals: nextAnimals, slaughtered, yields };
}

/**
 * Evaluates Option B Barracks batch equipment refit from Tier 2 (Copper) -> Tier 3 (Bronze)
 * for all standing units of a given division (`cost = currentCount * refitDeltaCost`).
 *
 * @param {object} params
 * @returns {{
 *   allowed: boolean,
 *   targetTier: number,
 *   unitCount: number,
 *   cost: Record<string, number>,
 *   missingTechs: string[],
 *   canAfford: boolean,
 *   reason: string | null,
 * }} Refit eligibility & cost payload.
 */
/**
 * Resolves effective combat attack/defense values for a unit at a given equipment tier (`2..5`).
 *
 * @param {string} unitId
 * @param {number} [unitTier]
 * @returns {{ attack: number, defense: number }}
 */
/**
 * Resolves effective combat attack/defense values for a unit at a given equipment tier (`2..5`),
 * combining intrinsic Base stats with Refit-bound Weapon/Shield/Armor `combatStats` bonuses and
 * optional Tier-5 Mythic Steel multipliers (`black`, `red`, `blue`).
 *
 * @param {string} unitId
 * @param {number} [unitTier]
 * @param {'black' | 'red' | 'blue' | null} [mythicSteel=null]
 * @returns {{
 *   attack: number,
 *   defense: number,
 *   baseAttack: number,
 *   baseDefense: number,
 *   gearAttack: number,
 *   gearDefense: number,
 *   equipmentIds: string[],
 * }} Resolved combat breakdown.
 */
export function getUnitCombatStats(unitId, unitTierOrGear, mythicSteel = null) {
  const def = UNITS[unitId];
  if (!def) {
    return {
      attack: 0,
      defense: 0,
      baseAttack: 0,
      baseDefense: 0,
      gearAttack: 0,
      gearDefense: 0,
      weaponAttack: 0,
      armorDefense: 0,
      shieldDefense: 0,
      weaponId: null,
      shieldId: null,
      armorId: null,
      weaponName: null,
      shieldName: null,
      armorName: null,
      equipmentIds: [],
      effectiveTier: 1,
    };
  }

  if (def.gearSlots) {
    const gear =
      unitTierOrGear && typeof unitTierOrGear === 'object'
        ? unitTierOrGear
        : deriveUnitGearFromTier(unitId, Number(unitTierOrGear ?? def.tier) || def.tier);
    return getUnitGearCombatBreakdown(unitId, gear, mythicSteel);
  }

  const tier = Number(unitTierOrGear ?? def.tier) || def.tier;
  const baseAttack = def.baseAttack ?? def.attack ?? 0;
  const baseDefense = def.baseDefense ?? def.defense ?? 0;

  let attack = baseAttack;
  let defense = baseDefense;
  const spec = tier >= 5 && mythicSteel ? MYTHIC_STEEL_SPECS[mythicSteel] : null;
  if (spec) {
    attack = Math.round(attack * spec.attackMult);
    defense = Math.round(defense * spec.defenseMult);
  }
  return {
    attack,
    defense,
    baseAttack,
    baseDefense,
    gearAttack: 0,
    gearDefense: 0,
    weaponAttack: 0,
    armorDefense: 0,
    shieldDefense: 0,
    weaponId: null,
    shieldId: null,
    armorId: null,
    weaponName: null,
    shieldName: null,
    armorName: null,
    equipmentIds: [],
    effectiveTier: tier,
  };
}

/**
 * Evaluates Barracks batch equipment refit across sequential Tiers:
 * `Tier 2 (Copper) -> Tier 3 (Bronze) -> Tier 4 (Iron) -> Tier 5 (Steel / Crossbow)`.
 *
 * @param {object} params
 * @returns {{
 *   allowed: boolean,
 *   targetTier: number,
 *   targetLabel: string,
 *   unitCount: number,
 *   cost: Record<string, number>,
 *   missingTechs: string[],
 *   canAfford: boolean,
 *   reason: string | null,
 * }} Refit eligibility & cost payload.
 */
export function getUnitRefitRule({
  unitId,
  currentCount = 0,
  equippedGear = null,
  currentUnitTier = 2,
  unlockedTechs = [],
  inventory = {},
}) {
  const def = UNITS[unitId];
  if (def?.gearSlots) {
    return getUnitGearRefitRule({
      unitId,
      currentCount,
      equippedGear,
      currentUnitTier,
      unlockedTechs,
      inventory,
    });
  }
  if (!def || (!def.upgradeTechs?.length && !def.tier5UpgradeTechs?.length)) {
    return {
      allowed: false,
      hasUpgrade: false,
      upgradedSlots: [],
      currentGear: null,
      targetGear: null,
      targetTier: currentUnitTier,
      targetLabel: 'Base',
      unitCount: 0,
      cost: {},
      missingTechs: [],
      canAfford: false,
      reason: 'Unit cannot be refitted.',
    };
  }

  let nextTier = null;
  let reqTechs = [];
  let deltaCost = {};
  let targetLabel = '';

  if (currentUnitTier < 3 && def.upgradeTechs?.length > 0) {
    nextTier = 3;
    reqTechs = def.upgradeTechs;
    deltaCost = def.refitDeltaCost ?? {};
    targetLabel = 'Bronze';
  } else if (currentUnitTier === 3 && def.tier4UpgradeTechs?.length > 0) {
    nextTier = 4;
    reqTechs = def.tier4UpgradeTechs;
    deltaCost = def.tier4RefitDeltaCost ?? {};
    targetLabel = 'Iron';
  } else if (currentUnitTier === 4 && def.tier5UpgradeTechs?.length > 0) {
    nextTier = 5;
    reqTechs = def.tier5UpgradeTechs;
    deltaCost = def.tier5RefitDeltaCost ?? {};
    targetLabel = def.id === 'archer' ? 'Crossbow' : 'Steel';
  }

  if (nextTier === null) {
    return {
      allowed: false,
      targetTier: currentUnitTier,
      targetLabel: currentUnitTier >= 5 ? 'Max Tier' : currentUnitTier >= 4 ? 'Iron' : 'Bronze',
      unitCount: Math.max(0, Math.floor(currentCount)),
      cost: {},
      missingTechs: [],
      canAfford: true,
      reason: 'Already at max equipment Tier.',
    };
  }

  const unlockedSet = new Set(unlockedTechs ?? []);
  const missingTechs = reqTechs.filter((t) => !unlockedSet.has(t));
  const cleanCount = Math.max(0, Math.floor(currentCount));
  const cost =
    cleanCount > 0
      ? Object.fromEntries(
        Object.entries(deltaCost).map(([id, q]) => [id, q * cleanCount]),
      )
      : {};
  const canAfford = Object.entries(cost).every(([id, q]) => (inventory[id] ?? 0) >= q);

  return {
    allowed: missingTechs.length === 0 && cleanCount > 0 && canAfford,
    targetTier: nextTier,
    targetLabel,
    unitCount: cleanCount,
    cost,
    missingTechs,
    canAfford,
    reason:
      missingTechs.length > 0
        ? `Requires: ${missingTechs.join(', ')}`
        : cleanCount === 0
          ? 'No units to refit.'
          : !canAfford
            ? 'Insufficient resources for refit.'
            : null,
  };
}

/**
 * Computes Sandbox Local Barter exchange quantities based on resource `sizeClass` bulk ratio
 * (e.g. `1 large [5]` trades for `5 tiny [1]`, or `5 tiny [1]` trades for `1 large [5]`).
 *
 * @param {object} params
 * @param {string} params.giveId
 * @param {number} params.giveQty
 * @param {string} params.receiveId
 * @returns {{
 *   giveSize: number,
 *   receiveSize: number,
 *   giveBulk: number,
 *   receiveQty: number,
 *   usedGiveQty: number,
 * }}
 */
export function calculateLocalBarterExchange({ giveId, giveQty = 0, receiveId }) {
  const safeGive = Math.max(0, Math.floor(Number(giveQty) || 0));
  const giveSize = Math.max(1, Number(RESOURCES[giveId]?.sizeClass ?? 1));
  const receiveSize = Math.max(1, Number(RESOURCES[receiveId]?.sizeClass ?? 1));
  const giveBulk = safeGive * giveSize;
  const receiveQty = Math.floor(giveBulk / receiveSize);
  const usedGiveQty = receiveQty > 0 ? Math.ceil((receiveQty * receiveSize) / giveSize) : 0;
  return { giveSize, receiveSize, giveBulk, receiveQty, usedGiveQty };
}

/**
 * Plans a Sandbox Inter-Territory Caravan Market trade between two Continent coordinates:
 * `[Departure] -> [Travel] -> [Arrive: Buyer gets offer] -> [Return] -> [Arrival: Seller gets payment]`.
 *
 * @param {object} params
 * @returns {{
 *   distanceTiles: number,
 *   distanceKm: number,
 *   caravansNeeded: number,
 *   oneWayTravelMs: number,
 *   arrivesAtMs: number,
 *   returnsAtMs: number,
 * }} Caravan dispatch timing and logistics plan.
 */
export function calculateMarketTradePlan({
  from,
  to,
  offerId,
  offerQty = 1,
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
}) {
  const distanceTiles = Math.hypot((to?.x ?? 0) - (from?.x ?? 0), (to?.y ?? 0) - (from?.y ?? 0));
  const distanceKm = Math.max(0.5, distanceTiles * CONTINENT_TILE_DISTANCE_KM);
  const effMult = Math.max(0.2, 1 - efficiencyPenalty);
  const safeTravelMult = Math.max(0.2, Number(travelSpeedMult) || 1);
  const caravanSpeed = UNITS.caravan?.speedKmPerHour ?? 4;
  const oneWayHours = distanceKm / (caravanSpeed * effMult * safeTravelMult);
  const oneWayTravelMs = Math.max(1000, Math.round(oneWayHours * REAL_MS_PER_INGAME_HOUR));

  const unitBulk = RESOURCES[offerId]?.sizeClass ?? 2;
  const caravanCap = UNITS.caravan?.carryCapacity ?? 150;
  const caravansNeeded = Math.max(1, Math.ceil((Math.max(1, offerQty) * unitBulk) / caravanCap));

  const arrivesAtMs = nowMs + oneWayTravelMs;
  return {
    distanceTiles,
    distanceKm,
    caravansNeeded,
    oneWayTravelMs,
    arrivesAtMs,
    returnsAtMs: arrivesAtMs + oneWayTravelMs,
  };
}

/**
 * Groups building crafting recipes sharing the same `primaryOutputId` so UI modals render
 * a single `Craft` button per product, auto-picking an affordable variant (favoring Ore over Nuggets).
 *
 * @param {object} params
 * @returns {Array<{
 *   primaryOutputId: string,
 *   outputName: string,
 *   recipes: Array<object>,
 *   activeRecipe: object,
 *   hasAnyCraftable: boolean,
 * }>} Grouped output rows.
 */
export function groupBuildingRecipesByOutput({
  recipeIds = [],
  buildingTier = Infinity,
  unlockedTechs = [],
  inventory = {},
  water = 0,
  slotPreferences = {},
}) {
  const unlockedSet = new Set(unlockedTechs);
  const groupsMap = new Map();

  for (const recipeId of recipeIds ?? []) {
    const recipe = RECIPES[recipeId];
    if (!recipe) continue;
    if ((recipe.minBuildingTier ?? 1) > buildingTier) continue;
    if (recipe.requiredTech && !unlockedSet.has(recipe.requiredTech)) continue;

    const outId = recipe.primaryOutputId ?? Object.keys(recipe.outputs ?? {})[0];
    if (!groupsMap.has(outId)) {
      groupsMap.set(outId, []);
    }
    groupsMap.get(outId).push(recipe);
  }

  return Array.from(groupsMap.entries()).map(([primaryOutputId, recipes]) => {
    const resolvedByRecipe = recipes.map((recipe) => ({
      recipe,
      resolved: resolveRecipeInputs({
        recipe,
        inventory,
        water,
        quantity: 1,
        slotPreferences: slotPreferences?.[recipe.id] ?? {},
      }),
    }));
    const craftable = resolvedByRecipe.filter((entry) => entry.resolved.canCraft);
    const scoreVariant = (r) => {
      let score = 0;
      if (Array.isArray(r.inputSlots) && r.inputSlots.length > 0) score += 200;
      const keys = Object.keys(r.inputs ?? {});
      if (keys.some((id) => id.endsWith('_ore'))) score += 100;
      if (keys.includes('coal')) score += 50;
      else if (keys.includes('charcoal')) score += 30;
      else if (keys.includes('wood_logs')) score += 20;
      else if (keys.includes('sticks')) score += 10;
      if (keys.includes('tree_bark')) score += 15;
      if (keys.includes('flax')) score += 15;
      return score;
    };
    const sortedCraftable = [...craftable].sort(
      (a, b) => scoreVariant(b.recipe) - scoreVariant(a.recipe),
    );
    const picked = sortedCraftable[0] ?? resolvedByRecipe[0];
    return {
      primaryOutputId,
      outputName: RESOURCES[primaryOutputId]?.name ?? picked.recipe.name,
      recipes,
      activeRecipe: picked.recipe,
      resolvedPlan: picked.resolved,
      hasAnyCraftable: craftable.length > 0,
    };
  });
}

/** Building IDs whose unlocked recipes can be automated in Windmills and Watermills (excludes Foundry). */
export const MILL_ALLOWED_RECIPE_BUILDINGS = Object.freeze(['firepit', 'workshop', 'kiln']);

/**
 * Returns the production speed multiplier for a Windmill (50%..150% scaled linearly across
 * buildable elevation [SEA_LEVEL, MOUNTAIN_LEVEL]) or Watermill (stable 100%).
 *
 * @param {{ buildingId: string }} building
 * @param {{ elevation?: number } | null} tile
 * @param {object} [climateModifiers={}]
 * @returns {number} Multiplier.
 */
export function getMillEfficiencyMultiplier(building, tile, climateModifiers = {}) {
  if (!building) return 1.0;
  if (building.buildingId === 'watermill') {
    const climateMult = climateModifiers?.watermillSpeedMult ?? 1;
    return Math.round(1.0 * climateMult * 1000) / 1000;
  }
  if (building.buildingId === 'windmill') {
    const elev = Number(tile?.elevation ?? ELEVATION_BANDS.SEA_LEVEL);
    const span = Math.max(0.01, ELEVATION_BANDS.MOUNTAIN_LEVEL - ELEVATION_BANDS.SEA_LEVEL);
    const t = Math.max(0, Math.min(1, (elev - ELEVATION_BANDS.SEA_LEVEL) / span));
    const climateMult = climateModifiers?.windmillSpeedMult ?? 1;
    return Math.round((0.5 + t * 1.0) * climateMult * 1000) / 1000;
  }
  return 1.0;
}

/**
 * Returns the number of automatic recipe slots unlocked by a Windmill or Watermill (1 per level).
 *
 * @param {{ buildingId?: string, level?: number }} building
 * @returns {number} Slot count (1..5).
 */
export function getMillSlotCount(building) {
  const def = building ? BUILDINGS[building.buildingId] : null;
  if (!def?.autoCraftSlotsPerLevel) return 0;
  return Math.max(1, Math.min(def.maxLevel, (building.level ?? 1) * def.autoCraftSlotsPerLevel));
}

/**
 * Returns the scaled crafting duration (hours) for one Mill recipe batch at `building`.
 *
 * @param {object} params
 * @param {object | null} params.recipe
 * @param {object | null} params.building
 * @param {boolean} [params.isCapital=false]
 * @returns {number} Duration in in-game hours (`0` if invalid recipe).
 */
export function getMillSlotScaledCraftHours({ recipe, building, isCapital = false }) {
  if (!recipe || !(recipe.craftTimeHours > 0)) return 0;
  const def = building ? BUILDINGS[building.buildingId] : null;
  const bldTier = building?.tier ?? def?.tier ?? 4;
  const minMillTier = def?.tier ?? 4;
  return Math.max(
    0.05,
    calculateScaledActionHours({
      baseHours: recipe.craftTimeHours,
      buildingTier: bldTier,
      minTier: minMillTier,
      buildingLevel: 1,
      isCapital,
    }),
  );
}

/**
 * Calculates effective per-slot daily production for a Windmill or Watermill recipe.
 * Each of the building's `1..5` slots processes independently in parallel.
 *
 * @param {object} params
 * @returns {{
 *   millEff: number,
 *   effectiveSpeedMult: number,
 *   scaledCraftHours: number,
 *   batchesPerDay: number,
 *   outputsPerDay: Record<string, number>,
 * }}
 */
export function getMillSlotDailyRate({
  building,
  tile = null,
  recipe = null,
  climateModifiers = {},
  efficiencyPenalty = 0,
  isCapital = false,
}) {
  const millEff = getMillEfficiencyMultiplier(building, tile, climateModifiers);
  const conditionMult = Math.max(0, Math.min(1, (building?.condition ?? 100) / 100));
  const effMult = Math.max(0.2, 1 - (efficiencyPenalty ?? 0));
  const effectiveSpeedMult = millEff * conditionMult * effMult;
  const scaledCraftHours = getMillSlotScaledCraftHours({ recipe, building, isCapital });
  if (scaledCraftHours <= 0) {
    return {
      millEff,
      effectiveSpeedMult,
      scaledCraftHours: 0,
      batchesPerDay: 0,
      outputsPerDay: {},
    };
  }
  const batchesPerDay = (24 * effectiveSpeedMult) / scaledCraftHours;
  const outputsPerDay = {};
  for (const [id, qty] of Object.entries(recipe?.outputs ?? {})) {
    outputsPerDay[id] = batchesPerDay * qty;
  }
  return {
    millEff,
    effectiveSpeedMult,
    scaledCraftHours,
    batchesPerDay,
    outputsPerDay,
  };
}

/**
 * Advances lazy automated crafting inside active Windmills and Watermills across `deltaVirtualMs`.
 * Each unlocked Mill slot (`1..5`) runs concurrently in parallel using an event-driven clock,
 * auto-crafting any unlocked recipe from `firepit`, `workshop`, or `kiln` (never `foundry`)
 * with multiplicative Tier/Capital speed scaling, building condition, and climate modifiers.
 *
 * @param {object} params
 * @returns {object} Updated state after executing completed Mill crafts.
 */
export function advanceMillAutoCrafting({
  buildings = [],
  territory = null,
  inventory = {},
  water = 0,
  unlockedTechs = [],
  craftedCounts = {},
  autoCraftCarry = {},
  deltaVirtualMs = 0,
  efficiencyPenalty = 0,
  isCapital = false,
  climateModifiers = {},
}) {
  if (deltaVirtualMs <= 0) {
    return { inventory, water, craftedCounts, autoCraftCarry, craftedBatches: [] };
  }

  const deltaHours = deltaVirtualMs / REAL_MS_PER_INGAME_HOUR;
  const effMult = Math.max(0.2, 1 - efficiencyPenalty);
  const unlockedSet = new Set(unlockedTechs ?? []);
  const size = territory?.size ?? 25;

  const nextInventory = { ...inventory };
  let nextWater = water;
  const nextCraftedCounts = { ...craftedCounts };
  const nextCarry = { ...autoCraftCarry };
  const batchCounts = new Map();

  const tryResolveStart = (recipe, reservedOutputsMap) => {
    if (!recipe || !(recipe.craftTimeHours > 0)) return null;
    if (!MILL_ALLOWED_RECIPE_BUILDINGS.includes(recipe.buildingId)) return null;
    if (recipe.requiredTech && !unlockedSet.has(recipe.requiredTech)) return null;

    const resolved = resolveRecipeInputs({
      recipe,
      inventory: nextInventory,
      water: nextWater,
      quantity: 1,
    });
    if (!resolved.canCraft) return null;

    const probeInv = { ...nextInventory };
    for (const [id, q] of Object.entries(resolved.inputs)) {
      probeInv[id] = (probeInv[id] ?? 0) - q;
      if (probeInv[id] <= 0) delete probeInv[id];
    }
    const pendingPlusOut = { ...(reservedOutputsMap ?? {}) };
    for (const [id, q] of Object.entries(resolved.outputs)) {
      pendingPlusOut[id] = (pendingPlusOut[id] ?? 0) + q;
    }
    const fitCheck = addItemsToSplitStorage(probeInv, pendingPlusOut, buildings);
    if (fitCheck.dropped) return null;
    return resolved;
  };

  for (const bld of buildings ?? []) {
    if (bld.status && bld.status !== 'active') continue;
    const def = BUILDINGS[bld.buildingId];
    const slotCount = getMillSlotCount(bld);
    if (slotCount <= 0 || !def) continue;
    const conditionMult = Math.max(0, Math.min(1, (bld.condition ?? 100) / 100));
    if (conditionMult <= 0) continue;

    const tile = territory?.tiles?.[bld.y * size + bld.x];
    const millEff = getMillEfficiencyMultiplier(bld, tile, climateModifiers);
    const assigned = Array.isArray(bld.autoRecipes) ? bld.autoRecipes.slice(0, slotCount) : [];

    const prevEntry = nextCarry[bld.instanceId];
    const slots = Array.from({ length: slotCount }, () => ({
      activeRecipeId: null,
      progress: 0,
      activeOutputs: null,
    }));
    if (prevEntry && Array.isArray(prevEntry.slots)) {
      for (let idx = 0; idx < slotCount; idx += 1) {
        const s = prevEntry.slots[idx];
        if (s?.activeRecipeId && RECIPES[s.activeRecipeId]?.craftTimeHours > 0) {
          slots[idx] = {
            activeRecipeId: s.activeRecipeId,
            progress: Number.isFinite(s.progress) ? Math.max(0, Math.min(0.9999, s.progress)) : 0,
            activeOutputs: s.activeOutputs ?? null,
          };
        }
      }
    } else if (prevEntry && typeof prevEntry === 'object' && prevEntry.activeRecipeId) {
      // Migrate legacy single-line carry state into its slot cleanly without losing progress
      const targetIdx = Math.max(
        0,
        Math.min(slotCount - 1, Number.isInteger(prevEntry.slotIndex) ? prevEntry.slotIndex : 0),
      );
      if (RECIPES[prevEntry.activeRecipeId]?.craftTimeHours > 0) {
        slots[targetIdx] = {
          activeRecipeId: prevEntry.activeRecipeId,
          progress: Number.isFinite(prevEntry.progress)
            ? Math.max(0, Math.min(0.9999, prevEntry.progress))
            : 0,
          activeOutputs: prevEntry.activeOutputs ?? null,
        };
      }
    }

    const reservedOutputs = {};
    const addReserved = (outputsMap) => {
      for (const [id, q] of Object.entries(outputsMap ?? {})) {
        if (q > 0) reservedOutputs[id] = (reservedOutputs[id] ?? 0) + q;
      }
    };
    const subReserved = (outputsMap) => {
      for (const [id, q] of Object.entries(outputsMap ?? {})) {
        if (q > 0) {
          const left = (reservedOutputs[id] ?? 0) - q;
          if (left > 0) reservedOutputs[id] = left;
          else delete reservedOutputs[id];
        }
      }
    };
    for (const slot of slots) {
      if (slot.activeRecipeId && RECIPES[slot.activeRecipeId]) {
        addReserved(slot.activeOutputs ?? RECIPES[slot.activeRecipeId].outputs);
      }
    }

    const totalEffectiveHours = deltaHours * millEff * conditionMult * effMult;
    let elapsedEffectiveHours = 0;
    let guard = 0;

    while (elapsedEffectiveHours < totalEffectiveHours - 1e-9 && guard < 50000) {
      guard += 1;

      // Start any idle slot whose assigned recipe currently meets input, water, and split-storage guards
      for (let idx = 0; idx < slotCount; idx += 1) {
        if (slots[idx].activeRecipeId) continue;
        const candidate = assigned[idx] ? RECIPES[assigned[idx]] : null;
        const resolved = tryResolveStart(candidate, reservedOutputs);
        if (!resolved) continue;

        nextWater -= resolved.waterCost;
        for (const [id, q] of Object.entries(resolved.inputs)) {
          nextInventory[id] = (nextInventory[id] ?? 0) - q;
          if (nextInventory[id] <= 0) delete nextInventory[id];
        }
        addReserved(resolved.outputs);
        slots[idx] = {
          activeRecipeId: candidate.id,
          progress: 0,
          activeOutputs: resolved.outputs,
        };
      }

      // Find earliest completion across all active slots
      let dtNext = Infinity;
      const slotScaledHours = new Array(slotCount).fill(0);
      for (let idx = 0; idx < slotCount; idx += 1) {
        const s = slots[idx];
        if (!s.activeRecipeId) continue;
        const recipe = RECIPES[s.activeRecipeId];
        const scaledHours = getMillSlotScaledCraftHours({ recipe, building: bld, isCapital });
        if (scaledHours <= 0) {
          slots[idx] = { activeRecipeId: null, progress: 0, activeOutputs: null };
          continue;
        }
        slotScaledHours[idx] = scaledHours;
        const hoursLeft = Math.max(0, (1 - s.progress) * scaledHours);
        if (hoursLeft < dtNext) {
          dtNext = hoursLeft;
        }
      }

      if (!Number.isFinite(dtNext)) break;

      const remainingWindow = Math.max(0, totalEffectiveHours - elapsedEffectiveHours);
      if (dtNext <= remainingWindow + 1e-9) {
        elapsedEffectiveHours += dtNext;
        for (let idx = 0; idx < slotCount; idx += 1) {
          const s = slots[idx];
          if (!s.activeRecipeId) continue;
          const scaledHours = slotScaledHours[idx];
          const nextProg = s.progress + dtNext / scaledHours;
          if (nextProg >= 1 - 1e-9) {
            const activeRecipe = RECIPES[s.activeRecipeId];
            const outMap = s.activeOutputs ?? activeRecipe.outputs ?? {};
            subReserved(outMap);
            const addedStep = addItemsToSplitStorage(nextInventory, outMap, buildings);
            for (const [k] of Object.keys(nextInventory)) {
              delete nextInventory[k];
            }
            Object.assign(nextInventory, addedStep.inventory);
            for (const [id, q] of Object.entries(outMap)) {
              nextCraftedCounts[id] = (nextCraftedCounts[id] ?? 0) + q;
            }
            batchCounts.set(activeRecipe.id, (batchCounts.get(activeRecipe.id) ?? 0) + 1);
            slots[idx] = { activeRecipeId: null, progress: 0, activeOutputs: null };
          } else {
            slots[idx] = {
              activeRecipeId: s.activeRecipeId,
              progress: nextProg,
              activeOutputs: s.activeOutputs,
            };
          }
        }
      } else {
        for (let idx = 0; idx < slotCount; idx += 1) {
          const s = slots[idx];
          if (!s.activeRecipeId) continue;
          const scaledHours = slotScaledHours[idx];
          slots[idx] = {
            activeRecipeId: s.activeRecipeId,
            progress: Math.min(0.9999, s.progress + remainingWindow / scaledHours),
            activeOutputs: s.activeOutputs,
          };
        }
        elapsedEffectiveHours = totalEffectiveHours;
      }
    }

    nextCarry[bld.instanceId] = {
      slots: slots.map((s) => ({
        activeRecipeId: s.activeRecipeId,
        progress: s.activeRecipeId
          ? Math.round(Math.max(0, Math.min(0.9999, s.progress)) * 10000) / 10000
          : 0,
      })),
    };
  }

  const craftedBatches = Array.from(batchCounts.entries()).map(([recipeId, count]) => ({
    recipeId,
    count,
  }));

  return {
    inventory: nextInventory,
    water: nextWater,
    craftedCounts: nextCraftedCounts,
    autoCraftCarry: nextCarry,
    craftedBatches,
  };
}

/**
 * Validates and plans a Colonization Expedition to found a new Copper Age Colony on an empty
 * buildable Continent tile (`1 Builder` + transport capacity + `2x` food/water + starter bundle).
 *
 * @param {object} params
 * @param {Array<{ x: number, y: number }>} [params.occupiedCoords=[]] - Existing neutral/ally/enemy occupied coordinates.
 * @returns {{
 *   allowed: boolean,
 *   reason: string | null,
 *   plan: object | null,
 * }} Colonization plan and validation outcome.
 */
export function calculateColonizationPlan({
  from,
  to,
  targetTile,
  units = {},
  inventory = {},
  storedFood = 0,
  water = 0,
  ownedCoords = [],
  abandonedCoords = [],
  occupiedCoords = [],
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
}) {
  if (!targetTile?.buildable || targetTile?.isObelisk || targetTile?.isRuin) {
    return {
      allowed: false,
      reason: 'Cannot colonize Obelisk, Ancient Ruins, or unbuildable terrain.',
      plan: null,
    };
  }
  const key = `${to.x},${to.y}`;
  if ((ownedCoords ?? []).some((c) => `${c.x},${c.y}` === key)) {
    return { allowed: false, reason: 'You already own this territory.', plan: null };
  }
  if ((abandonedCoords ?? []).some((c) => `${c.x},${c.y}` === key)) {
    return { allowed: false, reason: 'Abandoned villages must be conquered with a Knight.', plan: null };
  }
  if ((occupiedCoords ?? []).some((c) => `${c.x},${c.y}` === key)) {
    return { allowed: false, reason: 'Territory is already occupied by another settlement.', plan: null };
  }
  if ((units.builder ?? 0) < 1) {
    return { allowed: false, reason: 'Requires at least 1 Builder.', plan: null };
  }

  const basePlan = calculateContinentExpeditionPlan({
    from,
    to,
    units,
    nowMs,
    efficiencyPenalty,
    travelSpeedMult,
  });
  const requiredCarry = calculateStorageUsed(COLONY_STARTER_COST);
  const foodNeeded = basePlan.foodNeeded * 2;
  const waterNeeded = basePlan.waterNeeded * 2;
  const hasSupplies = Object.entries(COLONY_STARTER_COST).every(
    ([id, q]) => (inventory[id] ?? 0) >= q,
  );

  let reason = null;
  if (basePlan.carryCapacity < requiredCarry) {
    reason = `Needs ${requiredCarry} carry capacity (assign Caravans, Wagons, or Ships).`;
  } else if (!hasSupplies) {
    reason = 'Missing colonization starter supplies.';
  } else if (storedFood < foodNeeded || water < waterNeeded) {
    reason = `Needs ${foodNeeded} Food and ${waterNeeded} Water (2× expedition rations).`;
  }

  return {
    allowed: reason === null,
    reason,
    plan: {
      ...basePlan,
      foodNeeded,
      waterNeeded,
      requiredCarry,
      starterCost: COLONY_STARTER_COST,
    },
  };
}

/**
 * Validates and plans an expedition to defeat Bandits and conquer/revive an Abandoned Village
 * (`>= 1 Knight` consumed on victory + military attack >= bandit garrison defense).
 *
 * @param {object} params
 * @returns {{
 *   allowed: boolean,
 *   reason: string | null,
 *   banditPower: number,
 *   combatAttack: number,
 *   plan: object | null,
 * }} Conquest plan and combat validation outcome.
 */
export function calculateConquerAbandonedPlan({
  from,
  to,
  units = {},
  abandonedMainTier = 2,
  unitTiers = {},
  unitGear = {},
  storedFood = 0,
  water = 0,
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
}) {
  const tier = Math.max(1, Math.min(5, Math.floor(Number(abandonedMainTier) || 1)));
  const banditPower =
    COMBAT_DIFFICULTY_BALANCE.abandonedBanditPowerByTier[tier] ?? tier * 40;
  const combatUnitIds = ['spearman', 'swordsman', 'archer', 'cavalry', 'knight'];
  const combatAttack = combatUnitIds.reduce((sum, id) => {
    const qty = Math.max(0, Math.floor(units[id] ?? 0));
    if (qty <= 0) return sum;
    return sum + qty * getUnitCombatStats(id, unitGear?.[id] ?? unitTiers?.[id] ?? UNITS[id]?.tier).attack;
  }, 0);

  if ((units.knight ?? 0) < 1) {
    return {
      allowed: false,
      reason: 'Requires at least 1 Knight (consumed to claim & revive the village).',
      banditPower,
      combatAttack,
      plan: null,
    };
  }

  const plan = calculateContinentExpeditionPlan({
    from,
    to,
    units,
    nowMs,
    efficiencyPenalty,
    travelSpeedMult,
  });

  let reason = null;
  if (combatAttack < banditPower) {
    reason = `Bandit garrison defense is ${banditPower} (your squad attack: ${combatAttack}).`;
  } else if (storedFood < plan.foodNeeded || water < plan.waterNeeded) {
    reason = `Needs ${plan.foodNeeded} Food and ${plan.waterNeeded} Water.`;
  }

  return {
    allowed: reason === null,
    reason,
    banditPower,
    combatAttack,
    plan,
  };
}

/**
 * Evaluates Mythic Steel batch refit options (`black`, `red`, `blue`) for a Tier 5 combat unit division.
 *
 * @param {object} params
 * @returns {Array<{
 *   mythicId: 'black' | 'red' | 'blue',
 *   name: string,
 *   trait: string,
 *   ingotId: string,
 *   cost: Record<string, number>,
 *   requiredTech: string,
 *   hasTech: boolean,
 *   isCurrent: boolean,
 *   canAfford: boolean,
 *   allowed: boolean,
 *   reason: string | null,
 * }>}
 */
export function getUnitMythicRefitRules({
  unitId,
  currentCount = 0,
  currentUnitTier = 2,
  currentMythicSteel = null,
  unlockedTechs = [],
  inventory = {},
}) {
  const def = UNITS[unitId];
  const unlockedSet = new Set(unlockedTechs ?? []);
  const cleanCount = Math.max(0, Math.floor(currentCount));
  if (!def || def.attack <= 0) return [];

  return Object.values(MYTHIC_STEEL_SPECS).map((spec) => {
    const hasTech = unlockedSet.has(spec.techId);
    const isCurrent = currentMythicSteel === spec.id;
    const cost = cleanCount > 0 ? { [spec.ingotId]: cleanCount } : { [spec.ingotId]: 1 };
    const canAfford = (inventory[spec.ingotId] ?? 0) >= cost[spec.ingotId];
    let reason = null;
    if (currentUnitTier < 5) reason = 'Refit division to Steel / Crossbow (Tier 5) first.';
    else if (!hasTech) reason = `Research ${spec.name} Infusion in Smithy first.`;
    else if (isCurrent) reason = `Already equipped with ${spec.name}.`;
    else if (cleanCount <= 0) reason = 'No standing troops in division.';
    else if (!canAfford) reason = `Requires ${cost[spec.ingotId]} ${spec.name} Ingots.`;

    return {
      mythicId: spec.id,
      name: spec.name,
      trait: spec.trait,
      ingotId: spec.ingotId,
      cost,
      requiredTech: spec.techId,
      hasTech,
      isCurrent,
      canAfford,
      allowed: reason === null,
      reason,
    };
  });
}

const COMBAT_UNIT_IDS = ['spearman', 'swordsman', 'archer', 'cavalry', 'knight'];

/**
 * Validates and plans an expedition into one of the 3 Obelisk Exploration Depths
 * (`outer_ring`: 150 Power, `inner_sanctum`: 300 Power, `core`: 500 Power).
 * Small or under-powered squads risk total wipeout (`combatAttack < guardianPower`).
 *
 * @param {object} params
 * @returns {object} Plan, combat strength, guardian power, and wipeout warning.
 */
export function calculateObeliskExpeditionPlan({
  from,
  to,
  depthId = 'outer_ring',
  units = {},
  unitTiers = {},
  unitGear = {},
  unitMythicSteels = {},
  storedFood = 0,
  water = 0,
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
}) {
  const depth = OBELISK_DEPTHS[depthId] ?? OBELISK_DEPTHS.outer_ring;
  const plan = calculateContinentExpeditionPlan({
    from,
    to,
    units,
    unitMythicSteels,
    nowMs,
    efficiencyPenalty,
    travelSpeedMult,
  });

  let combatAttack = 0;
  let combatDefense = 0;
  for (const id of COMBAT_UNIT_IDS) {
    const qty = Math.max(0, Math.floor(units[id] ?? 0));
    if (qty <= 0) continue;
    const stats = getUnitCombatStats(
      id,
      unitGear?.[id] ?? unitTiers?.[id] ?? UNITS[id]?.tier,
      unitMythicSteels?.[id] ?? null,
    );
    combatAttack += qty * stats.attack;
    combatDefense += qty * stats.defense;
  }

  let reason = null;
  if (combatAttack <= 0) {
    reason = 'Assign combat troops (Spearmen, Swordsmen, Archers, Cavalry, or Knights) to enter the Obelisk.';
  } else if (storedFood < plan.foodNeeded || water < plan.waterNeeded) {
    reason = `Needs ${plan.foodNeeded} Food and ${plan.waterNeeded} Water.`;
  }

  return {
    allowed: reason === null,
    reason,
    depth,
    guardianPower: depth.guardianPower,
    combatAttack,
    combatDefense,
    willWipeOut: combatAttack > 0 && combatAttack < depth.guardianPower,
    plan,
  };
}

/**
 * Resolves an Obelisk Expedition deterministically:
 * - If `combatAttack < depth.guardianPower`, the entire expedition is wiped out with 0 loot.
 * - If victorious, suffers defense-mitigated casualties, hauls rare ore/ingot treasure within
 *   surviving carry capacity, and rolls 1-time Obelisk Blueprint discovery (`depth.blueprintId`).
 *
 * @param {object} params
 * @returns {{
 *   victory: boolean,
 *   wipedOut: boolean,
 *   depthId: string,
 *   casualties: Record<string, number>,
 *   survivors: Record<string, number>,
 *   itemsBroughtBack: Record<string, number>,
 *   blueprintDropped: string | null,
 *   continentFog: Uint8Array,
 *   newlyRevealedCount: number,
 * }}
 */
export function resolveObeliskExpedition({
  continentFog,
  continentSize,
  targetTile,
  depthId = 'outer_ring',
  units = {},
  unitTiers = {},
  unitGear = {},
  unitMythicSteels = {},
  unlockedTechs = [],
  unlockedBlueprints = [],
  rng,
}) {
  const depth = OBELISK_DEPTHS[depthId] ?? OBELISK_DEPTHS.outer_ring;
  const rev = revealBox3x3(continentFog, continentSize, targetTile.x, targetTile.y, {
    requireCenterExplored: false,
    radius: 1,
  });

  let combatAttack = 0;
  let combatDefense = 0;
  for (const id of COMBAT_UNIT_IDS) {
    const qty = Math.max(0, Math.floor(units[id] ?? 0));
    if (qty <= 0) continue;
    const stats = getUnitCombatStats(
      id,
      unitGear?.[id] ?? unitTiers?.[id] ?? UNITS[id]?.tier,
      unitMythicSteels?.[id] ?? null,
    );
    combatAttack += qty * stats.attack;
    combatDefense += qty * stats.defense;
  }

  if (combatAttack < depth.guardianPower) {
    return {
      victory: false,
      wipedOut: true,
      depthId: depth.id,
      casualties: { ...units },
      survivors: {},
      itemsBroughtBack: {},
      blueprintDropped: null,
      continentFog: rev.fog,
      newlyRevealedCount: rev.newlyRevealedCount,
    };
  }

  const defenseRatio = Math.min(0.9, combatDefense / Math.max(1, depth.guardianPower * 1.5));
  const lossRate = Math.max(0.05, 0.35 * (1 - defenseRatio));
  const casualties = {};
  const survivors = {};
  let totalSurvivors = 0;

  for (const [id, rawQty] of Object.entries(units ?? {})) {
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    if (qty <= 0) continue;
    if (!COMBAT_UNIT_IDS.includes(id)) {
      survivors[id] = qty;
      totalSurvivors += qty;
      continue;
    }
    const rawLoss = qty * lossRate;
    let lost = Math.floor(rawLoss) + (typeof rng === 'function' && rng() < (rawLoss % 1) ? 1 : 0);
    if (lost >= qty && totalSurvivors === 0) {
      lost = Math.max(0, qty - 1);
    }
    if (lost > 0) casualties[id] = lost;
    const kept = qty - lost;
    if (kept > 0) {
      survivors[id] = kept;
      totalSurvivors += kept;
    }
  }

  const maxCarryBulk = Object.entries(survivors).reduce((sum, [id, q]) => {
    const baseCarry = UNITS[id]?.carryCapacity ?? 0;
    const mythicMult = unitMythicSteels?.[id] === 'blue' ? MYTHIC_STEEL_SPECS.blue.carryMult : 1;
    return sum + q * Math.round(baseCarry * mythicMult);
  }, 0);

  const rawLoot = {};
  const rollCount = 3 + depth.lootScale * 2;
  for (let i = 0; i < rollCount; i += 1) {
    const pickIdx = typeof rng === 'function' ? Math.floor(rng() * depth.lootPool.length) : i % depth.lootPool.length;
    const itemId = depth.lootPool[pickIdx];
    const baseAmt = itemId.endsWith('_ingot') || itemId === 'gems' ? 1 : 2 + depth.lootScale;
    rawLoot[itemId] = (rawLoot[itemId] ?? 0) + baseAmt;
  }

  const itemsBroughtBack = {};
  let usedCarry = 0;
  for (const [id, qty] of Object.entries(rawLoot)) {
    const bulk = RESOURCES[id]?.sizeClass ?? 2;
    for (let i = 0; i < qty; i += 1) {
      if (usedCarry + bulk <= maxCarryBulk) {
        itemsBroughtBack[id] = (itemsBroughtBack[id] ?? 0) + 1;
        usedCarry += bulk;
      }
    }
  }

  let blueprintDropped = null;
  const unlockedTechSet = new Set([...(unlockedTechs ?? []), ...(unlockedBlueprints ?? [])]);
  const remainingObeliskTechs = ACADEMY_BALANCE.obelisk.pool.filter(
    (tId) => !unlockedTechSet.has(tId),
  );
  if (depth.blueprintItemId && remainingObeliskTechs.length > 0) {
    if (typeof rng !== 'function' || rng() < depth.blueprintDropChance) {
      blueprintDropped = depth.blueprintItemId;
    }
  }

  return {
    victory: true,
    wipedOut: false,
    depthId: depth.id,
    casualties,
    survivors,
    itemsBroughtBack,
    blueprintDropped,
    continentFog: rev.fog,
    newlyRevealedCount: rev.newlyRevealedCount,
  };
}

/**
 * Validates and plans a Tribal-Wars-style Support deployment to another owned settlement.
 * Consumes 1-way travel rations upfront; stationed units remain under Home Village `popUsed`.
 *
 * @param {object} params
 * @returns {{ allowed: boolean, reason: string | null, plan: object }}
 */
export function calculateSupportPlan({
  from,
  to,
  units = {},
  unitMythicSteels = {},
  storedFood = 0,
  water = 0,
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
}) {
  const basePlan = calculateContinentExpeditionPlan({
    from,
    to,
    units,
    unitMythicSteels,
    nowMs,
    efficiencyPenalty,
    travelSpeedMult,
  });
  const safeTravelMult = Math.max(0.2, Number(travelSpeedMult) || 1);
  const oneWayHours =
    basePlan.distanceKm /
    (basePlan.slowestSpeedKmPerHour * Math.max(0.2, 1 - efficiencyPenalty) * safeTravelMult);
  const oneWayDays = Math.max(1, Math.ceil(oneWayHours / HOURS_PER_INGAME_DAY));
  const foodNeeded = basePlan.totalPop * oneWayDays;
  const waterNeeded = basePlan.totalPop * oneWayDays;
  const arrivesAtMs = nowMs + basePlan.oneWayTravelMs;

  let reason = null;
  if (from.x === to.x && from.y === to.y) {
    reason = 'Target settlement must be different from origin.';
  } else if (storedFood < foodNeeded || water < waterNeeded) {
    reason = `Needs ${foodNeeded} Food and ${waterNeeded} Water for 1-way march.`;
  }

  return {
    allowed: reason === null,
    reason,
    plan: {
      ...basePlan,
      foodNeeded,
      waterNeeded,
      arrivesAtMs,
      completedAtMs: arrivesAtMs,
      returnsAtMs: arrivesAtMs,
    },
  };
}

/**
 * Validates and plans a Resource Transport convoy to another owned settlement.
 * Resources are deposited upon arrival while transport units return home cleanly.
 *
 * @param {object} params
 * @returns {{ allowed: boolean, reason: string | null, cargoBulk: number, carryCapacity: number, plan: object }}
 */
export function calculateSendResourcesPlan({
  from,
  to,
  units = {},
  unitMythicSteels = {},
  unlockedTechs = [],
  cargoResources = {},
  inventory = {},
  storedFood = 0,
  water = 0,
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
}) {
  const plan = calculateContinentExpeditionPlan({
    from,
    to,
    units,
    unitMythicSteels,
    unlockedTechs,
    nowMs,
    efficiencyPenalty,
    travelSpeedMult,
  });
  const cleanCargo = Object.fromEntries(
    Object.entries(cargoResources ?? {})
      .map(([id, q]) => [id, Math.max(0, Math.floor(Number(q) || 0))])
      .filter(([, q]) => q > 0),
  );
  const cargoBulk = calculateStorageUsed(cleanCargo);
  const hasCargo = Object.entries(cleanCargo).every(([id, q]) => (inventory[id] ?? 0) >= q);
  const cargoFoodValue = Object.entries(cleanCargo).reduce((sum, [id, qty]) => {
    const def = RESOURCES[id];
    if (!def || def.category !== 'food') return sum;
    return sum + qty * (def.foodValue ?? 1);
  }, 0);

  let reason = null;
  if (from.x === to.x && from.y === to.y) {
    reason = 'Target settlement must be different from origin.';
  } else if (cargoBulk <= 0) {
    reason = 'Select at least 1 resource to send.';
  } else if (plan.carryCapacity < cargoBulk) {
    reason = `Cargo bulk (${cargoBulk}) exceeds squad carry capacity (${plan.carryCapacity}).`;
  } else if (!hasCargo) {
    reason = 'Insufficient cargo resources in Stockpile.';
  } else if (storedFood < plan.foodNeeded || water < plan.waterNeeded) {
    reason = `Needs ${plan.foodNeeded} Food and ${plan.waterNeeded} Water.`;
  } else if (storedFood - cargoFoodValue < plan.foodNeeded) {
    reason = `Keep at least ${plan.foodNeeded} Food for march rations.`;
  }

  return {
    allowed: reason === null,
    reason,
    cargoResources: cleanCargo,
    cargoBulk,
    carryCapacity: plan.carryCapacity,
    plan: {
      ...plan,
      completedAtMs: plan.arrivesAtMs,
      returnsAtMs: plan.arrivesAtMs + plan.oneWayTravelMs,
    },
  };
}

/**
 * Evaluates mystery blueprint decryption options available inside an active `Academy`.
 * Players cannot see which hidden tech a blueprint holds until decryption completes.
 *
 * @param {object} params
 * @returns {Array<{
 *   poolKey: 'ruin' | 'obelisk',
 *   label: string,
 *   itemId: string,
 *   ownedCount: number,
 *   remainingCount: number,
 *   cost: Record<string, number>,
 *   researchTimeHours: number,
 *   canResearch: boolean,
 *   reason: string | null,
 * }>}
 */
export function getAcademyBlueprintOptions({
  academyBuilding,
  inventory = {},
  unlockedTechs = [],
  tasks = [],
  isCapital = false,
}) {
  const unlockedSet = new Set(unlockedTechs ?? []);
  const academyTier = academyBuilding?.tier ?? 3;
  const isActive = academyBuilding && (!academyBuilding.status || academyBuilding.status === 'active');

  return Object.values(ACADEMY_BALANCE).map((spec) => {
    const remainingPool = spec.pool.filter((tId) => !unlockedSet.has(tId));
    const ownedCount = Math.max(0, Math.floor(inventory?.[spec.itemId] ?? 0));
    const queuedPool = (tasks ?? []).filter(
      (t) =>
        t.kind === 'academy_blueprint' &&
        !t.resolvedBlueprint &&
        t.poolKey === spec.key,
    ).length;
    const effectiveRemaining = Math.max(0, remainingPool.length - queuedPool);
    const researchTimeHours = calculateScaledActionHours({
      baseHours: spec.researchTimeHours,
      buildingTier: academyTier,
      minTier: spec.minAcademyTier,
      buildingLevel: 1,
      isCapital,
    });
    const hasMats = Object.entries(spec.cost).every(([id, q]) => (inventory?.[id] ?? 0) >= q);

    let reason = null;
    if (!isActive) {
      reason = 'Academy is under construction.';
    } else if (academyTier < spec.minAcademyTier) {
      reason = `Requires Academy Tier ${spec.minAcademyTier}.`;
    } else if ((spec.requiredTechs ?? []).some((t) => !unlockedSet.has(t))) {
      reason = `Requires: ${spec.requiredTechs.join(', ')}.`;
    } else if (effectiveRemaining <= 0) {
      reason = 'All blueprints in this pool are already unlocked.';
    } else if (ownedCount <= 0) {
      reason = `Requires 1 ${RESOURCES[spec.itemId]?.name ?? spec.itemId}.`;
    } else if (!hasMats) {
      reason = 'Insufficient decryption materials.';
    }

    return {
      poolKey: spec.key,
      label: spec.label,
      itemId: spec.itemId,
      ownedCount,
      remainingCount: effectiveRemaining,
      cost: spec.cost,
      researchTimeHours,
      canResearch: reason === null,
      reason,
    };
  });
}

/**
 * Deterministically unlocks 1 undiscovered hidden technology from the target Academy pool.
 *
 * @param {object} params
 * @returns {string | null} Unlocked techId, or null if pool exhausted.
 */
export function resolveAcademyBlueprintUnlock({ poolKey, unlockedTechs = [], rng }) {
  const spec = ACADEMY_BALANCE[poolKey];
  if (!spec) return null;
  const unlockedSet = new Set(unlockedTechs ?? []);
  const remaining = spec.pool.filter((tId) => !unlockedSet.has(tId));
  if (remaining.length === 0) return null;
  const idx = typeof rng === 'function' ? Math.floor(rng() * remaining.length) : 0;
  return remaining[idx] ?? remaining[0];
}

/**
 * Dynamically summarizes everything unlocked or boosted by a technology from live game configs
 * (`BUILDINGS`, `UNITS`, `RECIPES`, `TECHNOLOGIES`) so research rows, unlocked tech lists, and
 * achievement toasts never drift out of sync.
 *
 * @param {string} techId - Technology key inside `TECHNOLOGIES`.
 * @returns {{
 *   buildings: string[],
 *   units: string[],
 *   recipes: string[],
 *   refits: string[],
 *   modifiers: string[],
 *   combatModifiers: string[],
 *   mainTier: number | null,
 *   chips: Array<{ kind: 'age' | 'building' | 'unit' | 'recipe' | 'refit' | 'modifier', label: string, title?: string }>,
 *   summary: string,
 * }} Structured technology unlock summary.
 */
export function getTechnologyUnlockSummary(techId) {
  const tech = techId ? TECHNOLOGIES[techId] : null;
  if (!tech) {
    return {
      buildings: [],
      units: [],
      recipes: [],
      refits: [],
      modifiers: [],
      combatModifiers: [],
      mainTier: null,
      chips: [],
      summary: '',
    };
  }

  const buildingSet = new Set();
  for (const bId of tech.unlocksBuildings ?? []) {
    if (BUILDINGS[bId]?.name) buildingSet.add(BUILDINGS[bId].name);
  }
  for (const b of Object.values(BUILDINGS)) {
    if ((b.requiredTechs ?? []).includes(techId)) {
      buildingSet.add(b.name);
    }
  }

  const unitIds = new Set();
  const unitNames = [];
  for (const u of Object.values(UNITS)) {
    if ((u.requiredTechs ?? []).includes(techId)) {
      unitIds.add(u.id);
      unitNames.push(u.name);
    }
  }

  const refitSet = new Set();
  for (const u of Object.values(UNITS)) {
    if (unitIds.has(u.id)) continue;
    const inUpgrades = (u.upgradeTechs ?? []).includes(techId);
    const inGear = u.equipmentByTier
      ? Object.values(u.equipmentByTier).some((list) => Array.isArray(list) && list.includes(techId))
      : false;
    if (inUpgrades || inGear) {
      refitSet.add(u.name);
    }
  }

  const recipeSet = new Set();
  if (tech.unlocksRecipe && RECIPES[tech.unlocksRecipe]?.name) {
    recipeSet.add(RECIPES[tech.unlocksRecipe].name);
  }
  for (const r of Object.values(RECIPES)) {
    if ((r.requiredTechs ?? []).includes(techId)) {
      recipeSet.add(r.name);
    }
  }

  const modifiers = [];
  const combatModifiers = [];
  const mods = tech.modifiers ?? {};
  if ((mods.workSpeedMultiplier ?? 1) > 1) {
    modifiers.push(`+${Math.round((mods.workSpeedMultiplier - 1) * 100)}% Work Speed`);
  }
  if ((mods.yieldBonus ?? 0) > 0) {
    modifiers.push(`+${mods.yieldBonus} Yield`);
  }
  if (mods.nothingWeightMultiplier !== undefined && mods.nothingWeightMultiplier < 1) {
    modifiers.push(`-${Math.round((1 - mods.nothingWeightMultiplier) * 100)}% Empty Rolls`);
  }
  if ((tech.combatStats?.attackBonus ?? 0) > 0) {
    combatModifiers.push(`+${tech.combatStats.attackBonus} Atk`);
  }
  if ((tech.combatStats?.defenseBonus ?? 0) > 0) {
    combatModifiers.push(`+${tech.combatStats.defenseBonus} Def`);
  }
  if (techId === 'baskets') {
    modifiers.push('2× Gatherer/Hunter Carry (32/28)');
  }
  if (techId === 'iron_pickaxe') {
    modifiers.push('Deep Stone Prospecting');
  }
  if (tech.category === 'mythic') {
    modifiers.push('Mythic Steel Infusion');
  }

  const buildings = [...buildingSet];
  const recipes = [...recipeSet];
  const refits = [...refitSet];
  const mainTier = tech.unlocksMainTier ?? null;
  const chips = [];

  if (mainTier) {
    const ageName = AGES[mainTier - 1];
    const ageLabel = ageName ? `${ageName[0].toUpperCase()}${ageName.slice(1)} Age` : `Tier ${mainTier}`;
    chips.push({ kind: 'age', label: `Main Tier ${mainTier} (${ageLabel})` });
  }
  for (const m of modifiers) {
    chips.push({ kind: 'modifier', label: m });
  }
  if (buildings.length > 0) {
    const shown = buildings.slice(0, 3);
    for (const bName of shown) {
      chips.push({ kind: 'building', label: `Building: ${bName}` });
    }
    if (buildings.length > 3) {
      chips.push({
        kind: 'building',
        label: `+${buildings.length - 3} more`,
        title: buildings.join(', '),
      });
    }
  }
  for (const uName of unitNames) {
    chips.push({ kind: 'unit', label: `Unit: ${uName}` });
  }
  if (recipes.length > 0) {
    const shown = recipes.slice(0, 3);
    for (const rName of shown) {
      chips.push({ kind: 'recipe', label: `Recipe: ${rName}` });
    }
    if (recipes.length > 3) {
      chips.push({
        kind: 'recipe',
        label: `+${recipes.length - 3} recipes`,
        title: recipes.join(', '),
      });
    }
  }
  if (refits.length > 0) {
    chips.push({
      kind: 'refit',
      label: `Refit: ${refits.slice(0, 3).join(', ')}${refits.length > 3 ? ` +${refits.length - 3}` : ''}`,
      title: refits.join(', '),
    });
  }

  const summaryParts = [];
  if (combatModifiers.length > 0) summaryParts.push(combatModifiers.join(' '));
  if (modifiers.length > 0) summaryParts.push(modifiers.join(' · '));
  if (unitNames.length > 0) summaryParts.push(`Unlocks ${unitNames.join(', ')}`);
  if (buildings.length > 0) {
    summaryParts.push(
      `Buildings: ${buildings.slice(0, 2).join(', ')}${buildings.length > 2 ? ` +${buildings.length - 2}` : ''}`,
    );
  }
  if (recipes.length > 0) {
    summaryParts.push(
      `Recipes: ${recipes.slice(0, 2).join(', ')}${recipes.length > 2 ? ` +${recipes.length - 2}` : ''}`,
    );
  }
  if (refits.length > 0 && unitNames.length === 0) {
    summaryParts.push(`Refits: ${refits.slice(0, 2).join(', ')}${refits.length > 2 ? ` +${refits.length - 2}` : ''}`);
  }
  const summary = summaryParts.length > 0 ? summaryParts.join(' · ') : tech.description || 'Research completed.';

  return {
    buildings,
    units: unitNames,
    recipes,
    refits,
    modifiers,
    combatModifiers,
    mainTier,
    chips,
    summary,
  };
}
