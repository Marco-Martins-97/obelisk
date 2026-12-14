import { SAVE_STORAGE_VERSION } from '@obelisk/shared';

const VALID_RELATIONS = new Set(['neutral', 'ally', 'enemy']);

/**
 * Resolves a safe relation tag for other settlements on the Continent map.
 * Defaults to `'neutral'` until multiplayer diplomacy assigns `'ally'` or `'enemy'`.
 *
 * @param {object} parsed - Parsed localStorage village snapshot.
 * @returns {'neutral' | 'ally' | 'enemy'}
 */
function resolveVillageRelation(parsed) {
  const candidate = parsed?.diplomacyRelation ?? parsed?.relation;
  return VALID_RELATIONS.has(candidate) ? candidate : 'neutral';
}

/**
 * Scans `localStorage` for other saved settlements belonging to the active Continent
 * (`mode` + `seed`) that are outside `ownedTerritories` and `abandonedCoords`, and not
 * placed on invalid terrain (`!buildable`, `isObelisk`, or `isRuin`).
 *
 * @param {object} params
 * @param {'online' | 'sandbox'} params.mode - Active route storage namespace.
 * @param {string} params.seed - Active Continent seed.
 * @param {{ size: number, tiles: object[] } | null} params.continent - Generated continent grid.
 * @param {Array<{ x: number, y: number }>} [params.ownedTerritories=[]] - Coordinates owned by the active player.
 * @param {Array<{ x: number, y: number }>} [params.abandonedCoords=[]] - Abandoned coordinates excluded from active settlements.
 * @param {Storage | null} [params.storage] - Optional Storage override (defaults to `window.localStorage`).
 * @returns {Array<{ x: number, y: number, relation: 'neutral' | 'ally' | 'enemy', mainTier: number, isCapital: boolean }>}
 */
export function loadOtherContinentVillages({
  mode,
  seed,
  continent,
  ownedTerritories = [],
  abandonedCoords = [],
  storage = typeof window !== 'undefined' ? window.localStorage : null,
}) {
  if (!storage || !seed || !continent?.size || !Array.isArray(continent.tiles)) {
    return [];
  }

  const legacyOnlineKey =
    mode === 'online' ? `obelisk_online_village_${SAVE_STORAGE_VERSION}` : null;
  const coordPrefix = `obelisk_${mode === 'sandbox' ? 'sandbox' : 'online'}_village_${SAVE_STORAGE_VERSION}_${seed}_`;

  const excluded = new Set();
  for (const item of ownedTerritories ?? []) {
    if (Number.isInteger(item?.x) && Number.isInteger(item?.y)) {
      excluded.add(`${item.x},${item.y}`);
    }
  }
  for (const item of abandonedCoords ?? []) {
    if (Number.isInteger(item?.x) && Number.isInteger(item?.y)) {
      excluded.add(`${item.x},${item.y}`);
    }
  }

  const foundByKey = new Map();
  const len = typeof storage.length === 'number' ? storage.length : 0;

  for (let i = 0; i < len; i += 1) {
    const key = typeof storage.key === 'function' ? storage.key(i) : null;
    if (!key) continue;

    let coords = null;
    let isLegacyOnline = false;

    if (legacyOnlineKey && key === legacyOnlineKey) {
      isLegacyOnline = true;
    } else if (key.startsWith(coordPrefix)) {
      const match = /^(\d+)_(\d+)$/.exec(key.slice(coordPrefix.length));
      if (!match) continue;
      coords = { x: Number(match[1]), y: Number(match[2]) };
    } else {
      continue;
    }

    let parsed;
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      parsed = JSON.parse(raw);
    } catch {
      continue;
    }

    if (!parsed || typeof parsed !== 'object' || parsed.isAbandoned) {
      continue;
    }

    if (isLegacyOnline) {
      if (parsed.seed && parsed.seed !== seed) continue;
      let sx = null;
      let sy = null;
      if (typeof parsed.spawnKey === 'string') {
        const keyMatch = /^(\d+),(\d+)$/.exec(parsed.spawnKey.trim());
        if (keyMatch) {
          sx = Number(keyMatch[1]);
          sy = Number(keyMatch[2]);
        }
      }
      if (!Number.isInteger(sx) || !Number.isInteger(sy)) {
        sx = parsed.spawnTile?.x;
        sy = parsed.spawnTile?.y;
      }
      if (!Number.isInteger(sx) || !Number.isInteger(sy)) continue;
      coords = { x: sx, y: sy };
    }

    const { x, y } = coords;
    if (x < 0 || y < 0 || x >= continent.size || y >= continent.size) {
      continue;
    }

    const coordKey = `${x},${y}`;
    if (excluded.has(coordKey) || foundByKey.has(coordKey)) {
      continue;
    }

    const tile = continent.tiles[y * continent.size + x];
    if (!tile?.buildable || tile.isObelisk || tile.isRuin) {
      continue;
    }

    const mainFromArray = Array.isArray(parsed.buildings)
      ? parsed.buildings.find((b) => b?.buildingId === 'main')?.tier
      : null;
    const rawTier =
      mainFromArray ??
      parsed.buildings?.main?.tier ??
      (Number.isInteger(parsed.mainTier) ? parsed.mainTier : null);
    const mainTier = Number.isInteger(rawTier) ? rawTier : 1;
    const isCapital = Boolean(parsed.isCapital || parsed.isCapitalTerritory);

    foundByKey.set(coordKey, {
      x,
      y,
      relation: resolveVillageRelation(parsed),
      mainTier,
      isCapital,
    });
  }

  return Array.from(foundByKey.values()).sort((a, b) => a.y - b.y || a.x - b.x);
}
