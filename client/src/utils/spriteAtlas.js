import {
  BUILDINGS,
  ORES,
  TERRITORY_FOREST_THRESHOLD,
  getExtractionAoeTiles,
  getTileRemainingResources,
} from '@obelisk/shared';
import { SPRITE_SHEETS } from './spriteManifest.js';

const imageCache = new Map();
const readyListeners = new Set();

function notifyListeners() {
  for (const fn of readyListeners) {
    fn();
  }
}

/**
 * Registers a callback fired whenever any PNG sprite sheet finishes loading in the browser.
 *
 * @param {() => void} listener
 * @returns {() => void} Unsubscribe cleanup callback.
 */
export function subscribeSpritesReady(listener) {
  readyListeners.add(listener);
  return () => readyListeners.delete(listener);
}

/**
 * Retrieves or lazily initiates loading of a packed PNG sheet `HTMLImageElement`.
 * Returns null in non-browser/jsdom environments where `Image` is unavailable or unloaded.
 *
 * @param {'buildings' | 'terrain' | 'items' | 'units' | 'overlays'} sheetName
 * @returns {HTMLImageElement | null} Loaded image ready for `ctx.drawImage`, or null.
 */
export function getLoadedSpriteImage(sheetName) {
  const meta = SPRITE_SHEETS[sheetName];
  if (!meta || typeof Image === 'undefined') return null;

  let entry = imageCache.get(sheetName);
  if (!entry) {
    const img = new Image();
    entry = { img, loaded: false, errored: false };
    img.onload = () => {
      entry.loaded = true;
      notifyListeners();
    };
    img.onerror = () => {
      entry.errored = true;
    };
    img.src = meta.src;
    imageCache.set(sheetName, entry);
  }

  return entry.loaded && !entry.errored ? entry.img : null;
}

/**
 * Looks up sprite sheet pixel source rectangle `{ src, cellW, cellH, sx, sy, col, row }`.
 *
 * @param {string} sheetName
 * @param {string} key
 * @returns {{ src: string, cellW: number, cellH: number, sx: number, sy: number, col: number, row: number } | null}
 */
export function getSpriteFrame(sheetName, key) {
  const meta = SPRITE_SHEETS[sheetName];
  const pos = meta?.frames?.[key];
  if (!meta || !pos) return null;
  const [col, row] = pos;
  return {
    src: meta.src,
    cellW: meta.cellW,
    cellH: meta.cellH,
    sx: col * meta.cellW,
    sy: row * meta.cellH,
    col,
    row,
  };
}

/**
 * Draws a cropped sprite frame onto a 2D canvas context.
 * Returns false if the sheet hasn't finished loading yet so callers can draw clean fallbacks.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {'buildings' | 'terrain' | 'items' | 'units' | 'overlays'} sheetName
 * @param {string} key
 * @param {number} dx
 * @param {number} dy
 * @param {number} dw
 * @param {number} dh
 * @returns {boolean} True when the PNG sprite was drawn.
 */
export function drawAtlasSprite(ctx, sheetName, key, dx, dy, dw, dh) {
  const frame = getSpriteFrame(sheetName, key);
  if (!frame) return false;
  const img = getLoadedSpriteImage(sheetName);
  if (!img) return false;
  ctx.drawImage(
    img,
    frame.sx,
    frame.sy,
    frame.cellW,
    frame.cellH,
    dx,
    dy,
    dw,
    dh,
  );
  return true;
}

/**
 * Resolves the building sprite key in `buildings.png` including construction scaffolds
 * and live/ready/withered state sprites for Crop Fields and Orchards.
 *
 * @param {object} building
 * @param {object | null} [tileDetail=null]
 * @returns {string} Sprite key in `SPRITE_SHEETS.buildings.frames`.
 */
export function resolveBuildingSpriteKey(building, tileDetail = null) {
  if (!building) return 'constructing';
  if (building.status === 'constructing') return 'constructing';

  if (building.buildingId === 'crop_field') {
    const plot = tileDetail?.cropPlot;
    const planted = plot?.plantedSlots ?? plot?.survivingSlots ?? 0;
    if (planted <= 0 || plot?.status === 'empty') return 'crop_field_empty';
    const cropKey = plot?.cropId ? `crop_field_${plot.cropId}` : null;
    if (cropKey && SPRITE_SHEETS.buildings.frames[cropKey]) return cropKey;
    return 'crop_field_ready';
  }

  if (building.buildingId === 'greenhouse') {
    const tier = building.tier ?? BUILDINGS.greenhouse?.tier ?? 4;
    return `greenhouse_t${tier >= 5 ? 5 : 4}`;
  }

  if (building.buildingId === 'orchard') {
    const plot = tileDetail?.orchardPlot;
    const planted = plot?.plantedSlots ?? plot?.survivingSlots ?? 0;
    if (planted <= 0 || plot?.status === 'empty') return 'orchard_empty';
    return 'orchard_ready';
  }

  const def = BUILDINGS[building.buildingId];
  const tier = building.tier ?? def?.tier ?? 1;
  const candidate = `${building.buildingId}_t${tier}`;
  if (SPRITE_SHEETS.buildings.frames[candidate]) {
    return candidate;
  }
  return `${building.buildingId}_t${def?.tier ?? 1}`;
}

/**
 * Quantizes remaining tile deposit into 4 visual stages (`full`, `med`, `low`, `zero`).
 *
 * @param {number} remaining - Remaining extractable resource units.
 * @param {number} max - Initial maximum deposit capacity on that tile.
 * @returns {'full' | 'med' | 'low' | 'zero'} Visual depletion stage.
 */
export function getDepletionStage(remaining, max) {
  if (!max || max <= 0 || remaining <= 0) return 'zero';
  const pct = (remaining / max) * 100;
  if (pct <= 33) return 'low';
  if (pct <= 66) return 'med';
  return 'full';
}

/**
 * Resolves the 4-stage Forest overlay key (`3 trees -> 2 trees -> 1 tree + log -> stumps/roots`)
 * for forest sub-tiles, returning `null` for water or non-forest land.
 *
 * @param {string} biome - Territory parent biome (`temperate_forest`, `taiga`, `tropical_forest`, etc.).
 * @param {object} subTile - Territory sub-tile object.
 * @param {object | null} [tileDetail=null] - Sparse persistent `tileDetails["x,y"]`.
 * @returns {string | null} Key inside `SPRITE_SHEETS.terrain.frames`, or null.
 */
export function resolveForestSpriteKey(biome, subTile, tileDetail = null) {
  if (!subTile || subTile.isWater || (subTile.forestDensity ?? 0) < TERRITORY_FOREST_THRESHOLD) {
    return null;
  }
  const { woodLeft, woodMax } = getTileRemainingResources(subTile, tileDetail ?? {});
  const stage = getDepletionStage(woodLeft, woodMax);
  const baseKey =
    biome === 'taiga'
      ? 'forest_taiga'
      : biome === 'tropical_forest'
        ? 'forest_tropical'
        : 'forest_temperate';
  return stage === 'full' ? baseKey : `${baseKey}_${stage}`;
}

/**
 * Resolves the extractor-specific excavation overlay (`quarry_tile_*`, `mine_tile_*`, `clay_tile_*`).
 *
 * Option E1: When `extractorBuildingId` is specified (`'mine'`, `'quarry'`, `'clay_pit'`),
 * returns ONLY that extractor's own 4-stage overlay across its AoE (including unworked preview tiles).
 * When omitted, falls back to showing the most-depleted worked deposit on `tileDetail`.
 *
 * @param {object} subTile - Territory sub-tile object.
 * @param {object | null} [tileDetail=null] - Sparse persistent `tileDetails["x,y"]`.
 * @param {string | null} [extractorBuildingId=null] - Active AoE extractor building ID.
 * @param {number | null} [extractorTier=null] - Active extractor building tier (T2-T3 mines see top-layer ores only).
 * @returns {string | null} Key inside `SPRITE_SHEETS.terrain.frames`, or null.
 */
export function resolveExcavationSpriteKey(
  subTile,
  tileDetail = null,
  extractorBuildingId = null,
  extractorTier = null,
) {
  if (!subTile || subTile.isWater || !subTile.buildable) {
    return null;
  }

  const rem = getTileRemainingResources(subTile, tileDetail ?? {});

  if (extractorBuildingId === 'mine') {
    const canMineDeep = extractorTier == null || extractorTier >= 4;
    let mineableMax = 0;
    let mineableLeft = 0;
    for (const [oreId, rawDensity] of Object.entries(subTile?.ores ?? {})) {
      if (!canMineDeep && ORES[oreId]?.layer === 'deep') continue;
      const density = Math.max(0, Math.min(1, Number(rawDensity) || 0));
      if (density < 0.05) continue;
      mineableMax += rem.oreMax[oreId] ?? 0;
      mineableLeft += rem.oreLeft[oreId] ?? 0;
    }
    if (mineableMax <= 0) return null;
    return `mine_tile_${getDepletionStage(mineableLeft, mineableMax)}`;
  }
  if (extractorBuildingId === 'quarry') {
    if (rem.stoneMax <= 0) return null;
    return `quarry_tile_${getDepletionStage(rem.stoneLeft, rem.stoneMax)}`;
  }
  if (extractorBuildingId === 'clay_pit') {
    if (rem.clayMax <= 0) return null;
    return `clay_tile_${getDepletionStage(rem.clayLeft, rem.clayMax)}`;
  }

  if (!tileDetail) return null;
  const candidates = [];

  if (tileDetail.oreLeft !== undefined && rem.totalOreMax > 0) {
    candidates.push({
      prefix: 'mine_tile',
      ratio: rem.totalOreLeft / rem.totalOreMax,
      left: rem.totalOreLeft,
      max: rem.totalOreMax,
      priority: 0,
    });
  }
  if (tileDetail.clayLeft !== undefined && rem.clayMax > 0) {
    candidates.push({
      prefix: 'clay_tile',
      ratio: rem.clayLeft / rem.clayMax,
      left: rem.clayLeft,
      max: rem.clayMax,
      priority: 1,
    });
  }
  if (tileDetail.stoneLeft !== undefined && rem.stoneMax > 0) {
    candidates.push({
      prefix: 'quarry_tile',
      ratio: rem.stoneLeft / rem.stoneMax,
      left: rem.stoneLeft,
      max: rem.stoneMax,
      priority: 2,
    });
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => a.ratio - b.ratio || a.priority - b.priority);
  const best = candidates[0];
  return `${best.prefix}_${getDepletionStage(best.left, best.max)}`;
}

const OVERLAY_META = {
  action_gather: { color: '#0284c7', label: 'Gather' },
  action_hunt: { color: '#dc2626', label: 'Hunt' },
  action_team: { color: '#ea580c', label: 'Mixed Team' },
  action_water: { color: '#0891b2', label: 'Collect Water' },
  action_prospect: { color: '#7c3aed', label: 'Prospect' },
  action_build: { color: '#d97706', label: 'Build / Upgrade' },
  status_ready: { color: '#ca8a04', label: 'Harvest Ready' },
  status_withered: { color: '#78716c', label: 'Withered' },
  status_paused: { color: '#f59e0b', label: 'Paused (Climate)' },
  status_damaged: { color: '#b91c1c', label: 'Needs Repair' },
  status_crafting: { color: '#0369a1', label: 'Active Work' },
  status_depleted: { color: '#475569', label: 'Depleted' },
  mission_explore: { color: '#4f46e5', label: 'Expedition' },
  mission_obelisk: { color: '#991b1b', label: 'Obelisk Raid' },
  mission_colonize: { color: '#059669', label: 'Colonize' },
  mission_conquer: { color: '#be123c', label: 'Conquest' },
  mission_convoy: { color: '#b45309', label: 'Caravan / Convoy' },
  mission_support: { color: '#1d4ed8', label: 'Support Garrison' },
  mission_support_return: { color: '#0e7490', label: 'Returning Support' },
  mission_attack: { color: '#be123c', label: 'War Attack / Siege' },
  mission_spy: { color: '#0e7490', label: 'Spy Espionage' },
};

/**
 * Maps any active task object into its corresponding overlay badge key for HUD & maps.
 *
 * @param {object} task
 * @returns {string | null} Key inside `SPRITE_SHEETS.overlays.frames`.
 */
export function getTaskOverlayKind(task) {
  if (!task) return null;
  if (task.kind === 'unit_action') {
    if (task.action === 'collect_water') return 'action_water';
    if (task.action === 'team' || task.teamType === 'mixed') return 'action_team';
    if (task.action === 'hunt' || task.teamType === 'hunter') return 'action_hunt';
    return 'action_gather';
  }
  if (task.kind === 'prospect') return 'action_prospect';
  if (
    task.kind === 'build' ||
    task.kind === 'upgrade' ||
    task.kind === 'upgrade_main' ||
    task.kind === 'upgrade_tier' ||
    task.kind === 'upgrade_wall' ||
    task.kind === 'promote_capital'
  ) {
    return 'action_build';
  }
  if (
    task.kind === 'craft' ||
    task.kind === 'research' ||
    task.kind === 'train_unit' ||
    task.kind === 'academy_blueprint'
  ) {
    return 'status_crafting';
  }
  if (task.kind === 'expedition') {
    if (task.missionType === 'obelisk') return 'mission_obelisk';
    if (task.missionType === 'colonize') return 'mission_colonize';
    if (task.missionType === 'conquer_abandoned') return 'mission_conquer';
    if (task.missionType === 'send_resources') return 'mission_convoy';
    if (task.missionType === 'support') return 'mission_support';
    if (task.missionType === 'war_attack') return 'mission_attack';
    if (task.missionType === 'spy_mission') return 'mission_spy';
    return 'mission_explore';
  }
  if (task.kind === 'support_return') return 'mission_support_return';
  return null;
}

const EXTRACTION_DEPOSIT_FIELDS = {
  timber_camp: 'woodLeft',
  quarry: 'stoneLeft',
  clay_pit: 'clayLeft',
  mine: 'totalOreLeft',
};

/**
 * Checks whether an active extraction building (`timber_camp`, `mine`, `quarry`, `clay_pit`)
 * has exhausted all remaining deposits across its Tier AoE tiles.
 *
 * @param {object} building
 * @param {object | null} [territory=null]
 * @param {Record<string, object> | null} [tileDetails=null]
 * @returns {boolean} True when zero extractable deposits remain in the building's AoE.
 */
export function isExtractionBuildingDepleted(building, territory = null, tileDetails = null) {
  if (!building || building.status !== 'active') return false;
  const field = EXTRACTION_DEPOSIT_FIELDS[building.buildingId];
  if (!field || !territory?.tiles) return false;

  const aoeEntries = getExtractionAoeTiles(building, territory);
  if (aoeEntries.length === 0) return true;

  let totalRemaining = 0;
  for (const entry of aoeEntries) {
    const remaining = getTileRemainingResources(entry.tile, tileDetails?.[entry.key] ?? {});
    totalRemaining += remaining[field] ?? 0;
  }
  return totalRemaining <= 0;
}

/**
 * Aggregates all independent active tasks and plot/building statuses at Territory tile `(x, y)`
 * into a stackable deduplicated list of `{ kind, count, color, label }`.
 *
 * @param {object} params
 * @param {number} params.x
 * @param {number} params.y
 * @param {object | null} [params.building=null]
 * @param {object | null} [params.tileDetail=null]
 * @param {Array<object>} [params.activeTasks=[]]
 * @param {object | null} [params.territory=null]
 * @param {Record<string, object> | null} [params.tileDetails=null]
 * @returns {Array<{ kind: string, count: number, color: string, label: string }>}
 */
export function aggregateTerritoryTileOverlays({
  x,
  y,
  building = null,
  tileDetail = null,
  activeTasks = [],
  territory = null,
  tileDetails = null,
}) {
  const counts = new Map();
  const addKind = (kind) => {
    if (!kind) return;
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  };

  for (const t of activeTasks ?? []) {
    if (t.kind === 'unit_action' || t.kind === 'prospect') {
      if (t.x === x && t.y === y) {
        addKind(getTaskOverlayKind(t));
      }
    } else if (t.kind === 'build' || t.kind === 'upgrade' || t.kind === 'upgrade_tier') {
      if (t.x === x && t.y === y) {
        addKind('action_build');
      }
    } else if (
      (t.kind === 'upgrade_main' || t.kind === 'upgrade_wall' || t.kind === 'promote_capital') &&
      building?.buildingId === 'main'
    ) {
      addKind('action_build');
    } else if (
      building?.instanceId &&
      t.buildingInstanceId === building.instanceId &&
      (t.kind === 'craft' || t.kind === 'research' || t.kind === 'train_unit' || t.kind === 'academy_blueprint') &&
      t.craftState !== 'queued'
    ) {
      addKind('status_crafting');
    }
  }

  if (building && building.status === 'active') {
    if ((building.condition ?? 100) < 60) {
      addKind('status_damaged');
    }
    if (isExtractionBuildingDepleted(building, territory, tileDetails)) {
      addKind('status_depleted');
    }
    if ((building.buildingId === 'crop_field' || building.buildingId === 'greenhouse') && tileDetail?.cropPlot) {
      const plot = tileDetail.cropPlot;
      if (plot.status === 'paused' || plot.pausedByClimate) addKind('status_paused');
      else if ((plot.plantedSlots ?? plot.survivingSlots ?? 0) > 0) addKind('status_ready');
    } else if (building.buildingId === 'orchard' && tileDetail?.orchardPlot) {
      const plot = tileDetail.orchardPlot;
      if (plot.status === 'paused' || plot.pausedByClimate) addKind('status_paused');
      else if ((plot.plantedSlots ?? plot.survivingSlots ?? 0) > 0) addKind('status_ready');
    }
  }

  return Array.from(counts.entries()).map(([kind, count]) => ({
    kind,
    count,
    color: OVERLAY_META[kind]?.color ?? '#38bdf8',
    label: OVERLAY_META[kind]?.label ?? kind,
  }));
}

/**
 * Aggregates stacked Continent expedition & convoy missions targeting tile `(x, y)`.
 *
 * @param {object} params
 * @param {number} params.x
 * @param {number} params.y
 * @param {Array<object>} [params.activeTasks=[]]
 * @returns {Array<{ kind: string, count: number, color: string, label: string }>}
 */
export function aggregateContinentTileMissions({ x, y, activeTasks = [] }) {
  const counts = new Map();
  for (const t of activeTasks ?? []) {
    if (t.kind !== 'expedition' && t.kind !== 'support_return') continue;
    const tx = t.toX ?? t.targetX;
    const ty = t.toY ?? t.targetY;
    if (tx !== x || ty !== y) continue;
    const kind = getTaskOverlayKind(t);
    if (kind) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return Array.from(counts.entries()).map(([kind, count]) => ({
    kind,
    count,
    color: OVERLAY_META[kind]?.color ?? '#4f46e5',
    label: OVERLAY_META[kind]?.label ?? kind,
  }));
}

/**
 * Renders up to 4 stacked overlay badges cleanly into the 4 corners of a canvas tile.
 * Zoomed-in tiles (>= 32px) show full 16x16 icons + `×N` count pills; zoomed-out tiles
 * collapse cleanly into crisp color-coded corner pips so dense action stacks never overlap.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {Array<{ kind: string, count: number, color: string }>} badges
 * @param {number} dx
 * @param {number} dy
 * @param {number} w
 * @param {number} h
 */
export function drawStackedOverlayBadges(ctx, badges, dx, dy, w, h) {
  if (!Array.isArray(badges) || badges.length === 0) return;

  const minSide = Math.min(w, h);
  const compact = minSide < 32;
  const bSize = compact
    ? Math.max(5, Math.floor(minSide * 0.28))
    : Math.max(12, Math.min(20, Math.floor(minSide * 0.38)));

  const pad = compact ? 1 : 2;
  const corners = [
    [dx + pad, dy + pad],
    [dx + w - bSize - pad, dy + pad],
    [dx + pad, dy + h - bSize - pad],
    [dx + w - bSize - pad, dy + h - bSize - pad],
  ];

  const visible = badges.slice(0, 4);
  const overflowCount = badges.length > 4 ? badges.length - 3 : 0;

  visible.forEach((badge, idx) => {
    const [bx, by] = corners[idx];
    if (compact) {
      ctx.fillStyle = badge.color;
      ctx.fillRect(bx, by, bSize, bSize);
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, bSize, bSize);
    } else {
      const drew = drawAtlasSprite(ctx, 'overlays', badge.kind, bx, by, bSize, bSize);
      if (!drew) {
        ctx.fillStyle = badge.color;
        ctx.fillRect(bx, by, bSize, bSize);
        ctx.strokeStyle = '#020617';
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, by, bSize, bSize);
      }

      const displayCount = idx === 3 && overflowCount > 0 ? `+${overflowCount}` : badge.count > 1 ? `×${badge.count}` : null;
      if (displayCount) {
        ctx.fillStyle = '#090d16';
        ctx.fillRect(bx + bSize - 9, by + bSize - 8, 10, 9);
        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 8px monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(displayCount, bx + bSize + 1, by + bSize + 1);
      }
    }
  });
}

/**
 * Draws crenellated City Wall perimeter segments along exposed N/S/W/E edges of a City tile.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} dx
 * @param {number} dy
 * @param {number} w
 * @param {number} h
 * @param {number} wallTier
 * @param {{ N?: boolean, S?: boolean, W?: boolean, E?: boolean }} exposedSides
 */
export function drawCityWallEdges(ctx, dx, dy, w, h, wallTier, exposedSides) {
  const tier = Math.max(2, Math.min(5, Number(wallTier) || 2));
  const thickness = Math.max(3, Math.floor(Math.min(w, h) * 0.14));
  const frame = getSpriteFrame('terrain', `wall_edge_t${tier}`);
  const img = frame ? getLoadedSpriteImage('terrain') : null;

  if (frame && img) {
    const srcY = frame.sy + 12;
    const srcW = frame.cellW;
    const srcH = 20;
    if (exposedSides.N) {
      ctx.drawImage(img, frame.sx, srcY, srcW, srcH, dx, dy, w, thickness);
    }
    if (exposedSides.S) {
      ctx.save();
      ctx.translate(dx, dy + h);
      ctx.scale(1, -1);
      ctx.drawImage(img, frame.sx, srcY, srcW, srcH, 0, 0, w, thickness);
      ctx.restore();
    }
    if (exposedSides.W) {
      ctx.save();
      ctx.translate(dx, dy + h);
      ctx.rotate(-Math.PI / 2);
      ctx.drawImage(img, frame.sx, srcY, srcW, srcH, 0, 0, h, thickness);
      ctx.restore();
    }
    if (exposedSides.E) {
      ctx.save();
      ctx.translate(dx + w, dy);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, frame.sx, srcY, srcW, srcH, 0, 0, h, thickness);
      ctx.restore();
    }
    return;
  }

  const wallCol = tier === 2 ? '#a16207' : tier === 3 ? '#94a3b8' : tier === 4 ? '#b91c1c' : '#cbd5e1';
  const capCol = tier === 2 ? '#ca8a04' : tier === 3 ? '#cbd5e1' : tier === 4 ? '#f59e0b' : '#fbbf24';

  const drawHorizontal = (yPos, isNorth) => {
    ctx.fillStyle = '#090d16';
    ctx.fillRect(dx, yPos, w, thickness);
    ctx.fillStyle = wallCol;
    ctx.fillRect(dx, yPos + 1, w, Math.max(1, thickness - 2));
    ctx.fillStyle = capCol;
    const step = Math.max(4, Math.floor(w / 5));
    for (let cx = 0; cx < w; cx += step) {
      ctx.fillRect(dx + cx, isNorth ? yPos : yPos + thickness - 1, Math.max(2, Math.floor(step * 0.5)), 1);
    }
  };

  const drawVertical = (xPos) => {
    ctx.fillStyle = '#090d16';
    ctx.fillRect(xPos, dy, thickness, h);
    ctx.fillStyle = wallCol;
    ctx.fillRect(xPos + 1, dy, Math.max(1, thickness - 2), h);
  };

  if (exposedSides.N) drawHorizontal(dy, true);
  if (exposedSides.S) drawHorizontal(dy + h - thickness, false);
  if (exposedSides.W) drawVertical(dx);
  if (exposedSides.E) drawVertical(dx + w - thickness);
}

/**
 * Computes DN3 hybrid Day/Night lighting curve from `calendar.hourOfDay` (`0..23`).
 * Pairs baked `_night` terrain palettes during dusk/night hours with smooth Dawn/Dusk
 * atmospheric tints and emissive building glow strength.
 *
 * @param {{ hourOfDay?: number } | null} calendar
 * @returns {{ label: string, useNightTerrain: boolean, tintColor: string | null, glowStrength: number }}
 */
export function getDayNightLightingState(calendar) {
  const rawHour = calendar?.hourOfDay;
  if (!Number.isFinite(rawHour)) {
    return { label: 'Day', useNightTerrain: false, tintColor: null, glowStrength: 0 };
  }
  const hour = ((Math.floor(rawHour) % 24) + 24) % 24;
  if (hour >= 8 && hour <= 16) {
    return { label: 'Day', useNightTerrain: false, tintColor: null, glowStrength: 0 };
  }
  if (hour === 5) {
    return { label: 'Pre-Dawn', useNightTerrain: true, tintColor: 'rgba(42, 34, 72, 0.30)', glowStrength: 0.72 };
  }
  if (hour === 6) {
    return { label: 'Dawn', useNightTerrain: false, tintColor: 'rgba(214, 128, 72, 0.22)', glowStrength: 0.42 };
  }
  if (hour === 7) {
    return { label: 'Morning', useNightTerrain: false, tintColor: 'rgba(255, 196, 130, 0.09)', glowStrength: 0.12 };
  }
  if (hour === 17) {
    return { label: 'Golden Hr', useNightTerrain: false, tintColor: 'rgba(245, 150, 70, 0.12)', glowStrength: 0.22 };
  }
  if (hour === 18) {
    return { label: 'Dusk', useNightTerrain: true, tintColor: 'rgba(42, 34, 72, 0.30)', glowStrength: 0.65 };
  }
  if (hour === 19) {
    return { label: 'Twilight', useNightTerrain: true, tintColor: 'rgba(24, 28, 66, 0.36)', glowStrength: 0.88 };
  }
  return { label: 'Night', useNightTerrain: true, tintColor: 'rgba(10, 20, 48, 0.38)', glowStrength: 1.0 };
}

/**
 * Resolves the `_night` baked terrain/forest sprite key when DN3 night terrain is active,
 * falling back cleanly to `baseKey` if no night variant exists.
 *
 * @param {string} baseKey
 * @param {boolean} useNightTerrain
 * @returns {string}
 */
export function resolveNightTerrainKey(baseKey, useNightTerrain) {
  if (!useNightTerrain || !baseKey) return baseKey;
  const nightKey = `${baseKey}_night`;
  return SPRITE_SHEETS.terrain.frames[nightKey] ? nightKey : baseKey;
}

const BUILDING_LIGHT_SPECS = {
  main: {
    color: 'rgba(255, 205, 110, 0.42)',
    radius: 0.92,
    anchor: [0.5, 0.5],
    glows: [
      [11, 22, 5, 5, '#facc15', '#fef9c3'],
      [32, 22, 5, 5, '#facc15', '#fef9c3'],
      [11, 32, 4, 4, '#f59e0b', '#fef08a'],
      [33, 32, 4, 4, '#f59e0b', '#fef08a'],
    ],
  },
  house: {
    color: 'rgba(255, 210, 115, 0.36)',
    radius: 0.68,
    anchor: [0.5, 0.56],
    glows: [
      [13, 25, 4, 4, '#facc15', '#fef9c3'],
      [31, 25, 4, 4, '#facc15', '#fef9c3'],
    ],
  },
  firepit: {
    color: 'rgba(255, 155, 55, 0.50)',
    radius: 0.85,
    anchor: [0.5, 0.48],
    glows: [[19, 19, 10, 8, '#f97316', '#fef08a']],
  },
  smithy: {
    color: 'rgba(251, 130, 50, 0.48)',
    radius: 0.8,
    anchor: [0.64, 0.62],
    glows: [[27, 26, 9, 10, '#f97316', '#fef08a']],
  },
  foundry: {
    color: 'rgba(251, 130, 50, 0.48)',
    radius: 0.82,
    anchor: [0.5, 0.68],
    glows: [[19, 28, 10, 10, '#f97316', '#fef08a']],
  },
  kiln: {
    color: 'rgba(251, 130, 50, 0.44)',
    radius: 0.72,
    anchor: [0.5, 0.7],
    glows: [[19, 29, 10, 9, '#f97316', '#fde047']],
  },
  watchtower: {
    color: 'rgba(255, 200, 90, 0.42)',
    radius: 0.78,
    anchor: [0.5, 0.25],
    glows: [
      [21, 5, 6, 5, '#f97316', '#fef9c3'],
      [21, 20, 6, 6, '#facc15', '#fef08a'],
    ],
  },
  barracks: {
    color: 'rgba(255, 200, 100, 0.32)',
    radius: 0.65,
    anchor: [0.5, 0.56],
    glows: [
      [12, 26, 4, 4, '#f59e0b', '#fef08a'],
      [32, 26, 4, 4, '#f59e0b', '#fef08a'],
    ],
  },
  workshop: {
    color: 'rgba(255, 195, 95, 0.34)',
    radius: 0.66,
    anchor: [0.5, 0.56],
    glows: [
      [14, 25, 5, 5, '#f59e0b', '#fef08a'],
      [29, 25, 5, 5, '#f59e0b', '#fef08a'],
    ],
  },
  farm: {
    color: 'rgba(255, 205, 110, 0.30)',
    radius: 0.64,
    anchor: [0.38, 0.58],
    glows: [[15, 27, 6, 6, '#f59e0b', '#fef08a']],
  },
  market: {
    color: 'rgba(255, 210, 120, 0.32)',
    radius: 0.66,
    anchor: [0.5, 0.6],
    glows: [
      [12, 31, 6, 5, '#facc15', '#fef9c3'],
      [30, 31, 6, 5, '#facc15', '#fef9c3'],
    ],
  },
  academy: {
    color: 'rgba(255, 215, 130, 0.36)',
    radius: 0.72,
    anchor: [0.5, 0.5],
    glows: [
      [13, 22, 4, 5, '#facc15', '#fef9c3'],
      [31, 22, 4, 5, '#facc15', '#fef9c3'],
    ],
  },
  expedition_outpost: {
    color: 'rgba(255, 205, 110, 0.30)',
    radius: 0.62,
    anchor: [0.5, 0.56],
    glows: [[16, 26, 5, 4, '#f59e0b', '#fef08a']],
  },
  port: {
    color: 'rgba(255, 200, 100, 0.32)',
    radius: 0.68,
    anchor: [0.34, 0.36],
    glows: [[14, 15, 5, 4, '#facc15', '#fef9c3']],
  },
  windmill: {
    color: 'rgba(255, 205, 115, 0.28)',
    radius: 0.6,
    anchor: [0.5, 0.45],
    glows: [[21, 26, 6, 5, '#f59e0b', '#fef08a']],
  },
  watermill: {
    color: 'rgba(255, 205, 115, 0.28)',
    radius: 0.6,
    anchor: [0.44, 0.54],
    glows: [[16, 23, 5, 5, '#f59e0b', '#fef08a']],
  },
  siege_workshop: {
    color: 'rgba(251, 146, 60, 0.34)',
    radius: 0.68,
    anchor: [0.5, 0.62],
    glows: [[18, 28, 8, 5, '#ea580c', '#fed7aa']],
  },
};

/**
 * Renders DN3 emissive night light overlays (crisp pixel windows/forge/torches + soft radial halo)
 * over active non-constructing buildings during twilight & night hours.
 *
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} building
 * @param {number} dx
 * @param {number} dy
 * @param {number} w
 * @param {number} h
 * @param {number} glowStrength
 */
export function drawBuildingNightLightOverlay(ctx, building, dx, dy, w, h, glowStrength) {
  if (!building || building.status === 'constructing' || glowStrength <= 0.01) return;
  const spec = BUILDING_LIGHT_SPECS[building.buildingId];
  if (!spec) return;

  // Draw crisp glowing pixel windows/forge/flames scaled from 48x48 building coordinates
  if (w >= 14 && glowStrength >= 0.45) {
    const sx = w / 48;
    const sy = h / 48;
    ctx.save();
    ctx.globalAlpha = Math.min(1, (glowStrength - 0.3) * 1.45);
    for (const [gx, gy, gw, gh, cOuter, cInner] of spec.glows) {
      ctx.fillStyle = cOuter;
      ctx.fillRect(Math.floor(dx + gx * sx), Math.floor(dy + gy * sy), Math.max(1, Math.ceil(gw * sx)), Math.max(1, Math.ceil(gh * sy)));
      ctx.fillStyle = cInner;
      ctx.fillRect(
        Math.floor(dx + (gx + 1) * sx),
        Math.floor(dy + (gy + 1) * sy),
        Math.max(1, Math.ceil(Math.max(1, gw - 2) * sx)),
        Math.max(1, Math.ceil(Math.max(1, gh - 2) * sy)),
      );
    }
    ctx.restore();
  }

  // Additive radial halo spilling softly onto surrounding tiles
  if (typeof ctx.createRadialGradient === 'function') {
    const cx = dx + spec.anchor[0] * w;
    const cy = dy + spec.anchor[1] * h;
    const r = Math.max(6, spec.radius * Math.max(w, h));
    const innerColor = spec.color.replace(/[\d.]+\)$/, (m) => `${(parseFloat(m) * glowStrength).toFixed(3)})`);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(cx, cy, Math.max(1, r * 0.05), cx, cy, r);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.restore();
  }
}
