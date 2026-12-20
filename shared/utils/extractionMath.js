/**
 * Pure deterministic Stage 8 continuous extraction & pooled AoE deposit depletion math.
 *
 * Supports expanding radial harvesting footprints (`1 -> 5 -> 9 -> 13` tiles across T2..T5),
 * multi-output Timber Camp & Quarry splits, richness-weighted Mine splits, and climate modifiers.
 *
 * Isomorphic & environment-agnostic: never uses Node/DOM APIs or Math.random().
 */

import { BUILDINGS, getBuildingTierConfig } from '../config/buildings.js';
import { LIVESTOCK, ORCHARD_TREES } from '../config/farming.js';
import { EXTRACTION_BALANCE, PORT_BALANCE, TIMBER_FOREST_DISCOVERY_BALANCE } from '../config/gameBalance.js';
import { RESOURCES } from '../config/resources.js';
import { PORT_VESSEL_UNIT_IDS } from '../config/units.js';
import { REAL_MS_PER_INGAME_DAY } from '../config/worldConstants.js';
import { ORES } from '../config/worldGeology.js';
import { createPrng, hashCoords } from '../generators/prng.js';
import { TERRITORY_FOREST_THRESHOLD } from '../generators/territoryGenerator.js';
import {
  ANIMAL_PEN_SPECIES,
  STABLES_SPECIES,
  getAnimalHousingStatus,
} from './farmingAndBreedingMath.js';
import {
  calculateStorageCapacity,
  calculateStorageUsed,
  calculateTierLevelValue,
  getBestUnlockedTool,
} from './stoneAgeMath.js';
import {
  getExtractionAoeTileCount,
  getTileMaskCoords,
  getWatchtowerMaskTileCount,
} from './tileMasks.js';

/** Canonical ore resource ID produced by Mines for each geological ore layer. */
export function resolveMinedOreResourceId(oreId) {
  const oreVariant = `${oreId}_ore`;
  if (RESOURCES[oreVariant]) return oreVariant;
  if (RESOURCES[oreId]) return oreId;
  return oreId;
}

/**
 * Resolves all eligible Territory tile coordinates inside an extraction building's Tier AoE.
 *
 * @param {object} building - Active building instance.
 * @param {object} territory - Active Territory data grid.
 * @returns {Array<{ x: number, y: number, key: string, tile: object }>} Eligible AoE tile entries.
 */
export function getExtractionAoeTiles(building, territory) {
  if (!building || !territory?.tiles) return [];
  const def = BUILDINGS[building.buildingId];
  if (!def) return [];
  const size = territory.size ?? 25;
  const tier = building.tier ?? def.tier ?? 2;
  const aoeCount = def.aoeByTier?.[tier] ?? getExtractionAoeTileCount(tier);
  const coords = getTileMaskCoords(building.x, building.y, aoeCount, size);

  const entries = [];
  for (const { x, y } of coords) {
    const tile = territory.tiles[y * size + x];
    if (!tile || tile.isWater) continue;
    if (building.buildingId === 'timber_camp') {
      if ((tile.forestDensity ?? 0) < TERRITORY_FOREST_THRESHOLD) continue;
    } else if (!tile.buildable) {
      continue;
    }
    entries.push({ x, y, key: `${x},${y}`, tile });
  }
  return entries;
}

/**
 * Initializes sparse deposit counters for `tileDetails["x,y"]` for a single tile.
 *
 * @param {string} buildingId
 * @param {object} tile - Target Territory tile.
 * @param {object} [existingDetail={}] - Existing sparse tile details object.
 * @returns {object} Updated sparse tile detail copy.
 */
export function initializeTileDeposit(buildingId, tile, existingDetail = {}) {
  const def = BUILDINGS[buildingId];
  const next = { ...existingDetail };
  if (!def?.depositKey || !tile) return next;

  const caps = EXTRACTION_BALANCE.depositCaps;

  if (def.depositKey === 'ore') {
    if (!next.oreLeft) {
      const oreLeft = {};
      for (const [oreId, rawDensity] of Object.entries(tile?.ores ?? {})) {
        const density = Math.max(0, Math.min(1, Number(rawDensity) || 0));
        if (density > 0) {
          oreLeft[oreId] = Math.round((def.baseDepositAmount ?? caps.ore) * density);
        }
      }
      next.oreLeft = oreLeft;
    }
    if (next.stoneLeft === undefined) {
      next.stoneLeft = caps.stone;
    }
  } else if (def.depositKey === 'forest' && next.forestLeft === undefined) {
    next.forestLeft = Math.round((def.baseDepositAmount ?? caps.forest) * Math.max(0, tile?.forestDensity ?? 0));
  } else if (def.depositKey === 'clay' && next.clayLeft === undefined) {
    next.clayLeft = def.baseDepositAmount ?? caps.clay;
  } else if (def.depositKey === 'stone' && next.stoneLeft === undefined) {
    next.stoneLeft = def.baseDepositAmount ?? caps.stone;
  }

  return next;
}

/**
 * Initializes sparse deposit counters for every eligible tile inside a building's Tier AoE.
 *
 * @param {object} building
 * @param {object} territory
 * @param {Record<string, object>} [tileDetails={}]
 * @returns {Record<string, object>} Updated sparse tileDetails copy.
 */
export function initializeAreaTileDeposits(building, territory, tileDetails = {}) {
  const next = { ...tileDetails };
  const aoeTiles = getExtractionAoeTiles(building, territory);
  for (const entry of aoeTiles) {
    next[entry.key] = initializeTileDeposit(building.buildingId, entry.tile, next[entry.key] ?? {});
  }
  return next;
}

/**
 * Computes remaining vs initial extractable deposits (Wood, Stone, Clay, Ores) for any Territory
 * sub-tile from persistent sparse `tileDetails`, falling back to full unharvested base capacities.
 *
 * @param {object} tile - Territory sub-tile object.
 * @param {object} [tileDetail={}] - Sparse `tileDetails["x,y"]` entry.
 * @returns {object} Remaining deposit breakdown.
 */
export function getTileRemainingResources(tile, tileDetail = {}) {
  const caps = EXTRACTION_BALANCE.depositCaps;
  const forestDensity = Math.max(0, Math.min(1, Number(tile?.forestDensity) || 0));
  const hasForest = !tile?.isWater && forestDensity >= TERRITORY_FOREST_THRESHOLD;
  const woodMax = hasForest
    ? Math.round((BUILDINGS.timber_camp.baseDepositAmount ?? caps.forest) * forestDensity)
    : 0;
  const woodLeft = hasForest ? Math.max(0, tileDetail?.forestLeft ?? woodMax) : 0;

  const isBuildableLand = Boolean(tile?.buildable && !tile?.isWater);
  const stoneMax = isBuildableLand ? (BUILDINGS.quarry.baseDepositAmount ?? caps.stone) : 0;
  const stoneLeft = isBuildableLand ? Math.max(0, tileDetail?.stoneLeft ?? stoneMax) : 0;

  const clayMax = isBuildableLand ? (BUILDINGS.clay_pit.baseDepositAmount ?? caps.clay) : 0;
  const clayLeft = isBuildableLand ? Math.max(0, tileDetail?.clayLeft ?? clayMax) : 0;

  const oreMax = {};
  const oreLeft = {};
  let totalOreMax = 0;
  let totalOreLeft = 0;
  for (const [oreId, rawDensity] of Object.entries(tile?.ores ?? {})) {
    const density = Math.max(0, Math.min(1, Number(rawDensity) || 0));
    const initAmt = density > 0 ? Math.round((BUILDINGS.mine.baseDepositAmount ?? caps.ore) * density) : 0;
    const curAmt = Math.max(0, tileDetail?.oreLeft?.[oreId] ?? initAmt);
    oreMax[oreId] = initAmt;
    oreLeft[oreId] = curAmt;
    totalOreMax += initAmt;
    totalOreLeft += curAmt;
  }

  return {
    woodLeft,
    woodMax,
    stoneLeft,
    stoneMax,
    clayLeft,
    clayMax,
    oreLeft,
    oreMax,
    totalOreLeft,
    totalOreMax,
  };
}

function getProductionToolMultiplier(buildingId, unlockedTechs, activeMythicSteel = null) {
  const toolType =
    buildingId === 'timber_camp'
      ? 'axe'
      : buildingId === 'mine' || buildingId === 'quarry'
        ? 'pickaxe'
        : buildingId === 'clay_pit' || buildingId === 'well'
          ? 'shovel'
          : null;
  if (!toolType) return 1.0;
  return getBestUnlockedTool(unlockedTechs, toolType, activeMythicSteel)?.modifiers?.workSpeedMultiplier ?? 1.0;
}

/**
 * Computes combined Port vessel housing cap across all active Ports (counts all boats & ships).
 *
 * @param {Array<{ buildingId: string, tier?: number, level?: number, status?: string }>} [buildings=[]]
 * @returns {number}
 */
export function calculatePortVesselCap(buildings = []) {
  let total = 0;
  for (const bld of buildings ?? []) {
    if (bld.buildingId !== 'port' || (bld.status && bld.status !== 'active')) continue;
    const def = BUILDINGS.port;
    const tier = bld.tier ?? def.tier;
    const maxLv = getBuildingTierConfig('port', tier).maxLevel;
    total += calculateTierLevelValue(
      def.vesselCapTierBases ?? PORT_BALANCE.vesselCapByTier,
      tier,
      bld.level ?? 1,
      maxLv,
    );
  }
  return total;
}

/**
 * Counts owned + queued naval vessels (`fishing_boat`, `transport_ship`, `merchant_ship`)
 * against the village's combined Port vessel cap.
 *
 * @param {Record<string, number>} [units={}]
 * @param {Array<object>} [tasks=[]]
 * @returns {number}
 */
export function getActivePortVesselCount(units = {}, tasks = []) {
  let total = 0;
  for (const id of PORT_VESSEL_UNIT_IDS) {
    total += Math.max(0, Math.floor(units?.[id] ?? 0));
  }
  for (const t of tasks ?? []) {
    if (t?.kind === 'train_unit' && PORT_VESSEL_UNIT_IDS.includes(t.unitId)) {
      total += Math.max(1, Math.floor(t.quantity ?? 1));
    }
  }
  return total;
}

/**
 * Calculates live per-in-game-day production streams for a single active extraction building,
 * pooling deposits across all eligible tiles inside its Tier AoE (`1 -> 5 -> 9 -> 13` tiles).
 *
 * @param {object} params
 * @returns {Array<{ resourceId: string, ratePerDay: number, remaining: number | null, oreId?: string, depositKey?: string }>}
 */
export function getBuildingDailyProduction({
  building,
  tile,
  tileDetail = {},
  tileDetails = null,
  territory = null,
  unlockedTechs = [],
  activeMythicSteel = null,
  efficiencyPenalty = 0,
  climateModifiers = {},
  idleFishingBoats = 0,
}) {
  const def = building ? BUILDINGS[building.buildingId] : null;
  if (!def || (building.status && building.status !== 'active')) return [];
  if (!def.productionTierBases && def.id !== 'port') return [];

  const conditionMult = Math.max(0, Math.min(1, (building.condition ?? 100) / 100));
  if (conditionMult <= 0) return [];

  const tier = building.tier ?? def.tier;
  const maxLv = getBuildingTierConfig(def.id, tier).maxLevel;
  const level = Math.max(1, Math.min(building.level ?? 1, maxLv));
  const effMult = Math.max(0.2, 1 - efficiencyPenalty);

  if (def.id === 'port') {
    const boats = Math.max(0, Math.floor(Number(idleFishingBoats) || 0));
    if (boats <= 0) return [];
    const fishPerBoat = calculateTierLevelValue(
      def.fishPerBoatTierBases ?? PORT_BALANCE.fishPerBoatByTier,
      tier,
      level,
      maxLv,
    );
    return [
      {
        resourceId: 'fish',
        ratePerDay: Math.round(boats * fishPerBoat * effMult * conditionMult * 100) / 100,
        remaining: null,
      },
    ];
  }

  const basePerDay = calculateTierLevelValue(def.productionTierBases, tier, level, maxLv);
  const toolMult = getProductionToolMultiplier(def.id, unlockedTechs, activeMythicSteel);
  const effectiveDaily = basePerDay * toolMult * effMult * conditionMult;

  const getDetail = (x, y, t) => {
    const k = `${x},${y}`;
    const raw =
      tileDetails && tileDetails[k] !== undefined
        ? tileDetails[k]
        : x === building.x && y === building.y
          ? tileDetail
          : {};
    return initializeTileDeposit(def.id, t, raw);
  };

  const aoeEntries = territory
    ? getExtractionAoeTiles(building, territory)
    : tile
      ? [{ x: building.x, y: building.y, key: `${building.x},${building.y}`, tile }]
      : [];

  const toRemainingPct = (left, max) =>
    max > 0 ? Math.max(0, Math.min(100, Math.round((left / max) * 100))) : 0;

  if (def.id === 'mine') {
    const canMineDeep = tier >= 4;
    const orePool = new Map();
    const oreMaxById = new Map();
    let stoneRemaining = 0;
    let stoneMax = 0;
    for (const entry of aoeEntries) {
      const d = getDetail(entry.x, entry.y, entry.tile);
      const remStats = getTileRemainingResources(entry.tile, d);
      stoneRemaining += Math.max(0, d.stoneLeft ?? 0);
      stoneMax += remStats.stoneMax ?? 0;
      for (const [oreId, rawDensity] of Object.entries(entry.tile?.ores ?? {})) {
        if (!canMineDeep && ORES[oreId]?.layer === 'deep') continue;
        const density = Math.max(0, Math.min(1, Number(rawDensity) || 0));
        if (density < 0.05) continue;
        oreMaxById.set(oreId, (oreMaxById.get(oreId) ?? 0) + (remStats.oreMax[oreId] ?? 0));
        const rem = d.oreLeft?.[oreId] ?? 0;
        if (rem <= 0) continue;
        const cur = orePool.get(oreId) ?? { densitySum: 0, tileCount: 0, remaining: 0 };
        cur.densitySum += density;
        cur.tileCount += 1;
        cur.remaining += rem;
        orePool.set(oreId, cur);
      }
    }
    const streams = [];
    const climateMult = climateModifiers?.mineOutputMult ?? 1;
    if (orePool.size > 0) {
      const oreEntries = Array.from(orePool.entries()).map(([oreId, info]) => ({
        oreId,
        meanDensity: info.densitySum / Math.max(1, info.tileCount),
        remaining: info.remaining,
        remainingMax: oreMaxById.get(oreId) ?? info.remaining,
      }));
      const sumMeanDensities = oreEntries.reduce((s, e) => s + e.meanDensity, 0);
      if (sumMeanDensities > 0) {
        // Weight total mine output by combined vein richness (prevents 5%-vein full-speed exploit),
        // then split proportionally by density_i / sum(densities).
        const richnessMult = Math.min(1, sumMeanDensities);
        const totalRate = effectiveDaily * richnessMult * climateMult;
        for (const entry of oreEntries) {
          streams.push({
            oreId: entry.oreId,
            depositKey: 'ore',
            resourceId: resolveMinedOreResourceId(entry.oreId),
            ratePerDay: Math.round(totalRate * (entry.meanDensity / sumMeanDensities) * 100) / 100,
            remaining: entry.remaining,
            remainingMax: entry.remainingMax,
            remainingPct: toRemainingPct(entry.remaining, entry.remainingMax),
          });
        }
      }
    }
    if (stoneRemaining > 0 && (orePool.size > 0 || aoeEntries.length > 0)) {
      const stoneShare = EXTRACTION_BALANCE.mineSmallStonesShare ?? 0.25;
      streams.push({
        depositKey: 'stone',
        resourceId: 'small_stones',
        ratePerDay: Math.round(effectiveDaily * stoneShare * climateMult * 100) / 100,
        remaining: stoneRemaining,
        remainingMax: stoneMax,
        remainingPct: toRemainingPct(stoneRemaining, stoneMax),
      });
    }
    return streams;
  }

  if (def.id === 'timber_camp') {
    let totalRemaining = 0;
    let totalMax = 0;
    let activeDensitySum = 0;
    let activeTileCount = 0;
    for (const entry of aoeEntries) {
      const d = getDetail(entry.x, entry.y, entry.tile);
      const remStats = getTileRemainingResources(entry.tile, d);
      totalMax += remStats.woodMax ?? 0;
      const rem = d.forestLeft ?? 0;
      const dens = Math.max(0, Math.min(1, entry.tile?.forestDensity ?? 0));
      if (rem > 0 && dens > 0) {
        totalRemaining += rem;
        activeDensitySum += dens;
        activeTileCount += 1;
      }
    }
    if (totalRemaining <= 0 || activeTileCount === 0) return [];
    const meanDensity = activeDensitySum / activeTileCount;
    const climateMult = climateModifiers?.timberOutputMult ?? 1;
    const totalRate = effectiveDaily * meanDensity * climateMult;
    const ratioMap =
      tier >= 3
        ? EXTRACTION_BALANCE.timberOutputRatios[3]
        : EXTRACTION_BALANCE.timberOutputRatios[2];

    return Object.entries(ratioMap).map(([resourceId, share]) => ({
      resourceId,
      depositKey: 'forest',
      ratePerDay: Math.round(totalRate * share * 100) / 100,
      remaining: totalRemaining,
      remainingMax: totalMax,
      remainingPct: toRemainingPct(totalRemaining, totalMax),
    }));
  }

  if (def.id === 'quarry') {
    let totalRemaining = 0;
    let totalMax = 0;
    for (const entry of aoeEntries) {
      const d = getDetail(entry.x, entry.y, entry.tile);
      const remStats = getTileRemainingResources(entry.tile, d);
      totalMax += remStats.stoneMax ?? 0;
      totalRemaining += Math.max(0, d.stoneLeft ?? 0);
    }
    if (totalRemaining <= 0) return [];
    const ratioMap =
      tier >= 4
        ? EXTRACTION_BALANCE.quarryOutputRatios[4]
        : tier >= 3
          ? EXTRACTION_BALANCE.quarryOutputRatios[3]
          : EXTRACTION_BALANCE.quarryOutputRatios[2];

    return Object.entries(ratioMap).map(([resourceId, share]) => ({
      resourceId,
      depositKey: 'stone',
      ratePerDay: Math.round(effectiveDaily * share * 100) / 100,
      remaining: totalRemaining,
      remainingMax: totalMax,
      remainingPct: toRemainingPct(totalRemaining, totalMax),
    }));
  }

  if (def.id === 'clay_pit') {
    let totalRemaining = 0;
    let totalMax = 0;
    for (const entry of aoeEntries) {
      const d = getDetail(entry.x, entry.y, entry.tile);
      const remStats = getTileRemainingResources(entry.tile, d);
      totalMax += remStats.clayMax ?? 0;
      totalRemaining += Math.max(0, d.clayLeft ?? 0);
    }
    if (totalRemaining <= 0) return [];
    const climateMult = climateModifiers?.clayPitOutputMult ?? 1;
    return [
      {
        resourceId: 'clay',
        depositKey: 'clay',
        ratePerDay: Math.round(effectiveDaily * climateMult * 100) / 100,
        remaining: totalRemaining,
        remainingMax: totalMax,
        remainingPct: toRemainingPct(totalRemaining, totalMax),
      },
    ];
  }

  if (def.id === 'well') {
    // 90% parent Continent tile moisture + 10% local Territory sub-tile moisture
    const tileMoist = Math.max(0, Math.min(1, Number(tile?.moisture ?? 0.5)));
    const contMoist = Math.max(
      0,
      Math.min(1, Number(territory?.continentMoisture ?? tileMoist)),
    );
    const effectiveMoist = 0.9 * contMoist + 0.1 * tileMoist;
    const moistureMult = 0.5 + effectiveMoist;
    const climateMult = climateModifiers?.wellOutputMult ?? 1;
    return [
      {
        resourceId: 'water',
        ratePerDay: Math.round(effectiveDaily * moistureMult * climateMult * 100) / 100,
        remaining: null,
        remainingMax: null,
        remainingPct: null,
      },
    ];
  }

  return [];
}

/**
 * Deducts `amount` units across all non-depleted tiles in `aoeEntries` round-robin
 * so every tile inside the extraction AoE depletes until reaching 0.
 */
function deductPooledDeposit({ aoeEntries, tileDetails, depositKey, oreId, amount }) {
  let remToTake = Math.max(0, Math.floor(amount));
  if (remToTake <= 0) return;

  const getFieldValue = (detail) => {
    if (depositKey === 'ore') return detail.oreLeft?.[oreId] ?? 0;
    if (depositKey === 'forest') return detail.forestLeft ?? 0;
    if (depositKey === 'clay') return detail.clayLeft ?? 0;
    if (depositKey === 'stone') return detail.stoneLeft ?? 0;
    return 0;
  };

  const setFieldValue = (detail, nextVal) => {
    if (depositKey === 'ore') {
      detail.oreLeft = { ...(detail.oreLeft ?? {}), [oreId]: Math.max(0, nextVal) };
    } else if (depositKey === 'forest') {
      detail.forestLeft = Math.max(0, nextVal);
    } else if (depositKey === 'clay') {
      detail.clayLeft = Math.max(0, nextVal);
    } else if (depositKey === 'stone') {
      detail.stoneLeft = Math.max(0, nextVal);
    }
  };

  let guard = 0;
  while (remToTake > 0 && guard < 100) {
    guard += 1;
    const active = aoeEntries.filter((e) => getFieldValue(tileDetails[e.key]) > 0);
    if (active.length === 0) break;

    const perTile = Math.max(1, Math.floor(remToTake / active.length));
    let tookThisPass = 0;
    for (const entry of active) {
      if (remToTake <= 0) break;
      const detail = tileDetails[entry.key];
      const avail = getFieldValue(detail);
      const take = Math.min(avail, remToTake, perTile);
      if (take > 0) {
        setFieldValue(detail, avail - take);
        remToTake -= take;
        tookThisPass += take;
      }
    }
    if (tookThisPass === 0) break;
  }
}

/**
 * Advances continuous Tribal-Wars-style production across all active extraction buildings
 * using `deltaVirtualMs` and fractional carryovers. Stops automatically when village storage
 * or water capacity is full or when all deposits inside the building's AoE hit `0`.
 *
 * @param {object} params
 * @returns {{
 *   inventory: Record<string, number>,
 *   water: number,
 *   tileDetails: Record<string, object>,
 *   productionCarry: Record<string, number>,
 * }} Updated resources, tile deposits, and fractional carry map.
 */
export function advanceContinuousProduction({
  buildings = [],
  territory,
  tileDetails = {},
  inventory = {},
  water = 0,
  waterCapacity = 10,
  productionCarry = {},
  unlockedTechs = [],
  activeMythicSteel = null,
  efficiencyPenalty = 0,
  climateModifiers = {},
  deltaVirtualMs = 0,
  idleFishingBoats = 0,
}) {
  if (deltaVirtualMs <= 0) {
    return { inventory, water, tileDetails, productionCarry };
  }

  const deltaDays = deltaVirtualMs / REAL_MS_PER_INGAME_DAY;
  const nextInventory = { ...inventory };
  let nextWater = water;
  let nextTileDetails = { ...tileDetails };
  const nextCarry = { ...productionCarry };

  const maxStorage = calculateStorageCapacity(buildings).totalCapacity;
  let usedStorage = calculateStorageUsed(nextInventory);
  const size = territory?.size ?? 25;

  // Allocate idle Fishing Boats evenly across active Ports so boats are never double-counted.
  const activePorts = buildings.filter(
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

  for (const bld of buildings) {
    if (bld.status && bld.status !== 'active') continue;
    const def = BUILDINGS[bld.buildingId];
    if (!def?.productionTierBases && def?.id !== 'port') continue;

    nextTileDetails = initializeAreaTileDeposits(bld, territory, nextTileDetails);
    const tile = territory?.tiles?.[bld.y * size + bld.x];
    const aoeEntries = getExtractionAoeTiles(bld, territory);

    const streams = getBuildingDailyProduction({
      building: bld,
      tile,
      tileDetail: nextTileDetails[`${bld.x},${bld.y}`] ?? {},
      tileDetails: nextTileDetails,
      territory,
      unlockedTechs,
      activeMythicSteel,
      efficiencyPenalty,
      climateModifiers,
      idleFishingBoats: def.id === 'port' ? (portBoatShare.get(bld.instanceId) ?? 0) : 0,
    });

    // Track remaining pooled deposit across streams that share the same deposit (e.g. Timber Camp / Quarry).
    const sharedRemainingTaken = {};

    for (const stream of streams) {
      const carryKey = `${bld.instanceId}:${stream.resourceId}`;
      if (stream.resourceId === 'water') {
        if (nextWater >= waterCapacity) continue;
        const acc = (nextCarry[carryKey] ?? 0) + stream.ratePerDay * deltaDays;
        const whole = Math.min(waterCapacity - nextWater, Math.floor(acc + 1e-9));
        nextWater += whole;
        nextCarry[carryKey] = Math.round((acc - whole) * 10000) / 10000;
        continue;
      }

      const unitBulk = RESOURCES[stream.resourceId]?.sizeClass ?? 1;
      if (usedStorage + unitBulk > maxStorage) continue;

      const sharedKey = stream.depositKey
        ? stream.oreId
          ? `${stream.depositKey}:${stream.oreId}`
          : stream.depositKey
        : null;
      const alreadyTaken = sharedKey ? (sharedRemainingTaken[sharedKey] ?? 0) : 0;
      const maxBySpace = Math.floor((maxStorage - usedStorage) / unitBulk);
      const maxByDeposit =
        stream.remaining !== null ? Math.max(0, stream.remaining - alreadyTaken) : Infinity;
      const cap = Math.min(maxBySpace, maxByDeposit);
      if (cap <= 0) continue;

      const acc = (nextCarry[carryKey] ?? 0) + stream.ratePerDay * deltaDays;
      const whole = Math.min(cap, Math.floor(acc + 1e-9));

      if (whole > 0) {
        nextInventory[stream.resourceId] = (nextInventory[stream.resourceId] ?? 0) + whole;
        usedStorage += whole * unitBulk;

        if (sharedKey && stream.depositKey) {
          sharedRemainingTaken[sharedKey] = alreadyTaken + whole;
          deductPooledDeposit({
            aoeEntries,
            tileDetails: nextTileDetails,
            depositKey: stream.depositKey,
            oreId: stream.oreId,
            amount: whole,
          });
        }
      }

      nextCarry[carryKey] = Math.round((acc - whole) * 10000) / 10000;
    }
  }

  return {
    inventory: nextInventory,
    water: nextWater,
    tileDetails: nextTileDetails,
    productionCarry: nextCarry,
  };
}

/**
 * Resolves the radial AoE footprint and eligible target tiles for any extraction or defense
 * building (`timber_camp`, `mine`, `quarry`, `clay_pit`, `watchtower`) at `(x, y)`.
 *
 * @param {object} params
 * @param {string} params.buildingId
 * @param {number} [params.tier]
 * @param {number} params.x
 * @param {number} params.y
 * @param {object | null} params.territory
 * @returns {{ buildingId: string, tier: number, tileCount: number, coords: Array<{ x: number, y: number }>, eligibleKeys: Set<string> } | null}
 */
export function getBuildingAoePreview({ buildingId, tier, x, y, territory }) {
  const def = BUILDINGS[buildingId];
  if (!def?.aoeByTier || !territory?.tiles) return null;

  const size = territory.size ?? 25;
  const resolvedTier = Math.min(def.maxTier ?? 5, Math.max(def.tier ?? 1, Number(tier) || def.tier || 1));
  const tileCount =
    def.aoeByTier[resolvedTier] ??
    (buildingId === 'watchtower'
      ? getWatchtowerMaskTileCount(resolvedTier)
      : getExtractionAoeTileCount(resolvedTier));
  const coords = getTileMaskCoords(x, y, tileCount, size);
  const eligibleKeys = new Set();

  for (const pt of coords) {
    const tile = territory.tiles[pt.y * size + pt.x];
    if (!tile) continue;
    if (buildingId === 'watchtower') {
      eligibleKeys.add(`${pt.x},${pt.y}`);
    } else if (buildingId === 'farm') {
      if (!tile.isWater && tile.buildable && (pt.x !== x || pt.y !== y)) {
        eligibleKeys.add(`${pt.x},${pt.y}`);
      }
    } else if (!tile.isWater) {
      if (buildingId === 'timber_camp') {
        if ((tile.forestDensity ?? 0) >= TERRITORY_FOREST_THRESHOLD) {
          eligibleKeys.add(`${pt.x},${pt.y}`);
        }
      } else if (tile.buildable) {
        eligibleKeys.add(`${pt.x},${pt.y}`);
      }
    }
  }

  return { buildingId, tier: resolvedTier, tileCount, coords, eligibleKeys };
}

function pickWeightedEntry(entries, rng) {
  const totalWeight = entries.reduce((sum, e) => sum + Math.max(0, e.weight), 0);
  if (totalWeight <= 0) return entries[0]?.value ?? null;
  let cursor = rng() * totalWeight;
  for (const entry of entries) {
    const w = Math.max(0, entry.weight);
    if (cursor < w) return entry.value;
    cursor -= w;
  }
  return entries[entries.length - 1]?.value ?? null;
}

/**
 * Rolls deterministic daily passive forest discoveries across active Timber Camps with
 * non-depleted forest deposits in AoE (biome saplings, queen bees, live animals, or predator loot).
 * Predator encounters (`wolf` / `bear`) yield meat, pelts, and bones with zero worker casualties.
 *
 * @param {object} params
 * @returns {{
 *   inventoryLoot: Record<string, number>,
 *   capturedAnimals: Record<string, number>,
 *   events: string[],
 * }} Aggregated daily forest finds and activity logs.
 */
export function rollDailyTimberForestDiscoveries({
  buildings = [],
  territory = null,
  tileDetails = {},
  animals = {},
  unlockedTechs = [],
  seed = 'obelisk',
  dayIndex = 0,
}) {
  const inventoryLoot = {};
  const capturedAnimals = {};
  const events = [];
  if (!territory?.tiles) return { inventoryLoot, capturedAnimals, events };

  const runningAnimals = { ...(animals ?? {}) };
  const unlockedSet = new Set(unlockedTechs ?? []);
  const weights = TIMBER_FOREST_DISCOVERY_BALANCE.categoryWeights;
  const biome = territory.biome ?? null;

  const biomeSaplings = Object.values(ORCHARD_TREES)
    .filter((tree) => !biome || tree.biomes.includes(biome))
    .map((tree) => tree.saplingItemId);
  const saplingPool = biomeSaplings.length > 0 ? biomeSaplings : ['sapling'];

  for (const bld of buildings ?? []) {
    if (bld.buildingId !== 'timber_camp' || (bld.status && bld.status !== 'active')) continue;
    if ((bld.condition ?? 100) <= 0) continue;

    const aoeEntries = getExtractionAoeTiles(bld, territory);
    let totalForestLeft = 0;
    for (const entry of aoeEntries) {
      const detail = initializeTileDeposit('timber_camp', entry.tile, tileDetails[entry.key] ?? {});
      totalForestLeft += Math.max(0, detail.forestLeft ?? 0);
    }
    if (totalForestLeft <= 0) continue;

    const rng = createPrng(hashCoords(seed, bld.x * 131 + bld.y, dayIndex * 37 + 911));
    const tier = bld.tier ?? BUILDINGS.timber_camp.tier ?? 2;
    const chance = TIMBER_FOREST_DISCOVERY_BALANCE.dailyChanceByTier[tier] ?? 0.06;
    if (rng() >= chance) continue;

    const housing = getAnimalHousingStatus(runningAnimals, buildings);
    const eligibleSpecies = [];
    if (housing.stablesUsed < housing.stablesCap) eligibleSpecies.push(...STABLES_SPECIES);
    if (housing.penUsed < housing.penCap) eligibleSpecies.push(...ANIMAL_PEN_SPECIES);

    const categoryPool = [
      { value: 'sapling', weight: weights.sapling ?? 38 },
      { value: 'predator', weight: weights.predator ?? 27 },
    ];
    if (eligibleSpecies.length > 0) {
      categoryPool.push({ value: 'animal', weight: weights.animal ?? 23 });
    }
    if (unlockedSet.has('copper_age')) {
      categoryPool.push({ value: 'queen_bee', weight: weights.queen_bee ?? 12 });
    }

    const pickedCategory = pickWeightedEntry(categoryPool, rng);

    if (pickedCategory === 'sapling') {
      const saplingId = saplingPool[Math.floor(rng() * saplingPool.length)] ?? 'sapling';
      inventoryLoot[saplingId] = (inventoryLoot[saplingId] ?? 0) + 1;
      events.push(
        `Timber Camp (${bld.x}, ${bld.y}) found 1 ${RESOURCES[saplingId]?.name ?? saplingId}.`,
      );
    } else if (pickedCategory === 'queen_bee') {
      inventoryLoot.queen_bee = (inventoryLoot.queen_bee ?? 0) + 1;
      events.push(`Timber Camp (${bld.x}, ${bld.y}) captured 1 Queen Bee.`);
    } else if (pickedCategory === 'predator') {
      const pWeights = TIMBER_FOREST_DISCOVERY_BALANCE.predatorWeights;
      const predKind = pickWeightedEntry(
        [
          { value: 'wolf', weight: pWeights.wolf ?? 70 },
          { value: 'bear', weight: pWeights.bear ?? 30 },
        ],
        rng,
      );
      const loot = TIMBER_FOREST_DISCOVERY_BALANCE.predatorLoot[predKind] ?? {
        meat: 2,
        pelts: 1,
        bones: 1,
      };
      for (const [itemId, qty] of Object.entries(loot)) {
        if (qty > 0) inventoryLoot[itemId] = (inventoryLoot[itemId] ?? 0) + qty;
      }
      const label = predKind === 'bear' ? 'Bear' : 'Wolf';
      events.push(
        `Timber Camp (${bld.x}, ${bld.y}) drove off a ${label} (+${loot.meat} Meat, +${loot.pelts} Pelts, +${loot.bones} Bones).`,
      );
    } else if (pickedCategory === 'animal' && eligibleSpecies.length > 0) {
      const animalEntries = eligibleSpecies.map((id) => ({
        value: id,
        weight: LIVESTOCK[id]?.captureWeight ?? 20,
      }));
      const pickedSpecies = pickWeightedEntry(animalEntries, rng);
      if (pickedSpecies) {
        runningAnimals[pickedSpecies] = (runningAnimals[pickedSpecies] ?? 0) + 1;
        capturedAnimals[pickedSpecies] = (capturedAnimals[pickedSpecies] ?? 0) + 1;
        events.push(
          `Timber Camp (${bld.x}, ${bld.y}) trapped 1 wild ${LIVESTOCK[pickedSpecies]?.name ?? pickedSpecies}.`,
        );
      }
    }
  }

  return { inventoryLoot, capturedAnimals, events };
}
