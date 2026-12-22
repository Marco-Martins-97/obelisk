/**
 * Universal data-driven Building templates (Stage 8 calibrated Stone -> Steel Ages).
 *
 * Player villages store dynamic `{ buildingId, x, y, tier, level, status, condition, ... }`
 * instances rather than duplicating static metadata.
 */

import {
  BUILDING_SCALING_BALANCE,
  EXTRACTION_BALANCE,
  FARM_AOE_TILES,
  GREENHOUSE_BALANCE,
  PORT_BALANCE,
} from './gameBalance.js';

/**
 * Normalizes a building template definition with strict default values.
 *
 * @param {object} config - Building configuration fields.
 * @returns {Readonly<object>} Immutable building template.
 * @throws {Error} When required identifiers are missing or counts are invalid.
 */
export function createBuilding(config) {
  if (!config?.id || !config?.name) {
    throw new Error('Building template requires non-empty id and name.');
  }

  const maxLevel = config.maxLevel ?? 3;
  const workersRequired = config.workersRequired ?? 0;
  const buildersRequired = config.buildersRequired ?? 1;
  const buildTimeHours = config.buildTimeHours ?? 1;
  const preservedStorageBonusPerLevel = config.preservedStorageBonusPerLevel ?? 0;
  const spoilageMultiplier = config.spoilageMultiplier ?? 1;
  const baseDecay = config.baseDecay ?? BUILDING_SCALING_BALANCE.baseDecayPerDay;

  if (!Number.isInteger(maxLevel) || maxLevel < 1) {
    throw new RangeError(`Building "${config.id}" maxLevel must be >= 1.`);
  }
  if (!Number.isInteger(workersRequired) || workersRequired < 0) {
    throw new RangeError(`Building "${config.id}" workersRequired must be >= 0.`);
  }
  if (!Number.isInteger(buildersRequired) || buildersRequired < 0) {
    throw new RangeError(`Building "${config.id}" buildersRequired must be >= 0.`);
  }
  if (!Number.isFinite(buildTimeHours) || buildTimeHours < 0) {
    throw new RangeError(`Building "${config.id}" buildTimeHours must be >= 0.`);
  }
  if (!Number.isFinite(preservedStorageBonusPerLevel) || preservedStorageBonusPerLevel < 0) {
    throw new RangeError(`Building "${config.id}" preservedStorageBonusPerLevel must be >= 0.`);
  }
  if (!Number.isFinite(spoilageMultiplier) || spoilageMultiplier < 0 || spoilageMultiplier > 1) {
    throw new RangeError(`Building "${config.id}" spoilageMultiplier must be within 0..1.`);
  }

  const normalizedTierUpgrades = Object.fromEntries(
    Object.entries(config.tierUpgrades ?? {}).map(([targetTier, upgrade]) => [
      targetTier,
      Object.freeze({
        ...upgrade,
        requiredTechs: Object.freeze([...(upgrade.requiredTechs ?? [])]),
        cost: Object.freeze({ ...(upgrade.cost ?? {}) }),
      }),
    ]),
  );

  const normalizedTiers = Object.fromEntries(
    Object.entries(config.tiers ?? {}).map(([tierKey, entry]) => {
      if (
        entry.spoilageMultiplier !== undefined &&
        (!Number.isFinite(entry.spoilageMultiplier) ||
          entry.spoilageMultiplier < 0 ||
          entry.spoilageMultiplier > 1)
      ) {
        throw new RangeError(
          `Building "${config.id}" tier ${tierKey} spoilageMultiplier must be within 0..1.`,
        );
      }
      return [
        tierKey,
        Object.freeze({
          ...entry,
          cost: entry.cost ? Object.freeze({ ...entry.cost }) : undefined,
          craftsRecipes: Array.isArray(entry.craftsRecipes)
            ? Object.freeze([...entry.craftsRecipes])
            : undefined,
          researchesTechs: Array.isArray(entry.researchesTechs)
            ? Object.freeze([...entry.researchesTechs])
            : undefined,
        }),
      ];
    }),
  );

  return Object.freeze({
    id: config.id,
    name: config.name,
    age: config.age ?? 'stone',
    tier: config.tier ?? 1,
    maxLevel,
    maxTier: config.maxTier ?? 5,
    prePlaced: Boolean(config.prePlaced),
    buildable: config.buildable ?? true,
    maxCount: config.maxCount ?? null,
    workersRequired,
    workersByTier: config.workersByTier ? Object.freeze({ ...config.workersByTier }) : null,
    workersFormulaKey: config.workersFormulaKey ?? null,
    buildersRequired,
    buildTimeHours,
    baseDecay,
    cost: Object.freeze({ ...(config.cost ?? {}) }),
    requiredTechs: Object.freeze([...(config.requiredTechs ?? [])]),
    requiredBlueprint: config.requiredBlueprint ?? null,
    autoCraftSlotsPerLevel: config.autoCraftSlotsPerLevel ?? 0,
    researchesTechs: Object.freeze([...(config.researchesTechs ?? [])]),
    tierUpgrades: Object.freeze(normalizedTierUpgrades),
    tiers: Object.freeze(normalizedTiers),
    storageBonusPerLevel: config.storageBonusPerLevel ?? 0,
    storageTierBases: config.storageTierBases ? Object.freeze({ ...config.storageTierBases }) : null,
    preservedStorageBonusPerLevel,
    preservedStorageTierBases: config.preservedStorageTierBases
      ? Object.freeze({ ...config.preservedStorageTierBases })
      : null,
    spoilageMultiplier,
    popBonusPerLevel: config.popBonusPerLevel ?? 0,
    popTierBases: config.popTierBases ? Object.freeze({ ...config.popTierBases }) : null,
    waterCapacity: config.waterCapacity ?? 0,
    waterCapacityByLevel: Array.isArray(config.waterCapacityByLevel)
      ? Object.freeze([...config.waterCapacityByLevel])
      : null,
    waterTierBases: config.waterTierBases ? Object.freeze({ ...config.waterTierBases }) : null,
    productionTierBases: config.productionTierBases
      ? Object.freeze({ ...config.productionTierBases })
      : null,
    attachmentTierBases: config.attachmentTierBases
      ? Object.freeze({ ...config.attachmentTierBases })
      : null,
    penCapacityTierBases: config.penCapacityTierBases
      ? Object.freeze({ ...config.penCapacityTierBases })
      : null,
    transportCapTierBases: config.transportCapTierBases
      ? Object.freeze({ ...config.transportCapTierBases })
      : null,
    defenseTierBases: config.defenseTierBases ? Object.freeze({ ...config.defenseTierBases }) : null,
    aoeByTier: config.aoeByTier ? Object.freeze({ ...config.aoeByTier }) : null,
    slotsByTier: config.slotsByTier ? Object.freeze({ ...config.slotsByTier }) : null,
    beehivesByTier: config.beehivesByTier ? Object.freeze({ ...config.beehivesByTier }) : null,
    producesByTier: config.producesByTier
      ? Object.freeze(
          Object.fromEntries(
            Object.entries(config.producesByTier).map(([t, arr]) => [t, Object.freeze([...arr])]),
          ),
        )
      : null,
    placementRule: config.placementRule ?? 'any_land',
    producesResource: config.producesResource ?? null,
    depositKey: config.depositKey ?? null,
    baseDepositAmount: config.baseDepositAmount ?? null,
    vesselCapTierBases: config.vesselCapTierBases
      ? Object.freeze({ ...config.vesselCapTierBases })
      : null,
    fishPerBoatTierBases: config.fishPerBoatTierBases
      ? Object.freeze({ ...config.fishPerBoatTierBases })
      : null,
    trainsUnits: Object.freeze([...(config.trainsUnits ?? [])]),
    craftsRecipes: Object.freeze([...(config.craftsRecipes ?? [])]),
    levelEffect: config.levelEffect ?? '',
    tierEffect: config.tierEffect ?? '',
    description: config.description ?? '',
  });
}

/**
 * Resolves tier-specific building metadata (`name`, `maxLevel`, `cost`, `buildTimeHours`,
 * and relative `displayTier`/`maxDisplayTier`) for multi-tier evolving buildings.
 *
 * @param {string} buildingId
 * @param {number} [tier]
 * @returns {{
 *   name: string,
 *   maxLevel: number,
 *   cost: Record<string, number>,
 *   buildTimeHours: number,
 *   displayTier: number,
 *   maxDisplayTier: number,
 * }}
 */
export function getBuildingTierConfig(buildingId, tier) {
  const def = BUILDINGS[buildingId];
  if (!def) {
    return {
      name: buildingId ?? 'Unknown',
      maxLevel: 3,
      cost: {},
      buildTimeHours: 1,
      displayTier: 1,
      maxDisplayTier: 1,
    };
  }
  const targetTier = Number(tier ?? def.tier) || def.tier;
  const tierEntries = def.tiers ?? {};
  let resolved = {};
  const sortedKeys = Object.keys(tierEntries)
    .map(Number)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  for (const k of sortedKeys) {
    if (k <= targetTier) {
      resolved = { ...resolved, ...tierEntries[k] };
    }
  }
  return {
    name: resolved.name ?? def.name,
    maxLevel: resolved.maxLevel ?? def.maxLevel,
    cost: resolved.cost ?? def.cost,
    buildTimeHours: resolved.buildTimeHours ?? def.buildTimeHours,
    spoilageMultiplier: resolved.spoilageMultiplier ?? def.spoilageMultiplier,
    displayTier: Math.max(1, targetTier - (def.tier ?? 1) + 1),
    maxDisplayTier: Math.max(1, (def.maxTier ?? 5) - (def.tier ?? 1) + 1),
  };
}

/**
 * Computes permanent worker slots (`popUsed`) required by an active building at `(tier, level)`.
 * Stone Age (`T1`) buildings always require `0` workers so starter settlements avoid early pop drag.
 *
 * @param {string} buildingId
 * @param {number} [tier]
 * @param {number} [level=1]
 * @returns {number} Required permanent workers (>= 0).
 */
export function getBuildingWorkersRequired(buildingId, tier, level = 1) {
  const def = BUILDINGS[buildingId];
  if (!def) return 0;

  const t = Math.max(def.tier ?? 1, Math.min(def.maxTier ?? 5, Number(tier ?? def.tier) || def.tier));
  const maxLv = getBuildingTierConfig(buildingId, t).maxLevel;
  const lv = Math.max(1, Math.min(maxLv, Math.floor(Number(level) || 1)));

  if (t <= 1) {
    return 0;
  }

  if (def.workersByTier && def.workersByTier[t] !== undefined) {
    return Math.max(0, def.workersByTier[t]);
  }

  if (def.workersFormulaKey) {
    if (def.workersFormulaKey === 'barracks') {
      return Math.max(0, t - 1 + Math.floor((lv - 1) / 2));
    }
    if (
      def.workersFormulaKey === 'farm' ||
      def.workersFormulaKey === 'animal_pen' ||
      def.workersFormulaKey === 'market'
    ) {
      return Math.max(0, t - 1 + (lv - 1));
    }
    if (
      def.workersFormulaKey === 'crop_field' ||
      def.workersFormulaKey === 'greenhouse' ||
      def.workersFormulaKey === 'orchard' ||
      def.workersFormulaKey === 'apiary'
    ) {
      return Math.max(0, t - 1 + Math.floor((lv - 1) / 2));
    }
    if (def.workersFormulaKey === 'mill') {
      return Math.max(0, t - 2 + Math.floor((lv - 1) / 2));
    }
  }

  return Math.max(0, def.workersRequired ?? 0);
}

/** Complete Stage 8 building registry (Stone -> Copper -> Bronze -> Iron -> Steel). */
export const BUILDINGS = Object.freeze({
  // 0. MAIN — Age controller, Repair All, City Wall & Capital promotion
  main: createBuilding({
    id: 'main',
    name: 'Chieftain’s Longhouse',
    age: 'stone',
    tier: 1,
    maxTier: 5,
    maxLevel: 1,
    maxCount: 1,
    prePlaced: true,
    buildable: false,
    workersRequired: 0,
    buildersRequired: 1,
    cost: { sticks: 8, pelts: 5, straw: 5 },
    buildTimeHours: 1.0,
    levelEffect: 'Single-level structure (maxLevel: 1); evolves by Tier only.',
    tierEffect: 'Advances village Age, expands City Zone (1 -> 5 -> 9 -> 13 -> 21 tiles), and unlocks higher-Tier building evolutions.',
    tiers: {
      1: { name: 'Chieftain’s Longhouse', maxLevel: 1 },
      2: { name: 'Copper Townhall', maxLevel: 1 },
      3: { name: 'Bronze Keep', maxLevel: 1 },
      4: { name: 'Iron Bastion', maxLevel: 1 },
      5: { name: 'Grand Citadel', maxLevel: 1 },
    },
    tierUpgrades: {
      2: {
        targetAge: 'copper',
        requiredTechs: ['copper_age'],
        buildersRequired: 1,
        buildTimeHours: 2.0,
        cost: { small_stones: 12, sticks: 16, straw: 10, pelts: 10, clay: 6 },
      },
      3: {
        targetAge: 'bronze',
        requiredTechs: ['bronze_age'],
        buildersRequired: 1,
        buildTimeHours: 4.0,
        cost: { stone_blocks: 36, wood_logs: 48, clay: 32 },
      },
      4: {
        targetAge: 'iron',
        requiredTechs: ['iron_age'],
        buildersRequired: 1,
        buildTimeHours: 8.0,
        cost: { stone_blocks: 144, planks: 192, wood_logs: 96, mortar: 128 },
      },
      5: {
        targetAge: 'steel',
        requiredTechs: ['steel_age'],
        buildersRequired: 1,
        buildTimeHours: 16.0,
        cost: { bricks: 720, planks: 960, mortar: 640, glass: 48 },
      },
    },
    description:
      'Village Age controller, Repair All Buildings, City Wall builder, and Capital promotion seat (grants no pop, storage, water, or unit training).',
  }),

  // 1. HOUSE
  house: createBuilding({
    id: 'house',
    name: 'Tent',
    age: 'stone',
    tier: 1,
    maxTier: 5,
    maxLevel: 5,
    maxCount: 6,
    workersRequired: 0,
    buildersRequired: 1,
    cost: { sticks: 6, pelts: 4, straw: 4, reeds: 2 },
    buildTimeHours: 1.0,
    popTierBases: { 1: 10, 2: 40, 3: 150, 4: 450, 5: 1100, 6: 2200 },
    levelEffect: 'Each level scales Max Pop smoothly toward next Tier base.',
    tierEffect: 'Unlocks higher population cap tier and sturdier housing.',
    tiers: {
      1: { name: 'Tent', maxLevel: 5, buildTimeHours: 1.0, cost: { sticks: 6, pelts: 4, straw: 4, reeds: 2 } },
      2: { name: 'Mud Hut', maxLevel: 5, buildTimeHours: 1.5, cost: { sticks: 10, clay: 8, straw: 8, reeds: 4 } },
      3: { name: 'Wood House', maxLevel: 5, buildTimeHours: 3.0, cost: { wood_logs: 24, stone_blocks: 16, straw: 12 } },
      4: { name: 'Stone House', maxLevel: 5, buildTimeHours: 6.0, cost: { stone_blocks: 64, planks: 48, mortar: 32, glass: 4 } },
      5: { name: 'Brick House', maxLevel: 5, buildTimeHours: 12.0, cost: { bricks: 240, planks: 180, mortar: 160, glass: 16 } },
    },
    description: 'Provides Max Population slots across all Ages (Tent -> Mud Hut -> Wood -> Stone -> Brick House).',
  }),

  // 2. WAREHOUSE
  warehouse: createBuilding({
    id: 'warehouse',
    name: 'Underground Pit',
    age: 'stone',
    tier: 1,
    maxTier: 5,
    maxLevel: 4,
    maxCount: 4,
    workersRequired: 0,
    buildersRequired: 1,
    cost: { sticks: 8, small_stones: 4, straw: 6, pelts: 2 },
    buildTimeHours: 1.5,
    storageTierBases: { 1: 250, 2: 1200, 3: 10000, 4: 40000, 5: 150000, 6: 300000 },
    levelEffect: 'Each level scales pooled bulk Storage capacity smoothly toward next Tier base.',
    tierEffect: 'Greatly expands pooled bulk capacity for resources and food.',
    tiers: {
      1: { name: 'Underground Pit', maxLevel: 4, buildTimeHours: 1.5, cost: { sticks: 8, small_stones: 4, straw: 6, pelts: 2 } },
      2: { name: 'Mud Warehouse', maxLevel: 4, buildTimeHours: 2.5, cost: { sticks: 12, clay: 12, straw: 8, small_stones: 8 } },
      3: { name: 'Timber Warehouse', maxLevel: 4, buildTimeHours: 5.0, cost: { wood_logs: 30, stone_blocks: 20, clay: 14, gravel: 12 } },
      4: { name: 'Stone Warehouse', maxLevel: 4, buildTimeHours: 10.0, cost: { stone_blocks: 80, planks: 60, mortar: 40, gravel: 30 } },
      5: { name: 'Brick Warehouse', maxLevel: 4, buildTimeHours: 20.0, cost: { bricks: 300, planks: 220, mortar: 180 } },
    },
    description: 'Stores pooled village bulk resources and food across all Ages.',
  }),

  // 3. CISTERN
  cistern: createBuilding({
    id: 'cistern',
    name: 'Lined Water Pit',
    age: 'stone',
    tier: 1,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 4,
    workersRequired: 0,
    buildersRequired: 1,
    cost: { small_stones: 6, clay: 4, reeds: 4 },
    buildTimeHours: 1.25,
    waterTierBases: { 1: 25, 2: 150, 3: 800, 4: 4000, 5: 16000, 6: 32000 },
    levelEffect: 'Each level scales Water capacity smoothly toward next Tier base.',
    tierEffect: 'Expands water reservoir tier capacity.',
    tiers: {
      1: { name: 'Lined Water Pit', maxLevel: 3, buildTimeHours: 1.25, cost: { small_stones: 6, clay: 4, reeds: 4 } },
      2: { name: 'Clay Cistern', maxLevel: 3, buildTimeHours: 2.0, cost: { small_stones: 10, clay: 12, reeds: 6 } },
      3: { name: 'Stone Cistern', maxLevel: 3, buildTimeHours: 4.0, cost: { stone_blocks: 24, clay: 16, sand: 12, tar: 6 } },
      4: { name: 'Masonry Reservoir', maxLevel: 3, buildTimeHours: 8.0, cost: { stone_blocks: 64, mortar: 48, planks: 24, tar: 16 } },
      5: { name: 'Grand Aqueduct Cistern', maxLevel: 3, buildTimeHours: 16.0, cost: { bricks: 220, mortar: 180, planks: 120, tar: 40 } },
    },
    description: 'Dedicated water storage reservoir replacing Main water capacity and Clay Vessels.',
  }),

  // 4. BARRACKS (Stone Age T1+)
  barracks: createBuilding({
    id: 'barracks',
    name: 'Tribal Campfire Yard',
    age: 'stone',
    tier: 1,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 2,
    workersRequired: 0,
    workersFormulaKey: 'barracks',
    buildersRequired: 1,
    cost: { sticks: 8, small_stones: 6, pelts: 4, flax: 2 },
    buildTimeHours: 2.0,
    trainsUnits: ['gatherer', 'hunter', 'builder', 'prospector', 'spy', 'spearman', 'swordsman', 'archer', 'cavalry', 'knight'],
    levelEffect: 'Each level reduces unit recruitment duration by 10% multiplicatively.',
    tierEffect: 'Reduces base recruitment duration (-15% per tier) and unlocks higher-tier military units & refits.',
    tiers: {
      1: { name: 'Tribal Campfire Yard', maxLevel: 3, buildTimeHours: 2.0, cost: { sticks: 8, small_stones: 6, pelts: 4, flax: 2 } },
      2: { name: 'Copper Militia Yard', maxLevel: 3, buildTimeHours: 3.5, cost: { sticks: 14, small_stones: 12, pelts: 8, flax: 4 } },
      3: { name: 'Bronze Barracks', maxLevel: 3, buildTimeHours: 6.0, cost: { wood_logs: 28, stone_blocks: 24, gravel: 16, bronze_ingot: 2 } },
      4: { name: 'Iron Garrison Keep', maxLevel: 3, buildTimeHours: 12.0, cost: { stone_blocks: 80, planks: 64, mortar: 48, gravel: 36, iron_ingot: 4 } },
      5: { name: 'Steel War Academy', maxLevel: 3, buildTimeHours: 24.0, cost: { bricks: 260, planks: 200, mortar: 160, steel_ingot: 8 } },
    },
    description: 'Trains all villager roles from Stone Age T1 and military divisions/refits from Copper/Bronze+.',
  }),

  // 5. FIREPIT
  firepit: createBuilding({
    id: 'firepit',
    name: 'Firepit',
    age: 'stone',
    tier: 1,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 2,
    workersRequired: 0,
    workersByTier: { 1: 0, 2: 1, 3: 1, 4: 1, 5: 1 },
    buildersRequired: 1,
    cost: { sticks: 5, small_stones: 4, straw: 2 },
    buildTimeHours: 0.75,
    researchesTechs: ['stone_tools', 'baskets'],
    craftsRecipes: [
      'cook_meat',
      'cook_fish',
      'boil_salt',
      'dry_meat',
      'dry_fish',
      'salt_meat',
      'salt_fish',
      'mill_flour',
      'press_honeycomb',
      'make_cheese',
      'wax_cheese',
      'roast_chickpeas',
      'cook_cabbage_soup',
      'press_olive_oil',
      'make_oil_preserves_veg',
      'make_honey_preserves_apples',
      'bake_bread',
      'bake_honey_bread',
      'smoke_meat',
      'smoke_fish',
      'cook_hunters_stew',
      'bake_meat_pie',
      'cook_seafood_platter',
      'prepare_royal_banquet',
    ],
    levelEffect: 'T1 has maxLevel 1. From T2+, each level reduces food crafting duration by 10%.',
    tierEffect: 'Reduces food processing duration and unlocks drying/salting (T2), smoking/baking/oils (T3–T4), and gourmet rations (T5).',
    tiers: {
      1: { name: 'Firepit', maxLevel: 1, buildTimeHours: 0.75, cost: { sticks: 5, small_stones: 4, straw: 2 } },
      2: { name: 'Hearth & Drying Rack', maxLevel: 3, buildTimeHours: 1.5, cost: { sticks: 8, small_stones: 8, straw: 6, flax: 4 } },
      3: { name: 'Smokehouse & Kitchen', maxLevel: 3, buildTimeHours: 3.0, cost: { stone_blocks: 20, clay: 14, wood_logs: 16 } },
      4: { name: 'Iron Bakery & Kitchen', maxLevel: 3, buildTimeHours: 6.0, cost: { stone_blocks: 56, planks: 40, mortar: 32 } },
      5: { name: 'Steel Culinary Kitchen', maxLevel: 3, buildTimeHours: 12.0, cost: { bricks: 180, planks: 120, mortar: 100 } },
    },
    description: 'Dedicated food processor (cooking, boiling salt, drying/salting/smoking, milling, baking) and Stone Tools research.',
  }),

  // 6. KILN (Non-metal firing)
  kiln: createBuilding({
    id: 'kiln',
    name: 'Clay Kiln',
    age: 'stone',
    tier: 1,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 2,
    workersRequired: 0,
    workersByTier: { 1: 0, 2: 1, 3: 1, 4: 1, 5: 1 },
    buildersRequired: 1,
    requiredTechs: ['stone_tools'],
    cost: { small_stones: 6, clay: 8, straw: 4, sticks: 4 },
    buildTimeHours: 1.5,
    craftsRecipes: [
      'craft_charcoal',
      'fire_bricks_wood',
      'mix_mortar',
      'boil_tar_charcoal',
      'smelt_glass_coal',
    ],
    levelEffect: 'T1 has maxLevel 2; T2+ has maxLevel 3. Each level reduces firing duration by 10%.',
    tierEffect: 'Reduces firing duration and unlocks Bricks (T2), Mortar/Tar (T3), and Glass (T4).',
    tiers: {
      1: { name: 'Clay Kiln', maxLevel: 2, buildTimeHours: 1.5, cost: { small_stones: 6, clay: 8, straw: 4, sticks: 4 } },
      2: { name: 'Brick Kiln', maxLevel: 3, buildTimeHours: 2.5, cost: { small_stones: 12, clay: 16, wood_logs: 10 } },
      3: { name: 'Beehive Kiln', maxLevel: 3, buildTimeHours: 5.0, cost: { bricks: 32, clay: 24, wood_logs: 18 } },
      4: { name: 'Masonry Kiln', maxLevel: 3, buildTimeHours: 10.0, cost: { bricks: 96, stone_blocks: 64, mortar: 48 } },
      5: { name: 'Industrial Brickworks', maxLevel: 3, buildTimeHours: 20.0, cost: { bricks: 320, mortar: 240, stone_blocks: 160 } },
    },
    description: 'Fires Charcoal (+Wood Ash), Bricks, Lime Mortar, Tar, and Glass across T1–T5.',
  }),

  // 7. FOUNDRY (Dedicated metallurgy)
  foundry: createBuilding({
    id: 'foundry',
    name: 'Primitive Copper Smelter',
    age: 'stone',
    tier: 1,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 2,
    workersRequired: 0,
    workersByTier: { 1: 0, 2: 1, 3: 1, 4: 1, 5: 1 },
    buildersRequired: 1,
    requiredTechs: ['stone_tools'],
    cost: { small_stones: 8, clay: 10, sticks: 4, reeds: 4 },
    buildTimeHours: 2.0,
    craftsRecipes: [
      'smelt_copper_ingot',
      'smelt_bronze_ingot',
      'smelt_iron_ore',
      'smelt_steel_ingot_coal',
      'smelt_black_steel_coal',
      'smelt_red_steel_coal',
      'smelt_blue_steel_coal',
    ],
    levelEffect: 'T1 has maxLevel 1; T2+ has maxLevel 3, reducing smelting duration by 10% per level.',
    tierEffect: 'Reduces smelting duration and unlocks Copper Ore/Bronze (T2), Iron (T3), Steel (T4), and Mythic Steels (T5).',
    tiers: {
      1: { name: 'Primitive Copper Smelter', maxLevel: 1, buildTimeHours: 2.0, cost: { small_stones: 8, clay: 10, sticks: 4, reeds: 4 } },
      2: { name: 'Copper Furnace', maxLevel: 3, buildTimeHours: 3.0, cost: { small_stones: 14, clay: 16, bricks: 8, copper_ingot: 2 } },
      3: { name: 'Bronze Bloomery', maxLevel: 3, buildTimeHours: 6.0, cost: { bricks: 36, stone_blocks: 24, sand: 16, bronze_ingot: 2 } },
      4: { name: 'Iron Blast Furnace', maxLevel: 3, buildTimeHours: 12.0, cost: { bricks: 100, stone_blocks: 72, mortar: 56, sand: 40, iron_ingot: 4 } },
      5: { name: 'Crucible Mythic Furnace', maxLevel: 3, buildTimeHours: 24.0, cost: { bricks: 340, mortar: 260, steel_ingot: 8 } },
    },
    description: 'Dedicated metallurgy furnace smelting panned Nuggets & Ore from Copper through Mythic Steels.',
  }),

  // 8. SMITHY (Copper Age T2+)
  smithy: createBuilding({
    id: 'smithy',
    name: 'Copper Smithy',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 1,
    maxCount: 1,
    workersRequired: 1,
    buildersRequired: 1,
    cost: { sticks: 10, small_stones: 8, clay: 6, copper_ingot: 1 },
    buildTimeHours: 2.5,
    levelEffect: 'Single-level structure (maxLevel: 1 in all tiers); evolves by Tier only.',
    tierEffect: 'Reduces equipment research duration and unlocks Copper -> Bronze -> Iron -> Steel equipment research.',
    tiers: {
      2: { name: 'Copper Smithy', maxLevel: 1, buildTimeHours: 2.5, cost: { sticks: 10, small_stones: 8, clay: 6, copper_ingot: 1 } },
      3: { name: 'Bronze Forge', maxLevel: 1, buildTimeHours: 5.0, cost: { stone_blocks: 20, clay: 14, bricks: 10, bronze_ingot: 2 } },
      4: { name: 'Iron Blacksmith', maxLevel: 1, buildTimeHours: 10.0, cost: { stone_blocks: 54, planks: 36, mortar: 28, iron_ingot: 4 } },
      5: { name: 'Steel Master Arsenal', maxLevel: 1, buildTimeHours: 20.0, cost: { bricks: 180, planks: 120, mortar: 96, steel_ingot: 8 } },
    },
    researchesTechs: [
      'copper_axe',
      'copper_pickaxe',
      'copper_hoe',
      'copper_spear',
      'copper_shovel',
      'copper_hammer',
      'copper_knife',
      'copper_sickle',
      'copper_saw',
      'copper_sword',
      'wood_shield',
      'wood_bow',
      'bronze_axe',
      'bronze_pickaxe',
      'bronze_hoe',
      'bronze_spear',
      'bronze_shovel',
      'bronze_hammer',
      'bronze_knife',
      'bronze_sickle',
      'bronze_saw',
      'bronze_sword',
      'bronze_shield',
      'bronze_armor',
      'composite_bow',
      'iron_axe',
      'iron_pickaxe',
      'iron_hoe',
      'iron_spear',
      'iron_shovel',
      'iron_hammer',
      'iron_knife',
      'iron_sickle',
      'iron_saw',
      'iron_sword',
      'iron_shield',
      'iron_armor',
      'longbow',
      'steel_axe',
      'steel_pickaxe',
      'steel_hoe',
      'steel_spear',
      'steel_shovel',
      'steel_hammer',
      'steel_knife',
      'steel_sickle',
      'steel_saw',
      'steel_sword',
      'steel_shield',
      'steel_armor',
    ],
    description: 'Researches all 9 tool branches plus weapons, shields, armor, and bows.',
  }),

  // 9. TIMBER CAMP
  timber_camp: createBuilding({
    id: 'timber_camp',
    name: 'Logging Camp',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 4,
    maxCount: 3,
    workersRequired: 1,
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'forest_only',
    aoeByTier: { 2: 1, 3: 5, 4: 9, 5: 13 },
    producesResource: 'wood_logs',
    producesByTier: {
      2: ['sticks', 'wood_logs'],
      3: ['sticks', 'wood_logs', 'tree_bark', 'resin'],
      4: ['sticks', 'wood_logs', 'tree_bark', 'resin'],
      5: ['sticks', 'wood_logs', 'tree_bark', 'resin'],
    },
    depositKey: 'forest',
    baseDepositAmount: EXTRACTION_BALANCE.depositCaps.forest,
    productionTierBases: { 2: 30, 3: 90, 4: 220, 5: 450, 6: 900 },
    cost: { sticks: 10, small_stones: 6, pelts: 2 },
    buildTimeHours: 1.5,
    levelEffect: 'Each level increases daily extraction rate smoothly toward next Tier base.',
    tierEffect: 'Expands harvesting footprint (1 -> 5 -> 9 -> 13 tiles), boosts output, and unlocks Tree Bark + Resin at T3+.',
    tiers: {
      2: { name: 'Logging Camp', maxLevel: 4, buildTimeHours: 1.5, cost: { sticks: 10, small_stones: 6, pelts: 2 } },
      3: { name: 'Sawmill Camp', maxLevel: 4, buildTimeHours: 3.0, cost: { wood_logs: 18, stone_blocks: 12, clay: 8 } },
      4: { name: 'Forestry Lodge', maxLevel: 4, buildTimeHours: 6.0, cost: { planks: 36, stone_blocks: 28, mortar: 18 } },
      5: { name: 'Industrial Timberworks', maxLevel: 4, buildTimeHours: 12.0, cost: { planks: 110, bricks: 80, mortar: 48 } },
    },
    description: 'Extracts Sticks, Wood Logs, Tree Bark & Resin across forest tiles within Tier AoE.',
  }),

  // 10. MINE
  mine: createBuilding({
    id: 'mine',
    name: 'Surface Mine Pit',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 4,
    maxCount: 3,
    workersRequired: 2,
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'any_land',
    aoeByTier: { 2: 1, 3: 5, 4: 9, 5: 13 },
    producesResource: 'multi_ore_proportional',
    depositKey: 'ore',
    baseDepositAmount: EXTRACTION_BALANCE.depositCaps.ore,
    productionTierBases: { 2: 40, 3: 120, 4: 300, 5: 600, 6: 1200 },
    cost: { sticks: 12, small_stones: 8, pelts: 4 },
    buildTimeHours: 3.0,
    levelEffect: 'Each level increases multi-ore extraction rate smoothly toward next Tier base.',
    tierEffect: 'Expands mining footprint (1 -> 5 -> 9 -> 13 tiles) and boosts total daily ore output.',
    tiers: {
      2: { name: 'Surface Mine Pit', maxLevel: 4, buildTimeHours: 3.0, cost: { sticks: 12, small_stones: 8, pelts: 4 } },
      3: { name: 'Timbered Mine Shaft', maxLevel: 4, buildTimeHours: 6.0, cost: { wood_logs: 28, stone_blocks: 20, bricks: 10 } },
      4: { name: 'Deep Iron Shaft', maxLevel: 4, buildTimeHours: 12.0, cost: { planks: 48, stone_blocks: 56, mortar: 32 } },
      5: { name: 'Steel-Braced Mine', maxLevel: 4, buildTimeHours: 24.0, cost: { planks: 140, bricks: 160, mortar: 110 } },
    },
    description: 'Splits richness-scaled mine output proportionally across all ores present in its Tier AoE.',
  }),

  // 11. QUARRY
  quarry: createBuilding({
    id: 'quarry',
    name: 'Stone Pit',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 4,
    maxCount: 2,
    workersRequired: 1,
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'any_land',
    aoeByTier: { 2: 1, 3: 5, 4: 9, 5: 13 },
    producesResource: 'stone_blocks',
    producesByTier: {
      2: ['small_stones', 'stone_blocks'],
      3: ['small_stones', 'stone_blocks', 'sand', 'gravel'],
      4: ['small_stones', 'stone_blocks', 'sand', 'gravel', 'gems'],
      5: ['small_stones', 'stone_blocks', 'sand', 'gravel', 'gems'],
    },
    depositKey: 'stone',
    baseDepositAmount: EXTRACTION_BALANCE.depositCaps.stone,
    productionTierBases: { 2: 25, 3: 75, 4: 180, 5: 360, 6: 720 },
    cost: { sticks: 10, small_stones: 8, pelts: 3 },
    buildTimeHours: 2.25,
    levelEffect: 'Each level scales daily stone extraction rate smoothly toward next Tier base.',
    tierEffect: 'Expands quarry AoE (1 -> 5 -> 9 -> 13 tiles) and unlocks Sand + Gravel (T3+) and rare Gems (T4–T5).',
    tiers: {
      2: { name: 'Stone Pit', maxLevel: 4, buildTimeHours: 2.25, cost: { sticks: 10, small_stones: 8, pelts: 3 } },
      3: { name: 'Cut-Stone Quarry', maxLevel: 4, buildTimeHours: 4.5, cost: { wood_logs: 20, stone_blocks: 16, clay: 10 } },
      4: { name: 'Deep Quarry', maxLevel: 4, buildTimeHours: 9.0, cost: { planks: 36, stone_blocks: 44, mortar: 24 } },
      5: { name: 'Masonry Quarry', maxLevel: 4, buildTimeHours: 18.0, cost: { planks: 96, bricks: 120, mortar: 80 } },
    },
    description: 'Extracts Small Stones, Stone Blocks, Sand, Gravel & rare Gems within Tier AoE.',
  }),

  // 12. CLAY PIT
  clay_pit: createBuilding({
    id: 'clay_pit',
    name: 'River Clay Pit',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 2,
    workersRequired: 1,
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'near_water',
    aoeByTier: { 2: 1, 3: 5, 4: 9, 5: 13 },
    producesResource: 'clay',
    depositKey: 'clay',
    baseDepositAmount: EXTRACTION_BALANCE.depositCaps.clay,
    productionTierBases: { 2: 24, 3: 72, 4: 170, 5: 340, 6: 680 },
    cost: { sticks: 8, reeds: 4, straw: 4 },
    buildTimeHours: 1.5,
    levelEffect: 'Each level scales daily Clay digging rate smoothly toward next Tier base.',
    tierEffect: 'Expands riverbank Clay AoE (1 -> 5 -> 9 -> 13 tiles) and increases daily Clay output.',
    tiers: {
      2: { name: 'River Clay Pit', maxLevel: 3, buildTimeHours: 1.5, cost: { sticks: 8, reeds: 4, straw: 4 } },
      3: { name: 'Dredged Clay Pit', maxLevel: 3, buildTimeHours: 3.0, cost: { wood_logs: 16, stone_blocks: 12, clay: 12 } },
      4: { name: 'Brick-Clay Works', maxLevel: 3, buildTimeHours: 6.0, cost: { planks: 32, bricks: 28, mortar: 16 } },
      5: { name: 'Deep Clay Quarry', maxLevel: 3, buildTimeHours: 12.0, cost: { planks: 80, bricks: 100, mortar: 64 } },
    },
    description: 'Placed next to water; extracts Clay across Tier AoE (5,000 per tile).',
  }),

  // 13. WELL
  well: createBuilding({
    id: 'well',
    name: 'Dug Well',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 3,
    workersRequired: 0,
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'any_land',
    producesResource: 'water',
    productionTierBases: { 2: 50, 3: 200, 4: 750, 5: 2200, 6: 4400 },
    waterCapacity: 100,
    waterTierBases: { 2: 100, 3: 500, 4: 2000, 5: 6000, 6: 12000 },
    cost: { small_stones: 10, sticks: 6, clay: 6 },
    buildTimeHours: 1.75,
    levelEffect: 'Each level increases passive daily Water generation and Water reserve bonus.',
    tierEffect: 'Boosts base daily Water output and Well storage.',
    tiers: {
      2: { name: 'Dug Well', maxLevel: 3, buildTimeHours: 1.75, cost: { small_stones: 10, sticks: 6, clay: 6 } },
      3: { name: 'Stone-Lined Well', maxLevel: 3, buildTimeHours: 3.5, cost: { stone_blocks: 18, wood_logs: 10, bricks: 8, sand: 8 } },
      4: { name: 'Deep Cistern Well', maxLevel: 3, buildTimeHours: 7.0, cost: { stone_blocks: 42, mortar: 28, planks: 20, tar: 8 } },
      5: { name: 'Aqueduct Pump Well', maxLevel: 3, buildTimeHours: 14.0, cost: { bricks: 110, mortar: 90, planks: 60, tar: 20 } },
    },
    description: 'Passively draws fresh Water scaled by territory and tile moisture.',
  }),

  // 14. FARMSTEAD
  farm: createBuilding({
    id: 'farm',
    name: 'Homestead Farm',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 2,
    workersRequired: 1,
    workersFormulaKey: 'farm',
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'any_land',
    aoeByTier: FARM_AOE_TILES,
  attachmentTierBases: { 2: 3, 3: 5, 4: 7, 5: 9, 6: 10 },
  cost: { sticks: 12, straw: 10, pelts: 4, reeds: 4 },
    buildTimeHours: 2.5,
    levelEffect: 'Each level expands maximum Farm attachments.',
    tierEffect: 'Expands placement zone (5 -> 9 -> 13 -> 21 tiles) and attachment cap (3 -> 5 -> 7 -> 9).',
    tiers: {
      2: { name: 'Homestead Farm', maxLevel: 3, buildTimeHours: 2.5, cost: { sticks: 12, straw: 10, pelts: 4, reeds: 4 } },
      3: { name: 'Manor Farm', maxLevel: 3, buildTimeHours: 5.0, cost: { wood_logs: 26, stone_blocks: 18, straw: 20 } },
      4: { name: 'Estate Farmstead', maxLevel: 3, buildTimeHours: 10.0, cost: { planks: 56, stone_blocks: 44, mortar: 30 } },
      5: { name: 'Imperial Farmstead', maxLevel: 3, buildTimeHours: 20.0, cost: { planks: 150, bricks: 140, mortar: 110 } },
    },
    description: 'Unlocks adjacent Crop Fields, Greenhouses, Animal Pens, Orchards & Apiaries and shows their combined daily production.',
  }),

  // 15. CROP FIELD
  crop_field: createBuilding({
    id: 'crop_field',
    name: 'Crop Plot (8×8)',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 5,
    maxCount: 8,
    workersRequired: 1,
    workersFormulaKey: 'crop_field',
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'adjacent_to_farm',
    slotsByTier: { 2: 64, 3: 128, 4: 256, 5: 512 },
    cost: { sticks: 6, straw: 6 },
    buildTimeHours: 1.0,
    levelEffect: 'Each level boosts daily Crop Field output by +10% (Lv1: 1.0x -> Lv5: 1.4x).',
    tierEffect: 'Expands field grid size: 64 -> 128 -> 256 -> 512 slots.',
    tiers: {
      2: { name: 'Crop Plot (8×8)', maxLevel: 5, buildTimeHours: 1.0, cost: { sticks: 6, straw: 6 } },
      3: { name: 'Irrigated Field (128)', maxLevel: 5, buildTimeHours: 2.0, cost: { wood_logs: 12, clay: 10, straw: 12 } },
      4: { name: 'Terraced Field (256)', maxLevel: 5, buildTimeHours: 4.0, cost: { stone_blocks: 24, planks: 16, mortar: 12 } },
      5: { name: 'Estate Field (512)', maxLevel: 5, buildTimeHours: 8.0, cost: { bricks: 64, planks: 48, mortar: 40 } },
    },
    description: 'Inside Farmstead zone; plant any time for immediate daily auto-harvest (pauses outside temp/moisture range; 25% output at 0 N/P/K).',
  }),

  // 16. ANIMAL PEN
  animal_pen: createBuilding({
    id: 'animal_pen',
    name: 'Livestock Pen',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 3,
    workersRequired: 1,
    workersFormulaKey: 'animal_pen',
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'adjacent_to_farm',
    penCapacityTierBases: { 2: 6, 3: 18, 4: 40, 5: 80, 6: 140 },
    cost: { sticks: 10, straw: 8, pelts: 2 },
    buildTimeHours: 1.5,
    levelEffect: 'Each level increases livestock housing capacity (Goats, Sheep, Chickens) toward next Tier base.',
    tierEffect: 'Expands livestock capacity tier.',
    tiers: {
      2: { name: 'Livestock Pen', maxLevel: 3, buildTimeHours: 1.5, cost: { sticks: 10, straw: 8, pelts: 2 } },
      3: { name: 'Timber Barn', maxLevel: 3, buildTimeHours: 3.0, cost: { wood_logs: 20, planks: 12, straw: 16 } },
      4: { name: 'Stone Barn', maxLevel: 3, buildTimeHours: 6.0, cost: { stone_blocks: 40, planks: 32, mortar: 20 } },
      5: { name: 'Ranch Compound', maxLevel: 3, buildTimeHours: 12.0, cost: { bricks: 110, planks: 96, mortar: 72 } },
    },
    description: 'Adjacent to Farmstead; houses Goats, Sheep & Chickens (Horses/Donkeys live in Stables).',
  }),

  // 17. ORCHARD
  orchard: createBuilding({
    id: 'orchard',
    name: 'Sapling Grove (9)',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 5,
    maxCount: 3,
    workersRequired: 1,
    workersFormulaKey: 'orchard',
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'adjacent_to_farm',
    slotsByTier: { 2: 9, 3: 25, 4: 49, 5: 81 },
    cost: { sticks: 8, straw: 4 },
    buildTimeHours: 1.0,
    levelEffect: 'Each level boosts daily Orchard fruit output by +10% (Lv1: 1.0x -> Lv5: 1.4x).',
    tierEffect: 'Expands tree slots: 9 -> 25 -> 49 -> 81.',
    tiers: {
      2: { name: 'Sapling Grove (9)', maxLevel: 5, buildTimeHours: 1.0, cost: { sticks: 8, straw: 4 } },
      3: { name: 'Fruit Orchard (25)', maxLevel: 5, buildTimeHours: 2.0, cost: { wood_logs: 14, clay: 8, straw: 10 } },
      4: { name: 'Grafted Orchard (49)', maxLevel: 5, buildTimeHours: 4.0, cost: { stone_blocks: 26, planks: 18, mortar: 14 } },
      5: { name: 'Royal Orchard (81)', maxLevel: 5, buildTimeHours: 8.0, cost: { bricks: 70, planks: 50, mortar: 40 } },
    },
    description: 'Inside Farmstead zone; plant any time for immediate daily fruit output (pauses outside temp/moisture range).',
  }),

  // 17B. GREENHOUSE (Iron Age T4–T5 climate-controlled crop attachment)
  greenhouse: createBuilding({
    id: 'greenhouse',
    name: 'Glasshouse (128)',
    age: 'iron',
    tier: 4,
    maxTier: 5,
    maxLevel: 5,
    maxCount: GREENHOUSE_BALANCE.maxCount,
    workersRequired: 1,
    workersFormulaKey: 'greenhouse',
    buildersRequired: 1,
    requiredTechs: ['iron_hoe'],
    placementRule: 'adjacent_to_farm',
    slotsByTier: { 4: 128, 5: 256 },
    cost: { glass: 16, planks: 36, mortar: 24, iron_ingot: 4 },
    buildTimeHours: 6.0,
    levelEffect: 'Each level boosts daily Greenhouse crop output by +10% (Lv1: 1.0x -> Lv5: 1.4x).',
    tierEffect: 'Expands glasshouse plot size: 128 -> 256 slots.',
    tiers: {
      4: { name: 'Glasshouse (128)', maxLevel: 5, buildTimeHours: 6.0, cost: { glass: 16, planks: 36, mortar: 24, iron_ingot: 4 } },
      5: { name: 'Steel Conservatory (256)', maxLevel: 5, buildTimeHours: 12.0, cost: { glass: 40, planks: 80, bricks: 64, mortar: 48, steel_ingot: 6 } },
    },
    description: 'Inside Farmstead zone; expands crop temperature tolerance by ±10°C and buffers moisture for year-round daily farming.',
  }),

  // 18. APIARY
  apiary: createBuilding({
    id: 'apiary',
    name: 'Straw Skep Apiary (1)',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 3,
    workersRequired: 1,
    workersFormulaKey: 'apiary',
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'adjacent_to_farm',
    beehivesByTier: { 2: 1, 3: 5, 4: 9, 5: 13 },
    cost: { sticks: 8, straw: 8, reeds: 4 },
    buildTimeHours: 1.25,
    levelEffect: 'Each level increases Apiary honeycomb yield bonus by +15% (Lv1: 1.0x -> Lv3: 1.30x).',
    tierEffect: 'Expands Beehive capacity: 1 -> 5 -> 9 -> 13 beehives.',
    tiers: {
      2: { name: 'Straw Skep Apiary (1)', maxLevel: 3, buildTimeHours: 1.25, cost: { sticks: 8, straw: 8, reeds: 4 } },
      3: { name: 'Timber Beehive Yard (5)', maxLevel: 3, buildTimeHours: 2.5, cost: { wood_logs: 16, planks: 10, straw: 12 } },
      4: { name: 'Stone Apiary Garden (9)', maxLevel: 3, buildTimeHours: 5.0, cost: { planks: 30, stone_blocks: 22, mortar: 14 } },
      5: { name: 'Royal Apiary Estate (13)', maxLevel: 3, buildTimeHours: 10.0, cost: { planks: 80, bricks: 64, mortar: 48 } },
    },
    description: 'Adjacent to Farmstead; populated by Queen Bees found by Hunters. Produces Honeycomb/day above 5°C.',
  }),

  // 19. STABLES (Standalone Mount Housing & All-Species Breeding Nursery)
  stables: createBuilding({
    id: 'stables',
    name: 'Paddock & Hitching Post',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 2,
    workersRequired: 1,
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'any_land',
    penCapacityTierBases: { 2: 6, 3: 16, 4: 36, 5: 72, 6: 120 },
    cost: { sticks: 14, straw: 12, small_stones: 6, flax: 4 },
    buildTimeHours: 2.5,
    levelEffect: 'Each level increases Horse/Donkey housing capacity and reduces Gestation & Growth duration by 10%.',
    tierEffect: 'Expands Horse/Donkey housing capacity and adds +1 Breeding Slot per Tier (1 -> 2 -> 3 -> 4).',
    tiers: {
      2: { name: 'Paddock & Hitching Post', maxLevel: 3, buildTimeHours: 2.5, cost: { sticks: 14, straw: 12, small_stones: 6, flax: 4 } },
      3: { name: 'Timber Stables', maxLevel: 3, buildTimeHours: 5.0, cost: { wood_logs: 28, planks: 18, straw: 24 } },
      4: { name: 'Stone Stables', maxLevel: 3, buildTimeHours: 10.0, cost: { stone_blocks: 54, planks: 44, mortar: 30 } },
      5: { name: 'Royal Breeding Stud', maxLevel: 3, buildTimeHours: 20.0, cost: { bricks: 160, planks: 130, mortar: 100 } },
    },
    description: 'Houses Horses & Donkeys and runs breeding nursery timers for any animal species with >= 2 adults.',
  }),

  // 20. GRANARY
  granary: createBuilding({
    id: 'granary',
    name: 'Root Cellar',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 2,
    workersRequired: 0,
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'any_land',
    preservedStorageBonusPerLevel: 600,
    preservedStorageTierBases: { 2: 600, 3: 5000, 4: 25000, 5: 80000, 6: 160000 },
    spoilageMultiplier: 0.55,
    cost: { sticks: 12, clay: 10, straw: 8, reeds: 4 },
    buildTimeHours: 2.0,
    levelEffect: 'Each level scales preserved food capacity smoothly toward next Tier base.',
    tierEffect: 'Expands preserved food capacity & cuts spoilage per tier (T2 -45% / T3 -55% / T4 -65% / T5 -75%).',
    tiers: {
      2: { name: 'Root Cellar', maxLevel: 3, buildTimeHours: 2.0, spoilageMultiplier: 0.55, cost: { sticks: 12, clay: 10, straw: 8, reeds: 4 } },
      3: { name: 'Timber Granary', maxLevel: 3, buildTimeHours: 4.0, spoilageMultiplier: 0.45, cost: { wood_logs: 24, planks: 16, clay: 14 } },
      4: { name: 'Stone Granary', maxLevel: 3, buildTimeHours: 8.0, spoilageMultiplier: 0.35, cost: { stone_blocks: 52, planks: 38, mortar: 28 } },
      5: { name: 'Vaulted Granary', maxLevel: 3, buildTimeHours: 16.0, spoilageMultiplier: 0.25, cost: { bricks: 150, planks: 110, mortar: 96 } },
    },
    description: 'Dedicated food-only storage cutting daily spoilage by tier (-45% to -75%) on fastest-spoiling food first.',
  }),

  // 21. MARKET
  market: createBuilding({
    id: 'market',
    name: 'Trading Post',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 1,
    workersRequired: 1,
    workersFormulaKey: 'market',
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'any_land',
    trainsUnits: ['caravan', 'wagon'],
    transportCapTierBases: { 2: 3, 3: 8, 4: 18, 5: 36, 6: 60 },
    cost: { sticks: 12, pelts: 6, straw: 8, flax: 4 },
    buildTimeHours: 2.5,
    levelEffect: 'Each level expands Caravan/Wagon cap toward next Tier base and reduces transport training time by 10%.',
    tierEffect: 'Expands Caravan/Wagon limit, speeds training, and unlocks Heavy Wagons (T4).',
    tiers: {
      2: { name: 'Trading Post', maxLevel: 3, buildTimeHours: 2.5, cost: { sticks: 12, pelts: 6, straw: 8, flax: 4 } },
      3: { name: 'Merchant Guild', maxLevel: 3, buildTimeHours: 5.0, cost: { wood_logs: 26, planks: 18, stone_blocks: 18, gravel: 14 } },
      4: { name: 'Trade Exchange', maxLevel: 3, buildTimeHours: 10.0, cost: { stone_blocks: 56, planks: 48, mortar: 36, glass: 6 } },
      5: { name: 'Grand Bazaar', maxLevel: 3, buildTimeHours: 20.0, cost: { bricks: 180, planks: 150, mortar: 120, glass: 18 } },
    },
    description: 'Trains Caravans & Heavy Wagons (subject to transport cap) and handles 1:1 Barter + Regional Caravan Trade.',
  }),

  // 22. EXPEDITION OUTPOST
  expedition_outpost: createBuilding({
    id: 'expedition_outpost',
    name: 'Explorer Camp',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 1,
    workersRequired: 1,
    buildersRequired: 1,
    requiredTechs: ['copper_age'],
    placementRule: 'any_land',
    trainsUnits: ['scout'],
    cost: { sticks: 12, pelts: 6, small_stones: 8, flax: 4 },
    buildTimeHours: 2.25,
    levelEffect: 'Each level reduces Scout training time by 10%.',
    tierEffect: 'Reduces Scout training time by 15% per tier.',
    tiers: {
      2: { name: 'Explorer Camp', maxLevel: 3, buildTimeHours: 2.25, cost: { sticks: 12, pelts: 6, small_stones: 8, flax: 4 } },
      3: { name: 'Ranger Outpost', maxLevel: 3, buildTimeHours: 4.5, cost: { wood_logs: 24, stone_blocks: 18, leather: 8 } },
      4: { name: 'Expedition HQ', maxLevel: 3, buildTimeHours: 9.0, cost: { stone_blocks: 52, planks: 40, mortar: 30 } },
      5: { name: 'Vanguard Command', maxLevel: 3, buildTimeHours: 18.0, cost: { bricks: 160, planks: 120, mortar: 96 } },
    },
    description: 'Trains mounted Scouts and dispatches Continent expeditions, Ruins, Obelisk, Colonization, Support & Convoys.',
  }),

  // 23. WORKSHOP
  workshop: createBuilding({
    id: 'workshop',
    name: 'Carpenter Bench',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 2,
    workersRequired: 1,
    buildersRequired: 1,
    requiredTechs: ['copper_saw'],
    placementRule: 'any_land',
    cost: { wood_logs: 10, stone_blocks: 6, clay: 4 },
    buildTimeHours: 2.25,
    researchesTechs: ['leather_working', 'leather_armor', 'saddle'],
    craftsRecipes: [
      'crush_bone_meal',
      'saw_planks',
      'craft_leather',
      'braid_rope_flax',
      'craft_cloth_wool',
      'fill_water_barrel',
    ],
    levelEffect: 'Each level reduces Plank, Leather, Rope, Cloth, Water Barrel & Bone Meal crafting duration by 10%.',
    tierEffect: 'Reduces material crafting duration and unlocks Tree Bark leather tanning at T3.',
    tiers: {
      2: { name: 'Carpenter Bench', maxLevel: 3, buildTimeHours: 2.25, cost: { wood_logs: 10, stone_blocks: 6, clay: 4 } },
      3: { name: 'Joiner Workshop', maxLevel: 3, buildTimeHours: 4.5, cost: { wood_logs: 24, planks: 16, stone_blocks: 16 } },
      4: { name: 'Master Guildhall', maxLevel: 3, buildTimeHours: 9.0, cost: { planks: 52, stone_blocks: 44, mortar: 32 } },
      5: { name: 'Engineering Works', maxLevel: 3, buildTimeHours: 18.0, cost: { planks: 150, bricks: 140, mortar: 110 } },
    },
    description: 'Crafts Planks, Leather, Rope & Bone Meal and researches Leatherworking/Armor/Saddles.',
  }),

  // 24. CITY WALL (Main-internal)
  wall: createBuilding({
    id: 'wall',
    name: 'Wood Palisade',
    age: 'copper',
    tier: 2,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 1,
    buildable: false,
    workersRequired: 0,
    buildersRequired: 1,
    placementRule: 'main_internal',
    requiredTechs: ['copper_age'],
    defenseTierBases: { 1: 10, 2: 15, 3: 45, 4: 70, 5: 85, 6: 95 },
    cost: { small_stones: 12, sticks: 10, clay: 8 },
    buildTimeHours: 3.5,
    levelEffect: 'Each level increases City Zone defense & building degradation reduction smoothly toward next Tier base.',
    tierEffect: 'Upgrades perimeter fortification from Palisade -> Stone -> Iron-Reinforced -> Steel Bastion.',
    tiers: {
      2: { name: 'Wood Palisade', maxLevel: 3, buildTimeHours: 3.5, cost: { small_stones: 12, sticks: 10, clay: 8 } },
      3: { name: 'Stone Wall', maxLevel: 3, buildTimeHours: 7.0, cost: { stone_blocks: 36, wood_logs: 24, clay: 18, gravel: 24 } },
      4: { name: 'Iron-Reinforced Wall', maxLevel: 3, buildTimeHours: 14.0, cost: { stone_blocks: 96, mortar: 64, planks: 48, gravel: 64, iron_ingot: 6 } },
      5: { name: 'Steel-Reinforced Bastion', maxLevel: 3, buildTimeHours: 28.0, cost: { bricks: 320, mortar: 240, planks: 120, gravel: 160, steel_ingot: 12 } },
    },
    description: 'Built inside Main; protects active City mask (5 -> 9 -> 13 -> 21 -> 49 Capital tiles) and reduces daily degradation.',
  }),

  // 25. ACADEMY (Bronze Age T3+)
  academy: createBuilding({
    id: 'academy',
    name: "Scholar's Archive",
    age: 'bronze',
    tier: 3,
    maxTier: 5,
    maxLevel: 1,
    maxCount: 1,
    workersRequired: 1,
    buildersRequired: 1,
    placementRule: 'any_land',
    cost: { wood_logs: 24, stone_blocks: 20, bricks: 12, planks: 12 },
    buildTimeHours: 6.0,
    levelEffect: 'Single-level structure (maxLevel: 1); evolves by Tier only.',
    tierEffect: 'Reduces Blueprint decryption duration (-15%/tier) and unlocks T5 Obelisk Codex decryption.',
    tiers: {
      3: { name: "Scholar's Archive", maxLevel: 1, buildTimeHours: 6.0, cost: { wood_logs: 24, stone_blocks: 20, bricks: 12, planks: 12 } },
      4: { name: 'Royal Academy', maxLevel: 1, buildTimeHours: 12.0, cost: { stone_blocks: 64, planks: 48, mortar: 40, glass: 12 } },
      5: { name: 'Grand Citadel Library', maxLevel: 1, buildTimeHours: 24.0, cost: { bricks: 220, planks: 160, mortar: 140, glass: 36 } },
    },
    description: 'Decrypts mystery Ancient Blueprints (T3+) and Obelisk Codices (T5) into hidden technologies.',
  }),

  // 26. WATCHTOWER
  watchtower: createBuilding({
    id: 'watchtower',
    name: 'Wood Watchtower',
    age: 'bronze',
    tier: 3,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 4,
    workersRequired: 9,
    workersByTier: { 3: 9, 4: 13, 5: 21 },
    buildersRequired: 1,
    requiredTechs: ['bronze_spear'],
    placementRule: 'any_land',
    aoeByTier: { 3: 9, 4: 13, 5: 21 },
    defenseTierBases: { 3: 50, 4: 75, 5: 90, 6: 95 },
    cost: { wood_logs: 14, stone_blocks: 12, planks: 8 },
    buildTimeHours: 3.5,
    levelEffect: 'Each level scales aura defense & degradation protection toward next Tier base.',
    tierEffect: 'Expands protection aura (9 -> 13 -> 21 tiles) and upgrades Wood -> Stone -> Steel.',
    tiers: {
      3: { name: 'Wood Watchtower (3×3)', maxLevel: 3, buildTimeHours: 3.5, cost: { wood_logs: 14, stone_blocks: 12, planks: 8 } },
      4: { name: 'Stone Watchtower (13-tile)', maxLevel: 3, buildTimeHours: 7.0, cost: { stone_blocks: 42, planks: 24, mortar: 20, iron_ingot: 2 } },
      5: { name: 'Steel Watchtower (21-tile)', maxLevel: 3, buildTimeHours: 14.0, cost: { bricks: 120, mortar: 90, steel_ingot: 4 } },
    },
    description: 'Projects a growing protection aura (T3: 9 -> T4: 13 -> T5: 21 tiles) anywhere in the Territory.',
  }),

  // 27. PORT
  port: createBuilding({
    id: 'port',
    name: 'Wooden Dock',
    age: 'bronze',
    tier: 3,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 2,
    workersRequired: 2,
    buildersRequired: 1,
    requiredTechs: ['bronze_saw'],
    placementRule: 'near_water',
    producesResource: 'fish',
    vesselCapTierBases: PORT_BALANCE.vesselCapByTier,
    fishPerBoatTierBases: PORT_BALANCE.fishPerBoatByTier,
    trainsUnits: ['fishing_boat', 'transport_ship', 'merchant_ship'],
    cost: { planks: 16, rope: 6, stone_blocks: 12, resin: 4, tar: 4 },
    buildTimeHours: 4.5,
    levelEffect: 'Each level raises Fish/day per idle Fishing Boat and total Port vessel cap (all ships).',
    tierEffect: 'Boosts vessel cap (6 -> 12 -> 20), Fish/day per idle Fishing Boat (10 -> 16 -> 24), and unlocks Merchant Ships (T4).',
    tiers: {
      3: { name: 'Wooden Dock', maxLevel: 3, buildTimeHours: 4.5, cost: { planks: 16, rope: 6, stone_blocks: 12, resin: 4, tar: 4 } },
      4: { name: 'Stone Harbor', maxLevel: 3, buildTimeHours: 9.0, cost: { planks: 44, stone_blocks: 48, mortar: 32, tar: 12 } },
      5: { name: 'Naval Shipyard', maxLevel: 3, buildTimeHours: 18.0, cost: { planks: 130, bricks: 140, mortar: 96, tar: 32, steel_ingot: 6 } },
    },
    description: 'Near water; idle Fishing Boats catch Fish/day (Port produces 0 without boats). Enforces total vessel housing cap.',
  }),

  // 28. WINDMILL
  windmill: createBuilding({
    id: 'windmill',
    name: 'Windmill',
    age: 'iron',
    tier: 4,
    maxTier: 5,
    maxLevel: 5,
    maxCount: 3,
    workersRequired: 1,
    workersFormulaKey: 'mill',
    buildersRequired: 1,
    requiredTechs: ['iron_saw', 'tech_windmill'],
    autoCraftSlotsPerLevel: 1,
    placementRule: 'any_land',
    cost: { planks: 24, stone_blocks: 18, bricks: 12, rope: 8, cloth: 8, iron_ingot: 4 },
    buildTimeHours: 8.0,
    levelEffect: 'Each level adds +1 automatic recipe slot (1 -> 5 slots).',
    tierEffect: 'Reduces automated crafting cycle duration by 15%.',
    tiers: {
      4: { name: 'Windmill', maxLevel: 5, buildTimeHours: 8.0, cost: { planks: 24, stone_blocks: 18, bricks: 12, rope: 8, cloth: 8, iron_ingot: 4 } },
      5: { name: 'Steel Windmill', maxLevel: 5, buildTimeHours: 16.0, cost: { planks: 72, bricks: 64, mortar: 48, rope: 16, cloth: 16, steel_ingot: 6 } },
    },
    description: 'Automated mill (1 recipe slot/level, up to 5 slots); speed scales 50%–150% with tile elevation.',
  }),

  // 29. WATERMILL
  watermill: createBuilding({
    id: 'watermill',
    name: 'Watermill',
    age: 'iron',
    tier: 4,
    maxTier: 5,
    maxLevel: 5,
    maxCount: 3,
    workersRequired: 1,
    workersFormulaKey: 'mill',
    buildersRequired: 1,
    requiredTechs: ['iron_saw', 'tech_watermill'],
    autoCraftSlotsPerLevel: 1,
    placementRule: 'near_water',
    cost: { planks: 28, stone_blocks: 20, bricks: 14, tar: 8, iron_ingot: 4 },
    buildTimeHours: 8.0,
    levelEffect: 'Each level adds +1 automatic recipe slot (1 -> 5 slots).',
    tierEffect: 'Reduces automated crafting cycle duration by 15%.',
    tiers: {
      4: { name: 'Watermill', maxLevel: 5, buildTimeHours: 8.0, cost: { planks: 28, stone_blocks: 20, bricks: 14, tar: 8, iron_ingot: 4 } },
      5: { name: 'Steel Watermill', maxLevel: 5, buildTimeHours: 16.0, cost: { planks: 80, bricks: 72, mortar: 56, tar: 20, steel_ingot: 6 } },
    },
    description: 'Near water; automated mill (1 recipe slot/level, up to 5 slots) running at steady 100% speed.',
  }),

  // 28. SIEGE YARD (Iron Age T4–T5)
  siege_workshop: createBuilding({
    id: 'siege_workshop',
    name: 'Iron Siege Yard',
    age: 'iron',
    tier: 4,
    maxTier: 5,
    maxLevel: 3,
    maxCount: 1,
    workersRequired: 2,
    buildersRequired: 1,
    requiredTechs: ['iron_saw'],
    placementRule: 'any_land',
    trainsUnits: ['ram', 'catapult', 'trebuchet'],
    cost: { planks: 32, stone_blocks: 28, iron_ingot: 12, rope: 12 },
    buildTimeHours: 6.0,
    levelEffect: 'Each level reduces siege engine build duration by 10%.',
    tierEffect: 'Reduces siege engine build duration by 15% and unlocks T5 Trebuchet (with Ruins Blueprint).',
    tiers: {
      4: { name: 'Iron Siege Yard', maxLevel: 3, buildTimeHours: 6.0, cost: { planks: 32, stone_blocks: 28, iron_ingot: 12, rope: 12 } },
      5: { name: 'Steel Siege Arsenal', maxLevel: 3, buildTimeHours: 12.0, cost: { planks: 80, bricks: 70, mortar: 48, steel_ingot: 18, rope: 24 } },
    },
    description: 'Military engineering yard building Battering Rams (default), Catapults (Ruins BP), and Trebuchets (T5 + Ruins BP).',
  }),
});

/** Ordered array of all defined building templates. */
export const BUILDING_LIST = Object.freeze(Object.values(BUILDINGS));
