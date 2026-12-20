import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  BUILDINGS,
  TEAM_ELIGIBLE_UNIT_IDS,
  UNITS,
  calculateBuildingRepairCost,
  calculateLevelUpgradeCost,
  calculateRepairAllCost,
  canBuildOrUpgradeBuilding,
  canDemolishBuilding,
  getBuildingTierConfig,
  getBuildingTierUpgradeRule,
  getBuildingWorkersRequired,
  getUnitCarryCapacity,
  groupBuildingRecipesByOutput,
} from '@obelisk/shared';
import CostInline from './CostInline.jsx';
import QuantitySelector from './QuantitySelector.jsx';
import SpriteIcon from './SpriteIcon.jsx';
import { formatRealHoursHMS } from '../utils/timeFormat.js';

const MENU_MARGIN_PX = 8;
const DEFAULT_MENU_WIDTH = 288;
const DEFAULT_MENU_HEIGHT = 260;

/** Returns the Option T1 auto-role label for a team-eligible unit. */
function getTeamUnitRoleLabel(unitId) {
  if (unitId === 'gatherer') return 'Gather + Water';
  if (unitId === 'hunter') return 'Hunt + Water';
  return 'Gather + Hunt + Water';
}

/**
 * Reusable cell button inside the 3×3 hollow-center radial tile menu (`[[1,1,1],[1,0,1],[1,1,1]]`).
 */
function RadialSlotButton({
  label,
  sublabel = null,
  icon = null,
  disabled = false,
  tone = 'slate',
  title = undefined,
  onClick,
  empty = false,
}) {
  if (empty) {
    return (
      <div
        aria-hidden="true"
        className="flex h-[74px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-800/70 bg-slate-950/35 text-[10px] text-slate-600"
      >
        —
      </div>
    );
  }

  const toneClasses = {
    amber: 'border-amber-500/70 bg-amber-950/80 text-amber-200 hover:bg-amber-900/90',
    emerald: 'border-emerald-600/70 bg-emerald-950/80 text-emerald-200 hover:bg-emerald-900/90',
    sky: 'border-sky-600/70 bg-sky-950/80 text-sky-200 hover:bg-sky-900/90',
    orange: 'border-orange-600/70 bg-orange-950/80 text-orange-200 hover:bg-orange-900/90',
    cyan: 'border-cyan-600/70 bg-cyan-950/80 text-cyan-200 hover:bg-cyan-900/90',
    rose: 'border-rose-700/70 bg-rose-950/80 text-rose-200 hover:bg-rose-900/90',
    slate: 'border-slate-700/80 bg-slate-900/90 text-slate-200 hover:bg-slate-800',
  };

  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`flex h-[74px] flex-col items-center justify-center gap-0.5 rounded-lg border px-1.5 text-center shadow-lg backdrop-blur transition ${
        disabled
          ? 'cursor-not-allowed border-slate-800/80 bg-slate-950/70 text-slate-500'
          : (toneClasses[tone] ?? toneClasses.slate)
      }`}
    >
      {icon && <SpriteIcon sheet="overlays" name={icon} size={18} />}
      <span className="max-w-full truncate text-[11px] font-semibold leading-tight">{label}</span>
      {sublabel && (
        <>
          {' '}
          <span className="max-w-full truncate font-mono text-[9px] leading-tight opacity-80">
            {sublabel}
          </span>
        </>
      )}
    </button>
  );
}

const BUILDING_FILTER_GROUPS = Object.freeze({
  timber_camp: 'ext',
  mine: 'ext',
  quarry: 'ext',
  clay_pit: 'ext',
  well: 'ext',
  firepit: 'food',
  farm: 'food',
  crop_field: 'food',
  greenhouse: 'food',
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
}) {
  return (
    <div className="space-y-1 rounded border border-slate-800 bg-slate-950/75 px-2 py-1.5">
      <div className="flex items-center justify-between gap-2">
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
      </div>
      <QuantitySelector
        label={label}
        value={value}
        min={min}
        max={max}
        onChange={onChange}
        disabled={max <= min}
        compact
      />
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
  onOpenStockpile = null,
}) {
  const activeSpeed = speedFactor ?? villageState?.speedFactor ?? 6;
  const effPenalty = villageState?.efficiencyPenalty ?? 0;
  const menuRef = useRef(null);

  const tileKey = `${menuState.x},${menuState.y},${buildingOnTile?.instanceId ?? 'empty'}`;
  const [prevTileKey, setPrevTileKey] = useState(tileKey);
  const [activeView, setActiveView] = useState('radial');
  const [buildFilter, setBuildFilter] = useState('all');
  const [hoveredBuildingId, setHoveredBuildingId] = useState(null);
  const [confirmDestroy, setConfirmDestroy] = useState(false);
  const [menuBounds, setMenuBounds] = useState({
    width: DEFAULT_MENU_WIDTH,
    height: DEFAULT_MENU_HEIGHT,
  });

  if (prevTileKey !== tileKey) {
    setPrevTileKey(tileKey);
    setActiveView('radial');
    setBuildFilter('all');
    setHoveredBuildingId(null);
    setConfirmDestroy(false);
  }

  const [teamSelection, setTeamSelection] = useState({});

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
  const isRadialView = activeView === 'radial' && !isAbandoned && isExplored;
  const targetLeft = isRadialView
    ? menuState.clientX - menuBounds.width / 2
    : menuState.clientX;
  const clampedLeft = Math.max(
    MENU_MARGIN_PX,
    Math.min(vw - menuBounds.width - MENU_MARGIN_PX, targetLeft),
  );
  const preferredTop = isRadialView
    ? menuState.clientY - menuBounds.height / 2
    : menuState.clientY + menuBounds.height + MENU_MARGIN_PX <= vh
      ? menuState.clientY
      : menuState.clientY - menuBounds.height - MENU_MARGIN_PX;
  const clampedTop = Math.max(
    MENU_MARGIN_PX,
    Math.min(vh - menuBounds.height - MENU_MARGIN_PX, preferredTop),
  );

  const isWaterTile = Boolean(menuState.tile?.isWater);
  const safeTeamUnits = {};
  let totalTeam = 0;
  let teamCarryCapacity = 0;
  let teamSlowestSpeed = Infinity;
  for (const uid of TEAM_ELIGIBLE_UNIT_IDS) {
    const avail = Math.max(0, freeUnits[uid] ?? 0);
    const qty = Math.max(0, Math.min(avail, Math.floor(teamSelection[uid] ?? 0)));
    if (qty > 0) {
      safeTeamUnits[uid] = qty;
      totalTeam += qty;
      const uDef = UNITS[uid];
      teamCarryCapacity += getUnitCarryCapacity(uid, villageState?.unlockedTechs ?? []) * qty;
      const spd = uDef?.speedKmPerHour ?? 5;
      if (spd < teamSlowestSpeed) teamSlowestSpeed = spd;
    }
  }
  const teamSpeed = totalTeam > 0 && Number.isFinite(teamSlowestSpeed) ? teamSlowestSpeed : 0;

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

  const renderRadialView = () => {
    const freeEligibleTotal = TEAM_ELIGIBLE_UNIT_IDS.reduce(
      (sum, uid) => sum + Math.max(0, freeUnits[uid] ?? 0),
      0,
    );

    if (!buildingOnTile) {
      const canProspect = !isWaterTile && Boolean(onProspect) && (freeUnits.prospector ?? 0) >= 1 && !prospectionReport;
      return (
        <div
          aria-label="Radial tile actions"
          className="grid w-[258px] grid-cols-3 gap-1.5"
        >
          <RadialSlotButton
            label="Build"
            sublabel="T1..T5"
            icon="action_build"
            tone="amber"
            onClick={() => navigateView('build')}
          />
          <RadialSlotButton
            label="Send Team"
            sublabel={`${freeEligibleTotal} free`}
            icon="action_team"
            tone="orange"
            disabled={freeEligibleTotal < 1}
            onClick={() => navigateView('team')}
          />
          <RadialSlotButton
            label="Prospect"
            sublabel={prospectionReport ? 'Done' : `${freeUnits.prospector ?? 0} free`}
            icon="action_prospect"
            tone="cyan"
            disabled={!canProspect}
            onClick={() => {
              onProspect?.();
              onClose();
            }}
          />
          <RadialSlotButton
            label="Tile Intel"
            sublabel={prospectionReport ? 'View' : 'No report'}
            tone={prospectionReport ? 'emerald' : 'slate'}
            disabled={!prospectionReport}
            onClick={() => navigateView('intel')}
          />
          <div className="pointer-events-auto flex h-[74px] flex-col items-center justify-center rounded-lg border-2 border-dashed border-amber-400/50 bg-transparent text-center">
            <span className="rounded bg-slate-950/75 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
              {menuState.x},{menuState.y}
            </span>
            <button
              type="button"
              onClick={() => {
                onHoverBuildPreview?.(null);
                onClose();
              }}
              aria-label="Close action menu"
              className="mt-1 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              ✕
            </button>
          </div>
          <RadialSlotButton
            label="Stockpile"
            sublabel="Open"
            tone="slate"
            disabled={!onOpenStockpile}
            onClick={() => {
              onOpenStockpile?.();
              onClose();
            }}
          />
          <RadialSlotButton empty />
          <RadialSlotButton empty />
          <RadialSlotButton empty />
        </div>
      );
    }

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

    const demolishCheck =
      buildingOnTile.buildingId !== 'main'
        ? canDemolishBuilding({
            building: buildingOnTile,
            buildings: villageState?.buildings ?? [],
            units: villageState?.units ?? {},
            starvationPopLoss: villageState?.starvationPopLoss ?? 0,
          })
        : null;

    const isStorageBld =
      buildingOnTile.buildingId === 'warehouse' ||
      buildingOnTile.buildingId === 'granary' ||
      buildingOnTile.buildingId === 'main';

    return (
      <div
        aria-label="Radial building actions"
        className="grid w-[258px] grid-cols-3 gap-1.5"
      >
        <RadialSlotButton
          label="Open"
          sublabel={bTierCfg.name}
          tone="amber"
          onClick={() => {
            onOpenBuilding?.(buildingOnTile);
            onClose();
          }}
        />
        <RadialSlotButton
          label="Upgrade"
          sublabel={buildingOnTile.level < bTierCfg.maxLevel ? `→ Lv ${nextLv}` : 'Max Lv'}
          tone="emerald"
          disabled={!canQuickUpgrade || !onUpgradeBuilding}
          title={upgRule.reason ?? undefined}
          onClick={() => {
            onUpgradeBuilding?.(buildingOnTile.instanceId);
            onClose();
          }}
        />
        <RadialSlotButton
          label="Tier Up"
          sublabel={
            tierUpRule ? `→ T${tierUpRule.targetDisplayTier ?? tierUpRule.targetTier}` : 'Max T'
          }
          tone="sky"
          disabled={!canQuickTierUpgrade || !onUpgradeBuildingTier}
          title={tierUpRule?.reason ?? undefined}
          onClick={() => {
            onUpgradeBuildingTier?.(buildingOnTile.instanceId);
            onClose();
          }}
        />
        <RadialSlotButton
          label={needsRepair ? 'Repair' : hasDamagedAll ? 'Repair All' : 'Repair'}
          sublabel={needsRepair ? `${cond}%→100%` : hasDamagedAll ? 'Damaged' : '100%'}
          tone={needsRepair || hasDamagedAll ? 'cyan' : 'slate'}
          disabled={
            needsRepair
              ? !canAffordRepair || !onRepairBuilding
              : !(hasDamagedAll && canAffordRepairAll && onRepairAllBuildings)
          }
          onClick={() => {
            if (needsRepair) onRepairBuilding?.(buildingOnTile.instanceId);
            else if (hasDamagedAll) onRepairAllBuildings?.();
            onClose();
          }}
        />
        <div className="pointer-events-auto flex h-[74px] flex-col items-center justify-center rounded-lg border-2 border-dashed border-amber-400/50 bg-transparent text-center">
          <span className="max-w-[74px] truncate rounded bg-slate-950/80 px-1 py-0.5 font-mono text-[9px] text-amber-200">
            {bTierCfg.name}
          </span>
          <button
            type="button"
            onClick={() => {
              onHoverBuildPreview?.(null);
              onClose();
            }}
            aria-label="Close action menu"
            className="mt-1 rounded bg-slate-950/80 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800 hover:text-white"
          >
            ✕
          </button>
        </div>
        {isStorageBld && onOpenStockpile ? (
          <RadialSlotButton
            label="Stockpile"
            sublabel="Open"
            tone="amber"
            onClick={() => {
              onOpenStockpile();
              onClose();
            }}
          />
        ) : craftableGroup && onQuickCraft ? (
          <RadialSlotButton
            label="Quick Craft"
            sublabel={`1× ${craftableGroup.outputName}`}
            tone="sky"
            onClick={() => {
              onQuickCraft({
                buildingInstanceId: buildingOnTile.instanceId,
                recipeId: craftableGroup.activeRecipe.id,
              });
              onClose();
            }}
          />
        ) : (
          <RadialSlotButton
            label="Stockpile"
            sublabel="Open"
            tone="slate"
            disabled={!onOpenStockpile}
            onClick={() => {
              onOpenStockpile?.();
              onClose();
            }}
          />
        )}
        <RadialSlotButton
          label="Send Team"
          sublabel={`${freeEligibleTotal} free`}
          icon="action_team"
          tone="orange"
          disabled={freeEligibleTotal < 1}
          onClick={() => navigateView('team')}
        />
        <RadialSlotButton
          label="Build"
          sublabel="Occupied"
          icon="action_build"
          tone="slate"
          disabled
          title="Tile already has a building."
          onClick={() => {}}
        />
        {confirmDestroy ? (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onDemolishBuilding?.(buildingOnTile.instanceId);
              onClose();
            }}
            className="flex h-[74px] flex-col items-center justify-center rounded-lg border border-rose-400 bg-rose-600 px-1 text-center text-[11px] font-bold text-white shadow-lg hover:bg-rose-500"
          >
            <span>Confirm</span>
            <span className="text-[9px] font-normal">Destroy</span>
          </button>
        ) : (
          <RadialSlotButton
            label="Destroy"
            sublabel={demolishCheck?.allowed ? 'Demolish' : 'Locked'}
            tone="rose"
            disabled={!demolishCheck?.allowed || !onDemolishBuilding}
            title={demolishCheck?.reason ?? undefined}
            onClick={() => setConfirmDestroy(true)}
          />
        )}
      </div>
    );
  };

  const renderBuildView = () => (
    <div className="flex min-h-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => navigateView('radial')}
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
              {(() => {
                const reqWorkers = getBuildingWorkersRequired(
                  inspectedOption.building.id,
                  inspectedOption.building.selectedTier ?? 1,
                  1,
                );
                return reqWorkers > 0 ? (
                  <span className="mt-1 block font-mono text-[10px] text-amber-300">
                    Pop Cost: {reqWorkers} Worker{reqWorkers === 1 ? '' : 's'}
                  </span>
                ) : null;
              })()}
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
          onClick={() => navigateView('radial')}
          className="rounded border border-slate-700 px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-slate-800"
        >
          ← Back
        </button>
        <span className="font-semibold text-orange-300">Send Team</span>
        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] text-slate-300">
          {isWaterTile ? 'Auto Water' : 'Auto Role'}
        </span>
      </div>

      <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
        {TEAM_ELIGIBLE_UNIT_IDS.map((uid) => {
          const def = UNITS[uid];
          const avail = Math.max(0, freeUnits[uid] ?? 0);
          return (
            <UnitQuantityRow
              key={uid}
              label={`${def?.name ?? uid} (${avail}) · ${getTeamUnitRoleLabel(uid)}`}
              accentClass={
                uid === 'gatherer'
                  ? 'text-sky-300'
                  : uid === 'hunter'
                    ? 'text-red-400'
                    : 'text-amber-200'
              }
              value={safeTeamUnits[uid] ?? 0}
              min={0}
              max={avail}
              onChange={(nextVal) =>
                setTeamSelection((prev) => ({ ...prev, [uid]: nextVal }))
              }
            />
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1 rounded border border-slate-800 bg-slate-950/90 px-2 py-1 font-mono text-[10px] text-slate-300">
        <span>
          Units: <strong className="text-slate-100">{totalTeam}</strong>
        </span>
        <span>
          Speed: <strong className="text-emerald-300">{teamSpeed} km/h</strong>
        </span>
        <span>
          Carry: <strong className="text-amber-200">{teamCarryCapacity} bulk</strong>
        </span>
      </div>

      <button
        type="button"
        disabled={totalTeam < 1}
        onClick={() => {
          onDispatchAction('team', safeTeamUnits);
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
          onClick={() => navigateView('radial')}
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
      className={
        isRadialView
          ? 'fixed z-50 flex flex-col items-center p-0 text-xs text-slate-100'
          : 'fixed z-50 flex max-h-[calc(100vh-16px)] w-72 flex-col overflow-hidden rounded-lg border border-slate-700 bg-slate-900/95 p-2 text-xs text-slate-100 shadow-2xl backdrop-blur'
      }
    >
      {!isRadialView && renderHeader()}

      {isAbandoned ? (
        <p className="px-1 py-2 text-red-300">
          Village Abandoned. Click Start New Village or Reset Village to continue.
        </p>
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
        renderRadialView()
      )}
    </div>
  );
}
