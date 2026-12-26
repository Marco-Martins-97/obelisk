import { useEffect, useId, useRef, useState } from 'react';
import {
  ACADEMY_BALANCE,
  AGES,
  BUILDINGS,
  LOG_CATEGORIES,
  OBELISK_DEPTHS,
  RATS_BALANCE,
  RECIPES,
  RESOURCES,
  TECHNOLOGIES,
  UNITS,
  canCancelTask,
  getAmbientTemperatureCelsius,
  getBuildingTierConfig,
  getTaskCancelInfo,
  getTaskPhase,
  getTechnologyUnlockSummary,
  getVillageDailyProductionSummary,
  normalizeLogEntry,
} from '@obelisk/shared';
import QuantitySelector from './QuantitySelector.jsx';
import SpriteIcon from './SpriteIcon.jsx';
import UnitCard from './UnitCard.jsx';
import { getTaskOverlayKind } from '../utils/spriteAtlas.js';
import {
  formatRealConclusionTimeHMS,
  formatRealDurationHMS,
  getCapacityHighColorClass,
  getReserveLowColorClass,
} from '../utils/timeFormat.js';

const PHASE_BADGE_STYLES = {
  queued: 'bg-slate-800 text-slate-300',
  going: 'bg-sky-500/20 text-sky-300',
  doing: 'bg-amber-500/20 text-amber-300',
  returning: 'bg-emerald-500/20 text-emerald-300',
  done: 'bg-slate-700 text-slate-300',
};

const TEAM_MARKER_STYLES = {
  gatherer: 'bg-sky-400',
  hunter: 'bg-red-500',
  mixed: 'bg-orange-400',
  builder: 'bg-amber-300',
};

const STAGE_BADGE_STYLES = {
  ok: 'border-emerald-700/60 bg-emerald-950/60 text-emerald-300',
  caution: 'border-amber-600/60 bg-amber-950/60 text-amber-300',
  warning: 'border-orange-600/60 bg-orange-950/60 text-orange-300',
  danger: 'border-rose-600/70 bg-rose-950/70 text-rose-300',
  critical: 'border-red-600 bg-red-950/80 text-red-200',
  abandoned: 'border-red-500 bg-red-950 text-red-200 font-bold',
};

/**
 * Shared accessible native `<dialog>` shell supporting backdrop press dismissal in both modern
 * (`closedby="any"`) and JSDOM/legacy environments.
 */
function useNativeDialogSync(dialogRef, isOpen, onClose) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (isOpen && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    } else if (!isOpen && dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }

    if (!isOpen || 'closedBy' in HTMLDialogElement.prototype) return undefined;

    let pressedOutside = false;
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e) => {
      if (pressedOutside && isOutside(e)) onClose();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, [dialogRef, isOpen, onClose]);
}

/**
 * Sticky village resource & Age status bar rendered right below the TopNavbar
 * (or below MapControls on the Sandbox page), including modal openers for
 * Stockpile, Unlocked Technologies, and Village Log.
 *
 * @param {object} props
 * @param {object} props.village
 * @param {{ x: number, y: number } | null} [props.spawnTile]
 * @param {(building: object) => void} props.onOpenBuilding
 * @param {(modalKey: 'stockpile' | 'techs' | 'logs') => void} [props.onOpenModal]
 * @returns {import('react').JSX.Element}
 */
export function VillageHeaderBar({
  village,
  spawnTile,
  selectedTile = null,
  territory = null,
  ownedTerritories = [],
  onSelectTerritory = null,
  onOpenBuilding,
  onOpenModal,
  onStartNewVillage = null,
  onReviveVillage = null,
}) {
  const {
    state,
    mainBuilding,
    storageUsed,
    storageCapacity,
    storageBreakdown,
    storedFood,
    waterCapacity,
    maxPop,
    popUsed,
    starvationStage,
  } = village;

  const currentAgeName = AGES[(mainBuilding?.tier ?? 1) - 1] ?? 'stone';
  const stage = starvationStage ?? {
    id: 'healthy',
    label: 'Healthy',
    efficiencyPenalty: 0,
    severity: 'ok',
  };
  const penaltyPct = Math.round((stage.efficiencyPenalty ?? 0) * 100);
  const formattedFood = Number.isInteger(storedFood) ? storedFood : Number(storedFood ?? 0).toFixed(1);
  const stockpileTypesCount = Object.values(state.inventory ?? {}).filter((q) => q > 0).length;
  const activeBuildings = (state.buildings ?? []).filter((b) => b.status === 'active');
  const avgCondition =
    activeBuildings.length > 0
      ? Math.round(
          activeBuildings.reduce((sum, b) => sum + (b.condition ?? 100), 0) / activeBuildings.length,
        )
      : 100;
  const avgDegradation = Math.max(0, 100 - avgCondition);
  const conditionBadgeStyle =
    avgCondition >= 60
      ? 'border-emerald-700/70 bg-emerald-950/60 text-emerald-300'
      : avgCondition >= 25
        ? 'border-amber-600/80 bg-amber-950/70 text-amber-200'
        : 'border-rose-600/80 bg-rose-950/80 text-rose-200';
  const baseTempNorm =
    selectedTile?.temperature ?? village.worldTileTemperature ?? spawnTile?.temperature ?? 0.5;
  const tempOffsetC = village.climateModifiers?.tempOffsetC ?? 0;
  const meanAmbientTempC =
    getAmbientTemperatureCelsius(baseTempNorm, { season: village.calendar?.season }) + tempOffsetC;
  const dayTempC =
    getAmbientTemperatureCelsius(baseTempNorm, {
      season: village.calendar?.season,
      isDaylight: true,
    }) + tempOffsetC;
  const nightTempC =
    getAmbientTemperatureCelsius(baseTempNorm, {
      season: village.calendar?.season,
      isDaylight: false,
    }) + tempOffsetC;
  const dailyProdForFood = getVillageDailyProductionSummary({
    buildings: state.buildings,
    territory,
    tileDetails: state.tileDetails,
    unlockedTechs: state.unlockedTechs,
    activeMythicSteel: state.activeMythicSteel ?? null,
    efficiencyPenalty: state.efficiencyPenalty ?? 0,
    animals: state.animals,
    ambientTempC: meanAmbientTempC,
    dayTempC,
    nightTempC,
    isDaylightNow: village.calendar?.isDaylight ?? null,
    climateModifiers: village.climateModifiers ?? {},
    idleFishingBoats: village.idleFishingBoats ?? 0,
    includeFarmAttachments: true,
  });
  const dailyFoodProduced = dailyProdForFood.reduce((sum, entry) => {
    const res = RESOURCES[entry.resourceId];
    if (res?.category !== 'food') return sum;
    return sum + entry.ratePerDay * (res.foodValue ?? 1);
  }, 0);
  const dailyPopFoodNeed = popUsed;
  const dailyRatFoodLoss = Math.floor((state.rats ?? 0) / RATS_BALANCE.ratsPerFood);
  const netDailyFood = Math.round((dailyFoodProduced - dailyPopFoodNeed - dailyRatFoodLoss) * 10) / 10;
  const netFoodLabel = `${netDailyFood >= 0 ? '+' : ''}${netDailyFood}/d`;
  const netFoodTitle = `Produced: +${Math.round(dailyFoodProduced * 10) / 10}/d · Pop: -${dailyPopFoodNeed}/d · Rats: -${dailyRatFoodLoss}/d`;

  return (
    <section
      aria-label="Village status header"
      className="border-b border-slate-800 bg-slate-900/90 px-4 py-2 text-xs"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-amber-500/20 px-2 py-0.5 font-semibold capitalize text-amber-300">
            {currentAgeName} Age · Main Tier {mainBuilding?.tier ?? 1} Lv {mainBuilding?.level ?? 1}
          </span>
          {village.isCapital && (
            <span
              title="7×7 (49-tile) City Zone & +15% Village Build/Craft/Recruit/Research Speed"
              className="rounded border border-amber-400/70 bg-amber-400/20 px-2 py-0.5 font-semibold text-amber-200"
            >
              Imperial Capital (+15% Speed)
            </span>
          )}
          {(village.climateModifiers?.activeEvents?.length ?? 0) > 0 && (() => {
            const evs = village.climateModifiers.activeEvents;
            const mod = village.climateModifiers;
            const summaryParts = [
              mod.tempOffsetC ? `${mod.tempOffsetC > 0 ? '+' : ''}${mod.tempOffsetC}°C` : null,
              mod.travelSpeedMult !== 1 ? `Travel ${Math.round(mod.travelSpeedMult * 100)}%` : null,
              mod.waterConsumptionMult !== 1
                ? `Water Drain ${Math.round(mod.waterConsumptionMult * 100)}%`
                : null,
              mod.cropGrowthMult !== 1 ? `Crops ${Math.round(mod.cropGrowthMult * 100)}%` : null,
              mod.extraDecayPerDay > 0 ? `+${mod.extraDecayPerDay}%/d Decay` : null,
            ].filter(Boolean);
            return (
              <span
                title={`${evs.map((e) => `${e.name}: ${e.description}`).join('\n')}${summaryParts.length > 0 ? `\nEffects: ${summaryParts.join(', ')}` : ''}`}
                className="inline-flex items-center gap-1 rounded border border-cyan-600/70 bg-cyan-950/70 px-2 py-0.5 font-mono text-[11px] text-cyan-200"
              >
                <SpriteIcon sheet="overlays" name={`climate_${evs[0]?.id}`} size={13} />
                <span>{evs.map((e) => e.name).join(' · ')}</span>
              </span>
            );
          })()}
          {spawnTile && (
            ownedTerritories.length > 1 && onSelectTerritory ? (
              <select
                aria-label="Active Territory"
                value={`${spawnTile.x},${spawnTile.y}`}
                onChange={(e) => {
                  const [tx, ty] = e.target.value.split(',').map(Number);
                  onSelectTerritory({ x: tx, y: ty });
                }}
                className="rounded border border-violet-700/70 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-violet-200"
              >
                {ownedTerritories.map((t, idx) => (
                  <option key={`${t.x},${t.y}`} value={`${t.x},${t.y}`}>
                    {idx === 0 ? 'Capital' : `Colony ${idx}`} ({t.x}, {t.y})
                  </option>
                ))}
              </select>
            ) : (
              <span className="rounded border border-slate-800 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                World ({spawnTile.x}, {spawnTile.y})
              </span>
            )
          )}
          <span
            aria-label="Village survival status"
            className={`rounded border px-2 py-0.5 font-mono text-[11px] ${
              STAGE_BADGE_STYLES[stage.severity] ?? STAGE_BADGE_STYLES.ok
            }`}
          >
            {stage.label}
            {penaltyPct > 0 ? ` (-${penaltyPct}% eff)` : ''}
          </span>
          {(village.wallBonuses?.defensePercent ?? 0) > 0 && (
            <span className="rounded border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
              Wall {village.wallBonuses.defensePercent}% Defense
            </span>
          )}
          <span
            aria-label="Average village building condition"
            title="Average active building condition (< 20% triggers village abandonment)"
            className={`rounded border px-2 py-0.5 font-mono text-[11px] ${conditionBadgeStyle}`}
          >
            Cond {avgCondition}% (Deg {avgDegradation}%)
          </span>
          {(state.rats ?? 0) > 0 && (
            <span
              aria-label="Rat infestation warning"
              title={`Below ${RATS_BALANCE.conditionThreshold}% avg condition rats breed and eat 1 food per ${RATS_BALANCE.ratsPerFood} rats/day`}
              className="inline-flex items-center gap-1 rounded border border-rose-600/80 bg-rose-950/75 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-200"
            >
              <SpriteIcon sheet="overlays" name="status_rats" size={14} />
              <span>
                Rats: {state.rats} (-{Math.floor((state.rats ?? 0) / RATS_BALANCE.ratsPerFood)} food/d)
              </span>
            </span>
          )}
          <button
            type="button"
            onClick={() => mainBuilding && onOpenBuilding(mainBuilding)}
            className="rounded border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-slate-200 hover:bg-slate-800"
          >
            Open Main Hall
          </button>
          {onOpenModal && (
            <>
              <button
                type="button"
                onClick={() => onOpenModal('stockpile')}
                className="rounded border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-amber-200 hover:bg-slate-800"
              >
                Stockpile ({stockpileTypesCount})
              </button>
              <button
                type="button"
                onClick={() => onOpenModal('techs')}
                className="rounded border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-sky-200 hover:bg-slate-800"
              >
                Technologies ({state.unlockedTechs.length})
              </button>
              <button
                type="button"
                onClick={() => onOpenModal('logs')}
                className="rounded border border-slate-700 bg-slate-950 px-2.5 py-0.5 text-slate-200 hover:bg-slate-800"
              >
                Village Log ({state.logs.length})
              </button>
              <button
                type="button"
                onClick={() => onOpenModal('reports')}
                className="rounded border border-rose-700/70 bg-rose-950/50 px-2.5 py-0.5 text-rose-200 hover:bg-rose-900/60"
              >
                Reports ({(state.battleReports ?? []).length})
              </button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono text-[11px]">
          {storageBreakdown ? (
            <>
              <span
                className="text-slate-200"
                title={
                  storageBreakdown.foodOverflowInWarehouse > 0
                    ? `Warehouse holds ${storageBreakdown.nonFoodUsed} non-food + ${storageBreakdown.foodOverflowInWarehouse} overflow food (no spoilage reduction)`
                    : 'Warehouse stores non-food resources (+ overflow food if Granary is full)'
                }
              >
                Warehouse:{' '}
                <strong
                  className={getCapacityHighColorClass(
                    storageBreakdown.warehouseUsed,
                    storageBreakdown.warehouseCapacity,
                    'text-amber-300',
                  )}
                >
                  {storageBreakdown.warehouseUsed}/{storageBreakdown.warehouseCapacity}
                </strong>
                {storageBreakdown.foodOverflowInWarehouse > 0 && (
                  <span
                    className="ml-1 rounded bg-amber-500/20 px-1 py-0.5 text-[9px] text-amber-300"
                    title="Food overflowing into Warehouse spoils at 100% rate"
                  >
                    +{storageBreakdown.foodOverflowInWarehouse} food
                  </span>
                )}
              </span>
              <span
                className="text-slate-200"
                title="Granary stores food only (raw + cooked) with tier-based spoilage reduction"
              >
                Granary:{' '}
                <strong
                  className={
                    storageBreakdown.granaryCapacity <= 0
                      ? 'text-slate-500'
                      : getCapacityHighColorClass(
                          storageBreakdown.granaryUsed,
                          storageBreakdown.granaryCapacity,
                          'text-lime-300',
                        )
                  }
                >
                  {storageBreakdown.granaryUsed}/{storageBreakdown.granaryCapacity}
                </strong>
              </span>
            </>
          ) : (
            <span className="text-slate-200">
              Storage:{' '}
              <strong className={getCapacityHighColorClass(storageUsed, storageCapacity, 'text-amber-300')}>
                {storageUsed}/{storageCapacity}
              </strong>
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-slate-200">
            Food:{' '}
            <strong className={getReserveLowColorClass(storedFood, popUsed, 'text-emerald-300')}>
              {formattedFood}
            </strong>
            <span
              aria-label="Net daily food balance"
              title={netFoodTitle}
              className={`rounded px-1 py-0.5 text-[10px] font-semibold ${
                netDailyFood >= 0
                  ? 'bg-emerald-500/15 text-emerald-300'
                  : 'bg-rose-500/20 text-rose-300'
              }`}
            >
              {netFoodLabel}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 text-slate-200">
            <SpriteIcon sheet="items" name="water" size={14} />
            Water:{' '}
            <strong className={getReserveLowColorClass(state.water, popUsed, 'text-sky-300')}>
              {state.water}/{waterCapacity}
            </strong>
          </span>
          <span className="text-slate-200">
            Pop:{' '}
            <strong className={getCapacityHighColorClass(popUsed, maxPop, 'text-purple-300')}>
              {popUsed}/{maxPop}
            </strong>
          </span>
        </div>
      </div>

      {Array.isArray(state.incomingAttacks) && state.incomingAttacks.length > 0 && (
        <div
          role="alert"
          aria-label="Incoming attack alert"
          className="mx-auto mt-2 flex max-w-7xl flex-wrap items-center justify-between gap-2 rounded border border-rose-500/80 bg-rose-950/75 px-3 py-1.5 text-[11px] text-rose-100"
        >
          <span>
            <strong>Incoming Attack ({state.incomingAttacks.length}):</strong>{' '}
            {state.incomingAttacks.map((atk, idx) => (
              <span key={atk.id ?? idx} className="mr-3 font-mono">
                @{atk.attackerUsername ?? 'Enemy'} ({atk.fromX},{atk.fromY})
              </span>
            ))}
          </span>
          <button
            type="button"
            onClick={() => onOpenModal('reports')}
            className="rounded border border-rose-400/60 bg-rose-900/60 px-2 py-0.5 text-[10px] font-semibold text-rose-100 hover:bg-rose-800"
          >
            View Reports
          </button>
        </div>
      )}

      {Array.isArray(village.incomingTransit) &&
        village.incomingTransit.some((e) => e.missionType === 'send_resources' || e.missionType === 'support') && (
          <div
            role="status"
            aria-label="Incoming convoys and support"
            className="mx-auto mt-2 flex max-w-7xl flex-wrap items-center justify-between gap-2 rounded border border-emerald-600/70 bg-emerald-950/55 px-3 py-1.5 text-[11px] text-emerald-100"
          >
            <div className="flex flex-wrap gap-3 font-mono">
              {village.incomingTransit
                .filter((e) => e.missionType === 'send_resources' || e.missionType === 'support')
                .map((e) => (
                  <span key={`${e.missionType}-${e.id}`}>
                    {e.missionType === 'send_resources' ? 'Incoming Convoy' : 'Incoming Support'} from @
                    {e.senderUsername} ({e.fromX},{e.fromY})
                  </span>
                ))}
            </div>
            <button
              type="button"
              onClick={() => onOpenModal('reports')}
              className="rounded border border-emerald-500/60 bg-emerald-900/60 px-2 py-0.5 text-[10px] font-semibold text-emerald-100 hover:bg-emerald-800"
            >
              View Reports
            </button>
          </div>
        )}

      {!state.isAbandoned && (state.lowConditionDays ?? 0) > 0 && (
        <div
          role="alert"
          aria-label="Low durability abandonment warning"
          className="mx-auto mt-2 flex max-w-7xl flex-wrap items-center justify-between gap-2 rounded border border-amber-500/70 bg-amber-950/65 px-3 py-1.5 text-[11px] text-amber-100"
        >
          <span>
            <strong>Low Durability Warning:</strong> Average condition &lt;20% for{' '}
            <strong className="font-mono text-amber-300">{state.lowConditionDays}/6</strong> consecutive
            in-game days (~{Math.max(0, 6 - state.lowConditionDays) * 4}h real time until abandonment).
            Open <strong>Main Hall</strong> to repair!
          </span>
        </div>
      )}

      {state.isAbandoned && (
        <div
          role="alert"
          className="mx-auto mt-2 flex max-w-7xl flex-wrap items-center justify-between gap-2 rounded border border-red-700/80 bg-red-950/75 px-3 py-1.5 text-[11px] text-red-200"
        >
          <span>
            <strong>Abandoned Village:</strong> Settlement collapsed after prolonged deprivation or
            structural decay.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {onReviveVillage && (
              <button
                type="button"
                onClick={onReviveVillage}
                className="rounded bg-emerald-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Revive Village
              </button>
            )}
            {onStartNewVillage && (
              <button
                type="button"
                onClick={onStartNewVillage}
                className="rounded bg-amber-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-amber-400"
              >
                Start New Village
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Right-sidebar stack ordered cleanly as:
 * 1) Production (`/day`)
 * 2) Units (`Free / Total`)
 * 3) Active Timers (scrollable fixed-height Going / Working / Returning timers)
 *
 * @param {object} props
 * @param {object} props.village
 * @param {object | null} [props.territory]
 * @returns {import('react').JSX.Element}
 */
export function VillageSidebarPanels({ village, territory = null, selectedTile = null }) {
  const { state, freeUnits, effectiveSpeedFactor } = village;
  const activeSpeed = effectiveSpeedFactor ?? state.speedFactor ?? 6;
  const meanAmbientTempC =
    getAmbientTemperatureCelsius(selectedTile?.temperature ?? 0.5, {
      season: village.calendar?.season,
    }) + (village.climateModifiers?.tempOffsetC ?? 0);

  const dailyProduction = getVillageDailyProductionSummary({
    buildings: state.buildings,
    territory,
    tileDetails: state.tileDetails,
    unlockedTechs: state.unlockedTechs,
    activeMythicSteel: state.activeMythicSteel ?? null,
    efficiencyPenalty: state.efficiencyPenalty ?? 0,
    animals: state.animals,
    ambientTempC: meanAmbientTempC,
    climateModifiers: village.climateModifiers ?? {},
    idleFishingBoats: village.idleFishingBoats ?? 0,
    includeFarmAttachments: false,
  });

  return (
    <div className="flex flex-col gap-3 text-xs">
      {/* 1. Production (/day) */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-3">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          Production (/day)
        </h3>
        <div className="max-h-40 overflow-y-auto pr-1">
          {dailyProduction.length === 0 ? (
            <p className="text-[11px] text-slate-500">No active production.</p>
          ) : (
            <ul className="space-y-1.5 font-mono text-[11px]">
              {dailyProduction.map((entry) => (
                <li
                  key={entry.resourceId}
                  className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/70 px-2.5 py-1.5"
                >
                  <SpriteIcon sheet="items" name={entry.resourceId} size={18} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-slate-200">{entry.name}</div>
                    <div className="truncate text-[10px] text-slate-400">
                      {entry.sources.join(', ')}
                      {entry.remainingPct !== null && entry.remainingPct !== undefined
                        ? ` · ${entry.remainingPct}% left`
                        : entry.remaining !== null
                          ? ` · ${entry.remaining.toLocaleString()} left`
                          : ''}
                    </div>
                  </div>
                  <span className="shrink-0 font-bold text-emerald-300">
                    +{entry.ratePerDay}/d
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* 2. Units */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-3">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          Units (Free / Total)
        </h3>
        <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
          {Object.keys(UNITS)
            .filter(
              (unitId) =>
                (UNITS[unitId]?.tier ?? 1) <= (village.mainBuilding?.tier ?? 1) ||
                (state.units[unitId] ?? 0) > 0,
            )
            .map((unitId) => {
              const totalCount = state.units[unitId] ?? 0;
              const freeCount = freeUnits[unitId] ?? 0;
              return (
                <UnitCard
                  key={unitId}
                  unitId={unitId}
                  count={totalCount}
                  freeCount={freeCount}
                  tier={state.unitTiers?.[unitId] ?? 1}
                  gear={state.unitGear?.[unitId] ?? null}
                  mythicSteel={state.unitMythicSteels?.[unitId] ?? null}
                  unlockedTechs={state.unlockedTechs ?? []}
                  compact
                />
              );
            })}
        </div>
      </section>

      {/* 3. Active Timers (fixed scrollable viewport) */}
      <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-3">
        <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          Active Timers ({state.tasks.length})
        </h3>
        <div className="h-44 overflow-y-auto pr-1">
          {state.tasks.length === 0 ? (
            <p className="text-[11px] text-slate-500">No active timers.</p>
          ) : (
            <ul className="space-y-1.5 font-mono text-[11px]">
              {state.tasks.map((t) => {
                const phaseInfo = getTaskPhase(t, state.virtualTimeMs);
                const overlayKey = getTaskOverlayKind(t);
                const markerKey =
                  t.kind === 'unit_action' || t.kind === 'expedition'
                    ? (t.teamType ?? 'gatherer')
                    : t.kind === 'prospect'
                      ? 'gatherer'
                      : t.kind === 'build' ||
                          t.kind === 'upgrade' ||
                          t.kind === 'upgrade_main' ||
                          t.kind === 'upgrade_tier' ||
                          t.kind === 'upgrade_wall'
                        ? 'builder'
                        : null;

                const teamTag =
                  t.kind === 'unit_action'
                    ? Object.entries(t.units ?? {})
                        .filter(([, q]) => q > 0)
                        .map(([id, q]) => `${q}${(UNITS[id]?.name ?? id)[0]}`)
                        .join('+') || UNITS[t.unitId]?.name
                    : '';

                const trainerBuilding =
                  t.kind === 'train_unit' && t.buildingInstanceId
                    ? state.buildings.find((b) => b.instanceId === t.buildingInstanceId)
                    : null;
                const coordsLabel =
                  typeof t.x === 'number' && typeof t.y === 'number'
                    ? `(${t.x}, ${t.y})`
                    : typeof t.toX === 'number' && typeof t.toY === 'number'
                      ? `(${t.toX}, ${t.toY})`
                      : trainerBuilding
                        ? BUILDINGS[trainerBuilding.buildingId]?.name ?? 'Main Hall'
                        : 'Main Hall';

                const unitBatch = t.kind === 'train_unit' && (t.quantity ?? 1) > 1 ? `${t.quantity}x ` : '';
                const craftBatch = t.quantity > 1 ? `${t.quantity}x ` : '';
                const rightLabel =
                  t.kind === 'unit_action'
                    ? `Team (${teamTag})`
                    : t.kind === 'support_return'
                      ? 'Support Returning'
                      : t.kind === 'expedition'
                        ? t.missionType === 'support'
                          ? 'March Support'
                          : t.missionType === 'send_resources'
                            ? 'Supply Convoy'
                            : t.missionType === 'war_attack'
                              ? 'Siege Attack'
                              : t.missionType === 'spy_mission'
                                ? 'Spy Mission'
                                : t.missionType === 'colonize'
                                  ? 'Colonize'
                                  : t.missionType === 'conquer_abandoned'
                                    ? 'Conquer Abandoned'
                                    : t.missionType === 'obelisk'
                                      ? `Obelisk (${OBELISK_DEPTHS[t.obeliskDepth]?.name ?? 'Depth'})`
                                      : 'Continent Expedition'
                        : t.kind === 'prospect'
                        ? 'Prospect Survey'
                        : t.kind === 'build'
                          ? `Build ${getBuildingTierConfig(t.buildingId, t.targetTier ?? 1).name}`
                          : t.kind === 'upgrade_main'
                            ? `Main -> Tier ${t.targetTier}`
                            : t.kind === 'upgrade_tier'
                              ? `${getBuildingTierConfig(t.buildingId, t.targetTier ?? 1).name} -> T${getBuildingTierConfig(t.buildingId, t.targetTier ?? 1).displayTier}`
                              : t.kind === 'upgrade_wall'
                                ? `Wall -> T${t.targetTier} L${t.targetLevel}`
                                : t.kind === 'upgrade'
                                  ? `Upgrade ${BUILDINGS[t.buildingId].name}`
                                  : t.kind === 'train_unit'
                                    ? `${unitBatch}Recruit ${UNITS[t.unitId]?.name ?? t.unitId}`
                                    : t.kind === 'research'
                                      ? `Research ${TECHNOLOGIES[t.techId].name}`
                                      : `Craft ${craftBatch}${RECIPES[t.recipeId].name}`;

                const cancelInfo =
                  !state.isAbandoned && village.cancelTask
                    ? getTaskCancelInfo(t, state.virtualTimeMs)
                    : { allowed: false, cancelMode: null };
                const canCancel = Boolean(cancelInfo.allowed && canCancelTask(t, state.virtualTimeMs).allowed);
                const cancelText =
                  cancelInfo.cancelMode === 'waiting_only'
                    ? `Cancel (${(t.quantity ?? 1) - 1})`
                    : 'Cancel';

                const sentUnitsText =
                  t.units && typeof t.units === 'object'
                    ? Object.entries(t.units)
                        .filter(([, q]) => q > 0)
                        .map(([id, q]) => `${q} ${UNITS[id]?.name ?? id}`)
                        .join(', ')
                    : t.unitId && UNITS[t.unitId]
                      ? `${t.kind === 'train_unit' ? (t.quantity ?? 1) : 1} ${UNITS[t.unitId].name}`
                      : '';

                return (
                  <li
                    key={t.id}
                    className="flex flex-col gap-1 rounded border border-slate-800 bg-slate-950/70 px-2.5 py-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-slate-200">
                      <span className="shrink-0 font-semibold text-amber-300">{coordsLabel}</span>
                      <span className="flex items-center gap-1.5 truncate font-semibold">
                        {overlayKey ? (
                          <SpriteIcon sheet="overlays" name={overlayKey} size={14} />
                        ) : markerKey ? (
                          <span
                            className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                              TEAM_MARKER_STYLES[markerKey] ?? 'bg-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                        ) : null}
                        <span className="truncate">{rightLabel}</span>
                      </span>
                    </div>

                    {sentUnitsText && t.kind !== 'train_unit' && (
                      <div className="truncate text-[10px] text-amber-200/85">
                        Units: {sentUnitsText}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="text-slate-400">
                        Conclusion:{' '}
                        {formatRealConclusionTimeHMS(phaseInfo.totalRemainingMs, activeSpeed)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => village.cancelTask(t.id)}
                            className="rounded border border-rose-700/70 bg-rose-950/70 px-1.5 py-0.5 font-semibold text-rose-200 hover:bg-rose-900/80"
                          >
                            {cancelText}
                          </button>
                        )}
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-semibold ${
                            PHASE_BADGE_STYLES[phaseInfo.phase]
                          }`}
                        >
                          {phaseInfo.phaseLabel}{' '}
                          {formatRealDurationHMS(phaseInfo.phaseRemainingMs, activeSpeed)}
                        </span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* 4. Support Garrisons (Deployed Abroad & Stationed Here) */}
      {((state.deployedSupport ?? []).length > 0 || (state.stationedSupport ?? []).length > 0) && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/75 p-3">
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-300">
            Support Garrisons
          </h3>
          <div className="space-y-2 text-[11px]">
            {(state.deployedSupport ?? []).map((entry) => {
              const summary = Object.entries(entry.units ?? {})
                .filter(([, q]) => q > 0)
                .map(([id, q]) => `${q} ${UNITS[id]?.name ?? id}`)
                .join(', ');
              return (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-950/70 px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-amber-300">
                      Deployed at ({entry.toX}, {entry.toY})
                    </div>
                    <div className="truncate font-mono text-[10px] text-slate-300">{summary}</div>
                  </div>
                  {village.recallDeployedSupport && (
                    <button
                      type="button"
                      disabled={Boolean(state.isAbandoned)}
                      onClick={() => village.recallDeployedSupport(entry.id)}
                      className="shrink-0 rounded border border-amber-600/70 bg-amber-950/60 px-2 py-0.5 font-semibold text-amber-200 hover:bg-amber-900/70 disabled:opacity-40"
                    >
                      Recall
                    </button>
                  )}
                </div>
              );
            })}
            {(state.stationedSupport ?? []).map((entry) => {
              const summary = Object.entries(entry.units ?? {})
                .filter(([, q]) => q > 0)
                .map(([id, q]) => `${q} ${UNITS[id]?.name ?? id}`)
                .join(', ');
              return (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-2 rounded border border-emerald-800/60 bg-emerald-950/30 px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-emerald-300">
                      Allied Garrison from ({entry.fromX}, {entry.fromY})
                    </div>
                    <div className="truncate font-mono text-[10px] text-slate-300">{summary}</div>
                  </div>
                  {village.sendBackStationedSupport && (
                    <button
                      type="button"
                      disabled={Boolean(state.isAbandoned)}
                      onClick={() => village.sendBackStationedSupport(entry.id)}
                      className="shrink-0 rounded border border-emerald-600/70 bg-emerald-950/60 px-2 py-0.5 font-semibold text-emerald-200 hover:bg-emerald-900/70 disabled:opacity-40"
                    >
                      Send Back
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

const STOCKPILE_TABS = [
  { id: 'all', label: 'All' },
  { id: 'food', label: 'Food' },
  { id: 'material', label: 'Materials' },
  { id: 'ore', label: 'Ores' },
  { id: 'ingot', label: 'Ingots' },
  { id: 'blueprint', label: 'Blueprints' },
];

const STOCKPILE_SORTS = [
  { id: 'name_asc', label: 'Name A–Z' },
  { id: 'name_desc', label: 'Name Z–A' },
  { id: 'qty_desc', label: 'Qty High → Low' },
  { id: 'qty_asc', label: 'Qty Low → High' },
];

/**
 * Stockpile Modal rendering category tabs, sorting, vertical item cards (`32×32` sprite, name, qty)
 * with hover details (`sizeClass`, bulk, nutrition, spoilage), and right-click/click context menu
 * (`Use`, `Destroy`, `Trade`, `Send` colony picker) powered by `<QuantitySelector />`.
 *
 * @param {object} props
 * @param {boolean} props.isOpen
 * @param {object} props.village
 * @param {Array<{ x: number, y: number }>} [props.ownedTerritories=[]]
 * @param {{ x: number, y: number } | null} [props.activeCoords=null]
 * @param {(resourceId: string, qty: number) => void} [props.onTradeItem=null]
 * @param {(params: { targetCoords: { x: number, y: number }, resourceId: string, qty: number }) => void} [props.onSendItemToColony=null]
 * @param {() => void} props.onClose
 * @returns {import('react').JSX.Element}
 */
export function StockpileModal({
  isOpen,
  village,
  ownedTerritories = [],
  activeCoords = null,
  onTradeItem = null,
  onSendItemToColony = null,
  onClose,
}) {
  const dialogRef = useRef(null);
  const backdropDownRef = useRef(false);
  const titleId = useId();
  const [activeCategory, setActiveCategory] = useState('all');
  const [sortBy, setSortBy] = useState('name_asc');
  const [hoveredItemId, setHoveredItemId] = useState(null);
  const [contextItemId, setContextItemId] = useState(null);
  const [selectedQty, setSelectedQty] = useState(1);
  const [showColonyPicker, setShowColonyPicker] = useState(false);

  const handleClose = () => {
    setActiveCategory('all');
    setHoveredItemId(null);
    setContextItemId(null);
    setShowColonyPicker(false);
    onClose();
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (isOpen && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!isOpen && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
    return undefined;
  }, [isOpen]);

  const { state, removeResource, storageUsed, storageCapacity, storageBreakdown } = village;
  const hasActiveMarket = (state.buildings ?? []).some(
    (b) => b.buildingId === 'market' && b.status === 'active',
  );
  const otherColonies = (ownedTerritories ?? []).filter(
    (t) => !activeCoords || t.x !== activeCoords.x || t.y !== activeCoords.y,
  );
  const inventoryItems = Object.entries(state.inventory ?? {}).filter(([, qty]) => qty > 0);
  const filteredItems = inventoryItems
    .filter(([id]) => {
      if (activeCategory === 'all') return true;
      const cat = RESOURCES[id]?.category ?? 'material';
      if (activeCategory === 'ore') return cat === 'ore' || cat === 'ore_nugget';
      if (activeCategory === 'blueprint') return cat === 'blueprint' || id.includes('blueprint');
      return cat === activeCategory;
    })
    .sort(([aId, aQty], [bId, bQty]) => {
      const aName = RESOURCES[aId]?.name ?? aId;
      const bName = RESOURCES[bId]?.name ?? bId;
      if (sortBy === 'name_desc') return bName.localeCompare(aName);
      if (sortBy === 'qty_desc') return bQty - aQty || aName.localeCompare(bName);
      if (sortBy === 'qty_asc') return aQty - bQty || aName.localeCompare(bName);
      return aName.localeCompare(bName);
    });

  const activeItemQty = contextItemId ? (state.inventory?.[contextItemId] ?? 0) : 0;
  const activeRes = contextItemId ? RESOURCES[contextItemId] : null;
  const clampedQty = Math.max(1, Math.min(Math.max(1, activeItemQty), selectedQty));
  const canUseActive = contextItemId === 'water_barrel' && Boolean(village.unpackWaterBarrelsAction);
  const canTradeActive =
    hasActiveMarket && contextItemId !== 'water_barrel' && Boolean(onTradeItem) && !state.isAbandoned;
  const canSendActive = otherColonies.length > 0 && Boolean(onSendItemToColony) && !state.isAbandoned;

  const selectItem = (id, qty) => {
    setContextItemId(id);
    setSelectedQty(Math.max(1, Math.min(qty, 1)));
    setShowColonyPicker(false);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={handleClose}
      onCancel={(e) => {
        e.preventDefault();
        handleClose();
      }}
      onPointerDown={(e) => {
        backdropDownRef.current = e.button === 0 && e.target === dialogRef.current;
      }}
      onClick={(e) => {
        if (backdropDownRef.current && e.button === 0 && e.target === dialogRef.current) {
          handleClose();
        }
        backdropDownRef.current = false;
      }}
      className="m-auto w-full max-w-3xl rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/75"
    >
      {isOpen && (
        <>
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div>
              <h2 id={titleId} className="text-base font-bold text-amber-300">
                Stockpile ({storageUsed}/{storageCapacity})
              </h2>
              {storageBreakdown && (
                <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[10px]">
                  <span className="rounded border border-amber-700/60 bg-amber-950/40 px-1.5 py-0.5 text-amber-200">
                    Warehouse: {storageBreakdown.warehouseUsed}/{storageBreakdown.warehouseCapacity}
                  </span>
                  <span className="rounded border border-lime-700/60 bg-lime-950/40 px-1.5 py-0.5 text-lime-200">
                    Granary: {storageBreakdown.granaryUsed}/{storageBreakdown.granaryCapacity}
                  </span>
                  {storageBreakdown.foodOverflowInWarehouse > 0 && (
                    <span className="rounded border border-rose-700/60 bg-rose-950/40 px-1.5 py-0.5 text-rose-200">
                      +{storageBreakdown.foodOverflowInWarehouse} overflow food in Warehouse (no preservation)
                    </span>
                  )}
                </div>
              )}
              <p className="text-[11px] text-slate-400">
                Left-click or right-click any card for actions (Use, Destroy, Trade, Send).
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              Close
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5 text-xs">
            <div role="tablist" aria-label="Stockpile categories" className="flex flex-wrap gap-1.5">
              {STOCKPILE_TABS.map((tab) => {
                const active = activeCategory === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setActiveCategory(tab.id);
                      setContextItemId(null);
                      setShowColonyPicker(false);
                    }}
                    className={`rounded-md border px-2.5 py-1 font-medium transition ${
                      active
                        ? 'border-amber-500/70 bg-amber-500/20 text-amber-200'
                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
              <span>Sort</span>
              <select
                aria-label="Sort stockpile items"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-[11px] text-slate-200"
              >
                {STOCKPILE_SORTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Option S1: Fixed-height Pinned Item Details Bar directly above card grid */}
          {(() => {
            const inspectedId = hoveredItemId ?? contextItemId ?? filteredItems[0]?.[0] ?? null;
            const inspectedQty = inspectedId ? (state.inventory?.[inspectedId] ?? 0) : 0;
            const inspectedRes = inspectedId ? RESOURCES[inspectedId] : null;
            const iSize = inspectedRes?.sizeClass ?? 1;
            const iBulk = inspectedQty * iSize;
            const iSpoilPct = inspectedRes?.spoilRatePerDay
              ? Math.round(inspectedRes.spoilRatePerDay * 100)
              : 0;
            return (
              <div
                aria-label="Pinned item details"
                className="mt-3 flex h-[72px] items-center gap-3 rounded-lg border border-slate-700/80 bg-slate-950/90 px-3 py-2 text-xs"
              >
                {inspectedId && inspectedQty > 0 ? (
                  <>
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-slate-900">
                      <SpriteIcon sheet="items" name={inspectedId} size={32} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate font-semibold text-amber-300">
                          {inspectedRes?.name ?? inspectedId}
                        </span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                          {inspectedRes?.category ?? 'material'}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-emerald-300">
                          ×{inspectedQty.toLocaleString()}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] text-slate-300">
                        <span>
                          Size: <strong className="text-slate-100">{iSize}</strong> (Bulk:{' '}
                          <strong className="text-slate-100">{iBulk.toLocaleString()}</strong>)
                        </span>
                        {inspectedRes?.foodValue > 0 && (
                          <span className="text-emerald-300">
                            Nutrition: {inspectedRes.foodValue} food
                          </span>
                        )}
                        {iSpoilPct > 0 && (
                          <span className="text-rose-300">Spoils: {iSpoilPct}%/d</span>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-[11px] text-slate-500">
                    Hover or select any stockpile card to inspect size, bulk, nutrition, and spoilage.
                  </p>
                )}
              </div>
            );
          })()}

          <div className="mt-2.5 max-h-[42vh] overflow-x-hidden overflow-y-auto pr-1">
            {inventoryItems.length === 0 ? (
              <p className="text-xs text-slate-500">Storage empty.</p>
            ) : filteredItems.length === 0 ? (
              <p className="text-xs text-slate-500">No items in this category.</p>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
                {filteredItems.map(([id, qty]) => {
                  const res = RESOURCES[id];
                  const isSelected = contextItemId === id;

                  return (
                    <button
                      key={id}
                      type="button"
                      aria-label={`${res?.name ?? id} item card`}
                      onMouseEnter={() => setHoveredItemId(id)}
                      onMouseLeave={() => setHoveredItemId(null)}
                      onFocus={() => setHoveredItemId(id)}
                      onClick={() => {
                        if (isSelected) {
                          setContextItemId(null);
                          setShowColonyPicker(false);
                        } else {
                          selectItem(id, qty);
                        }
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        selectItem(id, qty);
                      }}
                      className={`flex flex-col items-center gap-1 rounded-lg border p-2.5 text-center transition ${
                        isSelected
                          ? 'border-amber-400 bg-amber-500/15'
                          : 'border-slate-800 bg-slate-950/80 hover:border-slate-600'
                      }`}
                    >
                      <div
                        data-item-icon={id}
                        className="flex h-10 w-10 items-center justify-center rounded-md border border-slate-700/80 bg-slate-900"
                      >
                        <SpriteIcon sheet="items" name={id} size={32} />
                      </div>
                      <span className="max-w-full truncate text-[11px] font-semibold text-slate-100">
                        {res?.name ?? id}
                      </span>
                      <span className="font-mono text-xs font-bold text-emerald-300">
                        {qty.toLocaleString()}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {contextItemId && activeItemQty > 0 && (
            <div
              role="menu"
              aria-label={`Item actions for ${activeRes?.name ?? contextItemId}`}
              className="mt-4 space-y-2.5 rounded-lg border border-amber-600/50 bg-slate-950 p-3 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-amber-200">
                  <SpriteIcon sheet="items" name={contextItemId} size={20} />
                  <span>
                    {activeRes?.name ?? contextItemId} ({activeItemQty.toLocaleString()})
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setContextItemId(null);
                    setShowColonyPicker(false);
                  }}
                  className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>

              <QuantitySelector
                label={`Amount for ${activeRes?.name ?? contextItemId}`}
                value={clampedQty}
                min={1}
                max={activeItemQty}
                disabled={Boolean(state.isAbandoned)}
                onChange={(nextVal) => setSelectedQty(Math.max(1, nextVal))}
                compact
              />

              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {canUseActive && (
                  <>
                    <button
                      type="button"
                      disabled={
                        Boolean(state.isAbandoned) ||
                        (state.water ?? 0) >= (village.waterCapacity ?? 0)
                      }
                      onClick={() => village.unpackWaterBarrelsAction(clampedQty)}
                      className="rounded bg-sky-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                    >
                      Use ({clampedQty} → +{clampedQty * 100} Jars)
                    </button>
                    <button
                      type="button"
                      disabled={
                        Boolean(state.isAbandoned) ||
                        (state.water ?? 0) >= (village.waterCapacity ?? 0)
                      }
                      onClick={() => village.unpackWaterBarrelsAction('fill')}
                      className="rounded border border-sky-600/70 bg-sky-950/60 px-2.5 py-1 font-semibold text-sky-200 hover:bg-sky-900/70 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Fill Cistern
                    </button>
                  </>
                )}

                <button
                  type="button"
                  disabled={!canTradeActive}
                  title={
                    hasActiveMarket
                      ? 'Open Market with this item pre-selected'
                      : 'Build a Market first to trade items'
                  }
                  onClick={() => onTradeItem?.(contextItemId, clampedQty)}
                  className="rounded border border-amber-600/70 bg-amber-950/60 px-2.5 py-1 font-semibold text-amber-200 hover:bg-amber-900/70 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Trade
                </button>

                <button
                  type="button"
                  disabled={!canSendActive}
                  title={
                    otherColonies.length > 0
                      ? 'Send this item to one of your colonies'
                      : 'Colonize another territory first to send cargo'
                  }
                  onClick={() => setShowColonyPicker((v) => !v)}
                  className="rounded border border-emerald-600/70 bg-emerald-950/60 px-2.5 py-1 font-semibold text-emerald-200 hover:bg-emerald-900/70 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Send to Colony
                </button>

                <button
                  type="button"
                  disabled={Boolean(state.isAbandoned)}
                  aria-label={`Remove ${activeRes?.name ?? contextItemId}`}
                  onClick={() => {
                    removeResource(contextItemId, clampedQty);
                    setContextItemId(null);
                    setSelectedQty(1);
                    setShowColonyPicker(false);
                  }}
                  className="ml-auto rounded border border-rose-700/70 bg-rose-950/70 px-2.5 py-1 font-semibold text-rose-200 hover:bg-rose-900/70 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Destroy ({clampedQty})
                </button>
              </div>

              {showColonyPicker && otherColonies.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 rounded border border-emerald-800/60 bg-emerald-950/25 p-2 text-[11px]">
                  <span className="font-semibold text-emerald-200">Select Destination:</span>
                  {otherColonies.map((col, idx) => (
                    <button
                      key={`${col.x},${col.y}`}
                      type="button"
                      onClick={() => {
                        onSendItemToColony?.({
                          targetCoords: { x: col.x, y: col.y },
                          resourceId: contextItemId,
                          qty: clampedQty,
                        });
                        setShowColonyPicker(false);
                        setContextItemId(null);
                      }}
                      className="rounded border border-emerald-600/60 bg-slate-950 px-2 py-0.5 font-mono text-emerald-200 hover:bg-emerald-900/60"
                    >
                      Colony {idx + 1} ({col.x}, {col.y})
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </dialog>
  );
}

/**
 * Unlocked Technologies Modal presenting all discovered/researched techs.
 *
 * @param {object} props
 * @param {boolean} props.isOpen
 * @param {string[]} props.unlockedTechs
 * @param {() => void} props.onClose
 * @returns {import('react').JSX.Element}
 */
export function TechnologiesModal({ isOpen, unlockedTechs, inventory = {}, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  useNativeDialogSync(dialogRef, isOpen, onClose);
  const unlockedSet = new Set(unlockedTechs ?? []);
  const ruinUnlocked = ACADEMY_BALANCE.ruin.pool.filter((id) => unlockedSet.has(id));
  const obeliskUnlocked = ACADEMY_BALANCE.obelisk.pool.filter((id) => unlockedSet.has(id));
  const ancientBpStock = inventory?.ancient_blueprint ?? 0;
  const obeliskBpStock = inventory?.obelisk_blueprint ?? 0;

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/75"
    >
      {isOpen && (
        <>
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 id={titleId} className="text-base font-bold text-sky-300">
              Unlocked Technologies ({unlockedTechs.length})
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              Close
            </button>
          </div>

          <div className="mt-4 max-h-80 space-y-2 overflow-y-auto pr-1 text-xs">
            <div className="space-y-1.5 border-b border-slate-800 pb-2.5">
              <div className="rounded-lg border border-purple-500/40 bg-purple-950/30 p-2.5">
                <div className="flex items-center justify-between font-semibold text-purple-200">
                  <span>
                    Ruin Blueprints Decrypted ({ruinUnlocked.length}/{ACADEMY_BALANCE.ruin.pool.length})
                  </span>
                  <span className="font-mono text-[11px] text-purple-300">
                    In Stock: {ancientBpStock} Ancient Blueprint(s)
                  </span>
                </div>
                {ruinUnlocked.length > 0 && (
                  <p className="mt-0.5 text-[11px] text-slate-300">
                    Unlocked: {ruinUnlocked.map((id) => TECHNOLOGIES[id]?.name ?? id).join(', ')}
                  </p>
                )}
              </div>
              <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-2.5">
                <div className="flex items-center justify-between font-semibold text-amber-200">
                  <span>
                    Obelisk Blueprints Decrypted ({obeliskUnlocked.length}/
                    {ACADEMY_BALANCE.obelisk.pool.length})
                  </span>
                  <span className="font-mono text-[11px] text-amber-300">
                    In Stock: {obeliskBpStock} Obelisk Blueprint(s)
                  </span>
                </div>
                {obeliskUnlocked.length > 0 && (
                  <p className="mt-0.5 text-[11px] text-slate-300">
                    Unlocked: {obeliskUnlocked.map((id) => TECHNOLOGIES[id]?.name ?? id).join(', ')}
                  </p>
                )}
              </div>
            </div>
            {unlockedTechs.length === 0 ? (
              <p className="text-slate-500">No technologies unlocked yet.</p>
            ) : (
              unlockedTechs.map((techId) => {
                const tech = TECHNOLOGIES[techId];
                return (
                  <div
                    key={techId}
                    className="rounded-lg border border-amber-500/30 bg-slate-950/80 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-200">
                        {tech?.name ?? techId}
                      </span>
                      {tech?.age && (
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] capitalize text-slate-300">
                          {tech.age} Age
                        </span>
                      )}
                    </div>
                    {tech?.description && (
                      <p className="mt-1 text-[11px] text-slate-400">{tech.description}</p>
                    )}
                    {(() => {
                      const unlockInfo = getTechnologyUnlockSummary(techId);
                      const chipTone = {
                        age: 'border-amber-600/60 bg-amber-950/60 text-amber-200',
                        modifier: 'border-emerald-700/60 bg-emerald-950/60 text-emerald-200',
                        building: 'border-sky-700/60 bg-sky-950/60 text-sky-200',
                        unit: 'border-amber-700/60 bg-amber-950/50 text-amber-200',
                        recipe: 'border-indigo-700/60 bg-indigo-950/60 text-indigo-200',
                        refit: 'border-violet-700/60 bg-violet-950/60 text-violet-200',
                      };
                      return unlockInfo.chips.length > 0 ? (
                        <div className="mt-1.5 flex flex-wrap gap-1 font-mono text-[10px]">
                          {unlockInfo.chips.map((chip, idx) => (
                            <span
                              key={`${chip.kind}-${chip.label}-${idx}`}
                              title={chip.title}
                              className={`rounded border px-1.5 py-0.5 ${chipTone[chip.kind] ?? chipTone.building}`}
                            >
                              {chip.label}
                            </span>
                          ))}
                        </div>
                      ) : null;
                    })()}
                  </div>
                );
              })
            )}
          </div>
        </>
      )}
    </dialog>
  );
}

/**
 * Village Activity Log Modal displaying recent settlement events and expedition logs.
 *
 * @param {object} props
 * @param {boolean} props.isOpen
 * @param {string[]} props.logs
 * @param {() => void} props.onClose
 * @returns {import('react').JSX.Element}
 */
const LOG_CATEGORY_BADGE = {
  war: { label: 'WAR', cls: 'border-rose-600/60 bg-rose-950/60 text-rose-200' },
  economy: { label: 'ECON', cls: 'border-emerald-600/60 bg-emerald-950/60 text-emerald-200' },
  build: { label: 'BUILD', cls: 'border-sky-600/60 bg-sky-950/60 text-sky-200' },
  survival: { label: 'SURV', cls: 'border-amber-600/60 bg-amber-950/60 text-amber-200' },
};

export function VillageLogModal({ isOpen, logs, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const [activeCat, setActiveCat] = useState('all');
  useNativeDialogSync(dialogRef, isOpen, onClose);

  const normalized = (Array.isArray(logs) ? logs : []).map((entry, idx) =>
    normalizeLogEntry(entry, 0, idx),
  );
  const counts = { all: normalized.length, war: 0, economy: 0, build: 0, survival: 0 };
  for (const item of normalized) {
    counts[item.category] = (counts[item.category] ?? 0) + 1;
  }
  const visible =
    activeCat === 'all' ? normalized : normalized.filter((item) => item.category === activeCat);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-full max-w-2xl rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/75"
    >
      {isOpen && (
        <>
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h2 id={titleId} className="text-base font-bold text-slate-200">
              Village Log ({normalized.length})
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              Close
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Village log categories"
            className="mt-3 flex flex-wrap gap-1.5 text-[11px]"
          >
            {LOG_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={activeCat === cat.id}
                onClick={() => setActiveCat(cat.id)}
                className={`rounded border px-2.5 py-1 transition ${
                  activeCat === cat.id
                    ? 'border-amber-500/80 bg-amber-500/20 font-semibold text-amber-200'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                {cat.label} ({counts[cat.id] ?? 0})
              </button>
            ))}
          </div>

          <ul
            aria-label="Village activity log"
            className="mt-3 max-h-80 space-y-1.5 overflow-y-auto pr-1 font-mono text-[11px] text-slate-300"
          >
            {visible.length === 0 ? (
              <li className="py-4 text-center text-slate-500">
                No events recorded in this category yet.
              </li>
            ) : (
              visible.map((entry) => {
                const badge = LOG_CATEGORY_BADGE[entry.category] ?? LOG_CATEGORY_BADGE.economy;
                return (
                  <li
                    key={entry.id}
                    className="flex items-start gap-2 rounded border border-slate-800 bg-slate-950/70 px-2.5 py-1.5"
                  >
                    <span
                      className={`mt-0.5 shrink-0 rounded border px-1 py-0.5 text-[9px] font-bold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    <span className="min-w-0 flex-1 break-words">{entry.text}</span>
                  </li>
                );
              })
            )}
          </ul>
        </>
      )}
    </dialog>
  );
}
