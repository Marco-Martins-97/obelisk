/**
 * Stage 8 agriculture, biome-specific crops, orchard trees, livestock husbandry, and ore prospecting templates.
 *
 * Uses valid land biomes from `worldGeology.js`:
 * `tundra`, `taiga`, `temperate_forest`, `grassland`, `desert`, `savanna`, `tropical_forest`.
 */

/**
 * Normalizes an annual crop template for Crop Fields (64 / 100 / 144 / 256 slots).
 *
 * @param {object} config - Crop parameters.
 * @returns {Readonly<object>} Immutable crop template.
 */
export function createCrop(config) {
  if (!config?.id || !config?.name || !config?.seedItemId || !config?.harvestItemId) {
    throw new Error('Crop template requires id, name, seedItemId, and harvestItemId.');
  }

  return Object.freeze({
    id: config.id,
    name: config.name,
    seedItemId: config.seedItemId,
    harvestItemId: config.harvestItemId,
    secondaryHarvestItemId: config.secondaryHarvestItemId ?? null,
    secondaryYieldRatio: config.secondaryYieldRatio ?? 0,
    biomes: Object.freeze([...(config.biomes ?? ['grassland'])]),
    nutrientType: config.nutrientType ?? 'N',
    nutrientCost: config.nutrientCost ?? 30,
    dailyYieldPerPlant: config.dailyYieldPerPlant ?? 1,
    minTempC: config.minTempC ?? 4,
    maxTempC: config.maxTempC ?? 32,
    minMoisture: config.minMoisture ?? 0.2,
    maxMoisture: config.maxMoisture ?? 0.9,
    yieldMin: config.yieldMin ?? 3,
    yieldMax: config.yieldMax ?? 10,
    slotsPerField: config.slotsPerField ?? 64,
    description: config.description ?? '',
  });
}

/**
 * Normalizes a perennial tree template for Orchards (9 / 16 / 25 / 36 tree slots).
 *
 * @param {object} config - Orchard tree configuration.
 * @returns {Readonly<object>} Immutable orchard tree template.
 */
export function createOrchardTree(config) {
  if (!config?.id || !config?.name || !config?.outputItemId) {
    throw new Error('Orchard tree template requires id, name, and outputItemId.');
  }

  return Object.freeze({
    id: config.id,
    name: config.name,
    saplingItemId: config.saplingItemId ?? 'sapling',
    outputItemId: config.outputItemId,
    biomes: Object.freeze([...(config.biomes ?? ['temperate_forest', 'grassland'])]),
    dailyYieldPerTree: config.dailyYieldPerTree ?? 1,
    minTempC: config.minTempC ?? -5,
    maxTempC: config.maxTempC ?? 35,
    minMoisture: config.minMoisture ?? 0.25,
    maxMoisture: config.maxMoisture ?? 0.9,
    slotsPerOrchard: config.slotsPerOrchard ?? 9,
    description: config.description ?? '',
  });
}

/**
 * Normalizes a domesticated livestock species captured by Hunters and housed in Animal Pens / Stables.
 *
 * @param {object} config - Livestock parameters.
 * @returns {Readonly<object>} Immutable livestock template.
 */
export function createLivestock(config) {
  if (!config?.id || !config?.name) {
    throw new Error('Livestock template requires id and name.');
  }

  return Object.freeze({
    id: config.id,
    name: config.name,
    housingBuilding: config.housingBuilding ?? 'animal_pen',
    dailyOutputId: config.dailyOutputId ?? null,
    dailyOutputQty: config.dailyOutputQty ?? 0,
    dailyManure: config.dailyManure ?? 1,
    feedItemId: config.feedItemId ?? 'grain',
    dailyFeedQty: config.dailyFeedQty ?? 1,
    dailyWaterJars: config.dailyWaterJars ?? 1,
    captureWeight: config.captureWeight ?? 20,
    slaughterYield: Object.freeze({ ...(config.slaughterYield ?? { meat: 2, bones: 1 }) }),
    description: config.description ?? '',
  });
}

/** 10 Stage 8 biome-matched crops across N (Nitrogen), P (Phosphorus), and K (Potassium). */
export const CROPS = Object.freeze({
  rye: createCrop({
    id: 'rye',
    name: 'Rye (Cold Grain)',
    seedItemId: 'rye',
    harvestItemId: 'rye',
    secondaryHarvestItemId: 'straw',
    secondaryYieldRatio: 0.6,
    biomes: ['tundra', 'taiga'],
    nutrientType: 'N',
    nutrientCost: 30,
    growthDays: 80,
    harvestWindowDays: 35,
    minTempC: -2,
    maxTempC: 22,
    minMoisture: 0.3,
    maxMoisture: 0.8,
    yieldMin: 3,
    yieldMax: 9,
    description: 'Cold-climate grain (N); yields Rye & Straw.',
  }),
  grain: createCrop({
    id: 'grain',
    name: 'Wheat (Temperate)',
    seedItemId: 'grain',
    harvestItemId: 'grain',
    secondaryHarvestItemId: 'straw',
    secondaryYieldRatio: 0.6,
    biomes: ['grassland', 'temperate_forest'],
    nutrientType: 'N',
    nutrientCost: 30,
    growthDays: 85,
    harvestWindowDays: 35,
    minTempC: 4,
    maxTempC: 30,
    minMoisture: 0.35,
    maxMoisture: 0.8,
    yieldMin: 3,
    yieldMax: 10,
    description: 'Temperate grain (N); harvests Wheat and Straw stalks.',
  }),
  rice: createCrop({
    id: 'rice',
    name: 'Rice (Wetland Grain)',
    seedItemId: 'rice',
    harvestItemId: 'rice',
    secondaryHarvestItemId: 'straw',
    secondaryYieldRatio: 0.6,
    biomes: ['tropical_forest'],
    nutrientType: 'N',
    nutrientCost: 35,
    growthDays: 100,
    harvestWindowDays: 35,
    minTempC: 14,
    maxTempC: 38,
    minMoisture: 0.65,
    maxMoisture: 1.0,
    yieldMin: 4,
    yieldMax: 11,
    description: 'High-yield wetland grain (N); thrives on humid/riverbank tiles.',
  }),
  millet: createCrop({
    id: 'millet',
    name: 'Millet (Arid Grain)',
    seedItemId: 'millet',
    harvestItemId: 'millet',
    secondaryHarvestItemId: 'straw',
    secondaryYieldRatio: 0.5,
    biomes: ['savanna', 'desert'],
    nutrientType: 'P',
    nutrientCost: 25,
    growthDays: 60,
    harvestWindowDays: 35,
    minTempC: 15,
    maxTempC: 42,
    minMoisture: 0.12,
    maxMoisture: 0.55,
    yieldMin: 3,
    yieldMax: 8,
    description: 'Heat & drought-tolerant grain (P); yields Millet & Straw.',
  }),
  cabbage: createCrop({
    id: 'cabbage',
    name: 'Cabbage',
    seedItemId: 'cabbage',
    harvestItemId: 'cabbage',
    biomes: ['temperate_forest', 'grassland'],
    nutrientType: 'N',
    nutrientCost: 25,
    growthDays: 70,
    harvestWindowDays: 30,
    minTempC: 2,
    maxTempC: 25,
    minMoisture: 0.45,
    maxMoisture: 0.9,
    yieldMin: 3,
    yieldMax: 8,
    description: 'Cool-temperate leafy vegetable (N); cooks into Cabbage Soup.',
  }),
  vegetables: createCrop({
    id: 'vegetables',
    name: 'Root Vegetables',
    seedItemId: 'roots',
    harvestItemId: 'vegetables',
    biomes: ['taiga', 'temperate_forest', 'grassland'],
    nutrientType: 'P',
    nutrientCost: 25,
    growthDays: 55,
    harvestWindowDays: 30,
    minTempC: 0,
    maxTempC: 26,
    minMoisture: 0.3,
    maxMoisture: 0.85,
    yieldMin: 3,
    yieldMax: 8,
    description: 'Hardy cold-tolerant root vegetables propagated from Wild Roots (P).',
  }),
  turnip: createCrop({
    id: 'turnip',
    name: 'Frost Turnip',
    seedItemId: 'turnip',
    harvestItemId: 'turnip',
    biomes: ['tundra', 'taiga'],
    nutrientType: 'P',
    nutrientCost: 20,
    growthDays: 45,
    harvestWindowDays: 30,
    minTempC: -4,
    maxTempC: 20,
    minMoisture: 0.25,
    maxMoisture: 0.8,
    yieldMin: 3,
    yieldMax: 7,
    description: 'Fast winter-edge frost root (P).',
  }),
  flax: createCrop({
    id: 'flax',
    name: 'Flax / Hemp',
    seedItemId: 'flax',
    harvestItemId: 'flax',
    biomes: ['grassland', 'temperate_forest'],
    nutrientType: 'K',
    nutrientCost: 25,
    growthDays: 65,
    harvestWindowDays: 30,
    minTempC: 5,
    maxTempC: 28,
    minMoisture: 0.4,
    maxMoisture: 0.85,
    yieldMin: 3,
    yieldMax: 10,
    description: 'Fibrous crop (K) yielding Flax Fibers for Rope and Barracks.',
  }),
  chickpeas: createCrop({
    id: 'chickpeas',
    name: 'Chickpeas',
    seedItemId: 'chickpeas',
    harvestItemId: 'chickpeas',
    biomes: ['savanna', 'desert'],
    nutrientType: 'K',
    nutrientCost: 20,
    growthDays: 70,
    harvestWindowDays: 35,
    minTempC: 12,
    maxTempC: 38,
    minMoisture: 0.15,
    maxMoisture: 0.55,
    yieldMin: 3,
    yieldMax: 8,
    description: 'Arid protein legume (K); roasts into ultra-dry travel rations.',
  }),
  melon: createCrop({
    id: 'melon',
    name: 'Sweet Melon',
    seedItemId: 'melon',
    harvestItemId: 'melon',
    biomes: ['tropical_forest', 'savanna'],
    nutrientType: 'K',
    nutrientCost: 30,
    growthDays: 75,
    harvestWindowDays: 25,
    minTempC: 14,
    maxTempC: 38,
    minMoisture: 0.4,
    maxMoisture: 0.9,
    yieldMin: 2,
    yieldMax: 6,
    description: 'Hydrating warm-climate fruit (K; 3 food value).',
  }),
  cotton: createCrop({
    id: 'cotton',
    name: 'Cotton',
    seedItemId: 'cotton',
    harvestItemId: 'cotton',
    biomes: ['savanna', 'tropical_forest', 'grassland', 'desert'],
    nutrientType: 'K',
    nutrientCost: 25,
    minTempC: 10,
    maxTempC: 38,
    minMoisture: 0.25,
    maxMoisture: 0.85,
    yieldMin: 3,
    yieldMax: 10,
    description: 'Warm-climate fiber crop (K); 10 Cotton weaves into 1 Cloth at the Workshop.',
  }),
});

/** 5 Stage 8 climate-matched Orchard tree templates. */
export const ORCHARD_TREES = Object.freeze({
  pear_tree: createOrchardTree({
    id: 'pear_tree',
    name: 'Frost Pear Tree',
    saplingItemId: 'pear_sapling',
    outputItemId: 'pears',
    biomes: ['taiga', 'temperate_forest'],
    matureDays: 336,
    harvestSeasons: ['autumn'],
    minTempC: -10,
    maxTempC: 28,
    minMoisture: 0.3,
    maxMoisture: 0.85,
    yieldPerTree: 24,
    description: 'Cold-hardy Pear orchard maturing in 1 year (Autumn harvest).',
  }),
  apple_tree: createOrchardTree({
    id: 'apple_tree',
    name: 'Apple Tree',
    saplingItemId: 'sapling',
    outputItemId: 'apples',
    biomes: ['grassland', 'temperate_forest'],
    matureDays: 336,
    harvestSeasons: ['summer', 'autumn'],
    minTempC: -5,
    maxTempC: 34,
    minMoisture: 0.35,
    maxMoisture: 0.85,
    yieldPerTree: 24,
    description: 'Temperate Apple orchard bearing fruit each Summer and Autumn.',
  }),
  olive_tree: createOrchardTree({
    id: 'olive_tree',
    name: 'Olive Tree',
    saplingItemId: 'olive_sapling',
    outputItemId: 'olives',
    biomes: ['savanna', 'grassland'],
    matureDays: 336,
    harvestSeasons: ['autumn'],
    minTempC: 0,
    maxTempC: 38,
    minMoisture: 0.2,
    maxMoisture: 0.6,
    yieldPerTree: 24,
    description: 'Mediterranean Olive orchard harvested in Autumn for Olive Oil.',
  }),
  citrus_tree: createOrchardTree({
    id: 'citrus_tree',
    name: 'Citrus / Orange Tree',
    saplingItemId: 'citrus_sapling',
    outputItemId: 'oranges',
    biomes: ['tropical_forest'],
    matureDays: 336,
    harvestSeasons: ['autumn', 'winter'],
    minTempC: 2,
    maxTempC: 40,
    minMoisture: 0.45,
    maxMoisture: 0.95,
    yieldPerTree: 24,
    description: 'Warm-climate Citrus orchard yielding Oranges in Autumn & Winter.',
  }),
  date_palm: createOrchardTree({
    id: 'date_palm',
    name: 'Date Palm',
    saplingItemId: 'date_sapling',
    outputItemId: 'dates',
    biomes: ['desert', 'savanna'],
    matureDays: 336,
    harvestSeasons: ['summer', 'autumn'],
    minTempC: 8,
    maxTempC: 42,
    minMoisture: 0.1,
    maxMoisture: 0.55,
    yieldPerTree: 27,
    description: 'Arid oasis Date Palm yielding high-energy Dates (3 food).',
  }),
});

/** Registered livestock species capturable by Hunters & bred in Stables. */
export const LIVESTOCK = Object.freeze({
  horse: createLivestock({
    id: 'horse',
    name: 'Horse',
    housingBuilding: 'stables',
    dailyOutputId: null,
    dailyOutputQty: 0,
    captureWeight: 18,
    slaughterYield: { meat: 4, bones: 3, pelts: 2 },
    description: 'Housed in Stables; mounts Scouts, Cavalry & Knights; produces 1 Manure/day.',
  }),
  donkey: createLivestock({
    id: 'donkey',
    name: 'Donkey',
    housingBuilding: 'stables',
    dailyOutputId: null,
    dailyOutputQty: 0,
    captureWeight: 18,
    slaughterYield: { meat: 4, bones: 3, pelts: 2 },
    description: 'Housed in Stables; equips Caravans & Heavy Wagons; produces 1 Manure/day.',
  }),
  goat: createLivestock({
    id: 'goat',
    name: 'Goat',
    housingBuilding: 'animal_pen',
    dailyOutputId: 'milk',
    dailyOutputQty: 3,
    captureWeight: 22,
    slaughterYield: { meat: 3, bones: 2, pelts: 1 },
    description: 'Housed in Animal Pen; produces 3 Milk and 1 Manure per fed day.',
  }),
  sheep: createLivestock({
    id: 'sheep',
    name: 'Sheep',
    housingBuilding: 'animal_pen',
    dailyOutputId: 'wool',
    dailyOutputQty: 1,
    captureWeight: 20,
    slaughterYield: { meat: 3, bones: 2, pelts: 1 },
    description: 'Housed in Animal Pen; produces 1 Wool and 1 Manure per fed day.',
  }),
  chicken: createLivestock({
    id: 'chicken',
    name: 'Chicken',
    housingBuilding: 'animal_pen',
    dailyOutputId: 'eggs',
    dailyOutputQty: 3,
    captureWeight: 22,
    slaughterYield: { meat: 1, bones: 1 },
    description: 'Housed in Animal Pen; produces 3 Eggs and 1 Manure per fed day.',
  }),
});

/** Ordered qualitative sample labels used in Prospector reports. */
export const ORE_SAMPLE_TIERS = Object.freeze([
  Object.freeze({ minDensity: 0.8, label: 'Very Large Sample' }),
  Object.freeze({ minDensity: 0.6, label: 'Large Sample' }),
  Object.freeze({ minDensity: 0.35, label: 'Medium Sample' }),
  Object.freeze({ minDensity: 0.15, label: 'Small Sample' }),
  Object.freeze({ minDensity: 0.05, label: 'Tiny Sample' }),
  Object.freeze({ minDensity: 0, label: 'Nothing Found' }),
]);

/**
 * Maps a raw normalized ore layer value `[0, 1]` to a TFC-style prospecting sample tier.
 *
 * @param {number} density - Tile ore layer density in [0, 1].
 * @returns {'Nothing Found' | 'Tiny Sample' | 'Small Sample' | 'Medium Sample' | 'Large Sample' | 'Very Large Sample'}
 */
export function classifyOreDensitySample(density) {
  const val = Math.max(0, Math.min(1, Number(density) || 0));
  for (const tier of ORE_SAMPLE_TIERS) {
    if (val >= tier.minDensity) {
      return tier.label;
    }
  }
  return 'Nothing Found';
}
