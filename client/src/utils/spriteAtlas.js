import {
  BUILDINGS,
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
    if (plot?.status === 'paused') return 'crop_field_withered';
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
    if (plot?.status === 'paused') return 'orchard_withered';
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
 * @returns {string | null} Key inside `SPRITE_SHEETS.terrain.frames`, or null.
 */
export function resolveExcavationSpriteKey(subTile, tileDetail = null, extractorBuildingId = null) {
  if (!subTile || subTile.isWater || !subTile.buildable) {
    return null;
  }

  const rem = getTileRemainingResources(subTile, tileDetail ?? {});

  if (extractorBuildingId === 'mine') {
    if (rem.totalOreMax <= 0) return null;
    return `mine_tile_${getDepletionStage(rem.totalOreLeft, rem.totalOreMax)}`;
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
      if (plot.status === 'paused' || plot.pausedByClimate) addKind('status_withered');
      else if ((plot.plantedSlots ?? plot.survivingSlots ?? 0) > 0) addKind('status_ready');
    } else if (building.buildingId === 'orchard' && tileDetail?.orchardPlot) {
      const plot = tileDetail.orchardPlot;
      if (plot.status === 'paused' || plot.pausedByClimate) addKind('status_withered');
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
