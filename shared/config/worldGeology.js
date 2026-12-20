/**
 * Geological rock types, elevation bands, and biome classification rules
 * shared across continent/territory generators and the Stage 2 visualizer.
 */

/** Elevation thresholds normalized to [0, 1]. */
export const ELEVATION_BANDS = {
  SEA_LEVEL: 0.38,
  MOUNTAIN_LEVEL: 0.78,
};

/** Surface-layer ores (visible before Iron Pickaxe; extractable at Mine T2–T3+). */
export const TOP_ORES = Object.freeze(['copper', 'tin', 'iron', 'flux', 'salt']);

/** Deep-layer ores (visible with Iron Pickaxe+; extractable at Mine T4–T5). */
export const DEEP_ORES = Object.freeze(['coal', 'nickel', 'silver', 'gold', 'gems']);

/**
 * Ore definitions with rarity tiers controlling vein hotspot size and depth layer.
 * More rare = smaller radius; less rare = larger radius.
 */
export const ORES = {
  flux: { id: 'flux', name: 'Flux', layer: 'top', rarity: 'common', veinRadiusScale: 0.22, color: '#e2e8f0' },
  coal: { id: 'coal', name: 'Coal', layer: 'deep', rarity: 'common', veinRadiusScale: 0.22, color: '#334155' },
  copper: { id: 'copper', name: 'Copper', layer: 'top', rarity: 'common', veinRadiusScale: 0.2, color: '#ea580c' },
  iron: { id: 'iron', name: 'Iron', layer: 'top', rarity: 'common', veinRadiusScale: 0.19, color: '#b91c1c' },
  tin: { id: 'tin', name: 'Tin', layer: 'top', rarity: 'uncommon', veinRadiusScale: 0.13, color: '#94a3b8' },
  nickel: { id: 'nickel', name: 'Nickel', layer: 'deep', rarity: 'uncommon', veinRadiusScale: 0.13, color: '#14b8a6' },
  silver: { id: 'silver', name: 'Silver', layer: 'deep', rarity: 'rare', veinRadiusScale: 0.085, color: '#cbd5e1' },
  gold: { id: 'gold', name: 'Gold', layer: 'deep', rarity: 'rare', veinRadiusScale: 0.08, color: '#facc15' },
  gems: { id: 'gems', name: 'Gems', layer: 'deep', rarity: 'very_rare', veinRadiusScale: 0.055, color: '#a855f7' },
  salt: { id: 'salt', name: 'Rock Salt', layer: 'top', rarity: 'common', veinRadiusScale: 0.21, color: '#f8fafc' },
};

/**
 * TFC-inspired rock types used independently for both Top (`rockType`) and Deep (`deepRockType`)
 * Voronoi provinces (`7 × 7 = 49` geological pairings). Every rock hosts 2 Top ores and 2 Deep ores
 * so all 5 Top ores are reachable before Iron Age and all 5 Deep ores require Iron Pickaxe+ / Mine T4+.
 */
export const ROCK_TYPES = [
  {
    id: 'limestone',
    name: 'Limestone',
    topOres: ['flux', 'salt'],
    deepOres: ['coal', 'silver'],
    ores: ['flux', 'salt', 'coal', 'silver'],
    color: '#d6d3c9',
  },
  {
    id: 'shale',
    name: 'Shale',
    topOres: ['iron', 'salt'],
    deepOres: ['coal', 'nickel'],
    ores: ['iron', 'salt', 'coal', 'nickel'],
    color: '#6b7280',
  },
  {
    id: 'granite',
    name: 'Granite',
    topOres: ['tin', 'copper'],
    deepOres: ['gold', 'silver'],
    ores: ['tin', 'copper', 'gold', 'silver'],
    color: '#c08484',
  },
  {
    id: 'gabbro',
    name: 'Gabbro',
    topOres: ['copper', 'iron'],
    deepOres: ['nickel', 'gems'],
    ores: ['copper', 'iron', 'nickel', 'gems'],
    color: '#4b5563',
  },
  {
    id: 'basalt',
    name: 'Basalt',
    topOres: ['copper', 'flux'],
    deepOres: ['nickel', 'gold'],
    ores: ['copper', 'flux', 'nickel', 'gold'],
    color: '#374151',
  },
  {
    id: 'slate',
    name: 'Slate',
    topOres: ['tin', 'iron'],
    deepOres: ['silver', 'gold'],
    ores: ['tin', 'iron', 'silver', 'gold'],
    color: '#64748b',
  },
  {
    id: 'marble',
    name: 'Marble',
    topOres: ['flux', 'tin'],
    deepOres: ['coal', 'gems'],
    ores: ['flux', 'tin', 'coal', 'gems'],
    color: '#f1f5f9',
  },
];

/** Biome metadata (display name + hex color for Canvas rendering). */
export const BIOMES = {
  ocean: { id: 'ocean', name: 'Ocean', color: '#1d4ed8' },
  mountain: { id: 'mountain', name: 'Mountain', color: '#78716c' },
  tundra: { id: 'tundra', name: 'Tundra', color: '#cbd5e1' },
  taiga: { id: 'taiga', name: 'Taiga', color: '#115e59' },
  temperate_forest: { id: 'temperate_forest', name: 'Temperate Forest', color: '#15803d' },
  grassland: { id: 'grassland', name: 'Grassland', color: '#65a30d' },
  desert: { id: 'desert', name: 'Desert', color: '#eab308' },
  savanna: { id: 'savanna', name: 'Savanna', color: '#ca8a04' },
  tropical_forest: { id: 'tropical_forest', name: 'Tropical Forest', color: '#166534' },
};

/**
 * Classifies a tile's biome from elevation, temperature, and moisture in [0, 1].
 *
 * @param {number} elevation - Normalized elevation [0, 1].
 * @param {number} temperature - Normalized temperature [0, 1].
 * @param {number} moisture - Normalized moisture [0, 1].
 * @returns {string} Biome ID matching a key in BIOMES.
 */
export function classifyBiome(elevation, temperature, moisture) {
  if (elevation < ELEVATION_BANDS.SEA_LEVEL) {
    return 'ocean';
  }
  if (elevation >= ELEVATION_BANDS.MOUNTAIN_LEVEL) {
    return 'mountain';
  }

  // Cold climates (north / high altitude)
  if (temperature < 0.3) {
    return moisture < 0.4 ? 'tundra' : 'taiga';
  }

  // Hot climates (south / low altitude)
  if (temperature > 0.65) {
    if (moisture < 0.32) return 'desert';
    if (moisture < 0.6) return 'savanna';
    return 'tropical_forest';
  }

  // Temperate band
  if (moisture < 0.32) return 'desert';
  if (moisture < 0.56) return 'grassland';
  return 'temperate_forest';
}
