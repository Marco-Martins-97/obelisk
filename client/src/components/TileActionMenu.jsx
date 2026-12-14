import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BUILDINGS,
  ORCHARD_TREES,
  calculateBuildingRepairCost,
  calculateLevelUpgradeCost,
  calculateRepairAllCost,
  canBuildOrUpgradeBuilding,
  canDemolishBuilding,
  getBuildingTierConfig,
  getBuildingTierUpgradeRule,
  groupBuildingRecipesByOutput,
} from '@obelisk/shared';
import CostInline from './CostInline.jsx';
import SpriteIcon from './SpriteIcon.jsx';
import { formatRealHoursHMS } from '../utils/timeFormat.js';

const MENU_MARGIN_PX = 8;
const DEFAULT_MENU_WIDTH = 288;
const DEFAULT_MENU_HEIGHT = 260;

const BUILDING_FILTER_GROUPS = Object.freeze({
  timber_camp: 'ext',
  mine: 'ext',
  quarry: 'ext',
  clay_pit: 'ext',
  well: 'ext',
  firepit: 'food',
  farm: 'food',
  crop_field: 'food',
  animal_pen: 'food',
  orchard: 'food',
  apiary: 'food',
  granary: 'food',
  port: 'food',
  kiln: 'craft',
  foundry: 'craft',
  smithy: 'craft',
  workshop: 'craft',
  windmill: 'craft',
  watermill: 'craft',
  academy: 'craft',
  house: 'infra',
  warehouse: 'infra',
  cistern: 'infra',
  stables: 'infra',
  market: 'infra',
  expedition_outpost: 'infra',
  barracks: 'mil',
  watchtower: 'mil',
});

const FILTER_TABS = Object.freeze([
  { id: 'all', label: 'All' },
  { id: 'ext', label: 'Ext' },
  { id: 'food', label: 'Food' },
  { id: 'craft', label: 'Craft' },
  { id: 'infra', label: 'Infra' },
  { id: 'mil', label: 'Mil' },
]);

/**
 * Reusable compact `[Label] [0] [-] count [+] [All]` stepper row used in both the
 * quick-dispatch view (`Gather`, `Hunt`, `Collect Water`) and the `Team` sub-menu.
 *
 * @param {object} props
 * @param {string} props.label - Action or role label.
 * @param {string} [props.accentClass='text-slate-100'] - Color class for label.
 * @param {number} props.value - Current unit count.
 * @param {number} props.min - Minimum selectable count.
 * @param {number} props.max - Maximum selectable count.
 * @param {(next: number) => void} props.onChange
 * @param {() => void} [props.onExecute] - Optional primary click handler (quick-dispatch rows).
 * @param {boolean} [props.executeDisabled=false]
 * @param {string} props.clearLabel - Accessible aria-label for clear/0 button.
 * @param {string} props.decLabel - Accessible aria-label for decrement button.
 * @param {string} props.incLabel - Accessible aria-label for increment button.
 * @param {string} props.allLabel - Accessible aria-label for all/max button.
 * @returns {import('react').JSX.Element}
 */
function UnitQuantityRow({
  label,
  icon = null,
  accentClass = 'text-slate-100',
  value,
  min,
  max,
  onChange,
  onExecute,
  executeDisabled = false,
  clearLabel,
  decLabel,
  incLabel,
  allLabel,
}) {
  return (
    <div className="flex items-center justify-between gap-1 rounded border border-slate-800 bg-slate-950/75 px-2 py-1">
      {onExecute ? (
        <button
          type="button"
          role="menuitem"
          disabled={executeDisabled}
          onClick={onExecute}
          className={`flex flex-1 items-center gap-1.5 truncate text-left font-semibold transition ${
            executeDisabled
              ? 'cursor-not-allowed text-slate-500'
              : `${accentClass} hover:underline`
          }`}
        >
          {icon && <SpriteIcon sheet="overlays" name={icon} size={14} />}
          <span>{label}</span>
        </button>
      ) : (
        <span className={`inline-flex items-center gap-1.5 truncate font-medium ${accentClass}`}>
          {icon && <SpriteIcon sheet="overlays" name={icon} size={14} />}
          <span>{label}</span>
        </span>
      )}

      <div className="flex shrink-0 items-center gap-0.5 font-mono text-[10px]">
        <button
          type="button"
          aria-label={clearLabel}
          disabled={value <= min}
          onClick={() => onChange(min)}
          className="rounded border border-slate-700 px-1 py-0.5 text-slate-300 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          0
        </button>
        <button
          type="button"
          aria-label={decLabel}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
          className="rounded border border-slate-700 px-1.5 py-0.5 text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          -
        </button>
        <span className="w-4 text-center text-slate-100">{value}</span>
        <button
          type="button"
          aria-label={incLabel}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
          className="rounded border border-slate-700 px-1.5 py-0.5 text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          +
        </button>
        <button
          type="button"
          aria-label={allLabel}
          disabled={value >= max}
          onClick={() => onChange(max)}
          className="rounded border border-slate-700 px-1 py-0.5 text-amber-300 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          All
        </button>
      </div>
    </div>
  );
}

/**
 * Compact Preview-3 right-click tile command menu with single-view sub-menu navigation
 * (`Quick` default -> `Build` / `Team` / `Intel` / `Building`), tier selector (`T1..T5`),
 * AoE hover preview hooks, and dynamic viewport clamping + auto-flip so bottom menus never clip.
 *
 * @param {object} props
 * @param {{ x: number, y: number, tile: object, clientX: number, clientY: number }} props.menuState
 * @param {Array<{ building: object, status: 'ready' | 'grey' | 'red', reason: string | null }>} props.buildingOptions
 * @param {{ gatherer: number, hunter: number, builder: number, prospector?: number }} props.freeUnits
 * @param {boolean} props.isExplored
 * @param {boolean} [props.isAbandoned=false]
 * @param {object | null} [props.prospectionReport=null]
 * @param {number | null} [props.selectedBuildTier=null]
 * @param {(tier: number | null) => void} [props.onSelectBuildTier]
 * @param {(preview: object | null) => void} [props.onHoverBuildPreview]
 * @param {() => void} props.onClose
 * @param {(action: string, units: object) => void} props.onDispatchAction
 * @param {(buildingId: string, targetTier?: number | null) => void} props.onBuildBuilding
 * @param {() => void} [props.onProspect]
 * @returns {import('react').JSX.Element}
 */
export default function TileActionMenu({
  menuState,
  buildingOptions,
  buildingOnTile = null,
  villageState = null,
  speedFactor = null,
  inventory = {},
  freeUnits,
  isExplored,
  isAbandoned = false,
  prospectionReport = null,
  selectedBuildTier = null,
  onSelectBuildTier,
  onHoverBuildPreview,
  onClose,
  onDispatchAction,
  onBuildBuilding,
  onProspect,
  onOpenBuilding,
  onRepairBuilding,
  onRepairAllBuildings,
  onUpgradeBuilding,
  onUpgradeBuildingTier,
  onDemolishBuilding,
  onQuickCraft,
  onQuickHarvest,
}) {
  const activeSpeed = speedFactor ?? villageState?.speedFactor ?? 6;
  const effPenalty = villageState?.efficiencyPenalty ?? 0;
  const menuRef = useRef(null);

  const tileKey = `${menuState.x},${menuState.y},${buildingOnTile?.instanceId ?? 'empty'}`;
  const [prevTileKey, setPrevTileKey] = useState(tileKey);
  const [activeView, setActiveView] = useState(() => (buildingOnTile ? 'building' : 'quick'));
  const [buildFilter, setBuildFilter] = useState('all');
  const [hoveredBuildingId, setHoveredBuildingId] = useState(null);
  const [confirmDestroy, setConfirmDestroy] = useState(false);
  const [menuBounds, setMenuBounds] = useState({
    width: DEFAULT_MENU_WIDTH,
    height: DEFAULT_MENU_HEIGHT,
  });

  if (prevTileKey !== tileKey) {
    setPrevTileKey(tileKey);
    setActiveView(buildingOnTile ? 'building' : 'quick');
    setBuildFilter('all');
    setHoveredBuildingId(null);
    setConfirmDestroy(false);
  }

  const [quickG, setQuickG] = useState(() => (freeUnits.gatherer > 0 ? 1 : 0));
  const [quickH, setQuickH] = useState(() => (freeUnits.hunter > 0 ? 1 : 0));
  const [quickW, setQuickW] = useState(() =>
    freeUnits.gatherer + freeUnits.hunter > 0 ? 1 : 0,
  );

  const [teamG, setTeamG] = useState(() => (freeUnits.gatherer > 0 ? 1 : 0));
  const [teamH, setTeamH] = useState(() => (freeUnits.hunter > 0 ? 1 : 0));
  const [teamW, setTeamW] = useState(0);

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        onHoverBuildPreview?.(null);
        onClose();
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onHoverBuildPreview?.(null);
        onClose();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose, onHoverBuildPreview]);

  useEffect(() => {
    if (activeView !== 'build') {
      onHoverBuildPreview?.(null);
    }
    return () => onHoverBuildPreview?.(null);
  }, [activeView, onHoverBuildPreview]);

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return undefined;
    const syncSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setMenuBounds((prev) =>
          Math.abs(prev.width - rect.width) > 1 || Math.abs(prev.height - rect.height) > 1
            ? { width: rect.width, height: rect.height }
            : prev,
        );
      }
    };
    syncSize();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const obs = new ResizeObserver(syncSize);
    obs.observe(el);
    return () => obs.disconnect();
  }, [activeView, buildFilter, buildingOptions.length, prospectionReport]);

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const clampedLeft = Math.max(
    MENU_MARGIN_PX,
    Math.min(vw - menuBounds.width - MENU_MARGIN_PX, menuState.clientX),
  );
  const preferredTop =
    menuState.clientY + menuBounds.height + MENU_MARGIN_PX <= vh
      ? menuState.clientY
      : menuState.clientY - menuBounds.height - MENU_MARGIN_PX;
  const clampedTop = Math.max(
    MENU_MARGIN_PX,
    Math.min(vh - menuBounds.height - MENU_MARGIN_PX, preferredTop),
  );

  const isWaterTile = Boolean(menuState.tile?.isWater);
  const totalFreeWaterPool = freeUnits.gatherer + freeUnits.hunter;

  const safeQuickG = Math.max(0, Math.min(freeUnits.gatherer, quickG));
  const safeQuickH = Math.max(0, Math.min(freeUnits.hunter, quickH));
  const safeQuickW = Math.max(0, Math.min(totalFreeWaterPool, quickW));

  const safeTeamG = Math.max(0, Math.min(freeUnits.gatherer, teamG));
  const safeTeamH = Math.max(0, Math.min(freeUnits.hunter, teamH));
  const maxTeamWater = Math.max(0, totalFreeWaterPool - safeTeamG - safeTeamH);
  const safeTeamW = isWaterTile ? Math.max(0, Math.min(maxTeamWater, teamW)) : 0;
  const totalTeam = safeTeamG + safeTeamH + safeTeamW;
  const teamSpeed = safeTeamG > 0 || safeTeamW > 0 ? 5 : safeTeamH > 0 ? 6 : 0;

  const mainBuilding = villageState?.buildings?.find((b) => b.buildingId === 'main') ?? null;
  const currentMainTier = mainBuilding?.tier ?? 1;
  const activeTierPill = selectedBuildTier ?? currentMainTier;

  const filteredBuildOptions = useMemo(() => {
    if (buildFilter === 'all') return buildingOptions;
    return buildingOptions.filter(
      (opt) => (BUILDING_FILTER_GROUPS[opt.building.id] ?? 'infra') === buildFilter,
    );
  }, [buildingOptions, buildFilter]);

  const inspectedOption =
    filteredBuildOptions.find((opt) => opt.building.id === hoveredBuildingId) ??
    filteredBuildOptions.find((opt) => opt.status !== 'ready') ??
    filteredBuildOptions[0] ??
    null;

  const navigateView = (nextView) => {
    if (nextView !== 'build') {
      onHoverBuildPreview?.(null);
    }
    setActiveView(nextView);
  };

  const triggerBuildHoverPreview = (option) => {
    setHoveredBuildingId(option.building.id);
    if (option.building.aoeTiles) {
      onHoverBuildPreview?.({
        buildingId: option.building.id,
        tier: option.building.selectedTier ?? currentMainTier,
        x: menuState.x,
        y: menuState.y,
        mode: 'preview',
      });
    } else {
      onHoverBuildPreview?.(null);
    }
  };

  const renderHeader = () => {
    const terrainLabel = menuState.tile?.isWater
      ? 'Water'
      : menuState.tile?.forestDensity >= 0.45
        ? 'Forest'
        : 'Land';
    return (
      <div className="mb-1.5 flex items-center justify-between gap-2 border-b border-slate-800 px-0.5 pb-1 font-mono text-[11px]">
        <div className="flex min-w-0 items-center gap-1.5 truncate text-amber-300">
          <span className="truncate">
            Tile ({menuState.x}, {menuState.y}) · {terrainLabel}
          </span>
          <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] text-slate-300">
            G:{freeUnits.gatherer} H:{freeUnits.hunter} B:{freeUnits.builder}
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            onHoverBuildPreview?.(null);
            onClose();
          }}
          className="rounded px-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          aria-label="Close action menu"
        >
          ✕
        </button>
      </div>
    );
  };

  const renderBuildingView = () => {
    if (!buildingOnTile) return null;
    const bDef = BUILDINGS[buildingOnTile.buildingId];
    const bTier = buildingOnTile.tier ?? bDef?.tier ?? 1;
    const bTierCfg = getBuildingTierConfig(buildingOnTile.buildingId, bTier);
    const isTestMode = Boolean(villageState?.testMode);
    const cond = Math.round(buildingOnTile.condition ?? 100);
    const repairCost = calculateBuildingRepairCost(buildingOnTile);
    const needsRepair =
      buildingOnTile.status === 'active' &&
      ((buildingOnTile.condition ?? 100) < 100 || Object.keys(repairCost).length > 0);
    const canAffordRepair =
      needsRepair &&
      (isTestMode ||
        (Object.keys(repairCost).length > 0 &&
          Object.entries(repairCost).every(([id, q]) => (inventory[id] ?? 0) >= q)));

    const repairAllCost =
      buildingOnTile.buildingId === 'main' && villageState?.buildings
        ? calculateRepairAllCost(villageState.buildings)
        : {};
    const hasDamagedAll =
      buildingOnTile.buildingId === 'main' &&
      ((villageState?.buildings ?? []).some(
        (b) => b.status === 'active' && (b.condition ?? 100) < 100,
      ) ||
        Object.keys(repairAllCost).length > 0);
    const canAffordRepairAll =
      hasDamagedAll &&
      (isTestMode ||
        (Object.keys(repairAllCost).length > 0 &&
          Object.entries(repairAllCost).every(([id, q]) => (inventory[id] ?? 0) >= q)));

    const mainBld =
      villageState?.buildings?.find((b) => b.buildingId === 'main') ?? buildingOnTile;
    const nextLv = buildingOnTile.level + 1;
    const upgRule = bDef
      ? canBuildOrUpgradeBuilding({
          buildingId: buildingOnTile.buildingId,
          currentLevel: buildingOnTile.level,
          targetLevel: nextLv,
          buildingTier: buildingOnTile.tier,
          mainTier: mainBld?.tier ?? 1,
          unlockedTechs: villageState?.unlockedTechs ?? [],
          unlockedBlueprints: villageState?.unlockedBlueprints ?? [],
        })
      : { allowed: false };
    const upgCost = bDef
      ? calculateLevelUpgradeCost(buildingOnTile.buildingId, bTier, nextLv)
      : {};
    const canQuickUpgrade =
      buildingOnTile.status === 'active' &&
      buildingOnTile.level < bTierCfg.maxLevel &&
      upgRule.allowed &&
      (isTestMode ||
        ((freeUnits.builder ?? 0) >= 1 &&
          Object.entries(upgCost).every(([id, q]) => (inventory[id] ?? 0) >= q)));

    const tierUpRule =
      buildingOnTile.buildingId !== 'main' && bTier < (bDef?.maxTier ?? 3)
        ? getBuildingTierUpgradeRule({ building: buildingOnTile, mainTier: mainBld?.tier ?? 1 })
        : null;
    const canQuickTierUpgrade =
      Boolean(tierUpRule?.allowed) &&
      (isTestMode ||
        ((freeUnits.builder ?? 0) >= (tierUpRule?.buildersRequired ?? 1) &&
          Object.entries(tierUpRule?.cost ?? {}).every(([id, q]) => (inventory[id] ?? 0) >= q)));

    const recipeGroupsForQuick =
      buildingOnTile.status === 'active' && bDef?.craftsRecipes?.length > 0
        ? groupBuildingRecipesByOutput({
            recipeIds: bDef.craftsRecipes,
            buildingTier: bTier,
            unlockedTechs: villageState?.unlockedTechs ?? [],
            inventory,
            water: villageState?.water ?? 0,
          })
        : [];
    const craftableGroup = isTestMode
      ? (recipeGroupsForQuick[0] ?? null)
      : (recipeGroupsForQuick.find((g) => g.hasAnyCraftable) ?? null);

    const detail = villageState?.tileDetails?.[`${buildingOnTile.x},${buildingOnTile.y}`];
    const cropReady =
      buildingOnTile.buildingId === 'crop_field' && detail?.cropPlot?.status === 'ready';
    const orchardPlot = detail?.orchardPlot;
    const orchardTree = orchardPlot
      ? (ORCHARD_TREES[orchardPlot.treeId] ?? ORCHARD_TREES.apple_tree)
      : null;
    const orchardReady =
      buildingOnTile.buildingId === 'orchard' &&
      Boolean(orchardPlot) &&
      orchardPlot.survivingSlots > 0 &&
      orchardPlot.grownDays >= (orchardTree?.matureDays ?? 336);

    const demolishCheck =
      buildingOnTile.buildingId !== 'main'
        ? canDemolishBuilding({
            building: buildingOnTile,
            buildings: villageState?.buildings ?? [],
            units: villageState?.units ?? {},
            starvationPopLoss: villageState?.starvationPopLoss ?? 0,
          })
        : null;

    return (
      <div className="flex flex-col gap-1.5 overflow-y-auto pr-0.5">
        <div className="rounded border border-slate-800 bg-slate-950/70 px-2 py-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-amber-200">{bTierCfg.name}</span>
            <span className="font-mono text-[10px] text-slate-400">
              T{buildingOnTile.buildingId === 'main' ? buildingOnTile.tier : (bTierCfg.displayTier ?? buildingOnTile.tier)} L{buildingOnTile.level}/{bTierCfg.maxLevel} · {cond}%
            </span>
          </div>
        </div>

        {onOpenBuilding && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onOpenBuilding(buildingOnTile);
              onClose();
            }}
            className="rounded bg-amber-500 px-2 py-1.5 text-left font-semibold text-slate-950 hover:bg-amber-400"
          >
            Open {bTierCfg.name}
          </button>
        )}

        {needsRepair && onRepairBuilding && (
          <button
            type="button"
            role="menuitem"
            disabled={!canAffordRepair}
            onClick={() => {
              onRepairBuilding(buildingOnTile.instanceId);
              onClose();
            }}
            className={`rounded border px-2 py-1 text-left ${
              canAffordRepair
                ? 'border-amber-600/60 bg-slate-900 text-amber-200 hover:bg-slate-800'
                : 'cursor-not-allowed border-slate-800 bg-slate-950 text-slate-500'
            }`}
          >
            <div className="font-semibold">Repair ({cond}% → 100%)</div>
            <div className="text-[10px]">
              {isTestMode ? (
                <span className="text-fuchsia-300">Free (Test Mode)</span>
              ) : (
                <CostInline cost={repairCost} inventory={inventory} />
              )}
            </div>
          </button>
        )}

        {buildingOnTile.buildingId === 'main' && hasDamagedAll && onRepairAllBuildings && (
          <button
            type="button"
            role="menuitem"
            disabled={!canAffordRepairAll}
            onClick={() => {
              onRepairAllBuildings();
              onClose();
            }}
            className={`rounded border px-2 py-1 text-left ${
              canAffordRepairAll
                ? 'border-sky-600/60 bg-slate-900 text-sky-200 hover:bg-slate-800'
                : 'cursor-not-allowed border-slate-800 bg-slate-950 text-slate-500'
            }`}
          >
            <div className="font-semibold">Repair All Buildings</div>
            <div className="text-[10px]">
              {isTestMode ? (
                <span className="text-fuchsia-300">Free (Test Mode)</span>
              ) : (
                <CostInline cost={repairAllCost} inventory={inventory} />
              )}
            </div>
          </button>
        )}

        {(cropReady || orchardReady) && onQuickHarvest && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onQuickHarvest({
                x: buildingOnTile.x,
                y: buildingOnTile.y,
                isOrchard: orchardReady,
              });
              onClose();
            }}
            className="rounded border border-emerald-600/60 bg-emerald-950/60 px-2 py-1 text-left font-semibold text-emerald-200 hover:bg-emerald-900/70"
          >
            Quick Harvest
          </button>
        )}

        {craftableGroup && onQuickCraft && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onQuickCraft({
                buildingInstanceId: buildingOnTile.instanceId,
                recipeId: craftableGroup.activeRecipe.id,
              });
              onClose();
            }}
            className="rounded border border-sky-700/60 bg-sky-950/50 px-2 py-1 text-left font-semibold text-sky-200 hover:bg-sky-900/60"
          >
            Quick Craft 1× {craftableGroup.outputName}
          </button>
        )}

        {buildingOnTile.level < bTierCfg.maxLevel && onUpgradeBuilding && (
          <button
            type="button"
            role="menuitem"
            disabled={!canQuickUpgrade}
            onClick={() => {
              onUpgradeBuilding(buildingOnTile.instanceId);
              onClose();
            }}
            className={`rounded border px-2 py-1 text-left font-semibold ${
              canQuickUpgrade
                ? 'border-emerald-700/60 bg-slate-900 text-emerald-300 hover:bg-slate-800'
                : 'cursor-not-allowed border-slate-800 bg-slate-950 text-slate-500'
            }`}
          >
            <div>Upgrade to Lv {nextLv}</div>
            <div className="text-[10px] font-normal text-slate-400">
              <CostInline cost={upgCost} inventory={inventory} /> ·{' '}
              {formatRealHoursHMS(bDef?.buildTimeHours ?? 0, activeSpeed, effPenalty)}
            </div>
          </button>
        )}

        {tierUpRule && onUpgradeBuildingTier && (
          <button
            type="button"
            role="menuitem"
            disabled={!canQuickTierUpgrade}
            onClick={() => {
              onUpgradeBuildingTier(buildingOnTile.instanceId);
              onClose();
            }}
            className={`rounded border px-2 py-1 text-left font-semibold ${
              canQuickTierUpgrade
                ? 'border-amber-600/70 bg-slate-900 text-amber-200 hover:bg-slate-800'
                : 'cursor-not-allowed border-slate-800 bg-slate-950 text-slate-500'
            }`}
          >
            <div>
              Advance to Tier {tierUpRule.targetDisplayTier ?? tierUpRule.targetTier} ({tierUpRule.targetName})
            </div>
            <div className="text-[10px] font-normal text-slate-400">
              <CostInline cost={tierUpRule.cost} inventory={inventory} /> ·{' '}
              {formatRealHoursHMS(tierUpRule.buildTimeHours, activeSpeed, effPenalty)}
            </div>
            {!tierUpRule.allowed && (
              <div className="text-[10px] font-normal text-rose-400">{tierUpRule.reason}</div>
            )}
          </button>
        )}

        {buildingOnTile.buildingId !== 'main' && onDemolishBuilding && demolishCheck && (
          !confirmDestroy ? (
            <button
              type="button"
              role="menuitem"
              disabled={!demolishCheck.allowed}
              onClick={() => setConfirmDestroy(true)}
              className="rounded border border-rose-800/70 bg-rose-950/40 px-2 py-1 text-left font-semibold text-rose-300 hover:bg-rose-950/80 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <div>Destroy Building</div>
              {!demolishCheck.allowed && (
                <div className="text-[10px] font-normal text-rose-400">
                  {demolishCheck.reason}
                </div>
              )}
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onDemolishBuilding(buildingOnTile.instanceId);
                  onClose();
                }}
                className="flex-1 rounded bg-rose-600 px-2 py-1 font-semibold text-white hover:bg-rose-500"
              >
                Confirm Destroy
              </button>
              <button
                type="button"
                onClick={() => setConfirmDestroy(false)}
                className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          )
        )}

        <button
          type="button"
          onClick={() => navigateView('quick')}
          className="mt-0.5 border-t border-slate-800 pt-1 text-left text-[11px] text-slate-400 hover:text-slate-200"
        >
          Tile Actions (Gather / Hunt) →
        </button>
      </div>
    );
  };

  const renderQuickView = () => (
    <div className="flex flex-col gap-1.5">
      {buildingOnTile && (
        <button
          type="button"
          onClick={() => navigateView('building')}
          className="self-start rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-amber-300 hover:bg-slate-800"
        >
          ← Building Menu
        </button>
      )}

      <UnitQuantityRow
        label="Gather"
        icon="action_gather"
        accentClass="text-sky-300"
        value={safeQuickG}
        min={0}
        max={freeUnits.gatherer}
        onChange={setQuickG}
        executeDisabled={safeQuickG < 1}
        onExecute={() => {
          onDispatchAction('gather', { gatherer: safeQuickG, hunter: 0 });
          onClose();
        }}
        clearLabel="Clear quick gather count"
        decLabel="Decrease quick gather count"
        incLabel="Increase quick gather count"
        allLabel="Select all gatherers"
      />

      <UnitQuantityRow
        label="Hunt"
        icon="action_hunt"
        accentClass="text-red-400"
        value={safeQuickH}
        min={0}
        max={freeUnits.hunter}
        onChange={setQuickH}
        executeDisabled={safeQuickH < 1}
        onExecute={() => {
          onDispatchAction('hunt', { gatherer: 0, hunter: safeQuickH });
          onClose();
        }}
        clearLabel="Clear quick hunt count"
        decLabel="Decrease quick hunt count"
        incLabel="Increase quick hunt count"
        allLabel="Select all hunters"
      />

      {isWaterTile && (
        <UnitQuantityRow
          label="Collect Water"
          icon="action_water"
          accentClass="text-cyan-300"
          value={safeQuickW}
          min={0}
          max={totalFreeWaterPool}
          onChange={setQuickW}
          executeDisabled={safeQuickW < 1}
          onExecute={() => {
            onDispatchAction('collect_water', { water: safeQuickW });
            onClose();
          }}
          clearLabel="Clear quick water count"
          decLabel="Decrease quick water count"
          incLabel="Increase quick water count"
          allLabel="Select all water collectors"
        />
      )}

      {!isWaterTile && onProspect && (
        <button
          type="button"
          role="menuitem"
          disabled={(freeUnits.prospector ?? 0) < 1}
          onClick={() => {
            onProspect();
            onClose();
          }}
          className={`flex items-center justify-between rounded border px-2 py-1 font-semibold transition ${
            (freeUnits.prospector ?? 0) >= 1
              ? 'border-cyan-700/60 bg-slate-900 text-cyan-300 hover:bg-slate-800'
              : 'cursor-not-allowed border-slate-800 bg-slate-950/60 text-slate-500'
          }`}
        >
          <span>Prospect Tile</span>
          <span className="font-mono text-[10px]">{freeUnits.prospector ?? 0} free</span>
        </button>
      )}

      <div className="mt-0.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          role="menuitem"
          onClick={() => navigateView('build')}
          className="flex items-center justify-between rounded bg-slate-800/90 px-2 py-1.5 font-semibold text-amber-300 hover:bg-slate-800"
        >
          <span>Build</span>
          <span aria-hidden="true">→</span>
        </button>
        <button
          type="button"
          role="menuitem"
          onClick={() => navigateView('team')}
          className="flex items-center justify-between rounded bg-slate-800/90 px-2 py-1.5 font-semibold text-orange-300 hover:bg-slate-800"
        >
          <span>Team</span>
          <span aria-hidden="true">→</span>
        </button>
      </div>

      {prospectionReport && (
        <button
          type="button"
          role="menuitem"
          onClick={() => navigateView('intel')}
          className="flex items-center justify-between rounded border border-emerald-700/60 bg-emerald-950/40 px-2 py-1 font-semibold text-emerald-300 hover:bg-emerald-950/70"
        >
          <span>Intel Report</span>
          <span aria-hidden="true">→</span>
        </button>
      )}
    </div>
  );

  const renderBuildView = () => (
    <div className="flex min-h-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => navigateView('quick')}
          className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
        >
          ← Back
        </button>
        <span className="font-semibold text-amber-300">Build (1-click)</span>
        <button
          type="button"
          role="menuitem"
          onClick={() => navigateView('team')}
          className="rounded border border-orange-700/60 px-1.5 py-0.5 text-[10px] font-semibold text-orange-300 hover:bg-slate-800"
        >
          Team →
        </button>
      </div>

      {currentMainTier > 1 && onSelectBuildTier && (
        <div className="flex items-center justify-between gap-1 rounded border border-slate-800 bg-slate-950/80 px-1.5 py-1">
          <span className="text-[10px] text-slate-400">Tier:</span>
          <div className="flex items-center gap-1">
            {Array.from({ length: currentMainTier }, (_, idx) => idx + 1).map((tierNum) => {
              const active = activeTierPill === tierNum;
              return (
                <button
                  key={tierNum}
                  type="button"
                  aria-pressed={active}
                  aria-label={`Select Tier ${tierNum}`}
                  onClick={() => {
                    onSelectBuildTier(tierNum === currentMainTier ? null : tierNum);
                    onHoverBuildPreview?.(null);
                  }}
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition ${
                    active
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                  }`}
                >
                  T{tierNum}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-1">
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setBuildFilter(tab.id)}
            className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
              buildFilter === tab.id
                ? 'bg-slate-700 text-amber-200'
                : 'bg-slate-950 text-slate-400 hover:text-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="max-h-40 space-y-1 overflow-y-auto pr-0.5">
        {filteredBuildOptions.map((option) => {
          const { building, status } = option;
          const styleClass =
            status === 'ready'
              ? 'border-emerald-700/60 bg-slate-900 text-slate-100 hover:bg-slate-800'
              : status === 'grey'
                ? 'border-slate-700 bg-slate-900/50 text-slate-400 cursor-not-allowed'
                : 'border-rose-800/80 bg-rose-950/60 text-rose-300 cursor-not-allowed';

          return (
            <button
              key={building.id}
              type="button"
              data-build-status={status}
              aria-disabled={status !== 'ready'}
              onMouseEnter={() => triggerBuildHoverPreview(option)}
              onFocus={() => triggerBuildHoverPreview(option)}
              onClick={() => {
                if (status !== 'ready') return;
                onHoverBuildPreview?.(null);
                onBuildBuilding(building.id, building.selectedTier ?? null);
                onClose();
              }}
              className={`flex w-full items-center justify-between gap-1.5 rounded border px-2 py-1 text-left transition ${styleClass}`}
            >
              <span className="flex min-w-0 items-center gap-1.5 truncate font-medium">
                <SpriteIcon
                  sheet="buildings"
                  name={`${building.id}_t${building.selectedTier ?? 1}`}
                  size={20}
                />
                <span className="truncate">{building.name}</span>
              </span>
              <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] text-slate-400">
                {building.aoeTiles ? (
                  <span className="rounded bg-emerald-950/80 px-1 text-emerald-300">
                    AoE {building.aoeTiles}
                  </span>
                ) : null}
                <span>T{building.selectedTier ?? 1}</span>
                <span>{formatRealHoursHMS(building.buildTimeHours, activeSpeed, effPenalty)}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="h-28 shrink-0 overflow-y-auto rounded border border-slate-800 bg-slate-950/90 px-2 py-1.5 text-[11px] leading-snug">
        {inspectedOption ? (
          <>
            <div className="flex items-center justify-between gap-2 font-semibold text-slate-100">
              <span className="flex min-w-0 items-center gap-1.5 truncate">
                <SpriteIcon
                  sheet="buildings"
                  name={`${inspectedOption.building.id}_t${inspectedOption.building.selectedTier ?? 1}`}
                  size={18}
                />
                <span className="truncate">{inspectedOption.building.name}</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-amber-300">
                T{inspectedOption.building.selectedTier ?? 1}
                {inspectedOption.building.aoeTiles
                  ? ` · AoE ${inspectedOption.building.aoeTiles}`
                  : ''}{' '}
                · {formatRealHoursHMS(inspectedOption.building.buildTimeHours, activeSpeed, effPenalty)}
              </span>
            </div>
            <div className="mt-1 text-slate-300">
              <CostInline cost={inspectedOption.building.cost} inventory={inventory} layout="chips" />
            </div>
            {inspectedOption.reason &&
              inspectedOption.reason !== 'Insufficient resources.' && (
                <div className="mt-1 text-[10px] text-rose-400">{inspectedOption.reason}</div>
              )}
          </>
        ) : (
          <div className="text-[10px] text-slate-500">Hover a building to inspect its costs.</div>
        )}
      </div>
    </div>
  );

  const renderTeamView = () => (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => navigateView('quick')}
          className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
        >
          ← Back
        </button>
        <span className="font-semibold text-orange-300">Custom Team</span>
        <button
          type="button"
          role="menuitem"
          onClick={() => navigateView('build')}
          className="rounded border border-amber-700/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-slate-800"
        >
          Build →
        </button>
      </div>

      <UnitQuantityRow
        label={`Gather (${freeUnits.gatherer})`}
        accentClass="text-sky-300"
        value={safeTeamG}
        min={0}
        max={freeUnits.gatherer}
        onChange={setTeamG}
        clearLabel="Clear team gatherers"
        decLabel="Decrease team gatherers"
        incLabel="Increase team gatherers"
        allLabel="Select all team gatherers"
      />
      <UnitQuantityRow
        label={`Hunt (${freeUnits.hunter})`}
        accentClass="text-red-400"
        value={safeTeamH}
        min={0}
        max={freeUnits.hunter}
        onChange={setTeamH}
        clearLabel="Clear team hunters"
        decLabel="Decrease team hunters"
        incLabel="Increase team hunters"
        allLabel="Select all team hunters"
      />
      {isWaterTile && (
        <UnitQuantityRow
          label={`Water (${maxTeamWater})`}
          accentClass="text-cyan-300"
          value={safeTeamW}
          min={0}
          max={maxTeamWater}
          onChange={setTeamW}
          clearLabel="Clear team water haulers"
          decLabel="Decrease team water haulers"
          incLabel="Increase team water haulers"
          allLabel="Select all team water haulers"
        />
      )}

      <button
        type="button"
        disabled={totalTeam < 1}
        onClick={() => {
          onDispatchAction('team', {
            gatherer: safeTeamG,
            hunter: safeTeamH,
            water: safeTeamW,
          });
          onClose();
        }}
        className={`w-full rounded px-2 py-1.5 font-semibold transition ${
          totalTeam >= 1
            ? 'bg-orange-500 text-slate-950 hover:bg-orange-400'
            : 'cursor-not-allowed bg-slate-800 text-slate-500'
        }`}
      >
        Send Team ({totalTeam} unit{totalTeam === 1 ? '' : 's'}
        {teamSpeed > 0 ? ` · ${teamSpeed} km/h` : ''})
      </button>
    </div>
  );

  const renderIntelView = () => (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => navigateView('quick')}
          className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
        >
          ← Back
        </button>
        <span className="font-semibold text-emerald-300">Prospection Report</span>
        <span className="w-10" />
      </div>
      {prospectionReport && (
        <div className="max-h-48 space-y-1 overflow-y-auto rounded border border-emerald-800/60 bg-slate-950/90 p-2 font-mono text-[11px]">
          <div className="text-slate-200">
            Rock: <strong className="capitalize">{prospectionReport.rockType}</strong> · Forest:{' '}
            {Math.round(prospectionReport.forestDensity * 100)}%
          </div>
          {prospectionReport.ores.map((o) => (
            <div key={o.oreId} className="flex justify-between text-slate-300">
              <span>{o.name}</span>
              <span className="text-amber-300">
                {o.sampleLabel}
                {o.estimatedDeposit > 0 ? ` (~${o.estimatedDeposit.toLocaleString()})` : ''}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Actions for tile (${menuState.x}, ${menuState.y})`}
      style={{ left: `${clampedLeft}px`, top: `${clampedTop}px` }}
      className="fixed z-50 flex max-h-[calc(100vh-16px)] w-72 flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900/95 p-2 text-xs text-slate-100 shadow-2xl backdrop-blur"
    >
      {renderHeader()}

      {isAbandoned ? (
        <p className="px-1 py-2 text-red-300">
          Village Abandoned. Click Start New Village or Reset Village to continue.
        </p>
      ) : activeView === 'building' && buildingOnTile ? (
        renderBuildingView()
      ) : !isExplored ? (
        <p className="px-1 py-2 text-slate-400">
          Unexplored Fog tile. Send a team to an adjacent explored tile to reveal on return.
        </p>
      ) : activeView === 'build' ? (
        renderBuildView()
      ) : activeView === 'team' ? (
        renderTeamView()
      ) : activeView === 'intel' ? (
        renderIntelView()
      ) : (
        renderQuickView()
      )}
    </div>
  );
}
