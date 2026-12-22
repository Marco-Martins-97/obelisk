import { describe, expect, it } from 'vitest';
import {
  BUILDING_LIST,
  BUILDINGS,
  CITY_SIZE_BY_MAIN_TIER,
  COLONY_STARTER_COST,
  COLONY_STARTER_INVENTORY,
  CROPS,
  DAYS_PER_MONTH,
  DAYS_PER_SEASON,
  DAYS_PER_YEAR,
  HOURS_PER_INGAME_DAY,
  LIVESTOCK,
  MYTHIC_STEEL_SPECS,
  OBELISK_DEPTHS,
  ORES,
  PANNABLE_ORE_NUGGETS,
  REAL_MS_PER_INGAME_DAY,
  REAL_MS_PER_INGAME_HOUR,
  RECIPES,
  RESOURCES,
  ROCK_TYPES,
  SIZE_CLASSES,
  STARTER_INVENTORY,
  STARTER_UNLOCKED_TECHS,
  STARTER_VILLAGE_POOLS,
  STARVATION_DEBUFF_STAGES,
  TASK_CANCEL_WINDOW_RATIO,
  TECHNOLOGIES,
  TERRITORY_TILE_DISTANCE_KM,
  UNITS,
  WATER_BOWLS_PER_JAR,
  BUILDING_DEGRADATION_GRACE_DAYS,
  advanceContinuousProduction,
  advanceCropFieldsAndOrchards,
  advanceDailyBuildingDegradation,
  advanceDailyLivestock,
  advanceMillAutoCrafting,
  advanceStarvationState,
  applyDailySpoilage,
  buildProspectionReport,
  calculateAnimalPenCapacity,
  calculateBuildTimestamps,
  calculateBuildingRepairCost,
  calculateColonizationPlan,
  calculateConquerAbandonedPlan,
  calculateContinentExpeditionPlan,
  calculateDailySurvival,
  calculateFarmMaxAttachments,
  calculateFarmSeedCapacity,
  calculateMarketTradePlan,
  calculateMaxPopulation,
  calculateObeliskExpeditionPlan,
  calculatePopUsed,
  calculateRepairAllCost,
  calculateSendResourcesPlan,
  calculateStorageCapacity,
  calculateStorageUsed,
  calculateSupportPlan,
  calculateTeamActionTimestamps,
  calculateTierLevelValue,
  calculateTileDistanceKm,
  calculateTotalStoredFood,
  calculateUnitActionTimestamps,
  calculateWaterCapacity,
  canBuildOrUpgradeBuilding,
  canCancelTask,
  canDemolishBuilding,
  classifyOreDensitySample,
  classifyTerritoryTile,
  consumeStoredFoodFEFO,
  createBuilding,
  createEmptyCropPlot,
  createEmptyOrchardPlot,
  createInitialTerritoryFog,
  createPrng,
  createRecipe,
  createResource,
  createTechnology,
  createUnit,
  fertilizeCropPlot,
  generateContinent,
  getAmbientTemperatureCelsius,
  getBestUnlockedTool,
  getBuildingDailyProduction,
  getBuildingTierConfig,
  getBuildingTierUpgradeRule,
  getBuildingUpgradePreview,
  getCalendarState,
  getCityZoneBounds,
  getEffectiveTileProtection,
  getExploredBounds,
  getMainTierChangeRule,
  getMillEfficiencyMultiplier,
  getMillSlotCount,
  getStarvationStageInfo,
  getTaskCancelInfo,
  getTaskPhase,
  getTileRemainingResources,
  getTotalStablesBreedingSlots,
  getUnitCombatStats,
  getUnitMythicRefitRules,
  getUnitRefitRule,
  getUnitTrainingCost,
  getVillageDailyProductionSummary,
  getWallBonuses,
  getWatchtowerTileDefense,
  groupBuildingRecipesByOutput,
  isTechTriggerSatisfied,
  isTileInCityZone,
  normalizedTempToCelsius,
  pickStarterSpawnTile,
  plantCropPlot,
  plantOrchardPlot,
  resolveContinentExpedition,
  resolveObeliskExpedition,
  resolveTeamActionYield,
  revealBox3x3,
  rollForestPredatorEncounter,
  rollTileActionYield,
  slaughterLivestock,
  TILE_ACTION_TABLES,
  TIMBER_FOREST_DISCOVERY_BALANCE,
  trimUnitsBalanced,
  unlockContinentRingIfTerritoryComplete,
  validateBuildingPlacement,
} from '../index.js';

describe('Stone Age templates, starter pools & linear sizeClass', () => {
  it('enforces linear sizeClass 1..5 and stores tools in Technologies rather than inventory', () => {
    expect(SIZE_CLASSES).toEqual({
      1: 'tiny',
      2: 'small',
      3: 'medium',
      4: 'big',
      5: 'large',
    });

    expect(RESOURCES.wood_tool).toBeUndefined();
    expect(RESOURCES.stone_tool).toBeUndefined();
    expect(RECIPES.upgrade_stone_tool).toBeUndefined();
    expect(STARTER_UNLOCKED_TECHS).toEqual(['wood_tools']);
    expect(STARTER_VILLAGE_POOLS.mainTier).toBe(1);
    expect(STARTER_VILLAGE_POOLS.mainLevel).toBe(1);

    expect(RESOURCES.straw.sizeClass).toBe(2);
    expect(RESOURCES.cooked_fish.edible).toBe(true);
    expect(calculateStorageUsed(STARTER_INVENTORY)).toBe(68);
    expect(calculateTotalStoredFood(STARTER_INVENTORY)).toBe(5);
    expect(STARTER_VILLAGE_POOLS.storageCapacity).toBe(250);
    expect(BUILDINGS.main.storageBonusPerLevel).toBe(0);
    expect(STARTER_VILLAGE_POOLS.water).toBe(10);
    expect(STARTER_VILLAGE_POOLS.waterCapacity).toBe(25);
  });

  it('excludes flux, coal, and salt from pannable river/lake ore nuggets while placing salt in limestone/shale', () => {
    expect(PANNABLE_ORE_NUGGETS).toContain('copper_nugget');
    expect(PANNABLE_ORE_NUGGETS).not.toContain('flux_nugget');
    expect(PANNABLE_ORE_NUGGETS).not.toContain('coal_nugget');
    expect(PANNABLE_ORE_NUGGETS).not.toContain('salt_nugget');
    expect(ORES.salt).toBeDefined();
    expect(ROCK_TYPES.find((r) => r.id === 'limestone').ores).toContain('salt');
    expect(ROCK_TYPES.find((r) => r.id === 'shale').ores).toContain('salt');
  });

  it('balances starter Firepit costs cleanly against starter inventory (House pre-built at spawn)', () => {
    // 10 sticks, 5 small_stones can pay Firepit cleanly while starter House/Barracks/Warehouse/Cistern are pre-built.
    expect(BUILDINGS.firepit.cost.sticks).toBeLessThanOrEqual(STARTER_INVENTORY.sticks);
    expect(BUILDINGS.firepit.cost.small_stones).toBeLessThanOrEqual(STARTER_INVENTORY.small_stones);
    expect(BUILDINGS.house.cost.pelts).toBeLessThanOrEqual(STARTER_INVENTORY.pelts);
    expect(BUILDINGS.house.cost.straw).toBe(4);
    expect(BUILDINGS.main.prePlaced).toBe(true);
    expect(RECIPES.smelt_copper_ingot.inputSlots.map((s) => s.id)).toEqual(['copper', 'fuel']);
    expect(RECIPES.smelt_copper_ingot.woodAshOnWoodFuel).toBe(true);
    expect(RECIPES.smelt_copper_ingot.unlocksAge).toBe('copper');
    expect(RECIPES.smelt_copper_ingot.unlocksTech).toBe('copper_age');
  });

  it('validates factory inputs and rejects out-of-range configurations', () => {
    expect(() => createResource({ id: 'bad', name: 'Bad', sizeClass: 6 })).toThrow(RangeError);
    expect(() => createUnit({ id: 'bad', name: 'Bad', speedKmPerHour: 0 })).toThrow(RangeError);
    expect(() => createBuilding({ id: 'bad', name: 'Bad', maxLevel: 0 })).toThrow(RangeError);
    expect(() => createTechnology({ id: 'bad', name: 'Bad', age: 'space' })).toThrow(Error);
    expect(() =>
      createRecipe({ id: 'bad', name: 'Bad', buildingId: 'kiln', inputs: {}, outputs: { a: 1 }, craftTimeHours: 1 }),
    ).toThrow(Error);
  });
});

describe('Technology tree triggers, tool modifiers & Main Tier/Level Age controller', () => {
  it('auto-selects the highest unlocked tool and checks branch unlock triggers', () => {
    expect(getBestUnlockedTool(STARTER_UNLOCKED_TECHS).id).toBe('wood_tools');
    expect(getBestUnlockedTool(['wood_tools', 'stone_tools']).id).toBe('stone_tools');
    expect(getBestUnlockedTool([])).toBeNull();

    expect(isTechTriggerSatisfied('wood_tools')).toBe(true);
    expect(isTechTriggerSatisfied('stone_tools', { builtBuildings: [] })).toBe(false);
    expect(
      isTechTriggerSatisfied('stone_tools', {
        builtBuildings: [{ buildingId: 'firepit', status: 'constructing' }],
      }),
    ).toBe(false);
    expect(
      isTechTriggerSatisfied('stone_tools', {
        builtBuildings: [{ buildingId: 'firepit', status: 'active' }],
      }),
    ).toBe(true);
    expect(isTechTriggerSatisfied('copper_age', { craftedCounts: { copper_ingot: 0 } })).toBe(false);
    expect(isTechTriggerSatisfied('copper_age', { craftedCounts: { copper_ingot: 1 } })).toBe(true);
  });

  it('applies stone_tools modifiers: +20% work speed, +1 max loot, and halves empty weight', () => {
    const woodTiming = calculateUnitActionTimestamps({
      from: { x: 12, y: 12 },
      to: { x: 12, y: 14 },
      unitId: 'gatherer',
      unlockedTechs: ['wood_tools'],
      nowMs: 0,
    });
    const stoneTiming = calculateUnitActionTimestamps({
      from: { x: 12, y: 12 },
      to: { x: 12, y: 14 },
      unitId: 'gatherer',
      unlockedTechs: ['wood_tools', 'stone_tools'],
      nowMs: 0,
    });
    expect(woodTiming.workMs).toBe(600_000);
    expect(stoneTiming.workMs).toBe(500_000);
    expect(stoneTiming.oneWayTravelMs).toBe(woodTiming.oneWayTravelMs);

    const fieldsTile = { isWater: false, forestDensity: 0.1 };
    const stoneRng = createPrng(999);
    const woodRng = createPrng(999);
    let stoneEmpty = 0;
    let woodEmpty = 0;
    let stoneMaxQty = 0;

    for (let i = 0; i < 200; i += 1) {
      const s = rollTileActionYield({
        unitId: 'gatherer',
        action: 'gather',
        tile: fieldsTile,
        unlockedTechs: ['wood_tools', 'stone_tools'],
        rng: stoneRng,
      });
      const w = rollTileActionYield({
        unitId: 'gatherer',
        action: 'gather',
        tile: fieldsTile,
        unlockedTechs: ['wood_tools'],
        rng: woodRng,
      });
      if (s.foundNothing) stoneEmpty += 1;
      if (w.foundNothing) woodEmpty += 1;
      for (const qty of Object.values(s.items)) {
        if (qty > stoneMaxQty) stoneMaxQty = qty;
      }
    }

    expect(stoneEmpty).toBeLessThan(woodEmpty);
    expect(stoneMaxQty).toBe(3); // base max 2 + stone_tools yieldBonus 1
  });

  it('gates KILN on stone_tools and enforces Main Tier downgrade/upgrade rules', () => {
    const kilnBlocked = canBuildOrUpgradeBuilding({
      buildingId: 'kiln',
      currentLevel: 0,
      mainTier: 1,
      unlockedTechs: ['wood_tools'],
    });
    expect(kilnBlocked.allowed).toBe(false);

    const kilnReady = canBuildOrUpgradeBuilding({
      buildingId: 'kiln',
      currentLevel: 0,
      mainTier: 2,
      unlockedTechs: ['wood_tools', 'stone_tools'],
    });
    expect(kilnReady).toEqual({
      allowed: true,
      reason: null,
      spawnTier: 2,
      spawnDisplayTier: 2,
    });

    // Existing Tier 2 house cannot upgrade while Main is downgraded to Tier 1.
    const downgradedHouseUpgrade = canBuildOrUpgradeBuilding({
      buildingId: 'house',
      currentLevel: 1,
      targetLevel: 2,
      buildingTier: 2,
      mainTier: 1,
      unlockedTechs: ['wood_tools', 'stone_tools'],
    });
    expect(downgradedHouseUpgrade.allowed).toBe(false);

    // Main upgrade from 1 -> 2 requires copper_age and always uses normal materials.
    const deniedUpgrade = getMainTierChangeRule({
      currentMainTier: 1,
      targetMainTier: 2,
      unlockedTechs: ['wood_tools', 'stone_tools'],
    });
    expect(deniedUpgrade.allowed).toBe(false);

    const allowedUpgrade = getMainTierChangeRule({
      currentMainTier: 1,
      targetMainTier: 2,
      unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age'],
    });
    expect(allowedUpgrade).toMatchObject({
      allowed: true,
      direction: 'upgrade',
      isFree: false,
      cost: BUILDINGS.main.tierUpgrades[2].cost,
      buildTimeHours: 2.0,
      targetAge: 'copper',
    });
    expect(allowedUpgrade.cost.copper_ingot).toBeUndefined();

    // Tier downgrade is disabled (players can construct earlier-tier buildings directly from the Build menu).
    const freeDowngrade = getMainTierChangeRule({
      currentMainTier: 2,
      targetMainTier: 1,
      unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age'],
    });
    expect(freeDowngrade).toMatchObject({
      allowed: false,
      direction: 'downgrade',
      isFree: false,
      cost: {},
      buildTimeHours: 0,
      targetAge: 'stone',
    });
    expect(TECHNOLOGIES.copper_age.unlocksMainTier).toBe(2);
  });
});

describe('6x calendar, continuous day/night cycle & popUsed survival', () => {
  it('computes 6x accelerated calendar across days, lunar months, seasons, and years', () => {
    const start = getCalendarState(0);
    expect(start).toMatchObject({
      year: 1,
      season: 'spring',
      monthOfSeason: 1,
      monthOfYear: 1,
      dayOfMonth: 1,
      dayNumber: 1,
      hourOfDay: 0,
      isDaylight: false,
      daylightPhase: 'night',
    });

    const noonDay1 = getCalendarState(12 * REAL_MS_PER_INGAME_HOUR);
    expect(noonDay1.hourOfDay).toBe(12);
    expect(noonDay1.isDaylight).toBe(true);
    expect(noonDay1.daylightPhase).toBe('day');

    const month2 = getCalendarState(DAYS_PER_MONTH * REAL_MS_PER_INGAME_DAY);
    expect(month2).toMatchObject({ year: 1, season: 'spring', monthOfSeason: 2, monthOfYear: 2, dayOfMonth: 1 });

    const summer = getCalendarState(DAYS_PER_SEASON * REAL_MS_PER_INGAME_DAY);
    expect(summer).toMatchObject({ year: 1, season: 'summer', monthOfSeason: 1, monthOfYear: 4, dayOfMonth: 1 });

    const year2 = getCalendarState(DAYS_PER_YEAR * REAL_MS_PER_INGAME_DAY);
    expect(year2).toMatchObject({ year: 2, season: 'spring', monthOfSeason: 1, monthOfYear: 1, dayOfMonth: 1 });
    expect(HOURS_PER_INGAME_DAY).toBe(24);
    expect(() => getCalendarState(-1)).toThrow(RangeError);
  });

  it('scales population capacity by level and drains food/water by popUsed', () => {
    const spawnBuildings = [
      { buildingId: 'main', level: 1, status: 'active' },
      { buildingId: 'house', level: 1, status: 'active' },
    ];
    expect(calculateMaxPopulation(spawnBuildings)).toBe(10);
    expect(calculatePopUsed({ units: {}, buildings: spawnBuildings })).toBe(0);

    const spawnSurvival = calculateDailySurvival({
      popUsed: 0,
      food: calculateTotalStoredFood(STARTER_INVENTORY),
      water: STARTER_VILLAGE_POOLS.water,
      elapsedDays: 3,
    });
    expect(spawnSurvival.foodRemaining).toBe(5);
    expect(spawnSurvival.waterRemaining).toBe(10);

    const activeVillage = [
      { buildingId: 'main', level: 1, status: 'active' },
      { buildingId: 'firepit', level: 1, status: 'active' },
      { buildingId: 'house', level: 2, status: 'active' },
      { buildingId: 'house', level: 1, status: 'constructing' },
    ];
    expect(calculateMaxPopulation(activeVillage)).toBe(16);

    // 0 T1 workers + 6 trained units = 6 popUsed -> consumes 6 food + 6 water/day.
    const popUsed = calculatePopUsed({
      units: { gatherer: 3, hunter: 2, builder: 1 },
      buildings: activeVillage,
    });
    expect(popUsed).toBe(6);

    const deficitRun = calculateDailySurvival({ popUsed, food: 4, water: 10, elapsedDays: 1 });
    expect(deficitRun).toMatchObject({
      foodNeeded: 6,
      waterNeeded: 6,
      foodRemaining: 0,
      waterRemaining: 4,
      foodDeficit: 2,
      waterDeficit: 0,
      isStarving: true,
      isDehydrated: false,
    });
  });
});

describe('500m tile distance & round-trip action timers', () => {
  it('computes 0.5 km tile distance and locks builder through outbound + build + return', () => {
    expect(TERRITORY_TILE_DISTANCE_KM).toBe(0.5);
    expect(UNITS.builder.speedKmPerHour).toBe(4);
    expect(UNITS.gatherer.speedKmPerHour).toBe(5);
    expect(UNITS.hunter.speedKmPerHour).toBe(6);
    expect(calculateTileDistanceKm({ x: 12, y: 12 }, { x: 16, y: 12 })).toBe(2);

    // 2 km at 4 km/h = 0.5 in-game hours one-way; Firepit build = 0.75h; total round trip = 1.75h.
    const timing = calculateBuildTimestamps({
      from: { x: 12, y: 12 },
      to: { x: 16, y: 12 },
      buildingId: 'firepit',
      nowMs: 1_000,
    });

    expect(timing.oneWayTravelMs).toBe(0.5 * REAL_MS_PER_INGAME_HOUR);
    expect(timing.buildMs).toBe(0.75 * REAL_MS_PER_INGAME_HOUR);
    expect(timing.arrivesAtMs).toBe(1_000 + 0.5 * REAL_MS_PER_INGAME_HOUR);
    expect(timing.completedAtMs).toBe(1_000 + 1.25 * REAL_MS_PER_INGAME_HOUR);
    expect(timing.builderAvailableAtMs).toBe(1_000 + 1.75 * REAL_MS_PER_INGAME_HOUR);
  });

  it('computes gatherer/hunter round-trip timestamps', () => {
    const gatherTiming = calculateUnitActionTimestamps({
      from: { x: 12, y: 12 },
      to: { x: 12, y: 22 },
      unitId: 'gatherer',
      nowMs: 0,
    });
    // 10 tiles * 0.5 km = 5 km at 5 km/h => 1h outbound + 1h work + 1h return = 3h.
    expect(gatherTiming.distanceKm).toBe(5);
    expect(gatherTiming.oneWayTravelMs).toBe(REAL_MS_PER_INGAME_HOUR);
    expect(gatherTiming.workCompletedAtMs).toBe(2 * REAL_MS_PER_INGAME_HOUR);
    expect(gatherTiming.returnsAtMs).toBe(3 * REAL_MS_PER_INGAME_HOUR);
  });
});

describe('Probabilistic tile yields, collect_water & biome classification', () => {
  it('classifies water, forest, and fields consistently', () => {
    expect(classifyTerritoryTile({ isWater: true, forestDensity: 0.9 })).toBe('water');
    expect(classifyTerritoryTile({ isWater: false, forestDensity: 0.7 })).toBe('forest');
    expect(classifyTerritoryTile({ isWater: false, forestDensity: 0.2 })).toBe('fields');
  });

  it('collects 1 jar (10 water bowls) on water and rejects dry land', () => {
    const waterTile = { isWater: true, forestDensity: 0 };
    const fieldsTile = { isWater: false, forestDensity: 0.1 };

    const res = rollTileActionYield({ unitId: 'gatherer', action: 'collect_water', tile: waterTile });
    expect(res).toEqual({
      terrain: 'water',
      items: {},
      waterBowls: WATER_BOWLS_PER_JAR,
      foundNothing: false,
    });

    expect(() =>
      rollTileActionYield({ unitId: 'gatherer', action: 'collect_water', tile: fieldsTile }),
    ).toThrow(RangeError);
    expect(() =>
      rollTileActionYield({ unitId: 'hunter', action: 'collect_water', tile: waterTile, rng: () => 0.5 }),
    ).not.toThrow();
    expect(UNITS.hunter.allowedActions).toContain('collect_water');
  });

  it('calculates mixed-team slowest speed, action-filtered yields, and Going/Doing/Returning phases', () => {
    // 2 Gatherers (5 km/h) + 1 Hunter (6 km/h) -> marches at slowest 5 km/h.
    const mixedTiming = calculateTeamActionTimestamps({
      from: { x: 12, y: 12 },
      to: { x: 12, y: 22 },
      units: { gatherer: 2, hunter: 1 },
      nowMs: 1_000,
    });
    expect(mixedTiming.teamSpeedKmPerHour).toBe(5);
    expect(mixedTiming.oneWayTravelMs).toBe(REAL_MS_PER_INGAME_HOUR);

    expect(getTaskPhase(mixedTiming, 1_500)).toMatchObject({ phase: 'going', phaseLabel: 'Traveling' });
    expect(
      getTaskPhase({ ...mixedTiming, completedAtMs: mixedTiming.workCompletedAtMs }, mixedTiming.arrivesAtMs + 100),
    ).toMatchObject({ phase: 'doing', phaseLabel: 'Working' });
    expect(
      getTaskPhase({ ...mixedTiming, completedAtMs: mixedTiming.workCompletedAtMs }, mixedTiming.workCompletedAtMs + 100),
    ).toMatchObject({ phase: 'returning', phaseLabel: 'Returning' });

    const fieldsTile = { isWater: false, forestDensity: 0.1 };
    const waterTile = { isWater: true, forestDensity: 0 };
    const rng = createPrng(4242);

    // Choose gather on a 2G + 1H team -> only 2 Gatherers roll.
    const gatherRes = resolveTeamActionYield({
      units: { gatherer: 2, hunter: 1 },
      action: 'gather',
      tile: fieldsTile,
      rng,
    });
    expect(gatherRes.rollsExecuted).toBe(2);

    // Choose collect_water on a 2G + 1H team -> all 3 units collect 1 jar each (30 bowls).
    const waterRes = resolveTeamActionYield({
      units: { gatherer: 2, hunter: 1 },
      action: 'collect_water',
      tile: waterTile,
      rng,
    });
    expect(waterRes.rollsExecuted).toBe(3);
    expect(waterRes.waterBowls).toBe(30);

    // Smart Role Assignment ('team') runs Gatherer rolls + Hunter rolls + Water hauling together.
    const combinedTeamRes = resolveTeamActionYield({
      units: { gatherer: 2, hunter: 1, water: 1 },
      action: 'team',
      tile: waterTile,
      rng,
    });
    expect(combinedTeamRes.rollsExecuted).toBe(4);
    expect(combinedTeamRes.waterBowls).toBe(10);
  });

  it('produces biome-appropriate Stone Age drops deterministically with seeded PRNG', () => {
    const fieldsTile = { isWater: false, forestDensity: 0.1 };
    const forestTile = { isWater: false, forestDensity: 0.8 };
    const waterTile = { isWater: true, forestDensity: 0 };

    const rng = createPrng(12345);
    const fieldItems = new Set();
    let sawNothing = false;

    for (let i = 0; i < 80; i += 1) {
      const outcome = rollTileActionYield({ unitId: 'gatherer', action: 'gather', tile: fieldsTile, rng });
      if (outcome.foundNothing) sawNothing = true;
      Object.keys(outcome.items).forEach((id) => fieldItems.add(id));
    }
    expect(sawNothing).toBe(true);
    expect(fieldItems.has('straw')).toBe(true);
    expect(fieldItems.has('small_stones')).toBe(true);
    expect(fieldItems.has('roots')).toBe(true);
    expect(RESOURCES.roots.edible).toBe(true);
    expect(RESOURCES.roots.foodValue).toBe(1);
    expect(CROPS.flax.seedItemId).toBe('flax');
    expect(CROPS.vegetables.seedItemId).toBe('roots');

    const waterDrops = new Set();
    for (let i = 0; i < 120; i += 1) {
      const outcome = rollTileActionYield({
        unitId: 'gatherer',
        action: 'gather',
        tile: waterTile,
        availableOres: ['flux', 'copper'],
        rng,
      });
      Object.keys(outcome.items).forEach((id) => waterDrops.add(id));
    }
    expect(waterDrops.has('clay')).toBe(true);
    expect(waterDrops.has('copper_nugget')).toBe(true);
    expect(waterDrops.has('flux_nugget')).toBe(false);
    expect(waterDrops.has('coal_nugget')).toBe(false);

    // Non-copper Granite rock still drops common copper_nugget more often than very_rare gems,
    // and copper-hosting rock increases copper_nugget drop counts (~2x weight).
    const countPannedNuggets = (availableOres) => {
      const counts = { copper_nugget: 0, gems_nugget: 0 };
      const sampleRng = createPrng(7777);
      for (let i = 0; i < 600; i += 1) {
        const res = rollTileActionYield({
          unitId: 'gatherer',
          action: 'gather',
          tile: waterTile,
          availableOres,
          rng: sampleRng,
        });
        for (const [id, q] of Object.entries(res.items)) {
          if (counts[id] !== undefined) counts[id] += q;
        }
      }
      return counts;
    };

    const graniteDrops = countPannedNuggets(['tin', 'silver', 'gold']);
    const limestoneDrops = countPannedNuggets(['flux', 'copper']);
    expect(graniteDrops.copper_nugget).toBeGreaterThan(20);
    expect(graniteDrops.copper_nugget).toBeGreaterThan(graniteDrops.gems_nugget);
    expect(limestoneDrops.copper_nugget).toBeGreaterThan(graniteDrops.copper_nugget);

    // Celsius conversion (-20°C..+40°C) + seasonal & diurnal climate adjustments.
    expect(normalizedTempToCelsius(0)).toBe(-20);
    expect(normalizedTempToCelsius(0.5)).toBe(10);
    expect(normalizedTempToCelsius(1)).toBe(40);
    expect(getAmbientTemperatureCelsius(0.5, { season: 'summer', isDaylight: true })).toBe(18);
    expect(getAmbientTemperatureCelsius(0.5, { season: 'winter', isDaylight: false })).toBe(0);

    const forestHunt = new Set();
    for (let i = 0; i < 80; i += 1) {
      const outcome = rollTileActionYield({ unitId: 'hunter', action: 'hunt', tile: forestTile, rng });
      Object.keys(outcome.items).forEach((id) => forestHunt.add(id));
    }
    expect(forestHunt.has('meat')).toBe(true);
    expect(forestHunt.has('pelts')).toBe(true);
  });
});

describe('7x7 starter fog, 3x3 border expansion & Continent ring unlock', () => {
  it('starts Territory exploration with centered 7x7 (49 tiles) revealed', () => {
    const fog = createInitialTerritoryFog(25);
    const total = fog.reduce((sum, cell) => sum + cell, 0);
    expect(total).toBe(49);
    expect(fog[9 * 25 + 9]).toBe(1);
    expect(fog[15 * 25 + 15]).toBe(1);
    expect(fog[8 * 25 + 9]).toBe(0);
    expect(fog[16 * 25 + 15]).toBe(0);
  });

  it('expands [[1,1,1,0],[1,1,1,0],[1,1,x,0],[0,0,0,0]] on x=(2,2) into a 14-tile 4x4 frontier', () => {
    const grid = new Uint8Array([
      1, 1, 1, 0,
      1, 1, 1, 0,
      1, 1, 1, 0,
      0, 0, 0, 0,
    ]);

    const res = revealBox3x3(grid, 4, 2, 2);
    expect(Array.from(res.fog)).toEqual([
      1, 1, 1, 0,
      1, 1, 1, 1,
      1, 1, 1, 1,
      0, 1, 1, 1,
    ]);
    expect(res.newlyRevealedCount).toBe(5);
    expect(res.totalExplored).toBe(14);
    expect(res.isFullyExplored).toBe(false);

    // Reject targeting an unexplored tile.
    expect(() => revealBox3x3(grid, 4, 3, 3)).toThrow(Error);
  });

  it('unlocks the 3x3 Continent ring around village only after all 625 Territory tiles are explored', () => {
    const continentFog = new Uint8Array(100 * 100);
    continentFog[50 * 100 + 50] = 1;

    const locked = unlockContinentRingIfTerritoryComplete({
      continentFog,
      villageX: 50,
      villageY: 50,
      territoryExploredCount: 624,
    });
    expect(locked.unlocked).toBe(false);
    expect(locked.newlyRevealedCount).toBe(0);

    const unlocked = unlockContinentRingIfTerritoryComplete({
      continentFog,
      villageX: 50,
      villageY: 50,
      territoryExploredCount: 625,
    });
    expect(unlocked.unlocked).toBe(true);
    expect(unlocked.newlyRevealedCount).toBe(8);
    expect(unlocked.fog[49 * 100 + 49]).toBe(1);
    expect(unlocked.fog[51 * 100 + 51]).toBe(1);
  });

  it('picks a deterministic buildable starter tile in the 30%..70% central N-S band and computes explored bounds', () => {
    expect(UNITS.gatherer.trainingTimeHours).toBe(0.15);
    expect(UNITS.hunter.trainingTimeHours).toBe(0.2);
    expect(UNITS.builder.trainingTimeHours).toBe(0.15);

    const continent = generateContinent('spawn-test-seed', { size: 40 });
    const spawnA = pickStarterSpawnTile(continent, 'spawn-test-seed');
    const spawnB = pickStarterSpawnTile(continent, 'spawn-test-seed');

    expect(spawnA).toEqual(spawnB);
    expect(spawnA.buildable).toBe(true);
    expect(spawnA.isObelisk).toBe(false);
    expect(spawnA.y).toBeGreaterThanOrEqual(Math.floor(40 * 0.3));
    expect(spawnA.y).toBeLessThanOrEqual(Math.ceil(40 * 0.7) - 1);

    const fog = createInitialTerritoryFog(25);
    expect(getExploredBounds(fog, 25)).toEqual({
      minX: 9,
      maxX: 15,
      minY: 9,
      maxY: 15,
      width: 7,
      height: 7,
      exploredCount: 49,
    });
  });
});

describe('Storage pooling (M1), FEFO auto-eating (C1), fractional spoilage (S1), Salt/Drying & 5-stage debuffs', () => {
  it('pools storage across active Warehouses and supports future preserved storage multipliers', () => {
    const cap = calculateStorageCapacity([
      { buildingId: 'main', level: 1, status: 'active' },
      { buildingId: 'warehouse', tier: 1, level: 2, status: 'active' },
      { buildingId: 'warehouse', tier: 1, level: 1, status: 'constructing' },
    ]);
    expect(cap).toEqual({
      generalCapacity: 488,
      preservedFoodCapacity: 0,
      totalCapacity: 488,
      preservedSpoilageMultiplier: 1,
      granaryBuckets: [],
      warehouseBuildings: [
        { instanceId: null, buildingId: 'warehouse', tier: 1, level: 2, capacity: 488 },
      ],
    });

    expect(BUILDINGS.warehouse.requiredTechs).toEqual([]);
    expect(BUILDINGS.warehouse.cost).toEqual({ sticks: 8, small_stones: 4, straw: 6, pelts: 2 });
    expect(getBuildingTierConfig('firepit', 1).maxLevel).toBe(1);
    expect(getBuildingTierConfig('firepit', 2).name).toBe('Hearth & Drying Rack');
    expect(RECIPES.boil_salt.waterCostBowls).toBe(10);
    expect(RECIPES.boil_salt.outputs).toEqual({ salt: 2 });
    expect(RECIPES.salt_meat.inputs).toEqual({ meat: 1, salt: 1 });
    expect(RESOURCES.dried_meat.spoilRatePerDay).toBeLessThan(RESOURCES.cooked_meat.spoilRatePerDay);
    expect(RESOURCES.salted_meat.spoilRatePerDay).toBeLessThan(RESOURCES.dried_meat.spoilRatePerDay);
  });

  it('auto-consumes fastest-spoiling edible items first (FEFO) and retains multi-ration foodCarry', () => {
    const day1 = consumeStoredFoodFEFO({
      inventory: { salted_meat: 2, cooked_meat: 1, berries: 1 },
      foodCarry: 0,
      foodNeeded: 2,
    });
    // Eats berries first (25%/d, 1 food), then breaks 1 cooked_meat (20%/d, 3 food) -> leftover 2 carry.
    expect(day1.consumed).toEqual({ berries: 1, cooked_meat: 1 });
    expect(day1.inventory).toEqual({ salted_meat: 2 });
    expect(day1.foodCarry).toBe(2);
    expect(day1.isStarving).toBe(false);

    // Day 2 consumes from foodCarry first before touching salted_meat (1%/d).
    const day2 = consumeStoredFoodFEFO({
      inventory: day1.inventory,
      foodCarry: day1.foodCarry,
      foodNeeded: 2,
    });
    expect(day2.consumed).toEqual({});
    expect(day2.inventory).toEqual({ salted_meat: 2 });
    expect(day2.foodCarry).toBe(0);

    // Deficit case
    const starved = consumeStoredFoodFEFO({
      inventory: { berries: 1 },
      foodCarry: 0,
      foodNeeded: 4,
    });
    expect(starved.foodDeficit).toBe(3);
    expect(starved.isStarving).toBe(true);
    expect(starved.inventory).toEqual({});
  });

  it('applies per-type fractional spoilage carry without deleting small stacks on Day 1', () => {
    const day1 = applyDailySpoilage({
      inventory: { berries: 2, fish: 10 },
      spoilageCarry: {},
      elapsedDays: 1,
    });
    // berries: 2 * 0.22 = 0.44 -> 0 lost, carry 0.44; fish: 10 * 0.5 = 5 -> 5 lost, carry 0.
    expect(day1.inventory).toEqual({ berries: 2, fish: 5 });
    expect(day1.spoilageCarry).toEqual({ berries: 0.44 });
    expect(day1.spoiled).toEqual({ fish: 5 });

    const day2 = applyDailySpoilage({
      inventory: day1.inventory,
      spoilageCarry: day1.spoilageCarry,
      elapsedDays: 1,
    });
    // berries: 0.44 + 2*0.22 = 0.88 -> 0 lost, carry 0.88; fish: 5*0.5 = 2.5 -> 2 lost, carry 0.5.
    expect(day2.inventory).toEqual({ berries: 2, fish: 3 });
    expect(day2.spoilageCarry).toEqual({ berries: 0.88, fish: 0.5 });
    expect(day2.spoiled).toEqual({ fish: 2 });
  });

  it('progresses 5 starvation debuff stages, reaches abandoned at 0 maxPop, and recovers when fed', () => {
    expect(STARVATION_DEBUFF_STAGES.map((s) => s.efficiencyPenalty)).toEqual([0, 0.1, 0.3, 0.5, 0.8, 0.8]);

    let s = advanceStarvationState({ hasDeficit: true, buildingMaxPop: 10, elapsedDays: 1 });
    expect(s.stage.id).toBe('hunger_1');
    expect(s.efficiencyPenalty).toBe(0.1);

    s = advanceStarvationState({ ...s, hasDeficit: true, buildingMaxPop: 10, elapsedDays: 1 });
    expect(s.stage.id).toBe('hunger_2');
    expect(s.efficiencyPenalty).toBe(0.3);

    s = advanceStarvationState({ ...s, hasDeficit: true, buildingMaxPop: 10, elapsedDays: 1 });
    expect(s.stage.id).toBe('hunger_3');
    expect(s.efficiencyPenalty).toBe(0.5);

    s = advanceStarvationState({ ...s, hasDeficit: true, buildingMaxPop: 10, elapsedDays: 1 });
    expect(s.stage.id).toBe('sickness');
    expect(s.efficiencyPenalty).toBe(0.8);
    expect(s.effectiveMaxPop).toBe(10);

    // Day 5 Death: -10% maxPop (-1 out of 10) while holding 80% penalty.
    s = advanceStarvationState({ ...s, hasDeficit: true, buildingMaxPop: 10, elapsedDays: 1 });
    expect(s.stage.id).toBe('death');
    expect(s.efficiencyPenalty).toBe(0.8);
    expect(s.starvationPopLoss).toBe(1);
    expect(s.effectiveMaxPop).toBe(9);

    // Fed recovery: +20% efficiency/day, +10% maxPop/day -> fully restored after 4 fed days.
    const fed1 = advanceStarvationState({ ...s, hasDeficit: false, buildingMaxPop: 10, elapsedDays: 1 });
    expect(fed1.efficiencyPenalty).toBe(0.6);
    expect(fed1.starvationPopLoss).toBe(0);
    expect(fed1.effectiveMaxPop).toBe(10);

    const fedFull = advanceStarvationState({ ...fed1, hasDeficit: false, buildingMaxPop: 10, elapsedDays: 3 });
    expect(fedFull.efficiencyPenalty).toBe(0);
    expect(fedFull.starvationDays).toBe(0);
    expect(fedFull.stage.id).toBe('healthy');
    expect(getStarvationStageInfo(fedFull).label).toBe('Healthy');

    // Prolonged famine collapses maxPop to 0 -> abandoned village.
    const abandoned = advanceStarvationState({ hasDeficit: true, buildingMaxPop: 10, elapsedDays: 14 });
    expect(abandoned.isAbandoned).toBe(true);
    expect(abandoned.effectiveMaxPop).toBe(0);
    expect(abandoned.stage.id).toBe('abandoned');
  });

  it('slows unit/build timers and reduces yields/water when efficiencyPenalty > 0', () => {
    const healthyBuild = calculateBuildTimestamps({
      to: { x: 14, y: 12 },
      buildingId: 'firepit',
      nowMs: 0,
      efficiencyPenalty: 0,
    });
    const hunger3Build = calculateBuildTimestamps({
      to: { x: 14, y: 12 },
      buildingId: 'firepit',
      nowMs: 0,
      efficiencyPenalty: 0.5,
    });
    expect(hunger3Build.buildMs).toBe(healthyBuild.buildMs * 2);

    const healthyTeam = calculateTeamActionTimestamps({
      to: { x: 14, y: 12 },
      units: { gatherer: 1 },
      nowMs: 0,
      efficiencyPenalty: 0,
    });
    const sickTeam = calculateTeamActionTimestamps({
      to: { x: 14, y: 12 },
      units: { gatherer: 1 },
      nowMs: 0,
      efficiencyPenalty: 0.8,
    });
    expect(sickTeam.workMs).toBe(healthyTeam.workMs * 5);

    const sickWater = rollTileActionYield({
      unitId: 'gatherer',
      action: 'collect_water',
      tile: { isWater: true, forestDensity: 0 },
      efficiencyPenalty: 0.8,
      rng: createPrng(1),
    });
    expect(sickWater.waterBowls).toBe(2);
  });

  it('uses basic materials for Main/House/Warehouse, scales Cistern water capacity by level, and trims starved units evenly', () => {
    for (const id of ['main', 'house', 'warehouse']) {
      expect(
        Object.keys(BUILDINGS[id].cost).every((res) =>
          ['sticks', 'pelts', 'straw', 'reeds', 'small_stones'].includes(res),
        ),
      ).toBe(true);
    }
    expect(BUILDINGS.firepit.cost.small_stones).toBeGreaterThan(0);
    expect(BUILDINGS.kiln.cost.small_stones).toBeGreaterThan(0);

    expect(calculateWaterCapacity([{ buildingId: 'cistern', tier: 1, level: 1, status: 'active' }])).toBe(25);
    expect(calculateWaterCapacity([{ buildingId: 'cistern', tier: 1, level: 2, status: 'active' }])).toBe(67);
    expect(calculateWaterCapacity([{ buildingId: 'cistern', tier: 1, level: 3, status: 'active' }])).toBe(108);

    // Highest-pop equal casualty splitting matching exact multi-day progression and whole-unit kills.
    const seq1 = trimUnitsBalanced({ gatherer: 13, hunter: 7, builder: 2 }, 4);
    expect(seq1.units).toEqual({ gatherer: 9, hunter: 7, builder: 2 });

    const seq2 = trimUnitsBalanced(seq1.units, 5);
    expect(seq2.units).toEqual({ gatherer: 5, hunter: 6, builder: 2 });

    const seq3 = trimUnitsBalanced({ gatherer: 3, hunter: 2, builder: 2 }, 5);
    expect(seq3.units).toEqual({ gatherer: 0, hunter: 1, builder: 1 });

    // Multi-pop unit (popCost = 2) kills a full unit (never half) and reduces excess demand by 2.
    const heavyExact = trimUnitsBalanced({ heavy: 2, gatherer: 1 }, 2, { heavy: 2, gatherer: 1 });
    expect(heavyExact.units).toEqual({ heavy: 1, gatherer: 1 });

    const heavyOnly = trimUnitsBalanced({ heavy: 2 }, 1, { heavy: 2 });
    expect(heavyOnly.units).toEqual({ heavy: 1 });
    expect(heavyOnly.trimmedTotal).toBe(1);
  });
});

describe('Stage 4 Copper Age: Smithy tools, fractional Tier scaling, auto-production, farming, livestock & expeditions', () => {
  it('enforces fractional tier-to-level cap (< next tier base) and Tier upgrade Lv 1 reset rule', () => {
    const whBases = BUILDINGS.warehouse.storageTierBases; // { 1: 250, 2: 1200, 3: 10000 }
    expect(calculateTierLevelValue(whBases, 1, 1, 3)).toBe(250);
    expect(calculateTierLevelValue(whBases, 1, 2, 3)).toBe(567);
    expect(calculateTierLevelValue(whBases, 1, 3, 3)).toBe(883);
    expect(calculateTierLevelValue(whBases, 1, 3, 3)).toBeLessThan(1200);
    expect(calculateTierLevelValue(whBases, 2, 1, 3)).toBe(1200);
    expect(calculateTierLevelValue(whBases, 2, 3, 3)).toBeLessThan(10000);
    // Even if maxLevel is raised to 10, level 10 of Tier 1 stays strictly < Tier 2 base (1200).
    expect(calculateTierLevelValue(whBases, 1, 10, 10)).toBeLessThan(1200);

    // Building at maxLevel (3) upgrades to Tier 2 (resetting to Lv 1) only when Main >= Tier 2.
    const lockedTier = getBuildingTierUpgradeRule({
      building: { buildingId: 'house', tier: 1, level: 3, status: 'active' },
      mainTier: 1,
    });
    expect(lockedTier.allowed).toBe(false);

    const readyTier = getBuildingTierUpgradeRule({
      building: { buildingId: 'house', tier: 1, level: 3, status: 'active' },
      mainTier: 2,
    });
    expect(readyTier.allowed).toBe(true);
    expect(readyTier.targetTier).toBe(2);

    // Tier 2 House Lv 1 starts at 40 maxPop (strictly above Tier 1 Lv 5 = 34).
    expect(calculateMaxPopulation([{ buildingId: 'house', tier: 1, level: 5, status: 'active' }])).toBe(34);
    expect(calculateMaxPopulation([{ buildingId: 'house', tier: 2, level: 1, status: 'active' }])).toBe(40);
  });

  it('provides Smithy with build cost, Copper tool branches splitting from copper_age, 1-pop Scouts/Caravans, Wall bonus & Bronze trigger', () => {
    expect(BUILDINGS.smithy.cost).toEqual({ sticks: 10, small_stones: 8, clay: 6, copper_ingot: 1 });
    expect(TECHNOLOGIES.bone_pickaxe).toBeUndefined();
    expect(TECHNOLOGIES.stone_spear).toBeUndefined();
    expect(TECHNOLOGIES.copper_pickaxe.prerequisites).toEqual(['copper_age']);
    expect(TECHNOLOGIES.bronze_pickaxe.prerequisites).toEqual(['copper_pickaxe', 'bronze_age']);
    expect(UNITS.scout.popCost).toBe(1);
    expect(UNITS.scout.requiredAnimal).toEqual({ horse: 1 });
    expect(UNITS.caravan.popCost).toBe(1);
    expect(UNITS.caravan.requiredAnimal).toEqual({ donkey: 1 });

    expect(RECIPES.smelt_bronze_ingot.unlocksTech).toBe('bronze_age');
    expect(getMainTierChangeRule({
      currentMainTier: 2,
      targetMainTier: 3,
      unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age', 'bronze_age'],
    }).targetAge).toBe('bronze');

    expect(getWallBonuses({ tier: 2, level: 1 }).defensePercent).toBe(15);
    expect(BUILDING_LIST.length).toBeGreaterThanOrEqual(19);
  });

  it('prospects density samples and runs multi-ore Mines & placement rules with deposit depletion', () => {
    expect(classifyOreDensitySample(0.02)).toBe('Nothing Found');
    expect(classifyOreDensitySample(0.08)).toBe('Tiny Sample');
    expect(classifyOreDensitySample(0.2)).toBe('Small Sample');
    expect(classifyOreDensitySample(0.45)).toBe('Medium Sample');
    expect(classifyOreDensitySample(0.65)).toBe('Large Sample');
    expect(classifyOreDensitySample(0.9)).toBe('Very Large Sample');

    const richTile = {
      isWater: false,
      buildable: true,
      forestDensity: 0.2,
      ores: { copper: 0.8, tin: 0.4, gold: 0.02 },
    };
    const report = buildProspectionReport(richTile, 'limestone');
    expect(report.ores.find((o) => o.oreId === 'copper')).toMatchObject({
      sampleLabel: 'Very Large Sample',
      estimatedDeposit: 9600,
    });
    expect(report.ores.find((o) => o.oreId === 'tin')).toMatchObject({
      sampleLabel: 'Medium Sample',
      estimatedDeposit: 4800,
    });

    const bldMine = { instanceId: 'mine-1', buildingId: 'mine', x: 11, y: 11, tier: 2, level: 1, status: 'active' };
    const fakeTerritory = {
      size: 25,
      tiles: Array.from({ length: 625 }, (_, i) =>
        i === 11 * 25 + 11 ? richTile : i === 12 * 25 + 11 ? { isWater: true, buildable: false, forestDensity: 0 } : { isWater: false, buildable: true, forestDensity: 0.7 },
      ),
    };

    const rates = getBuildingDailyProduction({ building: bldMine, tile: richTile });
    // Richness weights proportional across ores capped at sumMean = 1.0 -> copper 26.67/day, tin 13.33/day; gold < 0.05 skipped.
    // Mine also emits small_stones drawn from stoneLeft!
    expect(rates.find((r) => r.oreId === 'copper').ratePerDay).toBeCloseTo(26.67, 1);
    expect(rates.find((r) => r.oreId === 'tin').ratePerDay).toBeCloseTo(13.33, 1);
    expect(rates.find((r) => r.resourceId === 'small_stones').ratePerDay).toBeGreaterThan(0);
    expect(rates.find((r) => r.oreId === 'gold')).toBeUndefined();

    // Advance 1 full in-game day with Warehouse storage -> harvests 26 copper_ore, 13 tin_ore, small_stones & deducts deposits.
    const sim = advanceContinuousProduction({
      buildings: [{ buildingId: 'warehouse', tier: 2, level: 1, status: 'active' }, bldMine],
      territory: fakeTerritory,
      inventory: {},
      water: 5,
      waterCapacity: 25,
      deltaVirtualMs: REAL_MS_PER_INGAME_DAY,
    });
    expect(sim.inventory.copper_ore).toBe(26);
    expect(sim.inventory.tin_ore).toBe(13);
    expect(sim.inventory.small_stones).toBeGreaterThan(0);
    expect(sim.tileDetails['11,11'].oreLeft.copper).toBe(9600 - 26);
    expect(sim.tileDetails['11,11'].stoneLeft).toBe(8000 - sim.inventory.small_stones);

    // Placement checks: Timber Camp fails on non-forest, Clay Pit needs adjacent water.
    expect(validateBuildingPlacement({ buildingId: 'timber_camp', x: 11, y: 11, territory: fakeTerritory }).allowed).toBe(false);
    expect(validateBuildingPlacement({ buildingId: 'clay_pit', x: 11, y: 11, territory: fakeTerritory }).allowed).toBe(true);
    expect(BUILDINGS.clay_pit.baseDepositAmount).toBe(5000);
  });

  it('handles Farmstead vaults, partial 42/64 daily Crop Fields, Nutrients N/P/K, daily Orchards & Livestock upkeep', () => {
    const buildings = [
      { buildingId: 'farm', x: 10, y: 10, tier: 2, level: 1, status: 'active' },
      { buildingId: 'crop_field', x: 10, y: 11, tier: 2, level: 1, status: 'active' },
      { buildingId: 'animal_pen', x: 11, y: 10, tier: 2, level: 1, status: 'active' },
      { buildingId: 'orchard', x: 11, y: 11, tier: 2, level: 1, status: 'active' },
    ];
    expect(calculateFarmSeedCapacity(buildings)).toBe(0);
    expect(calculateFarmMaxAttachments(buildings)).toBe(3);
    expect(calculateAnimalPenCapacity(buildings)).toBe(6);

    // Partial seed plant: 42 available out of 64 slots — produces immediately every day!
    const planted = plantCropPlot({ plot: createEmptyCropPlot(), cropId: 'grain', availableSeedQty: 42 });
    expect(planted.planted).toBe(42);
    expect(planted.plot.plantedSlots).toBe(42);

    const cropTick = advanceCropFieldsAndOrchards({
      buildings: [...buildings, { buildingId: 'warehouse', x: 9, y: 10, tier: 2, level: 1, status: 'active' }],
      tileDetails: { '10,11': { cropPlot: planted.plot }, '11,11': { orchardPlot: createEmptyOrchardPlot() } },
      inventory: {},
      ambientTempC: 18,
      elapsedDays: 1,
    });
    expect(cropTick.tileDetails['10,11'].cropPlot.status).toBe('producing');
    expect(cropTick.inventory.grain).toBe(42);
    expect(cropTick.tileDetails['10,11'].cropPlot.nutrients.N).toBeLessThan(100);

    const afterN = fertilizeCropPlot(cropTick.tileDetails['10,11'].cropPlot, 'manure');
    expect(afterN.nutrients.N).toBeGreaterThan(cropTick.tileDetails['10,11'].cropPlot.nutrients.N);
    const afterP = fertilizeCropPlot({ ...createEmptyCropPlot(), nutrients: { N: 50, P: 50, K: 50 } }, 'bone_meal');
    expect(afterP.nutrients.P).toBe(75);
    const afterK = fertilizeCropPlot({ ...createEmptyCropPlot(), nutrients: { N: 50, P: 50, K: 50 } }, 'wood_ash');
    expect(afterK.nutrients.K).toBe(75);
    expect(RECIPES.smelt_copper_ingot.woodAshOnWoodFuel).toBe(true);

    // Orchard produces daily per planted tree immediately (no 336-day wait!).
    const orchardPlanted = plantOrchardPlot({ plot: createEmptyOrchardPlot(), availableSaplings: 5 });
    const orchardTick = advanceCropFieldsAndOrchards({
      buildings: [...buildings, { buildingId: 'warehouse', x: 9, y: 10, tier: 2, level: 1, status: 'active' }],
      tileDetails: { '11,11': { orchardPlot: orchardPlanted.plot } },
      inventory: {},
      ambientTempC: 18,
      elapsedDays: 1,
    });
    expect(orchardTick.inventory.apples).toBe(5);
    expect(orchardTick.tileDetails['11,11'].orchardPlot.status).toBe('producing');

    // Livestock daily feeding: 1 grain + 1 water -> 1 manure + goat milk (3) / sheep wool (1) / chicken eggs (3).
    const live = advanceDailyLivestock({
      animals: { goat: 1, sheep: 1, chicken: 1, horse: 1 },
      inventory: { grain: 4 },
      water: 10,
    });
    expect(live.produced).toEqual({ manure: 4, milk: 3, wool: 1, eggs: 3 });
    expect(live.water).toBe(6);
    expect(live.inventory.grain).toBeUndefined();
    expect(LIVESTOCK.horse.dailyManure).toBe(1);
  });

  it('plans Continent expeditions (distance * 25) and restricts brought loot to missions with a Caravan', () => {
    const plan = calculateContinentExpeditionPlan({
      from: { x: 10, y: 10 },
      to: { x: 14, y: 10 },
      units: { scout: 1, prospector: 1, caravan: 1 },
    });
    // 4 Continent tiles * 25 sub-tiles * 0.5km = 50 km
    expect(plan.distanceKm).toBe(50);
    expect(plan.carryCapacity).toBe(150);
    expect(plan.foodNeeded).toBeGreaterThanOrEqual(3);

    const fog = new Uint8Array(100 * 100);
    const tile = { x: 14, y: 10, biome: 'grassland', rockType: 'limestone' };

    const scoutOnly = resolveContinentExpedition({
      continentFog: fog,
      continentSize: 100,
      targetTile: tile,
      targetRockOres: ['copper', 'flux'],
      units: { scout: 1, prospector: 1 },
      rng: createPrng(42),
    });
    expect(scoutOnly.newlyRevealedCount).toBe(9);
    expect(scoutOnly.intelOnly).toBe(true);
    expect(scoutOnly.itemsBroughtBack).toEqual({});

    // Expedition carryCapacity stacks additively across combat escorts and caravans (100*18 + 10*150 = 3300).
    const heavyPlan = calculateContinentExpeditionPlan({
      from: { x: 10, y: 10 },
      to: { x: 14, y: 10 },
      units: { spearman: 100, caravan: 10 },
    });
    expect(heavyPlan.carryCapacity).toBe(3300);

    const withCaravan = resolveContinentExpedition({
      continentFog: fog,
      continentSize: 100,
      targetTile: tile,
      targetRockOres: ['copper', 'flux'],
      units: { scout: 1, prospector: 1, gatherer: 1, caravan: 1 },
      rng: createPrng(42),
    });
    expect(withCaravan.intelOnly).toBe(false);
    expect(Object.keys(withCaravan.itemsBroughtBack).length).toBeGreaterThan(0);
  });

  it('computes next-level/tier upgrade previews and aggregated daily village production summaries', () => {
    const whPreview = getBuildingUpgradePreview({
      building: { buildingId: 'warehouse', tier: 1, level: 1 },
    });
    expect(whPreview.nextLevel.targetLevel).toBe(2);
    expect(whPreview.nextLevel.summary).toContain('+238 Storage');
    expect(whPreview.nextTier.summary).toContain('+950 Storage');

    const houseLv5Preview = getBuildingUpgradePreview({
      building: { buildingId: 'house', tier: 1, level: 5 },
    });
    expect(houseLv5Preview.nextLevel).toBeNull();
    expect(houseLv5Preview.nextTier.summary).toContain('+6 Max Pop');

    const wallUnbuiltPreview = getBuildingUpgradePreview({
      building: { buildingId: 'wall', tier: 2, level: 0 },
    });
    expect(wallUnbuiltPreview.nextLevel.summary).toContain('+15% Protection');

    const summary = getVillageDailyProductionSummary({
      buildings: [
        { buildingId: 'well', x: 10, y: 10, tier: 2, level: 1, status: 'active' },
        { buildingId: 'animal_pen', x: 11, y: 10, tier: 2, level: 1, status: 'active' },
        { buildingId: 'stables', x: 12, y: 10, tier: 2, level: 1, status: 'active' },
      ],
      territory: {
        size: 25,
        tiles: Array.from({ length: 625 }, () => ({ isWater: false, buildable: true, forestDensity: 0 })),
      },
      animals: { goat: 2, horse: 1 },
    });
    expect(summary.find((s) => s.resourceId === 'water').ratePerDay).toBe(50);
    expect(summary.find((s) => s.resourceId === 'manure').ratePerDay).toBe(3);
    expect(summary.find((s) => s.resourceId === 'milk').ratePerDay).toBe(6);

    // When includeFarmAttachments is false (sidebar Production), both Pen & Stables manure are excluded
    const sidebarSummary = getVillageDailyProductionSummary({
      buildings: [
        { buildingId: 'well', x: 10, y: 10, tier: 2, level: 1, status: 'active' },
        { buildingId: 'animal_pen', x: 11, y: 10, tier: 2, level: 1, status: 'active' },
        { buildingId: 'stables', x: 12, y: 10, tier: 2, level: 1, status: 'active' },
        { buildingId: 'clay_pit', x: 13, y: 10, tier: 2, level: 1, status: 'active' },
      ],
      territory: {
        size: 25,
        tiles: Array.from({ length: 625 }, () => ({ isWater: false, buildable: true, forestDensity: 0 })),
      },
      tileDetails: { '13,10': { clayLeft: 2500 } },
      animals: { goat: 2, horse: 1 },
      includeFarmAttachments: false,
    });
    expect(sidebarSummary.find((s) => s.resourceId === 'manure')).toBeUndefined();
    expect(sidebarSummary.find((s) => s.resourceId === 'milk')).toBeUndefined();
    expect(sidebarSummary.find((s) => s.resourceId === 'clay').remainingPct).toBe(50);
    expect(sidebarSummary.find((s) => s.resourceId === 'water').remainingPct).toBeNull();

    // Rebalanced sapling drop weights & Timber Camp discovery probabilities
    expect(TILE_ACTION_TABLES.gather.forest.find((e) => e.itemId === 'biome_sapling').weight).toBe(1);
    expect(TIMBER_FOREST_DISCOVERY_BALANCE.categoryWeights.sapling).toBe(12);
    expect(TIMBER_FOREST_DISCOVERY_BALANCE.categoryWeights.predator).toBe(40);
    expect(TIMBER_FOREST_DISCOVERY_BALANCE.categoryWeights.animal).toBe(36);
    expect(TIMBER_FOREST_DISCOVERY_BALANCE.dailyChanceByTier[2]).toBe(0.15);

    // Option S1: Stables breeding slots scale strictly by Tier (1 / 2 / 3 / 4)
    expect(getTotalStablesBreedingSlots([{ buildingId: 'stables', tier: 2, level: 1, status: 'active' }])).toBe(1);
    expect(getTotalStablesBreedingSlots([{ buildingId: 'stables', tier: 2, level: 3, status: 'active' }])).toBe(1);
    expect(getTotalStablesBreedingSlots([{ buildingId: 'stables', tier: 3, level: 1, status: 'active' }])).toBe(2);
    expect(getTotalStablesBreedingSlots([{ buildingId: 'stables', tier: 4, level: 1, status: 'active' }])).toBe(3);
    expect(getTotalStablesBreedingSlots([{ buildingId: 'stables', tier: 5, level: 1, status: 'active' }])).toBe(4);
    const stablesTierPreview = getBuildingUpgradePreview({
      building: { buildingId: 'stables', tier: 2, level: 3 },
    });
    expect(stablesTierPreview.nextTier.summary).toContain('+1 Breeding Slots');
  });

  it('scales Well output by territory + tile moisture, runs 3-day grace + Wall degradation, repairs, and safe demolish checks', () => {
    const well = { instanceId: 'w1', buildingId: 'well', x: 1, y: 1, tier: 2, level: 1, status: 'active', condition: 100 };
    const dryTerritory = {
      size: 5,
      tiles: Array.from({ length: 25 }, () => ({ isWater: false, buildable: true, moisture: 0.1 })),
    };
    const wetTerritory = {
      size: 5,
      tiles: Array.from({ length: 25 }, () => ({ isWater: false, buildable: true, moisture: 0.8 })),
    };

    const dryWell = getBuildingDailyProduction({
      building: well,
      tile: { isWater: false, buildable: true, moisture: 0.1 },
      territory: dryTerritory,
    });
    const wetWell = getBuildingDailyProduction({
      building: well,
      tile: { isWater: false, buildable: true, moisture: 0.9 },
      territory: wetTerritory,
    });
    expect(wetWell[0].ratePerDay).toBeGreaterThan(dryWell[0].ratePerDay);

    // 3-day grace buffer preserves 100% condition; Day 4 decays 2% (reduced by Wall)
    let buildings = [
      { instanceId: 'm0', buildingId: 'main', tier: 2, level: 1, status: 'active', condition: 100, graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS },
      { instanceId: 'h1', buildingId: 'house', tier: 2, level: 1, status: 'active', condition: 100, graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS },
    ];
    const duringGrace = advanceDailyBuildingDegradation({ buildings, elapsedDays: 3 });
    expect(duringGrace.buildings[0].condition).toBe(100);
    expect(duringGrace.abandonedByDegradation).toBe(false);

    const day4NoWall = advanceDailyBuildingDegradation({ buildings: duringGrace.buildings, elapsedDays: 1 });
    expect(day4NoWall.buildings[0].condition).toBe(99);

    const day4WithWall = advanceDailyBuildingDegradation({
      buildings: duringGrace.buildings,
      wall: { tier: 2, level: 1 },
      elapsedDays: 1,
    });
    expect(day4WithWall.buildings[0].condition).toBe(99.15);

    const repairOne = calculateBuildingRepairCost(day4NoWall.buildings[0]);
    const repairAll = calculateRepairAllCost(day4NoWall.buildings);
    expect(Object.keys(repairOne).length).toBeGreaterThan(0);
    expect(repairAll.sticks).toBeGreaterThanOrEqual(repairOne.sticks);

    const crumbled = advanceDailyBuildingDegradation({
      buildings: duringGrace.buildings,
      elapsedDays: 85,
    });
    expect(crumbled.averageCondition).toBeLessThan(20);
    expect(crumbled.abandonedByDegradation).toBe(true);

    // Demolish guards: blocks main, blocks last house, allows excess empty house.
    expect(canDemolishBuilding({ building: buildings[0], buildings, units: {} }).allowed).toBe(false);
    expect(canDemolishBuilding({ building: buildings[1], buildings, units: { gatherer: 5 } }).allowed).toBe(false);
    const twoHouses = [
      ...buildings,
      { instanceId: 'h2', buildingId: 'house', tier: 2, level: 1, status: 'active' },
    ];
    expect(canDemolishBuilding({ building: twoHouses[2], buildings: twoHouses, units: { gatherer: 5 } }).allowed).toBe(true);
  });

  it('handles animal slaughter, forest predator wolf/bear encounters, unit costs & grouped crafting', () => {
    const butchered = slaughterLivestock({ animals: { goat: 2, horse: 1 }, animalId: 'goat', count: 1 });
    expect(butchered.slaughtered).toBe(1);
    expect(butchered.animals.goat).toBe(1);
    expect(butchered.yields).toEqual({ meat: 3, bones: 2, pelts: 1 });

    expect(getUnitTrainingCost('gatherer', [])).toEqual({});
    expect(getUnitTrainingCost('builder', [])).toEqual({});
    expect(getUnitTrainingCost('hunter', [])).toEqual({ sticks: 2 });
    expect(getUnitTrainingCost('hunter', ['stone_tools'])).toEqual({ sticks: 2, small_stones: 1 });

    // Unescorted gatherer encounters predator at <0.14 roll, while hunter slays it for bonus loot.
    const predatorSeq = [0.02, 0.1]; // bear (<0.04) then gatherer casualty (<0.7)
    let idx = 0;
    const riskOutcome = rollForestPredatorEncounter({
      units: { gatherer: 1, hunter: 0 },
      rng: () => predatorSeq[idx++] ?? 0.5,
    });
    expect(riskOutcome.predator).toBe('bear');
    expect(riskOutcome.casualties.gatherer).toBe(1);

    const hunterSlay = rollForestPredatorEncounter({
      units: { gatherer: 1, hunter: 2 },
      rng: () => 0.02,
    });
    expect(hunterSlay.killedPredator).toBe(true);
    expect(hunterSlay.bonusLoot).toEqual({ meat: 5, bones: 4, pelts: 3 });

    // Starter Warehouse (+250 bulk) & Cistern (+25 water bowls); removed vessels/baskets do not inflate caps.
    const storageCap = calculateStorageCapacity(
      [{ buildingId: 'warehouse', tier: 1, level: 1, status: 'active' }],
      {},
    );
    expect(storageCap.generalCapacity).toBe(250);
    expect(storageCap.preservedFoodCapacity).toBe(0);
    expect(calculateWaterCapacity([{ buildingId: 'cistern', tier: 1, level: 1, status: 'active' }], {})).toBe(25);

    // Output-grouped recipes combine alternative smelting variants under 1 button in Foundry.
    expect(TECHNOLOGIES.copper_age.researchMode).toBe('passive');

    const foundryGroups = groupBuildingRecipesByOutput({
      recipeIds: BUILDINGS.foundry.craftsRecipes,
      buildingTier: 2,
      unlockedTechs: ['stone_tools'],
      inventory: { copper_ore: 10, copper_nugget: 20, charcoal: 5, coal: 2, clay: 4, sticks: 4 },
    });
    const copperGroup = foundryGroups.find((g) => g.primaryOutputId === 'copper_ingot');
    expect(copperGroup.recipes).toHaveLength(1);
    expect(copperGroup.activeRecipe.id).toBe('smelt_copper_ingot');
    expect(copperGroup.resolvedPlan.inputs).toEqual({ copper_ore: 5, coal: 1 });
  });

  it('implements multi-tier building evolution, Watchtower 3x3 aura, Option B Refits, Leather/Tools, Ships & Caravan Trade', () => {
    // New buildings automatically spawn at Main's current Age tier (capped by maxTier),
    // with relative displayTier = MainTier - UnlockAgeTier + 1 (at Main T3: House=T3, Kiln=T3, Watchtower=T1).
    expect(BUILDINGS.firepit.maxTier).toBe(5);
    expect(BUILDINGS.kiln.maxTier).toBe(5);
    expect(BUILDINGS.smithy.maxTier).toBe(5);
    expect(BUILDINGS.watchtower.tier).toBe(3);
    expect(BUILDINGS.watchtower.maxTier).toBe(5);
    expect(
      canBuildOrUpgradeBuilding({
        buildingId: 'house',
        currentLevel: 0,
        targetLevel: 1,
        mainTier: 3,
        unlockedTechs: ['wood_tools'],
      }),
    ).toMatchObject({ allowed: true, spawnTier: 3, spawnDisplayTier: 3 });
    expect(
      canBuildOrUpgradeBuilding({
        buildingId: 'kiln',
        currentLevel: 0,
        targetLevel: 1,
        mainTier: 3,
        unlockedTechs: ['wood_tools', 'stone_tools'],
      }),
    ).toMatchObject({ allowed: true, spawnTier: 3, spawnDisplayTier: 3 });
    expect(
      canBuildOrUpgradeBuilding({
        buildingId: 'smithy',
        currentLevel: 0,
        targetLevel: 1,
        mainTier: 3,
        unlockedTechs: ['wood_tools', 'stone_tools'],
      }),
    ).toMatchObject({ allowed: true, spawnTier: 3, spawnDisplayTier: 2 });
    expect(
      canBuildOrUpgradeBuilding({
        buildingId: 'watchtower',
        currentLevel: 0,
        targetLevel: 1,
        mainTier: 3,
        unlockedTechs: ['stone_spear', 'bronze_age', 'bronze_spear'],
      }),
    ).toMatchObject({ allowed: true, spawnTier: 3, spawnDisplayTier: 1 });
    expect(
      canBuildOrUpgradeBuilding({
        buildingId: 'watchtower',
        currentLevel: 0,
        targetLevel: 1,
        mainTier: 4,
        unlockedTechs: ['stone_spear', 'bronze_age', 'bronze_spear'],
      }),
    ).toMatchObject({ allowed: true, spawnTier: 4, spawnDisplayTier: 2 });

    // Buildings can advance Tier from any level (resetting to Lv 1) whenever Main >= targetTier.
    const earlyTierRule = getBuildingTierUpgradeRule({
      building: { buildingId: 'kiln', tier: 1, level: 1, status: 'active' },
      mainTier: 2,
    });
    expect(earlyTierRule.allowed).toBe(true);
    expect(earlyTierRule.targetName).toBe('Brick Kiln');
    expect(earlyTierRule.cost.wood_logs).toBe(10);

    const lockedMainTierRule = getBuildingTierUpgradeRule({
      building: { buildingId: 'kiln', tier: 1, level: 1, status: 'active' },
      mainTier: 1,
    });
    expect(lockedMainTierRule.allowed).toBe(false);
    expect(lockedMainTierRule.targetName).toBe('Brick Kiln');
    expect(lockedMainTierRule.reason).toBe('Requires Main Tier 2.');
    expect(lockedMainTierRule.cost.wood_logs).toBe(10);

    expect(
      getBuildingTierUpgradeRule({
        building: { buildingId: 'kiln', tier: 4, level: 3, status: 'active' },
        mainTier: 4,
      }).allowed,
    ).toBe(false);

    // Watchtower 3x3 aura and Wall overlap cleanly using max() without additive stacking.
    const fortBuildings = [
      { instanceId: 'wt1', buildingId: 'watchtower', x: 10, y: 10, tier: 3, level: 1, status: 'active' },
      { instanceId: 'b1', buildingId: 'mine', x: 11, y: 11, tier: 2, level: 1, status: 'active', condition: 100, graceDaysRemaining: 0 },
      { instanceId: 'b2', buildingId: 'mine', x: 15, y: 15, tier: 2, level: 1, status: 'active', condition: 100, graceDaysRemaining: 0 },
    ];
    expect(getWatchtowerTileDefense(fortBuildings, 11, 11)).toBe(50);
    expect(getWatchtowerTileDefense(fortBuildings, 15, 15)).toBe(0);
    const overlapInside = getEffectiveTileProtection({
      buildings: fortBuildings,
      wall: { tier: 3, level: 1 },
      x: 11,
      y: 11,
    });
    expect(overlapInside.wallDefense).toBe(45);
    expect(overlapInside.towerDefense).toBe(50);
    expect(overlapInside.defensePercent).toBe(50);

    // Bloomery & iron_ingot trigger iron_age / Main Tier 4.
    expect(RECIPES.smelt_iron_ore.unlocksTech).toBe('iron_age');
    expect(
      getMainTierChangeRule({
        currentMainTier: 3,
        targetMainTier: 4,
        unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age', 'bronze_age', 'iron_age'],
      }).targetAge,
    ).toBe('iron');

    // Leatherworking [Research] -> [Craft] groups Salt and Wood Ash variants under Leather.
    expect(TECHNOLOGIES.leather_working.unlocksRecipe).toBe('craft_leather');
    const workshopGroups = groupBuildingRecipesByOutput({
      recipeIds: BUILDINGS.workshop.craftsRecipes,
      unlockedTechs: ['leather_working'],
      inventory: { pelts: 4, salt: 2, wood_ash: 2 },
      water: 10,
    });
    const leatherGroup = workshopGroups.find((g) => g.primaryOutputId === 'leather');
    expect(leatherGroup.recipes).toHaveLength(1);
    expect(leatherGroup.activeRecipe.inputSlots[0].options.map((o) => o.id)).toEqual([
      'tree_bark',
      'salt',
      'wood_ash',
    ]);
    const clothGroup = workshopGroups.find((g) => g.primaryOutputId === 'cloth');
    expect(clothGroup.recipes).toHaveLength(1);
    expect(clothGroup.activeRecipe.inputSlots[0].options.map((o) => [o.id, o.units])).toEqual([
      ['wool', 10],
      ['cotton', 1],
    ]);
    expect(UNITS.fishing_boat.trainingCost.cloth).toBeGreaterThan(0);
    expect(UNITS.transport_ship.trainingCost.cloth).toBeGreaterThan(0);
    expect(UNITS.merchant_ship.trainingCost.cloth).toBeGreaterThan(0);
    expect(UNITS.wagon.trainingCost.cloth).toBeGreaterThan(0);
    expect(BUILDINGS.windmill.cost.cloth).toBeGreaterThan(0);

    // Option A + A2 Barracks per-slot refit calculates ONLY newly upgraded slot costs * count (1 material/tier + secondary).
    const refitLocked = getUnitRefitRule({
      unitId: 'spearman',
      currentCount: 5,
      currentUnitTier: 2,
      unlockedTechs: ['stone_spear'],
      inventory: { bronze_ingot: 20 },
    });
    expect(refitLocked.allowed).toBe(false);
    expect(refitLocked.missingTechs).toEqual(['bronze_spear', 'leather_armor']);

    const refitReady = getUnitRefitRule({
      unitId: 'spearman',
      currentCount: 5,
      currentUnitTier: 2,
      unlockedTechs: ['stone_spear', 'bronze_spear', 'bronze_armor'],
      inventory: { bronze_ingot: 10, sticks: 5, leather: 5 },
    });
    expect(refitReady.allowed).toBe(true);
    expect(refitReady.targetLabel).toBe('Bronze Spear + Bronze Armor');
    expect(refitReady.cost).toEqual({ bronze_ingot: 10, sticks: 5, leather: 5 });
    expect(getUnitTrainingCost('spearman', ['stone_spear', 'bronze_spear', 'bronze_armor'], { spearman: 3 })).toEqual({
      bronze_ingot: 2,
      sticks: 1,
      leather: 1,
    });

    // Independent weapon/armor slot progression (Option A + A2):
    // Spearman with only copper_age uses Stone Spear (small_stones + sticks), 0 armor.
    expect(getUnitTrainingCost('spearman', ['copper_age'], {}, null, { spearman: 0 })).toEqual({
      small_stones: 1,
      sticks: 1,
    });
    const stoneSpearStats = getUnitCombatStats('spearman', { weapon: null, shield: null, armor: null });
    expect(stoneSpearStats.attack).toBe(8);
    expect(stoneSpearStats.defense).toBe(10);
    expect(stoneSpearStats.weaponName).toBe('Stone Spear');
    expect(stoneSpearStats.armorName).toBeNull();

    // Researching bronze_spear alone upgrades NEW Spearman cost/stats immediately without needing bronze_armor!
    expect(
      getUnitTrainingCost('spearman', ['copper_age', 'bronze_spear'], {}, null, { spearman: 0 }),
    ).toEqual({ bronze_ingot: 1, sticks: 1 });
    const bronzeSpearOnlyStats = getUnitCombatStats('spearman', {
      weapon: 'bronze_spear',
      shield: null,
      armor: null,
    });
    expect(bronzeSpearOnlyStats.attack).toBe(14);
    expect(bronzeSpearOnlyStats.defense).toBe(10);

    // Researching leather_armor applies to ALL combat units (+6 Def, +1 leather).
    expect(
      getUnitTrainingCost('spearman', ['copper_age', 'bronze_spear', 'leather_armor'], {}, null, {
        spearman: 0,
      }),
    ).toEqual({ bronze_ingot: 1, sticks: 1, leather: 1 });
    expect(
      getUnitCombatStats('cavalry', { weapon: 'copper_sword', shield: null, armor: 'leather_armor' }).defense,
    ).toBe(17);
    expect(
      getUnitCombatStats('swordsman', { weapon: 'copper_sword', shield: 'wood_shield', armor: 'leather_armor' }).defense,
    ).toBe(15);

    // Armed escorts (Archers) clear Forest predators cleanly without Gatherer loss.
    const escorted = rollForestPredatorEncounter({
      units: { gatherer: 2, archer: 1 },
      unlockedTechs: ['wood_bow', 'copper_knife'],
      rng: () => 0.02,
    });
    expect(escorted.killedPredator).toBe(true);
    expect(escorted.casualties).toEqual({ gatherer: 0, hunter: 0 });
    expect(escorted.bonusLoot.meat).toBe(6);

    // Transport Ships add 400 cargo capacity and Port fishes continuously.
    const navalPlan = calculateContinentExpeditionPlan({
      from: { x: 10, y: 10 },
      to: { x: 14, y: 13 },
      units: { transport_ship: 2 },
      nowMs: 0,
    });
    expect(navalPlan.carryCapacity).toBe(800);
    // Port itself produces 0 fish; idle Fishing Boats produce fish scaled by Port tier & level.
    expect(
      getBuildingDailyProduction({
        building: { buildingId: 'port', tier: 3, level: 1, status: 'active' },
        tile: { isWater: false, buildable: true },
        idleFishingBoats: 0,
      }),
    ).toEqual([]);
    expect(
      getBuildingDailyProduction({
        building: { buildingId: 'port', tier: 3, level: 1, status: 'active' },
        tile: { isWater: false, buildable: true },
        idleFishingBoats: 2,
      })[0],
    ).toMatchObject({ resourceId: 'fish', ratePerDay: 20 });

    // Inter-Territory Caravan trade plan scales distanceKm (distance * 12.5 km), caravansNeeded, arrival & return.
    const tradePlan = calculateMarketTradePlan({
      from: { x: 10, y: 10 },
      to: { x: 14, y: 13 },
      offerId: 'wood_logs',
      offerQty: 100, // sizeClass 3 -> 300 bulk -> ceil(300/150) = 2 Caravans
      nowMs: 1000,
    });
    expect(tradePlan.distanceTiles).toBe(5);
    expect(tradePlan.distanceKm).toBe(62.5);
    expect(tradePlan.caravansNeeded).toBe(2);
    expect(tradePlan.arrivesAtMs).toBeGreaterThan(1000);
    expect(tradePlan.returnsAtMs).toBeGreaterThan(tradePlan.arrivesAtMs);
  });

  it('produces grain + straw daily, reserves pop during timed unit recruitment, and enforces 10% cancel window', () => {
    const grainPlot = {
      ...createEmptyCropPlot(),
      cropId: 'grain',
      plantedSlots: 12,
      survivingSlots: 12,
      status: 'producing',
      nutrients: { N: 100, P: 100, K: 100 },
    };
    const tick = advanceCropFieldsAndOrchards({
      buildings: [
        { buildingId: 'warehouse', x: 9, y: 10, tier: 2, level: 1, status: 'active' },
        { buildingId: 'crop_field', x: 10, y: 10, tier: 2, level: 1, status: 'active' },
      ],
      tileDetails: { '10,10': { cropPlot: grainPlot } },
      inventory: {},
      ambientTempC: 18,
      elapsedDays: 1,
    });
    expect(tick.inventory.grain).toBe(12);
    expect(tick.inventory.straw).toBe(Math.max(1, Math.round(12 * 0.6)));

    expect(UNITS.gatherer.trainingTimeHours).toBe(0.15);
    expect(UNITS.hunter.trainingTimeHours).toBe(0.2);
    expect(UNITS.builder.trainingTimeHours).toBe(0.15);
    expect(UNITS.transport_ship.trainingTimeHours).toBeGreaterThan(UNITS.spearman.trainingTimeHours);

    expect(
      calculatePopUsed({
        units: { gatherer: 1 },
        buildings: [{ buildingId: 'main', status: 'active' }],
        tasks: [
          { kind: 'train_unit', unitId: 'hunter', quantity: 1, resolvedTrain: false },
          { kind: 'train_unit', unitId: 'cavalry', quantity: 1, resolvedTrain: true },
        ],
      }),
    ).toBe(2);

    expect(TASK_CANCEL_WINDOW_RATIO).toBe(0.1);
    const craftTask = { startedAtMs: 1000, completedAtMs: 11000 };
    expect(canCancelTask(craftTask, 1000)).toEqual({ allowed: true, remainingCancelVirtualMs: 1000 });
    expect(canCancelTask(craftTask, 2000)).toEqual({ allowed: true, remainingCancelVirtualMs: 0 });
    expect(canCancelTask(craftTask, 2001)).toEqual({ allowed: false, remainingCancelVirtualMs: 0 });

    const expeditionTask = { startedAtMs: 0, completedAtMs: 4000, returnsAtMs: 10000 };
    expect(canCancelTask(expeditionTask, 1000).allowed).toBe(true);
    expect(canCancelTask(expeditionTask, 1001).allowed).toBe(false);

    // Consecutive multi-item queue: item #1 locks after 10%, while unstarted items 2..N stay cancellable (`waiting_only`).
    const stackedQueueTask = {
      kind: 'craft',
      quantity: 3,
      startedAtMs: 0,
      currentItemStartedAtMs: 0,
      nextItemCompletedAtMs: 10_000,
      completedAtMs: 30_000,
    };
    expect(getTaskCancelInfo(stackedQueueTask, 500).cancelMode).toBe('all');
    expect(getTaskCancelInfo(stackedQueueTask, 1_500)).toMatchObject({
      allowed: true,
      cancelMode: 'waiting_only',
    });
    const waitingQueueTask = {
      kind: 'craft',
      quantity: 2,
      startedAtMs: 30_000,
      currentItemStartedAtMs: 30_000,
      nextItemCompletedAtMs: 40_000,
      completedAtMs: 50_000,
    };
    expect(getTaskCancelInfo(waitingQueueTask, 1_500).cancelMode).toBe('all');
    expect(getTaskPhase(waitingQueueTask, 1_500).phase).toBe('queued');
  });

  it('scales dynamic City footprint by Main Tier and scopes City Wall protection to active city tiles', () => {
    expect(CITY_SIZE_BY_MAIN_TIER).toEqual({ 1: 1, 2: 5, 3: 9, 4: 13, 5: 21 });

    expect(isTileInCityZone({ x: 12, y: 12, mainTier: 1 })).toBe(true);
    expect(isTileInCityZone({ x: 11, y: 12, mainTier: 1 })).toBe(false);
    expect(getCityZoneBounds({ mainTier: 1 }).size).toBe(1);

    expect(getCityZoneBounds({ mainTier: 2 }).size).toBe(3);
    expect(isTileInCityZone({ x: 12, y: 12, mainTier: 2 })).toBe(true);
    expect(isTileInCityZone({ x: 11, y: 12, mainTier: 2 })).toBe(true);
    expect(isTileInCityZone({ x: 11, y: 11, mainTier: 2 })).toBe(false);

    expect(getCityZoneBounds({ mainTier: 3 })).toMatchObject({
      size: 3,
      minX: 11,
      maxX: 13,
      minY: 11,
      maxY: 13,
    });
    expect(isTileInCityZone({ x: 11, y: 13, mainTier: 3 })).toBe(true);
    expect(isTileInCityZone({ x: 10, y: 12, mainTier: 3 })).toBe(false);
    expect(isTileInCityZone({ x: 9, y: 9, mainTier: 5, isCapital: false })).toBe(false);
    expect(isTileInCityZone({ x: 9, y: 9, mainTier: 5, isCapital: true })).toBe(true);

    const bronzeVillage = [{ instanceId: 'm0', buildingId: 'main', x: 12, y: 12, tier: 3, level: 1, status: 'active' }];
    const insideProt = getEffectiveTileProtection({
      buildings: bronzeVillage,
      wall: { tier: 3, level: 1 },
      x: 11,
      y: 11,
    });
    const outsideProt = getEffectiveTileProtection({
      buildings: bronzeVillage,
      wall: { tier: 3, level: 1 },
      x: 15,
      y: 15,
    });
    expect(insideProt.wallDefense).toBe(45);
    expect(outsideProt.wallDefense).toBe(0);
    expect(outsideProt.defensePercent).toBe(0);
  });

  it('implements Stage 6 Iron Age: evolving buildings, Coal/Steel smelting, Iron/Crossbow refits, Mills, Ruins, Colonization, Abandoned Conquest & Capital cap', () => {
    // 1. Evolving building names & maxLevel overrides (Tent->Brick Villa, Firepit T1 maxLevel 1 -> Drying & Smoking -> Smokehouse -> Bakery).
    expect(getBuildingTierConfig('house', 1).name).toBe('Tent');
    expect(getBuildingTierConfig('house', 2).name).toBe('Mud Hut');
    expect(getBuildingTierConfig('house', 3).name).toBe('Wood House');
    expect(getBuildingTierConfig('house', 4).name).toBe('Stone House');
    expect(getBuildingTierConfig('house', 5).name).toBe('Brick House');
    expect(getBuildingTierConfig('firepit', 1).maxLevel).toBe(1);
    expect(getBuildingTierConfig('firepit', 2).maxLevel).toBe(3);
    expect(getBuildingTierConfig('foundry', 3).name).toBe('Bronze Bloomery');
    expect(getBuildingTierConfig('foundry', 4).name).toBe('Iron Blast Furnace');
    expect(getBuildingTierConfig('smithy', 4).name).toBe('Iron Blacksmith');

    // Firepit Tier 1 cannot upgrade to Lv 2, but can advance to Tier 2 (Hearth) when Main >= Tier 2.
    expect(
      canBuildOrUpgradeBuilding({
        buildingId: 'firepit',
        currentLevel: 1,
        targetLevel: 2,
        buildingTier: 1,
        mainTier: 2,
      }).allowed,
    ).toBe(false);
    expect(
      getBuildingTierUpgradeRule({
        building: { buildingId: 'firepit', tier: 1, level: 1, status: 'active' },
        mainTier: 2,
      }).allowed,
    ).toBe(true);

    // 2. Coal/Charcoal smelting & Steel Age trigger.
    expect(RECIPES.smelt_steel_ingot_coal.unlocksTech).toBe('steel_age');
    expect(RECIPES.smelt_steel_ingot_charcoal.unlocksTech).toBe('steel_age');
    expect(
      isTechTriggerSatisfied('steel_age', { craftedCounts: { steel_ingot: 1 } }),
    ).toBe(true);

    // 3. Decoupled Steel Age T5 Main vs Capital Promotion (max 1 Capital via Academy/Promotion).
    const steelTechs = ['wood_tools', 'stone_tools', 'copper_age', 'bronze_age', 'iron_age', 'steel_age'];
    expect(
      getMainTierChangeRule({
        currentMainTier: 4,
        targetMainTier: 5,
        unlockedTechs: steelTechs,
        hasExistingCapital: false,
      }).allowed,
    ).toBe(true);
    expect(
      getMainTierChangeRule({
        currentMainTier: 4,
        targetMainTier: 5,
        unlockedTechs: steelTechs,
        hasExistingCapital: true,
      }).allowed,
    ).toBe(true);

    // 4. Multi-tier refits (Archer T2 -> T3 -> T4 Longbow -> T5 Crossbow) & Iron units (Knight, Wagon, Merchant Ship).
    expect(
      isTechTriggerSatisfied('crossbow', { unlockedTechs: [] }),
    ).toBe(false);
    const archerToCrossbow = getUnitRefitRule({
      unitId: 'archer',
      currentCount: 4,
      currentUnitTier: 4,
      unlockedTechs: ['crossbow'],
      inventory: { iron_ingot: 20, planks: 20, rope: 20 },
    });
    expect(archerToCrossbow.allowed).toBe(true);
    expect(archerToCrossbow.targetTier).toBe(5);
    expect(archerToCrossbow.targetLabel).toBe('Crossbow');
    expect(getUnitCombatStats('archer', 5).attack).toBe(42);
    expect(UNITS.knight.popCost).toBe(2);
    expect(UNITS.wagon.carryCapacity).toBe(400);
    expect(UNITS.merchant_ship.carryCapacity).toBe(1000);

    // 5. Academy-tech-gated Windmill (50%..150% elevation scaling) & Watermill (100% stable), 1 slot per level.
    expect(
      canBuildOrUpgradeBuilding({
        buildingId: 'windmill',
        currentLevel: 0,
        mainTier: 4,
        unlockedTechs: ['iron_saw'],
      }).allowed,
    ).toBe(false);
    expect(
      canBuildOrUpgradeBuilding({
        buildingId: 'windmill',
        currentLevel: 0,
        mainTier: 4,
        unlockedTechs: ['iron_saw', 'tech_windmill'],
      }).allowed,
    ).toBe(true);

    expect(getMillEfficiencyMultiplier({ buildingId: 'windmill' }, { elevation: 0.38 })).toBe(0.5);
    expect(getMillEfficiencyMultiplier({ buildingId: 'windmill' }, { elevation: 0.78 })).toBe(1.5);
    expect(getMillEfficiencyMultiplier({ buildingId: 'watermill' }, { elevation: 0.38 })).toBe(1.0);
    expect(getMillSlotCount({ buildingId: 'windmill', level: 3 })).toBe(3);

    const millTerritory = {
      size: 25,
      tiles: Array.from({ length: 625 }, () => ({ elevation: 0.78, isWater: false, buildable: true })),
    };
    const millSim = advanceMillAutoCrafting({
      buildings: [
        { buildingId: 'warehouse', tier: 4, level: 1, status: 'active' },
        {
          instanceId: 'wm-1',
          buildingId: 'windmill',
          x: 10,
          y: 10,
          tier: 4,
          level: 2,
          status: 'active',
          autoRecipes: ['saw_planks', 'braid_rope_straw'],
        },
      ],
      territory: millTerritory,
      inventory: { wood_logs: 100, straw: 200 },
      water: 20,
      unlockedTechs: ['iron_saw'],
      deltaVirtualMs: REAL_MS_PER_INGAME_DAY,
    });
    // At 1.5x speed over 24h = 36h per parallel slot:
    // Slot 1 runs 48x saw_planks (0.75h -> +192 planks) & Slot 2 runs 45x braid_rope_straw (0.80h -> +45 rope).
    expect(millSim.inventory.planks).toBe(192);
    expect(millSim.inventory.rope).toBe(45);

    // Upfront deduction check: half-finished 0.4h watermill craft deducts 2 wood_logs immediately and completes on next 0.4h.
    const halfMill = advanceMillAutoCrafting({
      buildings: [
        { buildingId: 'warehouse', tier: 4, level: 1, status: 'active' },
        {
          instanceId: 'wm-upfront',
          buildingId: 'watermill',
          x: 10,
          y: 10,
          tier: 4,
          level: 1,
          status: 'active',
          autoRecipes: ['saw_planks'],
        },
      ],
      territory: millTerritory,
      inventory: { wood_logs: 4 },
      water: 0,
      unlockedTechs: ['iron_saw'],
      deltaVirtualMs: REAL_MS_PER_INGAME_DAY / 60, // 0.4h
    });
    expect(halfMill.inventory.wood_logs).toBe(2);
    expect(halfMill.inventory.planks ?? 0).toBe(0);
    expect(halfMill.craftedBatches).toHaveLength(0);

    const finishMill = advanceMillAutoCrafting({
      buildings: [
        { buildingId: 'warehouse', tier: 4, level: 1, status: 'active' },
        {
          instanceId: 'wm-upfront',
          buildingId: 'watermill',
          x: 10,
          y: 10,
          tier: 4,
          level: 1,
          status: 'active',
          autoRecipes: ['saw_planks'],
        },
      ],
      territory: millTerritory,
      inventory: halfMill.inventory,
      water: 0,
      unlockedTechs: ['iron_saw'],
      craftedCounts: halfMill.craftedCounts,
      autoCraftCarry: halfMill.autoCraftCarry,
      deltaVirtualMs: REAL_MS_PER_INGAME_DAY / 60, // remaining 0.4h finishes first craft without extra logs when 0 left? Wait: logs still = 2, finishes 1st (+4 planks) and immediately deducts 2nd!
    });
    expect(finishMill.inventory.planks).toBe(4);
    expect(finishMill.craftedBatches).toEqual([{ recipeId: 'saw_planks', count: 1 }]);

    // 6. Repeatable Ruin expeditions drop Ancient Blueprint items while Ruin Academy pool has undiscovered techs.
    const ruinTile = { x: 15, y: 15, biome: 'grassland', rockType: 'shale', isRuin: true };
    const firstRuin = resolveContinentExpedition({
      continentFog: new Uint8Array(100 * 100),
      continentSize: 100,
      targetTile: ruinTile,
      targetRockOres: ['iron', 'coal'],
      units: { scout: 1, caravan: 1 },
      unlockedTechs: [],
      rng: createPrng(99),
    });
    expect(firstRuin.blueprintDropped).toBe('ancient_blueprint');
    expect(Object.keys(firstRuin.itemsBroughtBack).length).toBeGreaterThan(0);

    const allDoneRuin = resolveContinentExpedition({
      continentFog: new Uint8Array(100 * 100),
      continentSize: 100,
      targetTile: ruinTile,
      targetRockOres: ['iron', 'coal'],
      units: { scout: 1, caravan: 1 },
      unlockedTechs: ['crossbow', 'tech_windmill', 'tech_watermill', 'tech_catapult', 'tech_trebuchet'],
      rng: createPrng(99),
    });
    expect(allDoneRuin.blueprintDropped).toBeNull();
    expect(Object.keys(allDoneRuin.itemsBroughtBack).length).toBeGreaterThan(0);

    // 7. Colonization plan (1 Builder + transport carry + 2x food/water + starter bundle) & Colony starter inventory.
    expect(COLONY_STARTER_INVENTORY.copper_ingot).toBe(4);
    const colBlocked = calculateColonizationPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      targetTile: { x: 12, y: 10, buildable: true, isObelisk: false },
      units: { builder: 1 },
      inventory: COLONY_STARTER_COST,
      storedFood: 500,
      water: 500,
    });
    expect(colBlocked.allowed).toBe(false);

    const colReady = calculateColonizationPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      targetTile: { x: 12, y: 10, buildable: true, isObelisk: false },
      units: { builder: 1, wagon: 1 },
      inventory: COLONY_STARTER_COST,
      storedFood: 500,
      water: 500,
    });
    expect(colReady.allowed).toBe(true);
    expect(colReady.plan.foodNeeded).toBeGreaterThanOrEqual(6);

    // 8. Abandoned Village conquest requires 1 Knight + sufficient attack vs Bandit defense (`tier * 40`).
    const conqNoKnight = calculateConquerAbandonedPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      units: { swordsman: 5 },
      abandonedMainTier: 3,
      storedFood: 500,
      water: 500,
    });
    expect(conqNoKnight.allowed).toBe(false);

    const conqWeak = calculateConquerAbandonedPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      units: { knight: 1 }, // 53 atk < 350 bandit power for Tier 3
      abandonedMainTier: 3,
      storedFood: 500,
      water: 500,
    });
    expect(conqWeak.allowed).toBe(false);
    expect(conqWeak.banditPower).toBe(350);

    const conqReady = calculateConquerAbandonedPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      units: { knight: 1, swordsman: 12 },
      unitTiers: { swordsman: 4 }, // 39 + 12*28 = 375 >= 350
      abandonedMainTier: 3,
      storedFood: 500,
      water: 500,
    });
    expect(conqReady.allowed).toBe(true);
    expect(BUILDINGS.windmill.requiredTechs).toContain('tech_windmill');
  });
});

describe('Stage 7 Steel Age: Tier 5 evolution, Mythic Steels, 3-Depth Obelisk & Settlement Support/Convoys', () => {
  it('supports Tier 5 buildings, Steel tools, and Black/Red/Blue Mythic Steel tool infusions', () => {
    expect(BUILDINGS.firepit.maxTier).toBe(5);
    expect(BUILDINGS.kiln.maxTier).toBe(5);
    expect(BUILDINGS.smithy.maxTier).toBe(5);
    expect(BUILDINGS.warehouse.maxTier).toBe(5);
    expect(BUILDINGS.market.maxTier).toBe(5);
    expect(BUILDINGS.windmill.maxTier).toBe(5);
    expect(BUILDINGS.watermill.maxTier).toBe(5);
    expect(BUILDINGS.wall.maxTier).toBe(5);

    expect(
      RECIPES.smelt_black_steel_coal.inputSlots.find((s) => s.id === 'nickel').options.map((o) => o.id),
    ).toEqual(['nickel_ore', 'nickel_nugget']);
    expect(
      RECIPES.smelt_black_steel_coal.inputSlots.find((s) => s.id === 'catalyst').options.map((o) => o.id),
    ).toEqual(['gems', 'gems_nugget']);
    expect(
      RECIPES.smelt_red_steel_coal.inputSlots.find((s) => s.id === 'catalyst').options.map((o) => o.id),
    ).toEqual(['gold_ore', 'gold_nugget']);
    expect(
      RECIPES.smelt_blue_steel_coal.inputSlots.find((s) => s.id === 'catalyst').options.map((o) => o.id),
    ).toEqual(['silver_ore', 'silver_nugget']);
    expect(RECIPES.smelt_black_steel_coal.minBuildingTier).toBe(5);

    const ironUnlocked = ['wood_tools', 'stone_tools', 'copper_age', 'bronze_age', 'iron_age', 'stone_axe', 'copper_axe', 'bronze_axe', 'iron_axe'];
    const steelUnlocked = [...ironUnlocked, 'steel_age', 'steel_axe'];
    const baseSteelAxe = getBestUnlockedTool(steelUnlocked, 'axe');
    expect(baseSteelAxe.id).toBe('steel_axe');

    const blackAxe = getBestUnlockedTool([...steelUnlocked, 'black_steel_alloy'], 'axe', 'black');
    const redAxe = getBestUnlockedTool([...steelUnlocked, 'red_steel_alloy'], 'axe', 'red');
    const blueAxe = getBestUnlockedTool([...steelUnlocked, 'blue_steel_alloy'], 'axe', 'blue');
    expect(blackAxe.modifiers.yieldBonus).toBe(MYTHIC_STEEL_SPECS.black.toolModifiers.yieldBonus);
    expect(blackAxe.modifiers.nothingWeightMultiplier).toBe(
      MYTHIC_STEEL_SPECS.black.toolModifiers.nothingWeightMultiplier,
    );
    expect(redAxe.modifiers.workSpeedMultiplier).toBe(
      MYTHIC_STEEL_SPECS.red.toolModifiers.workSpeedMultiplier,
    );
    expect(blueAxe.modifiers.workSpeedMultiplier).toBe(
      MYTHIC_STEEL_SPECS.blue.toolModifiers.workSpeedMultiplier,
    );

    // Without researching steel tool or alloy tech, mythic coating does not trigger.
    expect(getBestUnlockedTool(ironUnlocked, 'axe', 'black').id).toBe('iron_axe');
    expect(getBestUnlockedTool(steelUnlocked, 'axe', 'black').mythicSteel).toBeUndefined();
  });

  it('refits combat divisions to Tier 5 Steel and infuses Black/Red/Blue Mythic Steel traits', () => {
    const steelCombatTechs = [
      'wood_tools',
      'stone_tools',
      'copper_age',
      'bronze_age',
      'iron_age',
      'steel_age',
      'bronze_sword',
      'bronze_shield',
      'iron_sword',
      'iron_shield',
      'iron_armor',
      'steel_sword',
      'steel_shield',
      'steel_armor',
      'black_steel_alloy',
      'red_steel_alloy',
    ];

    const t5Refit = getUnitRefitRule({
      unitId: 'swordsman',
      currentCount: 2,
      currentUnitTier: 4,
      unlockedTechs: steelCombatTechs,
      inventory: { steel_ingot: 6, planks: 4, leather: 2, cloth: 2 },
    });
    expect(t5Refit.targetTier).toBe(5);
    expect(t5Refit.targetLabel).toBe('Steel Greatsword + Steel Tower Shield + Steel Plate Armor');
    expect(t5Refit.cost).toEqual({ steel_ingot: 6, planks: 4, leather: 2, cloth: 2 });
    expect(t5Refit.allowed).toBe(true);

    const stdStats = getUnitCombatStats('swordsman', 5, null);
    const blackStats = getUnitCombatStats('swordsman', 5, 'black');
    const redStats = getUnitCombatStats('swordsman', 5, 'red');
    const blueStats = getUnitCombatStats('swordsman', 5, 'blue');
    expect(blackStats.defense).toBeGreaterThan(stdStats.defense);
    expect(redStats.attack).toBeGreaterThan(stdStats.attack);
    expect(blueStats.attack).toBeGreaterThan(stdStats.attack);

    const mythicRules = getUnitMythicRefitRules({
      unitId: 'swordsman',
      currentCount: 3,
      currentUnitTier: 5,
      currentMythicSteel: null,
      unlockedTechs: steelCombatTechs,
      inventory: { black_steel_ingot: 3, red_steel_ingot: 2 },
    });
    const blackRule = mythicRules.find((r) => r.mythicId === 'black');
    const redRule = mythicRules.find((r) => r.mythicId === 'red');
    const blueRule = mythicRules.find((r) => r.mythicId === 'blue');
    expect(blackRule.allowed).toBe(true);
    expect(blackRule.cost).toEqual({ black_steel_ingot: 3 });
    expect(redRule.allowed).toBe(false); // only 2 ingots for 3 units
    expect(blueRule.hasTech).toBe(false);
  });

  it('resolves 3-Depth Obelisk expeditions (wipeout when weak, casualties + 1-time Mythic Blueprints when strong)', () => {
    const obeliskTile = { x: 50, y: 50, isObelisk: true, buildable: true, rockType: 'granite' };

    // Underpowered force gets 100% wiped out with 0 loot.
    const weakPlan = calculateObeliskExpeditionPlan({
      from: { x: 48, y: 50 },
      to: obeliskTile,
      depthId: 'outer_ring',
      units: { swordsman: 2 },
      unitTiers: { swordsman: 4 },
      storedFood: 500,
      water: 500,
    });
    expect(weakPlan.allowed).toBe(true);
    expect(weakPlan.willWipeOut).toBe(true);
    expect(weakPlan.guardianPower).toBe(OBELISK_DEPTHS.outer_ring.guardianPower);

    const wipedOutcome = resolveObeliskExpedition({
      continentFog: new Uint8Array(100 * 100),
      continentSize: 100,
      targetTile: obeliskTile,
      depthId: 'outer_ring',
      units: { swordsman: 2, caravan: 1 },
      unitTiers: { swordsman: 4 },
      unlockedBlueprints: [],
      rng: createPrng(7),
    });
    expect(wipedOutcome.victory).toBe(false);
    expect(wipedOutcome.wipedOut).toBe(true);
    expect(wipedOutcome.casualties).toEqual({ swordsman: 2, caravan: 1 });
    expect(wipedOutcome.itemsBroughtBack).toEqual({});
    expect(wipedOutcome.blueprintDropped).toBeNull();

    // Strong Steel/Mythic army overcomes the 80,000-power Core.
    const strongPlan = calculateObeliskExpeditionPlan({
      from: { x: 48, y: 50 },
      to: obeliskTile,
      depthId: 'core',
      units: { knight: 1000, swordsman: 800, wagon: 100 },
      unitTiers: { knight: 5, swordsman: 5 },
      unitMythicSteels: { knight: 'blue', swordsman: 'black' },
      storedFood: 50000,
      water: 50000,
    });
    expect(strongPlan.willWipeOut).toBe(false);

    const coreVictory = resolveObeliskExpedition({
      continentFog: new Uint8Array(100 * 100),
      continentSize: 100,
      targetTile: obeliskTile,
      depthId: 'core',
      units: { knight: 1000, swordsman: 800, wagon: 100 },
      unitTiers: { knight: 5, swordsman: 5 },
      unitMythicSteels: { knight: 'blue', swordsman: 'black' },
      unlockedBlueprints: [],
      rng: createPrng(1), // low roll guarantees Core 65% blueprint roll triggers
    });
    expect(coreVictory.victory).toBe(true);
    expect(coreVictory.wipedOut).toBe(false);
    expect(Object.keys(coreVictory.itemsBroughtBack).length).toBeGreaterThan(0);

    // Obelisk blueprint never drops once all 3 Obelisk Mythic Alloys are unlocked.
    const repeatCore = resolveObeliskExpedition({
      continentFog: new Uint8Array(100 * 100),
      continentSize: 100,
      targetTile: obeliskTile,
      depthId: 'core',
      units: { knight: 1000, swordsman: 800, wagon: 100 },
      unitTiers: { knight: 5, swordsman: 5 },
      unlockedTechs: ['black_steel_alloy', 'red_steel_alloy', 'blue_steel_alloy'],
      rng: createPrng(1),
    });
    expect(repeatCore.blueprintDropped).toBeNull();
  });

  it('plans 1-way Tribal-Wars Support Garrisons and 2-way Resource Convoys within carry capacity', () => {
    const sup = calculateSupportPlan({
      from: { x: 10, y: 10 },
      to: { x: 14, y: 10 },
      units: { swordsman: 5, cavalry: 3 },
      storedFood: 500,
      water: 500,
      nowMs: 1000,
    });
    expect(sup.allowed).toBe(true);
    expect(sup.plan.arrivesAtMs).toBe(sup.plan.returnsAtMs);
    expect(sup.plan.arrivesAtMs).toBeGreaterThan(1000);

    const badCargo = calculateSendResourcesPlan({
      from: { x: 10, y: 10 },
      to: { x: 14, y: 10 },
      units: { caravan: 1 }, // 150 bulk
      cargoResources: { iron_ingot: 100 }, // 200 bulk > 150
      inventory: { iron_ingot: 200, berries: 500 },
      storedFood: 500,
      water: 500,
    });
    expect(badCargo.allowed).toBe(false);

    const goodCargo = calculateSendResourcesPlan({
      from: { x: 10, y: 10 },
      to: { x: 14, y: 10 },
      units: { caravan: 1 }, // 150 bulk
      cargoResources: { iron_ingot: 50 }, // 100 bulk <= 150
      inventory: { iron_ingot: 200, berries: 500 },
      storedFood: 500,
      water: 500,
      nowMs: 1000,
    });
    expect(goodCargo.allowed).toBe(true);
    expect(goodCargo.cargoBulk).toBe(100);
    expect(goodCargo.plan.returnsAtMs).toBeGreaterThan(goodCargo.plan.arrivesAtMs);
  });

  it('computes unit combat Base + Gear bonuses and tracks persistent tile remaining deposits', () => {
    const sw2 = getUnitCombatStats('swordsman', 2);
    expect(sw2.baseAttack).toBe(8);
    expect(sw2.baseDefense).toBe(5);
    expect(sw2.gearAttack).toBe(4);
    expect(sw2.gearDefense).toBe(4);
    expect(sw2.attack).toBe(12);
    expect(sw2.defense).toBe(9);

    const sw5 = getUnitCombatStats('swordsman', 5);
    expect(sw5.attack).toBe(42);
    expect(sw5.defense).toBe(69);

    const tile = {
      isWater: false,
      buildable: true,
      forestDensity: 0.8,
      ores: { iron: 0.5, coal: 0.02, copper: 0 },
    };
    const full = getTileRemainingResources(tile, {});
    expect(full.woodLeft).toBe(full.woodMax);
    expect(full.stoneLeft).toBe(8000);
    expect(full.clayLeft).toBe(5000);
    expect(full.oreLeft.iron).toBe(6000);
    expect(full.oreLeft.coal).toBe(240);
    expect(full.oreLeft.copper).toBe(0);

    const depleted = getTileRemainingResources(tile, {
      forestLeft: 12000,
      stoneLeft: 40000,
      clayLeft: 8000,
      oreLeft: { iron: 25000, coal: 500, copper: 0 },
    });
    expect(depleted.woodLeft).toBe(12000);
    expect(depleted.stoneLeft).toBe(40000);
    expect(depleted.clayLeft).toBe(8000);
    expect(depleted.totalOreLeft).toBe(25500);
  });
});
