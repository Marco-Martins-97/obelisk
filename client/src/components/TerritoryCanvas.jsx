import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BUILDINGS,
  getBuildingAoePreview,
  getCityZoneTileCount,
  getExploredBounds,
  getTileRemainingResources,
  getWatchtowerTileDefense,
  isTileInCityZone,
  normalizedTempToCelsius,
} from '@obelisk/shared';
import { BUILDING_COLORS, getDevTileColor } from '../utils/mapColors.js';
import {
  clampPanOffsets,
  getViewportForBounds,
  getVisibleTileRange,
  screenToTile,
  zoomAtPoint,
} from '../utils/mapViewport.js';
import {
  aggregateTerritoryTileOverlays,
  drawAtlasSprite,
  drawBuildingNightLightOverlay,
  drawCityWallEdges,
  drawStackedOverlayBadges,
  getDayNightLightingState,
  resolveBuildingSpriteKey,
  resolveExcavationSpriteKey,
  resolveForestSpriteKey,
  resolveNightTerrainKey,
  subscribeSpritesReady,
} from '../utils/spriteAtlas.js';
import { drawGameplayMarker, drawSurfaceTile } from '../utils/tileSprites.js';

const CANVAS_SIZE = 672;
const MAX_TILE_SIZE = 72;

const AOE_OVERLAY_STYLES = {
  timber_camp: { fill: 'rgba(16, 185, 129, 0.24)', stroke: '#34d399' },
  quarry: { fill: 'rgba(148, 163, 184, 0.26)', stroke: '#e2e8f0' },
  mine: { fill: 'rgba(245, 158, 11, 0.24)', stroke: '#fbbf24' },
  clay_pit: { fill: 'rgba(249, 115, 22, 0.24)', stroke: '#fb923c' },
  farm: { fill: 'rgba(132, 204, 22, 0.20)', stroke: '#a3e635' },
  watchtower: { fill: 'rgba(56, 189, 248, 0.22)', stroke: '#38bdf8' },
};

/**
 * Computes initial viewport fitting explored bounds (if fog enabled) or full MxM territory.
 *
 * @param {number} gridSize
 * @param {Uint8Array | null} territoryFog
 * @param {boolean} showFog
 * @returns {{ tileSize: number, offsetX: number, offsetY: number }} Viewport state.
 */
function getInitialViewport(gridSize, territoryFog, showFog) {
  const minTileSize = CANVAS_SIZE / gridSize;
  if (showFog && territoryFog) {
    return getViewportForBounds({
      bounds: getExploredBounds(territoryFog, gridSize),
      canvasWidth: CANVAS_SIZE,
      canvasHeight: CANVAS_SIZE,
      gridSize,
      minTileSize,
      maxTileSize: MAX_TILE_SIZE,
      paddingTiles: 1,
    });
  }
  return { tileSize: minTileSize, offsetX: 0, offsetY: 0 };
}

/**
 * Interactive HTML5 Canvas renderer for the MxM Territory map with optional Fog of War,
 * auto-zoom onto explored bounds, building overlays, left-click inspection, and right-click menus.
 *
 * @param {object} props
 * @param {{ size: number, biome: string, rockType: string, tiles: Array<object> }} props.territory
 * @param {'gameplay' | 'dev'} props.viewMode
 * @param {string} props.devLayer
 * @param {boolean} props.highlightUnbuildable
 * @param {Uint8Array | null} [props.territoryFog=null]
 * @param {boolean} [props.showFog=true]
 * @param {boolean} [props.coordsOnlyTooltip=false]
 * @param {Array<object>} [props.buildings=[]]
 * @param {boolean} [props.isCapital=false]
 * @param {{ tier?: number, level?: number } | null} [props.wall=null]
 * @param {Array<object>} [props.activeTasks=[]]
 * @param {{ x: number, y: number } | null} [props.selectedTileCoords=null]
 * @param {{ buildingId: string, tier?: number, x: number, y: number, mode?: 'existing' | 'preview' } | null} [props.aoePreview=null]
 * @param {(tile: object | null) => void} props.onHoverSubTile
 * @param {(building: object) => void} [props.onSelectBuilding]
 * @param {(payload: { x: number, y: number, tile: object, clientX: number, clientY: number }) => void} [props.onOpenTileMenu]
 * @param {() => void} [props.onSwitchToContinent]
 * @returns {import('react').JSX.Element}
 */
export default function TerritoryCanvas({
  territory,
  viewMode,
  devLayer,
  highlightUnbuildable,
  territoryFog = null,
  showFog = true,
  coordsOnlyTooltip = false,
  buildings = [],
  isCapital = false,
  wall = null,
  tileDetails = {},
  activeTasks = [],
  calendar = null,
  selectedTileCoords = null,
  aoePreview = null,
  onHoverSubTile,
  onSelectBuilding,
  onOpenTileMenu,
  onSwitchToContinent,
}) {
  const canvasRef = useRef(null);
  const dragRef = useRef({ active: false, moved: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const minTileSize = CANVAS_SIZE / territory.size;
  const centerCoord = Math.floor(territory.size / 2);
  const [manualViewport, setManualViewport] = useState(null);
  const [hoveredTile, setHoveredTile] = useState(null);
  const [spriteTick, setSpriteTick] = useState(0);

  useEffect(() => subscribeSpritesReady(() => setSpriteTick((t) => t + 1)), []);

  const mainBuilding = useMemo(
    () => buildings.find((b) => b.buildingId === 'main'),
    [buildings],
  );
  const effectiveMainTier = mainBuilding?.tier ?? 1;

  const exploredBounds = useMemo(
    () => (showFog && territoryFog ? getExploredBounds(territoryFog, territory.size) : null),
    [showFog, territoryFog, territory.size],
  );

  // When no manual pan/zoom override is active, fit viewport automatically to explored bounds.
  const viewport = useMemo(() => {
    if (manualViewport) return manualViewport;
    return getInitialViewport(territory.size, territoryFog, showFog);
  }, [manualViewport, territory.size, territoryFog, showFog]);

  const buildingByCoord = useMemo(() => {
    const map = new Map();
    for (const b of buildings) {
      map.set(`${b.x},${b.y}`, b);
    }
    return map;
  }, [buildings]);

  const activeAoeTarget = useMemo(() => {
    if (aoePreview?.mode === 'preview') {
      return aoePreview;
    }
    if (hoveredTile) {
      const idx = hoveredTile.y * territory.size + hoveredTile.x;
      const shrouded = showFog && territoryFog && territoryFog[idx] !== 1;
      if (!shrouded) {
        const hoveredBld = buildingByCoord.get(`${hoveredTile.x},${hoveredTile.y}`);
        if (hoveredBld && BUILDINGS[hoveredBld.buildingId]?.aoeByTier) {
          return {
            buildingId: hoveredBld.buildingId,
            tier: hoveredBld.tier ?? BUILDINGS[hoveredBld.buildingId].tier,
            x: hoveredBld.x,
            y: hoveredBld.y,
            mode: 'existing',
          };
        }
      }
    }
    return aoePreview;
  }, [aoePreview, hoveredTile, territory.size, showFog, territoryFog, buildingByCoord]);

  const activeAoe = useMemo(() => {
    if (!activeAoeTarget) return null;
    return getBuildingAoePreview({
      buildingId: activeAoeTarget.buildingId,
      tier: activeAoeTarget.tier,
      x: activeAoeTarget.x,
      y: activeAoeTarget.y,
      territory,
    });
  }, [activeAoeTarget, territory]);

  const territoryBaseline = useMemo(() => {
    const count = territory.tiles.length || 1;
    let e = 0;
    let t = 0;
    let m = 0;
    for (const tile of territory.tiles) {
      e += tile.elevation;
      t += tile.temperature;
      m += tile.moisture;
    }
    return { elevation: e / count, temperature: t / count, moisture: m / count };
  }, [territory.tiles]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

    const { startX, endX, startY, endY } = getVisibleTileRange({
      offsetX: viewport.offsetX,
      offsetY: viewport.offsetY,
      tileSize: viewport.tileSize,
      canvasWidth: CANVAS_SIZE,
      canvasHeight: CANVAS_SIZE,
      gridSize: territory.size,
      padding: 1,
    });

    const { tileSize, offsetX, offsetY } = viewport;
    const isExcavationAoeActive =
      Boolean(activeAoe) &&
      (activeAoe.buildingId === 'quarry' ||
        activeAoe.buildingId === 'mine' ||
        activeAoe.buildingId === 'clay_pit');
    const excavationOverlayKeys = isExcavationAoeActive
      ? new Set(activeAoe.coords.map((pt) => `${pt.x},${pt.y}`))
      : null;
    const lighting = viewMode === 'gameplay' ? getDayNightLightingState(calendar) : null;
    const useNightTerrain = Boolean(lighting?.useNightTerrain);
    const litBuildings = [];
    const deferredBadges = [];

    for (let y = startY; y <= endY; y += 1) {
      const dy = Math.floor(offsetY + y * tileSize);
      const nextDy = Math.floor(offsetY + (y + 1) * tileSize);
      const h = Math.max(1, nextDy - dy);

      for (let x = startX; x <= endX; x += 1) {
        const dx = Math.floor(offsetX + x * tileSize);
        const nextDx = Math.floor(offsetX + (x + 1) * tileSize);
        const w = Math.max(1, nextDx - dx);

        const idx = y * territory.size + x;
        const isShrouded = showFog && territoryFog && territoryFog[idx] !== 1;

        if (isShrouded) {
          if (!drawAtlasSprite(ctx, 'terrain', 'fog', dx, dy, w, h)) {
            ctx.fillStyle = '#090e1a';
            ctx.fillRect(dx, dy, w, h);
          }
          ctx.strokeStyle = '#1e293b';
          ctx.lineWidth = 1;
          ctx.strokeRect(dx, dy, w, h);
          if (selectedTileCoords && selectedTileCoords.x === x && selectedTileCoords.y === y) {
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 1;
            ctx.strokeRect(dx + 0.5, dy + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
          }
          continue;
        }

        const subTile = territory.tiles[idx];
        const tileDetail = tileDetails?.[`${x},${y}`] ?? null;
        const building = buildingByCoord.get(`${x},${y}`);

        if (viewMode === 'gameplay') {
          const groundBiome =
            territory.biome === 'temperate_forest' ||
            territory.biome === 'taiga' ||
            territory.biome === 'tropical_forest'
              ? `ground_${territory.biome}`
              : territory.biome;
          const surfaceKey = subTile.isWater ? subTile.waterType : groundBiome;
          const surfaceSpriteKey = resolveNightTerrainKey(surfaceKey, useNightTerrain);
          if (!drawAtlasSprite(ctx, 'terrain', surfaceSpriteKey, dx, dy, w, h)) {
            drawSurfaceTile(ctx, surfaceKey, dx, dy, Math.max(w, h));
          }

          const forestKey = resolveForestSpriteKey(territory.biome, subTile, tileDetail);
          if (forestKey) {
            const forestSpriteKey = resolveNightTerrainKey(forestKey, useNightTerrain);
            if (!drawAtlasSprite(ctx, 'terrain', forestSpriteKey, dx, dy, w, h)) {
              if (!forestKey.endsWith('_zero')) {
                drawGameplayMarker(ctx, 'timber', dx, dy, Math.max(w, h));
              }
            }
          }

          if (!building && excavationOverlayKeys?.has(`${x},${y}`)) {
            const excavationKey = resolveExcavationSpriteKey(
              subTile,
              tileDetail,
              activeAoe?.buildingId ?? null,
              activeAoe?.tier ?? null,
            );
            if (excavationKey) {
              drawAtlasSprite(ctx, 'terrain', excavationKey, dx, dy, w, h);
            }
          }
        } else {
          const enriched = {
            ...subTile,
            biome: territory.biome,
            rockType: territory.rockType,
            tileDetail: tileDetails?.[`${x},${y}`],
          };
          ctx.fillStyle = getDevTileColor(enriched, devLayer, {
            scale: devLayer === 'moisture' ? 1 : 10,
            baseline: territoryBaseline,
          });
          ctx.fillRect(dx, dy, w, h);

          if (highlightUnbuildable && !subTile.buildable) {
            ctx.fillStyle = 'rgba(220, 38, 38, 0.6)';
            ctx.fillRect(dx, dy, w, h);
          }
        }

        const inCityZone = isTileInCityZone({
          x,
          y,
          buildings,
          mainTier: effectiveMainTier,
          isCapital,
          centerX: centerCoord,
          centerY: centerCoord,
        });
        const hasWatchtowerAura = getWatchtowerTileDefense(buildings, x, y) > 0;

        if (inCityZone || hasWatchtowerAura) {
          ctx.fillStyle = 'rgba(251, 191, 36, 0.18)';
          ctx.fillRect(dx, dy, w, h);
        }

        // Draw placed building sprite (with constructing & Crop/Orchard states) or clean fallback badge
        if (building) {
          const spriteKey = resolveBuildingSpriteKey(building, tileDetail);
          const drewSprite = drawAtlasSprite(ctx, 'buildings', spriteKey, dx, dy, w, h);
          if (!drewSprite) {
            const meta = BUILDING_COLORS[building.buildingId] ?? { fill: '#e2e8f0', badge: 'B' };
            const pad = Math.max(2, Math.floor(Math.min(w, h) * 0.14));
            ctx.fillStyle = building.status === 'constructing' ? 'rgba(245, 158, 11, 0.45)' : meta.fill;
            ctx.fillRect(dx + pad, dy + pad, Math.max(2, w - pad * 2), Math.max(2, h - pad * 2));
            ctx.strokeStyle = building.status === 'constructing' ? '#fbbf24' : '#020617';
            ctx.lineWidth = 2;
            ctx.strokeRect(dx + pad, dy + pad, Math.max(2, w - pad * 2), Math.max(2, h - pad * 2));

            if (w >= 14) {
              ctx.fillStyle = building.status === 'constructing' ? '#fef3c7' : '#020617';
              ctx.font = `bold ${Math.max(8, Math.floor(w * 0.28))}px monospace`;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              const label = building.status === 'constructing' ? 'BLD' : meta.badge;
              ctx.fillText(label, dx + w / 2, dy + h / 2);
            }
          }
        }

        // Outline outer City perimeter with crenellated pixel-art City Wall edges by Wall Tier
        if (inCityZone && wall && (wall.level ?? 0) > 0) {
          const wallTier = wall.tier ?? 2;
          const isCityAt = (tx, ty) =>
            isTileInCityZone({
              x: tx,
              y: ty,
              buildings,
              mainTier: effectiveMainTier,
              isCapital,
              centerX: centerCoord,
              centerY: centerCoord,
            });
          drawCityWallEdges(ctx, dx, dy, w, h, wallTier, {
            N: !isCityAt(x, y - 1),
            S: !isCityAt(x, y + 1),
            W: !isCityAt(x - 1, y),
            E: !isCityAt(x + 1, y),
          });
        }

        // Apply DN3 atmospheric Dawn/Dusk/Night tint pass over gameplay tiles before emissive lights & badges
        if (lighting?.tintColor) {
          ctx.fillStyle = lighting.tintColor;
          ctx.fillRect(dx, dy, w, h);
        }
        if (lighting && lighting.glowStrength > 0.01 && building && building.status === 'active') {
          litBuildings.push({ building, dx, dy, w, h });
        }

        // Defer stackable active dispatch & plot status badges so they stay bright above night lighting
        const tileBadges = aggregateTerritoryTileOverlays({
          x,
          y,
          building,
          tileDetail,
          activeTasks,
          calendar,
          territory,
          tileDetails,
        });
        if (tileBadges.length > 0) {
          deferredBadges.push({ tileBadges, dx, dy, w, h });
        }

        if (selectedTileCoords && selectedTileCoords.x === x && selectedTileCoords.y === y) {
          ctx.strokeStyle = '#000000';
          ctx.lineWidth = 1;
          ctx.strokeRect(dx + 0.5, dy + 0.5, Math.max(1, w - 1), Math.max(1, h - 1));
        }
      }
    }

    // DN3 emissive window/forge/hearth glows + soft additive halos spilling across neighboring tiles
    if (lighting && lighting.glowStrength > 0.01) {
      for (const entry of litBuildings) {
        drawBuildingNightLightOverlay(
          ctx,
          entry.building,
          entry.dx,
          entry.dy,
          entry.w,
          entry.h,
          lighting.glowStrength,
        );
      }
    }

    // Render deferred action/status badges crisply above night tint & lighting halos
    for (const entry of deferredBadges) {
      drawStackedOverlayBadges(ctx, entry.tileBadges, entry.dx, entry.dy, entry.w, entry.h);
    }

    // Draw contextual AoE overlay (hovering/selected AoE building or Build menu hover preview)
    if (activeAoe && activeAoe.coords.length > 0) {
      const style = AOE_OVERLAY_STYLES[activeAoe.buildingId] ?? {
        fill: 'rgba(56, 189, 248, 0.22)',
        stroke: '#38bdf8',
      };
      const maskSet = new Set(activeAoe.coords.map((pt) => `${pt.x},${pt.y}`));
      const borderWidth = Math.max(2, Math.floor(Math.min(tileSize, tileSize) * 0.1));

      for (const pt of activeAoe.coords) {
        if (pt.x < startX || pt.x > endX || pt.y < startY || pt.y > endY) continue;
        const dx = Math.floor(offsetX + pt.x * tileSize);
        const dy = Math.floor(offsetY + pt.y * tileSize);
        const nextDx = Math.floor(offsetX + (pt.x + 1) * tileSize);
        const nextDy = Math.floor(offsetY + (pt.y + 1) * tileSize);
        const w = Math.max(1, nextDx - dx);
        const h = Math.max(1, nextDy - dy);

        const isEligible = activeAoe.eligibleKeys.has(`${pt.x},${pt.y}`);
        ctx.fillStyle = isEligible ? style.fill : 'rgba(239, 68, 68, 0.14)';
        ctx.fillRect(dx, dy, w, h);

        ctx.fillStyle = style.stroke;
        if (!maskSet.has(`${pt.x},${pt.y - 1}`)) ctx.fillRect(dx, dy, w, borderWidth);
        if (!maskSet.has(`${pt.x},${pt.y + 1}`)) ctx.fillRect(dx, dy + h - borderWidth, w, borderWidth);
        if (!maskSet.has(`${pt.x - 1},${pt.y}`)) ctx.fillRect(dx, dy, borderWidth, h);
        if (!maskSet.has(`${pt.x + 1},${pt.y}`)) ctx.fillRect(dx + w - borderWidth, dy, borderWidth, h);
      }
    }
  }, [
    territory,
    viewMode,
    devLayer,
    highlightUnbuildable,
    territoryFog,
    showFog,
    coordsOnlyTooltip,
    buildings,
    isCapital,
    effectiveMainTier,
    centerCoord,
    wall,
    tileDetails,
    buildingByCoord,
    activeTasks,
    calendar,
    selectedTileCoords,
    activeAoe,
    viewport,
    territoryBaseline,
    spriteTick,
  ]);

  const toCoords = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = rect.width > 0 ? CANVAS_SIZE / rect.width : 1;
    const scaleY = rect.height > 0 ? CANVAS_SIZE / rect.height : 1;
    return screenToTile({
      clientX: rect.left + (e.clientX - rect.left) * scaleX,
      clientY: rect.top + (e.clientY - rect.top) * scaleY,
      rect: { left: rect.left, top: rect.top },
      offsetX: viewport.offsetX,
      offsetY: viewport.offsetY,
      tileSize: viewport.tileSize,
      gridSize: territory.size,
    });
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const onNativeWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rect = canvas.getBoundingClientRect();
      const anchorX = rect.width > 0 ? ((e.clientX - rect.left) / rect.width) * CANVAS_SIZE : e.clientX;
      const anchorY = rect.height > 0 ? ((e.clientY - rect.top) / rect.height) * CANVAS_SIZE : e.clientY;

      const factor = e.deltaY < 0 ? 1.2 : 0.85;
      const nextTileSize = Math.max(
        minTileSize,
        Math.min(MAX_TILE_SIZE, Math.round(viewport.tileSize * factor * 100) / 100),
      );
      if (nextTileSize === viewport.tileSize) return;

      const nextOffsets = zoomAtPoint({
        prevTileSize: viewport.tileSize,
        nextTileSize,
        offsetX: viewport.offsetX,
        offsetY: viewport.offsetY,
        anchorX,
        anchorY,
        canvasWidth: CANVAS_SIZE,
        canvasHeight: CANVAS_SIZE,
        gridSize: territory.size,
      });
      setManualViewport({ tileSize: nextTileSize, ...nextOffsets });
    };
    canvas.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onNativeWheel);
  }, [viewport, minTileSize, territory.size]);

  const handleMouseMove = (e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    const scaleX = rect.width > 0 ? CANVAS_SIZE / rect.width : 1;
    const scaleY = rect.height > 0 ? CANVAS_SIZE / rect.height : 1;

    if (dragRef.current.active) {
      const dx = (e.clientX - dragRef.current.startX) * scaleX;
      const dy = (e.clientY - dragRef.current.startY) * scaleY;
      if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
        dragRef.current.moved = true;
      }
      const clamped = clampPanOffsets({
        offsetX: dragRef.current.origX + dx,
        offsetY: dragRef.current.origY + dy,
        tileSize: viewport.tileSize,
        canvasWidth: CANVAS_SIZE,
        canvasHeight: CANVAS_SIZE,
        gridSize: territory.size,
      });
      setManualViewport({
        tileSize: viewport.tileSize,
        ...clamped,
      });
      return;
    }

    const coords = toCoords(e);
    const found = coords ? territory.tiles[coords.y * territory.size + coords.x] : null;
    setHoveredTile(found);
    onHoverSubTile?.(found);
  };

  const handleMouseUp = (e) => {
    const wasDrag = dragRef.current.moved;
    const wasLeftButton = e.button === 0;
    dragRef.current.active = false;
    if (wasDrag || !wasLeftButton) return;

    const coords = toCoords(e);
    if (!coords) return;
    const idx = coords.y * territory.size + coords.x;
    const isShrouded = showFog && territoryFog && territoryFog[idx] !== 1;
    if (isShrouded) return;

    const building = buildingByCoord.get(`${coords.x},${coords.y}`);
    if (building) {
      onSelectBuilding?.(building);
    }
  };

  const handleContextMenu = (e) => {
    e.preventDefault();
    const coords = toCoords(e);
    if (!coords) return;
    const tile = territory.tiles[coords.y * territory.size + coords.x];
    onOpenTileMenu?.({
      x: coords.x,
      y: coords.y,
      tile,
      clientX: e.clientX,
      clientY: e.clientY,
    });
  };

  const hoveredShrouded =
    hoveredTile &&
    showFog &&
    territoryFog &&
    territoryFog[hoveredTile.y * territory.size + hoveredTile.x] !== 1;

  return (
    <section className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-3">
          <h2 className="font-semibold text-slate-200">
            Territory ({territory.size}×{territory.size})
          </h2>
          {exploredBounds && (
            <span className="font-mono text-[11px] text-amber-300">
              Explored: {exploredBounds.exploredCount}/{territory.size * territory.size}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-slate-400">
          <span className="hidden sm:inline">Left-click building · Right-click tile</span>
          {onSwitchToContinent && (
            <button
              type="button"
              onClick={onSwitchToContinent}
              className="rounded border border-amber-500/60 bg-amber-500/15 px-2.5 py-0.5 font-semibold text-amber-300 hover:bg-amber-500/25"
            >
              Continent Map
            </button>
          )}
          <button
            type="button"
            onClick={() => setManualViewport(null)}
            className="rounded border border-slate-700 px-2 py-0.5 text-slate-200 hover:bg-slate-800"
          >
            {showFog && territoryFog ? 'Fit Explored' : 'Reset View'}
          </button>
          <button
            type="button"
            onClick={() => setManualViewport({ tileSize: minTileSize, offsetX: 0, offsetY: 0 })}
            className="rounded border border-slate-700 px-2 py-0.5 text-slate-200 hover:bg-slate-800"
          >
            Fit All
          </button>
        </div>
      </div>

      <div className="flex justify-center">
        <div className="relative w-fit max-w-full overflow-hidden rounded-lg border border-slate-800 bg-slate-950">
          <canvas
            ref={canvasRef}
            width={CANVAS_SIZE}
            height={CANVAS_SIZE}
            aria-label="Territory Map Canvas"
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              dragRef.current = {
                active: true,
                moved: false,
                startX: e.clientX,
                startY: e.clientY,
                origX: viewport.offsetX,
                origY: viewport.offsetY,
              };
            }}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onContextMenu={handleContextMenu}
            onMouseLeave={() => {
              dragRef.current.active = false;
              setHoveredTile(null);
              onHoverSubTile?.(null);
            }}
            className="block aspect-square w-full max-w-[672px] cursor-crosshair select-none overscroll-contain"
          />

          {hoveredTile && (
            <div className="pointer-events-none absolute bottom-2 left-2 rounded-md border border-slate-700 bg-slate-950/90 px-2.5 py-1.5 font-mono text-[11px] text-slate-200 shadow">
              ({hoveredTile.x}, {hoveredTile.y})
              {!coordsOnlyTooltip && !hoveredShrouded && (
                <>
                  {isTileInCityZone({
                    x: hoveredTile.x,
                    y: hoveredTile.y,
                    buildings,
                    mainTier: effectiveMainTier,
                    isCapital,
                    centerX: centerCoord,
                    centerY: centerCoord,
                  }) && ` · City (${getCityZoneTileCount(effectiveMainTier, isCapital)}-tile)`}
                  {getWatchtowerTileDefense(buildings, hoveredTile.x, hoveredTile.y) > 0 &&
                    ' · Watchtower Aura'}
                  {(() => {
                    const hoveredBld = buildingByCoord.get(`${hoveredTile.x},${hoveredTile.y}`);
                    const aoeCnt = hoveredBld
                      ? BUILDINGS[hoveredBld.buildingId]?.aoeByTier?.[
                          hoveredBld.tier ?? BUILDINGS[hoveredBld.buildingId].tier
                        ]
                      : null;
                    return aoeCnt ? ` · AoE ${aoeCnt}` : '';
                  })()}
                  {hoveredTile.isWater ? ` · Water (${hoveredTile.waterType})` : ''}
                  {(() => {
                    const hoveredOverlays = aggregateTerritoryTileOverlays({
                      x: hoveredTile.x,
                      y: hoveredTile.y,
                      building: buildingByCoord.get(`${hoveredTile.x},${hoveredTile.y}`) ?? null,
                      tileDetail: tileDetails?.[`${hoveredTile.x},${hoveredTile.y}`] ?? null,
                      activeTasks,
                      calendar,
                    });
                    if (hoveredOverlays.length === 0) return null;
                    const txt = hoveredOverlays
                      .map((o) => `${o.label}${o.count > 1 ? ` ×${o.count}` : ''}`)
                      .join(' · ');
                    return ` · [${txt}]`;
                  })()}
                  {viewMode === 'dev' && (() => {
                    const rem = getTileRemainingResources(
                      hoveredTile,
                      tileDetails?.[`${hoveredTile.x},${hoveredTile.y}`],
                    );
                    const remParts = [
                      rem.woodMax > 0 ? `W:${rem.woodLeft}` : null,
                      rem.stoneMax > 0 ? `S:${rem.stoneLeft}` : null,
                      rem.clayMax > 0 ? `C:${rem.clayLeft}` : null,
                      `O:${rem.totalOreLeft}`,
                    ].filter(Boolean);
                    return (
                      <>
                        {` · E:${hoveredTile.elevation.toFixed(2)} T:${normalizedTempToCelsius(hoveredTile.temperature)}°C For:${hoveredTile.forestDensity.toFixed(2)}`}
                        {remParts.length > 0 ? ` · Rem[${remParts.join(' ')}]` : ''}
                      </>
                    );
                  })()}
                </>
              )}
              {coordsOnlyTooltip && hoveredShrouded ? ' · Fog' : ''}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
