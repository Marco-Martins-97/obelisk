/**
 * Pure deterministic radial tile-mask helpers shared across City Zones, Watchtowers,
 * and Extraction AoE buildings (1 -> 5 -> 9 -> 13 -> 21 -> 49 tiles).
 *
 * Isomorphic & environment-agnostic: never uses Node/DOM APIs or Math.random().
 */

import {
  CITY_ZONE_TILES,
  EXTRACTION_AOE_TILES,
  WATCHTOWER_AOE_TILES,
} from '../config/gameBalance.js';
import { DEFAULT_TERRITORY_SIZE } from '../config/worldConstants.js';

const MASK_OFFSET_CACHE = new Map();

/**
 * Evaluates whether relative offset `(dx, dy)` belongs to a symmetric radial mask
 * of size `1`, `5` (`+`), `9` (`3x3`), `13` (diamond), `21` (`5x5` minus corners), or `49` (`7x7`).
 *
 * @param {number} dx - Horizontal offset from center tile.
 * @param {number} dy - Vertical offset from center tile.
 * @param {number} tileCount - Target mask tile count (`1 | 5 | 9 | 13 | 21 | 49`).
 * @returns {boolean} True when `(dx, dy)` lies inside the mask.
 */
export function isOffsetInTileMask(dx, dy, tileCount) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const count = Number(tileCount) || 0;
  if (count <= 0) return false;
  if (count === 1) return ax === 0 && ay === 0;
  if (count === 5) return ax + ay <= 1;
  if (count === 9) return Math.max(ax, ay) <= 1;
  if (count === 13) return ax + ay <= 2;
  if (count === 21) return Math.max(ax, ay) <= 2 && !(ax === 2 && ay === 2);
  if (count >= 49) return Math.max(ax, ay) <= 3;

  // Fallback for custom sizes: diamond approximation
  const radius = Math.ceil((Math.sqrt(count) - 1) / 2);
  return Math.max(ax, ay) <= radius;
}

/**
 * Returns the cached list of `{ dx, dy }` relative offsets belonging to a tile mask.
 * Center `(0, 0)` always appears first, followed by inner rings outward.
 *
 * @param {number} tileCount - Target mask tile count (`1 | 5 | 9 | 13 | 21 | 49`).
 * @returns {ReadonlyArray<{ dx: number, dy: number }>} Immutable offset list.
 */
export function getTileMaskOffsets(tileCount) {
  const count = Number(tileCount) || 0;
  if (count <= 0) return Object.freeze([]);
  if (MASK_OFFSET_CACHE.has(count)) {
    return MASK_OFFSET_CACHE.get(count);
  }

  const maxR = count >= 49 ? 3 : count >= 13 ? 2 : count >= 5 ? 1 : 0;
  const offsets = [];
  for (let dy = -maxR; dy <= maxR; dy += 1) {
    for (let dx = -maxR; dx <= maxR; dx += 1) {
      if (isOffsetInTileMask(dx, dy, count)) {
        offsets.push(Object.freeze({ dx, dy }));
      }
    }
  }
  offsets.sort(
    (a, b) =>
      Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy) ||
      a.dy - b.dy ||
      a.dx - b.dx,
  );
  const frozen = Object.freeze(offsets);
  MASK_OFFSET_CACHE.set(count, frozen);
  return frozen;
}

/**
 * Resolves all in-bounds `{ x, y }` coordinates covered by a radial mask centered at `(cx, cy)`.
 *
 * @param {number} cx - Center X coordinate.
 * @param {number} cy - Center Y coordinate.
 * @param {number} tileCount - Mask size (`1 | 5 | 9 | 13 | 21 | 49`).
 * @param {number} [gridSize=DEFAULT_TERRITORY_SIZE] - Square grid dimension.
 * @returns {Array<{ x: number, y: number }>} In-bounds coordinate list.
 */
export function getTileMaskCoords(cx, cy, tileCount, gridSize = DEFAULT_TERRITORY_SIZE) {
  const offsets = getTileMaskOffsets(tileCount);
  const coords = [];
  for (const { dx, dy } of offsets) {
    const nx = cx + dx;
    const ny = cy + dy;
    if (nx >= 0 && ny >= 0 && nx < gridSize && ny < gridSize) {
      coords.push({ x: nx, y: ny });
    }
  }
  return coords;
}

/**
 * Resolves protected City Zone tile count from Main Tier and Capital promotion flag.
 *
 * @param {number} [mainTier=1] - Current Main Village Hall tier (`1..5`).
 * @param {boolean} [isCapital=false] - Whether this settlement is promoted to Capital (`49` tiles).
 * @returns {number} Tile count (`1 | 5 | 9 | 13 | 21 | 49`).
 */
export function getCityZoneTileCount(mainTier = 1, isCapital = false) {
  if (isCapital && mainTier >= 5) {
    return CITY_ZONE_TILES.capital ?? 49;
  }
  const tier = Math.min(5, Math.max(1, Math.floor(Number(mainTier) || 1)));
  return CITY_ZONE_TILES[tier] ?? 1;
}

/**
 * Resolves Watchtower aura tile count from Watchtower Tier (`3..5` -> `9 | 13 | 21`).
 *
 * @param {number} [towerTier=3] - Watchtower tier.
 * @returns {number} Aura tile count.
 */
export function getWatchtowerMaskTileCount(towerTier = 3) {
  const tier = Math.min(5, Math.max(3, Math.floor(Number(towerTier) || 3)));
  return WATCHTOWER_AOE_TILES[tier] ?? 9;
}

/**
 * Resolves Extraction building harvesting AoE tile count (`2..5` -> `1 | 5 | 9 | 13`).
 *
 * @param {number} [buildingTier=2] - Extraction building tier.
 * @returns {number} AoE tile count.
 */
export function getExtractionAoeTileCount(buildingTier = 2) {
  const tier = Math.min(5, Math.max(2, Math.floor(Number(buildingTier) || 2)));
  return EXTRACTION_AOE_TILES[tier] ?? 1;
}
