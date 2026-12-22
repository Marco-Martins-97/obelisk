/**
 * Master Stage 8+ gameplay balance, progression, scaling, and event configuration.
 *
 * Pure ES6+ environment-agnostic constants so tweaking economy costs, speeds,
 * extraction ratios, breeding timers, or climate event probabilities only
 * requires editing this file.
 */

/** Active localStorage save version suffix (v3 adds Island Continent, deepRockType & daily farms). */
export const SAVE_STORAGE_VERSION = 'v3';

/** Multiplicative speed & Capital bonus parameters. */
export const SPEED_BALANCE = Object.freeze({
  tierDurationStep: 0.85,
  levelDurationStep: 0.9,
  capitalSpeedMultiplier: 1.15,
  hammerBuildSpeedEnabled: true,
  minDurationFactor: 0.15,
});

/** Building upgrade, repair, and daily degradation parameters. */
export const BUILDING_SCALING_BALANCE = Object.freeze({
  levelCostFactor: 0.5,
  levelTimeFactor: 0.5,
  repairCostScale: 0.5,
  baseDecayPerDay: 1,
  winterDecayMultiplier: 2,
  graceDays: 3,
  abandonAvgCondition: 20,
  maxProtectionReduction: 0.8,
});

/**
 * 5-building cardinal starter layout around Territory center `(12, 12)`:
 * Main at center + House (N), Barracks (S), Warehouse (W), Cistern (E).
 * Fits completely inside T2 City Wall's 5-tile cross.
 */
export const STARTER_LAYOUT = Object.freeze([
  Object.freeze({ buildingId: 'main', dx: 0, dy: 0 }),
  Object.freeze({ buildingId: 'house', dx: 0, dy: -1 }),
  Object.freeze({ buildingId: 'barracks', dx: 0, dy: 1 }),
  Object.freeze({ buildingId: 'warehouse', dx: -1, dy: 0 }),
  Object.freeze({ buildingId: 'cistern', dx: 1, dy: 0 }),
]);

/** Protected City Zone tile counts by Main Tier and promoted Capital state. */
export const CITY_ZONE_TILES = Object.freeze({
  1: 1,
  2: 5,
  3: 9,
  4: 13,
  5: 21,
  capital: 49,
});

/** Watchtower protection aura tile counts by Watchtower Tier (3..5). */
export const WATCHTOWER_AOE_TILES = Object.freeze({
  3: 9,
  4: 13,
  5: 21,
});

/** Extraction AoE tile counts by Building Tier (2..5). */
export const EXTRACTION_AOE_TILES = Object.freeze({
  2: 1,
  3: 5,
  4: 9,
  5: 13,
});

/** Farmstead attachment zone tile counts by Farm Tier (2..5 -> 5 -> 9 -> 13 -> 21). */
export const FARM_AOE_TILES = Object.freeze({
  2: 5,
  3: 9,
  4: 13,
  5: 21,
});

/** Parallel craft processing lines by Crafting Building Tier (1 until Bronze, 2 Iron, 3 Steel). */
export const CRAFT_LINES_BY_TIER = Object.freeze({
  1: 1,
  2: 1,
  3: 1,
  4: 2,
  5: 3,
});

/** Sealed Water Barrel capacity, crafting cost, and bulk sizeClass. */
export const WATER_BARREL_BALANCE = Object.freeze({
  waterPerBarrel: 100,
  planksCost: 2,
  sizeClass: 4,
});

/** Endgame Obelisk & Bandit settlement guardian combat power thresholds and loot multipliers. */
export const COMBAT_DIFFICULTY_BALANCE = Object.freeze({
  obeliskGuardianPower: Object.freeze({
    outer_ring: 10000,
    inner_sanctum: 35000,
    core: 80000,
  }),
  obeliskLootScale: Object.freeze({
    outer_ring: 4,
    inner_sanctum: 10,
    core: 20,
  }),
  abandonedBanditPowerByTier: Object.freeze({
    1: 40,
    2: 120,
    3: 350,
    4: 1000,
    5: 3000,
  }),
});

/** Decoupled Capital Promotion rules (requires Main Tier 5 / Steel Age; max 1 manually promoted). */
export const CAPITAL_PROMOTION_BALANCE = Object.freeze({
  requiredMainTier: 5,
  requiredTechs: Object.freeze(['steel_age']),
  maxManualCapitals: 1,
  buildTimeHours: 36,
  cityZoneTiles: 49,
  speedMultiplier: 1.15,
  permanent: true,
  cost: Object.freeze({
    bricks: 1000,
    planks: 1000,
    mortar: 800,
    glass: 80,
    steel_ingot: 32,
    gold_ore: 16,
    gems: 8,
  }),
});

/** Territory deposit caps and multi-output extraction split ratios. */
export const EXTRACTION_BALANCE = Object.freeze({
  depositCaps: Object.freeze({
    ore: 12000,
    stone: 8000,
    forest: 5000,
    clay: 5000,
  }),
  mineSmallStonesShare: 0.25,
  timberOutputRatios: Object.freeze({
    2: Object.freeze({ wood_logs: 0.7, sticks: 0.3 }),
    3: Object.freeze({ wood_logs: 0.55, sticks: 0.2, tree_bark: 0.15, resin: 0.1 }),
  }),
  quarryOutputRatios: Object.freeze({
    2: Object.freeze({ stone_blocks: 0.75, gravel: 0.25 }),
    3: Object.freeze({ stone_blocks: 0.55, sand: 0.25, gravel: 0.2 }),
    4: Object.freeze({ stone_blocks: 0.52, sand: 0.24, gravel: 0.2, gems: 0.04 }),
  }),
});

/** Port vessel housing caps & passive daily fish output per idle Fishing Boat by Port Tier. */
export const PORT_BALANCE = Object.freeze({
  fishPerBoatByTier: Object.freeze({
    3: 10,
    4: 16,
    5: 24,
    6: 36,
  }),
  vesselCapByTier: Object.freeze({
    3: 6,
    4: 12,
    5: 20,
    6: 30,
  }),
});

/** Rat infestation growth/decay & daily food consumption rules tied to overall village condition. */
export const RATS_BALANCE = Object.freeze({
  conditionThreshold: 70,
  growthPerDeficitPoint: 2.5,
  decayRateWhenClean: 0.25,
  minCleanDecay: 5,
  ratsPerFood: 10,
  maxRats: 5000,
});

/** Greenhouse climate buffer parameters (Iron Age T4–T5 Farmstead attachment). */
export const GREENHOUSE_BALANCE = Object.freeze({
  tempBufferC: 10,
  minMoisture: 0.15,
  maxMoisture: 0.95,
  maxCount: 3,
});

/** Seasonal Gather & Hunt yield and empty-roll modifiers. */
export const SEASONS_GATHER_BALANCE = Object.freeze({
  spring: Object.freeze({ yieldMult: 1.0, nothingMult: 1.0 }),
  summer: Object.freeze({ yieldMult: 1.25, nothingMult: 0.75 }),
  autumn: Object.freeze({ yieldMult: 1.15, nothingMult: 0.85 }),
  winter: Object.freeze({ yieldMult: 0.55, nothingMult: 1.45 }),
  winterExemptItems: Object.freeze(['sticks', 'small_stones']),
});

/** Biome farming, daily crop/orchard production, and Apiary parameters. */
export const FARMING_BALANCE = Object.freeze({
  cropDailyBaseYieldPerSeed: 1,
  orchardDailyBaseYieldPerTree: 1,
  cropDailyNutrientDrain: 3,
  zeroNutrientYieldMult: 0.25,
  cropYieldLevelStep: 0.1,
  orchardYieldLevelStep: 0.1,
  apiaryMinTempC: 5,
  apiaryYieldLevelStep: 0.15,
  queenBeeCaptureChance: 0.12,
});

/** Stables breeding & nursery parameters (in-game days @ 6x). */
export const BREEDING_BALANCE = Object.freeze({
  slotsByStablesTier: Object.freeze({
    2: 1,
    3: 2,
    4: 3,
    5: 4,
  }),
  starvationPausesGrowth: true,
  speciesTimers: Object.freeze({
    chicken: Object.freeze({ gestationDays: 4, growthDays: 8 }),
    goat: Object.freeze({ gestationDays: 12, growthDays: 18 }),
    sheep: Object.freeze({ gestationDays: 12, growthDays: 18 }),
    horse: Object.freeze({ gestationDays: 24, growthDays: 24 }),
    donkey: Object.freeze({ gestationDays: 24, growthDays: 24 }),
  }),
});

/** Academy mystery blueprint decryption pools, requirements, and costs. */
export const ACADEMY_BALANCE = Object.freeze({
  ruin: Object.freeze({
    key: 'ruin',
    label: 'Ancient Blueprint (Ruins)',
    itemId: 'ancient_blueprint',
    minAcademyTier: 3,
    requiredTechs: Object.freeze([]),
    researchTimeHours: 6.0,
    cost: Object.freeze({ planks: 12, beeswax: 4, bronze_ingot: 4 }),
    pool: Object.freeze(['crossbow', 'tech_windmill', 'tech_watermill', 'tech_catapult', 'tech_trebuchet']),
  }),
  obelisk: Object.freeze({
    key: 'obelisk',
    label: 'Obelisk Codex (Mythic)',
    itemId: 'obelisk_blueprint',
    minAcademyTier: 5,
    requiredTechs: Object.freeze(['steel_age']),
    researchTimeHours: 12.0,
    cost: Object.freeze({ glass: 8, beeswax: 8, steel_ingot: 6 }),
    pool: Object.freeze(['black_steel_alloy', 'red_steel_alloy', 'blue_steel_alloy']),
  }),
});

/** Deterministic seasonal climate event definitions (~2%/season rare cadence). */
export const CLIMATE_EVENTS_BALANCE = Object.freeze({
  maxContinentalActive: 1,
  maxRegionalActive: 2,
  continental: Object.freeze([
    Object.freeze({
      id: 'heatwave',
      name: 'Continental Heatwave',
      scope: 'continental',
      seasons: Object.freeze(['spring', 'summer']),
      seasonChance: 0.02,
      minDurationDays: 3,
      maxDurationDays: 5,
      effects: Object.freeze({
        tempOffsetC: 12,
        moistureOffset: -0.25,
        waterConsumptionMult: 1.25,
      }),
      description: '+12°C ambient temp, -0.25 moisture, +25% villager Water consumption.',
    }),
    Object.freeze({
      id: 'cold_snap',
      name: 'Arctic Cold Snap',
      scope: 'continental',
      seasons: Object.freeze(['autumn', 'winter']),
      seasonChance: 0.02,
      minDurationDays: 3,
      maxDurationDays: 5,
      effects: Object.freeze({
        tempOffsetC: -14,
        travelSpeedMult: 0.65,
        extraDecayPerDay: 1.5,
      }),
      description: '-14°C ambient temp, -35% new dispatch speed, +1.5%/d building decay.',
    }),
    Object.freeze({
      id: 'monsoon',
      name: 'Bountiful Monsoon',
      scope: 'continental',
      seasons: Object.freeze(['spring', 'autumn']),
      seasonChance: 0.03,
      minDurationDays: 4,
      maxDurationDays: 6,
      effects: Object.freeze({
        cropGrowthMult: 1.2,
        wellOutputMult: 1.25,
        gatherYieldMult: 1.15,
      }),
      description: '+20% Crop growth, +25% Well output, +15% Gather/Hunt yields.',
    }),
  ]),
  regional: Object.freeze([
    Object.freeze({
      id: 'severe_storm',
      name: 'Severe Storm / Gale',
      scope: 'regional',
      seasons: Object.freeze(['spring', 'summer', 'autumn', 'winter']),
      seasonChance: 0.04,
      minDurationDays: 1,
      maxDurationDays: 2,
      minRadiusTiles: 6,
      maxRadiusTiles: 12,
      effects: Object.freeze({
        travelSpeedMult: 0.6,
        extraDecayPerDay: 2.0,
        windmillSpeedMult: 1.5,
      }),
      description: '-40% new dispatch speed, +2%/d building decay, Windmill +50% speed.',
    }),
    Object.freeze({
      id: 'river_flood',
      name: 'River Flood',
      scope: 'regional',
      seasons: Object.freeze(['spring', 'autumn']),
      seasonChance: 0.02,
      minDurationDays: 2,
      maxDurationDays: 4,
      minRadiusTiles: 6,
      maxRadiusTiles: 12,
      effects: Object.freeze({
        moistureOffset: 0.35,
        clayPitOutputMult: 1.3,
        watermillSpeedMult: 1.3,
        mineOutputMult: 0.75,
        extraDecayPerDay: 1.0,
      }),
      description: '+0.35 moisture, Clay Pit & Watermill +30%, Mine -25%, +1%/d decay.',
    }),
    Object.freeze({
      id: 'regional_drought',
      name: 'Regional Drought',
      scope: 'regional',
      seasons: Object.freeze(['summer']),
      seasonChance: 0.02,
      minDurationDays: 4,
      maxDurationDays: 7,
      minRadiusTiles: 6,
      maxRadiusTiles: 12,
      effects: Object.freeze({
        moistureOffset: -0.35,
        wellOutputMult: 0.5,
        watermillSpeedMult: 0.6,
      }),
      description: '-0.35 moisture, Well -50% output, Watermill -40% speed.',
    }),
    Object.freeze({
      id: 'wildfire_smoke',
      name: 'Wildfire Smoke / Ashfall',
      scope: 'regional',
      seasons: Object.freeze(['summer', 'autumn']),
      seasonChance: 0.01,
      minDurationDays: 2,
      maxDurationDays: 3,
      minRadiusTiles: 6,
      maxRadiusTiles: 12,
      effects: Object.freeze({
        timberOutputMult: 0.7,
        travelSpeedMult: 0.8,
        dailyPotassiumBonus: 10,
      }),
      description: 'Timber Camp -30%, -20% new dispatch speed, +10 K soil nutrient/day.',
    }),
  ]),
});

/** Daily passive forest-discovery drops rolled per active Timber Camp (zero casualties on predators). */
export const TIMBER_FOREST_DISCOVERY_BALANCE = Object.freeze({
  dailyChanceByTier: Object.freeze({
    2: 0.15,
    3: 0.22,
    4: 0.3,
    5: 0.4,
  }),
  categoryWeights: Object.freeze({
    sapling: 12,
    predator: 40,
    animal: 36,
    queen_bee: 12,
  }),
  predatorWeights: Object.freeze({
    wolf: 70,
    bear: 30,
  }),
  predatorLoot: Object.freeze({
    wolf: Object.freeze({ meat: 2, pelts: 1, bones: 1 }),
    bear: Object.freeze({ meat: 4, pelts: 2, bones: 2 }),
  }),
});

/** Stage 10 Phase 2 war, siege, spy espionage, loyalty & Option A1 abandonment constants. */
export const WAR_BALANCE = Object.freeze({
  baseVillageDefense: 20,
  ramMaxWallSuppressionRatio: 0.5,
  wallBaseHpByTier: Object.freeze({ 2: 200, 3: 500, 4: 1200, 5: 2800 }),
  buildingBaseDefenseByTier: Object.freeze({ 1: 40, 2: 100, 3: 240, 4: 550, 5: 1200 }),
  spyHomeDefenseMult: 1.25,
  spyIntelThresholds: Object.freeze({ troops: 0, resources: 0.5, buildings: 0.75 }),
  loyaltyMax: 100,
  loyaltyRegenPerHour: 1,
  loyaltyDropMin: 20,
  loyaltyDropMax: 35,
  capturedLoyaltyReset: 25,
  /** Consecutive in-game days below 20% avg condition required to trigger abandonment (24h real time). */
  abandonmentLowConditionDays: 6,
});

/** Master frozen balance registry. */
export const GAME_BALANCE = Object.freeze({
  SAVE_STORAGE_VERSION,
  SPEED: SPEED_BALANCE,
  BUILDING_SCALING: BUILDING_SCALING_BALANCE,
  STARTER_LAYOUT,
  CITY_ZONE_TILES,
  WATCHTOWER_AOE_TILES,
  EXTRACTION_AOE_TILES,
  FARM_AOE_TILES,
  CRAFT_LINES_BY_TIER,
  WATER_BARREL_BALANCE,
  COMBAT_DIFFICULTY_BALANCE,
  TIMBER_FOREST_DISCOVERY: TIMBER_FOREST_DISCOVERY_BALANCE,
  CAPITAL_PROMOTION: CAPITAL_PROMOTION_BALANCE,
  EXTRACTION: EXTRACTION_BALANCE,
  SEASONS_GATHER: SEASONS_GATHER_BALANCE,
  FARMING: FARMING_BALANCE,
  BREEDING: BREEDING_BALANCE,
  ACADEMY: ACADEMY_BALANCE,
  CLIMATE_EVENTS: CLIMATE_EVENTS_BALANCE,
  WAR: WAR_BALANCE,
});
