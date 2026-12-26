import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AGES,
  AGE_TIERS,
  ANIMAL_PEN_SPECIES,
  BUILDINGS,
  BUILDING_DEGRADATION_GRACE_DAYS,
  COLONY_STARTER_COST,
  COLONY_STARTER_INVENTORY,
  COLONY_STARTER_POOLS,
  CROPS,
  FERTILIZER_TO_NUTRIENT,
  LIVESTOCK,
  MAX_VILLAGE_LOGS,
  MILL_ALLOWED_RECIPE_BUILDINGS,
  MYTHIC_STEEL_SPECS,
  OBELISK_DEPTHS,
  ORCHARD_TREES,
  PORT_VESSEL_UNIT_IDS,
  REAL_MS_PER_INGAME_DAY,
  REAL_MS_PER_INGAME_HOUR,
  RECIPES,
  RESOURCES,
  ROCK_TYPES,
  STABLES_SPECIES,
  STARTER_INVENTORY,
  STARTER_LAYOUT,
  STARTER_UNLOCKED_TECHS,
  STARTER_VILLAGE_POOLS,
  TEAM_ELIGIBLE_UNIT_IDS,
  TECHNOLOGIES,
  UNITS,
  addItemsToSplitStorage,
  advanceContinuousFarming,
  advanceContinuousProduction,
  advanceDailyBreedingJobs,
  advanceDailyBuildingDegradation,
  advanceDailyLivestock,
  advanceDailyRats,
  advanceMillAutoCrafting,
  advanceStarvationState,
  applyDailySpoilage,
  calculateAnimalPenCapacity,
  calculateBuildTimestamps,
  calculateBuildingRepairCost,
  calculateColonizationPlan,
  calculateConquerAbandonedPlan,
  calculateContinentExpeditionPlan,
  calculateFarmMaxAttachments,
  calculateFarmSeedCapacity,
  calculateLevelUpgradeCost,
  calculateLevelUpgradeTimeHours,
  calculateLocalBarterExchange,
  calculateLoyaltyRegen,
  calculateMarketTradePlan,
  calculateMarketTransportCap,
  calculateMaxPopulation,
  calculateObeliskExpeditionPlan,
  calculatePopUsed,
  calculatePortVesselCap,
  calculateRepairAllCost,
  calculateScaledActionHours,
  calculateSelectedRepairCost,
  calculateSendResourcesPlan,
  calculateSplitStorageUsage,
  calculateSpyMissionPlan,
  calculateStablesCapacity,
  calculateSupportPlan,
  calculateTeamActionTimestamps,
  calculateTotalStoredFood,
  calculateUnitActionTimestamps,
  calculateWallRepairCost,
  calculateWarAttackPlan,
  calculateWaterCapacity,
  canBuildOrUpgradeBuilding,
  canDemolishBuilding,
  canStartStablesBreeding,
  harvestCropPlot,
  harvestOrchardPlot,
  consumeStoredFoodFEFO,
  createBreedingJob,
  createEmptyCropPlot,
  createEmptyOrchardPlot,
  createInitialTerritoryFog,
  createPrng,
  createSandboxClimateEvent,
  deriveUnitGearFromTier,
  fertilizeCropPlot,
  getGearEffectiveTier,
  getAcademyBlueprintOptions,
  getActiveClimateEvents,
  getActivePortVesselCount,
  getActiveTransportUnitCount,
  getAmbientTemperatureCelsius,
  getAnimalHousingRemainingForSpecies,
  getAnimalHousingStatus,
  getBuildingCraftLines,
  getBuildingTierConfig,
  getBuildingTierUpgradeRule,
  getBuildingWorkersRequired,
  getCalendarState,
  getCapitalPromotionRule,
  getDefaultSlotDisplayInputs,
  getMainTierChangeRule,
  resolveRecipeInputs,
  getStarvationStageInfo,
  getTaskCancelInfo,
  getTerritoryClimateModifiers,
  getTotalStablesBreedingSlots,
  getUnitMythicRefitRules,
  getUnitRefitRule,
  getUnitTrainingCost,
  getWallBonuses,
  hashCoords,
  initializeAreaTileDeposits,
  initializeTileDeposit,
  isLiveAnimalResourceId,
  isSpyOnlySquad,
  isTechTriggerSatisfied,
  normalizeVillageLogs,
  plantCropPlot,
  plantOrchardPlot,
  resolveAcademyBlueprintUnlock,
  resolveActiveUnitGear,
  resolveContinentExpedition,
  resolveObeliskExpedition,
  resolveTeamActionYield,
  revealBox3x3,
  rollDailyTimberForestDiscoveries,
  rollQueenBeeCapture,
  rollWildAnimalCapture,
  slaughterLivestock,
  splitDaylightAndNightMs,
  trimUnitsBalanced,
  unlockContinentRingIfTerritoryComplete,
  unpackWaterBarrels,
  validateBuildingPlacement,
} from '@obelisk/shared';
import {
  advanceTransitForVillageJump,
  cancelContinentTransit,
  enqueueContinentTransit,
  loadContinentTransit,
  rescaleTransitForSpeedChange,
  syncContinentTransit,
} from '../utils/continentTransit.js';
import { resolveVillageStorageKey } from '../utils/continentVillages.js';

/** Supported local/dev speed multipliers (6x = baseline 1 in-game day per 4 real hours). */
export const SPEED_OPTIONS = Object.freeze([
  1, 2, 3, 4, 6, 8, 12, 24, 48, 60, 120, 240, 360, 720, 3600,
]);

/**
 * Checks whether an inventory map satisfies every cost quantity.
 *
 * @param {Record<string, number>} inventory - Available inventory counts.
 * @param {Record<string, number>} cost - Required resource counts.
 * @returns {boolean} True when every requirement is met.
 */
function hasEnoughResources(inventory, cost) {
  return Object.entries(cost ?? {}).every(([id, qty]) => (inventory[id] ?? 0) >= qty);
}

/** Resolves active regional/continental travel speed multiplier at dispatch time. */
function getDispatchTravelMult(prev, spawnTile) {
  const dayIndex = Math.floor((prev.virtualTimeMs ?? 0) / REAL_MS_PER_INGAME_DAY);
  return (
    getTerritoryClimateModifiers({
      seed: prev.seed,
      dayIndex,
      coords: spawnTile,
      continentSize: prev.continentSize,
      forcedEvents: prev.forcedClimateEvents ?? [],
    }).travelSpeedMult ?? 1
  );
}

/**
 * Assigns queued craft items to free parallel processing lanes (`1` T1–T3, `2` Iron T4, `3` Steel T5)
 * for all crafting buildings, maintaining one shared FIFO queue per building.
 *
 * @param {Array<object>} tasks - Current village task array.
 * @param {Array<object>} buildings - Village building instances.
 * @param {number} nowMs - Timestamp at which newly activated lanes start crafting.
 * @param {{ next: number }} seqBox - Mutable sequence counter `{ next }`.
 * @returns {Array<object>} Updated task array with active lanes refilled and queue ETAs projected.
 */
function refillMultiLineCraftSlots(tasks, buildings, nowMs, seqBox) {
  const updated = tasks.map((t) => ({ ...t }));
  const craftBuildings = (buildings ?? []).filter(
    (b) => (!b.status || b.status === 'active') && getBuildingCraftLines(b.buildingId, b.tier ?? 1) > 1,
  );

  for (const bld of craftBuildings) {
    const maxLines = getBuildingCraftLines(bld.buildingId, bld.tier ?? 1);
    const bId = bld.instanceId;

    // Migrate any legacy non-lane active craft task on a T4/T5 building into lane slots if needed.
    const activeLanes = updated.filter(
      (t) =>
        t.kind === 'craft' &&
        !t.resolvedCraft &&
        t.buildingInstanceId === bId &&
        t.craftState === 'active',
    );
    const usedLanes = new Set(activeLanes.map((t) => t.laneIndex ?? 0));

    while (usedLanes.size < maxLines) {
      const qIdx = updated.findIndex(
        (t) =>
          t.kind === 'craft' &&
          !t.resolvedCraft &&
          t.buildingInstanceId === bId &&
          t.craftState === 'queued' &&
          (t.quantity ?? 0) > 0,
      );
      if (qIdx < 0) break;

      let freeLane = 0;
      while (usedLanes.has(freeLane) && freeLane < maxLines) {
        freeLane += 1;
      }
      if (freeLane >= maxLines) break;
      usedLanes.add(freeLane);

      const qTask = updated[qIdx];
      const remQty = Math.max(1, Math.floor(qTask.quantity ?? 1));
      const recipe = RECIPES[qTask.recipeId];
      const unitC = qTask.unitCost ?? recipe?.inputs ?? scaleCostMap(qTask.cost, 1 / remQty);
      const unitW = qTask.unitWaterCost ?? recipe?.waterCostBowls ?? (qTask.waterSpent ?? 0) / remQty;
      const unitOut = qTask.unitOutputs ?? recipe?.outputs ?? scaleCostMap(qTask.outputs, 1 / remQty);
      const singleMs = Math.max(1, Math.round(qTask.singleDurationMs ?? 1000));

      const activeLaneTask = {
        id: `craft-${seqBox.next++}`,
        kind: 'craft',
        craftState: 'active',
        laneIndex: freeLane,
        buildingInstanceId: bId,
        recipeId: qTask.recipeId,
        quantity: 1,
        unitCost: { ...unitC },
        unitWaterCost: unitW,
        unitOutputs: { ...unitOut },
        cost: { ...unitC },
        waterSpent: Math.round(unitW),
        outputs: { ...unitOut },
        singleDurationMs: singleMs,
        startedAtMs: nowMs,
        currentItemStartedAtMs: nowMs,
        nextItemCompletedAtMs: nowMs + singleMs,
        completedAtMs: nowMs + singleMs,
        resolvedCraft: false,
      };

      const nextQty = remQty - 1;
      if (nextQty <= 0) {
        updated.splice(qIdx, 1);
      } else {
        updated[qIdx] = {
          ...qTask,
          quantity: nextQty,
          cost: scaleCostMap(unitC, nextQty),
          waterSpent: Math.max(0, Math.round(unitW * nextQty)),
          outputs: scaleCostMap(unitOut, nextQty),
        };
      }
      updated.push(activeLaneTask);
    }

    // Project estimated queue start/end timestamps onto waiting entries so UI/cancellation work cleanly.
    const laneEnds = updated
      .filter(
        (t) =>
          t.kind === 'craft' &&
          !t.resolvedCraft &&
          t.buildingInstanceId === bId &&
          t.craftState === 'active',
      )
      .map((t) => Math.max(nowMs + 1, t.nextItemCompletedAtMs ?? t.completedAtMs))
      .sort((a, b) => a - b);

    const simEnds =
      laneEnds.length > 0 ? [...laneEnds] : [nowMs + 1];

    for (let i = 0; i < updated.length; i += 1) {
      const t = updated[i];
      if (
        t.kind !== 'craft' ||
        t.resolvedCraft ||
        t.buildingInstanceId !== bId ||
        t.craftState !== 'queued'
      ) {
        continue;
      }
      const qCount = Math.max(1, Math.floor(t.quantity ?? 1));
      const sMs = Math.max(1, Math.round(t.singleDurationMs ?? 1000));
      let firstStart = Infinity;
      let lastEnd = nowMs + 1;
      for (let itemIdx = 0; itemIdx < qCount; itemIdx += 1) {
        simEnds.sort((a, b) => a - b);
        const start = Math.max(nowMs + 1, simEnds[0]);
        if (start < firstStart) firstStart = start;
        const end = start + sMs;
        simEnds[0] = end;
        if (end > lastEnd) lastEnd = end;
      }
      updated[i] = {
        ...t,
        startedAtMs: firstStart,
        currentItemStartedAtMs: firstStart,
        nextItemCompletedAtMs: firstStart + sMs,
        completedAtMs: lastEnd,
      };
    }
  }

  return updated;
}

const BUILDING_QUEUE_KINDS = new Set(['craft', 'train_unit', 'research', 'academy_blueprint']);

function scaleCostMap(costMap, multiplier) {
  if (!costMap || multiplier <= 0) return {};
  return Object.fromEntries(
    Object.entries(costMap)
      .map(([id, q]) => [id, q * multiplier])
      .filter(([, q]) => q > 0),
  );
}

function mergeCostMaps(base = {}, extra = {}) {
  const next = { ...base };
  for (const [id, q] of Object.entries(extra ?? {})) {
    if (q > 0) next[id] = (next[id] ?? 0) + q;
  }
  return next;
}

function getBuildingWorkQueueTail(tasks, buildingInstanceId, nowMs) {
  let lastTaskIndex = -1;
  let maxCompletedAtMs = nowMs;
  for (let i = 0; i < tasks.length; i += 1) {
    const t = tasks[i];
    if (!BUILDING_QUEUE_KINDS.has(t.kind) || (t.buildingInstanceId ?? null) !== (buildingInstanceId ?? null)) {
      continue;
    }
    if (t.resolvedCraft || t.resolvedTrain || t.resolvedResearch) continue;
    if ((t.completedAtMs ?? 0) >= maxCompletedAtMs) {
      maxCompletedAtMs = t.completedAtMs;
      lastTaskIndex = i;
    }
  }
  return {
    lastTaskIndex,
    lastTask: lastTaskIndex >= 0 ? tasks[lastTaskIndex] : null,
    queueTailMs: maxCompletedAtMs,
  };
}

/**
 * Deducts `cost` from `inventory` returning a new immutable inventory map.
 *
 * @param {Record<string, number>} inventory - Source inventory.
 * @param {Record<string, number>} cost - Quantities to subtract.
 * @returns {Record<string, number>} Updated inventory copy.
 */
function spendResources(inventory, cost) {
  const next = { ...inventory };
  for (const [id, qty] of Object.entries(cost ?? {})) {
    next[id] = Math.max(0, (next[id] ?? 0) - qty);
  }
  return next;
}

/**
 * Returns true if two flat resource maps contain identical positive keys and quantities.
 *
 * @param {Record<string, number> | null | undefined} a
 * @param {Record<string, number> | null | undefined} b
 * @returns {boolean}
 */
function areResourceMapsEqual(a, b) {
  const keysA = Object.keys(a ?? {}).filter((k) => (a[k] ?? 0) > 0);
  const keysB = Object.keys(b ?? {}).filter((k) => (b[k] ?? 0) > 0);
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k) => a[k] === b[k]);
}

/**
 * Reveals the 3x3 Territory border around (x, y) upon team/builder return and
 * unlocks the 3x3 Continent ring when Territory coverage reaches 100%.
 *
 * @param {object} params
 * @returns {{ territoryFog: Uint8Array, continentFog: Uint8Array }} Updated fog masks.
 */
function revealTerritoryBorderOnReturn({
  territoryFog,
  continentFog,
  territorySize,
  continentSize,
  x,
  y,
  spawnTile,
  newLogs,
}) {
  const fogStep = revealBox3x3(territoryFog, territorySize, x, y);
  let nextContinentFog = continentFog;
  if (fogStep.newlyRevealedCount > 0) {
    newLogs.push(`Explored +${fogStep.newlyRevealedCount} Territory tiles.`);
  }

  if (fogStep.isFullyExplored) {
    const ring = unlockContinentRingIfTerritoryComplete({
      continentFog,
      continentSize,
      villageX: spawnTile.x,
      villageY: spawnTile.y,
      territoryExploredCount: fogStep.totalExplored,
      territoryTotalTiles: territorySize * territorySize,
    });
    nextContinentFog = ring.fog;
    if (ring.newlyRevealedCount > 0) {
      newLogs.push('Territory 100% explored! Unlocked 3x3 Continent ring around your village.');
    }
  }

  return { territoryFog: fogStep.fog, continentFog: nextContinentFog };
}

const DEFAULT_UNIT_COUNTS = Object.freeze(
  Object.fromEntries(Object.keys(UNITS).map((id) => [id, 0])),
);

const DEFAULT_UNIT_TIERS = Object.freeze({
  spearman: 2,
  swordsman: 2,
  archer: 2,
  cavalry: 2,
  knight: 4,
});

function loadMarketOffers(marketStorageKey) {
  if (!marketStorageKey) return [];
  try {
    const raw = window.localStorage.getItem(marketStorageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveMarketOffers(marketStorageKey, offers) {
  if (!marketStorageKey) return;
  try {
    window.localStorage.setItem(marketStorageKey, JSON.stringify(offers));
  } catch {
    // Ignore storage quota or private mode issues.
  }
}

/**
 * Credits a delivered Market trade item either into `animals` (respecting Pen/Stables capacity)
 * or into `inventory` (respecting warehouse bulk capacity).
 *
 * @param {object} params
 * @returns {{ inventory: Record<string, number>, animals: Record<string, number>, dropped: boolean }}
 */
function creditMarketDeliveryAsset({ inventory, animals, buildings, itemId, qty }) {
  const cleanQty = Math.max(0, Math.floor(Number(qty) || 0));
  if (cleanQty <= 0) {
    return { inventory, animals, dropped: false };
  }
  if (isLiveAnimalResourceId(itemId)) {
    const baseAnimals = {
      horse: 0,
      donkey: 0,
      goat: 0,
      sheep: 0,
      chicken: 0,
      ...(animals ?? {}),
    };
    const freeSlots = getAnimalHousingRemainingForSpecies(itemId, baseAnimals, buildings);
    const accepted = Math.min(cleanQty, freeSlots);
    const nextAnimals =
      accepted > 0 ? { ...baseAnimals, [itemId]: (baseAnimals[itemId] ?? 0) + accepted } : baseAnimals;
    return {
      inventory,
      animals: nextAnimals,
      dropped: accepted < cleanQty,
    };
  }
  const added = addItemsToSplitStorage(inventory ?? {}, { [itemId]: cleanQty }, buildings ?? []);
  return {
    inventory: added.inventory,
    animals,
    dropped: added.dropped,
  };
}

function creditInactiveTerritoryInStorage({
  targetStorageKey,
  itemId,
  qty,
  escrowOfferIdToClear = null,
  logMessage,
}) {
  if (!targetStorageKey) return;
  try {
    const raw = window.localStorage.getItem(targetStorageKey);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== 'object') return;
    const nextEscrows = { ...(saved.marketEscrows ?? {}) };
    if (escrowOfferIdToClear) {
      delete nextEscrows[escrowOfferIdToClear];
    }
    const credited = creditMarketDeliveryAsset({
      inventory: saved.inventory ?? {},
      animals: saved.animals ?? { horse: 0, donkey: 0, goat: 0, sheep: 0, chicken: 0 },
      buildings: saved.buildings ?? [],
      itemId,
      qty,
    });
    const updated = {
      ...saved,
      inventory: credited.inventory,
      animals: credited.animals,
      marketEscrows: nextEscrows,
      logs: [logMessage, ...(saved.logs ?? [])].slice(0, MAX_VILLAGE_LOGS),
    };
    window.localStorage.setItem(targetStorageKey, JSON.stringify(updated));
  } catch {
    // Ignore corrupted target saves cleanly.
  }
}

/**
 * Aggregates busy unit counts across all active village tasks and locked Market offer escrows.
 *
 * @param {Array<object>} tasks - Active task list.
 * @param {Record<string, object>} [marketEscrows={}] - Open/in-transit Market offer Caravan holds.
 * @returns {Record<string, number>} Busy counts keyed by unitId.
 */
function calculateBusyUnits(tasks, marketEscrows = {}, deployedSupport = []) {
  const busy = { ...DEFAULT_UNIT_COUNTS };
  for (const task of tasks ?? []) {
    if (
      task.kind === 'build' ||
      task.kind === 'upgrade' ||
      task.kind === 'upgrade_main' ||
      task.kind === 'upgrade_tier' ||
      task.kind === 'upgrade_wall' ||
      task.kind === 'promote_capital'
    ) {
      busy.builder += task.buildersUsed ?? 1;
    } else if (task.kind === 'prospect') {
      busy.prospector += 1;
    } else if (
      task.kind === 'unit_action' ||
      task.kind === 'expedition' ||
      task.kind === 'support_return'
    ) {
      if (task.units) {
        for (const [id, q] of Object.entries(task.units)) {
          if (busy[id] !== undefined) busy[id] += q ?? 0;
        }
      } else if (busy[task.unitId] !== undefined) {
        busy[task.unitId] += 1;
      }
    }
  }
  for (const sup of deployedSupport ?? []) {
    for (const [id, q] of Object.entries(sup?.units ?? {})) {
      if (busy[id] !== undefined) busy[id] += q ?? 0;
    }
  }
  for (const escrow of Object.values(marketEscrows ?? {})) {
    if (escrow?.caravansNeeded > 0) {
      busy.caravan += escrow.caravansNeeded;
    }
  }
  return busy;
}

/**
 * Builds the initial Stone Age village state for a world spawn and seed.
 *
 * @param {object} params
 * @param {string} params.seed
 * @param {{ x: number, y: number }} params.spawnTile
 * @param {number} params.continentSize
 * @param {number} params.territorySize
 * @param {string[]} [params.globalUnlockedTechs]
 * @returns {object} Fresh serializable village state.
 */
export function createInitialVillageState({
  sessionKey,
  seed,
  spawnTile,
  continentSize,
  territorySize,
  ownerUsername = 'User',
  globalUnlockedTechs = null,
  globalUnlockedBlueprints = null,
  globalContinentFogIndices = null,
  startAsCopperColony = false,
}) {
  const center = Math.floor(territorySize / 2);
  const territoryFog = createInitialTerritoryFog(territorySize);
  const continentFog = new Uint8Array(continentSize * continentSize);
  continentFog[spawnTile.y * continentSize + spawnTile.x] = 1;
  if (Array.isArray(globalContinentFogIndices)) {
    for (const idx of globalContinentFogIndices) {
      if (Number.isInteger(idx) && idx >= 0 && idx < continentFog.length) {
        continentFog[idx] = 1;
      }
    }
  }
  const mergedTechs = [...new Set([...STARTER_UNLOCKED_TECHS, ...(globalUnlockedTechs ?? [])])];
  const mergedBlueprints = [...new Set([...(globalUnlockedBlueprints ?? [])])];
  const mainTier = startAsCopperColony ? COLONY_STARTER_POOLS.mainTier : STARTER_VILLAGE_POOLS.mainTier;
  const startInv = startAsCopperColony ? { ...COLONY_STARTER_INVENTORY } : { ...STARTER_INVENTORY };
  const startWater = startAsCopperColony ? COLONY_STARTER_POOLS.water : STARTER_VILLAGE_POOLS.water;
  const starterBuildings = STARTER_LAYOUT.map((entry, idx) => {
    const def = BUILDINGS[entry.buildingId];
    const bTier = Math.max(def?.tier ?? 1, mainTier);
    return {
      instanceId: `${entry.buildingId}-${idx}`,
      buildingId: entry.buildingId,
      x: center + entry.dx,
      y: center + entry.dy,
      tier: bTier,
      level: entry.buildingId === 'main' ? STARTER_VILLAGE_POOLS.mainLevel : 1,
      status: 'active',
      condition: 100,
      graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
      arrivesAtMs: null,
      completedAtMs: null,
    };
  });

  return {
    sessionKey,
    ownerUsername,
    seed,
    spawnKey: `${spawnTile.x},${spawnTile.y}`,
    continentSize,
    territorySize,
    speedFactor: 6,
    testMode: false,
    forcedClimateEvents: [],
    virtualTimeMs: 0,
    lastSurvivalDay: 0,
    nextSeq: STARTER_LAYOUT.length,
    inventory: startInv,
    foodCarry: 0,
    spoilageCarry: {},
    rats: 0,
    water: startWater,
    starvationDays: 0,
    efficiencyPenalty: 0,
    starvationPopLoss: 0,
    lowConditionDays: 0,
    loyalty: 100,
    incomingAttacks: [],
    battleReports: [],
    spyIntel: {},
    isAbandoned: false,
    isCapital: false,
    units: { ...DEFAULT_UNIT_COUNTS },
    unitTiers: { ...DEFAULT_UNIT_TIERS },
    unitGear: {},
    activeMythicSteel: null,
    unitMythicSteels: {},
    deployedSupport: [],
    stationedSupport: [],
    marketEscrows: {},
    animals: { horse: 0, donkey: 0, goat: 0, sheep: 0, chicken: 0 },
    breedingJobs: [],
    seedReserve: {},
    wall: { tier: 2, level: 0, status: 'none', condition: 100, graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS },
    tileDetails: {},
    productionCarry: {},
    autoCraftCarry: {},
    discoveredContinentTiles: {},
    unlockedTechs: mergedTechs,
    unlockedBlueprints: mergedBlueprints,
    craftedCounts: {},
    buildings: starterBuildings,
    tasks: [],
    territoryFog: Array.from(territoryFog),
    continentFog: Array.from(continentFog),
    logs: normalizeVillageLogs(
      [
        startAsCopperColony
          ? `Founded Copper Age Colony at (${spawnTile.x}, ${spawnTile.y}).`
          : `Founded Stone Age Settlement at (${center}, ${center}).`,
      ],
      0,
    ),
  };
}

/**
 * Advances due async tasks, lazy daily survival, tech triggers, and 3x3 fog reveals
 * up to `nextVirtualTimeMs` cleanly inside one pure state reducer step.
 *
 * @param {object} prev - Previous state snapshot.
 * @param {number} nextVirtualTimeMs - New virtual simulation clock timestamp.
 * @param {object} territory - Active Territory data grid.
 * @param {{ x: number, y: number }} spawnTile - Village coordinates on the Continent.
 * @returns {object} Resolved state snapshot.
 */
export function advanceVillageSimulation(
  prev,
  nextVirtualTimeMs,
  territory,
  spawnTile,
  continent = null,
  callbacks = {},
) {
  if (prev.isAbandoned) {
    return prev;
  }

  let inventory = { ...prev.inventory };
  let foodCarry = prev.foodCarry ?? 0;
  let spoilageCarry = { ...(prev.spoilageCarry ?? {}) };
  let water = prev.water;
  let units = { ...prev.units };
  let animals = { ...(prev.animals ?? { horse: 0, donkey: 0, goat: 0, sheep: 0, chicken: 0 }) };
  let breedingJobs = Array.isArray(prev.breedingJobs) ? prev.breedingJobs.map((j) => ({ ...j })) : [];
  let isCapital = Boolean(prev.isCapital);
  let wall = {
    tier: 2,
    level: 0,
    status: 'none',
    condition: 100,
    graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
    ...(prev.wall ?? {}),
  };
  let loyalty = calculateLoyaltyRegen({
    loyalty: prev.loyalty ?? 100,
    deltaVirtualMs: Math.max(0, nextVirtualTimeMs - (prev.virtualTimeMs ?? nextVirtualTimeMs)),
  });
  let lowConditionDays = Math.max(0, Math.floor(prev.lowConditionDays ?? 0));
  let incomingAttacks = Array.isArray(prev.incomingAttacks) ? [...prev.incomingAttacks] : [];
  const battleReports = Array.isArray(prev.battleReports) ? [...prev.battleReports] : [];
  const spyIntel = { ...(prev.spyIntel ?? {}) };
  let tileDetails = { ...(prev.tileDetails ?? {}) };
  let productionCarry = { ...(prev.productionCarry ?? {}) };
  let autoCraftCarry = { ...(prev.autoCraftCarry ?? {}) };
  const discoveredContinentTiles = { ...(prev.discoveredContinentTiles ?? {}) };
  let starvationDays = prev.starvationDays ?? 0;
  let efficiencyPenalty = prev.efficiencyPenalty ?? 0;
  let starvationPopLoss = prev.starvationPopLoss ?? 0;
  let isAbandoned = false;
  let craftedCounts = { ...prev.craftedCounts };
  const unlockedTechs = [...prev.unlockedTechs];
  const unlockedBlueprints = [...(prev.unlockedBlueprints ?? [])];
  let buildings = prev.buildings.map((b) => ({ ...b }));
  let deployedSupport = [...(prev.deployedSupport ?? [])];
  const stationedSupport = [...(prev.stationedSupport ?? [])];
  const activeMythicSteel = prev.activeMythicSteel ?? null;
  const unitMythicSteels = { ...(prev.unitMythicSteels ?? {}) };
  let territoryFog = new Uint8Array(prev.territoryFog);
  let continentFog = new Uint8Array(prev.continentFog);
  let nextSeq = prev.nextSeq;
  const newLogs = [];
  const currentCal = getCalendarState(nextVirtualTimeMs);
  const currentDayIndex = Math.floor(nextVirtualTimeMs / REAL_MS_PER_INGAME_DAY);
  const activeForcedClimateEvents = (prev.forcedClimateEvents ?? []).filter(
    (ev) => ev && currentDayIndex <= (ev.endDay ?? -1),
  );
  const currentClimate = getTerritoryClimateModifiers({
    seed: prev.seed,
    dayIndex: currentDayIndex,
    coords: spawnTile,
    continentSize: prev.continentSize,
    forcedEvents: activeForcedClimateEvents,
  });

  // 1. Resolve in-progress tasks chronologically.
  let nextTasks = [];
  const sortedTasks = [...prev.tasks].sort(
    (a, b) => (a.completedAtMs ?? a.returnsAtMs) - (b.completedAtMs ?? b.returnsAtMs),
  );

  for (const rawTask of sortedTasks) {
    const task = { ...rawTask };

    if (
      task.kind === 'craft' &&
      (task.craftState === 'active' || task.craftState === 'queued')
    ) {
      if (!task.resolvedCraft) {
        nextTasks.push(task);
      }
      continue;
    }

    if (task.kind === 'build' && !task.resolvedBuild && nextVirtualTimeMs >= task.completedAtMs) {
      task.resolvedBuild = true;
      buildings = buildings.map((b) =>
        b.instanceId === task.instanceId ? { ...b, status: 'active' } : b,
      );
      const coordKey = `${task.x},${task.y}`;
      const builtBld = buildings.find((b) => b.instanceId === task.instanceId) ?? {
        buildingId: task.buildingId,
        x: task.x,
        y: task.y,
        tier: task.targetTier ?? BUILDINGS[task.buildingId]?.tier ?? 1,
      };
      tileDetails = initializeAreaTileDeposits(builtBld, territory, tileDetails);
      const nextDetail = { ...(tileDetails[coordKey] ?? {}) };
      if ((task.buildingId === 'crop_field' || task.buildingId === 'greenhouse') && !nextDetail.cropPlot) {
        nextDetail.cropPlot = createEmptyCropPlot();
      } else if (task.buildingId === 'orchard' && !nextDetail.orchardPlot) {
        nextDetail.orchardPlot = createEmptyOrchardPlot();
      } else if (task.buildingId === 'apiary' && nextDetail.apiaryHives === undefined) {
        nextDetail.apiaryHives = 0;
      }
      tileDetails[coordKey] = nextDetail;
      newLogs.push(`Completed ${BUILDINGS[task.buildingId].name} at (${task.x}, ${task.y}).`);
    }

    if (task.kind === 'upgrade' && !task.resolvedUpgrade && nextVirtualTimeMs >= task.completedAtMs) {
      task.resolvedUpgrade = true;
      buildings = buildings.map((b) =>
        b.instanceId === task.instanceId
          ? {
              ...b,
              level: task.targetLevel,
              status: 'active',
              condition: 100,
              graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
            }
          : b,
      );
      newLogs.push(`Upgraded ${BUILDINGS[task.buildingId].name} to Lv ${task.targetLevel} (restored to 100%).`);
    }

    if (
      task.kind === 'upgrade_tier' &&
      !task.resolvedTierReset &&
      nextVirtualTimeMs >= task.completedAtMs
    ) {
      task.resolvedTierReset = true;
      buildings = buildings.map((b) =>
        b.instanceId === task.instanceId
          ? {
              ...b,
              tier: task.targetTier,
              level: 1,
              status: 'active',
              condition: 100,
              graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
            }
          : b,
      );
      const upgradedBld = buildings.find((b) => b.instanceId === task.instanceId);
      if (upgradedBld) {
        tileDetails = initializeAreaTileDeposits(upgradedBld, territory, tileDetails);
      }
      const evolvedName = getBuildingTierConfig(task.buildingId, task.targetTier).name;
      newLogs.push(
        `${evolvedName} reached Tier ${task.targetTier} (reset to Lv 1).`,
      );
    }

    if (
      (task.kind === 'build' || task.kind === 'upgrade' || task.kind === 'upgrade_tier') &&
      (task.resolvedBuild || task.resolvedUpgrade || task.resolvedTierReset) &&
      !task.resolvedReturn &&
      nextVirtualTimeMs >= (task.returnsAtMs ?? task.completedAtMs)
    ) {
      task.resolvedReturn = true;
      const revealed = revealTerritoryBorderOnReturn({
        territoryFog,
        continentFog,
        territorySize: prev.territorySize,
        continentSize: prev.continentSize,
        x: task.x,
        y: task.y,
        spawnTile,
        newLogs,
      });
      territoryFog = revealed.territoryFog;
      continentFog = revealed.continentFog;
    }

    if (
      task.kind === 'promote_capital' &&
      !task.resolvedCapital &&
      nextVirtualTimeMs >= task.completedAtMs
    ) {
      task.resolvedCapital = true;
      isCapital = true;
      newLogs.push('Settlement promoted to Imperial Capital (7×7 City Zone, +15% Village Speed)!');
    }

    if (
      task.kind === 'upgrade_wall' &&
      !task.resolvedWall &&
      nextVirtualTimeMs >= task.completedAtMs
    ) {
      task.resolvedWall = true;
      wall = {
        tier: task.targetTier,
        level: task.targetLevel,
        status: 'active',
        condition: 100,
        graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
      };
      const bonus = getWallBonuses(wall);
      newLogs.push(
        `City Wall reached Tier ${wall.tier} Lv ${wall.level} (${bonus.defensePercent}% defense).`,
      );
    }

    if (
      task.kind === 'upgrade_main' &&
      !task.resolvedTier &&
      nextVirtualTimeMs >= task.completedAtMs
    ) {
      task.resolvedTier = true;
      buildings = buildings.map((b) =>
        b.buildingId === 'main'
          ? {
              ...b,
              tier: task.targetTier,
              status: 'active',
              condition: 100,
              graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
            }
          : b,
      );
      const ageName = AGES[task.targetTier - 1] ?? `Tier ${task.targetTier}`;
      newLogs.push(`Main Village Hall reached Tier ${task.targetTier} (${ageName} Age)!`);
    }

    if (
      task.kind === 'research' &&
      !task.resolvedResearch &&
      nextVirtualTimeMs >= task.completedAtMs
    ) {
      task.resolvedResearch = true;
      if (!unlockedTechs.includes(task.techId)) {
        unlockedTechs.push(task.techId);
      }
      newLogs.push(`Researched ${TECHNOLOGIES[task.techId].name}!`);
    }

    if (
      task.kind === 'academy_blueprint' &&
      !task.resolvedBlueprint &&
      nextVirtualTimeMs >= task.completedAtMs
    ) {
      task.resolvedBlueprint = true;
      const rng = createPrng(hashCoords(prev.seed, nextSeq++, task.poolKey === 'obelisk' ? 2 : 1, 77));
      const unlockedId = resolveAcademyBlueprintUnlock({
        poolKey: task.poolKey,
        unlockedTechs,
        rng,
      });
      if (unlockedId && !unlockedTechs.includes(unlockedId)) {
        unlockedTechs.push(unlockedId);
        newLogs.push(
          `Academy decrypted blueprint and unlocked ${TECHNOLOGIES[unlockedId]?.name ?? unlockedId}!`,
        );
      } else {
        newLogs.push('Academy finished decryption (no new technology remained in pool).');
      }
    }

    if (
      task.kind === 'train_unit' &&
      !task.resolvedTrain &&
      nextVirtualTimeMs >= (task.nextItemCompletedAtMs ?? task.completedAtMs)
    ) {
      const singleMs =
        task.singleDurationMs ??
        Math.max(1, Math.round((task.completedAtMs - task.startedAtMs) / Math.max(1, task.quantity ?? 1)));
      let completedCount = 0;
      let remQty = Math.max(1, Math.floor(task.quantity ?? 1));
      const origQty = remQty;
      const unitC = task.unitCost ?? scaleCostMap(task.cost, 1 / origQty);
      const unitA = task.unitAnimalsCost ?? scaleCostMap(task.animalsSpent, 1 / origQty);

      while (remQty > 0 && nextVirtualTimeMs >= (task.nextItemCompletedAtMs ?? task.completedAtMs)) {
        const doneAt = task.nextItemCompletedAtMs ?? task.completedAtMs;
        units[task.unitId] = (units[task.unitId] ?? 0) + 1;
        completedCount += 1;
        remQty -= 1;
        task.quantity = remQty;
        if (remQty > 0) {
          task.currentItemStartedAtMs = doneAt;
          task.nextItemCompletedAtMs =
            remQty === 1 ? task.completedAtMs : Math.min(task.completedAtMs, doneAt + singleMs);
          task.cost = scaleCostMap(unitC, remQty);
          task.animalsSpent = scaleCostMap(unitA, remQty);
        } else {
          task.resolvedTrain = true;
        }
      }

      if (completedCount > 0) {
        newLogs.push(`Recruited ${completedCount} ${UNITS[task.unitId]?.name ?? task.unitId}!`);
      }
    }

    if (
      task.kind === 'craft' &&
      !task.resolvedCraft &&
      nextVirtualTimeMs >= (task.nextItemCompletedAtMs ?? task.completedAtMs)
    ) {
      const recipe = RECIPES[task.recipeId];
      const singleMs =
        task.singleDurationMs ??
        Math.max(1, Math.round((task.completedAtMs - task.startedAtMs) / Math.max(1, task.quantity ?? 1)));
      let remQty = Math.max(1, Math.floor(task.quantity ?? 1));
      const origQty = remQty;
      const unitOut = task.unitOutputs ?? recipe?.outputs ?? scaleCostMap(task.outputs, 1 / origQty);
      const unitC = task.unitCost ?? recipe?.inputs ?? scaleCostMap(task.cost, 1 / origQty);
      const unitW = task.unitWaterCost ?? recipe?.waterCostBowls ?? (task.waterSpent ?? 0) / origQty;
      let completedCount = 0;
      let anyDropped = false;

      while (remQty > 0 && nextVirtualTimeMs >= (task.nextItemCompletedAtMs ?? task.completedAtMs)) {
        const doneAt = task.nextItemCompletedAtMs ?? task.completedAtMs;
        const added = addItemsToSplitStorage(inventory, unitOut, buildings);
        inventory = added.inventory;
        if (added.dropped) anyDropped = true;

        for (const [outId, outQty] of Object.entries(unitOut)) {
          craftedCounts[outId] = (craftedCounts[outId] ?? 0) + outQty;
        }
        if (recipe?.unlocksTech && !unlockedTechs.includes(recipe.unlocksTech)) {
          if (isTechTriggerSatisfied(recipe.unlocksTech, { builtBuildings: buildings, craftedCounts })) {
            unlockedTechs.push(recipe.unlocksTech);
            newLogs.push(`Discovered ${TECHNOLOGIES[recipe.unlocksTech].name} trigger!`);
          }
        }

        completedCount += 1;
        remQty -= 1;
        task.quantity = remQty;
        if (remQty > 0) {
          task.currentItemStartedAtMs = doneAt;
          task.nextItemCompletedAtMs =
            remQty === 1 ? task.completedAtMs : Math.min(task.completedAtMs, doneAt + singleMs);
          task.cost = scaleCostMap(unitC, remQty);
          task.waterSpent = Math.max(0, Math.round(unitW * remQty));
          task.outputs = scaleCostMap(unitOut, remQty);
        } else {
          task.resolvedCraft = true;
        }
      }

      if (completedCount > 0 && recipe) {
        newLogs.push(
          `Crafted ${completedCount > 1 ? `${completedCount}x ` : ''}${recipe.name}${anyDropped ? ' (storage full)' : ''}.`,
        );
      }
    }

    if (
      task.kind === 'prospect' &&
      !task.resolvedWork &&
      nextVirtualTimeMs >= (task.completedAtMs ?? task.arrivesAtMs ?? task.returnsAtMs)
    ) {
      task.resolvedWork = true;
      const coordKey = `${task.x},${task.y}`;
      tileDetails[coordKey] = { ...(tileDetails[coordKey] ?? {}), prospected: true };
      newLogs.push(
        `Prospector surveyed (${task.x}, ${task.y}) and is returning home — right-click tile to view report.`,
      );
    }

    if (
      task.kind === 'prospect' &&
      !task.resolvedReturn &&
      nextVirtualTimeMs >= (task.returnsAtMs ?? task.completedAtMs)
    ) {
      task.resolvedReturn = true;
      const revealed = revealTerritoryBorderOnReturn({
        territoryFog,
        continentFog,
        territorySize: prev.territorySize,
        continentSize: prev.continentSize,
        x: task.x,
        y: task.y,
        spawnTile,
        newLogs,
      });
      territoryFog = revealed.territoryFog;
      continentFog = revealed.continentFog;
    }

    // Expedition calculation resolves at end of Traveling (travel-only missions) or end of Working (work missions).
    if (
      task.kind === 'expedition' &&
      !task.transitManaged &&
      !task.resolvedWork &&
      !task.resolvedArrive &&
      nextVirtualTimeMs >= (task.completedAtMs ?? task.arrivesAtMs ?? task.returnsAtMs)
    ) {
      task.resolvedArrive = true;
      task.resolvedWork = true;
      if (task.missionType === 'colonize') {
        callbacks?.onColonizeComplete?.({ x: task.toX, y: task.toY });
        newLogs.push(
          `Colonists founded a new Copper Age settlement at (${task.toX}, ${task.toY})!`,
        );
      } else if (task.missionType === 'conquer_abandoned') {
        if ((units.knight ?? 0) > 0) {
          units.knight = Math.max(0, (units.knight ?? 0) - 1);
        }
        if (task.units?.knight > 0) {
          const nextTaskUnits = { ...task.units, knight: Math.max(0, task.units.knight - 1) };
          if (nextTaskUnits.knight <= 0) delete nextTaskUnits.knight;
          task.units = nextTaskUnits;
        }
        if (!Object.values(task.units ?? {}).some((q) => q > 0)) {
          task.resolvedReturn = true;
          task.wipedOut = true;
        }
        callbacks?.onConquerComplete?.({ x: task.toX, y: task.toY });
        newLogs.push(
          `Knight defeated Bandits and reclaimed the Abandoned Village at (${task.toX}, ${task.toY})!`,
        );
      } else if (task.missionType === 'support') {
        task.resolvedReturn = true;
        const supId = task.supportId ?? task.id;
        deployedSupport = [
          ...deployedSupport,
          {
            id: supId,
            toX: task.toX,
            toY: task.toY,
            units: { ...(task.units ?? {}) },
            unitTiers: { ...(prev.unitTiers ?? DEFAULT_UNIT_TIERS) },
            unitGear: { ...(prev.unitGear ?? {}) },
            unitMythicSteels: { ...unitMythicSteels },
          },
        ];
        callbacks?.onSupportArrive?.({
          id: supId,
          fromX: spawnTile.x,
          fromY: spawnTile.y,
          toX: task.toX,
          toY: task.toY,
          units: task.units ?? {},
          unitTiers: prev.unitTiers ?? DEFAULT_UNIT_TIERS,
          unitGear: prev.unitGear ?? {},
          unitMythicSteels,
        });
        newLogs.push(`Support garrison arrived and stationed at (${task.toX}, ${task.toY}).`);
      } else if (task.missionType === 'send_resources') {
        callbacks?.onResourcesArrive?.({
          taskId: task.id,
          fromX: spawnTile.x,
          fromY: spawnTile.y,
          toX: task.toX,
          toY: task.toY,
          cargoResources: task.cargoResources ?? {},
        });
        const deliveredSummary = Object.entries(task.cargoResources ?? {})
          .map(([id, q]) => `${q} ${RESOURCES[id]?.name ?? id}`)
          .join(', ');
        newLogs.push(
          `Supply convoy delivered ${deliveredSummary || 'cargo'} to (${task.toX}, ${task.toY}) and is returning home.`,
        );
      } else if (task.missionType === 'spy_mission') {
        const res = callbacks?.onSpyMissionArrive?.({
          taskId: task.id,
          fromX: spawnTile.x,
          fromY: spawnTile.y,
          toX: task.toX,
          toY: task.toY,
          attackerUsername: prev.ownerUsername ?? 'User',
          attackingSpies: task.units?.spy ?? 0,
          nowMs: nextVirtualTimeMs,
        });
        if (res) {
          if ((res.attackerLost ?? 0) > 0) {
            units.spy = Math.max(0, (units.spy ?? 0) - res.attackerLost);
          }
          task.pendingReturnCasualties = {};
          task.units = res.survivingSpies > 0 ? { spy: res.survivingSpies } : {};
          if ((res.survivingSpies ?? 0) <= 0) {
            task.resolvedReturn = true;
            task.wipedOut = true;
          }
          task.resolvedSpyReport = res;
          if (res.success && res.intel) {
            spyIntel[`${task.toX},${task.toY}`] = res.intel;
          }
          battleReports.unshift({
            id: `rep-spy-${task.id}-${nextSeq++}`,
            kind: 'spy',
            createdAtMs: nextVirtualTimeMs,
            role: 'attacker',
            fromX: spawnTile.x,
            fromY: spawnTile.y,
            toX: task.toX,
            toY: task.toY,
            attackerUsername: prev.ownerUsername ?? 'User',
            defenderUsername: res.defenderUsername ?? 'Unknown',
            success: res.success,
            intelTier: res.intelTier,
            survivalRatio: res.survivalRatio,
            attackingSpies: res.attackingSpies,
            survivingSpies: res.survivingSpies,
            attackerLost: res.attackerLost,
            defenderLost: res.defenderLost,
            intel: res.intel,
          });
          newLogs.push(
            res.success
              ? `Spy mission on (${task.toX}, ${task.toY}) succeeded (Tier ${res.intelTier} intel, ${res.survivingSpies}/${res.attackingSpies} survived).`
              : `Spy mission on (${task.toX}, ${task.toY}) failed — all Spies intercepted!`,
          );
        }
      } else if (task.missionType === 'war_attack') {
        const res = callbacks?.onWarAttackArrive?.({
          taskId: task.id,
          fromX: spawnTile.x,
          fromY: spawnTile.y,
          toX: task.toX,
          toY: task.toY,
          attackerUsername: prev.ownerUsername ?? 'User',
          attackerUnits: task.units ?? {},
          attackerUnitTiers: prev.unitTiers ?? DEFAULT_UNIT_TIERS,
          attackerUnitGear: prev.unitGear ?? {},
          attackerUnitMythicSteels: unitMythicSteels,
          attackerUnlockedTechs: unlockedTechs,
          targetBuildingInstanceId: task.targetBuildingInstanceId ?? null,
          useKnightConquest: task.useKnightConquest !== false,
          seed: prev.seed,
          nowMs: nextVirtualTimeMs,
        });
        if (res) {
          for (const [uId, lost] of Object.entries(res.attackerLost ?? {})) {
            if (lost > 0) units[uId] = Math.max(0, (units[uId] ?? 0) - lost);
          }
          task.pendingReturnCasualties = {};
          task.units = { ...(res.attackerSurvivors ?? {}) };
          task.pendingLoot = res.lootStolen ?? {};
          if (res.attackerWipedOut || !Object.values(task.units).some((q) => q > 0)) {
            task.resolvedReturn = true;
            task.wipedOut = true;
          }
          if (res.conquered) {
            loyalty = Math.max(loyalty, 0);
          }
          if (res.spyOutcome?.success && res.spyOutcome?.intel) {
            spyIntel[`${task.toX},${task.toY}`] = res.spyOutcome.intel;
          }
          battleReports.unshift(
            res.attackerReport ?? {
              id: `rep-war-${task.id}-${nextSeq++}`,
              kind: 'battle',
              createdAtMs: nextVirtualTimeMs,
              role: 'attacker',
              direction: 'sent',
              fromX: spawnTile.x,
              fromY: spawnTile.y,
              toX: task.toX,
              toY: task.toY,
              attackerUsername: prev.ownerUsername ?? 'User',
              defenderUsername: res.defenderUsername ?? 'Unknown',
              ...res,
            },
          );
          newLogs.push(
            res.conquered
              ? `CONQUERED (${task.toX}, ${task.toY})! Victory with Knight loyalty capture.`
              : res.attackerWon
                ? `Victory raiding (${task.toX}, ${task.toY})${res.loyaltyDropped > 0 ? ` (Loyalty ${res.loyaltyBefore}→${res.loyaltyAfter})` : ''}.`
                : `Defeat attacking (${task.toX}, ${task.toY}) — force wiped out.`,
          );
        }
      } else if (task.missionType === 'obelisk' && continent) {
        const targetTile = continent.tiles[task.toY * continent.size + task.toX];
        const rng = createPrng(hashCoords(prev.seed, task.toX, task.toY, nextSeq++));
        const outcome = resolveObeliskExpedition({
          continentFog,
          continentSize: continent.size,
          targetTile,
          depthId: task.obeliskDepth ?? 'outer_ring',
          units: task.units,
          unitTiers: prev.unitTiers ?? DEFAULT_UNIT_TIERS,
          unitGear: prev.unitGear ?? {},
          unitMythicSteels,
          unlockedTechs,
          unlockedBlueprints,
          rng,
        });
        continentFog = outcome.continentFog;
        const depthLabel = OBELISK_DEPTHS[outcome.depthId]?.name ?? outcome.depthId;
        task.obeliskDepthLabel = depthLabel;
        if (outcome.wipedOut) {
          for (const [uId, q] of Object.entries(task.units ?? {})) {
            if (q > 0) units[uId] = Math.max(0, (units[uId] ?? 0) - q);
          }
          task.units = {};
          task.resolvedReturn = true;
          task.wipedOut = true;
          newLogs.push(
            `Obelisk ${depthLabel} WIPEOUT at (${task.toX}, ${task.toY}): Entire expedition lost to Ancient Guardians!`,
          );
        } else {
          for (const [uId, lost] of Object.entries(outcome.casualties ?? {})) {
            if (lost > 0) units[uId] = Math.max(0, (units[uId] ?? 0) - lost);
          }
          task.units = { ...(outcome.survivors ?? {}) };
          task.pendingLoot = outcome.itemsBroughtBack ?? {};
          task.pendingBlueprint = outcome.blueprintDropped ?? null;
          const lostSummary = Object.entries(outcome.casualties ?? {})
            .filter(([, q]) => q > 0)
            .map(([id, q]) => `${q} ${UNITS[id]?.name ?? id}`)
            .join(', ');
          newLogs.push(
            `Obelisk ${depthLabel} victory at (${task.toX}, ${task.toY})${lostSummary ? ` (lost ${lostSummary})` : ''} — returning home with spoils.`,
          );
        }
      } else if (continent) {
        const targetTile = continent.tiles[task.toY * continent.size + task.toX];
        const rockInfo = ROCK_TYPES.find((r) => r.id === targetTile?.rockType);
        const rng = createPrng(hashCoords(prev.seed, task.toX, task.toY, nextSeq++));
        const outcome = resolveContinentExpedition({
          continentFog,
          continentSize: continent.size,
          targetTile,
          targetRockOres: rockInfo?.ores ?? [],
          units: task.units,
          unitMythicSteels,
          unlockedTechs,
          unlockedBlueprints,
          rng,
        });
        continentFog = outcome.continentFog;
        discoveredContinentTiles[`${task.toX},${task.toY}`] = outcome.tileIntel;
        task.pendingLoot = outcome.itemsBroughtBack ?? {};
        task.pendingBlueprint = outcome.blueprintDropped ?? null;
        task.pendingAnimal = outcome.capturedAnimal ?? null;
        task.intelOnly = Boolean(outcome.intelOnly);

        if (outcome.newlyRevealedCount > 0) {
          newLogs.push(
            `Scouts charted +${outcome.newlyRevealedCount} Continent tiles around (${task.toX}, ${task.toY}).`,
          );
        } else {
          newLogs.push(
            `Expedition surveyed Continent (${task.toX}, ${task.toY}): ${outcome.tileIntel.rockType} (${outcome.tileIntel.availableOres.join(', ')}).`,
          );
        }
      }
    }

    if (
      task.kind === 'support_return' &&
      !task.resolvedReturn &&
      nextVirtualTimeMs >= (task.returnsAtMs ?? task.completedAtMs)
    ) {
      task.resolvedReturn = true;
      deployedSupport = deployedSupport.filter((s) => s.id !== task.supportId);
      newLogs.push(`Recalled support from (${task.toX}, ${task.toY}) returned home.`);
    }

    // Expedition return leg deposits carried loot, blueprints, and captured animals into village storage.
    if (
      task.kind === 'expedition' &&
      !task.transitManaged &&
      !task.resolvedReturn &&
      nextVirtualTimeMs >= (task.returnsAtMs ?? task.completedAtMs)
    ) {
      task.resolvedReturn = true;
      if (task.missionType === 'send_resources') {
        newLogs.push(`Supply transport returned home from (${task.toX}, ${task.toY}).`);
      } else if (task.missionType === 'spy_mission' || task.missionType === 'war_attack') {
        for (const [uId, lost] of Object.entries(task.pendingReturnCasualties ?? {})) {
          if (lost > 0) units[uId] = Math.max(0, (units[uId] ?? 0) - lost);
        }
        const loot = task.pendingLoot ?? {};
        if (Object.keys(loot).length > 0) {
          const added = addItemsToSplitStorage(inventory, loot, buildings);
          inventory = added.inventory;
          const lootText = Object.entries(added.added ?? {})
            .map(([id, q]) => `+${q} ${RESOURCES[id]?.name ?? id}`)
            .join(', ');
          newLogs.push(`Raiding force returned from (${task.toX}, ${task.toY}) with loot: ${lootText}.`);
        } else {
          newLogs.push(`${task.missionType === 'spy_mission' ? 'Spies' : 'Army'} returned from (${task.toX}, ${task.toY}).`);
        }
      } else if (task.missionType === 'obelisk') {
        const depthLabel = task.obeliskDepthLabel ?? OBELISK_DEPTHS[task.obeliskDepth ?? 'outer_ring']?.name ?? task.obeliskDepth;
        if (task.pendingBlueprint) {
          const bpItemId = task.pendingBlueprint;
          inventory = { ...inventory, [bpItemId]: (inventory[bpItemId] ?? 0) + 1 };
          newLogs.push(
            `Recovered 1 ${RESOURCES[bpItemId]?.name ?? bpItemId} inside The Obelisk (${depthLabel}) — decrypt at Academy!`,
          );
        }
        const loot = task.pendingLoot ?? {};
        if (Object.keys(loot).length > 0) {
          const added = addItemsToSplitStorage(inventory, loot, buildings);
          inventory = added.inventory;
          const lootText = Object.entries(loot)
            .map(([id, q]) => `+${q} ${RESOURCES[id]?.name ?? id}`)
            .join(', ');
          newLogs.push(`Obelisk ${depthLabel} expedition returned: ${lootText}.`);
        } else {
          newLogs.push(`Obelisk ${depthLabel} expedition returned.`);
        }
      } else if (task.missionType !== 'colonize' && task.missionType !== 'conquer_abandoned' && task.missionType !== 'support') {
        if (task.pendingBlueprint) {
          const bpItemId = task.pendingBlueprint;
          inventory = { ...inventory, [bpItemId]: (inventory[bpItemId] ?? 0) + 1 };
          newLogs.push(
            `Recovered 1 ${RESOURCES[bpItemId]?.name ?? bpItemId} inside Ruins at (${task.toX}, ${task.toY}) — decrypt at Academy!`,
          );
        }
        const loot = task.pendingLoot ?? {};
        if (!task.intelOnly && Object.keys(loot).length > 0) {
          const added = addItemsToSplitStorage(inventory, loot, buildings);
          inventory = added.inventory;
          const lootText = Object.entries(loot)
            .map(([id, q]) => `+${q} ${RESOURCES[id]?.name ?? id}`)
            .join(', ');
          newLogs.push(`Expedition (${task.toX}, ${task.toY}) hauled: ${lootText}.`);
        } else {
          newLogs.push(`Expedition returned from (${task.toX}, ${task.toY}).`);
        }
        if (task.pendingAnimal) {
          const housing = getAnimalHousingStatus(animals, buildings);
          const isMount = STABLES_SPECIES.includes(task.pendingAnimal);
          const hasSpace = isMount
            ? housing.stablesUsed < housing.stablesCap
            : housing.penUsed < housing.penCap;
          if (hasSpace) {
            animals = { ...animals, [task.pendingAnimal]: (animals[task.pendingAnimal] ?? 0) + 1 };
            newLogs.push(`Expedition captured 1 wild ${LIVESTOCK[task.pendingAnimal]?.name ?? task.pendingAnimal}!`);
          }
        }
      }
    }

    // Team actions resolve extraction/combat/deposit deductions at end of Working (`completedAtMs`),
    // while carrying loot home and freeing surviving units happens at end of Returning (`returnsAtMs`).
    if (
      task.kind === 'unit_action' &&
      !task.resolvedWork &&
      nextVirtualTimeMs >= (task.completedAtMs ?? task.returnsAtMs)
    ) {
      task.resolvedWork = true;
      const tile = territory.tiles[task.y * prev.territorySize + task.x];
      const rng = createPrng(hashCoords(prev.seed, task.x, task.y, nextSeq++));
      const coordKey = `${task.x},${task.y}`;
      const existingDetail = tileDetails[coordKey] ?? null;
      const outcome = resolveTeamActionYield({
        units: task.roleUnits ?? task.units ?? { [task.unitId]: 1 },
        action: task.action,
        tile,
        tileDetail: existingDetail,
        availableOres: territory.availableOres,
        unlockedTechs,
        activeMythicSteel,
        efficiencyPenalty,
        season: currentCal.season,
        biome: spawnTile?.biome ?? territory?.biome ?? 'grassland',
        climateYieldMult: currentClimate.gatherYieldMult ?? 1,
        rng,
      });

      const dep = outcome.depositDeductions;
      if (
        dep &&
        (dep.forest > 0 ||
          dep.stone > 0 ||
          dep.clay > 0 ||
          Object.keys(dep.ores ?? {}).length > 0)
      ) {
        let nextDetail = { ...(existingDetail ?? {}) };
        if (dep.forest > 0) {
          nextDetail = initializeTileDeposit('timber_camp', tile, nextDetail);
          nextDetail.forestLeft = Math.max(0, (nextDetail.forestLeft ?? 0) - dep.forest);
        }
        if (dep.stone > 0) {
          nextDetail = initializeTileDeposit('quarry', tile, nextDetail);
          nextDetail.stoneLeft = Math.max(0, (nextDetail.stoneLeft ?? 0) - dep.stone);
        }
        if (dep.clay > 0) {
          nextDetail = initializeTileDeposit('clay_pit', tile, nextDetail);
          nextDetail.clayLeft = Math.max(0, (nextDetail.clayLeft ?? 0) - dep.clay);
        }
        if (Object.keys(dep.ores ?? {}).length > 0) {
          nextDetail = initializeTileDeposit('mine', tile, nextDetail);
          const nextOreLeft = { ...(nextDetail.oreLeft ?? {}) };
          for (const [oId, qty] of Object.entries(dep.ores)) {
            if (qty > 0 && nextOreLeft[oId] !== undefined) {
              nextOreLeft[oId] = Math.max(0, nextOreLeft[oId] - qty);
            }
          }
          nextDetail.oreLeft = nextOreLeft;
        }
        tileDetails[coordKey] = nextDetail;
      }

      const nextTaskUnits = { ...(task.units ?? { [task.unitId]: 1 }) };
      const nextRoleUnits = task.roleUnits ? { ...task.roleUnits } : null;

      if (outcome.encounter?.predator) {
        const predName = outcome.encounter.predator === 'bear' ? 'Bear' : 'Wolf';
        if (outcome.encounter.killedPredator) {
          newLogs.push(`Hunters slew a wild ${predName} in forest (${task.x}, ${task.y})!`);
        } else {
          newLogs.push(`Ambushed by a wild ${predName} in forest (${task.x}, ${task.y})!`);
        }
        for (const [uId, lost] of Object.entries(outcome.encounter.casualties ?? {})) {
          if (lost > 0) {
            units[uId] = Math.max(0, (units[uId] ?? 0) - lost);
            if (nextTaskUnits[uId] !== undefined) {
              nextTaskUnits[uId] = Math.max(0, nextTaskUnits[uId] - lost);
              if (nextTaskUnits[uId] <= 0) delete nextTaskUnits[uId];
            }
            if (nextRoleUnits && nextRoleUnits[uId] !== undefined) {
              nextRoleUnits[uId] = Math.max(0, nextRoleUnits[uId] - lost);
              if (nextRoleUnits[uId] <= 0) delete nextRoleUnits[uId];
            }
            newLogs.push(`Lost ${lost} ${UNITS[uId]?.name ?? uId} to the ${predName}!`);
          }
        }
      }

      task.units = nextTaskUnits;
      if (nextRoleUnits) task.roleUnits = nextRoleUnits;

      const totalSurvivors = Object.values(nextTaskUnits).reduce((s, q) => s + Math.max(0, q), 0);
      if (totalSurvivors <= 0) {
        task.resolvedReturn = true;
        task.wipedOut = true;
        task.pendingYield = null;
        newLogs.push(`Team sent to (${task.x}, ${task.y}) was wiped out — nothing returned.`);
      } else {
        let capturedAnimal = null;
        let queenBeeCaptured = false;
        const hasHuntingUnit =
          (nextTaskUnits.hunter ?? 0) > 0 ||
          (nextTaskUnits.spearman ?? 0) > 0 ||
          (nextTaskUnits.swordsman ?? 0) > 0 ||
          (nextTaskUnits.archer ?? 0) > 0 ||
          (nextTaskUnits.cavalry ?? 0) > 0 ||
          (nextTaskUnits.knight ?? 0) > 0;
        if (hasHuntingUnit && (outcome.terrain === 'forest' || outcome.terrain === 'fields')) {
          const housing = getAnimalHousingStatus(animals, buildings);
          const eligibleSpecies = [];
          if (housing.stablesUsed < housing.stablesCap) eligibleSpecies.push(...STABLES_SPECIES);
          if (housing.penUsed < housing.penCap) eligibleSpecies.push(...ANIMAL_PEN_SPECIES);
          if (eligibleSpecies.length > 0) {
            const cap = rollWildAnimalCapture({ unlockedTechs, eligibleSpecies, rng });
            if (cap.captured && cap.animalId) capturedAnimal = cap.animalId;
          }
          if (outcome.terrain === 'forest') {
            queenBeeCaptured = Boolean(rollQueenBeeCapture({ unlockedTechs, rng }));
          }
        }
        task.pendingYield = {
          items: outcome.items ?? {},
          waterBowls: outcome.waterBowls ?? 0,
          capturedAnimal,
          queenBeeCaptured,
        };
      }
    }

    if (
      task.kind === 'unit_action' &&
      !task.resolvedReturn &&
      nextVirtualTimeMs >= (task.returnsAtMs ?? task.completedAtMs)
    ) {
      task.resolvedReturn = true;
      const pending = task.pendingYield ?? { items: {}, waterBowls: 0 };
      const committed = task.units ?? { [task.unitId]: 1 };
      const teamLabel = Object.entries(committed)
        .filter(([, q]) => q > 0)
        .map(([id, q]) => `${q} ${UNITS[id]?.name ?? id}`)
        .join(', ');

      const logParts = [];
      if (pending.waterBowls > 0) {
        const maxWater = calculateWaterCapacity(buildings, inventory);
        water = Math.min(maxWater, water + pending.waterBowls);
        logParts.push(`+${pending.waterBowls} water jars (${water}/${maxWater})`);
      }
      if (Object.keys(pending.items ?? {}).length > 0) {
        const added = addItemsToSplitStorage(inventory, pending.items, buildings);
        inventory = added.inventory;
        const summary = Object.entries(pending.items)
          .map(([id, q]) => `+${q} ${RESOURCES[id]?.name ?? id}`)
          .join(', ');
        logParts.push(`${summary}${added.dropped ? ' (storage capped)' : ''}`);
      }
      if (pending.capturedAnimal) {
        const housing = getAnimalHousingStatus(animals, buildings);
        const isMount = STABLES_SPECIES.includes(pending.capturedAnimal);
        const hasSpace = isMount
          ? housing.stablesUsed < housing.stablesCap
          : housing.penUsed < housing.penCap;
        if (hasSpace) {
          animals = {
            ...animals,
            [pending.capturedAnimal]: (animals[pending.capturedAnimal] ?? 0) + 1,
          };
          logParts.push(`captured 1 ${LIVESTOCK[pending.capturedAnimal]?.name ?? pending.capturedAnimal}`);
        }
      }
      if (pending.queenBeeCaptured) {
        inventory = addItemsToSplitStorage(inventory, { queen_bee: 1 }, buildings).inventory;
        logParts.push('captured 1 Queen Bee');
      }

      if (logParts.length === 0) {
        newLogs.push(`${teamLabel} returned from (${task.x}, ${task.y}) with nothing.`);
      } else {
        newLogs.push(`${teamLabel} returned from (${task.x}, ${task.y}): ${logParts.join(' · ')}.`);
      }

      const revealed = revealTerritoryBorderOnReturn({
        territoryFog,
        continentFog,
        territorySize: prev.territorySize,
        continentSize: prev.continentSize,
        x: task.x,
        y: task.y,
        spawnTile,
        newLogs,
      });
      territoryFog = revealed.territoryFog;
      continentFog = revealed.continentFog;
    }

    const finalDoneMs = task.returnsAtMs ?? task.completedAtMs;
    if (task.transitManaged) {
      // Cross-village transit tasks are owned and cleared exclusively by `syncContinentTransit`.
      nextTasks.push(task);
    } else if (
      nextVirtualTimeMs < finalDoneMs &&
      !task.wipedOut &&
      !task.resolvedReturn &&
      !task.resolvedTrain &&
      !task.resolvedCraft &&
      !task.resolvedResearch &&
      !task.resolvedBlueprint &&
      !task.resolvedCapital
    ) {
      nextTasks.push(task);
    }
  }

  // 1a. Resolve parallel multi-line craft lanes (Iron T4: 2 lines, Steel T5: 3 lines) chronologically.
  const seqBox = { next: nextSeq };
  nextTasks = refillMultiLineCraftSlots(nextTasks, buildings, nextVirtualTimeMs, seqBox);
  let craftLoopGuard = 0;
  while (craftLoopGuard < 2000) {
    craftLoopGuard += 1;
    let earliestIdx = -1;
    let earliestEndMs = Infinity;
    for (let i = 0; i < nextTasks.length; i += 1) {
      const t = nextTasks[i];
      if (t.kind === 'craft' && !t.resolvedCraft && t.craftState === 'active') {
        const endMs = t.nextItemCompletedAtMs ?? t.completedAtMs;
        if (endMs <= nextVirtualTimeMs && endMs < earliestEndMs) {
          earliestEndMs = endMs;
          earliestIdx = i;
        }
      }
    }
    if (earliestIdx < 0) break;

    const doneTask = nextTasks[earliestIdx];
    const recipe = RECIPES[doneTask.recipeId];
    const unitOut = doneTask.unitOutputs ?? recipe?.outputs ?? doneTask.outputs ?? {};
    const added = addItemsToSplitStorage(inventory, unitOut, buildings);
    inventory = added.inventory;

    for (const [outId, outQty] of Object.entries(unitOut)) {
      craftedCounts[outId] = (craftedCounts[outId] ?? 0) + outQty;
    }
    if (recipe?.unlocksTech && !unlockedTechs.includes(recipe.unlocksTech)) {
      if (
        isTechTriggerSatisfied(recipe.unlocksTech, {
          builtBuildings: buildings,
          craftedCounts,
          unlockedBlueprints,
        })
      ) {
        unlockedTechs.push(recipe.unlocksTech);
        newLogs.push(`Discovered ${TECHNOLOGIES[recipe.unlocksTech].name} trigger!`);
      }
    }
    if (recipe) {
      newLogs.push(`Crafted ${recipe.name}${added.dropped ? ' (storage full)' : ''}.`);
    }

    nextTasks = refillMultiLineCraftSlots(
      nextTasks.filter((_, idx) => idx !== earliestIdx),
      buildings,
      earliestEndMs,
      seqBox,
    );
  }
  nextSeq = seqBox.next;

  // 1b. Continuous Tribal-Wars-style production (Mine, Timber Camp, Quarry, Clay Pit, Well, Port Fishing Boats) & Mill Automation.
  const deltaVirtualMs = Math.max(0, nextVirtualTimeMs - prev.virtualTimeMs);
  if (deltaVirtualMs > 0) {
    const busyNow = calculateBusyUnits(nextTasks, prev.marketEscrows, deployedSupport);
    const idleFishingBoats = Math.max(0, (units.fishing_boat ?? 0) - (busyNow.fishing_boat ?? 0));
    const prod = advanceContinuousProduction({
      buildings,
      territory,
      tileDetails,
      inventory,
      water,
      waterCapacity: calculateWaterCapacity(buildings, inventory),
      productionCarry,
      unlockedTechs,
      activeMythicSteel,
      efficiencyPenalty,
      climateModifiers: currentClimate,
      isCapital,
      deltaVirtualMs,
      idleFishingBoats,
    });
    inventory = prod.inventory;
    water = prod.water;
    tileDetails = prod.tileDetails;
    productionCarry = prod.productionCarry;

    const worldTile = continent?.tiles?.[spawnTile.y * prev.continentSize + spawnTile.x];
    const baseTempNorm = worldTile?.temperature ?? spawnTile?.temperature ?? 0.5;
    const tempOffsetC = currentClimate.tempOffsetC ?? 0;
    const meanAmbientTempC =
      getAmbientTemperatureCelsius(baseTempNorm, { season: currentCal.season }) + tempOffsetC;
    const dayTempC =
      getAmbientTemperatureCelsius(baseTempNorm, {
        season: currentCal.season,
        isDaylight: true,
      }) + tempOffsetC;
    const nightTempC =
      getAmbientTemperatureCelsius(baseTempNorm, {
        season: currentCal.season,
        isDaylight: false,
      }) + tempOffsetC;
    const { daylightMs, nightMs } = splitDaylightAndNightMs(prev.virtualTimeMs, nextVirtualTimeMs);
    const farmProd = advanceContinuousFarming({
      buildings,
      territory,
      tileDetails,
      inventory,
      productionCarry,
      ambientTempC: meanAmbientTempC,
      dayTempC,
      nightTempC,
      daylightMs,
      nightMs,
      isDaylightNow: currentCal.isDaylight,
      moistureOffset: currentClimate.moistureOffset ?? 0,
      cropGrowthMult: currentClimate.cropGrowthMult ?? 1,
      dailyPotassiumBonus: currentClimate.dailyPotassiumBonus ?? 0,
      deltaVirtualMs,
    });
    inventory = farmProd.inventory;
    tileDetails = farmProd.tileDetails;
    productionCarry = farmProd.productionCarry;

    const millRes = advanceMillAutoCrafting({
      buildings,
      territory,
      inventory,
      water,
      unlockedTechs,
      activeMythicSteel,
      craftedCounts,
      autoCraftCarry,
      deltaVirtualMs,
      efficiencyPenalty,
      climateModifiers: currentClimate,
      isCapital,
    });
    inventory = millRes.inventory;
    water = millRes.water;
    craftedCounts = millRes.craftedCounts;
    autoCraftCarry = millRes.autoCraftCarry;

    for (const batch of millRes.craftedBatches) {
      const r = RECIPES[batch.recipeId];
      if (r?.unlocksTech && !unlockedTechs.includes(r.unlocksTech)) {
        if (isTechTriggerSatisfied(r.unlocksTech, { builtBuildings: buildings, craftedCounts, unlockedBlueprints })) {
          unlockedTechs.push(r.unlocksTech);
          newLogs.push(`Discovered ${TECHNOLOGIES[r.unlocksTech].name} trigger!`);
        }
      }
    }
  }

  // 2. Apply daily FEFO auto-feeding, water consumption, livestock, crop/orchard ticks, fractional spoilage (S1),
  //    and 5-stage starvation/recovery day by day so multi-day catchups resolve cleanly.
  const currentDay = Math.floor(nextVirtualTimeMs / REAL_MS_PER_INGAME_DAY);
  let lastSurvivalDay = prev.lastSurvivalDay;
  let rats = Math.max(0, Math.floor(prev.rats ?? 0));
  if (currentDay > lastSurvivalDay) {
    const elapsedDays = currentDay - lastSurvivalDay;

    for (let dayOffset = 0; dayOffset < elapsedDays; dayOffset += 1) {
      if (isAbandoned) break;

      const dayIndex = lastSurvivalDay + dayOffset + 1;
      const dayCal = getCalendarState(dayIndex * REAL_MS_PER_INGAME_DAY);
      const dayClimate = getTerritoryClimateModifiers({
        seed: prev.seed,
        dayIndex,
        coords: spawnTile,
        continentSize: prev.continentSize,
        forcedEvents: activeForcedClimateEvents,
      });

      // Auto-unpack Water Barrels in emergencies before livestock/villager water consumption runs dry
      const popUsedBeforeFeed = calculatePopUsed({ units, buildings, tasks: nextTasks });
      const activeLivestockCount = Object.values(animals ?? {}).reduce(
        (sum, q) => sum + Math.max(0, Math.floor(q ?? 0)),
        0,
      );
      const estDailyWaterNeed =
        Math.max(0, Math.round(popUsedBeforeFeed * (dayClimate.waterConsumptionMult ?? 1))) +
        activeLivestockCount;
      if (water < estDailyWaterNeed && (inventory.water_barrel ?? 0) > 0) {
        const deficit = estDailyWaterNeed - water;
        const barrelsNeeded = Math.max(1, Math.ceil(deficit / 100));
        const unpacked = unpackWaterBarrels({
          inventory,
          water,
          waterCapacity: calculateWaterCapacity(buildings, inventory),
          count: barrelsNeeded,
        });
        if (unpacked.unpackedCount > 0) {
          inventory = unpacked.inventory;
          water = unpacked.water;
          newLogs.push(
            `Auto-emptied ${unpacked.unpackedCount} Water Barrel(s) (+${unpacked.waterAdded} Water Jars) to prevent dehydration.`,
          );
        }
      }

      const breedTick = advanceDailyBreedingJobs({
        breedingJobs,
        animals,
        buildings,
        inventory,
        water,
        elapsedDays: 1,
      });
      breedingJobs = breedTick.breedingJobs;
      animals = breedTick.animals;
      inventory = breedTick.inventory;
      water = breedTick.water;
      for (const [mSpecies, mQty] of Object.entries(breedTick.matured ?? {})) {
        if (mQty > 0) {
          newLogs.push(
            `Stables nursery raised +${mQty} adult ${LIVESTOCK[mSpecies]?.name ?? mSpecies}!`,
          );
        }
      }

      const livestockTick = advanceDailyLivestock({ animals, inventory, water });
      inventory = livestockTick.inventory;
      water = livestockTick.water;
      if (Object.keys(livestockTick.produced).length > 0) {
        inventory = addItemsToSplitStorage(inventory, livestockTick.produced, buildings).inventory;
      }

      const timberDiscoveries = rollDailyTimberForestDiscoveries({
        buildings,
        territory,
        tileDetails,
        animals,
        unlockedTechs,
        seed: prev.seed,
        dayIndex,
      });
      if (Object.keys(timberDiscoveries.inventoryLoot).length > 0) {
        inventory = addItemsToSplitStorage(
          inventory,
          timberDiscoveries.inventoryLoot,
          buildings,
        ).inventory;
      }
      for (const [aId, aQty] of Object.entries(timberDiscoveries.capturedAnimals)) {
        if (aQty > 0) {
          animals = { ...animals, [aId]: (animals[aId] ?? 0) + aQty };
        }
      }
      for (const evtLog of timberDiscoveries.events) {
        newLogs.push(evtLog);
      }

      const buildingMaxPop = calculateMaxPopulation(buildings);
      const popUsed = calculatePopUsed({ units, buildings, tasks: nextTasks });

      let hasDeficit = false;
      let foodDeficit = 0;
      let waterDeficit = 0;

      if (popUsed > 0) {
        const feed = consumeStoredFoodFEFO({
          inventory,
          foodCarry,
          foodNeeded: popUsed,
          buildings,
        });
        inventory = feed.inventory;
        foodCarry = feed.foodCarry;
        foodDeficit = feed.foodDeficit;

        const waterNeeded = Math.max(0, Math.round(popUsed * (dayClimate.waterConsumptionMult ?? 1)));
        waterDeficit = Math.max(0, waterNeeded - water);
        water = Math.max(0, water - waterNeeded);
        hasDeficit = feed.isStarving || waterDeficit > 0;
      }

      // Strict daily order: Villager FEFO -> Rats growth/consumption -> Overnight Spoilage on remainder
      const ratStep = advanceDailyRats({
        rats,
        buildings,
        inventory,
        foodCarry,
      });
      rats = ratStep.rats;
      inventory = ratStep.inventory;
      foodCarry = ratStep.foodCarry;
      if (ratStep.foodConsumed > 0) {
        newLogs.push(
          `Rats (${rats}) consumed ${ratStep.foodConsumed} food overnight (avg condition ${Math.round(ratStep.avgCondition)}%).`,
        );
      }

      const spoilStep = applyDailySpoilage({
        inventory,
        spoilageCarry,
        elapsedDays: 1,
        buildings,
      });
      inventory = spoilStep.inventory;
      spoilageCarry = spoilStep.spoilageCarry;
      const spoiledEntries = Object.entries(spoilStep.spoiled);
      if (spoiledEntries.length > 0) {
        const spoiledText = spoiledEntries
          .map(([id, qty]) => `${qty} ${RESOURCES[id]?.name ?? id}`)
          .join(', ');
        newLogs.push(`Spoiled overnight: ${spoiledText}.`);
      }

      const wasAfflicted = efficiencyPenalty > 0 || starvationPopLoss > 0;
      const starvStep = advanceStarvationState({
        starvationDays,
        efficiencyPenalty,
        starvationPopLoss,
        isAbandoned,
        hasDeficit,
        buildingMaxPop,
        elapsedDays: 1,
      });
      starvationDays = starvStep.starvationDays;
      efficiencyPenalty = starvStep.efficiencyPenalty;
      starvationPopLoss = starvStep.starvationPopLoss;
      isAbandoned = starvStep.isAbandoned;

      if (hasDeficit) {
        const missing = `${foodDeficit > 0 ? 'Food' : ''}${foodDeficit > 0 && waterDeficit > 0 ? ' & ' : ''}${waterDeficit > 0 ? 'Water' : ''}`;
        newLogs.push(
          `${missing} shortage — ${starvStep.stage.label} (-${Math.round(efficiencyPenalty * 100)}% eff${starvationPopLoss > 0 ? `, -${starvationPopLoss} max pop` : ''}).`,
        );
      } else if (wasAfflicted) {
        newLogs.push(
          efficiencyPenalty === 0 && starvationPopLoss === 0
            ? 'Village fully fed and recovered to Healthy!'
            : `Village fed — recovering (${starvStep.stage.label}, -${Math.round(efficiencyPenalty * 100)}% eff).`,
        );
      }

      if (isAbandoned) {
        newLogs.push('Max population fell to 0 — your village has become abandoned!');
        break;
      }

      const curPopUsed = calculatePopUsed({ units, buildings });
      if (curPopUsed > starvStep.effectiveMaxPop) {
        const trimRes = trimUnitsBalanced(units, curPopUsed - starvStep.effectiveMaxPop);
        units = trimRes.units;
        if (trimRes.trimmedTotal > 0) {
          newLogs.push(`Lost ${trimRes.trimmedTotal} villager(s) due to famine population decline.`);
        }
      }

      const degradeStep = advanceDailyBuildingDegradation({
        buildings,
        wall,
        season: dayCal.season,
        isCapital,
        extraDecayPerDay: dayClimate.extraDecayPerDay ?? 0,
        elapsedDays: 1,
        lowConditionDays,
      });
      buildings = degradeStep.buildings;
      if (degradeStep.wall) wall = degradeStep.wall;
      lowConditionDays = degradeStep.lowConditionDays ?? 0;
      if (degradeStep.abandonedByDegradation && !isAbandoned) {
        isAbandoned = true;
        newLogs.push(
          `Average building condition stayed below 20% (${degradeStep.averageCondition}%) for 6 consecutive days — village abandoned!`,
        );
        break;
      }
    }

    lastSurvivalDay = currentDay;
  }

  const combinedLogs = newLogs.length > 0 ? [...newLogs.reverse(), ...prev.logs].slice(0, MAX_VILLAGE_LOGS) : prev.logs;

  return {
    ...prev,
    virtualTimeMs: isAbandoned ? nextVirtualTimeMs : nextVirtualTimeMs,
    lastSurvivalDay,
    nextSeq,
    inventory,
    foodCarry,
    spoilageCarry,
    rats,
    water,
    units,
    animals,
    breedingJobs,
    isCapital,
    wall,
    tileDetails,
    productionCarry,
    autoCraftCarry,
    discoveredContinentTiles,
    starvationDays,
    efficiencyPenalty,
    starvationPopLoss,
    isAbandoned,
    lowConditionDays,
    loyalty,
    incomingAttacks,
    battleReports: battleReports.slice(0, 60),
    spyIntel,
    unlockedTechs,
    unlockedBlueprints,
    craftedCounts,
    forcedClimateEvents: activeForcedClimateEvents,
    activeMythicSteel,
    unitMythicSteels,
    deployedSupport,
    stationedSupport,
    buildings,
    tasks: isAbandoned ? [] : nextTasks,
    territoryFog: Array.from(territoryFog),
    continentFog: Array.from(continentFog),
    logs: combinedLogs,
  };
}

/**
 * Loads initial state safely from `localStorage`, falling back when world params change.
 *
 * @param {string} storageKey - LocalStorage bucket key ('online' vs 'sandbox').
 * @param {object} worldParams - Current seed, spawnTile, and grid dimensions.
 * @returns {object} Validated village state.
 */
function loadSavedOrFreshState(storageKey, worldParams) {
  const spawnKey = `${worldParams.spawnTile.x},${worldParams.spawnTile.y}`;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        parsed.seed === worldParams.seed &&
        parsed.spawnKey === spawnKey &&
        parsed.continentSize === worldParams.continentSize &&
        parsed.territorySize === worldParams.territorySize &&
        Array.isArray(parsed.territoryFog) &&
        parsed.territoryFog.length === worldParams.territorySize * worldParams.territorySize
      ) {
        const expectedFogLen = worldParams.continentSize * worldParams.continentSize;
        const mergedContinentFog =
          Array.isArray(parsed.continentFog) && parsed.continentFog.length === expectedFogLen
            ? [...parsed.continentFog]
            : Array.from(new Uint8Array(expectedFogLen));
        mergedContinentFog[worldParams.spawnTile.y * worldParams.continentSize + worldParams.spawnTile.x] = 1;
        if (Array.isArray(worldParams.globalContinentFogIndices)) {
          for (const idx of worldParams.globalContinentFogIndices) {
            if (Number.isInteger(idx) && idx >= 0 && idx < expectedFogLen) {
              mergedContinentFog[idx] = 1;
            }
          }
        }
        return {
          ...parsed,
          continentFog: mergedContinentFog,
          ownerUsername: parsed.ownerUsername ?? worldParams.ownerUsername ?? 'User',
          foodCarry: parsed.foodCarry ?? 0,
          spoilageCarry: parsed.spoilageCarry ?? {},
          rats: Math.max(0, Math.floor(parsed.rats ?? 0)),
          testMode: Boolean(parsed.testMode),
          forcedClimateEvents: Array.isArray(parsed.forcedClimateEvents)
            ? parsed.forcedClimateEvents
            : [],
          starvationDays: parsed.starvationDays ?? 0,
          efficiencyPenalty: parsed.efficiencyPenalty ?? 0,
          starvationPopLoss: parsed.starvationPopLoss ?? 0,
          isAbandoned: Boolean(parsed.isAbandoned),
          isCapital: Boolean(parsed.isCapital),
          units: {
            ...DEFAULT_UNIT_COUNTS,
            ...(parsed.units ?? {}),
          },
          unitTiers: {
            ...DEFAULT_UNIT_TIERS,
            ...(parsed.unitTiers ?? {}),
          },
          unitGear: (() => {
            const mergedUnits = { ...DEFAULT_UNIT_COUNTS, ...(parsed.units ?? {}) };
            const mergedTiers = { ...DEFAULT_UNIT_TIERS, ...(parsed.unitTiers ?? {}) };
            const loadedGear = parsed.unitGear && typeof parsed.unitGear === 'object' ? { ...parsed.unitGear } : {};
            for (const [uid, uDef] of Object.entries(UNITS)) {
              if (!uDef.gearSlots) continue;
              if ((mergedUnits[uid] ?? 0) > 0 && !loadedGear[uid]) {
                loadedGear[uid] = deriveUnitGearFromTier(uid, mergedTiers[uid] ?? uDef.tier);
              }
            }
            return loadedGear;
          })(),
          activeMythicSteel: parsed.activeMythicSteel ?? null,
          unitMythicSteels: parsed.unitMythicSteels ?? {},
          deployedSupport: Array.isArray(parsed.deployedSupport) ? parsed.deployedSupport : [],
          stationedSupport: Array.isArray(parsed.stationedSupport) ? parsed.stationedSupport : [],
          marketEscrows: parsed.marketEscrows ?? {},
          unlockedTechs: [
            ...new Set([
              ...STARTER_UNLOCKED_TECHS,
              ...(parsed.unlockedTechs ?? []),
              ...(worldParams.globalUnlockedTechs ?? []),
            ]),
          ],
          unlockedBlueprints: [
            ...new Set([
              ...(parsed.unlockedBlueprints ?? []),
              ...(worldParams.globalUnlockedBlueprints ?? []),
            ]),
          ],
          animals: {
            horse: 0,
            donkey: 0,
            goat: 0,
            sheep: 0,
            chicken: 0,
            ...(parsed.animals ?? {}),
          },
          breedingJobs: Array.isArray(parsed.breedingJobs) ? parsed.breedingJobs : [],
          seedReserve: {
            ...(parsed.seedReserve ?? {}),
            ...(parsed.seedReserve?.seeds
              ? { roots: (parsed.seedReserve?.roots ?? 0) + parsed.seedReserve.seeds }
              : {}),
          },
          wall: {
            tier: 2,
            level: 0,
            status: 'none',
            condition: 100,
            graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
            ...(parsed.wall ?? {}),
          },
          lowConditionDays: Math.max(0, Math.floor(parsed.lowConditionDays ?? 0)),
          loyalty: Number.isFinite(parsed.loyalty) ? parsed.loyalty : 100,
          incomingAttacks: Array.isArray(parsed.incomingAttacks) ? parsed.incomingAttacks : [],
          battleReports: Array.isArray(parsed.battleReports) ? parsed.battleReports : [],
          spyIntel: parsed.spyIntel && typeof parsed.spyIntel === 'object' ? parsed.spyIntel : {},
          logs: normalizeVillageLogs(parsed.logs, parsed.virtualTimeMs ?? 0),
          tileDetails: parsed.tileDetails ?? {},
          productionCarry: parsed.productionCarry ?? {},
          autoCraftCarry: parsed.autoCraftCarry ?? {},
          discoveredContinentTiles: parsed.discoveredContinentTiles ?? {},
          buildings: (parsed.buildings ?? []).map((b) => {
            const legacyMap = {
              drying_rack: { buildingId: 'firepit', tier: 2 },
              smokehouse: { buildingId: 'firepit', tier: 3 },
              forge: { buildingId: 'smithy', tier: 3 },
              bloomery: { buildingId: 'kiln', tier: 3 },
            };
            const mapped = legacyMap[b.buildingId];
            const buildingId = mapped?.buildingId ?? b.buildingId;
            return {
              condition: 100,
              graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
              ...b,
              buildingId,
              tier: b.tier ?? mapped?.tier ?? BUILDINGS[buildingId]?.tier ?? 1,
            };
          }),
          sessionKey: worldParams.sessionKey,
        };
      }
    }
  } catch {
    // Ignore corrupted storage entries and initialize fresh village state cleanly.
  }
  return createInitialVillageState(worldParams);
}

/**
 * React state hook managing Stone Age village simulation, timers, buildings,
 * unit dispatches, tech triggers, 3x3 fog expansion, and localStorage persistence.
 *
 * @param {object} params
 * @param {string} params.storageKey - Distinct storage bucket key ('online' vs 'sandbox').
 * @param {string} params.seed - World seed.
 * @param {{ x: number, y: number }} params.spawnTile - Starter Continent coordinates.
 * @param {number} params.continentSize - Continent grid dimension.
 * @param {object} params.territory - Generated home Territory object.
 * @param {number | null} [params.fixedSpeedFactor=null] - Locks simulation speed (e.g., 6 in Offline mode).
 * @returns {object} Village state, computed HUD metrics, and action dispatchers.
 */
export function useStoneAgeVillage({
  mode = null,
  storageKey,
  seed,
  spawnTile,
  continentSize,
  territory,
  continent = null,
  fixedSpeedFactor = null,
  marketStorageKey = null,
  techStorageKey = null,
  username = 'User',
  isSandbox = false,
  globalUnlockedTechs = null,
  hasExistingCapital = false,
  onColonizeComplete = null,
  onConquerComplete = null,
  onSupportArrive = null,
  onResourcesArrive = null,
  onRecallSupportFromTarget = null,
  onSendBackSupportToOrigin = null,
  onRegisterIncomingAttack = null,
  onClearIncomingAttack = null,
  onSpyMissionArrive = null,
  onWarAttackArrive = null,
}) {
  const effectiveTechBaseKey = techStorageKey || marketStorageKey;
  const globalTechStorageKey = useMemo(
    () => (effectiveTechBaseKey ? `${effectiveTechBaseKey}:techs` : null),
    [effectiveTechBaseKey],
  );
  const globalBlueprintStorageKey = useMemo(
    () => (effectiveTechBaseKey ? `${effectiveTechBaseKey}:blueprints` : null),
    [effectiveTechBaseKey],
  );
  const globalContinentFogStorageKey = useMemo(
    () => (effectiveTechBaseKey ? `${effectiveTechBaseKey}:continentFog` : null),
    [effectiveTechBaseKey],
  );
  const readGlobalContinentFogIndices = useCallback(() => {
    const base = new Set();
    if (globalContinentFogStorageKey) {
      try {
        const raw = window.localStorage.getItem(globalContinentFogStorageKey);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          for (const idx of parsed) {
            if (Number.isInteger(idx) && idx >= 0) base.add(idx);
          }
        }
      } catch {
        // Ignore storage read errors cleanly.
      }
    }
    return [...base];
  }, [globalContinentFogStorageKey]);
  const readGlobalTechs = useCallback(() => {
    const base = new Set([...STARTER_UNLOCKED_TECHS, ...(globalUnlockedTechs ?? [])]);
    if (globalTechStorageKey) {
      try {
        const raw = window.localStorage.getItem(globalTechStorageKey);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) parsed.forEach((t) => base.add(t));
      } catch {
        // Ignore storage read errors cleanly.
      }
    }
    return [...base];
  }, [globalUnlockedTechs, globalTechStorageKey]);
  const readGlobalBlueprints = useCallback(() => {
    const base = new Set();
    if (globalBlueprintStorageKey) {
      try {
        const raw = window.localStorage.getItem(globalBlueprintStorageKey);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) parsed.forEach((b) => base.add(b));
      } catch {
        // Ignore storage read errors cleanly.
      }
    }
    return [...base];
  }, [globalBlueprintStorageKey]);

  const sessionKey = `${storageKey}|${seed}|${spawnTile.x},${spawnTile.y}|${continentSize}|${territory.size}`;
  const worldParams = useMemo(
    () => ({
      sessionKey,
      seed,
      spawnTile,
      continentSize,
      territorySize: territory.size,
      ownerUsername: username,
      globalUnlockedTechs: readGlobalTechs(),
      globalUnlockedBlueprints: readGlobalBlueprints(),
      globalContinentFogIndices: readGlobalContinentFogIndices(),
    }),
    [sessionKey, seed, spawnTile, continentSize, territory.size, username, readGlobalTechs, readGlobalBlueprints, readGlobalContinentFogIndices],
  );

  const [rawState, setRawState] = useState(() => loadSavedOrFreshState(storageKey, worldParams));
  const [marketOffers, setMarketOffers] = useState(() => loadMarketOffers(marketStorageKey));
  const [incomingTransit, setIncomingTransit] = useState([]);
  const lastWallClockRef = useRef(0);
  const callbacksRef = useRef({});
  useEffect(() => {
    callbacksRef.current = {
      onColonizeComplete,
      onConquerComplete,
      onSupportArrive,
      onResourcesArrive,
      onRegisterIncomingAttack,
      onClearIncomingAttack,
      onSpyMissionArrive,
      onWarAttackArrive,
    };
  }, [
    onColonizeComplete,
    onConquerComplete,
    onSupportArrive,
    onResourcesArrive,
    onRegisterIncomingAttack,
    onClearIncomingAttack,
    onSpyMissionArrive,
    onWarAttackArrive,
  ]);

  // Derive active session state without unmounting sibling controls on seed/tile changes.
  const state = useMemo(
    () =>
      rawState.sessionKey === sessionKey
        ? rawState
        : loadSavedOrFreshState(storageKey, worldParams),
    [rawState, sessionKey, storageKey, worldParams],
  );

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const updateSessionState = useCallback(
    (updater) => {
      setRawState((prev) => {
        const base =
          prev.sessionKey === sessionKey ? prev : loadSavedOrFreshState(storageKey, worldParams);
        const next = updater(base);
        if (!next || next === base || next.logs === base.logs) return next;
        return {
          ...next,
          logs: normalizeVillageLogs(next.logs, next.virtualTimeMs ?? 0),
        };
      });
    },
    [sessionKey, storageKey, worldParams],
  );

  // Persist snapshots & shared global unlocked technologies/blueprints cleanly into localStorage.
  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
      if (globalTechStorageKey) {
        const merged = [...new Set([...readGlobalTechs(), ...state.unlockedTechs])];
        window.localStorage.setItem(globalTechStorageKey, JSON.stringify(merged));
      }
      if (globalBlueprintStorageKey) {
        const mergedBp = [...new Set([...readGlobalBlueprints(), ...(state.unlockedBlueprints ?? [])])];
        window.localStorage.setItem(globalBlueprintStorageKey, JSON.stringify(mergedBp));
      }
      if (globalContinentFogStorageKey && Array.isArray(state.continentFog)) {
        const explored = new Set(readGlobalContinentFogIndices());
        for (let i = 0; i < state.continentFog.length; i += 1) {
          if (state.continentFog[i] === 1) explored.add(i);
        }
        window.localStorage.setItem(globalContinentFogStorageKey, JSON.stringify([...explored]));
      }
    } catch {
      // Ignore quota or disabled-storage errors gracefully.
    }
  }, [
    storageKey,
    state,
    globalTechStorageKey,
    globalBlueprintStorageKey,
    globalContinentFogStorageKey,
    readGlobalTechs,
    readGlobalBlueprints,
    readGlobalContinentFogIndices,
  ]);

  const syncMarketDeliveries = useCallback(
    (clockMs, activeKey) => {
      if (!marketStorageKey) return;
      const offers = loadMarketOffers(marketStorageKey);
      let anyChanged = false;
      const buyerCredits = [];
      const sellerCredits = [];

      const nextOffers = offers.map((offer) => {
        if (offer.status !== 'in_transit') return offer;
        let updated = { ...offer };

        if (!updated.buyerDelivered && clockMs >= updated.arrivesAtMs) {
          updated.buyerDelivered = true;
          anyChanged = true;
          const buyerLog = `Caravan Trade arrived from (${updated.sellerCoords.x}, ${updated.sellerCoords.y}): +${updated.offerQty} ${RESOURCES[updated.offerId]?.name ?? updated.offerId}.`;
          if (updated.buyerStorageKey === activeKey) {
            buyerCredits.push({ offer: updated, log: buyerLog });
          } else {
            creditInactiveTerritoryInStorage({
              targetStorageKey: updated.buyerStorageKey,
              itemId: updated.offerId,
              qty: updated.offerQty,
              logMessage: buyerLog,
            });
          }
        }

        if (!updated.sellerDelivered && clockMs >= updated.returnsAtMs) {
          updated.sellerDelivered = true;
          updated.status = 'completed';
          anyChanged = true;
          const sellerLog = `Trade Caravan returned from (${updated.buyerCoords.x}, ${updated.buyerCoords.y}): +${updated.requestQty} ${RESOURCES[updated.requestId]?.name ?? updated.requestId}.`;
          if (updated.sellerStorageKey === activeKey) {
            sellerCredits.push({ offer: updated, log: sellerLog });
          } else {
            creditInactiveTerritoryInStorage({
              targetStorageKey: updated.sellerStorageKey,
              itemId: updated.requestId,
              qty: updated.requestQty,
              escrowOfferIdToClear: updated.id,
              logMessage: sellerLog,
            });
          }
        }
        return updated;
      });

      if (!anyChanged) return;
      saveMarketOffers(marketStorageKey, nextOffers);
      setMarketOffers(nextOffers);

      if (buyerCredits.length > 0 || sellerCredits.length > 0) {
        updateSessionState((prev) => {
          let nextInv = { ...prev.inventory };
          let nextAnimals = {
            horse: 0,
            donkey: 0,
            goat: 0,
            sheep: 0,
            chicken: 0,
            ...(prev.animals ?? {}),
          };
          const nextEscrows = { ...(prev.marketEscrows ?? {}) };
          const addLogs = [];

          for (const entry of buyerCredits) {
            const credited = creditMarketDeliveryAsset({
              inventory: nextInv,
              animals: nextAnimals,
              buildings: prev.buildings,
              itemId: entry.offer.offerId,
              qty: entry.offer.offerQty,
            });
            nextInv = credited.inventory;
            nextAnimals = credited.animals;
            addLogs.push(entry.log);
          }
          for (const entry of sellerCredits) {
            const credited = creditMarketDeliveryAsset({
              inventory: nextInv,
              animals: nextAnimals,
              buildings: prev.buildings,
              itemId: entry.offer.requestId,
              qty: entry.offer.requestQty,
            });
            nextInv = credited.inventory;
            nextAnimals = credited.animals;
            delete nextEscrows[entry.offer.id];
            addLogs.push(entry.log);
          }
          return {
            ...prev,
            inventory: nextInv,
            animals: nextAnimals,
            marketEscrows: nextEscrows,
            logs: [...addLogs, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
          };
        });
      }
    },
    [marketStorageKey, updateSessionState],
  );

  // 250ms simulation tick scaling real delta by (effectiveSpeedFactor / 6).
  useEffect(() => {
    lastWallClockRef.current = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      const realDeltaMs = Math.max(0, now - lastWallClockRef.current);
      lastWallClockRef.current = now;

      let settledClockMs = 0;
      const sharedTechs = readGlobalTechs();
      const sharedBlueprints = readGlobalBlueprints();
      const hasTransit = Boolean(mode && seed && loadContinentTransit(mode, seed).length > 0);
      const stepState = (prev) => {
        const activeSpeed = fixedSpeedFactor ?? prev.speedFactor;
        const virtualDeltaMs = realDeltaMs * (activeSpeed / 6);
        const nextClock = prev.virtualTimeMs + virtualDeltaMs;
        settledClockMs = nextClock;
        const needsTechMerge = sharedTechs.some((t) => !prev.unlockedTechs.includes(t));
        const needsBpMerge = sharedBlueprints.some((b) => !(prev.unlockedBlueprints ?? []).includes(b));
        const mergedBase =
          needsTechMerge || needsBpMerge
            ? {
                ...prev,
                unlockedTechs: [...new Set([...prev.unlockedTechs, ...sharedTechs])],
                unlockedBlueprints: [...new Set([...(prev.unlockedBlueprints ?? []), ...sharedBlueprints])],
              }
            : prev;
        return advanceVillageSimulation(
          mergedBase,
          nextClock,
          territory,
          spawnTile,
          continent,
          callbacksRef.current,
        );
      };

      if (hasTransit) {
        const base =
          stateRef.current?.sessionKey === sessionKey
            ? stateRef.current
            : loadSavedOrFreshState(storageKey, worldParams);
        const nextRaw = stepState(base);
        const next =
          nextRaw && nextRaw !== base && nextRaw.logs !== base.logs
            ? { ...nextRaw, logs: normalizeVillageLogs(nextRaw.logs, nextRaw.virtualTimeMs ?? 0) }
            : nextRaw;
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore storage errors cleanly.
        }
        const tRes = syncContinentTransit({
          mode,
          seed,
          nowRealMs: now,
          activeStorageKey: storageKey,
          activeVirtualTimeMs: settledClockMs,
          callbacks: callbacksRef.current,
        });
        setIncomingTransit(tRes.incomingForActive);
        const finalState = tRes.activeStorageTouched
          ? loadSavedOrFreshState(storageKey, worldParams)
          : next;
        stateRef.current = finalState;
        setRawState(finalState);
      } else {
        updateSessionState(stepState);
        if (mode && seed) {
          setIncomingTransit([]);
        }
      }
      if (marketStorageKey && settledClockMs > 0) {
        syncMarketDeliveries(settledClockMs, storageKey);
      }
    }, 250);

    return () => window.clearInterval(timer);
  }, [
    mode,
    seed,
    sessionKey,
    worldParams,
    updateSessionState,
    territory,
    spawnTile,
    continent,
    fixedSpeedFactor,
    marketStorageKey,
    storageKey,
    syncMarketDeliveries,
    readGlobalTechs,
    readGlobalBlueprints,
  ]);

  const calendar = useMemo(() => getCalendarState(state.virtualTimeMs), [state.virtualTimeMs]);
  const currentDayIndex = Math.floor((state.virtualTimeMs ?? 0) / REAL_MS_PER_INGAME_DAY);
  const activeClimateEvents = useMemo(
    () =>
      getActiveClimateEvents({
        seed,
        dayIndex: currentDayIndex,
        continentSize,
        forcedEvents: state.forcedClimateEvents ?? [],
      }),
    [seed, currentDayIndex, continentSize, state.forcedClimateEvents],
  );
  const climateModifiers = useMemo(
    () =>
      getTerritoryClimateModifiers({
        seed,
        dayIndex: currentDayIndex,
        coords: spawnTile,
        continentSize,
        forcedEvents: state.forcedClimateEvents ?? [],
      }),
    [seed, currentDayIndex, spawnTile, continentSize, state.forcedClimateEvents],
  );
  const isCapital = Boolean(state.isCapital);
  const territoryFogMask = useMemo(() => new Uint8Array(state.territoryFog), [state.territoryFog]);
  const continentFogMask = useMemo(() => new Uint8Array(state.continentFog), [state.continentFog]);

  const mainBuilding = state.buildings.find((b) => b.buildingId === 'main') ?? state.buildings[0];
  const storageBreakdown = calculateSplitStorageUsage(state.inventory, state.buildings);
  const storageCapacity = storageBreakdown.totalCapacity;
  const preservedFoodCapacity = storageBreakdown.granaryCapacity;
  const storageUsed = storageBreakdown.totalUsed;
  const storedFood = calculateTotalStoredFood(state.inventory, state.foodCarry ?? 0);
  const waterCapacity = calculateWaterCapacity(state.buildings, state.inventory);
  const effectiveSpeedFactor = fixedSpeedFactor ?? state.speedFactor;
  const buildingMaxPop = calculateMaxPopulation(state.buildings);
  const maxPop = state.isAbandoned
    ? 0
    : Math.max(0, buildingMaxPop - (state.starvationPopLoss ?? 0));
  const popUsed = calculatePopUsed({ units: state.units, buildings: state.buildings, tasks: state.tasks });
  const starvationStage = getStarvationStageInfo({
    starvationDays: state.starvationDays ?? 0,
    efficiencyPenalty: state.efficiencyPenalty ?? 0,
    starvationPopLoss: state.starvationPopLoss ?? 0,
    isAbandoned: Boolean(state.isAbandoned),
  });

  const busyUnits = useMemo(
    () => calculateBusyUnits(state.tasks, state.marketEscrows, state.deployedSupport),
    [state.tasks, state.marketEscrows, state.deployedSupport],
  );

  const freeUnits = useMemo(() => {
    const out = {};
    for (const unitId of Object.keys(UNITS)) {
      out[unitId] = Math.max(0, (state.units[unitId] ?? 0) - (busyUnits[unitId] ?? 0));
    }
    return out;
  }, [state.units, busyUnits]);

  const farmSeedCapacity = calculateFarmSeedCapacity(state.buildings);
  const farmMaxAttachments = calculateFarmMaxAttachments(state.buildings);
  const farmAttachmentsUsed = state.buildings.filter(
    (b) =>
      b.buildingId === 'crop_field' ||
      b.buildingId === 'greenhouse' ||
      b.buildingId === 'animal_pen' ||
      b.buildingId === 'orchard' ||
      b.buildingId === 'apiary',
  ).length;
  const portVesselCap = useMemo(
    () => calculatePortVesselCap(state.buildings),
    [state.buildings],
  );
  const portVesselUsed = useMemo(
    () => getActivePortVesselCount(state.units, state.tasks),
    [state.units, state.tasks],
  );
  const idleFishingBoats = Math.max(0, (state.units.fishing_boat ?? 0) - (busyUnits.fishing_boat ?? 0));
  const animalPenCapacity = calculateAnimalPenCapacity(state.buildings);
  const stablesCapacity = calculateStablesCapacity(state.buildings);
  const animalHousing = useMemo(
    () => getAnimalHousingStatus(state.animals, state.buildings),
    [state.animals, state.buildings],
  );
  const stablesBreedingSlots = useMemo(
    () => getTotalStablesBreedingSlots(state.buildings),
    [state.buildings],
  );
  const marketTransportCap = useMemo(
    () => calculateMarketTransportCap(state.buildings),
    [state.buildings],
  );
  const activeTransportCount = useMemo(
    () => getActiveTransportUnitCount(state.units, state.tasks),
    [state.units, state.tasks],
  );
  const wallBonuses = getWallBonuses(state.wall);

  const setSpeedFactor = useCallback(
    (nextSpeed) => {
      if (fixedSpeedFactor !== null) return;
      const numericNext = Number(nextSpeed);
      const prevSpeed = Number(stateRef.current?.speedFactor ?? 6);
      if (mode && seed && prevSpeed > 0 && numericNext > 0 && prevSpeed !== numericNext) {
        rescaleTransitForSpeedChange({
          mode,
          seed,
          villageStorageKey: storageKey,
          prevSpeed,
          nextSpeed: numericNext,
        });
      }
      updateSessionState((prev) => ({ ...prev, speedFactor: numericNext }));
    },
    [updateSessionState, fixedSpeedFactor, mode, seed, storageKey],
  );

  const setTestMode = useCallback(
    (enabled) => {
      if (fixedSpeedFactor !== null) return;
      const nextFlag = Boolean(enabled);
      updateSessionState((prev) => ({
        ...prev,
        testMode: nextFlag,
        logs: [
          `Sandbox Test Mode ${nextFlag ? 'ENABLED (Free & Instant)' : 'DISABLED'}.`,
          ...prev.logs,
        ].slice(0, MAX_VILLAGE_LOGS),
      }));
    },
    [updateSessionState, fixedSpeedFactor],
  );

  const resetVillage = useCallback(() => {
    setRawState(createInitialVillageState(worldParams));
  }, [worldParams]);

  const trainUnit = useCallback(
    (unitId, buildingInstanceId = null, quantity = 1) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const unitDef = UNITS[unitId];
        if (!unitDef) return prev;
        const isTestMode = Boolean(prev.testMode);
        if (unitId === 'prospector' && !prev.unlockedTechs.includes('copper_age')) return prev;
        if (!unitDef.requiredTechs.every((t) => prev.unlockedTechs.includes(t))) return prev;
        const main = prev.buildings.find((b) => b.buildingId === 'main');
        if ((main?.tier ?? 1) < unitDef.tier) return prev;
        const batchQty = Math.max(1, Math.floor(Number(quantity) || 1));
        if (!isTestMode && (unitId === 'caravan' || unitId === 'wagon')) {
          const transportCap = calculateMarketTransportCap(prev.buildings);
          const usedTransport = getActiveTransportUnitCount(prev.units, prev.tasks);
          if (usedTransport + batchQty > transportCap) return prev;
        }
        if (!isTestMode && PORT_VESSEL_UNIT_IDS.includes(unitId)) {
          const vesselCap = calculatePortVesselCap(prev.buildings);
          const usedVessels = getActivePortVesselCount(prev.units, prev.tasks);
          if (usedVessels + batchQty > vesselCap) return prev;
        }
        const scaledAnimalsReq = scaleCostMap(unitDef.requiredAnimal ?? {}, batchQty);
        if (!isTestMode && !Object.entries(scaledAnimalsReq).every(([a, q]) => (prev.animals?.[a] ?? 0) >= q)) {
          return prev;
        }

        const curMaxPop = Math.max(
          0,
          calculateMaxPopulation(prev.buildings) - (prev.starvationPopLoss ?? 0),
        );
        const curPopUsed = calculatePopUsed({
          units: prev.units,
          buildings: prev.buildings,
          tasks: prev.tasks,
        });
        if (!isTestMode && curPopUsed + unitDef.popCost * batchQty > curMaxPop) return prev;

        const targetBld =
          (buildingInstanceId &&
            prev.buildings.find((b) => b.instanceId === buildingInstanceId && b.status === 'active')) ||
          prev.buildings.find((b) => b.buildingId === unitDef.trainedAt && b.status === 'active') ||
          main;
        if (targetBld && (targetBld.condition ?? 100) <= 0) return prev;

        const nextTiers = { ...(prev.unitTiers ?? DEFAULT_UNIT_TIERS) };
        const nextUnitGear = { ...(prev.unitGear ?? {}) };
        if (unitDef.gearSlots) {
          const activeGear = resolveActiveUnitGear({
            unitId,
            unlockedTechs: prev.unlockedTechs,
            equippedGear: prev.unitGear?.[unitId] ?? null,
            unitCount: prev.units?.[unitId] ?? 0,
            legacyTier: prev.unitTiers?.[unitId] ?? unitDef.tier,
          });
          nextUnitGear[unitId] = activeGear;
          nextTiers[unitId] = getGearEffectiveTier(unitId, activeGear);
        }

        if (isTestMode) {
          const nextUnits = {
            ...(prev.units ?? {}),
            [unitId]: (prev.units?.[unitId] ?? 0) + batchQty,
          };
          return {
            ...prev,
            units: nextUnits,
            unitTiers: nextTiers,
            unitGear: nextUnitGear,
            logs: [`Test Mode: Instantly trained +${batchQty} ${unitDef.name}.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
          };
        }

        const unitCost = getUnitTrainingCost(
          unitId,
          prev.unlockedTechs,
          nextTiers,
          nextUnitGear,
          { ...(prev.units ?? {}), [unitId]: 1 },
        );
        const scaledCost = scaleCostMap(unitCost, batchQty);
        if (!hasEnoughResources(prev.inventory, scaledCost)) return prev;

        const nextAnimals = { ...(prev.animals ?? {}) };
        for (const [aId, qty] of Object.entries(scaledAnimalsReq)) {
          nextAnimals[aId] = Math.max(0, (nextAnimals[aId] ?? 0) - qty);
        }

        const targetBldId = targetBld?.instanceId ?? null;
        const trainHours = calculateScaledActionHours({
          baseHours: unitDef.trainingTimeHours ?? 0,
          buildingTier: targetBld?.tier ?? unitDef.tier ?? 1,
          minTier: unitDef.tier ?? 1,
          buildingLevel: targetBld?.level ?? 1,
          isCapital: Boolean(prev.isCapital),
        });
        if (trainHours <= 0) {
          return {
            ...prev,
            inventory: spendResources(prev.inventory, scaledCost),
            animals: nextAnimals,
            unitTiers: nextTiers,
            unitGear: nextUnitGear,
            units: {
              ...prev.units,
              [unitId]: (prev.units[unitId] ?? 0) + batchQty,
            },
            logs: [`Trained ${batchQty} ${unitDef.name} (${curPopUsed + unitDef.popCost * batchQty}/${curMaxPop} pop).`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
          };
        }

        const effMult = Math.max(0.2, 1 - (prev.efficiencyPenalty ?? 0));
        const singleDurationMs = Math.max(1, Math.round((trainHours / effMult) * REAL_MS_PER_INGAME_HOUR));
        const { lastTaskIndex, lastTask, queueTailMs } = getBuildingWorkQueueTail(
          prev.tasks,
          targetBldId,
          prev.virtualTimeMs,
        );

        let nextTasks;
        let nextSeq = prev.nextSeq;
        if (lastTask && lastTask.kind === 'train_unit' && lastTask.unitId === unitId) {
          const updated = {
            ...lastTask,
            quantity: (lastTask.quantity ?? 1) + batchQty,
            unitCost: lastTask.unitCost ?? { ...unitCost },
            unitAnimalsCost: lastTask.unitAnimalsCost ?? { ...(unitDef.requiredAnimal ?? {}) },
            cost: mergeCostMaps(lastTask.cost, scaledCost),
            animalsSpent: mergeCostMaps(lastTask.animalsSpent, scaledAnimalsReq),
            singleDurationMs: lastTask.singleDurationMs ?? singleDurationMs,
            completedAtMs: lastTask.completedAtMs + batchQty * singleDurationMs,
          };
          nextTasks = prev.tasks.map((t, idx) => (idx === lastTaskIndex ? updated : t));
        } else {
          nextSeq += 1;
          nextTasks = [
            ...prev.tasks,
            {
              id: `trn-${prev.nextSeq}`,
              kind: 'train_unit',
              unitId,
              buildingInstanceId: targetBldId,
              quantity: batchQty,
              unitCost: { ...unitCost },
              unitAnimalsCost: { ...(unitDef.requiredAnimal ?? {}) },
              cost: scaledCost,
              animalsSpent: scaledAnimalsReq,
              singleDurationMs,
              startedAtMs: queueTailMs,
              currentItemStartedAtMs: queueTailMs,
              nextItemCompletedAtMs: queueTailMs + singleDurationMs,
              completedAtMs: queueTailMs + batchQty * singleDurationMs,
              resolvedTrain: false,
            },
          ];
        }

        return {
          ...prev,
          nextSeq,
          inventory: spendResources(prev.inventory, scaledCost),
          animals: nextAnimals,
          unitTiers: nextTiers,
          unitGear: nextUnitGear,
          tasks: nextTasks,
          logs: [`Recruiting ${batchQty} ${unitDef.name} (${curPopUsed + unitDef.popCost * batchQty}/${curMaxPop} pop).`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const refitUnitTier = useCallback(
    (unitId) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const unitDef = UNITS[unitId];
        if (!unitDef) return prev;
        const isTestMode = Boolean(prev.testMode);
        const currentCount = prev.units?.[unitId] ?? 0;
        const currentUnitTier = prev.unitTiers?.[unitId] ?? unitDef.tier ?? 2;
        const rule = getUnitRefitRule({
          unitId,
          currentCount,
          equippedGear: prev.unitGear?.[unitId] ?? null,
          currentUnitTier,
          unlockedTechs: prev.unlockedTechs,
          inventory: prev.inventory,
        });
        const ready =
          (rule.hasUpgrade ?? rule.targetTier > currentUnitTier) &&
          currentCount > 0 &&
          (isTestMode || rule.allowed);
        if (!ready) return prev;

        return {
          ...prev,
          inventory: isTestMode ? prev.inventory : spendResources(prev.inventory, rule.cost),
          unitTiers: {
            ...(prev.unitTiers ?? DEFAULT_UNIT_TIERS),
            [unitId]: rule.targetTier,
          },
          unitGear: rule.targetGear
            ? { ...(prev.unitGear ?? {}), [unitId]: rule.targetGear }
            : (prev.unitGear ?? {}),
          logs: [
            `Refitted ${currentCount} ${unitDef.name} division(s) with ${rule.targetLabel}.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const setActiveMythicSteel = useCallback(
    (mythicId) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        if (mythicId !== null) {
          const spec = MYTHIC_STEEL_SPECS[mythicId];
          if (!spec || !prev.unlockedTechs.includes(spec.techId)) return prev;
        }
        const label = mythicId ? MYTHIC_STEEL_SPECS[mythicId].name : 'Standard Steel';
        return {
          ...prev,
          activeMythicSteel: mythicId,
          logs: [`Switched active tool infusion to ${label}.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const refitUnitMythicSteel = useCallback(
    (unitId, mythicId) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const unitDef = UNITS[unitId];
        if (!unitDef) return prev;
        const isTestMode = Boolean(prev.testMode);
        const currentCount = prev.units?.[unitId] ?? 0;
        const currentUnitTier = prev.unitGear?.[unitId]
          ? getGearEffectiveTier(unitId, prev.unitGear[unitId])
          : (prev.unitTiers?.[unitId] ?? unitDef.tier ?? 2);
        const currentMythicSteel = prev.unitMythicSteels?.[unitId] ?? null;
        const rules = getUnitMythicRefitRules({
          unitId,
          currentCount,
          currentUnitTier,
          currentMythicSteel,
          unlockedTechs: prev.unlockedTechs,
          inventory: prev.inventory,
        });
        const chosen = rules.find((r) => r.mythicId === mythicId);
        const ready =
          chosen &&
          chosen.hasTech &&
          !chosen.isCurrent &&
          currentUnitTier >= 5 &&
          currentCount > 0 &&
          (isTestMode || chosen.allowed);
        if (!ready) return prev;

        return {
          ...prev,
          inventory: isTestMode ? prev.inventory : spendResources(prev.inventory, chosen.cost),
          unitMythicSteels: {
            ...(prev.unitMythicSteels ?? {}),
            [unitId]: mythicId,
          },
          logs: [
            `Infused ${currentCount} ${unitDef.name} division(s) with ${chosen.name} Steel.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const recallDeployedSupport = useCallback(
    (supportId) => {
      let recalled = null;
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const entry = (prev.deployedSupport ?? []).find((s) => s.id === supportId);
        if (!entry) return prev;
        const alreadyReturning = prev.tasks.some(
          (t) => t.kind === 'support_return' && t.supportId === supportId && !t.resolvedReturn,
        );
        if (alreadyReturning) return prev;
        const plan = calculateSupportPlan({
          from: { x: entry.toX, y: entry.toY },
          to: spawnTile,
          units: entry.units,
          unitMythicSteels: entry.unitMythicSteels ?? prev.unitMythicSteels ?? {},
          storedFood: Infinity,
          water: Infinity,
          nowMs: prev.virtualTimeMs,
          efficiencyPenalty: prev.efficiencyPenalty ?? 0,
          travelSpeedMult: getDispatchTravelMult(prev, spawnTile),
        });
        const returnsAtMs = plan.plan?.arrivesAtMs ?? prev.virtualTimeMs;
        recalled = { supportId: entry.id, toX: entry.toX, toY: entry.toY };
        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          deployedSupport: (prev.deployedSupport ?? []).filter((s) => s.id !== supportId),
          tasks: [
            ...prev.tasks,
            {
              id: `supret-${prev.nextSeq}`,
              kind: 'support_return',
              supportId: entry.id,
              units: { ...(entry.units ?? {}) },
              toX: entry.toX,
              toY: entry.toY,
              startedAtMs: prev.virtualTimeMs,
              arrivesAtMs: returnsAtMs,
              completedAtMs: returnsAtMs,
              returnsAtMs,
              resolvedReturn: false,
            },
          ],
          logs: [
            `Recalled support from (${entry.toX}, ${entry.toY}) — marching home.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
      if (recalled) {
        onRecallSupportFromTarget?.({
          ...recalled,
          fromX: spawnTile.x,
          fromY: spawnTile.y,
        });
      }
    },
    [onRecallSupportFromTarget, spawnTile, updateSessionState],
  );

  const sendBackStationedSupport = useCallback(
    (supportId) => {
      let sentBack = null;
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const entry = (prev.stationedSupport ?? []).find((s) => s.id === supportId);
        if (!entry) return prev;
        const plan = calculateSupportPlan({
          from: spawnTile,
          to: { x: entry.fromX, y: entry.fromY },
          units: entry.units,
          unitMythicSteels: entry.unitMythicSteels ?? {},
          storedFood: Infinity,
          water: Infinity,
          nowMs: 0,
          efficiencyPenalty: prev.efficiencyPenalty ?? 0,
          travelSpeedMult: getDispatchTravelMult(prev, spawnTile),
        });
        const oneWayMs = plan.plan?.arrivesAtMs ?? 0;
        sentBack = {
          supportId: entry.id,
          fromX: entry.fromX,
          fromY: entry.fromY,
          toX: spawnTile.x,
          toY: spawnTile.y,
          units: entry.units,
          oneWayMs,
        };
        return {
          ...prev,
          stationedSupport: (prev.stationedSupport ?? []).filter((s) => s.id !== supportId),
          logs: [
            `Sent back allied support to (${entry.fromX}, ${entry.fromY}).`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
      if (sentBack) {
        onSendBackSupportToOrigin?.(sentBack);
      }
    },
    [onSendBackSupportToOrigin, spawnTile, updateSessionState],
  );

  const dismissUnit = useCallback(
    (unitId) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const unitDef = UNITS[unitId];
        if (!unitDef) return prev;

        const busy = calculateBusyUnits(prev.tasks, prev.marketEscrows, prev.deployedSupport);
        const currentCount = prev.units?.[unitId] ?? 0;
        const freeCount = Math.max(0, currentCount - (busy[unitId] ?? 0));
        if (freeCount < 1) return prev;

        const nextUnits = {
          ...prev.units,
          [unitId]: currentCount - 1,
        };
        const curMaxPop = Math.max(
          0,
          calculateMaxPopulation(prev.buildings) - (prev.starvationPopLoss ?? 0),
        );
        const nextPopUsed = calculatePopUsed({ units: nextUnits, buildings: prev.buildings });

        return {
          ...prev,
          units: nextUnits,
          logs: [
            `Dispensed 1 ${unitDef.name} (${nextPopUsed}/${curMaxPop} pop).`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const removeResource = useCallback(
    (resourceId, amount = 1) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const res = RESOURCES[resourceId];
        const qtyToRemove = Math.floor(Number(amount));
        const available = prev.inventory[resourceId] ?? 0;
        if (!res || !Number.isFinite(qtyToRemove) || qtyToRemove <= 0 || available <= 0) {
          return prev;
        }

        const removed = Math.min(available, qtyToRemove);
        const remaining = available - removed;
        const nextInventory = { ...prev.inventory };
        if (remaining <= 0) {
          delete nextInventory[resourceId];
        } else {
          nextInventory[resourceId] = remaining;
        }

        return {
          ...prev,
          inventory: nextInventory,
          logs: [`Removed ${removed} ${res.name} from stockpile.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const dispatchTileAction = useCallback(
    ({ action, x, y, units }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        if (prev.territoryFog[y * prev.territorySize + x] !== 1) return prev;
        const tile = territory.tiles[y * prev.territorySize + x];
        if (action === 'collect_water' && !tile?.isWater) return prev;

        const busy = calculateBusyUnits(prev.tasks, prev.marketEscrows, prev.deployedSupport);
        const availByUnit = {};
        for (const uid of TEAM_ELIGIBLE_UNIT_IDS) {
          availByUnit[uid] = Math.max(0, (prev.units[uid] ?? 0) - (busy[uid] ?? 0));
        }

        const committedUnits = {};
        let roleUnits;

        const requestedMap = {};
        for (const uid of TEAM_ELIGIBLE_UNIT_IDS) {
          const q = Math.max(0, Math.floor(Number(units?.[uid] ?? 0) || 0));
          if (q > 0) requestedMap[uid] = q;
        }
        const totalExplicit = Object.values(requestedMap).reduce((s, q) => s + q, 0);

        if (action === 'team') {
          const teamG = Math.max(0, Math.floor(units?.gatherer ?? 0));
          const teamH = Math.max(0, Math.floor(units?.hunter ?? 0));
          const teamW = Math.max(0, Math.floor(units?.water ?? 0));
          if (teamW > 0 && !tile?.isWater) return prev;

          // Legacy { gatherer, hunter, water } counts OR explicit per-unit map for combat/eligible units.
          const extraUnits = {};
          let extraTotal = 0;
          for (const [uid, q] of Object.entries(requestedMap)) {
            if (uid === 'gatherer' || uid === 'hunter') continue;
            extraUnits[uid] = q;
            extraTotal += q;
          }
          if (teamG + teamH + teamW + extraTotal < 1) return prev;
          if (teamG > availByUnit.gatherer || teamH > availByUnit.hunter) return prev;
          for (const [uid, q] of Object.entries(extraUnits)) {
            if (q > (availByUnit[uid] ?? 0)) return prev;
          }

          let needWater = teamW;
          const extraG = Math.min(availByUnit.gatherer - teamG, needWater);
          needWater -= extraG;
          const extraH = Math.min(availByUnit.hunter - teamH, needWater);
          needWater -= extraH;
          if (needWater > 0) {
            for (const uid of TEAM_ELIGIBLE_UNIT_IDS) {
              if (uid === 'gatherer' || uid === 'hunter' || needWater <= 0) continue;
              const spare = (availByUnit[uid] ?? 0) - (extraUnits[uid] ?? 0);
              const take = Math.min(spare, needWater);
              if (take > 0) {
                extraUnits[uid] = (extraUnits[uid] ?? 0) + take;
                needWater -= take;
              }
            }
          }
          if (needWater > 0) return prev;

          if (teamG + extraG > 0) committedUnits.gatherer = teamG + extraG;
          if (teamH + extraH > 0) committedUnits.hunter = teamH + extraH;
          for (const [uid, q] of Object.entries(extraUnits)) {
            if (q > 0) committedUnits[uid] = q;
          }
          roleUnits = { gatherer: teamG, hunter: teamH, water: teamW, ...extraUnits };
        } else if (action === 'collect_water') {
          if (totalExplicit > 0 && !units?.water) {
            for (const [uid, q] of Object.entries(requestedMap)) {
              if (q > (availByUnit[uid] ?? 0)) return prev;
              committedUnits[uid] = q;
            }
          } else {
            let need = Math.max(1, Math.floor(Number(units?.water ?? 1) || 1));
            for (const uid of TEAM_ELIGIBLE_UNIT_IDS) {
              if (need <= 0) break;
              const take = Math.min(availByUnit[uid] ?? 0, need);
              if (take > 0) {
                committedUnits[uid] = take;
                need -= take;
              }
            }
            if (need > 0) return prev;
          }
          roleUnits = { ...committedUnits };
        } else {
          if (totalExplicit > 0) {
            for (const [uid, q] of Object.entries(requestedMap)) {
              if (q > (availByUnit[uid] ?? 0)) return prev;
              committedUnits[uid] = q;
            }
          } else {
            const preferred = action === 'hunt' ? 'hunter' : 'gatherer';
            const fallback = TEAM_ELIGIBLE_UNIT_IDS.find((uid) => (availByUnit[uid] ?? 0) >= 1);
            const chosen = (availByUnit[preferred] ?? 0) >= 1 ? preferred : fallback;
            if (!chosen) return prev;
            committedUnits[chosen] = 1;
          }
          roleUnits = { ...committedUnits };
        }

        const totalCommitted = Object.values(committedUnits).reduce((s, q) => s + q, 0);
        if (totalCommitted < 1) return prev;

        const nonZeroIds = Object.keys(committedUnits);
        const teamType =
          nonZeroIds.length > 1
            ? 'mixed'
            : nonZeroIds[0] === 'hunter'
              ? 'hunter'
              : nonZeroIds[0] === 'gatherer'
                ? 'gatherer'
                : 'mixed';

        const main = prev.buildings.find((b) => b.buildingId === 'main');
        const timing = calculateTeamActionTimestamps({
          from: { x: main.x, y: main.y },
          to: { x, y },
          units: committedUnits,
          unlockedTechs: prev.unlockedTechs,
          activeMythicSteel: prev.activeMythicSteel ?? null,
          nowMs: prev.virtualTimeMs,
          efficiencyPenalty: prev.efficiencyPenalty ?? 0,
          travelSpeedMult: getDispatchTravelMult(prev, spawnTile),
        });

        const task = {
          id: `act-${prev.nextSeq}`,
          kind: 'unit_action',
          unitId: nonZeroIds[0] ?? 'gatherer',
          units: committedUnits,
          roleUnits,
          teamType,
          action,
          x,
          y,
          startedAtMs: prev.virtualTimeMs,
          arrivesAtMs: timing.arrivesAtMs,
          completedAtMs: timing.workCompletedAtMs,
          returnsAtMs: timing.returnsAtMs,
          resolvedWork: false,
          resolvedReturn: false,
        };

        const teamDesc = nonZeroIds
          .map((uid) => `${committedUnits[uid]} ${UNITS[uid]?.name ?? uid}`)
          .join(', ');

        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          tasks: [...prev.tasks, task],
          logs: [`Dispatched ${teamDesc} (${action}) to (${x}, ${y}).`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState, territory, spawnTile],
  );

  const evaluateBuildingOptions = useCallback(
    (x, y, selectedTierOverride = null) => {
      const idx = y * territory.size + x;
      const tile = territory.tiles[idx];
      const isExplored = state.territoryFog[idx] === 1;
      const occupied = state.buildings.some((b) => b.x === x && b.y === y);
      const curMainTier = mainBuilding?.tier ?? 1;

      return Object.values(BUILDINGS)
        .filter((def) => def.buildable)
        .map((def) => {
          const minTier = def.tier ?? 1;
          const maxAllowedTier = Math.min(def.maxTier ?? 5, curMainTier);
          const defaultTier = Math.min(def.maxTier ?? 5, Math.max(minTier, curMainTier));
          const parsedOverride =
            selectedTierOverride !== null && selectedTierOverride !== undefined
              ? Math.floor(Number(selectedTierOverride))
              : null;
          const previewTier =
            parsedOverride !== null && Number.isFinite(parsedOverride) && curMainTier >= minTier
              ? Math.min(maxAllowedTier, Math.max(minTier, parsedOverride))
              : defaultTier;

          const tierCfg = getBuildingTierConfig(def.id, previewTier);
          const displayDef = {
            ...def,
            name: tierCfg.name,
            cost: tierCfg.cost,
            maxLevel: tierCfg.maxLevel,
            buildTimeHours: tierCfg.buildTimeHours,
            displayTier: tierCfg.displayTier,
            maxDisplayTier: tierCfg.maxDisplayTier,
            selectedTier: previewTier,
            minTier,
            maxAllowedTier: Math.max(minTier, maxAllowedTier),
            aoeTiles: def.aoeByTier?.[previewTier] ?? null,
          };
          if (state.isAbandoned) {
            return { building: displayDef, status: 'red', reason: 'Village is abandoned.' };
          }
          if (!isExplored) {
            return { building: displayDef, status: 'red', reason: 'Tile is unexplored.' };
          }
          if (!tile?.buildable) {
            return { building: displayDef, status: 'red', reason: 'Terrain is unbuildable.' };
          }
          if (occupied) {
            return { building: displayDef, status: 'red', reason: 'Tile already occupied.' };
          }
          const rule = canBuildOrUpgradeBuilding({
            buildingId: def.id,
            currentLevel: 0,
            targetLevel: 1,
            targetTier: curMainTier >= minTier ? previewTier : null,
            mainTier: curMainTier,
            unlockedTechs: state.unlockedTechs,
            unlockedBlueprints: state.unlockedBlueprints ?? [],
          });
          if (!rule.allowed) {
            return { building: displayDef, status: 'red', reason: rule.reason };
          }
          const placement = validateBuildingPlacement({
            buildingId: def.id,
            x,
            y,
            territory,
            buildings: state.buildings,
          });
          if (!placement.allowed) {
            return { building: displayDef, status: 'red', reason: placement.reason };
          }
          if (
            def.maxCount !== null &&
            state.buildings.filter((b) => b.buildingId === def.id).length >= def.maxCount
          ) {
            return { building: displayDef, status: 'red', reason: `Limit ${def.maxCount} reached.` };
          }
          const reqWorkers = getBuildingWorkersRequired(def.id, previewTier, 1);
          if (freeUnits.builder < def.buildersRequired && !state.testMode) {
            return {
              building: displayDef,
              status: 'red',
              reason: `Needs ${def.buildersRequired} free Builder (train at Barracks).`,
            };
          }
          if (popUsed + reqWorkers > maxPop && !state.testMode) {
            return {
              building: displayDef,
              status: 'red',
              reason: `Needs ${reqWorkers} free population slot.`,
            };
          }
          if (!state.testMode && !hasEnoughResources(state.inventory, tierCfg.cost)) {
            return {
              building: displayDef,
              status: 'grey',
              reason: 'Insufficient resources.',
            };
          }
          return { building: displayDef, status: 'ready', reason: null };
        });
    },
    [
      territory,
      state.territoryFog,
      state.buildings,
      state.unlockedTechs,
      state.unlockedBlueprints,
      state.inventory,
      state.isAbandoned,
      state.testMode,
      mainBuilding,
      freeUnits.builder,
      popUsed,
      maxPop,
    ],
  );

  const startBuildBuilding = useCallback(
    ({ buildingId, x, y, targetTier = null }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const def = BUILDINGS[buildingId];
        if (!def || !def.buildable) return prev;
        const isTestMode = Boolean(prev.testMode);
        const idx = y * territory.size + x;
        const tile = territory.tiles[idx];
        if (!tile?.buildable || prev.territoryFog[idx] !== 1) return prev;
        if (prev.buildings.some((b) => b.x === x && b.y === y)) return prev;

        const main = prev.buildings.find((b) => b.buildingId === 'main');
        const perm = canBuildOrUpgradeBuilding({
          buildingId,
          currentLevel: 0,
          targetLevel: 1,
          targetTier,
          mainTier: main.tier,
          unlockedTechs: prev.unlockedTechs,
          unlockedBlueprints: prev.unlockedBlueprints ?? [],
        });
        if (!perm.allowed) return prev;
        const tierCfg = getBuildingTierConfig(buildingId, perm.spawnTier);

        const placement = validateBuildingPlacement({
          buildingId,
          x,
          y,
          territory,
          buildings: prev.buildings,
        });
        if (!placement.allowed) return prev;
        if (
          def.maxCount !== null &&
          prev.buildings.filter((b) => b.buildingId === buildingId).length >= def.maxCount
        ) {
          return prev;
        }

        if (isTestMode) {
          const instanceId = `${buildingId}-${prev.nextSeq}`;
          const newBuilding = {
            instanceId,
            buildingId,
            x,
            y,
            tier: perm.spawnTier,
            level: 1,
            status: 'active',
            condition: 100,
            graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
            ...(def.autoCraftSlotsPerLevel > 0 ? { autoRecipes: [] } : {}),
            arrivesAtMs: null,
            completedAtMs: null,
          };
          const coordKey = `${x},${y}`;
          let nextTileDetails = initializeAreaTileDeposits(
            newBuilding,
            territory,
            prev.tileDetails ?? {},
          );
          const nextDetail = { ...(nextTileDetails[coordKey] ?? {}) };
          if ((buildingId === 'crop_field' || buildingId === 'greenhouse') && !nextDetail.cropPlot) {
            nextDetail.cropPlot = createEmptyCropPlot();
          } else if (buildingId === 'orchard' && !nextDetail.orchardPlot) {
            nextDetail.orchardPlot = createEmptyOrchardPlot();
          } else if (buildingId === 'apiary' && nextDetail.apiaryHives === undefined) {
            nextDetail.apiaryHives = 0;
          }
          nextTileDetails = { ...nextTileDetails, [coordKey]: nextDetail };
          const newLogs = [];
          const revealed = revealTerritoryBorderOnReturn({
            territoryFog: new Uint8Array(prev.territoryFog),
            continentFog: new Uint8Array(prev.continentFog),
            territorySize: prev.territorySize,
            continentSize: prev.continentSize,
            x,
            y,
            spawnTile,
            newLogs,
          });
          return {
            ...prev,
            nextSeq: prev.nextSeq + 1,
            buildings: [...prev.buildings, newBuilding],
            tileDetails: nextTileDetails,
            territoryFog: Array.from(revealed.territoryFog),
            continentFog: Array.from(revealed.continentFog),
            logs: [`Test Mode: Instantly built ${tierCfg.name} at (${x}, ${y}).`, ...newLogs, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
          };
        }

        const busyBuilders = prev.tasks
          .filter(
            (t) =>
              t.kind === 'build' ||
              t.kind === 'upgrade' ||
              t.kind === 'upgrade_main' ||
              t.kind === 'upgrade_tier' ||
              t.kind === 'upgrade_wall' ||
              t.kind === 'promote_capital',
          )
          .reduce((s, t) => s + (t.buildersUsed ?? 1), 0);
        if ((prev.units.builder ?? 0) - busyBuilders < def.buildersRequired) return prev;

        const curMaxPop = Math.max(
          0,
          calculateMaxPopulation(prev.buildings) - (prev.starvationPopLoss ?? 0),
        );
        const curPopUsed = calculatePopUsed({
          units: prev.units,
          buildings: prev.buildings,
          tasks: prev.tasks,
        });
        const reqWorkers = getBuildingWorkersRequired(buildingId, perm.spawnTier, 1);
        if (curPopUsed + reqWorkers > curMaxPop) return prev;
        if (!hasEnoughResources(prev.inventory, tierCfg.cost)) return prev;

        const timing = calculateBuildTimestamps({
          from: { x: main.x, y: main.y },
          to: { x, y },
          buildingId,
          tier: perm.spawnTier,
          nowMs: prev.virtualTimeMs,
          unlockedTechs: prev.unlockedTechs,
          activeMythicSteel: prev.activeMythicSteel ?? null,
          isCapital: Boolean(prev.isCapital),
          efficiencyPenalty: prev.efficiencyPenalty ?? 0,
          travelSpeedMult: getDispatchTravelMult(prev, spawnTile),
        });

        const instanceId = `${buildingId}-${prev.nextSeq}`;
        const newBuilding = {
          instanceId,
          buildingId,
          x,
          y,
          tier: perm.spawnTier,
          level: 1,
          status: 'constructing',
          condition: 100,
          graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
          ...(def.autoCraftSlotsPerLevel > 0 ? { autoRecipes: [] } : {}),
          arrivesAtMs: timing.arrivesAtMs,
          completedAtMs: timing.completedAtMs,
        };

        const task = {
          id: `bld-${prev.nextSeq}`,
          kind: 'build',
          buildingId,
          instanceId,
          x,
          y,
          targetTier: perm.spawnTier,
          targetLevel: 1,
          buildersUsed: def.buildersRequired,
          cost: { ...tierCfg.cost },
          startedAtMs: prev.virtualTimeMs,
          arrivesAtMs: timing.arrivesAtMs,
          completedAtMs: timing.completedAtMs,
          returnsAtMs: timing.builderAvailableAtMs,
          resolvedBuild: false,
        };

        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          inventory: spendResources(prev.inventory, tierCfg.cost),
          buildings: [...prev.buildings, newBuilding],
          tasks: [...prev.tasks, task],
          logs: [`Started building ${tierCfg.name} at (${x}, ${y}).`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState, territory, spawnTile],
  );

  const startUpgradeBuilding = useCallback(
    (instanceId) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const target = prev.buildings.find((b) => b.instanceId === instanceId);
        const hasPendingUpgrade = prev.tasks.some(
          (t) =>
            (t.kind === 'upgrade' || t.kind === 'upgrade_tier' || t.kind === 'upgrade_main') &&
            t.instanceId === instanceId,
        );
        if (!target || target.status !== 'active' || hasPendingUpgrade) return prev;
        const def = BUILDINGS[target.buildingId];
        const main = prev.buildings.find((b) => b.buildingId === 'main');
        const nextLevel = target.level + 1;
        const perm = canBuildOrUpgradeBuilding({
          buildingId: target.buildingId,
          currentLevel: target.level,
          targetLevel: nextLevel,
          buildingTier: target.tier,
          mainTier: main.tier,
          unlockedTechs: prev.unlockedTechs,
          unlockedBlueprints: prev.unlockedBlueprints ?? [],
        });
        if (!perm.allowed) return prev;
        const isTestMode = Boolean(prev.testMode);

        if (isTestMode) {
          return {
            ...prev,
            buildings: prev.buildings.map((b) =>
              b.instanceId === instanceId
                ? {
                    ...b,
                    level: nextLevel,
                    status: 'active',
                    condition: 100,
                    graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
                  }
                : b,
            ),
            logs: [`Test Mode: Instantly upgraded ${def.name} to Lv ${nextLevel}.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
          };
        }

        const targetTier = target.tier ?? def.tier;
        const upgradeCost = calculateLevelUpgradeCost(target.buildingId, targetTier, nextLevel);
        if (!hasEnoughResources(prev.inventory, upgradeCost)) return prev;

        const workerDelta =
          getBuildingWorkersRequired(target.buildingId, targetTier, nextLevel) -
          getBuildingWorkersRequired(target.buildingId, targetTier, target.level ?? 1);
        if (workerDelta > 0) {
          const curMaxPop = Math.max(
            0,
            calculateMaxPopulation(prev.buildings) - (prev.starvationPopLoss ?? 0),
          );
          const curPopUsed = calculatePopUsed({
            units: prev.units,
            buildings: prev.buildings,
            tasks: prev.tasks,
          });
          if (curPopUsed + workerDelta > curMaxPop) return prev;
        }

        const busyBuilders = prev.tasks
          .filter(
            (t) =>
              t.kind === 'build' ||
              t.kind === 'upgrade' ||
              t.kind === 'upgrade_main' ||
              t.kind === 'upgrade_tier' ||
              t.kind === 'upgrade_wall' ||
              t.kind === 'promote_capital',
          )
          .reduce((s, t) => s + (t.buildersUsed ?? 1), 0);
        const buildersNeeded = Math.max(1, def.buildersRequired);
        if ((prev.units.builder ?? 0) - busyBuilders < buildersNeeded) return prev;

        const timing = calculateBuildTimestamps({
          from: { x: main.x, y: main.y },
          to: { x: target.x, y: target.y },
          buildingId: target.buildingId,
          tier: targetTier,
          buildTimeHours: calculateLevelUpgradeTimeHours(target.buildingId, targetTier, nextLevel),
          nowMs: prev.virtualTimeMs,
          unlockedTechs: prev.unlockedTechs,
          activeMythicSteel: prev.activeMythicSteel ?? null,
          isCapital: Boolean(prev.isCapital),
          efficiencyPenalty: prev.efficiencyPenalty ?? 0,
          travelSpeedMult: getDispatchTravelMult(prev, spawnTile),
        });

        const task = {
          id: `upg-${prev.nextSeq}`,
          kind: 'upgrade',
          buildingId: target.buildingId,
          instanceId,
          x: target.x,
          y: target.y,
          targetLevel: nextLevel,
          buildersUsed: buildersNeeded,
          cost: upgradeCost,
          startedAtMs: prev.virtualTimeMs,
          arrivesAtMs: timing.arrivesAtMs,
          completedAtMs: timing.completedAtMs,
          returnsAtMs: timing.builderAvailableAtMs,
          resolvedUpgrade: false,
        };

        // Keep existing buildings active during upgrades so storage, housing, and workshops remain usable.
        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          inventory: spendResources(prev.inventory, upgradeCost),
          tasks: [...prev.tasks, task],
          logs: [`Upgrading ${def.name} to Lv ${nextLevel}.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState, spawnTile],
  );

  const changeMainTier = useCallback(
    (targetTier) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const main = prev.buildings.find((b) => b.buildingId === 'main');
        const hasPendingUpgrade = prev.tasks.some(
          (t) =>
            (t.kind === 'upgrade' || t.kind === 'upgrade_tier' || t.kind === 'upgrade_main') &&
            t.instanceId === main?.instanceId,
        );
        if (!main || main.status !== 'active' || hasPendingUpgrade) return prev;
        const isTestMode = Boolean(prev.testMode);
        const rule = getMainTierChangeRule({
          currentMainTier: main.tier,
          targetMainTier: targetTier,
          unlockedTechs: prev.unlockedTechs,
          hasExistingCapital,
        });
        if (!rule.allowed) return prev;

        if (rule.isFree || isTestMode) {
          return {
            ...prev,
            buildings: prev.buildings.map((b) =>
              b.buildingId === 'main'
                ? {
                    ...b,
                    tier: targetTier,
                    condition: 100,
                    graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
                  }
                : b,
            ),
            logs: [
              isTestMode && !rule.isFree
                ? `Test Mode: Instantly upgraded Main to Tier ${targetTier} (${rule.targetAge}).`
                : `Main downgraded for free to Tier ${targetTier} (${rule.targetAge}).`,
              ...prev.logs,
            ].slice(0, MAX_VILLAGE_LOGS),
          };
        }

        if (!hasEnoughResources(prev.inventory, rule.cost)) return prev;
        const busyBuilders = prev.tasks
          .filter(
            (t) =>
              t.kind === 'build' ||
              t.kind === 'upgrade' ||
              t.kind === 'upgrade_main' ||
              t.kind === 'upgrade_tier' ||
              t.kind === 'upgrade_wall' ||
              t.kind === 'promote_capital',
          )
          .reduce((s, t) => s + (t.buildersUsed ?? 1), 0);
        if ((prev.units.builder ?? 0) - busyBuilders < rule.buildersRequired) return prev;

        const mainTiming = calculateBuildTimestamps({
          from: { x: main.x, y: main.y },
          to: { x: main.x, y: main.y },
          buildingId: 'main',
          tier: targetTier,
          buildTimeHours: rule.buildTimeHours,
          nowMs: prev.virtualTimeMs,
          unlockedTechs: prev.unlockedTechs,
          activeMythicSteel: prev.activeMythicSteel ?? null,
          isCapital: Boolean(prev.isCapital),
          efficiencyPenalty: prev.efficiencyPenalty ?? 0,
        });
        const completedAtMs = mainTiming.completedAtMs;

        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          inventory: spendResources(prev.inventory, rule.cost),
          tasks: [
            ...prev.tasks,
            {
              id: `tier-${prev.nextSeq}`,
              kind: 'upgrade_main',
              buildingId: 'main',
              instanceId: main.instanceId,
              targetTier,
              buildersUsed: rule.buildersRequired,
              cost: { ...rule.cost },
              startedAtMs: prev.virtualTimeMs,
              arrivesAtMs: prev.virtualTimeMs,
              completedAtMs,
              returnsAtMs: completedAtMs,
              resolvedTier: false,
            },
          ],
          logs: [`Started Main Tier ${targetTier} (${rule.targetAge}) upgrade.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState, hasExistingCapital],
  );

  const startCraftRecipe = useCallback(
    ({ buildingInstanceId, recipeId, quantity = 1, slotPreferences = {} }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const building = prev.buildings.find((b) => b.instanceId === buildingInstanceId);
        const recipe = RECIPES[recipeId];
        if (!building || building.status !== 'active' || (building.condition ?? 100) <= 0 || !recipe) return prev;
        const bldDef = BUILDINGS[building.buildingId];
        const allowedRecipe =
          bldDef?.craftsRecipes?.includes(recipeId) || recipe.buildingId === building.buildingId;
        if (!allowedRecipe) return prev;
        if ((recipe.minBuildingTier ?? 1) > (building.tier ?? 1)) return prev;
        if (recipe.requiredTech && !prev.unlockedTechs.includes(recipe.requiredTech)) return prev;
        const isTestMode = Boolean(prev.testMode);
        const batchQty = Math.max(1, Math.floor(Number(quantity) || 1));

        const resolved = isTestMode
          ? {
              canCraft: true,
              ...getDefaultSlotDisplayInputs(recipe, batchQty, slotPreferences),
            }
          : resolveRecipeInputs({
              recipe,
              inventory: prev.inventory,
              water: prev.water ?? 0,
              quantity: batchQty,
              slotPreferences,
            });
        if (!isTestMode && !resolved.canCraft) return prev;

        const scaledInputs = resolved.inputs;
        const waterCost = resolved.waterCost;
        const scaledOutputs = resolved.outputs;
        const unitCost = scaleCostMap(scaledInputs, 1 / batchQty);
        const unitWater = waterCost / batchQty;
        const unitOutputs = scaleCostMap(scaledOutputs, 1 / batchQty);

        if (isTestMode) {
          const added = addItemsToSplitStorage(prev.inventory, scaledOutputs, prev.buildings);
          const nextCraftedCounts = { ...prev.craftedCounts };
          for (const [itemId, q] of Object.entries(scaledOutputs)) {
            nextCraftedCounts[itemId] = (nextCraftedCounts[itemId] ?? 0) + q;
          }
          const nextTechs = [...prev.unlockedTechs];
          const extraLogs = [];
          if (recipe.unlocksTech && !nextTechs.includes(recipe.unlocksTech)) {
            if (
              isTechTriggerSatisfied(recipe.unlocksTech, {
                builtBuildings: prev.buildings,
                craftedCounts: nextCraftedCounts,
                unlockedBlueprints: prev.unlockedBlueprints ?? [],
              })
            ) {
              nextTechs.push(recipe.unlocksTech);
              extraLogs.push(`Discovered ${TECHNOLOGIES[recipe.unlocksTech].name} trigger!`);
            }
          }
          return {
            ...prev,
            inventory: added.inventory,
            craftedCounts: nextCraftedCounts,
            unlockedTechs: nextTechs,
            logs: [
              `Test Mode: Instantly crafted ${batchQty > 1 ? `${batchQty}x ` : ''}${recipe.name}.`,
              ...extraLogs,
              ...prev.logs,
            ].slice(0, MAX_VILLAGE_LOGS),
          };
        }

        const craftHours = calculateScaledActionHours({
          baseHours: recipe.craftTimeHours ?? 0.5,
          buildingTier: building.tier ?? 1,
          minTier: recipe.minBuildingTier ?? bldDef?.tier ?? 1,
          buildingLevel: building.level ?? 1,
          isCapital: Boolean(prev.isCapital),
        });
        const efficiencyMult = Math.max(0.2, 1 - (prev.efficiencyPenalty ?? 0));
        const singleDurationMs = Math.max(
          1,
          Math.round((craftHours / efficiencyMult) * REAL_MS_PER_INGAME_HOUR),
        );
        const craftLines = getBuildingCraftLines(building.buildingId, building.tier ?? 1);
        let nextTasks;
        const seqBox = { next: prev.nextSeq };
        const canMergePerUnit =
          areResourceMapsEqual(
            scaleCostMap(unitCost, batchQty),
            scaledInputs,
          ) &&
          Number.isInteger(unitWater) &&
          Object.values(unitCost).every(Number.isInteger) &&
          Object.values(unitOutputs).every(Number.isInteger);

        if (craftLines > 1) {
          const lastQueuedIdx = prev.tasks.findLastIndex(
            (t) =>
              t.kind === 'craft' &&
              !t.resolvedCraft &&
              t.buildingInstanceId === buildingInstanceId &&
              t.craftState === 'queued',
          );
          const lastQueued = lastQueuedIdx >= 0 ? prev.tasks[lastQueuedIdx] : null;
          let workingTasks;
          if (
            lastQueued &&
            lastQueued.recipeId === recipeId &&
            canMergePerUnit &&
            areResourceMapsEqual(lastQueued.unitCost, unitCost) &&
            areResourceMapsEqual(lastQueued.unitOutputs, unitOutputs) &&
            (lastQueued.unitWaterCost ?? 0) === unitWater
          ) {
            const merged = {
              ...lastQueued,
              quantity: (lastQueued.quantity ?? 1) + batchQty,
              unitCost: lastQueued.unitCost ?? { ...unitCost },
              unitWaterCost: lastQueued.unitWaterCost ?? unitWater,
              unitOutputs: lastQueued.unitOutputs ?? { ...unitOutputs },
              cost: mergeCostMaps(lastQueued.cost, scaledInputs),
              waterSpent: (lastQueued.waterSpent ?? 0) + waterCost,
              outputs: mergeCostMaps(lastQueued.outputs, scaledOutputs),
              singleDurationMs: lastQueued.singleDurationMs ?? singleDurationMs,
            };
            workingTasks = prev.tasks.map((t, idx) => (idx === lastQueuedIdx ? merged : t));
          } else {
            workingTasks = [
              ...prev.tasks,
              {
                id: `craft-${seqBox.next++}`,
                kind: 'craft',
                craftState: 'queued',
                buildingInstanceId,
                recipeId,
                quantity: batchQty,
                unitCost: { ...unitCost },
                unitWaterCost: unitWater,
                unitOutputs: { ...unitOutputs },
                cost: scaledInputs,
                waterSpent: waterCost,
                outputs: scaledOutputs,
                singleDurationMs,
                startedAtMs: prev.virtualTimeMs + 1,
                currentItemStartedAtMs: prev.virtualTimeMs + 1,
                nextItemCompletedAtMs: prev.virtualTimeMs + 1 + singleDurationMs,
                completedAtMs: prev.virtualTimeMs + 1 + batchQty * singleDurationMs,
                resolvedCraft: false,
              },
            ];
          }
          nextTasks = refillMultiLineCraftSlots(
            workingTasks,
            prev.buildings,
            prev.virtualTimeMs,
            seqBox,
          );
        } else {
          const { lastTaskIndex, lastTask, queueTailMs } = getBuildingWorkQueueTail(
            prev.tasks,
            buildingInstanceId,
            prev.virtualTimeMs,
          );

          if (
            lastTask &&
            lastTask.kind === 'craft' &&
            lastTask.recipeId === recipeId &&
            canMergePerUnit &&
            areResourceMapsEqual(lastTask.unitCost, unitCost) &&
            areResourceMapsEqual(lastTask.unitOutputs, unitOutputs) &&
            (lastTask.unitWaterCost ?? 0) === unitWater
          ) {
            const updated = {
              ...lastTask,
              quantity: (lastTask.quantity ?? 1) + batchQty,
              unitCost: lastTask.unitCost ?? { ...unitCost },
              unitWaterCost: lastTask.unitWaterCost ?? unitWater,
              unitOutputs: lastTask.unitOutputs ?? { ...unitOutputs },
              cost: mergeCostMaps(lastTask.cost, scaledInputs),
              waterSpent: (lastTask.waterSpent ?? 0) + waterCost,
              outputs: mergeCostMaps(lastTask.outputs, scaledOutputs),
              singleDurationMs: lastTask.singleDurationMs ?? singleDurationMs,
              completedAtMs: lastTask.completedAtMs + batchQty * singleDurationMs,
            };
            nextTasks = prev.tasks.map((t, idx) => (idx === lastTaskIndex ? updated : t));
          } else {
            nextTasks = [
              ...prev.tasks,
              {
                id: `craft-${seqBox.next++}`,
                kind: 'craft',
                buildingInstanceId,
                recipeId,
                quantity: batchQty,
                unitCost: { ...unitCost },
                unitWaterCost: unitWater,
                unitOutputs: { ...unitOutputs },
                cost: scaledInputs,
                waterSpent: waterCost,
                outputs: scaledOutputs,
                singleDurationMs,
                startedAtMs: queueTailMs,
                currentItemStartedAtMs: queueTailMs,
                nextItemCompletedAtMs: queueTailMs + singleDurationMs,
                completedAtMs: queueTailMs + batchQty * singleDurationMs,
                resolvedCraft: false,
              },
            ];
          }
        }
        const nextSeq = seqBox.next;

        return {
          ...prev,
          nextSeq,
          inventory: spendResources(prev.inventory, scaledInputs),
          water: prev.water - waterCost,
          tasks: nextTasks,
          logs: [
            `Queued ${batchQty > 1 ? `${batchQty}x ` : ''}${recipe.name}.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const startResearchTech = useCallback(
    ({ buildingInstanceId, techId }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const building = prev.buildings.find((b) => b.instanceId === buildingInstanceId);
        const tech = TECHNOLOGIES[techId];
        if (!building || building.status !== 'active' || (building.condition ?? 100) <= 0 || !tech) return prev;
        if (prev.unlockedTechs.includes(techId)) return prev;
        if (prev.tasks.some((t) => t.kind === 'research' && t.techId === techId && !t.resolvedResearch)) {
          return prev;
        }
        if (!BUILDINGS[building.buildingId]?.researchesTechs?.includes(techId)) return prev;
        if ((AGE_TIERS[tech.age] ?? 1) > (building.tier ?? 1)) return prev;
        if (!tech.prerequisites.every((p) => prev.unlockedTechs.includes(p))) return prev;
        if (
          !isTechTriggerSatisfied(techId, {
            builtBuildings: prev.buildings,
            craftedCounts: prev.craftedCounts,
            unlockedBlueprints: prev.unlockedBlueprints ?? [],
          })
        ) {
          return prev;
        }
        const isTestMode = Boolean(prev.testMode);
        if (!isTestMode && !hasEnoughResources(prev.inventory, tech.cost)) return prev;

        if (isTestMode) {
          return {
            ...prev,
            unlockedTechs: prev.unlockedTechs.includes(techId)
              ? prev.unlockedTechs
              : [...prev.unlockedTechs, techId],
            logs: [`Test Mode: Instantly researched ${tech.name}!`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
          };
        }

        const researchHours = calculateScaledActionHours({
          baseHours: tech.researchTimeHours ?? 0.5,
          buildingTier: building.tier ?? 1,
          minTier: AGE_TIERS[tech.age] ?? 1,
          buildingLevel: building.level ?? 1,
          isCapital: Boolean(prev.isCapital),
        });
        const efficiencyMult = Math.max(0.2, 1 - (prev.efficiencyPenalty ?? 0));
        const researchMs = Math.max(
          1,
          Math.round((researchHours / efficiencyMult) * REAL_MS_PER_INGAME_HOUR),
        );
        const { queueTailMs } = getBuildingWorkQueueTail(
          prev.tasks,
          buildingInstanceId,
          prev.virtualTimeMs,
        );

        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          inventory: spendResources(prev.inventory, tech.cost),
          tasks: [
            ...prev.tasks,
            {
              id: `tech-${prev.nextSeq}`,
              kind: 'research',
              buildingInstanceId,
              techId,
              cost: { ...tech.cost },
              startedAtMs: queueTailMs,
              currentItemStartedAtMs: queueTailMs,
              nextItemCompletedAtMs: queueTailMs + researchMs,
              completedAtMs: queueTailMs + researchMs,
              resolvedResearch: false,
            },
          ],
          logs: [`Queued research: ${tech.name}.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const startUpgradeBuildingTier = useCallback(
    (instanceId) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const target = prev.buildings.find((b) => b.instanceId === instanceId);
        const hasPendingUpgrade = prev.tasks.some(
          (t) =>
            (t.kind === 'upgrade' || t.kind === 'upgrade_tier' || t.kind === 'upgrade_main') &&
            t.instanceId === instanceId,
        );
        if (hasPendingUpgrade) return prev;
        const main = prev.buildings.find((b) => b.buildingId === 'main');
        const rule = getBuildingTierUpgradeRule({ building: target, mainTier: main?.tier ?? 1 });
        if (!rule.allowed) return prev;
        const isTestMode = Boolean(prev.testMode);
        if (isTestMode) {
          const nextBuildings = prev.buildings.map((b) =>
            b.instanceId === instanceId
              ? {
                  ...b,
                  tier: rule.targetTier,
                  level: 1,
                  status: 'active',
                  condition: 100,
                  graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
                }
              : b,
          );
          const evolvedBld = nextBuildings.find((b) => b.instanceId === instanceId);
          const nextDetails = evolvedBld
            ? initializeAreaTileDeposits(evolvedBld, territory, prev.tileDetails ?? {})
            : prev.tileDetails;
          return {
            ...prev,
            buildings: nextBuildings,
            tileDetails: nextDetails,
            logs: [
              `Test Mode: Instantly evolved ${rule.targetName} to Tier ${rule.targetDisplayTier ?? rule.targetTier}.`,
              ...prev.logs,
            ].slice(0, MAX_VILLAGE_LOGS),
          };
        }
        if (!hasEnoughResources(prev.inventory, rule.cost)) return prev;

        if ((rule.workerDelta ?? 0) > 0) {
          const curMaxPop = Math.max(
            0,
            calculateMaxPopulation(prev.buildings) - (prev.starvationPopLoss ?? 0),
          );
          const curPopUsed = calculatePopUsed({
            units: prev.units,
            buildings: prev.buildings,
            tasks: prev.tasks,
          });
          if (curPopUsed + rule.workerDelta > curMaxPop) return prev;
        }

        const busyBuilders = prev.tasks
          .filter(
            (t) =>
              t.kind === 'build' ||
              t.kind === 'upgrade' ||
              t.kind === 'upgrade_main' ||
              t.kind === 'upgrade_tier' ||
              t.kind === 'upgrade_wall' ||
              t.kind === 'promote_capital',
          )
          .reduce((s, t) => s + (t.buildersUsed ?? 1), 0);
        if ((prev.units.builder ?? 0) - busyBuilders < rule.buildersRequired) return prev;

        const timing = calculateBuildTimestamps({
          from: { x: main.x, y: main.y },
          to: { x: target.x, y: target.y },
          buildingId: target.buildingId,
          tier: rule.targetTier,
          buildTimeHours: rule.buildTimeHours,
          nowMs: prev.virtualTimeMs,
          unlockedTechs: prev.unlockedTechs,
          activeMythicSteel: prev.activeMythicSteel ?? null,
          isCapital: Boolean(prev.isCapital),
          efficiencyPenalty: prev.efficiencyPenalty ?? 0,
          travelSpeedMult: getDispatchTravelMult(prev, spawnTile),
        });

        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          inventory: spendResources(prev.inventory, rule.cost),
          tasks: [
            ...prev.tasks,
            {
              id: `tierbld-${prev.nextSeq}`,
              kind: 'upgrade_tier',
              buildingId: target.buildingId,
              instanceId,
              x: target.x,
              y: target.y,
              targetTier: rule.targetTier,
              buildersUsed: rule.buildersRequired,
              cost: { ...rule.cost },
              startedAtMs: prev.virtualTimeMs,
              arrivesAtMs: timing.arrivesAtMs,
              completedAtMs: timing.completedAtMs,
              returnsAtMs: timing.builderAvailableAtMs,
              resolvedTierReset: false,
            },
          ],
          logs: [
            `Upgrading ${getBuildingTierConfig(target.buildingId, target.tier ?? BUILDINGS[target.buildingId].tier).name} to Tier ${rule.targetDisplayTier ?? rule.targetTier}: ${rule.targetName} (resets Lv 1).`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState, territory, spawnTile],
  );

  const startUpgradeWall = useCallback(() => {
    updateSessionState((prev) => {
      if (prev.isAbandoned || !prev.unlockedTechs.includes('copper_age')) return prev;
      const main = prev.buildings.find((b) => b.buildingId === 'main');
      const wallDef = BUILDINGS.wall;
      const curWall = prev.wall ?? { tier: 2, level: 0, status: 'none' };
      if ((main?.tier ?? 1) < 2 || curWall.status === 'constructing') return prev;

      const isTierReset = curWall.level >= wallDef.maxLevel;
      const targetTier = isTierReset ? curWall.tier + 1 : curWall.tier;
      const targetLevel = isTierReset ? 1 : curWall.level + 1;
      if (targetTier > (main?.tier ?? 1) || targetTier > wallDef.maxTier) return prev;

      const isTestMode = Boolean(prev.testMode);
      if (isTestMode) {
        return {
          ...prev,
          wall: {
            tier: targetTier,
            level: targetLevel,
            status: 'active',
            condition: 100,
            graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
          },
          logs: [
            `Test Mode: Instantly upgraded City Wall to Tier ${targetTier} Lv ${targetLevel}.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      }

      const wallTierCfg = getBuildingTierConfig('wall', targetTier);
      const cost =
        targetLevel === 1
          ? { ...(wallTierCfg.cost ?? wallDef.cost) }
          : calculateLevelUpgradeCost('wall', targetTier, targetLevel);
      if (!hasEnoughResources(prev.inventory, cost)) return prev;

      const busyBuilders = prev.tasks
        .filter(
          (t) =>
            t.kind === 'build' ||
            t.kind === 'upgrade' ||
            t.kind === 'upgrade_main' ||
            t.kind === 'upgrade_tier' ||
            t.kind === 'upgrade_wall' ||
            t.kind === 'promote_capital',
        )
        .reduce((s, t) => s + (t.buildersUsed ?? 1), 0);
      if ((prev.units.builder ?? 0) - busyBuilders < 1) return prev;

      const wallHours =
        targetLevel === 1
          ? (wallTierCfg.buildTimeHours ?? wallDef.buildTimeHours)
          : calculateLevelUpgradeTimeHours('wall', targetTier, targetLevel);
      const wallTiming = calculateBuildTimestamps({
        from: { x: main.x, y: main.y },
        to: { x: main.x, y: main.y },
        buildingId: 'wall',
        tier: targetTier,
        buildTimeHours: wallHours,
        nowMs: prev.virtualTimeMs,
        unlockedTechs: prev.unlockedTechs,
        activeMythicSteel: prev.activeMythicSteel ?? null,
        isCapital: Boolean(prev.isCapital),
        efficiencyPenalty: prev.efficiencyPenalty ?? 0,
      });
      const completedAtMs = wallTiming.completedAtMs;

      return {
        ...prev,
        nextSeq: prev.nextSeq + 1,
        inventory: spendResources(prev.inventory, cost),
        wall: { ...curWall, status: 'constructing' },
        tasks: [
          ...prev.tasks,
          {
            id: `wall-${prev.nextSeq}`,
            kind: 'upgrade_wall',
            targetTier,
            targetLevel,
            buildersUsed: 1,
            cost,
            startedAtMs: prev.virtualTimeMs,
            arrivesAtMs: prev.virtualTimeMs,
            completedAtMs,
            returnsAtMs: completedAtMs,
            resolvedWall: false,
          },
        ],
        logs: [`Constructing City Wall Tier ${targetTier} Lv ${targetLevel}.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
      };
    });
  }, [updateSessionState]);

  const prospectTile = useCallback(
    ({ x, y }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned || prev.territoryFog[y * prev.territorySize + x] !== 1) return prev;
        const tile = territory.tiles[y * prev.territorySize + x];
        if (!tile || tile.isWater) return prev;
        const busyPros = prev.tasks.filter((t) => t.kind === 'prospect').length;
        if ((prev.units.prospector ?? 0) - busyPros < 1) return prev;

        const main = prev.buildings.find((b) => b.buildingId === 'main');
        const timing = calculateUnitActionTimestamps({
          from: { x: main.x, y: main.y },
          to: { x, y },
          unitId: 'prospector',
          unlockedTechs: prev.unlockedTechs,
          activeMythicSteel: prev.activeMythicSteel ?? null,
          nowMs: prev.virtualTimeMs,
          efficiencyPenalty: prev.efficiencyPenalty ?? 0,
          travelSpeedMult: getDispatchTravelMult(prev, spawnTile),
        });

        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          tasks: [
            ...prev.tasks,
            {
              id: `pros-${prev.nextSeq}`,
              kind: 'prospect',
              unitId: 'prospector',
              x,
              y,
              startedAtMs: prev.virtualTimeMs,
              arrivesAtMs: timing.arrivesAtMs,
              completedAtMs: timing.workCompletedAtMs,
              returnsAtMs: timing.returnsAtMs,
              resolvedWork: false,
              resolvedReturn: false,
            },
          ],
          logs: [`Dispatched Prospector to survey (${x}, ${y}).`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState, territory, spawnTile],
  );

  const setMillAutoRecipe = useCallback(
    ({ buildingInstanceId, slotIndex, recipeId }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const target = prev.buildings.find((b) => b.instanceId === buildingInstanceId);
        if (!target || (target.buildingId !== 'windmill' && target.buildingId !== 'watermill')) {
          return prev;
        }
        const slots = Math.max(1, Math.min(BUILDINGS[target.buildingId]?.maxLevel ?? 5, target.level ?? 1));
        if (slotIndex < 0 || slotIndex >= slots) return prev;
        if (recipeId) {
          const rec = RECIPES[recipeId];
          if (!rec || !MILL_ALLOWED_RECIPE_BUILDINGS.includes(rec.buildingId)) {
            return prev;
          }
        }
        const nextAuto = [...(target.autoRecipes ?? [])];
        nextAuto[slotIndex] = recipeId || null;
        return {
          ...prev,
          buildings: prev.buildings.map((b) =>
            b.instanceId === buildingInstanceId ? { ...b, autoRecipes: nextAuto } : b,
          ),
        };
      });
    },
    [updateSessionState],
  );

  const dispatchContinentExpedition = useCallback(
    ({
      toX,
      toY,
      units: reqUnits,
      missionType = 'explore',
      abandonedMainTier = 2,
      depthId = 'outer_ring',
      cargoResources = {},
      targetBuildingInstanceId = null,
      useKnightConquest = true,
    }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned || !continent) return prev;
        const effectiveMissionType =
          missionType === 'war_attack' && isSpyOnlySquad(reqUnits) ? 'spy_mission' : missionType;
        if (
          effectiveMissionType !== 'spy_mission' &&
          effectiveMissionType !== 'war_attack' &&
          !prev.buildings.some((b) => b.buildingId === 'expedition_outpost' && b.status === 'active')
        ) {
          return prev;
        }
        const targetTile = continent.tiles?.[toY * continent.size + toX];
        const unitMythicSteels = prev.unitMythicSteels ?? {};
        const storedFood = calculateTotalStoredFood(prev.inventory, prev.foodCarry ?? 0);
        let plan;
        let extraCost = {};
        let cleanCargo = {};

        const travelSpeedMult = getDispatchTravelMult(prev, spawnTile);
        if (effectiveMissionType === 'colonize') {
          const check = calculateColonizationPlan({
            from: spawnTile,
            to: { x: toX, y: toY },
            targetTile,
            units: reqUnits,
            inventory: prev.inventory,
            storedFood,
            water: prev.water ?? 0,
            nowMs: prev.virtualTimeMs,
            efficiencyPenalty: prev.efficiencyPenalty ?? 0,
            travelSpeedMult,
          });
          if (!check.allowed || !check.plan) return prev;
          plan = check.plan;
          extraCost = COLONY_STARTER_COST;
        } else if (effectiveMissionType === 'conquer_abandoned') {
          const check = calculateConquerAbandonedPlan({
            from: spawnTile,
            to: { x: toX, y: toY },
            units: reqUnits,
            abandonedMainTier,
            unitTiers: prev.unitTiers ?? DEFAULT_UNIT_TIERS,
            unitGear: prev.unitGear ?? {},
            storedFood,
            water: prev.water ?? 0,
            nowMs: prev.virtualTimeMs,
            efficiencyPenalty: prev.efficiencyPenalty ?? 0,
            travelSpeedMult,
          });
          if (!check.allowed || !check.plan) return prev;
          plan = check.plan;
        } else if (effectiveMissionType === 'obelisk') {
          if (!targetTile?.isObelisk) return prev;
          const check = calculateObeliskExpeditionPlan({
            from: spawnTile,
            to: { x: toX, y: toY },
            depthId,
            units: reqUnits,
            unitTiers: prev.unitTiers ?? DEFAULT_UNIT_TIERS,
            unitGear: prev.unitGear ?? {},
            unitMythicSteels,
            storedFood,
            water: prev.water ?? 0,
            nowMs: prev.virtualTimeMs,
            efficiencyPenalty: prev.efficiencyPenalty ?? 0,
            travelSpeedMult,
          });
          if (!check.allowed || !check.plan) return prev;
          plan = check.plan;
        } else if (effectiveMissionType === 'support') {
          if (toX === spawnTile.x && toY === spawnTile.y) return prev;
          const check = calculateSupportPlan({
            from: spawnTile,
            to: { x: toX, y: toY },
            units: reqUnits,
            unitMythicSteels,
            storedFood,
            water: prev.water ?? 0,
            nowMs: prev.virtualTimeMs,
            efficiencyPenalty: prev.efficiencyPenalty ?? 0,
            travelSpeedMult,
          });
          if (!check.allowed || !check.plan) return prev;
          plan = check.plan;
        } else if (effectiveMissionType === 'spy_mission') {
          if (toX === spawnTile.x && toY === spawnTile.y) return prev;
          const check = calculateSpyMissionPlan({
            from: spawnTile,
            to: { x: toX, y: toY },
            spies: reqUnits.spy ?? 0,
            storedFood,
            water: prev.water ?? 0,
            nowMs: prev.virtualTimeMs,
            efficiencyPenalty: prev.efficiencyPenalty ?? 0,
            travelSpeedMult,
          });
          if (!check.allowed || !check.plan) return prev;
          plan = check.plan;
        } else if (effectiveMissionType === 'war_attack') {
          if (toX === spawnTile.x && toY === spawnTile.y) return prev;
          const check = calculateWarAttackPlan({
            from: spawnTile,
            to: { x: toX, y: toY },
            units: reqUnits,
            unitTiers: prev.unitTiers ?? DEFAULT_UNIT_TIERS,
            unitGear: prev.unitGear ?? {},
            unitMythicSteels,
            unlockedTechs: prev.unlockedTechs ?? [],
            storedFood,
            water: prev.water ?? 0,
            nowMs: prev.virtualTimeMs,
            efficiencyPenalty: prev.efficiencyPenalty ?? 0,
            travelSpeedMult,
          });
          if (!check.allowed || !check.plan) return prev;
          plan = check.plan;
        } else if (effectiveMissionType === 'send_resources') {
          if (toX === spawnTile.x && toY === spawnTile.y) return prev;
          const check = calculateSendResourcesPlan({
            from: spawnTile,
            to: { x: toX, y: toY },
            units: reqUnits,
            unitMythicSteels,
            unlockedTechs: prev.unlockedTechs ?? [],
            cargoResources,
            inventory: prev.inventory,
            storedFood,
            water: prev.water ?? 0,
            nowMs: prev.virtualTimeMs,
            efficiencyPenalty: prev.efficiencyPenalty ?? 0,
            travelSpeedMult,
          });
          if (!check.allowed || !check.plan) return prev;
          plan = check.plan;
          extraCost = check.cargoResources;
          cleanCargo = check.cargoResources;
        } else {
          plan = calculateContinentExpeditionPlan({
            from: spawnTile,
            to: { x: toX, y: toY },
            units: reqUnits,
            unitMythicSteels,
            unlockedTechs: prev.unlockedTechs ?? [],
            nowMs: prev.virtualTimeMs,
            efficiencyPenalty: prev.efficiencyPenalty ?? 0,
            travelSpeedMult,
          });
        }

        if ((prev.water ?? 0) < plan.waterNeeded) return prev;
        if (!hasEnoughResources(prev.inventory, extraCost)) return prev;

        const afterCostInv = spendResources(prev.inventory, extraCost);
        const feed = consumeStoredFoodFEFO({
          inventory: afterCostInv,
          foodCarry: prev.foodCarry ?? 0,
          foodNeeded: plan.foodNeeded,
          buildings: prev.buildings,
        });
        if (feed.isStarving) return prev;

        const busy = calculateBusyUnits(prev.tasks, prev.marketEscrows, prev.deployedSupport);
        for (const [uId, qty] of Object.entries(reqUnits ?? {})) {
          if (qty <= 0) continue;
          if ((prev.units[uId] ?? 0) - (busy[uId] ?? 0) < qty) return prev;
        }

        const supportId = effectiveMissionType === 'support' ? `sup-${prev.nextSeq}` : null;
        const missionLabel =
          effectiveMissionType === 'colonize'
            ? 'Colonization expedition'
            : effectiveMissionType === 'conquer_abandoned'
              ? 'Abandoned Village assault'
              : effectiveMissionType === 'obelisk'
                ? `Obelisk (${OBELISK_DEPTHS[depthId]?.name ?? depthId}) expedition`
                : effectiveMissionType === 'support'
                  ? 'Support garrison'
                  : effectiveMissionType === 'send_resources'
                    ? 'Resource convoy'
                    : effectiveMissionType === 'spy_mission'
                      ? 'Spy mission'
                      : effectiveMissionType === 'war_attack'
                        ? 'Siege attack'
                        : 'Continent expedition';

        const expId = `exp-${prev.nextSeq}`;
        const isTransitManaged =
          Boolean(mode && seed) &&
          ['war_attack', 'spy_mission', 'send_resources', 'support'].includes(effectiveMissionType);

        if (isTransitManaged) {
          const activeSpeed = Math.max(1, fixedSpeedFactor ?? prev.speedFactor ?? 6);
          const nowRealMs = Date.now();
          const oneWayVirtualMs = Math.max(0, (plan.arrivesAtMs ?? prev.virtualTimeMs) - prev.virtualTimeMs);
          const roundTripVirtualMs = Math.max(
            oneWayVirtualMs,
            (plan.returnsAtMs ?? plan.arrivesAtMs ?? prev.virtualTimeMs) - prev.virtualTimeMs,
          );
          const arrivesAtRealMs = nowRealMs + Math.round(oneWayVirtualMs / (activeSpeed / 6));
          const returnsAtRealMs = nowRealMs + Math.round(roundTripVirtualMs / (activeSpeed / 6));
          const toKey = resolveVillageStorageKey(mode, seed, toX, toY);

          enqueueContinentTransit({
            mode,
            seed,
            entry: {
              id: `${storageKey}|${expId}|${prev.virtualTimeMs}`,
              taskId: expId,
              missionType: effectiveMissionType,
              supportId,
              fromKey: storageKey,
              toKey,
              fromX: spawnTile.x,
              fromY: spawnTile.y,
              toX,
              toY,
              senderUsername: prev.ownerUsername ?? username ?? 'User',
              units: { ...reqUnits },
              unitTiers: { ...(prev.unitTiers ?? DEFAULT_UNIT_TIERS) },
              unitGear: { ...(prev.unitGear ?? {}) },
              unitMythicSteels: { ...unitMythicSteels },
              unlockedTechs: [...(prev.unlockedTechs ?? [])],
              cargoResources: effectiveMissionType === 'send_resources' ? cleanCargo : null,
              targetBuildingInstanceId:
                effectiveMissionType === 'war_attack' ? targetBuildingInstanceId : null,
              useKnightConquest: effectiveMissionType === 'war_attack' ? useKnightConquest : false,
              startedAtMs: prev.virtualTimeMs,
              arrivesAtVirtualMs: plan.arrivesAtMs,
              returnsAtVirtualMs: plan.returnsAtMs,
              arrivesAtRealMs,
              returnsAtRealMs,
            },
          });
        }

        if (effectiveMissionType === 'war_attack') {
          callbacksRef.current.onRegisterIncomingAttack?.({
            id: expId,
            fromX: spawnTile.x,
            fromY: spawnTile.y,
            toX,
            toY,
            attackerUsername: prev.ownerUsername ?? 'User',
            missionType: 'war_attack',
            arrivesAtMs: plan.arrivesAtMs,
          });
        }

        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          inventory: feed.inventory,
          foodCarry: feed.foodCarry,
          water: prev.water - plan.waterNeeded,
          tasks: [
            ...prev.tasks,
            {
              id: expId,
              kind: 'expedition',
              missionType: effectiveMissionType,
              transitManaged: isTransitManaged,
              obeliskDepth: effectiveMissionType === 'obelisk' ? depthId : null,
              supportId,
              cargoResources: effectiveMissionType === 'send_resources' ? cleanCargo : null,
              targetBuildingInstanceId:
                effectiveMissionType === 'war_attack' ? targetBuildingInstanceId : null,
              useKnightConquest: effectiveMissionType === 'war_attack' ? useKnightConquest : false,
              units: { ...reqUnits },
              toX,
              toY,
              cost: extraCost,
              waterSpent: plan.waterNeeded,
              foodSpent: plan.foodNeeded,
              startedAtMs: prev.virtualTimeMs,
              arrivesAtMs: plan.arrivesAtMs,
              completedAtMs: plan.completedAtMs ?? plan.arrivesAtMs,
              returnsAtMs: plan.returnsAtMs,
              resolvedArrive: false,
              resolvedWork: false,
              resolvedReturn: false,
            },
          ],
          logs: [
            `Sent ${missionLabel} to (${toX}, ${toY}) with ${plan.foodNeeded} rations.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState, continent, spawnTile, fixedSpeedFactor, mode, seed, storageKey, username],
  );

  const depositSeedReserve = useCallback(
    ({ itemId, amount = 10 }) => {
      updateSessionState((prev) => {
        const validSeed = Object.values(CROPS).some((c) => c.seedItemId === itemId);
        if (prev.isAbandoned || !validSeed) return prev;
        const cap = calculateFarmSeedCapacity(prev.buildings);
        const curUsed = Object.values(prev.seedReserve ?? {}).reduce((s, q) => s + (q ?? 0), 0);
        const avail = prev.inventory[itemId] ?? 0;
        const moveQty = Math.min(avail, Math.max(0, cap - curUsed), Math.floor(amount));
        if (moveQty <= 0) return prev;

        const nextInv = spendResources(prev.inventory, { [itemId]: moveQty });
        if (nextInv[itemId] <= 0) delete nextInv[itemId];

        return {
          ...prev,
          inventory: nextInv,
          seedReserve: {
            ...(prev.seedReserve ?? {}),
            [itemId]: (prev.seedReserve?.[itemId] ?? 0) + moveQty,
          },
          logs: [`Stored ${moveQty} ${RESOURCES[itemId]?.name ?? itemId} in Farm Seed Vault.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const plantCropPlotAction = useCallback(
    ({ x, y, cropId, count = null }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const crop = CROPS[cropId];
        if (!crop) return prev;
        const fieldBld = prev.buildings.find(
          (b) =>
            (b.buildingId === 'crop_field' || b.buildingId === 'greenhouse') &&
            b.x === x &&
            b.y === y &&
            b.status === 'active',
        );
        if (!fieldBld) return prev;
        const key = `${x},${y}`;
        const detail = prev.tileDetails?.[key] ?? {};
        const fromInv = prev.inventory[crop.seedItemId] ?? 0;
        const result = plantCropPlot({
          plot: detail.cropPlot,
          cropId,
          count,
          availableSeedQty: fromInv,
          buildingTier: fieldBld.tier ?? 2,
          buildingId: fieldBld.buildingId,
        });
        if (result.planted <= 0) return prev;

        const nextInv = spendResources(prev.inventory, { [crop.seedItemId]: result.planted });
        if ((nextInv[crop.seedItemId] ?? 0) <= 0) delete nextInv[crop.seedItemId];
        const maxSlots = BUILDINGS[fieldBld.buildingId]?.slotsByTier?.[fieldBld.tier ?? 2] ?? 64;

        return {
          ...prev,
          inventory: nextInv,
          tileDetails: {
            ...(prev.tileDetails ?? {}),
            [key]: { ...detail, cropPlot: result.plot },
          },
          logs: [
            `Planted ${result.planted} ${crop.name} (${result.plot.plantedSlots}/${maxSlots}) at (${x}, ${y}).`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const cancelTask = useCallback(
    (taskId) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const task = prev.tasks.find((t) => t.id === taskId);
        if (!task) return prev;
        const cancelInfo = getTaskCancelInfo(task, prev.virtualTimeMs);
        if (!cancelInfo.allowed) return prev;

        const shiftFollowingQueueTasks = (tasksList, targetBldId, afterCompletedMs, freedMs) => {
          if (!BUILDING_QUEUE_KINDS.has(task.kind) || freedMs <= 0) return tasksList;
          return tasksList.map((t) => {
            if (
              t.id === task.id ||
              !BUILDING_QUEUE_KINDS.has(t.kind) ||
              (t.buildingInstanceId ?? null) !== (targetBldId ?? null)
            ) {
              return t;
            }
            if ((t.startedAtMs ?? 0) < afterCompletedMs) return t;
            return {
              ...t,
              startedAtMs: Math.max(prev.virtualTimeMs, (t.startedAtMs ?? 0) - freedMs),
              currentItemStartedAtMs: Math.max(
                prev.virtualTimeMs,
                (t.currentItemStartedAtMs ?? t.startedAtMs ?? 0) - freedMs,
              ),
              nextItemCompletedAtMs:
                t.nextItemCompletedAtMs != null
                  ? Math.max(prev.virtualTimeMs, t.nextItemCompletedAtMs - freedMs)
                  : undefined,
              completedAtMs: Math.max(prev.virtualTimeMs, (t.completedAtMs ?? 0) - freedMs),
            };
          });
        };

        if (cancelInfo.cancelMode === 'waiting_only' && (task.quantity ?? 1) > 1) {
          const curQty = Math.max(1, Math.floor(task.quantity ?? 1));
          const waitingCount = curQty - 1;
          const unitC = task.unitCost ?? scaleCostMap(task.cost, 1 / curQty);
          const unitW = task.unitWaterCost ?? (task.waterSpent ?? 0) / curQty;
          const unitA = task.unitAnimalsCost ?? scaleCostMap(task.animalsSpent, 1 / curQty);
          const unitOut = task.unitOutputs ?? scaleCostMap(task.outputs, 1 / curQty);

          const refundCost = scaleCostMap(unitC, waitingCount);
          const refundWater = Math.max(0, Math.round(unitW * waitingCount));
          const refundAnimals = scaleCostMap(unitA, waitingCount);
          const refundedInv =
            Object.keys(refundCost).length > 0
              ? addItemsToSplitStorage(prev.inventory, refundCost, prev.buildings).inventory
              : prev.inventory;

          const nextAnimals = { ...(prev.animals ?? {}) };
          for (const [aId, q] of Object.entries(refundAnimals)) {
            nextAnimals[aId] = (nextAnimals[aId] ?? 0) + q;
          }
          const nextWaterCap = calculateWaterCapacity(prev.buildings, refundedInv);
          const nextWater =
            refundWater > 0 ? Math.min(nextWaterCap, (prev.water ?? 0) + refundWater) : prev.water;

          const activeEndMs = task.nextItemCompletedAtMs ?? task.completedAtMs;
          const freedMs = Math.max(0, task.completedAtMs - activeEndMs);
          const trimmedTask = {
            ...task,
            quantity: 1,
            cost: { ...unitC },
            waterSpent: Math.max(0, Math.round(unitW)),
            animalsSpent: { ...unitA },
            outputs: { ...unitOut },
            completedAtMs: activeEndMs,
          };

          const updatedTasks = shiftFollowingQueueTasks(
            prev.tasks.map((t) => (t.id === taskId ? trimmedTask : t)),
            task.buildingInstanceId,
            task.completedAtMs,
            freedMs,
          );

          return {
            ...prev,
            inventory: refundedInv,
            animals: nextAnimals,
            water: nextWater,
            tasks: updatedTasks,
            logs: [`Cancelled ${waitingCount} queued ${task.kind.replace('_', ' ')} item(s) (refunded).`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
          };
        }

        const nextBuildings =
          task.kind === 'build'
            ? prev.buildings.filter((b) => b.instanceId !== task.instanceId)
            : prev.buildings;

        const nextWall =
          task.kind === 'upgrade_wall'
            ? { ...(prev.wall ?? {}), status: (prev.wall?.level ?? 0) > 0 ? 'active' : 'none' }
            : prev.wall;

        const refundedInv =
          task.cost && Object.keys(task.cost).length > 0
            ? addItemsToSplitStorage(prev.inventory, task.cost, nextBuildings).inventory
            : prev.inventory;

        const nextAnimals = { ...(prev.animals ?? {}) };
        for (const [aId, qty] of Object.entries(task.animalsSpent ?? {})) {
          nextAnimals[aId] = (nextAnimals[aId] ?? 0) + qty;
        }

        const nextWaterCap = calculateWaterCapacity(nextBuildings, refundedInv);
        const nextWater =
          task.waterSpent > 0
            ? Math.min(nextWaterCap, (prev.water ?? 0) + task.waterSpent)
            : prev.water;

        const nextFoodCarry =
          task.foodSpent > 0 ? (prev.foodCarry ?? 0) + task.foodSpent : (prev.foodCarry ?? 0);

        const isMultiLineCraft =
          task.kind === 'craft' && (task.craftState === 'active' || task.craftState === 'queued');
        let nextSeq = prev.nextSeq;
        let remainingTasks;
        if (isMultiLineCraft) {
          const seqBox = { next: prev.nextSeq };
          remainingTasks = refillMultiLineCraftSlots(
            prev.tasks.filter((t) => t.id !== taskId),
            nextBuildings,
            prev.virtualTimeMs,
            seqBox,
          );
          nextSeq = seqBox.next;
        } else {
          const freedMs = BUILDING_QUEUE_KINDS.has(task.kind)
            ? Math.max(0, task.completedAtMs - Math.max(prev.virtualTimeMs, task.startedAtMs ?? prev.virtualTimeMs))
            : 0;
          remainingTasks = shiftFollowingQueueTasks(
            prev.tasks.filter((t) => t.id !== taskId),
            task.buildingInstanceId,
            task.completedAtMs,
            freedMs,
          );
        }

        if (task.kind === 'expedition' && task.missionType === 'war_attack') {
          callbacksRef.current.onClearIncomingAttack?.({
            id: task.id,
            toX: task.toX,
            toY: task.toY,
          });
        }
        if (task.transitManaged && mode && seed) {
          cancelContinentTransit({
            mode,
            seed,
            fromX: spawnTile.x,
            fromY: spawnTile.y,
            taskId: task.id,
          });
        }

        return {
          ...prev,
          nextSeq,
          buildings: nextBuildings,
          wall: nextWall,
          inventory: refundedInv,
          animals: nextAnimals,
          water: nextWater,
          foodCarry: nextFoodCarry,
          tasks: remainingTasks,
          logs: [`Cancelled ${task.kind.replace('_', ' ')} (resources refunded).`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState, mode, seed, spawnTile.x, spawnTile.y],
  );

  const fertilizeCropPlotAction = useCallback(
    ({ x, y, itemId = 'manure' }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned || !FERTILIZER_TO_NUTRIENT[itemId] || (prev.inventory[itemId] ?? 0) < 1) {
          return prev;
        }
        const key = `${x},${y}`;
        const detail = prev.tileDetails?.[key] ?? {};
        const nextInv = spendResources(prev.inventory, { [itemId]: 1 });
        if ((nextInv[itemId] ?? 0) <= 0) delete nextInv[itemId];

        return {
          ...prev,
          inventory: nextInv,
          tileDetails: {
            ...(prev.tileDetails ?? {}),
            [key]: { ...detail, cropPlot: fertilizeCropPlot(detail.cropPlot, itemId) },
          },
          logs: [
            `Fertilized Crop Field (${x}, ${y}) with ${RESOURCES[itemId]?.name ?? itemId} (+${FERTILIZER_TO_NUTRIENT[itemId]}).`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const plantOrchardAction = useCallback(
    ({ x, y, treeId = 'apple_tree', count = null }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const tree = ORCHARD_TREES[treeId] ?? ORCHARD_TREES.apple_tree;
        const orchardBld = prev.buildings.find(
          (b) => b.buildingId === 'orchard' && b.x === x && b.y === y && b.status === 'active',
        );
        const key = `${x},${y}`;
        const detail = prev.tileDetails?.[key] ?? {};
        const avail = prev.inventory[tree.saplingItemId] ?? 0;
        const res = plantOrchardPlot({
          plot: detail.orchardPlot,
          treeId,
          count,
          availableSaplings: avail,
          buildingTier: orchardBld?.tier ?? 2,
        });
        if (res.planted <= 0) return prev;

        const nextInv = spendResources(prev.inventory, { [tree.saplingItemId]: res.planted });
        if ((nextInv[tree.saplingItemId] ?? 0) <= 0) delete nextInv[tree.saplingItemId];

        return {
          ...prev,
          inventory: nextInv,
          tileDetails: {
            ...(prev.tileDetails ?? {}),
            [key]: { ...detail, orchardPlot: res.plot },
          },
          logs: [`Planted ${res.planted} ${tree.name} sapling(s) in Orchard (${x}, ${y}).`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const clearCropPlotAction = useCallback(
    ({ x, y }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const key = `${x},${y}`;
        const detail = prev.tileDetails?.[key] ?? {};
        if (!detail.cropPlot || detail.cropPlot.status === 'empty') return prev;
        const harvested = harvestCropPlot(detail.cropPlot);
        let nextInv = prev.inventory;
        let harvestNote = 'plot emptied';
        if (harvested.itemId && harvested.quantity > 0) {
          const added = addItemsToSplitStorage(
            prev.inventory,
            { [harvested.itemId]: harvested.quantity },
            prev.buildings,
          );
          nextInv = added.inventory;
          const itemName = RESOURCES[harvested.itemId]?.name ?? harvested.itemId;
          const gotQty = added.added[harvested.itemId] ?? 0;
          harvestNote = `collected +${gotQty} ${itemName}${added.dropped ? ' (storage capped)' : ''}`;
        }
        return {
          ...prev,
          inventory: nextInv,
          tileDetails: {
            ...(prev.tileDetails ?? {}),
            [key]: { ...detail, cropPlot: harvested.plot },
          },
          logs: [
            `Harvested Crop Field (${x}, ${y}): ${harvestNote}; N/P/K preserved.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const clearOrchardPlotAction = useCallback(
    ({ x, y }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const key = `${x},${y}`;
        const detail = prev.tileDetails?.[key] ?? {};
        const plot = detail.orchardPlot;
        if (!plot || ((plot.survivingSlots ?? 0) === 0 && (plot.plantedSlots ?? 0) === 0)) {
          return prev;
        }
        const harvested = harvestOrchardPlot(plot);
        let nextInv = prev.inventory;
        let harvestNote = 'grove emptied';
        if (harvested.itemId && harvested.quantity > 0) {
          const added = addItemsToSplitStorage(
            prev.inventory,
            { [harvested.itemId]: harvested.quantity },
            prev.buildings,
          );
          nextInv = added.inventory;
          const fruitName = RESOURCES[harvested.itemId]?.name ?? harvested.itemId;
          const gotQty = added.added[harvested.itemId] ?? 0;
          harvestNote = `collected +${gotQty} ${fruitName}${added.dropped ? ' (storage capped)' : ''}`;
        }
        return {
          ...prev,
          inventory: nextInv,
          tileDetails: {
            ...(prev.tileDetails ?? {}),
            [key]: { ...detail, orchardPlot: harvested.plot },
          },
          logs: [`Harvested Orchard (${x}, ${y}): ${harvestNote}.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const unpackWaterBarrelsAction = useCallback(
    (count = 1) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const waterCapacity = calculateWaterCapacity(prev.buildings, prev.inventory);
        const res = unpackWaterBarrels({
          inventory: prev.inventory,
          water: prev.water ?? 0,
          waterCapacity,
          count,
        });
        if (res.unpackedCount <= 0) return prev;
        return {
          ...prev,
          inventory: res.inventory,
          water: res.water,
          logs: [
            `Emptied ${res.unpackedCount} Water Barrel(s): +${res.waterAdded} Water Jars (${res.water}/${waterCapacity}).`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const tradeMarketResources = useCallback(
    ({ giveId, giveQty = 1, receiveId }) => {
      // Local Barter is Sandbox-only (removed from Offline `/`).
      if (!isSandbox) return;
      updateSessionState((prev) => {
        if (prev.isAbandoned || !giveId || !receiveId || giveId === receiveId) return prev;
        if (!prev.buildings.some((b) => b.buildingId === 'market' && b.status === 'active')) return prev;
        if (giveId === 'water_barrel' || receiveId === 'water_barrel') return prev;
        const qty = Math.floor(Number(giveQty));
        if (!Number.isFinite(qty) || qty <= 0 || (prev.inventory[giveId] ?? 0) < qty) return prev;
        if (!RESOURCES[receiveId] || RESOURCES[receiveId].category === 'livestock') return prev;

        const exchange = calculateLocalBarterExchange({ giveId, giveQty: qty, receiveId });
        if (exchange.receiveQty <= 0 || exchange.usedGiveQty <= 0) return prev;

        const spent = spendResources(prev.inventory, { [giveId]: exchange.usedGiveQty });
        if ((spent[giveId] ?? 0) <= 0) delete spent[giveId];
        const added = addItemsToSplitStorage(spent, { [receiveId]: exchange.receiveQty }, prev.buildings);

        return {
          ...prev,
          inventory: added.inventory,
          logs: [
            `Sandbox Barter (${exchange.giveSize}:${exchange.receiveSize} size): ${exchange.usedGiveQty} ${RESOURCES[giveId]?.name ?? giveId} -> ${exchange.receiveQty} ${RESOURCES[receiveId]?.name ?? receiveId}.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [isSandbox, updateSessionState],
  );

  const repairBuilding = useCallback(
    (instanceId) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const target = prev.buildings.find((b) => b.instanceId === instanceId);
        if (!target || target.status !== 'active') return prev;
        const isTestMode = Boolean(prev.testMode);
        const condition = target.condition ?? 100;
        const cost = calculateBuildingRepairCost(target);
        if (condition >= 100) return prev;
        if (!isTestMode && (Object.keys(cost).length === 0 || !hasEnoughResources(prev.inventory, cost))) {
          return prev;
        }
        return {
          ...prev,
          inventory: isTestMode ? prev.inventory : spendResources(prev.inventory, cost),
          buildings: prev.buildings.map((b) =>
            b.instanceId === instanceId
              ? { ...b, condition: 100, graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS }
              : b,
          ),
          logs: [
            `Repaired ${BUILDINGS[target.buildingId].name} to 100% condition${isTestMode ? ' (Test Mode)' : ''}.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const repairWall = useCallback(() => {
    updateSessionState((prev) => {
      if (prev.isAbandoned) return prev;
      const wall = prev.wall;
      if (!wall || (wall.level ?? 0) <= 0 || wall.status === 'constructing') return prev;
      if ((wall.condition ?? 100) >= 100) return prev;
      const isTestMode = Boolean(prev.testMode);
      const cost = calculateWallRepairCost(wall);
      if (!isTestMode && (Object.keys(cost).length === 0 || !hasEnoughResources(prev.inventory, cost))) {
        return prev;
      }
      return {
        ...prev,
        inventory: isTestMode ? prev.inventory : spendResources(prev.inventory, cost),
        wall: { ...wall, condition: 100, graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS },
        logs: [
          `Repaired City Wall to 100% condition${isTestMode ? ' (Test Mode)' : ''}.`,
          ...prev.logs,
        ].slice(0, MAX_VILLAGE_LOGS),
      };
    });
  }, [updateSessionState]);

  const repairSelectedBuildings = useCallback(
    (selectedIds = []) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const idSet = new Set(selectedIds ?? []);
        if (idSet.size === 0) return prev;
        const isTestMode = Boolean(prev.testMode);
        const cost = calculateSelectedRepairCost(prev.buildings, idSet, prev.wall);
        const wantsWall =
          idSet.has('__wall__') &&
          prev.wall &&
          (prev.wall.level ?? 0) > 0 &&
          prev.wall.status !== 'constructing' &&
          (prev.wall.condition ?? 100) < 100;
        const wantsBuildings = prev.buildings.some(
          (b) => idSet.has(b.instanceId) && b.status === 'active' && (b.condition ?? 100) < 100,
        );
        if (!wantsWall && !wantsBuildings) return prev;
        if (!isTestMode && (Object.keys(cost).length === 0 || !hasEnoughResources(prev.inventory, cost))) {
          return prev;
        }
        return {
          ...prev,
          inventory: isTestMode ? prev.inventory : spendResources(prev.inventory, cost),
          wall: wantsWall
            ? { ...prev.wall, condition: 100, graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS }
            : prev.wall,
          buildings: prev.buildings.map((b) =>
            idSet.has(b.instanceId) && b.status === 'active' && (b.condition ?? 100) < 100
              ? { ...b, condition: 100, graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS }
              : b,
          ),
          logs: [
            `Repaired ${idSet.size} selected structure(s) to 100%${isTestMode ? ' (Test Mode)' : ''}.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const repairAllBuildings = useCallback(() => {
    updateSessionState((prev) => {
      if (prev.isAbandoned) return prev;
      const isTestMode = Boolean(prev.testMode);
      const hasDamagedBld = prev.buildings.some((b) => b.status === 'active' && (b.condition ?? 100) < 100);
      const hasDamagedWall =
        Boolean(prev.wall && (prev.wall.level ?? 0) > 0 && prev.wall.status !== 'constructing' && (prev.wall.condition ?? 100) < 100);
      if (!hasDamagedBld && !hasDamagedWall) return prev;
      const cost = calculateRepairAllCost(prev.buildings, prev.wall);
      if (!isTestMode && (Object.keys(cost).length === 0 || !hasEnoughResources(prev.inventory, cost))) {
        return prev;
      }
      return {
        ...prev,
        inventory: isTestMode ? prev.inventory : spendResources(prev.inventory, cost),
        wall: hasDamagedWall
          ? { ...prev.wall, condition: 100, graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS }
          : prev.wall,
        buildings: prev.buildings.map((b) =>
          b.status === 'active'
            ? { ...b, condition: 100, graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS }
            : b,
        ),
        logs: [
          `Repaired all damaged village buildings${hasDamagedWall ? ' & City Wall' : ''} to 100%${isTestMode ? ' (Test Mode)' : ''}.`,
          ...prev.logs,
        ].slice(0, MAX_VILLAGE_LOGS),
      };
    });
  }, [updateSessionState]);

  const demolishBuilding = useCallback(
    (instanceId) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const target = prev.buildings.find((b) => b.instanceId === instanceId);
        const check = canDemolishBuilding({
          building: target,
          buildings: prev.buildings,
          units: prev.units,
          starvationPopLoss: prev.starvationPopLoss ?? 0,
        });
        if (!check.allowed) return prev;

        const nextBuildings = prev.buildings.filter((b) => b.instanceId !== instanceId);
        const nextTasks = prev.tasks.filter(
          (t) => t.instanceId !== instanceId && t.buildingInstanceId !== instanceId,
        );
        const nextTileDetails = { ...(prev.tileDetails ?? {}) };
        const coordKey = `${target.x},${target.y}`;
        if (nextTileDetails[coordKey]) {
          // Preserve extracted tile deposits (`oreLeft`, `forestLeft`, `clayLeft`, `stoneLeft`)
          // permanently on the Territory grid so demolishing & rebuilding does not reset finite reserves.
          const cleanedDetail = { ...nextTileDetails[coordKey] };
          if (target.buildingId === 'crop_field' || target.buildingId === 'greenhouse') delete cleanedDetail.cropPlot;
          if (target.buildingId === 'orchard') delete cleanedDetail.orchardPlot;
          if (target.buildingId === 'apiary') delete cleanedDetail.apiaryHives;
          nextTileDetails[coordKey] = cleanedDetail;
        }
        const nextWaterCap = calculateWaterCapacity(nextBuildings, prev.inventory);

        return {
          ...prev,
          buildings: nextBuildings,
          tasks: nextTasks,
          tileDetails: nextTileDetails,
          water: Math.min(prev.water ?? 0, nextWaterCap),
          logs: [
            `Destroyed ${BUILDINGS[target.buildingId].name} at (${target.x}, ${target.y}).`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const slaughterAnimal = useCallback(
    ({ animalId, count = 1 }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const res = slaughterLivestock({
          animals: prev.animals,
          animalId,
          count,
          unlockedTechs: prev.unlockedTechs,
          activeMythicSteel: prev.activeMythicSteel ?? null,
        });
        if (res.slaughtered <= 0) return prev;
        const added = addItemsToSplitStorage(prev.inventory, res.yields, prev.buildings);
        const yieldSummary = Object.entries(res.yields)
          .map(([id, q]) => `+${q} ${RESOURCES[id]?.name ?? id}`)
          .join(', ');

        return {
          ...prev,
          animals: res.animals,
          inventory: added.inventory,
          logs: [
            `Butchered ${res.slaughtered} ${LIVESTOCK[animalId]?.name ?? animalId}: ${yieldSummary}.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const unlockAllTerritoryFog = useCallback(() => {
    updateSessionState((prev) => {
      const total = prev.territorySize * prev.territorySize;
      const fullTerritoryFog = new Uint8Array(total).fill(1);
      const ring = unlockContinentRingIfTerritoryComplete({
        continentFog: new Uint8Array(prev.continentFog),
        continentSize: prev.continentSize,
        villageX: spawnTile.x,
        villageY: spawnTile.y,
        territoryExploredCount: total,
        territoryTotalTiles: total,
      });
      return {
        ...prev,
        territoryFog: Array.from(fullTerritoryFog),
        continentFog: Array.from(ring.fog),
        logs: ['Sandbox: Unlocked all Territory tiles.', ...(prev.logs ?? [])].slice(0, MAX_VILLAGE_LOGS),
      };
    });
  }, [updateSessionState, spawnTile]);

  const unlockAllContinentFog = useCallback(() => {
    updateSessionState((prev) => {
      const total = prev.continentSize * prev.continentSize;
      return {
        ...prev,
        continentFog: Array.from(new Uint8Array(total).fill(1)),
        logs: ['Sandbox: Unlocked all Continent tiles.', ...(prev.logs ?? [])].slice(0, MAX_VILLAGE_LOGS),
      };
    });
  }, [updateSessionState]);

  const createMarketOffer = useCallback(
    ({ offerId, offerQty, requestId, requestQty }) => {
      if (!marketStorageKey || !offerId || !requestId || offerId === requestId) return;
      const oQty = Math.floor(Number(offerQty));
      const rQty = Math.floor(Number(requestQty));
      if (!Number.isFinite(oQty) || oQty <= 0 || !Number.isFinite(rQty) || rQty <= 0) return;

      const unitBulk = RESOURCES[offerId]?.sizeClass ?? 2;
      const caravanCap = UNITS.caravan?.carryCapacity ?? 150;
      const caravansNeeded = Math.max(1, Math.ceil((oQty * unitBulk) / caravanCap));
      const offeringAnimal = isLiveAnimalResourceId(offerId);
      const requestingAnimal = isLiveAnimalResourceId(requestId);

      // Validate synchronously against stateRef so React 19 async updaters never drop the offer.
      const snap = stateRef.current;
      if (!snap || snap.isAbandoned) return;
      if (!snap.buildings.some((b) => b.buildingId === 'market' && b.status === 'active')) return;
      const snapAnimals = {
        horse: 0,
        donkey: 0,
        goat: 0,
        sheep: 0,
        chicken: 0,
        ...(snap.animals ?? {}),
      };
      const ownedQty = offeringAnimal ? (snapAnimals[offerId] ?? 0) : (snap.inventory[offerId] ?? 0);
      if (ownedQty < oQty) return;
      const snapBusy = calculateBusyUnits(snap.tasks, snap.marketEscrows, snap.deployedSupport);
      const freeCaravans = Math.max(0, (snap.units.caravan ?? 0) - (snapBusy.caravan ?? 0));
      if (freeCaravans < caravansNeeded) return;
      const projectedAnimals = offeringAnimal
        ? { ...snapAnimals, [offerId]: Math.max(0, (snapAnimals[offerId] ?? 0) - oQty) }
        : snapAnimals;
      if (
        requestingAnimal &&
        getAnimalHousingRemainingForSpecies(requestId, projectedAnimals, snap.buildings) < rQty
      ) {
        return;
      }

      const offerRecordId = `offer-${Date.now().toString(36)}-${snap.nextSeq}`;
      const createdOffer = {
        id: offerRecordId,
        sellerUsername: username,
        sellerCoords: { x: spawnTile.x, y: spawnTile.y },
        sellerStorageKey: storageKey,
        sellerVirtualTimeMs: snap.virtualTimeMs,
        offerId,
        offerQty: oQty,
        requestId,
        requestQty: rQty,
        caravansNeeded,
        status: 'open',
        buyerUsername: null,
        buyerCoords: null,
        buyerStorageKey: null,
        buyerDelivered: false,
        sellerDelivered: false,
        startedAtMs: null,
        arrivesAtMs: null,
        returnsAtMs: null,
      };

      const nextOffers = [createdOffer, ...loadMarketOffers(marketStorageKey)];
      saveMarketOffers(marketStorageKey, nextOffers);
      setMarketOffers(nextOffers);

      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const baseAnimals = {
          horse: 0,
          donkey: 0,
          goat: 0,
          sheep: 0,
          chicken: 0,
          ...(prev.animals ?? {}),
        };
        const nextAnimals = offeringAnimal
          ? { ...baseAnimals, [offerId]: Math.max(0, (baseAnimals[offerId] ?? 0) - oQty) }
          : baseAnimals;
        let nextInventory = prev.inventory;
        if (!offeringAnimal) {
          nextInventory = spendResources(prev.inventory, { [offerId]: oQty });
          if ((nextInventory[offerId] ?? 0) <= 0) delete nextInventory[offerId];
        }
        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          inventory: nextInventory,
          animals: nextAnimals,
          marketEscrows: {
            ...(prev.marketEscrows ?? {}),
            [offerRecordId]: { caravansNeeded },
          },
          logs: [
            `Posted trade offer: ${oQty} ${RESOURCES[offerId]?.name ?? offerId} for ${rQty} ${RESOURCES[requestId]?.name ?? requestId} (${caravansNeeded} Caravan escrowed).`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [marketStorageKey, spawnTile, storageKey, username, updateSessionState],
  );

  const acceptMarketOffer = useCallback(
    (offerRecordId) => {
      if (!marketStorageKey) return;
      const existing = loadMarketOffers(marketStorageKey);
      const target = existing.find((o) => o.id === offerRecordId && o.status === 'open');
      if (!target || target.sellerStorageKey === storageKey) return;

      const payingAnimal = isLiveAnimalResourceId(target.requestId);
      const receivingAnimal = isLiveAnimalResourceId(target.offerId);

      // Validate and compute route synchronously against stateRef (React 19 safe).
      const snap = stateRef.current;
      if (!snap || snap.isAbandoned) return;
      if (!snap.buildings.some((b) => b.buildingId === 'market' && b.status === 'active')) return;
      const snapAnimals = {
        horse: 0,
        donkey: 0,
        goat: 0,
        sheep: 0,
        chicken: 0,
        ...(snap.animals ?? {}),
      };
      const ownedQty = payingAnimal
        ? (snapAnimals[target.requestId] ?? 0)
        : (snap.inventory[target.requestId] ?? 0);
      if (ownedQty < target.requestQty) return;
      const projectedAnimals = payingAnimal
        ? {
            ...snapAnimals,
            [target.requestId]: Math.max(0, (snapAnimals[target.requestId] ?? 0) - target.requestQty),
          }
        : snapAnimals;
      if (
        receivingAnimal &&
        getAnimalHousingRemainingForSpecies(target.offerId, projectedAnimals, snap.buildings) < target.offerQty
      ) {
        return;
      }

      const baseClockMs = Math.max(snap.virtualTimeMs, target.sellerVirtualTimeMs ?? 0);
      const plan = calculateMarketTradePlan({
        from: target.sellerCoords,
        to: spawnTile,
        offerId: target.offerId,
        offerQty: target.offerQty,
        nowMs: baseClockMs,
        efficiencyPenalty: snap.efficiencyPenalty ?? 0,
        travelSpeedMult: getDispatchTravelMult(snap, spawnTile),
      });

      const nextOffers = existing.map((o) =>
        o.id === offerRecordId
          ? {
              ...o,
              status: 'in_transit',
              buyerUsername: username,
              buyerCoords: { x: spawnTile.x, y: spawnTile.y },
              buyerStorageKey: storageKey,
              startedAtMs: baseClockMs,
              arrivesAtMs: plan.arrivesAtMs,
              returnsAtMs: plan.returnsAtMs,
            }
          : o,
      );
      saveMarketOffers(marketStorageKey, nextOffers);
      setMarketOffers(nextOffers);

      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const baseAnimals = {
          horse: 0,
          donkey: 0,
          goat: 0,
          sheep: 0,
          chicken: 0,
          ...(prev.animals ?? {}),
        };
        const nextAnimals = payingAnimal
          ? {
              ...baseAnimals,
              [target.requestId]: Math.max(0, (baseAnimals[target.requestId] ?? 0) - target.requestQty),
            }
          : baseAnimals;
        let nextInventory = prev.inventory;
        if (!payingAnimal) {
          nextInventory = spendResources(prev.inventory, { [target.requestId]: target.requestQty });
          if ((nextInventory[target.requestId] ?? 0) <= 0) delete nextInventory[target.requestId];
        }
        return {
          ...prev,
          virtualTimeMs: Math.max(prev.virtualTimeMs, baseClockMs),
          inventory: nextInventory,
          animals: nextAnimals,
          logs: [
            `Accepted trade from ${target.sellerUsername ?? 'Village'} (${target.sellerCoords.x}, ${target.sellerCoords.y}): locked ${target.requestQty} ${RESOURCES[target.requestId]?.name ?? target.requestId}, Caravan en route.`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [marketStorageKey, spawnTile, storageKey, username, updateSessionState],
  );

  const cancelMarketOffer = useCallback(
    (offerRecordId) => {
      if (!marketStorageKey) return;
      const existing = loadMarketOffers(marketStorageKey);
      const target = existing.find(
        (o) => o.id === offerRecordId && o.status === 'open' && o.sellerStorageKey === storageKey,
      );
      if (!target) return;

      updateSessionState((prev) => {
        const nextEscrows = { ...(prev.marketEscrows ?? {}) };
        delete nextEscrows[offerRecordId];
        if (isLiveAnimalResourceId(target.offerId)) {
          const baseAnimals = {
            horse: 0,
            donkey: 0,
            goat: 0,
            sheep: 0,
            chicken: 0,
            ...(prev.animals ?? {}),
          };
          return {
            ...prev,
            animals: {
              ...baseAnimals,
              [target.offerId]: (baseAnimals[target.offerId] ?? 0) + target.offerQty,
            },
            marketEscrows: nextEscrows,
            logs: [
              `Cancelled trade offer (${target.offerQty} ${RESOURCES[target.offerId]?.name ?? target.offerId} returned).`,
              ...prev.logs,
            ].slice(0, MAX_VILLAGE_LOGS),
          };
        }
        const refunded = addItemsToSplitStorage(
          prev.inventory,
          { [target.offerId]: target.offerQty },
          prev.buildings,
        );
        return {
          ...prev,
          inventory: refunded.inventory,
          marketEscrows: nextEscrows,
          logs: [
            `Cancelled trade offer (${target.offerQty} ${RESOURCES[target.offerId]?.name ?? target.offerId} returned).`,
            ...prev.logs,
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });

      const remaining = existing.filter((o) => o.id !== offerRecordId);
      saveMarketOffers(marketStorageKey, remaining);
      setMarketOffers(remaining);
    },
    [marketStorageKey, storageKey, updateSessionState],
  );

  const jumpSimulationDays = useCallback(
    (days = 1) => {
      const cleanDays = Math.max(1, Math.floor(Number(days) || 0));
      const base =
        stateRef.current?.sessionKey === sessionKey
          ? stateRef.current
          : loadSavedOrFreshState(storageKey, worldParams);
      if (base.isAbandoned) return;
      const jumpedClockMs = base.virtualTimeMs + cleanDays * REAL_MS_PER_INGAME_DAY;
      const advanced = advanceVillageSimulation(
        base,
        jumpedClockMs,
        territory,
        spawnTile,
        continent,
        callbacksRef.current,
      );
      const next = {
        ...advanced,
        logs: normalizeVillageLogs(
          [
            `Sandbox: Jumped +${cleanDays} day${cleanDays === 1 ? '' : 's'}.`,
            ...(advanced.logs ?? []),
          ],
          jumpedClockMs,
        ),
      };
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Ignore storage errors cleanly.
      }
      if (marketStorageKey && jumpedClockMs > 0) {
        syncMarketDeliveries(jumpedClockMs, storageKey);
      }
      let finalState = next;
      if (mode && seed) {
        const activeSpeed = Math.max(1, fixedSpeedFactor ?? next.speedFactor ?? 6);
        const jumpRealMs = Math.round((cleanDays * REAL_MS_PER_INGAME_DAY) / (activeSpeed / 6));
        advanceTransitForVillageJump({
          mode,
          seed,
          villageStorageKey: storageKey,
          jumpRealMs,
        });
        const tRes = syncContinentTransit({
          mode,
          seed,
          nowRealMs: Date.now(),
          activeStorageKey: storageKey,
          activeVirtualTimeMs: jumpedClockMs,
          callbacks: callbacksRef.current,
        });
        setIncomingTransit(tRes.incomingForActive);
        if (tRes.activeStorageTouched) {
          finalState = loadSavedOrFreshState(storageKey, worldParams);
        }
      }
      stateRef.current = finalState;
      setRawState(finalState);
    },
    [
      mode,
      seed,
      sessionKey,
      worldParams,
      fixedSpeedFactor,
      territory,
      spawnTile,
      continent,
      marketStorageKey,
      storageKey,
      syncMarketDeliveries,
    ],
  );

  const grantSandboxResource = useCallback(
    ({ resourceId, amount = 10 }) => {
      const qty = Math.max(1, Math.floor(Number(amount) || 0));
      updateSessionState((prev) => {
        if (resourceId === 'water') {
          return {
            ...prev,
            water: (prev.water ?? 0) + qty,
            logs: [`Sandbox: Added +${qty} Water Jars.`, ...(prev.logs ?? [])].slice(0, MAX_VILLAGE_LOGS),
          };
        }
        const def = RESOURCES[resourceId];
        if (!def) return prev;
        if (def.category === 'livestock') {
          return {
            ...prev,
            animals: {
              ...(prev.animals ?? {}),
              [resourceId]: (prev.animals?.[resourceId] ?? 0) + qty,
            },
            logs: [`Sandbox: Added +${qty} ${def.name}.`, ...(prev.logs ?? [])].slice(0, MAX_VILLAGE_LOGS),
          };
        }
        return {
          ...prev,
          inventory: {
            ...prev.inventory,
            [resourceId]: (prev.inventory[resourceId] ?? 0) + qty,
          },
          logs: [`Sandbox: Added +${qty} ${def.name}.`, ...(prev.logs ?? [])].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const triggerSandboxClimateEvent = useCallback(
    (eventId = 'random') => {
      updateSessionState((prev) => {
        const dayIndex = Math.floor((prev.virtualTimeMs ?? 0) / REAL_MS_PER_INGAME_DAY);
        const created = createSandboxClimateEvent({
          eventId,
          dayIndex,
          coords: spawnTile,
          seed: prev.seed ?? seed,
          seq: prev.nextSeq ?? 0,
        });
        if (!created) return prev;
        const remaining = (prev.forcedClimateEvents ?? []).filter(
          (ev) => ev && ev.id !== created.id && dayIndex <= (ev.endDay ?? -1),
        );
        return {
          ...prev,
          nextSeq: (prev.nextSeq ?? 0) + 1,
          forcedClimateEvents: [...remaining, created],
          logs: [
            `Sandbox: Triggered ${created.name} (${created.endDay - created.startDay + 1} days).`,
            ...(prev.logs ?? []),
          ].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState, spawnTile, seed],
  );

  const clearSandboxClimateEvents = useCallback(() => {
    updateSessionState((prev) => ({
      ...prev,
      forcedClimateEvents: [],
      logs: ['Sandbox: Cleared forced Climate Events.', ...(prev.logs ?? [])].slice(0, MAX_VILLAGE_LOGS),
    }));
  }, [updateSessionState]);

  const reviveVillage = useCallback(() => {
    updateSessionState((prev) => {
      if (!prev.isAbandoned) return prev;
      const repairedBuildings = (prev.buildings ?? []).map((b) => ({
        ...b,
        condition: 100,
        graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
      }));
      const popNow = calculatePopUsed({
        units: prev.units,
        buildings: repairedBuildings,
        tasks: [],
      });
      const minFood = Math.max(20, popNow * 2);
      const minWater = Math.max(20, popNow * 2);
      const nextInv = { ...(prev.inventory ?? {}) };
      const curFood = calculateTotalStoredFood(nextInv, prev.foodCarry ?? 0);
      if (curFood < minFood) {
        const deficit = Math.ceil(minFood - curFood);
        const breadNeed = Math.ceil(deficit / (RESOURCES.bread?.foodValue ?? 4));
        nextInv.bread = (nextInv.bread ?? 0) + breadNeed;
      }
      const waterCap = calculateWaterCapacity(repairedBuildings, nextInv);
      const nextWater = Math.min(waterCap, Math.max(prev.water ?? 0, minWater));
      return {
        ...prev,
        isAbandoned: false,
        rats: 0,
        starvationDays: 0,
        efficiencyPenalty: 0,
        starvationPopLoss: 0,
        buildings: repairedBuildings,
        inventory: nextInv,
        water: nextWater,
        logs: [
          'Sandbox: Revived abandoned village, repaired all buildings (100%), and added emergency rations.',
          ...(prev.logs ?? []),
        ].slice(0, MAX_VILLAGE_LOGS),
      };
    });
  }, [updateSessionState]);

  const promoteToCapital = useCallback(() => {
    updateSessionState((prev) => {
      if (prev.isAbandoned || prev.isCapital) return prev;
      const main = prev.buildings.find((b) => b.buildingId === 'main');
      if (!main || main.status !== 'active') return prev;
      if (prev.tasks.some((t) => t.kind === 'promote_capital' && !t.resolvedCapital)) return prev;

      const isTestMode = Boolean(prev.testMode);
      const rule = getCapitalPromotionRule({
        mainTier: main.tier ?? 1,
        isCapital: Boolean(prev.isCapital),
        unlockedTechs: prev.unlockedTechs,
        hasExistingCapital,
        inventory: prev.inventory,
      });
      if (!rule.allowed && !(isTestMode && (main.tier ?? 1) >= 5 && !hasExistingCapital)) {
        return prev;
      }

      if (isTestMode) {
        return {
          ...prev,
          isCapital: true,
          logs: ['Test Mode: Settlement promoted to Imperial Capital (7×7 City Zone, +15% Speed)!', ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      }

      const busyBuilders = prev.tasks
        .filter(
          (t) =>
            t.kind === 'build' ||
            t.kind === 'upgrade' ||
            t.kind === 'upgrade_main' ||
            t.kind === 'upgrade_tier' ||
            t.kind === 'upgrade_wall' ||
            t.kind === 'promote_capital',
        )
        .reduce((s, t) => s + (t.buildersUsed ?? 1), 0);
      if ((prev.units.builder ?? 0) - busyBuilders < 1) return prev;

      const capTiming = calculateBuildTimestamps({
        from: { x: main.x, y: main.y },
        to: { x: main.x, y: main.y },
        buildingId: 'main',
        tier: main.tier ?? 5,
        buildTimeHours: rule.buildTimeHours,
        nowMs: prev.virtualTimeMs,
        unlockedTechs: prev.unlockedTechs,
        activeMythicSteel: prev.activeMythicSteel ?? null,
        isCapital: false,
        efficiencyPenalty: prev.efficiencyPenalty ?? 0,
      });

      return {
        ...prev,
        nextSeq: prev.nextSeq + 1,
        inventory: spendResources(prev.inventory, rule.cost),
        tasks: [
          ...prev.tasks,
          {
            id: `cap-${prev.nextSeq}`,
            kind: 'promote_capital',
            buildingId: 'main',
            instanceId: main.instanceId,
            buildersUsed: 1,
            cost: { ...rule.cost },
            startedAtMs: prev.virtualTimeMs,
            arrivesAtMs: prev.virtualTimeMs,
            completedAtMs: capTiming.completedAtMs,
            returnsAtMs: capTiming.completedAtMs,
            resolvedCapital: false,
          },
        ],
        logs: ['Started Imperial Capital promotion inside Main Hall!', ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
      };
    });
  }, [updateSessionState, hasExistingCapital]);

  const startAcademyBlueprintResearch = useCallback(
    ({ buildingInstanceId, poolKey }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const academy = prev.buildings.find(
          (b) => b.instanceId === buildingInstanceId && b.buildingId === 'academy' && b.status === 'active',
        );
        if (!academy) return prev;
        const options = getAcademyBlueprintOptions({
          academyBuilding: academy,
          inventory: prev.inventory,
          unlockedTechs: prev.unlockedTechs,
          tasks: prev.tasks,
          isCapital: Boolean(prev.isCapital),
        });
        const opt = options.find((o) => o.poolKey === poolKey);
        if (!opt) return prev;
        const isTestMode = Boolean(prev.testMode);

        if (isTestMode && opt.remainingCount > 0) {
          const rng = createPrng(hashCoords(prev.seed, prev.nextSeq, poolKey === 'obelisk' ? 2 : 1, 77));
          const unlockedId = resolveAcademyBlueprintUnlock({
            poolKey,
            unlockedTechs: prev.unlockedTechs,
            rng,
          });
          if (!unlockedId) return prev;
          return {
            ...prev,
            nextSeq: prev.nextSeq + 1,
            unlockedTechs: [...prev.unlockedTechs, unlockedId],
            logs: [`Test Mode: Decrypted blueprint -> ${TECHNOLOGIES[unlockedId]?.name ?? unlockedId}!`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
          };
        }

        if (!opt.canResearch) return prev;
        const totalCost = { ...opt.cost, [opt.itemId]: 1 };
        const efficiencyMult = Math.max(0.2, 1 - (prev.efficiencyPenalty ?? 0));
        const researchMs = Math.max(
          1,
          Math.round((opt.researchTimeHours / efficiencyMult) * REAL_MS_PER_INGAME_HOUR),
        );
        const { queueTailMs } = getBuildingWorkQueueTail(
          prev.tasks,
          buildingInstanceId,
          prev.virtualTimeMs,
        );

        const nextInv = spendResources(prev.inventory, totalCost);
        if ((nextInv[opt.itemId] ?? 0) <= 0) delete nextInv[opt.itemId];

        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          inventory: nextInv,
          tasks: [
            ...prev.tasks,
            {
              id: `bp-${prev.nextSeq}`,
              kind: 'academy_blueprint',
              buildingInstanceId,
              poolKey,
              cost: totalCost,
              startedAtMs: queueTailMs,
              currentItemStartedAtMs: queueTailMs,
              nextItemCompletedAtMs: queueTailMs + researchMs,
              completedAtMs: queueTailMs + researchMs,
              resolvedBlueprint: false,
            },
          ],
          logs: [`Academy started decrypting 1 ${RESOURCES[opt.itemId]?.name ?? opt.itemId}.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const startStablesBreeding = useCallback(
    ({ speciesId }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const check = canStartStablesBreeding({
          species: speciesId,
          animals: prev.animals,
          buildings: prev.buildings,
          breedingJobs: prev.breedingJobs ?? [],
        });
        if (!check.allowed) return prev;

        const bestStables = prev.buildings
          .filter((b) => b.buildingId === 'stables' && (!b.status || b.status === 'active'))
          .sort((a, b) => (b.tier ?? 2) - (a.tier ?? 2) || (b.level ?? 1) - (a.level ?? 1))[0];

        const job = createBreedingJob({
          id: `brd-${prev.nextSeq}`,
          stablesBuilding: bestStables,
          species: speciesId,
          isCapital: Boolean(prev.isCapital),
        });

        return {
          ...prev,
          nextSeq: prev.nextSeq + 1,
          breedingJobs: [...(prev.breedingJobs ?? []), job],
          logs: [`Started ${LIVESTOCK[speciesId]?.name ?? speciesId} breeding in Stables.`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const populateApiaryHive = useCallback(
    ({ x, y }) => {
      updateSessionState((prev) => {
        if (prev.isAbandoned) return prev;
        const apiary = prev.buildings.find(
          (b) => b.buildingId === 'apiary' && b.x === x && b.y === y && b.status === 'active',
        );
        if (!apiary) return prev;
        const maxHives = BUILDINGS.apiary.beehivesByTier?.[apiary.tier ?? 2] ?? 1;
        const key = `${x},${y}`;
        const detail = prev.tileDetails?.[key] ?? {};
        const curHives = Math.max(0, Math.floor(detail.apiaryHives ?? 0));
        if (curHives >= maxHives) return prev;

        const isTestMode = Boolean(prev.testMode);
        if (!isTestMode && (prev.inventory?.queen_bee ?? 0) < 1) return prev;
        const nextInv = isTestMode ? prev.inventory : spendResources(prev.inventory, { queen_bee: 1 });
        if (!isTestMode && (nextInv.queen_bee ?? 0) <= 0) delete nextInv.queen_bee;

        return {
          ...prev,
          inventory: nextInv,
          tileDetails: {
            ...(prev.tileDetails ?? {}),
            [key]: { ...detail, apiaryHives: curHives + 1 },
          },
          logs: [`Populated Apiary hive ${curHives + 1}/${maxHives} at (${x}, ${y}).`, ...prev.logs].slice(0, MAX_VILLAGE_LOGS),
        };
      });
    },
    [updateSessionState],
  );

  const worldTileTemperature =
    continent?.tiles?.[spawnTile.y * continentSize + spawnTile.x]?.temperature ??
    spawnTile?.temperature ??
    0.5;

  return {
    state,
    calendar,
    worldTileTemperature,
    isCapital,
    hasExistingCapital,
    activeClimateEvents,
    climateModifiers,
    territoryFogMask,
    continentFogMask,
    mainBuilding,
    storageUsed,
    storageCapacity,
    preservedFoodCapacity,
    storageBreakdown,
    farmSeedCapacity,
    farmAttachmentsUsed,
    farmMaxAttachments,
    animalPenCapacity,
    stablesCapacity,
    animalHousing,
    stablesBreedingSlots,
    marketTransportCap,
    activeTransportCount,
    portVesselCap,
    portVesselUsed,
    idleFishingBoats,
    wallBonuses,
    storedFood,
    waterCapacity,
    effectiveSpeedFactor,
    buildingMaxPop,
    maxPop,
    popUsed,
    starvationStage,
    busyUnits,
    freeUnits,
    marketOffers,
    incomingTransit,
    setSpeedFactor,
    setTestMode,
    resetVillage,
    trainUnit,
    refitUnitTier,
    refitUnitMythicSteel,
    setActiveMythicSteel,
    recallDeployedSupport,
    sendBackStationedSupport,
    dismissUnit,
    cancelTask,
    removeResource,
    dispatchTileAction,
    prospectTile,
    dispatchContinentExpedition,
    evaluateBuildingOptions,
    startBuildBuilding,
    startUpgradeBuilding,
    startUpgradeBuildingTier,
    startUpgradeWall,
    changeMainTier,
    promoteToCapital,
    startCraftRecipe,
    startResearchTech,
    startAcademyBlueprintResearch,
    setMillAutoRecipe,
    depositSeedReserve,
    plantCropPlotAction,
    fertilizeCropPlotAction,
    clearCropPlotAction,
    plantOrchardAction,
    clearOrchardPlotAction,
    unpackWaterBarrelsAction,
    startStablesBreeding,
    populateApiaryHive,
    tradeMarketResources,
    createMarketOffer,
    acceptMarketOffer,
    cancelMarketOffer,
    repairBuilding,
    repairWall,
    repairSelectedBuildings,
    repairAllBuildings,
    demolishBuilding,
    slaughterAnimal,
    unlockAllTerritoryFog,
    unlockAllContinentFog,
    jumpSimulationDays,
    grantSandboxResource,
    triggerSandboxClimateEvent,
    clearSandboxClimateEvents,
    reviveVillage,
  };
}
