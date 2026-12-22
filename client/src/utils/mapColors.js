import { BIOMES, ORES, ROCK_TYPES, getTileRemainingResources } from '@obelisk/shared';

/**
 * Pure color-mapping and metric-formatting helpers for Dev View data layers.
 */

const ROCK_COLOR_MAP = Object.fromEntries(ROCK_TYPES.map((r) => [r.id, r.color]));

/**
 * Converts a 6-digit hex color to an [r, g, b] tuple.
 *
 * @param {string} hex - Hex string like '#facc15'.
 * @returns {[number, number, number]} RGB tuple.
 */
function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/**
 * Linearly interpolates between two RGB colors.
 *
 * @param {[number, number, number]} c1 - Start RGB.
 * @param {[number, number, number]} c2 - End RGB.
 * @param {number} t - Weight in [0, 1].
 * @returns {string} CSS rgb() string.
 */
function lerpRgb(c1, c2, t) {
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(c1[0] + (c2[0] - c1[0]) * k);
  const g = Math.round(c1[1] + (c2[1] - c1[1]) * k);
  const b = Math.round(c1[2] + (c2[2] - c1[2]) * k);
  return `rgb(${r}, ${g}, ${b})`;
}

/**
 * Returns a Dev-view heatmap/category fill color for a continent or territory tile.
 * Supports optional contrast amplification (e.g. 10x) around a baseline so subtle
 * local territory gradients (0.41 vs 0.49) are clearly visible.
 *
 * @param {object} tile - Continent or territory tile object.
 * @param {string} layer - Active Dev layer (e.g., 'biome', 'rock', 'ore:iron', 'buildable').
 * @param {{ scale?: number, baseline?: { elevation?: number, temperature?: number, moisture?: number } }} [contrast]
 * @returns {string} CSS color string.
 */
export function getDevTileColor(tile, layer, contrast = {}) {
  const { scale = 1, baseline = null } = contrast;
  const amplify = (val, key) => {
    if (scale <= 1 || !baseline || typeof baseline[key] !== 'number') return val;
    return Math.max(0, Math.min(1, 0.5 + (val - baseline[key]) * scale));
  };

  if (layer === 'rem:wood') {
    if (tile.isWater) return '#1d4ed8';
    const rem = getTileRemainingResources(tile, tile.tileDetail);
    if (rem.woodMax <= 0) return '#0f172a';
    return lerpRgb([127, 29, 29], [22, 163, 74], rem.woodLeft / rem.woodMax);
  }

  if (layer === 'rem:stone') {
    if (tile.isWater || !tile.buildable) return '#0f172a';
    const rem = getTileRemainingResources(tile, tile.tileDetail);
    return lerpRgb([127, 29, 29], [148, 163, 184], rem.stoneMax > 0 ? rem.stoneLeft / rem.stoneMax : 0);
  }

  if (layer === 'rem:clay') {
    if (tile.isWater || !tile.buildable) return '#0f172a';
    const rem = getTileRemainingResources(tile, tile.tileDetail);
    return lerpRgb([127, 29, 29], [217, 119, 6], rem.clayMax > 0 ? rem.clayLeft / rem.clayMax : 0);
  }

  if (layer === 'rem:ores') {
    const rem = getTileRemainingResources(tile, tile.tileDetail);
    if (rem.totalOreMax <= 0) return '#0f172a';
    return lerpRgb([127, 29, 29], [251, 191, 36], rem.totalOreLeft / rem.totalOreMax);
  }

  if (layer === 'forest') {
    if (tile.isWater) return '#1d4ed8';
    const density = tile.forestDensity ?? 0;
    return lerpRgb([226, 232, 240], [20, 83, 45], density);
  }

  if (layer.startsWith('ore:')) {
    const oreId = layer.slice(4);
    const val = tile.ores?.[oreId] ?? 0;
    const rem = tile.tileDetail?.oreLeft ? getTileRemainingResources(tile, tile.tileDetail) : null;
    const ratio = rem && (rem.oreMax[oreId] ?? 0) > 0 ? rem.oreLeft[oreId] / rem.oreMax[oreId] : 1;
    const oreColor = hexToRgb(ORES[oreId]?.color ?? '#f59e0b');
    return lerpRgb([15, 23, 42], oreColor, val * ratio);
  }

  if (layer === 'elevation') {
    // Grayscale: higher elevation = darker, lower elevation = lighter.
    const e = scale > 1 && baseline ? amplify(tile.elevation, 'elevation') : tile.elevation;
    return lerpRgb([241, 245, 249], [15, 23, 42], e);
  }

  if (layer === 'temperature') {
    const t = amplify(tile.temperature, 'temperature');
    if (t < 0.5) {
      return lerpRgb([59, 130, 246], [250, 204, 21], t * 2);
    }
    return lerpRgb([250, 204, 21], [220, 38, 38], (t - 0.5) * 2);
  }

  if (layer === 'moisture') {
    const m = amplify(tile.moisture, 'moisture');
    return lerpRgb([217, 179, 130], [14, 116, 144], m);
  }

  if (layer === 'rock') {
    return ROCK_COLOR_MAP[tile.rockType] ?? '#64748b';
  }

  if (layer === 'deepRock') {
    return ROCK_COLOR_MAP[tile.deepRockType ?? tile.rockType] ?? '#475569';
  }

  if (tile.isWater) {
    return tile.waterType === 'lake' ? '#1d4ed8' : '#38bdf8';
  }
  return BIOMES[tile.biome]?.color ?? '#475569';
}

/**
 * Formats a compact numeric value for zoomed-in Dev View tile overlays.
 *
 * @param {object} tile - Tile data.
 * @param {string} layer - Active Dev layer.
 * @returns {string} Short display label.
 */
export function formatDevTileValue(tile, layer) {
  if (layer === 'buildable') return tile.buildable ? 'YES' : 'NO';
  if (layer === 'rem:wood') return String(getTileRemainingResources(tile, tile.tileDetail).woodLeft);
  if (layer === 'rem:stone') return String(getTileRemainingResources(tile, tile.tileDetail).stoneLeft);
  if (layer === 'rem:clay') return String(getTileRemainingResources(tile, tile.tileDetail).clayLeft);
  if (layer === 'rem:ores') return String(getTileRemainingResources(tile, tile.tileDetail).totalOreLeft);
  if (layer === 'forest') return (tile.forestDensity ?? 0).toFixed(2);
  if (layer.startsWith('ore:')) {
    const oreId = layer.slice(4);
    return (tile.ores?.[oreId] ?? 0).toFixed(2);
  }
  if (layer === 'elevation') return tile.elevation.toFixed(2);
  if (layer === 'temperature') return tile.temperature.toFixed(2);
  if (layer === 'moisture') return tile.moisture.toFixed(2);
  if (layer === 'rock') return (tile.rockType ?? '').slice(0, 3).toUpperCase();
  if (layer === 'deepRock') return (tile.deepRockType ?? tile.rockType ?? '').slice(0, 3).toUpperCase();
  if (tile.isWater) return 'WTR';
  return (tile.biome ?? '').slice(0, 3).toUpperCase();
}

/**
 * Distinct Territory canvas fill colors and short monospace badges per building template.
 */
export const BUILDING_COLORS = Object.freeze({
  main: { fill: '#f59e0b', badge: 'M' },
  firepit: { fill: '#ea580c', badge: 'FP' },
  house: { fill: '#10b981', badge: 'H' },
  warehouse: { fill: '#a16207', badge: 'W' },
  cistern: { fill: '#0284c7', badge: 'CS' },
  kiln: { fill: '#d97706', badge: 'K' },
  foundry: { fill: '#b91c1c', badge: 'FD' },
  smithy: { fill: '#f43f5e', badge: 'SM' },
  timber_camp: { fill: '#15803d', badge: 'TC' },
  mine: { fill: '#64748b', badge: 'MN' },
  quarry: { fill: '#94a3b8', badge: 'Q' },
  clay_pit: { fill: '#b45309', badge: 'CP' },
  well: { fill: '#0ea5e9', badge: 'WL' },
  farm: { fill: '#84cc16', badge: 'FM' },
  crop_field: { fill: '#65a30d', badge: 'CF' },
  greenhouse: { fill: '#10b981', badge: 'GH' },
  animal_pen: { fill: '#ca8a04', badge: 'AP' },
  stables: { fill: '#92400e', badge: 'ST' },
  orchard: { fill: '#22c55e', badge: 'OR' },
  apiary: { fill: '#facc15', badge: 'AY' },
  granary: { fill: '#eab308', badge: 'GR' },
  market: { fill: '#8b5cf6', badge: 'MK' },
  expedition_outpost: { fill: '#06b6d4', badge: 'EX' },
  workshop: { fill: '#c2410c', badge: 'WS' },
  academy: { fill: '#6366f1', badge: 'AC' },
  watchtower: { fill: '#eab308', badge: 'WT' },
  port: { fill: '#0284c7', badge: 'PT' },
  barracks: { fill: '#be123c', badge: 'BK' },
  windmill: { fill: '#38bdf8', badge: 'WM' },
  watermill: { fill: '#0369a1', badge: 'WTM' },
  siege_workshop: { fill: '#9f1239', badge: 'SGY' },
});
