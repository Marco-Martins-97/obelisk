import { describe, expect, it } from 'vitest';
import {
  ACADEMY_BALANCE,
  ANIMAL_PEN_SPECIES,
  BREEDING_BALANCE,
  BUILDINGS,
  CAPITAL_PROMOTION_BALANCE,
  COMBAT_DIFFICULTY_BALANCE,
  CRAFT_LINES_BY_TIER,
  CROPS,
  DAYS_PER_SEASON,
  DAYS_PER_YEAR,
  EXTRACTION_BALANCE,
  FARM_AOE_TILES,
  FARMING_BALANCE,
  GAME_BALANCE,
  OBELISK_DEPTHS,
  ORCHARD_TREES,
  REAL_MS_PER_INGAME_DAY,
  REAL_MS_PER_INGAME_HOUR,
  RECIPES,
  RESOURCES,
  SAVE_STORAGE_VERSION,
  STABLES_SPECIES,
  STARTER_LAYOUT,
  TECHNOLOGIES,
  WATER_BARREL_BALANCE,
  advanceContinuousProduction,
  advanceCropFieldsAndOrchards,
  advanceDailyApiaries,
  advanceDailyBreedingJobs,
  advanceMillAutoCrafting,
  calculateBuildTimestamps,
  calculateBuildingRepairCost,
  calculateColonizationPlan,
  calculateConquerAbandonedPlan,
  calculateFarmMaxAttachments,
  calculateLevelUpgradeCost,
  calculateLevelUpgradeTimeHours,
  calculateMaxPopulation,
  calculateScaledActionHours,
  calculateStorageCapacity,
  calculateWaterCapacity,
  canBuildOrUpgradeBuilding,
  canStartStablesBreeding,
  clearCropPlot,
  clearOrchardPlot,
  createBreedingJob,
  createEmptyCropPlot,
  createEmptyOrchardPlot,
  createPrng,
  createSandboxClimateEvent,
  getAcademyBlueprintOptions,
  getActiveClimateEvents,
  getAnimalHousingRemainingForSpecies,
  getAnimalHousingStatus,
  getBuildingAoePreview,
  getBuildingCraftLines,
  getBuildingDailyProduction,
  getBuildingTierConfig,
  getBuildingTierUpgradeRule,
  getBuildingWorkersRequired,
  getCapitalPromotionRule,
  getCityZoneTileCount,
  getExtractionAoeTileCount,
  getMainTierChangeRule,
  getMillSlotDailyRate,
  getTerritoryClimateModifiers,
  getTileMaskCoords,
  getTileMaskOffsets,
  getTileRemainingResources,
  initializeAreaTileDeposits,
  isLiveAnimalResourceId,
  isTileInCityZone,
  plantCropPlot,
  plantOrchardPlot,
  pickStarterSpawnTile,
  resolveAcademyBlueprintUnlock,
  rollDailyTimberForestDiscoveries,
  rollQueenBeeCapture,
  unpackWaterBarrels,
  validateBuildingPlacement,
  advanceDailyRats,
  calculateLocalBarterExchange,
  calculatePortVesselCap,
  getActivePortVesselCount,
  buildProspectionReport,
  resolveTeamActionYield,
} from '../index.js';

describe('Stage 8 Economy, Balance Registry, Tile Masks & Zero Soft-Locks', () => {
  it('exposes central GAME_BALANCE registry, v3 save version, and 5-building starter cross', () => {
    expect(SAVE_STORAGE_VERSION).toBe('v3');
    expect(GAME_BALANCE.SAVE_STORAGE_VERSION).toBe('v3');
    expect(GAME_BALANCE.STARTER_LAYOUT).toEqual(STARTER_LAYOUT);
    expect(STARTER_LAYOUT.map((s) => s.buildingId)).toEqual([
      'main',
      'house',
      'barracks',
      'warehouse',
      'cistern',
    ]);
  });

  it('generates exact radial tile masks (1, 5, 9, 13, 21, 49) with symmetry and grid clipping', () => {
    for (const count of [1, 5, 9, 13, 21, 49]) {
      const offsets = getTileMaskOffsets(count);
      expect(offsets).toHaveLength(count);
      const uniqueKeys = new Set(offsets.map((o) => `${o.dx},${o.dy}`));
      expect(uniqueKeys.size).toBe(count);
      for (const { dx, dy } of offsets) {
        expect(uniqueKeys.has(`${-dx},${-dy}`)).toBe(true);
      }
    }

    expect(getTileMaskCoords(0, 0, 9, 25)).toHaveLength(4);
    expect(getTileMaskCoords(24, 24, 13, 25)).toHaveLength(6);
    expect(getCityZoneTileCount(1, false)).toBe(1);
    expect(getCityZoneTileCount(2, false)).toBe(5);
    expect(getCityZoneTileCount(3, false)).toBe(9);
    expect(getCityZoneTileCount(4, false)).toBe(13);
    expect(getCityZoneTileCount(5, false)).toBe(21);
    expect(getCityZoneTileCount(5, true)).toBe(49);
    expect(getExtractionAoeTileCount(2)).toBe(1);
    expect(getExtractionAoeTileCount(3)).toBe(5);
    expect(getExtractionAoeTileCount(4)).toBe(9);
    expect(getExtractionAoeTileCount(5)).toBe(13);
  });

  it('eliminates Stage 8 circular soft-locks and removed legacy entries', () => {
    expect(getBuildingTierConfig('kiln', 2).cost.bricks).toBeUndefined();
    expect(BUILDINGS.main.tierUpgrades[3].cost.gravel).toBeUndefined();
    expect(BUILDINGS.main.tierUpgrades[4].cost.glass).toBeUndefined();
    expect(BUILDINGS.port.cost.tar).toBeGreaterThan(0);
    expect(BUILDINGS.watermill.cost.tar).toBeGreaterThan(0);

    expect(RESOURCES.woven_basket).toBeUndefined();
    expect(RESOURCES.clay_vessel).toBeUndefined();
    expect(RESOURCES.gems_trace).toBeUndefined();
    expect(TECHNOLOGIES.basket_weaving).toBeUndefined();
    expect(TECHNOLOGIES.clay_vessels).toBeUndefined();
    expect(BUILDINGS.drying_rack).toBeUndefined();
    expect(RECIPES.burn_wood_ash).toBeUndefined();

    for (const r of Object.values(RECIPES)) {
      expect(r.inputs.gems_trace).toBeUndefined();
      expect(r.outputs.gems_trace).toBeUndefined();
    }
  });

  it('enforces 0 workers at T1 and exact dynamic/flat worker counts T2..T5', () => {
    for (const def of Object.values(BUILDINGS)) {
      if (def.tier === 1) {
        expect(getBuildingWorkersRequired(def.id, 1, 1)).toBe(0);
      }
    }

    expect(getBuildingWorkersRequired('barracks', 2, 1)).toBe(1);
    expect(getBuildingWorkersRequired('barracks', 3, 1)).toBe(2);
    expect(getBuildingWorkersRequired('firepit', 3, 2)).toBe(1);
    expect(getBuildingWorkersRequired('kiln', 4, 1)).toBe(1);
    expect(getBuildingWorkersRequired('foundry', 5, 1)).toBe(1);
    expect(getBuildingWorkersRequired('farm', 4, 2)).toBe(4);
    expect(getBuildingWorkersRequired('market', 3, 2)).toBe(3);
    expect(getBuildingWorkersRequired('watchtower', 3, 1)).toBe(9);
    expect(getBuildingWorkersRequired('watchtower', 4, 1)).toBe(13);
    expect(getBuildingWorkersRequired('watchtower', 5, 1)).toBe(21);
    expect(getBuildingWorkersRequired('windmill', 4, 5)).toBe(4);
    expect(getBuildingWorkersRequired('watermill', 5, 3)).toBe(4);

    for (const [id, expected] of [
      ['smithy', 1],
      ['timber_camp', 1],
      ['mine', 2],
      ['quarry', 1],
      ['clay_pit', 1],
      ['stables', 1],
      ['expedition_outpost', 1],
      ['workshop', 1],
      ['academy', 1],
      ['port', 2],
    ]) {
      expect(getBuildingWorkersRequired(id, 3, 2)).toBe(expected);
    }
  });

  it('applies multiplicative speed scaling (Hammer + Capital) and non-double-scaled upgrades/repairs', () => {
    const baseH = calculateScaledActionHours({
      baseHours: 10,
      buildingTier: 2,
      minTier: 2,
      buildingLevel: 1,
      isCapital: false,
    });
    const scaledH = calculateScaledActionHours({
      baseHours: 10,
      buildingTier: 4,
      minTier: 2,
      buildingLevel: 3,
      isCapital: true,
    });
    const expectedFactor = 0.85 ** 2 * 0.9 ** 2 / 1.15;
    expect(baseH).toBe(10);
    expect(scaledH).toBeCloseTo(10 * expectedFactor, 3);

    const floorClamp = calculateScaledActionHours({
      baseHours: 10,
      buildingTier: 10,
      minTier: 1,
      buildingLevel: 10,
      isCapital: true,
    });
    expect(floorClamp).toBe(1.5);

    const buildNoHammer = calculateBuildTimestamps({
      from: { x: 12, y: 12 },
      to: { x: 12, y: 12 },
      buildingId: 'house',
      tier: 2,
      unlockedTechs: ['wood_tools'],
      isCapital: false,
    });
    const buildSteelHammerCap = calculateBuildTimestamps({
      from: { x: 12, y: 12 },
      to: { x: 12, y: 12 },
      buildingId: 'house',
      tier: 2,
      unlockedTechs: ['wood_tools', 'steel_hammer'],
      isCapital: true,
    });
    expect(buildSteelHammerCap.buildMs).toBeLessThan(buildNoHammer.buildMs);

    // No double tier*level multiplication on upgrades or repairs.
    const t3Cfg = getBuildingTierConfig('house', 3);
    const lv2Cost = calculateLevelUpgradeCost('house', 3, 2);
    for (const [resId, q] of Object.entries(t3Cfg.cost)) {
      expect(lv2Cost[resId]).toBe(Math.max(1, Math.round(q * 0.5 * 2)));
    }
    expect(calculateLevelUpgradeTimeHours('house', 3, 2)).toBeCloseTo(t3Cfg.buildTimeHours * 0.5 * 2, 4);

    const tierRule = getBuildingTierUpgradeRule({
      building: { buildingId: 'house', tier: 2, level: 3, status: 'active' },
      mainTier: 3,
    });
    expect(tierRule.buildTimeHours).toBe(t3Cfg.buildTimeHours);

    const repairT3 = calculateBuildingRepairCost({
      buildingId: 'house',
      tier: 3,
      level: 2,
      condition: 50,
    });
    for (const [resId, q] of Object.entries(t3Cfg.cost)) {
      expect(repairT3[resId]).toBe(Math.max(1, Math.round(q * 2 * 0.5 * 0.5)));
    }
  });
});

describe('Stage 8 Extraction AoE, Farming, Apiary, Stables Breeding, Academy & Climate', () => {
  it('pools extraction across AoE tiles until 0, respects 5k clay cap, and weights Mines by richness', () => {
    expect(EXTRACTION_BALANCE.depositCaps.clay).toBe(5000);

    const tiles = Array.from({ length: 25 * 25 }, () => ({
      isWater: false,
      buildable: true,
      forestDensity: 0.7,
      ores: { iron: 0.25, coal: 0.25 },
    }));
    const territory = { size: 25, tiles };

    // Richness weighting: sumMean = 0.25 + 0.25 = 0.50 -> at T3 Mine only Top-Layer ores (`iron`) extract; at T4 both Top (`iron`) & Deep (`coal`) extract.
    const mineT3 = { instanceId: 'mn-3', buildingId: 'mine', x: 10, y: 10, tier: 3, level: 1, status: 'active' };
    const prodT3 = getBuildingDailyProduction({ building: mineT3, tile: tiles[10 * 25 + 10], territory });
    expect(prodT3.find((p) => p.oreId === 'iron')?.ratePerDay).toBeGreaterThan(0);
    expect(prodT3.find((p) => p.oreId === 'coal')).toBeUndefined();

    const mineT4 = { instanceId: 'mn-4', buildingId: 'mine', x: 10, y: 10, tier: 4, level: 1, status: 'active' };
    const prodT4 = getBuildingDailyProduction({ building: mineT4, tile: tiles[10 * 25 + 10], territory });
    expect(prodT4.find((p) => p.oreId === 'iron')?.ratePerDay).toBeGreaterThan(0);
    expect(prodT4.find((p) => p.oreId === 'coal')?.ratePerDay).toBeGreaterThan(0);

    // Timber T3 covers 5 tiles; depleting center tile to 0 still pulls from remaining 4 AoE tiles!
    const timberT3 = { instanceId: 'tc-3', buildingId: 'timber_camp', x: 10, y: 10, tier: 3, level: 1, status: 'active' };
    let details = initializeAreaTileDeposits(timberT3, territory, {});
    details['10,10'] = { ...details['10,10'], forestLeft: 0 };
    const sim = advanceContinuousProduction({
      buildings: [{ buildingId: 'warehouse', tier: 3, level: 1, status: 'active' }, timberT3],
      territory,
      tileDetails: details,
      inventory: {},
      water: 0,
      waterCapacity: 25,
      deltaVirtualMs: REAL_MS_PER_INGAME_DAY,
    });
    expect(sim.inventory.wood_logs).toBeGreaterThan(0);
    expect(getTileRemainingResources(tiles[10 * 25 + 9], sim.tileDetails['10,9']).woodLeft).toBeLessThan(
      getTileRemainingResources(tiles[10 * 25 + 9], details['10,9']).woodLeft,
    );
  });

  it('supports 10 year-round crops, nutrient pause at 0, moisture/temp loss, and 5 climate orchards', () => {
    expect(Object.keys(CROPS)).toHaveLength(10);
    expect(Object.keys(ORCHARD_TREES)).toHaveLength(5);

    const planted = plantCropPlot({
      plot: { ...createEmptyCropPlot(), nutrients: { N: 0, P: 100, K: 100 } },
      cropId: 'grain',
      availableSeedQty: 100,
      buildingTier: 3,
    });
    expect(planted.planted).toBe(100);
    expect(planted.plot.plantedSlots).toBe(100);

    const territory = {
      size: 25,
      tiles: Array.from({ length: 625 }, () => ({
        isWater: false,
        buildable: true,
        moisture: 0.5,
        temperature: 0.5,
      })),
    };

    // Nutrient N = 0 drops output to 25% without destroying slots.
    const pausedTick = advanceCropFieldsAndOrchards({
      buildings: [
        { buildingId: 'warehouse', x: 9, y: 10, tier: 3, level: 1, status: 'active' },
        { buildingId: 'crop_field', x: 10, y: 10, tier: 3, level: 1, status: 'active' },
      ],
      territory,
      tileDetails: { '10,10': { cropPlot: planted.plot } },
      inventory: {},
      ambientTempC: 18,
      elapsedDays: 1,
    });
    expect(pausedTick.tileDetails['10,10'].cropPlot.plantedSlots).toBe(100);
    expect(pausedTick.inventory.grain).toBe(25);

    // Dry moisture (0.05) pauses Rice (requires minMoisture 0.65) without killing slots.
    const ricePlanted = plantCropPlot({
      plot: createEmptyCropPlot(),
      cropId: 'rice',
      availableSeedQty: 50,
      buildingTier: 2,
    });
    const dryTerritory = {
      size: 25,
      tiles: Array.from({ length: 625 }, () => ({ isWater: false, buildable: true, moisture: 0.05 })),
    };
    const ricePaused = advanceCropFieldsAndOrchards({
      buildings: [
        { buildingId: 'warehouse', x: 9, y: 10, tier: 2, level: 1, status: 'active' },
        { buildingId: 'crop_field', x: 10, y: 10, tier: 2, level: 1, status: 'active' },
      ],
      territory: dryTerritory,
      tileDetails: { '10,10': { cropPlot: ricePlanted.plot } },
      inventory: {},
      ambientTempC: 24,
      elapsedDays: 2,
    });
    expect(ricePaused.tileDetails['10,10'].cropPlot.plantedSlots).toBe(50);
    expect(ricePaused.tileDetails['10,10'].cropPlot.pausedByClimate).toBe(true);
    expect(ricePaused.inventory.rice ?? 0).toBe(0);

    // Orchard produces daily in safe temp and pauses outside temp without killing trees.
    const olivePlanted = plantOrchardPlot({
      plot: createEmptyOrchardPlot(),
      treeId: 'olive_tree',
      availableSaplings: 9,
      buildingTier: 2,
    });

    const healthyTick = advanceCropFieldsAndOrchards({
      buildings: [
        { buildingId: 'warehouse', x: 9, y: 11, tier: 2, level: 1, status: 'active' },
        { buildingId: 'orchard', x: 11, y: 11, tier: 2, level: 1, status: 'active' },
      ],
      territory,
      tileDetails: { '11,11': { orchardPlot: { ...olivePlanted.plot } } },
      inventory: {},
      ambientTempC: 20,
      elapsedDays: 1,
    });
    expect(healthyTick.inventory.olives).toBe(9);

    const coldPaused = advanceCropFieldsAndOrchards({
      buildings: [
        { buildingId: 'warehouse', x: 9, y: 11, tier: 2, level: 1, status: 'active' },
        { buildingId: 'orchard', x: 11, y: 11, tier: 2, level: 1, status: 'active' },
      ],
      territory,
      tileDetails: { '11,11': { orchardPlot: { ...olivePlanted.plot } } },
      inventory: {},
      ambientTempC: ORCHARD_TREES.olive_tree.minTempC - 5,
      elapsedDays: 5,
    });
    expect(coldPaused.tileDetails['11,11'].orchardPlot.plantedSlots).toBe(9);
    expect(coldPaused.tileDetails['11,11'].orchardPlot.pausedByClimate).toBe(true);
    expect(coldPaused.inventory.olives ?? 0).toBe(0);
  });

  it('pauses Apiaries below 5°C and isolates Stables (mounts + breeding) vs Animal Pen', () => {
    const apiaryBlds = [{ buildingId: 'apiary', x: 10, y: 10, tier: 2, level: 2, status: 'active' }];
    const coldTick = advanceDailyApiaries({
      buildings: apiaryBlds,
      tileDetails: { '10,10': { apiaryHives: 1 } },
      ambientTempC: FARMING_BALANCE.apiaryMinTempC - 1,
    });
    expect(coldTick.pausedByCold).toBe(true);
    expect(coldTick.honeycombProduced).toBe(0);

    const warmTick = advanceDailyApiaries({
      buildings: apiaryBlds,
      tileDetails: { '10,10': { apiaryHives: 1 } },
      ambientTempC: FARMING_BALANCE.apiaryMinTempC + 10,
    });
    expect(warmTick.pausedByCold).toBe(false);
    expect(warmTick.honeycombProduced).toBeGreaterThanOrEqual(1);
    expect(typeof rollQueenBeeCapture({ unlockedTechs: ['stone_hoe'], rng: () => 0.001 })).toBe('boolean');

    // Housing separation & Stables breeding nursery
    const buildings = [
      { buildingId: 'farm', tier: 2, level: 1, status: 'active' },
      { buildingId: 'animal_pen', tier: 2, level: 1, status: 'active' },
      { buildingId: 'stables', tier: 2, level: 1, status: 'active' },
    ];
    const animals = { goat: 2, horse: 2, donkey: 0, sheep: 0, chicken: 0 };
    const status = getAnimalHousingStatus(animals, buildings);
    expect(ANIMAL_PEN_SPECIES).toContain('goat');
    expect(STABLES_SPECIES).toContain('horse');
    expect(status.penUsed).toBe(2);
    expect(status.stablesUsed).toBe(2);

    const check = canStartStablesBreeding({
      species: 'chicken',
      animals,
      buildings,
      breedingJobs: [],
    });
    expect(check.allowed).toBe(false);

    const horseCheck = canStartStablesBreeding({
      species: 'horse',
      animals,
      buildings,
      breedingJobs: [],
    });
    expect(horseCheck.allowed).toBe(true);

    const job = createBreedingJob({
      id: 'b1',
      stablesBuilding: { instanceId: 'st-1', tier: 2, level: 1 },
      species: 'chicken',
    });
    const timers = BREEDING_BALANCE.speciesTimers.chicken;
    const afterGestation = advanceDailyBreedingJobs({
      breedingJobs: [job],
      animals: { goat: 6, chicken: 2, horse: 0, donkey: 0, sheep: 0 },
      buildings,
      inventory: { grain: 50 },
      water: 50,
      elapsedDays: timers.gestationDays,
    });
    expect(afterGestation.breedingJobs[0].phase).toBe('growth');

    // Hunger pauses growth
    const hungerTick = advanceDailyBreedingJobs({
      breedingJobs: afterGestation.breedingJobs,
      animals: { goat: 6, chicken: 0 },
      buildings,
      inventory: {},
      water: 0,
      elapsedDays: 2,
    });
    expect(hungerTick.breedingJobs[0].pausedByHunger).toBe(true);
    expect(hungerTick.breedingJobs[0].growthProgressDays).toBe(0);

    // Mature animal waits in 'ready' when Pen is full, then graduates when space opens
    const fullFinish = advanceDailyBreedingJobs({
      breedingJobs: hungerTick.breedingJobs,
      animals: { goat: 6, chicken: 0 },
      buildings,
      inventory: { rye: 50 },
      water: 50,
      elapsedDays: timers.growthDays,
    });
    expect(fullFinish.breedingJobs).toHaveLength(1);
    expect(fullFinish.breedingJobs[0].phase).toBe('ready');

    const spaceOpened = advanceDailyBreedingJobs({
      breedingJobs: fullFinish.breedingJobs,
      animals: { goat: 2, chicken: 0 },
      buildings,
      inventory: {},
      water: 0,
      elapsedDays: 1,
    });
    expect(spaceOpened.breedingJobs).toHaveLength(0);
    expect(spaceOpened.animals.chicken).toBe(1);
  });

  it('unlocks mystery blueprints via Academy and decouples Steel Age from Capital Promotion', () => {
    const ruinPool = ACADEMY_BALANCE.ruin.pool;
    const obeliskPool = ACADEMY_BALANCE.obelisk.pool;
    const inv = {
      ancient_blueprint: 1,
      obelisk_blueprint: 1,
      bronze_ingot: 10,
      planks: 20,
      charcoal: 20,
      beeswax: 20,
      iron_ingot: 10,
      glass: 20,
      steel_ingot: 10,
      gold_ore: 10,
      gems: 10,
    };

    const t3Opts = getAcademyBlueprintOptions({
      academyBuilding: { buildingId: 'academy', tier: 3, level: 1, status: 'active' },
      inventory: inv,
      unlockedTechs: ['steel_age'],
    });
    expect(t3Opts.find((o) => o.poolKey === 'ruin').canResearch).toBe(true);
    expect(t3Opts.find((o) => o.poolKey === 'obelisk').canResearch).toBe(false);

    const unlocked = [];
    const rng = createPrng(99);
    for (let i = 0; i < ruinPool.length; i += 1) {
      const pick = resolveAcademyBlueprintUnlock({ poolKey: 'ruin', unlockedTechs: unlocked, rng });
      expect(ruinPool).toContain(pick);
      expect(unlocked).not.toContain(pick);
      unlocked.push(pick);
    }
    expect(resolveAcademyBlueprintUnlock({ poolKey: 'ruin', unlockedTechs: unlocked, rng })).toBeNull();
    expect(obeliskPool).toHaveLength(3);

    // Colony T5 allowed even when another Capital already exists; Capital Promotion strictly max 1.
    expect(
      getMainTierChangeRule({
        currentMainTier: 4,
        targetMainTier: 5,
        unlockedTechs: ['steel_age'],
        hasExistingCapital: true,
      }).allowed,
    ).toBe(true);

    const capBlocked = getCapitalPromotionRule({
      mainTier: 5,
      isCapital: false,
      unlockedTechs: ['steel_age'],
      hasExistingCapital: true,
      inventory: CAPITAL_PROMOTION_BALANCE.cost,
    });
    expect(capBlocked.allowed).toBe(false);

    const capReady = getCapitalPromotionRule({
      mainTier: 5,
      isCapital: false,
      unlockedTechs: ['steel_age'],
      hasExistingCapital: false,
      inventory: CAPITAL_PROMOTION_BALANCE.cost,
    });
    expect(capReady.allowed).toBe(true);
    expect(isTileInCityZone({ x: 9, y: 15, mainTier: 5, isCapital: false })).toBe(false);
    expect(isTileInCityZone({ x: 9, y: 15, mainTier: 5, isCapital: true })).toBe(true);
  });

  it('produces deterministic, rare, bounded seasonal Climate Events', () => {
    const daySamples = [];
    let eventSeasons = 0;
    const totalSeasonsChecked = 200;

    for (let s = 0; s < totalSeasonsChecked; s += 1) {
      let sawInSeason = false;
      for (let d = 0; d < DAYS_PER_SEASON; d += 14) {
        const dayIndex = s * DAYS_PER_SEASON + d;
        const a = getActiveClimateEvents({ seed: 'climate-test', dayIndex, continentSize: 100 });
        const b = getActiveClimateEvents({ seed: 'climate-test', dayIndex, continentSize: 100 });
        expect(a).toEqual(b);
        if (a.length > 0) {
          sawInSeason = true;
          daySamples.push(...a);
        }
      }
      if (sawInSeason) eventSeasons += 1;
    }

    // Events are occasional, not every season
    expect(eventSeasons).toBeGreaterThan(0);
    expect(eventSeasons).toBeLessThan(totalSeasonsChecked * 0.25);

    const mod = getTerritoryClimateModifiers({
      seed: 'climate-test',
      dayIndex: 10,
      coords: { x: 50, y: 50 },
      continentSize: 100,
    });
    expect(mod.travelSpeedMult).toBeGreaterThan(0);
    expect(mod.waterConsumptionMult).toBeGreaterThan(0);
    expect(REAL_MS_PER_INGAME_HOUR).toBeGreaterThan(0);
  });

  it('allows previous-tier construction (solving Workshop/Kiln/Foundry soft-locks) and builds AoE previews', () => {
    const unlocked = ['wood_tools', 'stone_tools', 'copper_age', 'copper_saw', 'bronze_age'];

    // Default Bronze Age (T3) Workshop requires planks (Joiner Workshop T3), while targetTier=2 builds Carpenter Bench (no planks).
    const defaultWorkshop = canBuildOrUpgradeBuilding({
      buildingId: 'workshop',
      currentLevel: 0,
      targetLevel: 1,
      mainTier: 3,
      unlockedTechs: unlocked,
    });
    expect(defaultWorkshop.allowed).toBe(true);
    expect(defaultWorkshop.spawnTier).toBe(3);

    const prevWorkshop = canBuildOrUpgradeBuilding({
      buildingId: 'workshop',
      currentLevel: 0,
      targetLevel: 1,
      targetTier: 2,
      mainTier: 3,
      unlockedTechs: unlocked,
    });
    expect(prevWorkshop.allowed).toBe(true);
    expect(prevWorkshop.spawnTier).toBe(2);
    expect(getBuildingTierConfig('workshop', 2).cost.planks).toBeUndefined();

    // Also validates Kiln/Foundry T1 construction at Main T3 and rejects invalid tiers.
    const prevKiln = canBuildOrUpgradeBuilding({
      buildingId: 'kiln',
      currentLevel: 0,
      targetLevel: 1,
      targetTier: 1,
      mainTier: 3,
      unlockedTechs: unlocked,
    });
    expect(prevKiln.allowed).toBe(true);
    expect(prevKiln.spawnTier).toBe(1);

    const tooHigh = canBuildOrUpgradeBuilding({
      buildingId: 'workshop',
      currentLevel: 0,
      targetLevel: 1,
      targetTier: 4,
      mainTier: 3,
      unlockedTechs: unlocked,
    });
    expect(tooHigh.allowed).toBe(false);

    const belowMin = canBuildOrUpgradeBuilding({
      buildingId: 'workshop',
      currentLevel: 0,
      targetLevel: 1,
      targetTier: 1,
      mainTier: 3,
      unlockedTechs: unlocked,
    });
    expect(belowMin.allowed).toBe(false);

    // Contextual AoE preview checks extraction + watchtower radii and terrain filtering
    const tiles = Array.from({ length: 25 * 25 }, (_, i) => {
      const x = i % 25;
      const y = Math.floor(i / 25);
      return {
        x,
        y,
        isWater: x === 11 && y === 10,
        buildable: !(x === 11 && y === 10),
        forestDensity: x === 10 && y === 10 ? 0.7 : 0.1,
      };
    });
    const territory = { size: 25, tiles };
    const timberAoe = getBuildingAoePreview({ buildingId: 'timber_camp', tier: 3, x: 10, y: 10, territory });
    expect(timberAoe.tileCount).toBe(5);
    expect(timberAoe.coords).toHaveLength(5);
    expect(timberAoe.eligibleKeys.has('10,10')).toBe(true);
    expect(timberAoe.eligibleKeys.has('11,10')).toBe(false);

    const towerAoe = getBuildingAoePreview({ buildingId: 'watchtower', tier: 5, x: 12, y: 12, territory });
    expect(towerAoe.tileCount).toBe(21);
    expect(towerAoe.coords).toHaveLength(21);
  });

  it('rolls deterministic daily Timber Camp forest discoveries and checks live animal market helpers', () => {
    const tiles = Array.from({ length: 25 * 25 }, () => ({
      isWater: false,
      buildable: true,
      forestDensity: 0.75,
    }));
    const territory = { size: 25, biome: 'temperate_forest', tiles };
    const camp = { instanceId: 'tc-d1', buildingId: 'timber_camp', x: 10, y: 10, tier: 4, level: 1, status: 'active' };
    const pen = { instanceId: 'pen-1', buildingId: 'animal_pen', x: 12, y: 12, tier: 2, level: 2, status: 'active' };
    const unlocked = ['copper_age'];

    let sawSapling = false;
    let sawPredatorLoot = false;
    let sawAnimal = false;
    let sawQueenBee = false;

    for (let day = 1; day <= 400; day += 1) {
      const a = rollDailyTimberForestDiscoveries({
        buildings: [camp, pen],
        territory,
        tileDetails: {},
        animals: { goat: 0, sheep: 0, chicken: 0, horse: 0, donkey: 0 },
        unlockedTechs: unlocked,
        seed: 'timber-discover-seed',
        dayIndex: day,
      });
      const b = rollDailyTimberForestDiscoveries({
        buildings: [camp, pen],
        territory,
        tileDetails: {},
        animals: { goat: 0, sheep: 0, chicken: 0, horse: 0, donkey: 0 },
        unlockedTechs: unlocked,
        seed: 'timber-discover-seed',
        dayIndex: day,
      });
      expect(a).toEqual(b);

      if (a.inventoryLoot.sapling || a.inventoryLoot.pear_sapling) sawSapling = true;
      if (a.inventoryLoot.pelts && a.inventoryLoot.meat && a.inventoryLoot.bones) sawPredatorLoot = true;
      if (a.inventoryLoot.queen_bee) sawQueenBee = true;
      if (Object.values(a.capturedAnimals).some((qty) => qty > 0)) sawAnimal = true;
    }

    expect(sawSapling).toBe(true);
    expect(sawPredatorLoot).toBe(true);
    expect(sawAnimal).toBe(true);
    expect(sawQueenBee).toBe(true);

    // Depleted forest AoE yields zero discoveries
    const details = initializeAreaTileDeposits(camp, territory, {});
    for (const k of Object.keys(details)) {
      details[k] = { ...details[k], forestLeft: 0 };
    }
    const depletedRes = rollDailyTimberForestDiscoveries({
      buildings: [camp, pen],
      territory,
      tileDetails: details,
      unlockedTechs: unlocked,
      seed: 'timber-discover-seed',
      dayIndex: 1,
    });
    expect(depletedRes.events).toHaveLength(0);

    // Live animal helpers exclude queen_bee and respect housing caps
    expect(isLiveAnimalResourceId('horse')).toBe(true);
    expect(isLiveAnimalResourceId('queen_bee')).toBe(false);
    expect(getAnimalHousingRemainingForSpecies('goat', { goat: 1 }, [pen])).toBeGreaterThan(0);
    expect(getAnimalHousingRemainingForSpecies('horse', {}, [pen])).toBe(0);
  });

  it('supports Clear Field/Orchard, Orchard timer reset on replant, Water Barrels & parallel craft lines', () => {
    // 1. clearCropPlot preserves N/P/K soil nutrients on live & dead plots
    const fertilizedPlot = {
      ...createEmptyCropPlot(),
      cropId: 'grain',
      plantedSlots: 64,
      survivingSlots: 0,
      grownDays: 40,
      status: 'withered',
      nutrients: { N: 42, P: 85, K: 90 },
    };
    const clearedCrop = clearCropPlot(fertilizedPlot);
    expect(clearedCrop.status).toBe('empty');
    expect(clearedCrop.cropId).toBeNull();
    expect(clearedCrop.plantedSlots).toBe(0);
    expect(clearedCrop.nutrients).toEqual({ N: 42, P: 85, K: 90 });

    // 2. plantOrchardPlot resets maturity timer when new saplings are added; clearOrchardPlot empties grove
    const partiallyGrownOrchard = {
      treeId: 'apple_tree',
      plantedSlots: 2,
      survivingSlots: 2,
      grownDays: 336,
      stressedDays: 12,
      deepFreezeDays: 0,
      lastHarvestYear: 2,
    };
    const addedSaplings = plantOrchardPlot({
      plot: partiallyGrownOrchard,
      treeId: 'apple_tree',
      availableSaplings: 3,
      buildingTier: 2,
    });
    expect(addedSaplings.planted).toBe(3);
    expect(addedSaplings.plot.plantedSlots).toBe(5);
    expect(addedSaplings.plot.status).toBe('producing');

    const emptiedOrchard = clearOrchardPlot();
    expect(emptiedOrchard.plantedSlots).toBe(0);
    expect(emptiedOrchard.survivingSlots).toBe(0);

    // 3. Water Barrel recipe & unpacking into capped Cistern
    expect(RESOURCES.water_barrel.waterValue).toBe(WATER_BARREL_BALANCE.waterPerBarrel);
    expect(RECIPES.fill_water_barrel.inputs.planks).toBe(2);
    expect(RECIPES.fill_water_barrel.waterCostBowls).toBe(100);
    const unpacked = unpackWaterBarrels({
      inventory: { water_barrel: 5, sticks: 10 },
      water: 100,
      waterCapacity: 350,
      count: 'fill',
    });
    expect(unpacked.unpackedCount).toBe(3);
    expect(unpacked.water).toBe(350);
    expect(unpacked.inventory.water_barrel).toBe(2);

    // 4. Multi-line craft lanes (1 until Bronze T3, 2 Iron T4, 3 Steel T5) only on crafting buildings
    expect(CRAFT_LINES_BY_TIER).toEqual({ 1: 1, 2: 1, 3: 1, 4: 2, 5: 3 });
    expect(getBuildingCraftLines('firepit', 3)).toBe(1);
    expect(getBuildingCraftLines('kiln', 4)).toBe(2);
    expect(getBuildingCraftLines('workshop', 5)).toBe(3);
    expect(getBuildingCraftLines('foundry', 5)).toBe(3);
    expect(getBuildingCraftLines('barracks', 5)).toBe(1);
  });

  it('supports Sandbox forced climate triggers, Option 6A 1-year full-pop surplus, Farm AoE & 10x+ Obelisk/Bandit power', () => {
    // 1. Sandbox forced climate trigger overrides regional epicenter cleanly
    const ev = createSandboxClimateEvent({
      eventId: 'heatwave',
      dayIndex: 10,
      coords: { x: 42, y: 55 },
      seed: 'sbx-climate',
      seq: 1,
    });
    expect(ev.isForced).toBe(true);
    const active = getActiveClimateEvents({
      seed: 'sbx-climate',
      dayIndex: 10,
      continentSize: 100,
      forcedEvents: [ev],
    });
    expect(active.some((e) => e.id === 'heatwave')).toBe(true);
    const mod = getTerritoryClimateModifiers({
      seed: 'sbx-climate',
      dayIndex: 10,
      coords: { x: 42, y: 55 },
      continentSize: 100,
      forcedEvents: [ev],
    });
    expect(mod.tempOffsetC).toBeGreaterThanOrEqual(12);

    // 2. Max settlement capacities (Option 6A), Smithy cap 1, Farmstead 5/9/13/21 placement
    expect(BUILDINGS.smithy.maxCount).toBe(1);
    expect(FARM_AOE_TILES).toEqual({ 2: 5, 3: 9, 4: 13, 5: 21 });

    const maxBuildings = [];
    for (const b of Object.values(BUILDINGS)) {
      const count = b.maxCount ?? 1;
      const mt = b.maxTier ?? 5;
      const ml = getBuildingTierConfig(b.id, mt).maxLevel;
      for (let i = 0; i < count; i += 1) {
        maxBuildings.push({
          instanceId: `${b.id}-${i}`,
          buildingId: b.id,
          x: 12,
          y: 12,
          tier: mt,
          level: ml,
          status: 'active',
          condition: 100,
        });
      }
    }

    const maxPop = calculateMaxPopulation(maxBuildings);
    const sto = calculateStorageCapacity(maxBuildings);
    const watCap = calculateWaterCapacity(maxBuildings);
    const farmAttachCap = calculateFarmMaxAttachments(maxBuildings);
    const buildableAttachCaps =
      BUILDINGS.crop_field.maxCount +
      BUILDINGS.animal_pen.maxCount +
      BUILDINGS.orchard.maxCount +
      BUILDINGS.apiary.maxCount;

    expect(maxPop).toBeGreaterThanOrEqual(11500);
    expect(sto.totalCapacity).toBeGreaterThanOrEqual(1250000);
    expect(watCap).toBeGreaterThanOrEqual(130000);
    expect(farmAttachCap).toBeGreaterThanOrEqual(buildableAttachCaps);

    // Farm follows production-building radial scaling: T2 (5) -> orthogonal only; T5 (21) -> 5x5 minus corners
    const farmTerritory = {
      size: 25,
      tiles: Array.from({ length: 625 }, (_, idx) => ({
        x: idx % 25,
        y: Math.floor(idx / 25),
        isWater: false,
        buildable: true,
        moisture: 0.2,
      })),
    };
    const farmT2 = [{ instanceId: 'f2', buildingId: 'farm', x: 12, y: 12, tier: 2, level: 1, status: 'active' }];
    const farmT5 = [{ instanceId: 'f5', buildingId: 'farm', x: 12, y: 12, tier: 5, level: 3, status: 'active' }];
    expect(validateBuildingPlacement({ buildingId: 'crop_field', x: 13, y: 12, territory: farmTerritory, buildings: farmT2 }).allowed).toBe(true);
    expect(validateBuildingPlacement({ buildingId: 'crop_field', x: 13, y: 13, territory: farmTerritory, buildings: farmT2 }).allowed).toBe(false);
    expect(validateBuildingPlacement({ buildingId: 'crop_field', x: 14, y: 13, territory: farmTerritory, buildings: farmT5 }).allowed).toBe(true);
    expect(validateBuildingPlacement({ buildingId: 'crop_field', x: 14, y: 14, territory: farmTerritory, buildings: farmT5 }).allowed).toBe(false);
    expect(validateBuildingPlacement({ buildingId: 'crop_field', x: 15, y: 15, territory: farmTerritory, buildings: farmT5 }).allowed).toBe(false);

    // Even arid (0.2 moisture) 3x T5 Wells cover maxPop + livestock daily water
    const aridWellDaily = maxBuildings
      .filter((b) => b.buildingId === 'well')
      .reduce(
        (sum, w) =>
          sum +
          (getBuildingDailyProduction({
            building: w,
            tile: farmTerritory.tiles[0],
            territory: farmTerritory,
            unlockedTechs: ['steel_shovel'],
          })[0]?.ratePerDay ?? 0),
        0,
      );
    expect(aridWellDaily).toBeGreaterThan(maxPop);

    // 1-year daily food simulation (8x T5 Crop Fields + 3x Greenhouse + idle Fishing Boats) exceeds maxPop * 336
    const dailyGrain = 512 * BUILDINGS.crop_field.maxCount;
    const breadFoodYear = dailyGrain * DAYS_PER_YEAR * 2.25 * RESOURCES.bread.foodValue;
    const portFishDaily = maxBuildings
      .filter((b) => b.buildingId === 'port')
      .reduce(
        (sum, p) =>
          sum +
          (getBuildingDailyProduction({
            building: p,
            tile: { isWater: false, buildable: true },
            idleFishingBoats: 2,
          })[0]?.ratePerDay ?? 0),
        0,
      );
    const totalAnnualFood = breadFoodYear + portFishDaily * DAYS_PER_YEAR * RESOURCES.smoked_fish.foodValue;
    expect(totalAnnualFood).toBeGreaterThan(maxPop * DAYS_PER_YEAR * 1.15);

    // 3. Option 7B Obelisk & Bandit difficulties
    expect(OBELISK_DEPTHS.outer_ring.guardianPower).toBe(10000);
    expect(OBELISK_DEPTHS.inner_sanctum.guardianPower).toBe(35000);
    expect(OBELISK_DEPTHS.core.guardianPower).toBe(80000);
    expect(
      calculateConquerAbandonedPlan({
        from: { x: 10, y: 10 },
        to: { x: 12, y: 10 },
        units: { knight: 1 },
        abandonedMainTier: 5,
      }).banditPower,
    ).toBe(COMBAT_DIFFICULTY_BALANCE.abandonedBanditPowerByTier[5]);
  });

  it('runs all 5 Windmill & Watermill slots concurrently in parallel matching UI daily rates', () => {
    const unlocked = [
      'wood_tools',
      'stone_tools',
      'copper_age',
      'copper_saw',
      'bronze_age',
      'iron_age',
      'iron_saw',
      'steel_age',
    ];
    const highWindTerr = {
      size: 25,
      tiles: Array.from({ length: 625 }, () => ({ elevation: 0.78, isWater: false, buildable: true })),
    };

    // 1. 5 identical slots on Lv5 Watermill produce exact 5x parallel output matching getMillSlotDailyRate
    const wm5 = {
      instanceId: 'wtm-5',
      buildingId: 'watermill',
      x: 10,
      y: 10,
      tier: 4,
      level: 5,
      status: 'active',
      autoRecipes: ['saw_planks', 'saw_planks', 'saw_planks', 'saw_planks', 'saw_planks'],
    };
    const rate = getMillSlotDailyRate({
      building: wm5,
      tile: highWindTerr.tiles[0],
      recipe: RECIPES.saw_planks,
    });
    expect(rate.batchesPerDay).toBe(32);
    expect(rate.outputsPerDay.planks).toBe(128);

    const watermillDay = advanceMillAutoCrafting({
      buildings: [
        { buildingId: 'warehouse', tier: 5, level: 4, status: 'active' },
        wm5,
      ],
      territory: highWindTerr,
      inventory: { wood_logs: 1000 },
      water: 0,
      unlockedTechs: unlocked,
      deltaVirtualMs: REAL_MS_PER_INGAME_DAY,
    });
    expect(watermillDay.inventory.planks).toBe(rate.outputsPerDay.planks * 5); // 640 planks/day

    // 2. 5 distinct recipes on Lv5 Windmill (incl. mill_flour -> bake_bread chain) over 30-day jump
    const wind5 = {
      instanceId: 'wm-5',
      buildingId: 'windmill',
      x: 10,
      y: 10,
      tier: 5,
      level: 5,
      status: 'active',
      autoRecipes: ['mill_flour', 'bake_bread', 'saw_planks', 'braid_rope_straw', 'fire_bricks_wood'],
    };
    const wind30d = advanceMillAutoCrafting({
      buildings: [
        { buildingId: 'warehouse', tier: 5, level: 4, status: 'active' },
        { buildingId: 'warehouse', tier: 5, level: 4, status: 'active' },
        wind5,
      ],
      territory: highWindTerr,
      inventory: { grain: 20000, wood_logs: 20000, straw: 20000, clay: 20000, sticks: 20000 },
      water: 50000,
      unlockedTechs: unlocked,
      deltaVirtualMs: 30 * REAL_MS_PER_INGAME_DAY,
    });
    expect(wind30d.inventory.flour).toBeGreaterThan(0);
    expect(wind30d.inventory.bread).toBeGreaterThan(0);
    expect(wind30d.inventory.planks).toBeGreaterThan(0);
    expect(wind30d.inventory.rope).toBeGreaterThan(0);
    expect(wind30d.inventory.bricks).toBeGreaterThan(0);

    // 3. Legacy single-line carry state migrates cleanly to slot 2 without losing 50% progress
    const migrated = advanceMillAutoCrafting({
      buildings: [
        { buildingId: 'warehouse', tier: 4, level: 1, status: 'active' },
        {
          instanceId: 'wtm-mig',
          buildingId: 'watermill',
          x: 10,
          y: 10,
          tier: 4,
          level: 3,
          status: 'active',
          autoRecipes: ['saw_planks', null, 'saw_planks'],
        },
      ],
      territory: highWindTerr,
      inventory: { wood_logs: 4 },
      water: 0,
      unlockedTechs: unlocked,
      autoCraftCarry: {
        'wtm-mig': { activeRecipeId: 'saw_planks', slotIndex: 2, progress: 0.5 },
      },
      deltaVirtualMs: REAL_MS_PER_INGAME_DAY / 60, // 0.4h finishes slot 2 (>= 0.375h) while slot 0 reaches ~0.53
    });
    expect(migrated.inventory.planks).toBe(4);
    expect(migrated.autoCraftCarry['wtm-mig'].slots).toHaveLength(3);
    expect(migrated.autoCraftCarry['wtm-mig'].slots[0].activeRecipeId).toBe('saw_planks');

    // 4. Storage reservation stops concurrent slots from overfilling past storage cap
    const nearFull = advanceMillAutoCrafting({
      buildings: [
        { buildingId: 'main', tier: 1, level: 1, status: 'active' }, // cap = 0
        { buildingId: 'warehouse', tier: 1, level: 1, status: 'active' }, // cap = 250
        {
          instanceId: 'wtm-cap',
          buildingId: 'watermill',
          x: 10,
          y: 10,
          tier: 4,
          level: 5,
          status: 'active',
          autoRecipes: ['saw_planks', 'saw_planks', 'saw_planks', 'saw_planks', 'saw_planks'],
        },
      ],
      territory: highWindTerr,
      inventory: { wood_logs: 10, small_stones: 109 }, // 30 + 218 = 248/250 bulk; +2 net per saw_planks leaves room for 1 batch only
      water: 0,
      unlockedTechs: unlocked,
      deltaVirtualMs: REAL_MS_PER_INGAME_DAY,
    });
    expect(nearFull.craftedBatches).toEqual([{ recipeId: 'saw_planks', count: 1 }]);
    const totalUsedBulk = Object.entries(nearFull.inventory).reduce(
      (s, [id, q]) => s + q * (RESOURCES[id]?.sizeClass ?? 1),
      0,
    );
    expect(totalUsedBulk).toBe(250);
    expect(nearFull.inventory.planks).toBe(4);
  });

  it('blocks starter spawn and colony creation on Obelisk and Ruin tiles', () => {
    const baseColonize = {
      from: { x: 10, y: 10 },
      to: { x: 12, y: 12 },
      units: { builder: 2, caravan: 2 },
      inventory: {
        wood_logs: 100,
        small_stones: 100,
        sticks: 100,
        straw: 100,
        clay: 100,
        planks: 100,
        stone_blocks: 100,
        copper_ingot: 50,
      },
      storedFood: 2000,
      water: 2000,
    };

    const obeliskTry = calculateColonizationPlan({
      ...baseColonize,
      targetTile: { x: 12, y: 12, buildable: true, isObelisk: true, isRuin: false },
    });
    expect(obeliskTry.allowed).toBe(false);

    const ruinTry = calculateColonizationPlan({
      ...baseColonize,
      targetTile: { x: 12, y: 12, buildable: true, isObelisk: false, isRuin: true },
    });
    expect(ruinTry.allowed).toBe(false);

    const occupiedTry = calculateColonizationPlan({
      ...baseColonize,
      targetTile: { x: 12, y: 12, buildable: true, isObelisk: false, isRuin: false },
      occupiedCoords: [{ x: 12, y: 12 }],
    });
    expect(occupiedTry.allowed).toBe(false);
    expect(occupiedTry.reason).toMatch(/occupied/i);

    const mockContinent = {
      size: 6,
      obeliskCoords: { x: 2, y: 2 },
      tiles: Array.from({ length: 36 }, (_, idx) => {
        const x = idx % 6;
        const y = Math.floor(idx / 6);
        const isObelisk = x === 2 && y === 2;
        const isRuin = x === 3 && y === 3;
        return { x, y, buildable: true, isObelisk, isRuin };
      }),
    };
    const safeExcluded = [];
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 6; x += 1) {
        if ((x === 2 && y === 2) || (x === 3 && y === 3) || (x === 5 && y === 5)) continue;
        safeExcluded.push({ x, y });
      }
    }
    const picked = pickStarterSpawnTile(mockContinent, 'no-ruin-spawn', safeExcluded);
    expect(picked.isObelisk).toBe(false);
    expect(picked.isRuin).toBe(false);
    expect({ x: picked.x, y: picked.y }).toEqual({ x: 5, y: 5 });

    // Only Obelisk + Ruin remaining -> throws rather than placing settlement on them
    const onlyPois = {
      size: 2,
      obeliskCoords: { x: 0, y: 0 },
      tiles: [
        { x: 0, y: 0, buildable: true, isObelisk: true, isRuin: false },
        { x: 1, y: 0, buildable: true, isObelisk: false, isRuin: true },
        { x: 0, y: 1, buildable: false, isObelisk: false, isRuin: false },
        { x: 1, y: 1, buildable: true, isObelisk: false, isRuin: true },
      ],
    };
    expect(() => pickStarterSpawnTile(onlyPois, 'only-pois')).toThrow();
  });

  it('Stage 9 mechanics: Rats, Greenhouse ±10°C, Port cap, Flux sinks, Local Barter ratio, Deep Stone gating & Combat gathering', () => {
    const infested = advanceDailyRats({
      rats: 20,
      buildings: [{ buildingId: 'main', status: 'active', condition: 50 }],
      inventory: { bread: 20 },
      foodCarry: 0,
    });
    expect(infested.rats).toBeGreaterThan(20);
    expect(infested.foodConsumed).toBeGreaterThan(0);
    const recovering = advanceDailyRats({
      rats: infested.rats,
      buildings: [{ buildingId: 'main', status: 'active', condition: 100 }],
      inventory: { bread: 20 },
      foodCarry: 0,
    });
    expect(recovering.rats).toBeLessThan(infested.rats);

    const planted = plantCropPlot({
      plot: createEmptyCropPlot(),
      cropId: 'grain',
      count: 10,
      availableSeedQty: 20,
      buildingTier: 4,
      buildingId: 'greenhouse',
    });
    const coldCheck = advanceCropFieldsAndOrchards({
      buildings: [
        { buildingId: 'warehouse', x: 9, y: 10, tier: 4, level: 1, status: 'active' },
        { buildingId: 'greenhouse', x: 10, y: 10, tier: 4, level: 1, status: 'active' },
      ],
      tileDetails: { '10,10': { cropPlot: planted.plot } },
      inventory: {},
      ambientTempC: -6,
      elapsedDays: 1,
    });
    expect(coldCheck.inventory.grain).toBe(10);

    const portCapT3 = calculatePortVesselCap([{ buildingId: 'port', tier: 3, level: 1, status: 'active' }]);
    const portCapT4 = calculatePortVesselCap([{ buildingId: 'port', tier: 4, level: 1, status: 'active' }]);
    expect(portCapT3).toBe(6);
    expect(portCapT4).toBe(12);
    expect(
      getActivePortVesselCount(
        { fishing_boat: 3, transport_ship: 2, merchant_ship: 1 },
        [{ kind: 'train_unit', unitId: 'fishing_boat', quantity: 2 }],
      ),
    ).toBe(8);

    const ratio = calculateLocalBarterExchange({ giveId: 'stone_blocks', giveQty: 2, receiveId: 'sticks' });
    expect(ratio.giveSize).toBeGreaterThan(ratio.receiveSize);
    expect(ratio.receiveQty).toBeGreaterThan(2);

    const testTile = {
      isWater: false,
      buildable: true,
      ores: { copper: 0.5, gold: 0.4 },
    };
    const stoneReport = buildProspectionReport(
      testTile,
      { rockType: 'limestone', deepRockType: 'granite', topOres: ['copper'], deepOres: ['gold'] },
      ['bone_pickaxe'],
    );
    expect(stoneReport.deepLayerUnlocked).toBe(false);
    expect(stoneReport.ores.some((o) => o.oreId === 'copper')).toBe(true);
    expect(stoneReport.ores.some((o) => o.oreId === 'gold')).toBe(false);

    const ironReport = buildProspectionReport(
      testTile,
      { rockType: 'limestone', deepRockType: 'granite', topOres: ['copper'], deepOres: ['gold'] },
      ['iron_pickaxe'],
    );
    expect(ironReport.deepLayerUnlocked).toBe(true);
    expect(ironReport.ores.some((o) => o.oreId === 'gold')).toBe(true);

    const waterOut = resolveTeamActionYield({
      units: { swordsman: 2 },
      action: 'collect_water',
      tile: { isWater: true, waterType: 'river' },
      rng: createPrng(42),
    });
    expect(waterOut.waterBowls).toBe(20);
  });
});
