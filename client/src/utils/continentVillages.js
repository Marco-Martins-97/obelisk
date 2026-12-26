import { SAVE_STORAGE_VERSION } from '@obelisk/shared';

const VALID_RELATIONS = new Set(['neutral', 'ally', 'enemy']);

export const ACTIVE_USERNAME_STORAGE_KEY = 'obelisk_active_username';
export const DEFAULT_USERNAME = 'User';

/**
 * Sanitizes a player username for safe localStorage key namespacing (`[A-Za-z0-9_-]{1,24}`).
 * Falls back to `'User'` when empty or invalid.
 *
 * @param {string} raw - User-entered name.
 * @returns {string} Sanitized username.
 */
export function sanitizeUsername(raw) {
  if (typeof raw !== 'string') return DEFAULT_USERNAME;
  const cleaned = raw.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24);
  return cleaned.length > 0 ? cleaned : DEFAULT_USERNAME;
}

/**
 * Returns the `localStorage` key for a user's cross-colony profile on a given `mode` + `seed`.
 *
 * @param {'online' | 'sandbox'} mode
 * @param {string} username
 * @param {string} seed
 * @returns {string}
 */
export function getUserProfileKey(mode, username, seed) {
  const ns = mode === 'sandbox' ? 'sandbox' : 'online';
  return `obelisk_${ns}_profile_${SAVE_STORAGE_VERSION}_${seed}_${sanitizeUsername(username)}`;
}

/**
 * Returns the `localStorage` key for a village stored strictly by tile `(x, y)` on a `mode` + `seed`.
 *
 * @param {'online' | 'sandbox'} mode
 * @param {string} seed
 * @param {number} x
 * @param {number} y
 * @returns {string}
 */
export function getTileVillageKey(mode, seed, x, y) {
  const ns = mode === 'sandbox' ? 'sandbox' : 'online';
  return `obelisk_${ns}_tile_${SAVE_STORAGE_VERSION}_${seed}_${x}_${y}`;
}

/**
 * Resolves the actual `localStorage` key for a village at `(x, y)` on `mode` + `seed`,
 * checking the canonical tile key first and falling back to legacy per-user/village keys
 * so deliveries, support, and attacks never fail silently against older saves.
 *
 * @param {'online' | 'sandbox'} mode
 * @param {string} seed
 * @param {number} x
 * @param {number} y
 * @param {Storage | null} [storage]
 * @returns {string}
 */
export function resolveVillageStorageKey(
  mode,
  seed,
  x,
  y,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
) {
  const canonical = getTileVillageKey(mode, seed, x, y);
  if (!storage || !seed) return canonical;
  try {
    if (storage.getItem(canonical) !== null) return canonical;
    const ns = mode === 'sandbox' ? 'sandbox' : 'online';
    const userPrefix = `obelisk_${ns}_u_`;
    const userVillageSuffix = `_village_${SAVE_STORAGE_VERSION}_${seed}_${x}_${y}`;
    const coordKey = `obelisk_${ns}_village_${SAVE_STORAGE_VERSION}_${seed}_${x}_${y}`;
    if (storage.getItem(coordKey) !== null) return coordKey;
    const len = typeof storage.length === 'number' ? storage.length : 0;
    for (let i = 0; i < len; i += 1) {
      const k = typeof storage.key === 'function' ? storage.key(i) : null;
      if (k && k.startsWith(userPrefix) && k.endsWith(userVillageSuffix)) {
        return k;
      }
    }
  } catch {
    // Fall back to canonical key cleanly.
  }
  return canonical;
}

/**
 * Loads a user's persisted profile (`ownedCoords`, `abandonedCoords`, `unlockedTechs`,
 * `unlockedBlueprints`, `continentFogIndices`) for a given `mode` + `seed`.
 *
 * @param {'online' | 'sandbox'} mode
 * @param {string} username
 * @param {string} seed
 * @param {Storage | null} [storage]
 * @returns {{
 *   username: string,
 *   ownedCoords: Array<{ x: number, y: number }>,
 *   abandonedCoords: Array<{ x: number, y: number }>,
 *   unlockedTechs: string[] | null,
 *   unlockedBlueprints: string[] | null,
 *   continentFogIndices: number[] | null,
 * }}
 */
export function loadUserProfile(
  mode,
  username,
  seed,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
) {
  const cleanUser = sanitizeUsername(username);
  const empty = {
    username: cleanUser,
    ownedCoords: [],
    abandonedCoords: [],
    unlockedTechs: null,
    unlockedBlueprints: null,
    continentFogIndices: null,
    diplomacy: {},
  };
  if (!storage || !seed) return empty;
  try {
    const raw = storage.getItem(getUserProfileKey(mode, cleanUser, seed));
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return empty;
    const cleanCoords = (arr) =>
      Array.isArray(arr)
        ? arr.filter((c) => Number.isInteger(c?.x) && Number.isInteger(c?.y)).map((c) => ({ x: c.x, y: c.y }))
        : [];
    const cleanDiplomacy = {};
    if (parsed.diplomacy && typeof parsed.diplomacy === 'object') {
      for (const [name, rel] of Object.entries(parsed.diplomacy)) {
        if (VALID_RELATIONS.has(rel)) cleanDiplomacy[name] = rel;
      }
    }
    return {
      username: cleanUser,
      ownedCoords: cleanCoords(parsed.ownedCoords),
      abandonedCoords: cleanCoords(parsed.abandonedCoords),
      unlockedTechs: Array.isArray(parsed.unlockedTechs) ? parsed.unlockedTechs : null,
      unlockedBlueprints: Array.isArray(parsed.unlockedBlueprints) ? parsed.unlockedBlueprints : null,
      continentFogIndices: Array.isArray(parsed.continentFogIndices) ? parsed.continentFogIndices : null,
      diplomacy: cleanDiplomacy,
    };
  } catch {
    return empty;
  }
}

/**
 * Persists a user's profile (`ownedCoords`, `abandonedCoords`, techs, blueprints, fog indices).
 *
 * @param {'online' | 'sandbox'} mode
 * @param {string} username
 * @param {string} seed
 * @param {object} profile
 * @param {Storage | null} [storage]
 */
export function saveUserProfile(
  mode,
  username,
  seed,
  profile,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
) {
  if (!storage || !seed) return;
  try {
    const cleanUser = sanitizeUsername(username);
    const key = getUserProfileKey(mode, cleanUser, seed);
    storage.setItem(key, JSON.stringify({ ...profile, username: cleanUser }));
  } catch {
    // Ignore quota or disabled-storage errors gracefully.
  }
}

/**
 * Scans `localStorage` and deletes ALL persisted state for the active `mode` + `seed`
 * (every user profile, tile village, colony, abandoned list, tech/blueprint/fog metadata,
 * shared market offers, and legacy keys matching `seed`). Also resets active username key.
 *
 * @param {'online' | 'sandbox'} mode
 * @param {string} seed
 * @param {Storage | null} [storage]
 * @returns {number} Number of removed `localStorage` keys.
 */
export function wipeSeedStorage(
  mode,
  seed,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
) {
  if (!storage || !seed) return 0;
  const ns = mode === 'sandbox' ? 'sandbox' : 'online';
  const legacyOnlineKey =
    ns === 'online' ? `obelisk_online_village_${SAVE_STORAGE_VERSION}` : null;
  const seedPrefixes = [
    `obelisk_${ns}_profile_${SAVE_STORAGE_VERSION}_${seed}_`,
    `obelisk_${ns}_tile_${SAVE_STORAGE_VERSION}_${seed}_`,
    `obelisk_${ns}_village_${SAVE_STORAGE_VERSION}_${seed}_`,
    `obelisk_${ns}_market_${seed}_`,
  ];
  const seedToken = `_${seed}_`;
  const toRemove = [];
  const len = typeof storage.length === 'number' ? storage.length : 0;

  for (let i = 0; i < len; i += 1) {
    const key = typeof storage.key === 'function' ? storage.key(i) : null;
    if (!key) continue;

    if (key === ACTIVE_USERNAME_STORAGE_KEY) {
      toRemove.push(key);
      continue;
    }
    if (seedPrefixes.some((p) => key.startsWith(p))) {
      toRemove.push(key);
      continue;
    }
    // Match user-scoped legacy keys (abandoned, colonies, meta, tech, blueprints, continentFog, villages).
    if (
      (key.startsWith(`obelisk_${ns}_`) ||
        key.startsWith(`obelisk_abandoned_${ns}_`) ||
        key.startsWith(`obelisk_colonies_${ns}_`)) &&
      (key.includes(seedToken) || key.endsWith(`_${seed}`))
    ) {
      toRemove.push(key);
      continue;
    }
    if (legacyOnlineKey && key === legacyOnlineKey) {
      try {
        const parsed = JSON.parse(storage.getItem(key) ?? 'null');
        if (!parsed?.seed || parsed.seed === seed) toRemove.push(key);
      } catch {
        toRemove.push(key);
      }
    }
  }

  for (const key of toRemove) {
    try {
      storage.removeItem(key);
    } catch {
      // Ignore storage errors cleanly.
    }
  }
  return toRemove.length;
}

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
 * @param {string | null} [params.activeUsername=null] - Current player username (unused for exclusion; ownedTerritories handles self-exclusion).
 * @param {Storage | null} [params.storage] - Optional Storage override (defaults to `window.localStorage`).
 * @returns {Array<{ x: number, y: number, relation: 'neutral' | 'ally' | 'enemy', mainTier: number, isCapital: boolean, ownerUsername: string }>}
 */
export function loadOtherContinentVillages({
  mode,
  seed,
  continent,
  ownedTerritories = [],
  abandonedCoords = [],
  activeUsername = null,
  diplomacyMap = null,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
}) {
  if (!storage || !seed || !continent?.size || !Array.isArray(continent.tiles)) {
    return [];
  }

  const ns = mode === 'sandbox' ? 'sandbox' : 'online';
  const legacyOnlineKey =
    ns === 'online' ? `obelisk_online_village_${SAVE_STORAGE_VERSION}` : null;
  const tilePrefix = `obelisk_${ns}_tile_${SAVE_STORAGE_VERSION}_${seed}_`;
  const coordPrefix = `obelisk_${ns}_village_${SAVE_STORAGE_VERSION}_${seed}_`;
  const userPrefix = `obelisk_${ns}_u_`;
  const userVillageSuffix = `_village_${SAVE_STORAGE_VERSION}_${seed}_`;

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
    let keyUsername = null;

    if (legacyOnlineKey && key === legacyOnlineKey) {
      isLegacyOnline = true;
    } else if (key.startsWith(tilePrefix)) {
      const match = /^(\d+)_(\d+)$/.exec(key.slice(tilePrefix.length));
      if (!match) continue;
      coords = { x: Number(match[1]), y: Number(match[2]) };
    } else if (key.startsWith(userPrefix)) {
      const rest = key.slice(userPrefix.length);
      const splitIdx = rest.indexOf(userVillageSuffix);
      if (splitIdx <= 0) continue;
      keyUsername = rest.slice(0, splitIdx);
      const coordPart = rest.slice(splitIdx + userVillageSuffix.length);
      const match = /^(\d+)_(\d+)$/.exec(coordPart);
      if (!match) continue;
      if (activeUsername && keyUsername === activeUsername) {
        // Still allow excluded set to filter owned territories cleanly; skip only if excluded.
      }
      coords = { x: Number(match[1]), y: Number(match[2]) };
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

    const ownerUsername =
      (typeof parsed.ownerUsername === 'string' && parsed.ownerUsername.trim()) ||
      keyUsername ||
      'Legacy';

    const mappedRel =
      diplomacyMap && typeof diplomacyMap === 'object' ? diplomacyMap[ownerUsername] : null;
    const relation = VALID_RELATIONS.has(mappedRel) ? mappedRel : resolveVillageRelation(parsed);

    foundByKey.set(coordKey, {
      x,
      y,
      relation,
      mainTier,
      isCapital,
      ownerUsername,
    });
  }

  return Array.from(foundByKey.values()).sort((a, b) => a.y - b.y || a.x - b.x);
}
