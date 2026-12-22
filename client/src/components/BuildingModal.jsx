import { useEffect, useId, useRef, useState } from 'react';
import {
  AGES,
  AGE_TIERS,
  BUILDINGS,
  MYTHIC_STEEL_SPECS,
  PORT_BALANCE,
  PORT_VESSEL_UNIT_IDS,
  RECIPES,
  RESOURCES,
  ROCK_TYPES,
  TECHNOLOGIES,
  UNITS,
  canBuildOrUpgradeBuilding,
  canCancelTask,
  calculateBuildingRepairCost,
  calculateLevelUpgradeCost,
  calculateLevelUpgradeTimeHours,
  calculateMarketTransportCap,
  calculatePortVesselCap,
  calculateRepairAllCost,
  calculateScaledActionHours,
  canDemolishBuilding,
  getAcademyBlueprintOptions,
  getActivePortVesselCount,
  getActiveTransportUnitCount,
  getBuildingCraftLines,
  getBuildingTierConfig,
  getBuildingTierUpgradeRule,
  getBuildingUpgradePreview,
  getBuildingWorkersRequired,
  getCapitalPromotionRule,
  getEffectiveTileProtection,
  getMainTierChangeRule,
  getTaskCancelInfo,
  getTechnologyUnlockSummary,
  getUnitCombatStats,
  getUnitMythicRefitRules,
  getUnitRefitRule,
  getUnitTrainingCost,
  groupBuildingRecipesByOutput,
  isTechTriggerSatisfied,
  resolveActiveUnitGear,
  resolveRecipeInputs,
} from '@obelisk/shared';
import CopperAgeBuildingPanels from './CopperAgeBuildingPanels.jsx';
import CostInline from './CostInline.jsx';
import SpriteIcon from './SpriteIcon.jsx';
import {
  formatRealDurationHMS,
  formatRealHoursHMS,
  getUnitAvailabilityColorClass,
} from '../utils/timeFormat.js';

/**
 * Native `<dialog>` building inspector and management modal.
 * Supports active-while-upgrading controls, building condition & repair/repair-all,
 * safe demolition, unit costs & dismissal, `[Research] -> [Craft]` tech transformation,
 * bottom Researched Technologies dropdown, output-grouped single Craft buttons, and previews.
 *
 * @param {object} props
 * @returns {import('react').JSX.Element | null}
 */
export default function BuildingModal({
  building,
  state,
  village,
  territory,
  maxPop,
  popUsed,
  freeUnits,
  isSandbox = false,
  marketPreselectedItem = null,
  onClearMarketPreselect = null,
  onOpenStockpile = null,
  onClose,
  onTrainUnit,
  onRefitUnitTier,
  onRefitUnitMythicSteel,
  onSetActiveMythicSteel,
  onDismissUnit,
  onUpgradeBuilding,
  onUpgradeBuildingTier,
  onChangeMainTier,
  onStartCraft,
  onStartResearch,
  onRepairBuilding,
  onRepairAllBuildings,
  onCancelTask,
  onDemolishBuilding,
}) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const [craftQuantities, setCraftQuantities] = useState({});
  const [selectedVariants, setSelectedVariants] = useState({});
  const [slotPreferencesByRecipe, setSlotPreferencesByRecipe] = useState({});
  const [confirmDestroy, setConfirmDestroy] = useState(false);

  const handleModalClose = () => {
    setConfirmDestroy(false);
    onClose();
  };

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (building && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    } else if (!building && dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }

    if (!building || 'closedBy' in HTMLDialogElement.prototype) return undefined;

    let pressedOutside = false;
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e) => {
      if (pressedOutside && isOutside(e)) {
        setConfirmDestroy(false);
        onClose();
      }
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, [building, onClose]);

  const def = building ? BUILDINGS[building.buildingId] : null;
  const activeTier = building ? (building.tier ?? def?.tier ?? 1) : 1;
  const tierConfig = building ? getBuildingTierConfig(building.buildingId, activeTier) : null;
  const isAbandoned = Boolean(state.isAbandoned);
  const main = state.buildings.find((b) => b.buildingId === 'main') ?? building;
  const isCapital = Boolean(state.isCapital);
  const ageLabel = building ? (AGES[activeTier - 1] ?? 'stone') : 'stone';
  const activeSpeed = village?.effectiveSpeedFactor ?? state.speedFactor ?? 6;
  const effPenalty = state.efficiencyPenalty ?? 0;
  const dismissUnitFn = onDismissUnit ?? village?.dismissUnit;
  const refitUnitFn = onRefitUnitTier ?? village?.refitUnitTier;
  const refitMythicFn = onRefitUnitMythicSteel ?? village?.refitUnitMythicSteel;
  const setActiveMythicFn = onSetActiveMythicSteel ?? village?.setActiveMythicSteel;
  const repairFn = onRepairBuilding ?? village?.repairBuilding;
  const repairAllFn = onRepairAllBuildings ?? village?.repairAllBuildings;
  const cancelTaskFn = onCancelTask ?? village?.cancelTask;
  const demolishFn = onDemolishBuilding ?? village?.demolishBuilding;

  const activeBuildTask = building
    ? state.tasks.find(
        (t) =>
          (t.kind === 'build' ||
            t.kind === 'upgrade' ||
            t.kind === 'upgrade_main' ||
            t.kind === 'upgrade_tier') &&
          t.instanceId === building.instanceId,
      )
    : null;
  const activeCraftOrResearch = building
    ? state.tasks
        .filter(
          (t) =>
            (t.kind === 'craft' ||
              t.kind === 'research' ||
              t.kind === 'train_unit' ||
              t.kind === 'academy_blueprint') &&
            t.buildingInstanceId === building.instanceId,
        )
        .sort((a, b) => (a.startedAtMs ?? 0) - (b.startedAtMs ?? 0))
    : [];

  const nextLevel = (building?.level ?? 1) + 1;
  const levelUpgradeRule = building
    ? canBuildOrUpgradeBuilding({
        buildingId: building.buildingId,
        currentLevel: building.level,
        targetLevel: nextLevel,
        buildingTier: building.tier,
        mainTier: main.tier,
        unlockedTechs: state.unlockedTechs,
        unlockedBlueprints: state.unlockedBlueprints ?? [],
      })
    : null;
  const levelUpgradeCost = building
    ? calculateLevelUpgradeCost(building.buildingId, activeTier, nextLevel)
    : {};
  const levelUpgradeHours = building
    ? calculateLevelUpgradeTimeHours(building.buildingId, activeTier, nextLevel)
    : 0;
  const levelUpgradeWorkerDelta = building
    ? getBuildingWorkersRequired(building.buildingId, activeTier, nextLevel) -
      getBuildingWorkersRequired(building.buildingId, activeTier, building.level ?? 1)
    : 0;
  const isTestMode = Boolean(state.testMode);
  const canAffordLevelUpgrade =
    isTestMode ||
    Object.entries(levelUpgradeCost).every(([id, q]) => (state.inventory[id] ?? 0) >= q);
  const canCoverLevelWorkers = isTestMode || popUsed + levelUpgradeWorkerDelta <= maxPop;
  const tierResetRule =
    building && building.buildingId !== 'main' && activeTier < (def?.maxTier ?? 3)
      ? getBuildingTierUpgradeRule({ building, mainTier: main.tier })
      : null;

  const tierUpRule =
    building?.buildingId === 'main' && building.tier < (def?.maxTier ?? AGES.length)
      ? getMainTierChangeRule({
          currentMainTier: building.tier,
          targetMainTier: building.tier + 1,
          unlockedTechs: state.unlockedTechs,
          hasExistingCapital: Boolean(village?.hasExistingCapital),
        })
      : null;

  const isUpgrading = Boolean(activeBuildTask) && building?.status === 'active';
  const upgradePreview = building ? getBuildingUpgradePreview({ building }) : null;
  const conditionPct = Math.round(building?.condition ?? 100);
  const graceDays = building?.graceDaysRemaining ?? 0;
  const repairCost = building ? calculateBuildingRepairCost(building) : {};
  const needsRepair =
    Boolean(building) &&
    building.status === 'active' &&
    ((building.condition ?? 100) < 100 || Object.keys(repairCost).length > 0);
  const canRepair =
    !isAbandoned &&
    needsRepair &&
    (isTestMode ||
      (Object.keys(repairCost).length > 0 &&
        Object.entries(repairCost).every(([id, q]) => (state.inventory[id] ?? 0) >= q)));

  const repairAllCost =
    building?.buildingId === 'main' ? calculateRepairAllCost(state.buildings) : {};
  const hasAnyDamaged =
    state.buildings.some((b) => b.status === 'active' && (b.condition ?? 100) < 100) ||
    Object.keys(repairAllCost).length > 0;
  const canRepairAll =
    !isAbandoned &&
    hasAnyDamaged &&
    (isTestMode ||
      (Object.keys(repairAllCost).length > 0 &&
        Object.entries(repairAllCost).every(([id, q]) => (state.inventory[id] ?? 0) >= q)));

  const demolishCheck =
    building && building.buildingId !== 'main'
      ? canDemolishBuilding({
          building,
          buildings: state.buildings,
          units: state.units ?? {},
          starvationPopLoss: state.starvationPopLoss ?? 0,
        })
      : null;

  // Sequential tech visibility: only surface the next tech upgrade once all prerequisites complete.
  const pendingTechs = def
    ? def.researchesTechs.filter((id) => {
        const t = TECHNOLOGIES[id];
        if (!t || state.unlockedTechs.includes(id)) return false;
        if ((AGE_TIERS[t.age] ?? 1) > activeTier) return false;
        return (t.prerequisites ?? []).every((p) => state.unlockedTechs.includes(p));
      })
    : [];
  const researchedTechs = def
    ? def.researchesTechs.filter(
        (id) => state.unlockedTechs.includes(id) && !TECHNOLOGIES[id]?.unlocksRecipe,
      )
    : [];
  const recipeGroups = def
    ? groupBuildingRecipesByOutput({
        recipeIds: def.craftsRecipes,
        buildingTier: activeTier,
        unlockedTechs: state.unlockedTechs,
        inventory: state.inventory,
        water: state.water ?? 0,
        slotPreferences: slotPreferencesByRecipe,
      })
    : [];

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={titleId}
      onClose={handleModalClose}
      className="m-auto w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/75"
    >
      {building && def ? (
        <>
          <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3">
            <div className="flex items-start gap-2.5">
              <SpriteIcon
                sheet="buildings"
                name={`${building.buildingId}_t${activeTier}`}
                size={36}
                className="rounded border border-slate-700 bg-slate-950 p-0.5"
              />
              <div>
              <h2 id={titleId} className="text-base font-bold text-amber-300">
                {tierConfig?.name ?? def.name} · ({building.x}, {building.y})
              </h2>
              <p className="text-xs text-slate-400">
                Tier {building.buildingId === 'main' ? building.tier : (tierConfig?.displayTier ?? building.tier)} (
                <span className="capitalize">{ageLabel} Age</span>) · Level{' '}
                {building.level}/{tierConfig?.maxLevel ?? def.maxLevel} ·{' '}
                <span
                  className={
                    conditionPct >= 60
                      ? 'text-emerald-300'
                      : conditionPct >= 25
                        ? 'text-amber-300'
                        : 'text-rose-400'
                  }
                >
                  Condition: {conditionPct}%
                </span>
                {graceDays > 0 ? ` (${graceDays}d buffer)` : ''}
              </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleModalClose}
              className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              Close
            </button>
          </div>

          {(() => {
            const cur = upgradePreview?.current ?? {};
            const tileProt = getEffectiveTileProtection({
              buildings: state.buildings,
              wall: state.wall,
              isCapital,
              x: building.x,
              y: building.y,
            });
            const bonusParts = [
              cur.actionSpeedPct > 0
                ? `${upgradePreview?.speedLabel ?? 'Speed'}: ${cur.actionSpeedPct}%`
                : null,
              cur.craftLines > 0 ? `Lines: ${cur.craftLines}` : null,
              cur.storage > 0 ? `Storage: +${cur.storage}` : null,
              cur.preservedStorage > 0 ? `Granary: +${cur.preservedStorage}` : null,
              cur.popCap > 0 ? `Pop: +${cur.popCap}` : null,
              cur.waterCap > 0 ? `Water: +${cur.waterCap}` : null,
              cur.vesselCap > 0 ? `Vessel Cap: ${cur.vesselCap}` : null,
              cur.cityZoneTiles > 0 ? `City Zone: ${cur.cityZoneTiles} tiles` : null,
              cur.farmYieldPct > 0 ? `Yield: ${cur.farmYieldPct}%` : null,
              cur.maxAttachments > 0 ? `Attachments: ${cur.maxAttachments}` : null,
              cur.penCapacity > 0 ? `Pen Cap: ${cur.penCapacity}` : null,
              cur.productionPerDay > 0 ? `Output: +${cur.productionPerDay}/d` : null,
              def.id === 'watchtower' && cur.wallDefensePercent > 0
                ? `3×3 Aura Defense: ${cur.wallDefensePercent}%`
                : tileProt.defensePercent > 0
                  ? `Tile Protection: ${tileProt.defensePercent}%`
                  : null,
            ].filter(Boolean);

            return bonusParts.length > 0 ? (
              <p className="mt-2 font-mono text-[11px] text-emerald-300">
                {bonusParts.join(' · ')}
              </p>
            ) : null;
          })()}

          {building.status === 'constructing' ? (
            <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-amber-300">Building...</div>
                {!isAbandoned &&
                  activeBuildTask &&
                  cancelTaskFn &&
                  canCancelTask(activeBuildTask, state.virtualTimeMs).allowed && (
                    <button
                      type="button"
                      onClick={() => {
                        cancelTaskFn(activeBuildTask.id);
                        handleModalClose();
                      }}
                      className="rounded border border-rose-700/70 bg-rose-950/70 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-900/80"
                    >
                      Cancel
                    </button>
                  )}
              </div>
              <div className="mt-1 font-mono text-slate-200">
                Completion in:{' '}
                {formatRealDurationHMS(
                  (building.completedAtMs ?? state.virtualTimeMs) - state.virtualTimeMs,
                  activeSpeed,
                )}
              </div>
              {activeBuildTask?.returnsAtMs && (
                <div className="mt-0.5 font-mono text-slate-400">
                  Builder returns to Main in:{' '}
                  {formatRealDurationHMS(activeBuildTask.returnsAtMs - state.virtualTimeMs, activeSpeed)}
                </div>
              )}
            </div>
          ) : (
            <div className="mt-4 space-y-4 text-xs">
              {isUpgrading && activeBuildTask && (
                <div
                  role="status"
                  className="rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-amber-300">
                      Upgrading... (Building remains active)
                    </div>
                    {!isAbandoned &&
                      cancelTaskFn &&
                      canCancelTask(activeBuildTask, state.virtualTimeMs).allowed && (
                        <button
                          type="button"
                          onClick={() => cancelTaskFn(activeBuildTask.id)}
                          className="rounded border border-rose-700/70 bg-rose-950/70 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-900/80"
                        >
                          Cancel
                        </button>
                      )}
                  </div>
                  <div className="mt-1 font-mono text-slate-200">
                    Completion in:{' '}
                    {formatRealDurationHMS(
                      (activeBuildTask.completedAtMs ?? state.virtualTimeMs) - state.virtualTimeMs,
                      activeSpeed,
                    )}
                  </div>
                  {activeBuildTask.returnsAtMs &&
                    activeBuildTask.returnsAtMs !== activeBuildTask.completedAtMs && (
                      <div className="mt-0.5 font-mono text-slate-400">
                        Builder returns to Main in:{' '}
                        {formatRealDurationHMS(activeBuildTask.returnsAtMs - state.virtualTimeMs, activeSpeed)}
                      </div>
                    )}
                </div>
              )}

              {/* Building Repair / Repair All */}
              {(needsRepair || (building.buildingId === 'main' && hasAnyDamaged)) && (
                <section className="space-y-2 rounded-lg border border-amber-700/50 bg-slate-950/80 p-3">
                  {needsRepair && repairFn && (
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-amber-200">
                          Repair Building ({conditionPct}% → 100%)
                        </div>
                        <div className="text-[11px] text-slate-400">
                          Cost:{' '}
                          {isTestMode ? (
                            <span className="text-fuchsia-300">Free (Test Mode)</span>
                          ) : (
                            <CostInline cost={repairCost} inventory={state.inventory} />
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canRepair}
                        onClick={() => repairFn(building.instanceId)}
                        className={`rounded px-2.5 py-1 font-semibold ${
                          canRepair
                            ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                            : 'cursor-not-allowed bg-slate-800 text-slate-500'
                        }`}
                      >
                        Repair
                      </button>
                    </div>
                  )}

                  {building.buildingId === 'main' && hasAnyDamaged && repairAllFn && (
                    <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-2">
                      <div>
                        <div className="font-semibold text-sky-200">Repair All Buildings</div>
                        <div className="text-[11px] text-slate-400">
                          Total Cost:{' '}
                          {isTestMode ? (
                            <span className="text-fuchsia-300">Free (Test Mode)</span>
                          ) : (
                            <CostInline cost={repairAllCost} inventory={state.inventory} />
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={!canRepairAll}
                        onClick={() => repairAllFn()}
                        className={`rounded px-2.5 py-1 font-semibold ${
                          canRepairAll
                            ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                            : 'cursor-not-allowed bg-slate-800 text-slate-500'
                        }`}
                      >
                        Repair All
                      </button>
                    </div>
                  )}
                </section>
              )}

              {/* MAIN Unit Training */}
              {def.trainsUnits.length > 0 && (
                <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="font-semibold text-slate-100">Train Units</h3>
                    <span className="font-mono text-[11px] text-slate-400">
                      Pop Used: {popUsed}/{maxPop}
                    </span>
                  </div>

                  <div className="grid gap-2">
                    {def.trainsUnits
                      .filter((unitId) => (main?.tier ?? 1) >= (UNITS[unitId]?.tier ?? 1))
                      .map((unitId) => {
                        const u = UNITS[unitId];
                        const curCount = state.units[unitId] ?? 0;
                        const curUnitTier = state.unitTiers?.[unitId] ?? u.tier;
                        const activeGear = u.gearSlots
                          ? resolveActiveUnitGear({
                              unitId,
                              unlockedTechs: state.unlockedTechs,
                              equippedGear: state.unitGear?.[unitId] ?? null,
                              unitCount: curCount,
                              legacyTier: curUnitTier,
                            })
                          : null;
                        const unitCost = getUnitTrainingCost(
                          unitId,
                          state.unlockedTechs,
                          state.unitTiers,
                          activeGear ? { ...(state.unitGear ?? {}), [unitId]: activeGear } : null,
                          activeGear ? { ...(state.units ?? {}), [unitId]: 1 } : null,
                        );
                        const canAffordUnit =
                          isTestMode ||
                          Object.entries(unitCost).every(([id, q]) => (state.inventory[id] ?? 0) >= q);
                        const missingAnimals = Object.entries(u.requiredAnimal ?? {}).filter(
                          ([animalId, q]) => (state.animals?.[animalId] ?? 0) < q,
                        );
                        const hasAnimals = isTestMode || missingAnimals.length === 0;
                        const prosOk = true;
                        const missingTechs = (u.requiredTechs ?? []).filter(
                          (t) => !state.unlockedTechs.includes(t),
                        );
                        const techsOk = missingTechs.length === 0;
                        const refitRule =
                          u.gearSlots && curCount > 0
                            ? getUnitRefitRule({
                                unitId,
                                currentCount: curCount,
                                equippedGear: activeGear,
                                currentUnitTier: curUnitTier,
                                unlockedTechs: state.unlockedTechs,
                                inventory: state.inventory,
                              })
                            : null;
                        const showRefitRow =
                          Boolean(refitRule && refitRule.hasUpgrade && refitUnitFn);
                        const curMythicSteel = state.unitMythicSteels?.[unitId] ?? null;
                        const combatStats = getUnitCombatStats(unitId, activeGear ?? curUnitTier, curMythicSteel);
                        const effectiveTier = combatStats.effectiveTier ?? curUnitTier;
                        const mythicRefitRules =
                          curCount > 0 && effectiveTier >= 5 && u.attack > 0
                            ? getUnitMythicRefitRules({
                                unitId,
                                currentCount: curCount,
                                currentUnitTier: effectiveTier,
                                currentMythicSteel: curMythicSteel,
                                unlockedTechs: state.unlockedTechs,
                                inventory: state.inventory,
                              })
                            : [];
                        const equippedGearLabel = u.gearSlots
                          ? [
                              combatStats.weaponName,
                              combatStats.armorName ?? 'No Armor',
                              u.gearSlots.shield ? combatStats.shieldName : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          : null;
                        const tierBadgeLabel =
                          effectiveTier >= 5
                            ? unitId === 'archer'
                              ? 'Crossbow Tier'
                              : 'Steel Tier'
                            : effectiveTier === 4
                              ? 'Iron Tier'
                              : effectiveTier === 3
                                ? 'Bronze Tier'
                                : effectiveTier === 2
                                  ? 'Copper Tier'
                                  : 'Stone Tier';
                        const isTransportUnit = unitId === 'caravan' || unitId === 'wagon';
                        const transportCap = calculateMarketTransportCap(state.buildings);
                        const transportUsed = getActiveTransportUnitCount(state.units, state.tasks);
                        const transportOk = !isTransportUnit || transportUsed < transportCap;
                        const isPortVessel = PORT_VESSEL_UNIT_IDS.includes(unitId);
                        const portVesselCap = calculatePortVesselCap(state.buildings);
                        const portVesselUsed = getActivePortVesselCount(state.units, state.tasks);
                        const vesselCapOk = !isPortVessel || portVesselUsed < portVesselCap;
                        const scaledTrainHours = calculateScaledActionHours({
                          baseHours: u.trainingTimeHours ?? 0,
                          buildingTier: activeTier,
                          minTier: u.tier ?? 1,
                          buildingLevel: building.level ?? 1,
                          isCapital,
                        });
                        const canTrain =
                          !isAbandoned &&
                          prosOk &&
                          techsOk &&
                          (isTestMode ||
                            (transportOk &&
                              vesselCapOk &&
                              hasAnimals &&
                              canAffordUnit &&
                              popUsed + u.popCost <= maxPop));
                        return (
                          <div
                            key={unitId}
                            className="flex flex-col gap-1.5 rounded border border-slate-800 bg-slate-900 px-2.5 py-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <div className="flex items-center gap-1.5 font-medium text-slate-100">
                                  <SpriteIcon sheet="units" name={unitId} size={22} />
                                  <span className="text-white">
                                    {u.name} (
                                    <span
                                      className={getUnitAvailabilityColorClass(
                                        freeUnits[unitId] ?? 0,
                                        curCount,
                                      )}
                                    >
                                      {freeUnits[unitId] ?? 0}/{curCount}
                                    </span>{' '}
                                    free)
                                  </span>
                                  {u.gearSlots && (
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] ${
                                        effectiveTier >= 5
                                          ? 'bg-emerald-500/20 text-emerald-300'
                                          : effectiveTier >= 4
                                            ? 'bg-cyan-500/20 text-cyan-300'
                                            : effectiveTier === 3
                                              ? 'bg-amber-500/20 text-amber-300'
                                              : 'bg-slate-800 text-slate-400'
                                      }`}
                                    >
                                      {equippedGearLabel || tierBadgeLabel}
                                    </span>
                                  )}
                                  {curMythicSteel && MYTHIC_STEEL_SPECS[curMythicSteel] && (
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                        curMythicSteel === 'black'
                                          ? 'bg-slate-700 text-slate-100'
                                          : curMythicSteel === 'red'
                                            ? 'bg-rose-500/25 text-rose-200'
                                            : 'bg-sky-500/25 text-sky-200'
                                      }`}
                                    >
                                      {MYTHIC_STEEL_SPECS[curMythicSteel].name}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  Pop: {u.popCost}
                                  {scaledTrainHours > 0 && (
                                    <>
                                      {' · '}
                                      Time:{' '}
                                      {formatRealHoursHMS(scaledTrainHours, activeSpeed, effPenalty)}
                                    </>
                                  )}
                                  {u.attack > 0 && (
                                    <>
                                      {' · '}
                                      Atk/Def: {combatStats.attack}/{combatStats.defense}
                                      {(combatStats.gearAttack > 0 || combatStats.gearDefense > 0) && (
                                        <span className="text-emerald-300">
                                          {' '}
                                          (Base {combatStats.baseAttack}/{combatStats.baseDefense} + Gear +
                                          {combatStats.gearAttack}/+{combatStats.gearDefense})
                                        </span>
                                      )}
                                    </>
                                  )}
                                  {Object.keys(unitCost).length > 0 && (
                                    <>
                                      {' · Cost: '}
                                      <CostInline cost={unitCost} inventory={state.inventory} />
                                    </>
                                  )}
                                  {Object.keys(u.requiredAnimal ?? {}).length > 0 && (
                                    <>
                                      {' · '}
                                      <span
                                        className={
                                          missingAnimals.length > 0
                                            ? 'font-semibold text-rose-400'
                                            : 'text-slate-300'
                                        }
                                      >
                                        Needs:{' '}
                                        {Object.entries(u.requiredAnimal)
                                          .map(([a, q]) => `${state.animals?.[a] ?? 0}/${q} ${a}`)
                                          .join(', ')}
                                      </span>
                                    </>
                                  )}
                                  {!prosOk && (
                                    <>
                                      {' · '}
                                      <span className="font-semibold text-rose-400">
                                        Needs Bone Pickaxe
                                      </span>
                                    </>
                                  )}
                                  {!techsOk && (
                                    <>
                                      {' · '}
                                      <span className="font-semibold text-rose-400">
                                        Needs {missingTechs.map((t) => TECHNOLOGIES[t]?.name ?? t).join(', ')}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {dismissUnitFn && (
                                  <button
                                    type="button"
                                    aria-label={`Dispense 1 ${u.name}`}
                                    disabled={isAbandoned || (freeUnits[unitId] ?? 0) < 1}
                                    onClick={() => dismissUnitFn(unitId)}
                                    className={`rounded border px-2 py-1 font-semibold transition ${
                                      !isAbandoned && (freeUnits[unitId] ?? 0) >= 1
                                        ? 'border-rose-700/70 bg-rose-950/60 text-rose-200 hover:bg-rose-900/70'
                                        : 'cursor-not-allowed border-slate-800 bg-slate-900 text-slate-600'
                                    }`}
                                  >
                                    Dispense -1
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={!canTrain}
                                  onClick={() => onTrainUnit(unitId, building.instanceId)}
                                  className={`rounded px-2.5 py-1 font-semibold transition ${
                                    canTrain
                                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                                      : 'cursor-not-allowed bg-slate-800 text-slate-500'
                                  }`}
                                >
                                  Train +1
                                </button>
                              </div>
                            </div>

                            {showRefitRow && (
                              <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-1.5 text-[11px]">
                                <div className="text-amber-200">
                                  Refit {curCount} → {refitRule.targetLabel}:{' '}
                                  {refitRule.missingTechs.length > 0 ? (
                                    <span className="text-rose-400">
                                      Requires {refitRule.missingTechs.map((t) => TECHNOLOGIES[t]?.name ?? t).join(', ')}
                                    </span>
                                  ) : (
                                    <CostInline cost={refitRule.cost} inventory={state.inventory} />
                                  )}
                                </div>
                                <button
                                  type="button"
                                  disabled={
                                    isAbandoned ||
                                    !(isTestMode
                                      ? refitRule.hasUpgrade && curCount > 0
                                      : refitRule.allowed)
                                  }
                                  onClick={() => refitUnitFn(unitId)}
                                  className={`rounded px-2 py-0.5 font-semibold ${
                                    !isAbandoned &&
                                    (isTestMode
                                      ? refitRule.hasUpgrade && curCount > 0
                                      : refitRule.allowed)
                                      ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                                      : 'cursor-not-allowed bg-slate-800 text-slate-500'
                                  }`}
                                >
                                  Refit → {refitRule.targetLabel}
                                </button>
                              </div>
                            )}

                            {mythicRefitRules.length > 0 && refitMythicFn && (
                              <div className="space-y-1 border-t border-slate-800/80 pt-1.5 text-[11px]">
                                <div className="text-[10px] font-semibold uppercase tracking-wider text-purple-300">
                                  Mythic Steel Division Infusion ({curCount} {u.name})
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {mythicRefitRules.map((mr) => {
                                    const canMythicRefit =
                                      !isAbandoned &&
                                      (isTestMode
                                        ? mr.hasTech && !mr.isCurrent && curCount > 0
                                        : mr.allowed);
                                    return (
                                      <button
                                        key={mr.mythicId}
                                        type="button"
                                        disabled={!canMythicRefit}
                                        onClick={() => refitMythicFn(unitId, mr.mythicId)}
                                        title={`${mr.trait} (${mr.reason || `${curCount} ${RESOURCES[mr.ingotId]?.name}`})`}
                                        className={`rounded border px-2 py-0.5 font-semibold transition ${
                                          mr.isCurrent
                                            ? 'border-purple-400 bg-purple-600/30 text-purple-100'
                                            : canMythicRefit
                                              ? 'border-purple-500/60 bg-purple-950/60 text-purple-200 hover:bg-purple-900/70'
                                              : 'cursor-not-allowed border-slate-800 bg-slate-950 text-slate-500'
                                        }`}
                                      >
                                        {mr.name} ({mr.isCurrent ? 'Active' : `${curCount} Ingot${curCount === 1 ? '' : 's'}`})
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                  </div>
                </section>
              )}

              {/* Smithy Tier 5 Mythic Tool Infusion */}
              {building.buildingId === 'smithy' &&
                (activeTier >= 5 ||
                  Object.values(MYTHIC_STEEL_SPECS).some((s) =>
                    state.unlockedTechs.includes(s.techId),
                  )) &&
                setActiveMythicFn && (
                  <section className="space-y-2 rounded-lg border border-purple-700/50 bg-purple-950/20 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-semibold text-purple-200">Mythic Tool Infusion</h3>
                      <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] text-purple-200">
                        {state.activeMythicSteel && MYTHIC_STEEL_SPECS[state.activeMythicSteel]
                          ? MYTHIC_STEEL_SPECS[state.activeMythicSteel].name
                          : 'Standard Steel'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300">
                      Choose which unlocked Mythic Steel coats your Steel-tier harvesting and craft tools:
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      <button
                        type="button"
                        disabled={isAbandoned}
                        onClick={() => setActiveMythicFn(null)}
                        className={`rounded border px-2 py-1.5 text-left text-[11px] transition ${
                          !state.activeMythicSteel
                            ? 'border-amber-400 bg-amber-500/20 font-semibold text-amber-100'
                            : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        <div>Standard Steel</div>
                        <div className="text-[10px] text-slate-400">Baseline Steel</div>
                      </button>
                      {Object.values(MYTHIC_STEEL_SPECS).map((spec) => {
                        const unlocked = state.unlockedTechs.includes(spec.techId);
                        const active = state.activeMythicSteel === spec.id;
                        return (
                          <button
                            key={spec.id}
                            type="button"
                            disabled={isAbandoned || !unlocked}
                            onClick={() => setActiveMythicFn(spec.id)}
                            className={`rounded border px-2 py-1.5 text-left text-[11px] transition ${
                              active
                                ? 'border-purple-400 bg-purple-600/30 font-semibold text-purple-100'
                                : unlocked && !isAbandoned
                                  ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-purple-500/60'
                                  : 'cursor-not-allowed border-slate-800 bg-slate-950 text-slate-500'
                            }`}
                          >
                            <div>{spec.name}</div>
                            <div className="text-[10px] text-slate-400">
                              {unlocked
                                ? `+${spec.toolModifiers.yieldBonus} Yield · ${spec.toolModifiers.workSpeedMultiplier}x Spd`
                                : 'Needs Obelisk Blueprint'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                )}

              {/* Pending Technology Research (unlocked recipe techs transform into Craft rows below) */}
              {pendingTechs.length > 0 && (
                <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                  <h3 className="mb-2 font-semibold text-slate-100">Technology Research</h3>
                  <div className="space-y-2">
                    {pendingTechs.map((techId) => {
                      const tech = TECHNOLOGIES[techId];
                      const isResearching = activeCraftOrResearch.some((t) => t.techId === techId);
                      const prereqsOk = tech.prerequisites.every((p) =>
                        state.unlockedTechs.includes(p),
                      );
                      const triggerOk =
                        prereqsOk &&
                        isTechTriggerSatisfied(techId, {
                          builtBuildings: state.buildings,
                          craftedCounts: state.craftedCounts,
                          unlockedBlueprints: state.unlockedBlueprints ?? [],
                        });
                      const canAfford =
                        isTestMode ||
                        Object.entries(tech.cost).every(([id, q]) => (state.inventory[id] ?? 0) >= q);
                      const atkBonus = tech.combatStats?.attackBonus ?? 0;
                      const defBonus = tech.combatStats?.defenseBonus ?? 0;

                      const scaledResearchHours = calculateScaledActionHours({
                        baseHours: tech.researchTimeHours,
                        buildingTier: activeTier,
                        minTier: AGE_TIERS[tech.age] ?? 1,
                        buildingLevel: building.level ?? 1,
                        isCapital,
                      });

                      return (
                        <div
                          key={techId}
                          className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900 px-2.5 py-2"
                        >
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5 font-medium text-amber-200">
                              <SpriteIcon sheet="overlays" name={`tech_${techId}`} size={16} />
                              <span>{tech.name}</span>
                              {(() => {
                                const branchMatch = /^(copper|bronze|iron|steel)_(.+)$/.exec(techId);
                                if (!branchMatch) return null;
                                const suffix = branchMatch[2];
                                const tiers = [
                                  { id: `copper_${suffix}`, label: 'Cu' },
                                  { id: `bronze_${suffix}`, label: 'Br' },
                                  { id: `iron_${suffix}`, label: 'Ir' },
                                  { id: `steel_${suffix}`, label: 'St' },
                                ];
                                if (!tiers.some((t) => TECHNOLOGIES[t.id])) return null;
                                return (
                                  <span
                                    aria-label="Tool tier branch progress"
                                    className="inline-flex items-center gap-0.5 rounded bg-slate-950/80 px-1 py-0.5 font-mono text-[9px]"
                                  >
                                    {tiers.map((t) => {
                                      if (!TECHNOLOGIES[t.id]) return null;
                                      const done = state.unlockedTechs.includes(t.id);
                                      const current = t.id === techId;
                                      return (
                                        <span
                                          key={t.id}
                                          className={`rounded px-1 ${
                                            done
                                              ? 'bg-emerald-500/30 text-emerald-300'
                                              : current
                                                ? 'bg-amber-500/30 text-amber-200 ring-1 ring-amber-400/70'
                                                : 'text-slate-600'
                                          }`}
                                        >
                                          {t.label}
                                        </span>
                                      );
                                    })}
                                  </span>
                                );
                              })()}
                              {tech.unlocksRecipe && (
                                <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] text-sky-300">
                                  → Craft
                                </span>
                              )}
                              {(atkBonus > 0 || defBonus > 0) && (
                                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                                  {atkBonus > 0 ? `+${atkBonus} Atk` : ''}
                                  {atkBonus > 0 && defBonus > 0 ? ' ' : ''}
                                  {defBonus > 0 ? `+${defBonus} Def` : ''}
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] text-slate-300">
                              Cost: <CostInline cost={tech.cost} inventory={state.inventory} /> ·{' '}
                              {formatRealHoursHMS(scaledResearchHours, activeSpeed, effPenalty)}
                            </div>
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
                                <div className="mt-1 flex flex-wrap gap-1 font-mono text-[10px]">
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
                              ) : tech.description ? (
                                <div className="mt-0.5 text-[10px] text-slate-400">{tech.description}</div>
                              ) : null;
                            })()}
                          </div>
                          {isResearching ? (
                            <span className="rounded bg-amber-500/20 px-2 py-1 font-mono text-amber-300">
                              Researching...
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isAbandoned || !triggerOk || !canAfford}
                              onClick={() =>
                                onStartResearch({ buildingInstanceId: building.instanceId, techId })
                              }
                              className={`rounded px-2.5 py-1 font-semibold ${
                                !isAbandoned && triggerOk && canAfford
                                  ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                                  : 'cursor-not-allowed bg-slate-800 text-slate-500'
                              }`}
                            >
                              Research
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Academy Mystery Blueprint Decryption */}
              {building.buildingId === 'academy' && village && (
                <section className="space-y-2 rounded-lg border border-indigo-700/60 bg-indigo-950/25 p-3">
                  <h3 className="font-semibold text-indigo-300">Mystery Blueprint Decryption</h3>
                  <div className="space-y-2">
                    {getAcademyBlueprintOptions({
                      academyBuilding: building,
                      inventory: state.inventory,
                      unlockedTechs: state.unlockedTechs,
                      tasks: state.tasks,
                      isCapital,
                    }).map((opt) => {
                      const canStart =
                        !isAbandoned &&
                        building.status === 'active' &&
                        (opt.canResearch || (isTestMode && opt.remainingCount > 0));
                      return (
                        <div
                          key={opt.poolKey}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900 px-2.5 py-2"
                        >
                          <div>
                            <div className="font-medium text-indigo-200">
                              {opt.label} ({opt.remainingCount} undiscovered · {opt.ownedCount} Blueprint owned)
                            </div>
                            <div className="text-[11px] text-slate-300">
                              Cost: 1 {RESOURCES[opt.itemId]?.name ?? opt.itemId} +{' '}
                              <CostInline cost={opt.cost} inventory={state.inventory} /> ·{' '}
                              {formatRealHoursHMS(opt.researchTimeHours, activeSpeed, effPenalty)}
                            </div>
                            {opt.reason && (
                              <div className="text-[10px] text-amber-300">{opt.reason}</div>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={!canStart}
                            onClick={() =>
                              village.startAcademyBlueprintResearch?.({
                                buildingInstanceId: building.instanceId,
                                poolKey: opt.poolKey,
                              })
                            }
                            className={`rounded px-2.5 py-1 font-semibold ${
                              canStart
                                ? 'bg-indigo-500 text-white hover:bg-indigo-400'
                                : 'cursor-not-allowed bg-slate-800 text-slate-500'
                            }`}
                          >
                            Decrypt Blueprint
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Grouped Crafting Recipes (1 Craft button per product item) */}
              {recipeGroups.length > 0 && (
                <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                  <h3 className="mb-2 font-semibold text-slate-100">Crafting</h3>
                  <div className="space-y-2">
                    {recipeGroups.map((group) => {
                      const manualVariantId = selectedVariants[group.primaryOutputId];
                      const chosenRecipe =
                        group.recipes.find((r) => r.id === manualVariantId) ?? group.activeRecipe;
                      const displayLabel =
                        group.recipes.length === 1 ? chosenRecipe.name : group.outputName;

                      const activePrefs = slotPreferencesByRecipe[chosenRecipe.id] ?? {};
                      const probeResolved = resolveRecipeInputs({
                        recipe: chosenRecipe,
                        inventory: state.inventory,
                        water: state.water ?? 0,
                        quantity: 1,
                        slotPreferences: activePrefs,
                      });
                      const maxCraftable = isTestMode ? 999 : Math.min(999, probeResolved.maxCraftable);
                      const rawQty = craftQuantities[group.primaryOutputId] ?? 1;
                      const selectedQty =
                        maxCraftable > 0
                          ? Math.max(1, Math.min(maxCraftable, Math.floor(rawQty) || 1))
                          : 1;
                      const qtyResolved = resolveRecipeInputs({
                        recipe: chosenRecipe,
                        inventory: state.inventory,
                        water: state.water ?? 0,
                        quantity: selectedQty,
                        slotPreferences: activePrefs,
                      });
                      const canCraft = !isAbandoned && (isTestMode || (maxCraftable >= 1 && qtyResolved.canCraft));

                      const scaledInputs = qtyResolved.inputs;
                      const scaledWater = qtyResolved.waterCost;
                      const scaledOutputs = qtyResolved.outputs;

                      return (
                        <div
                          key={group.primaryOutputId}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900 px-2.5 py-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 font-medium text-slate-100">
                              <SpriteIcon sheet="items" name={group.primaryOutputId} size={18} />
                              <span>{displayLabel}</span>
                              {(() => {
                                const outRes = RESOURCES[group.primaryOutputId];
                                if (!outRes || !(outRes.foodValue > 0)) return null;
                                const outQty = chosenRecipe.outputs?.[group.primaryOutputId] ?? 1;
                                const spoilPct = outRes.spoilRatePerDay
                                  ? Math.round(outRes.spoilRatePerDay * 100)
                                  : 0;
                                return (
                                  <>
                                    <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                                      +{outRes.foodValue} Food
                                      {outQty > 1 ? `/ea (${outRes.foodValue * outQty})` : ''}
                                    </span>
                                    {spoilPct > 0 && (
                                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] text-rose-300">
                                        {spoilPct}%/d spoil
                                      </span>
                                    )}
                                  </>
                                );
                              })()}
                              {chosenRecipe.unlocksTech && (
                                <span className="rounded bg-orange-500/20 px-1.5 py-0.5 text-[10px] capitalize text-orange-300">
                                  Unlocks {chosenRecipe.unlocksAge ?? chosenRecipe.unlocksTech} Age
                                </span>
                              )}
                              {group.recipes.length > 1 &&
                                group.recipes.map((variant) => {
                                  const keys = Object.keys(variant.inputs);
                                  const viaLabel = keys.includes('coal')
                                    ? keys.some((k) => k.endsWith('_ore'))
                                      ? 'Ore+Coal'
                                      : 'Coal'
                                    : keys.some((k) => k.includes('_ore'))
                                      ? 'Ore'
                                      : keys.some((k) => k.includes('_nugget'))
                                        ? 'Nuggets'
                                        : keys.includes('charcoal')
                                          ? 'Charcoal'
                                          : keys.includes('salt')
                                            ? 'Salt'
                                            : keys.includes('wood_ash')
                                              ? 'Ash'
                                              : keys.includes('flax')
                                                ? 'Flax'
                                                : keys.includes('straw')
                                                  ? 'Straw'
                                                  : variant.name;
                                  const isCurrent = variant.id === chosenRecipe.id;
                                  return (
                                    <button
                                      key={variant.id}
                                      type="button"
                                      onClick={() =>
                                        setSelectedVariants((prev) => ({
                                          ...prev,
                                          [group.primaryOutputId]: variant.id,
                                        }))
                                      }
                                      className={`rounded border px-1.5 py-0.5 text-[10px] ${
                                        isCurrent
                                          ? 'border-sky-500/70 bg-sky-500/20 text-sky-200'
                                          : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                                      }`}
                                    >
                                      via {viaLabel}
                                    </button>
                                  );
                                })}
                            </div>
                            {Array.isArray(chosenRecipe.inputSlots) &&
                              chosenRecipe.inputSlots.length > 0 && (
                                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                                  {chosenRecipe.inputSlots.map((slot) => {
                                    const pinned = activePrefs[slot.id] ?? 'auto';
                                    return (
                                      <label
                                        key={slot.id}
                                        className="inline-flex items-center gap-1 text-slate-400"
                                      >
                                        <span>{slot.label}:</span>
                                        <select
                                          aria-label={`${displayLabel} ${slot.label} preference`}
                                          value={pinned}
                                          onChange={(e) => {
                                            const nextVal = e.target.value;
                                            setSlotPreferencesByRecipe((prev) => ({
                                              ...prev,
                                              [chosenRecipe.id]: {
                                                ...(prev[chosenRecipe.id] ?? {}),
                                                [slot.id]: nextVal === 'auto' ? null : nextVal,
                                              },
                                            }));
                                          }}
                                          className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5 text-[10px] text-slate-200"
                                        >
                                          <option value="auto">Auto</option>
                                          {slot.options.map((opt) => (
                                            <option key={opt.id} value={opt.id}>
                                              {RESOURCES[opt.id]?.name ?? opt.id}
                                            </option>
                                          ))}
                                        </select>
                                      </label>
                                    );
                                  })}
                                </div>
                              )}
                            <div className="text-[11px] text-slate-400">
                              <CostInline
                                cost={scaledInputs}
                                inventory={state.inventory}
                                waterCost={scaledWater}
                                currentWater={state.water ?? 0}
                              />{' '}
                              →{' '}
                              {Object.entries(scaledOutputs)
                                .map(([id, q]) => `${q} ${RESOURCES[id]?.name ?? id}`)
                                .join(', ')}{' '}
                              (
                              {formatRealHoursHMS(
                                calculateScaledActionHours({
                                  baseHours: chosenRecipe.craftTimeHours ?? 0.5,
                                  buildingTier: activeTier,
                                  minTier: chosenRecipe.minBuildingTier ?? def?.tier ?? 1,
                                  buildingLevel: building.level ?? 1,
                                  isCapital,
                                }) * selectedQty,
                                activeSpeed,
                                effPenalty,
                              )}
                              )
                            </div>
                          </div>

                          <div className="flex items-center gap-1 font-mono text-[11px]">
                            <button
                              type="button"
                              aria-label={`Decrease quantity for ${displayLabel}`}
                              disabled={isAbandoned || selectedQty <= 1}
                              onClick={() =>
                                setCraftQuantities((prev) => ({
                                  ...prev,
                                  [group.primaryOutputId]: Math.max(1, selectedQty - 1),
                                }))
                              }
                              className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              -
                            </button>
                            <input
                              type="number"
                              min={1}
                              max={Math.max(1, maxCraftable)}
                              disabled={isAbandoned || maxCraftable <= 0}
                              aria-label={`Quantity for ${displayLabel}`}
                              value={selectedQty}
                              onChange={(e) =>
                                setCraftQuantities((prev) => ({
                                  ...prev,
                                  [group.primaryOutputId]: Math.max(
                                    1,
                                    Math.floor(Number(e.target.value) || 1),
                                  ),
                                }))
                              }
                              className="w-12 rounded border border-slate-700 bg-slate-950 px-1 py-1 text-center text-slate-100 disabled:opacity-40"
                            />
                            <button
                              type="button"
                              aria-label={`Increase quantity for ${displayLabel}`}
                              disabled={isAbandoned || selectedQty >= maxCraftable}
                              onClick={() =>
                                setCraftQuantities((prev) => ({
                                  ...prev,
                                  [group.primaryOutputId]: Math.min(
                                    Math.max(1, maxCraftable),
                                    selectedQty + 1,
                                  ),
                                }))
                              }
                              className="rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-200 hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              +
                            </button>
                            <button
                              type="button"
                              aria-label={`Max quantity for ${displayLabel}`}
                              disabled={!canCraft}
                              onClick={() =>
                                setCraftQuantities((prev) => ({
                                  ...prev,
                                  [group.primaryOutputId]: Math.max(1, maxCraftable),
                                }))
                              }
                              className="rounded border border-amber-600/60 bg-amber-950/50 px-1.5 py-1 text-[10px] font-semibold text-amber-200 hover:bg-amber-900/60 disabled:cursor-not-allowed disabled:opacity-40"
                            >
                              Max
                            </button>
                            <button
                              type="button"
                              disabled={!canCraft}
                              onClick={() => {
                                const hasPinnedPref = Object.values(activePrefs).some(Boolean);
                                onStartCraft({
                                  buildingInstanceId: building.instanceId,
                                  recipeId: chosenRecipe.id,
                                  quantity: selectedQty,
                                  ...(hasPinnedPref ? { slotPreferences: activePrefs } : {}),
                                });
                                setCraftQuantities((prev) => ({
                                  ...prev,
                                  [group.primaryOutputId]: 1,
                                }));
                              }}
                              className={`ml-1 rounded px-2.5 py-1 font-sans font-semibold ${
                                canCraft
                                  ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                                  : 'cursor-not-allowed bg-slate-800 text-slate-500'
                              }`}
                            >
                              Craft
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Sequential / Multi-Line Building Production & Research Queue */}
              {activeCraftOrResearch.length > 0 && (() => {
                const craftLines = getBuildingCraftLines(building.buildingId, activeTier);
                const activeCraftCount = activeCraftOrResearch.filter(
                  (t) => t.kind === 'craft' && t.craftState === 'active',
                ).length;
                return (
                <section className="rounded-lg border border-sky-800/60 bg-sky-950/30 p-2.5">
                  <div className="font-semibold text-sky-300">
                    {craftLines > 1
                      ? `Active Work Queue (${activeCraftCount}/${craftLines} Craft Lines)`
                      : 'Active Work Queue (Sequential)'}
                  </div>
                  {activeCraftOrResearch.map((t, idx) => {
                    const qtyPrefix = (t.quantity ?? 1) > 1 ? `${t.quantity}x ` : '';
                    const taskLabel =
                      t.kind === 'train_unit'
                        ? `${qtyPrefix}Recruit ${UNITS[t.unitId]?.name ?? t.unitId}`
                        : t.kind === 'academy_blueprint'
                          ? t.poolKey === 'obelisk'
                            ? 'Decrypt Obelisk Blueprint'
                            : 'Decrypt Ancient Blueprint'
                          : t.recipeId
                            ? `${qtyPrefix}${RECIPES[t.recipeId]?.name ?? t.recipeId}`
                            : TECHNOLOGIES[t.techId]?.name ?? t.techId;
                    const cancelInfo =
                      !isAbandoned && cancelTaskFn
                        ? getTaskCancelInfo(t, state.virtualTimeMs)
                        : { allowed: false, cancelMode: null };
                    const isParallelActive = t.kind === 'craft' && t.craftState === 'active';
                    const isFirstInQueue =
                      t.craftState === 'queued'
                        ? false
                        : isParallelActive || (idx === 0 && (t.startedAtMs ?? 0) <= state.virtualTimeMs);
                    const badgeText = isParallelActive && craftLines > 1
                      ? `Line ${(t.laneIndex ?? 0) + 1}`
                      : isFirstInQueue
                        ? 'Active'
                        : 'Queued';
                    const currentItemEndMs = t.nextItemCompletedAtMs ?? t.completedAtMs;
                    const cancelLabel =
                      cancelInfo.cancelMode === 'waiting_only'
                        ? `Cancel Queued (${(t.quantity ?? 1) - 1})`
                        : 'Cancel';
                    return (
                      <div
                        key={t.id}
                        className="mt-1 flex items-center justify-between gap-2 font-mono text-[11px]"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1 py-0.5 text-[9px] font-semibold uppercase ${
                              isFirstInQueue
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-slate-800 text-slate-300'
                            }`}
                          >
                            {badgeText}
                          </span>
                          <span>{taskLabel}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          {cancelInfo.allowed && (
                            <button
                              type="button"
                              onClick={() => cancelTaskFn(t.id)}
                              className="rounded border border-rose-700/70 bg-rose-950/70 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-900/80"
                            >
                              {cancelLabel}
                            </button>
                          )}
                          <span>
                            {isFirstInQueue && (t.quantity ?? 1) > 1
                              ? `${formatRealDurationHMS(currentItemEndMs - state.virtualTimeMs, activeSpeed)} (${formatRealDurationHMS(t.completedAtMs - state.virtualTimeMs, activeSpeed)})`
                              : formatRealDurationHMS(t.completedAtMs - state.virtualTimeMs, activeSpeed)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </section>
                );
              })()}

              {(building.buildingId === 'warehouse' || building.buildingId === 'granary') &&
                onOpenStockpile && (
                  <section className="flex items-center justify-between gap-2 rounded-lg border border-amber-700/60 bg-amber-950/25 p-3">
                    <span className="text-xs text-amber-200">
                      Manage items, sort inventory, trade, destroy, or send cargo to colonies.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenStockpile();
                      }}
                      className="shrink-0 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                    >
                      Open Stockpile
                    </button>
                  </section>
                )}

              {building.buildingId === 'port' && (() => {
                const cap = village?.portVesselCap ?? calculatePortVesselCap(state.buildings);
                const used = village?.portVesselUsed ?? getActivePortVesselCount(state.units, state.tasks);
                const idleBoats =
                  village?.idleFishingBoats ??
                  Math.max(0, (state.units.fishing_boat ?? 0) - 0);
                const baseFishPerBoat =
                  PORT_BALANCE.fishPerBoatByTier?.[building.tier ?? 2] ?? 10;
                const levelMult = 1 + (Math.max(1, building.level ?? 1) - 1) * 0.25;
                const fishPerBoat = Math.round(baseFishPerBoat * levelMult);
                return (
                  <section className="space-y-1 rounded-lg border border-sky-700/60 bg-sky-950/25 p-3 text-xs text-sky-100">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                      <span>Harbor Vessel Capacity</span>
                      <span className="font-mono text-amber-300">
                        {used} / {cap} Vessels
                      </span>
                    </div>
                    <div className="text-[11px] text-sky-200/90">
                      Idle Fishing Boats: <strong>{idleBoats}</strong> · Output:{' '}
                      <strong className="text-emerald-300">
                        {fishPerBoat} Fish/day per boat
                      </strong>{' '}
                      (total +{idleBoats * fishPerBoat}/d). Vessels cap counts Fishing Boats,
                      Transport Ships &amp; Merchant Ships combined.
                    </div>
                  </section>
                );
              })()}

              {building.buildingId === 'mine' && (() => {
                const topRock =
                  ROCK_TYPES.find((r) => r.id === territory?.rockType) ?? ROCK_TYPES[0];
                const deepRockId = territory?.deepRockType ?? territory?.rockType;
                const deepRock = ROCK_TYPES.find((r) => r.id === deepRockId) ?? topRock;
                const hasIronPick =
                  state.unlockedTechs.includes('iron_pickaxe') ||
                  state.unlockedTechs.includes('steel_pickaxe');
                const reachesDeep = (building.tier ?? 1) >= 4;
                return (
                  <section className="space-y-1 rounded-lg border border-slate-700 bg-slate-950/70 p-3 text-[11px]">
                    <div className="font-semibold text-slate-200">
                      Geological Rock Layers (Mine also yields Small Stones)
                    </div>
                    <div className="grid gap-1 sm:grid-cols-2 font-mono">
                      <div className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1">
                        <span className="text-amber-300">Top Layer:</span> {topRock?.name}
                        <div className="text-[10px] text-slate-400">
                          {(topRock?.topOres ?? topRock?.ores ?? []).join(', ') || 'none'}
                        </div>
                      </div>
                      <div className="rounded border border-slate-800 bg-slate-900/70 px-2 py-1">
                        <span className={reachesDeep ? 'text-sky-300' : 'text-slate-500'}>
                          Deep Layer (T4+):
                        </span>{' '}
                        {hasIronPick || reachesDeep ? deepRock?.name : 'Hidden'}
                        <div className="text-[10px] text-slate-400">
                          {hasIronPick || reachesDeep
                            ? (deepRock?.deepOres ?? deepRock?.ores ?? []).join(', ') || 'none'
                            : 'Unlock Iron Pickaxe to prospect'}
                        </div>
                      </div>
                    </div>
                  </section>
                );
              })()}

              {village && (
                <CopperAgeBuildingPanels
                  building={building}
                  state={state}
                  village={village}
                  territory={territory}
                  freeUnits={freeUnits}
                  isSandbox={isSandbox}
                  marketPreselectedItem={marketPreselectedItem}
                  onClearMarketPreselect={onClearMarketPreselect}
                />
              )}

              {/* Tier Upgrade (Resets Level to 1 at Next Tier) */}
              {tierResetRule && (
                <section className="flex items-center justify-between gap-2 rounded-lg border border-amber-800/70 bg-amber-950/30 p-3">
                  <div>
                    <div className="font-semibold text-amber-200">
                      Advance to Tier {tierResetRule.targetDisplayTier ?? tierResetRule.targetTier}:{' '}
                      {tierResetRule.targetName} (Resets Lv 1)
                    </div>
                    {upgradePreview?.nextTier?.summary && (
                      <div className="space-y-1 text-[11px]">
                        <div className="font-medium text-emerald-300">
                          Improves: {upgradePreview.nextTier.summary}
                        </div>
                        {upgradePreview.nextTier.metrics?.length > 0 && (
                          <div className="flex flex-wrap gap-1 font-mono text-[10px]">
                            {upgradePreview.nextTier.metrics.map((m) => (
                              <span
                                key={m.key}
                                className={`rounded border px-1.5 py-0.5 ${
                                  m.delta > 0
                                    ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-200'
                                    : 'border-amber-700/60 bg-amber-950/60 text-amber-200'
                                }`}
                              >
                                {m.label}: {m.current}
                                {m.unit} → {m.next}
                                {m.unit} ({m.delta > 0 ? `+${m.delta}` : m.delta}
                                {m.unit})
                              </span>
                            ))}
                          </div>
                        )}
                        {upgradePreview.nextTier.unlocks?.length > 0 && (
                          <div className="flex flex-wrap gap-1 text-[10px]">
                            {upgradePreview.nextTier.unlocks.map((label) => (
                              <span
                                key={label}
                                className="rounded border border-sky-700/60 bg-sky-950/60 px-1.5 py-0.5 text-sky-200"
                              >
                                Unlocks: {label}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-300">
                      {Object.keys(tierResetRule.cost).length > 0 ? (
                        <>
                          Cost: <CostInline cost={tierResetRule.cost} inventory={state.inventory} />
                        </>
                      ) : (
                        'Free Upgrade'
                      )}
                      {tierResetRule.buildTimeHours > 0
                        ? ` · ${formatRealHoursHMS(tierResetRule.buildTimeHours, activeSpeed, effPenalty)}`
                        : ''}
                      {(() => {
                        const wDelta = upgradePreview?.nextTier?.workerDelta ?? 0;
                        if (wDelta === 0) return null;
                        const cannotCover = wDelta > 0 && !isTestMode && popUsed + wDelta > maxPop;
                        return (
                          <span
                            className={
                              wDelta < 0
                                ? ' text-emerald-300'
                                : cannotCover
                                  ? ' text-rose-400'
                                  : ' text-amber-300'
                            }
                          >
                            {' '}
                            · {wDelta > 0 ? `+${wDelta}` : wDelta} Worker Pop
                          </span>
                        );
                      })()}
                    </div>
                    {!tierResetRule.allowed && (
                      <div className="text-[11px] text-rose-400">{tierResetRule.reason}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={
                      isAbandoned ||
                      isUpgrading ||
                      !tierResetRule.allowed ||
                      (!isTestMode &&
                        (freeUnits.builder < tierResetRule.buildersRequired ||
                          !Object.entries(tierResetRule.cost).every(
                            ([id, q]) => (state.inventory[id] ?? 0) >= q,
                          )))
                    }
                    onClick={() => onUpgradeBuildingTier?.(building.instanceId)}
                    className={`rounded px-2.5 py-1 font-semibold ${
                      !isAbandoned &&
                      !isUpgrading &&
                      tierResetRule.allowed &&
                      (isTestMode ||
                        (freeUnits.builder >= tierResetRule.buildersRequired &&
                          Object.entries(tierResetRule.cost).every(
                            ([id, q]) => (state.inventory[id] ?? 0) >= q,
                          )))
                        ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                        : 'cursor-not-allowed bg-slate-800 text-slate-500'
                    }`}
                  >
                    Advance Tier
                  </button>
                </section>
              )}

              {/* Level Upgrade */}
              {building.level < (tierConfig?.maxLevel ?? def.maxLevel) && (
                <section className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                  <div>
                    <div className="font-semibold text-slate-100">Upgrade to Level {nextLevel}</div>
                    {upgradePreview?.nextLevel?.summary && (
                      <div className="space-y-1 text-[11px]">
                        <div className="font-medium text-emerald-300">
                          Improves: {upgradePreview.nextLevel.summary}
                        </div>
                        {upgradePreview.nextLevel.metrics?.length > 0 && (
                          <div className="flex flex-wrap gap-1 font-mono text-[10px]">
                            {upgradePreview.nextLevel.metrics.map((m) => (
                              <span
                                key={m.key}
                                className={`rounded border px-1.5 py-0.5 ${
                                  m.delta > 0
                                    ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-200'
                                    : 'border-amber-700/60 bg-amber-950/60 text-amber-200'
                                }`}
                              >
                                {m.label}: {m.current}
                                {m.unit} → {m.next}
                                {m.unit} ({m.delta > 0 ? `+${m.delta}` : m.delta}
                                {m.unit})
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-400">
                      Cost: <CostInline cost={levelUpgradeCost} inventory={state.inventory} /> ·{' '}
                      {formatRealHoursHMS(
                        levelUpgradeHours || (levelUpgradeRule.buildTimeHours ?? def.buildTimeHours),
                        activeSpeed,
                        effPenalty,
                      )}
                      {levelUpgradeWorkerDelta > 0 ? ` · +${levelUpgradeWorkerDelta} Worker Pop` : ''}
                    </div>
                    {!levelUpgradeRule.allowed && (
                      <div className="text-[11px] text-rose-400">{levelUpgradeRule.reason}</div>
                    )}
                    {!canCoverLevelWorkers && (
                      <div className="text-[11px] text-rose-400">
                        Needs +{levelUpgradeWorkerDelta} free population slot(s).
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={
                      isAbandoned ||
                      isUpgrading ||
                      !levelUpgradeRule.allowed ||
                      !canCoverLevelWorkers ||
                      (!isTestMode && (!canAffordLevelUpgrade || freeUnits.builder < 1))
                    }
                    onClick={() => onUpgradeBuilding(building.instanceId)}
                    className={`rounded px-2.5 py-1 font-semibold ${
                      !isAbandoned &&
                      !isUpgrading &&
                      levelUpgradeRule.allowed &&
                      canCoverLevelWorkers &&
                      (isTestMode || (canAffordLevelUpgrade && freeUnits.builder >= 1))
                        ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                        : 'cursor-not-allowed bg-slate-800 text-slate-500'
                    }`}
                  >
                    Upgrade
                  </button>
                </section>
              )}

              {/* MAIN Age Tier Upgrade / Free Downgrade */}
              {building.buildingId === 'main' && (
                <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                  <h3 className="font-semibold text-amber-300">Main Age Controller</h3>
                  {tierUpRule && (
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-slate-100">
                          Advance to Tier {building.tier + 1} (
                          <span className="capitalize">{tierUpRule.targetAge}</span> Age)
                        </div>
                        {upgradePreview?.nextTier?.summary && (
                          <div className="space-y-1 text-[11px]">
                            <div className="font-medium text-emerald-300">
                              Improves: {upgradePreview.nextTier.summary}
                            </div>
                            {upgradePreview.nextTier.metrics?.length > 0 && (
                              <div className="flex flex-wrap gap-1 font-mono text-[10px]">
                                {upgradePreview.nextTier.metrics.map((m) => (
                                  <span
                                    key={m.key}
                                    className={`rounded border px-1.5 py-0.5 ${
                                      m.delta > 0
                                        ? 'border-emerald-700/60 bg-emerald-950/60 text-emerald-200'
                                        : 'border-amber-700/60 bg-amber-950/60 text-amber-200'
                                    }`}
                                  >
                                    {m.label}: {m.current}
                                    {m.unit} → {m.next}
                                    {m.unit} ({m.delta > 0 ? `+${m.delta}` : m.delta}
                                    {m.unit})
                                  </span>
                                ))}
                              </div>
                            )}
                            {upgradePreview.nextTier.unlocks?.length > 0 && (
                              <div className="flex flex-wrap gap-1 text-[10px]">
                                {upgradePreview.nextTier.unlocks.map((label) => (
                                  <span
                                    key={label}
                                    className="rounded border border-sky-700/60 bg-sky-950/60 px-1.5 py-0.5 text-sky-200"
                                  >
                                    Unlocks: {label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                        <div className="text-[11px] text-slate-400">
                          {Object.keys(tierUpRule.cost).length > 0 ? (
                            <>
                              Cost: <CostInline cost={tierUpRule.cost} inventory={state.inventory} />{' '}
                              · {formatRealHoursHMS(tierUpRule.buildTimeHours, activeSpeed, effPenalty)}
                              {(upgradePreview?.nextTier?.workerDelta ?? 0) > 0 && (
                                <span
                                  className={
                                    !isTestMode && popUsed + upgradePreview.nextTier.workerDelta > maxPop
                                      ? ' text-rose-400'
                                      : ' text-amber-300'
                                  }
                                >
                                  {' '}
                                  · +{upgradePreview.nextTier.workerDelta} Worker Pop
                                </span>
                              )}
                            </>
                          ) : (
                            tierUpRule.reason
                          )}
                        </div>
                        {tierUpRule.reason && Object.keys(tierUpRule.cost).length > 0 && (
                          <div className="text-[11px] text-rose-400">{tierUpRule.reason}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={
                          isAbandoned ||
                          isUpgrading ||
                          !tierUpRule.allowed ||
                          (!isTestMode &&
                            (freeUnits.builder < tierUpRule.buildersRequired ||
                              !Object.entries(tierUpRule.cost).every(
                                ([id, q]) => (state.inventory[id] ?? 0) >= q,
                              )))
                        }
                        onClick={() => onChangeMainTier(building.tier + 1)}
                        className={`rounded px-2.5 py-1 font-semibold ${
                          !isAbandoned &&
                          !isUpgrading &&
                          tierUpRule.allowed &&
                          (isTestMode ||
                            (freeUnits.builder >= tierUpRule.buildersRequired &&
                              Object.entries(tierUpRule.cost).every(
                                ([id, q]) => (state.inventory[id] ?? 0) >= q,
                              )))
                            ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                            : 'cursor-not-allowed bg-slate-800 text-slate-500'
                        }`}
                      >
                        Advance Age
                      </button>
                    </div>
                  )}

                  {building.tier >= 5 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 pt-2">
                      {isCapital ? (
                        <div className="text-[11px] font-semibold text-amber-300">
                          Imperial Capital Active — 7×7 (49-tile) City Zone &amp; +15% Build/Craft/Recruit/Research Speed
                        </div>
                      ) : (
                        (() => {
                          const hasOtherCapital = Boolean(village?.hasExistingCapital);
                          const capRule = getCapitalPromotionRule({
                            mainTier: building.tier,
                            isCapital: false,
                            unlockedTechs: state.unlockedTechs,
                            hasExistingCapital: hasOtherCapital,
                            inventory: state.inventory,
                          });
                          const pendingCap = state.tasks.some(
                            (t) => t.kind === 'promote_capital' && !t.resolvedCapital,
                          );
                          const canPromote =
                            !isAbandoned &&
                            !pendingCap &&
                            (capRule.allowed || (isTestMode && !hasOtherCapital));
                          return (
                            <>
                              <div>
                                <div className="font-medium text-amber-200">
                                  Promote Settlement to Imperial Capital (Max 1)
                                </div>
                                <div className="text-[11px] text-slate-300">
                                  Cost: <CostInline cost={capRule.cost} inventory={state.inventory} /> ·{' '}
                                  {formatRealHoursHMS(capRule.buildTimeHours, activeSpeed, effPenalty)} · Expands City Zone to 7×7 &amp; +15% Village Speed
                                </div>
                                {capRule.reason && !pendingCap && (
                                  <div className="text-[11px] text-rose-400">{capRule.reason}</div>
                                )}
                              </div>
                              <button
                                type="button"
                                disabled={!canPromote || (!isTestMode && freeUnits.builder < 1)}
                                onClick={() => village?.promoteToCapital?.()}
                                className={`rounded px-2.5 py-1 font-semibold ${
                                  canPromote && (isTestMode || freeUnits.builder >= 1)
                                    ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                                    : 'cursor-not-allowed bg-slate-800 text-slate-500'
                                }`}
                              >
                                {pendingCap ? 'Promoting...' : 'Promote to Capital'}
                              </button>
                            </>
                          );
                        })()
                      )}
                    </div>
                  )}
                </section>
              )}

              {/* Researched Technologies Dropdown at Bottom */}
              {researchedTechs.length > 0 && (
                <details className="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 text-xs">
                  <summary className="cursor-pointer font-semibold text-slate-300 hover:text-white">
                    Researched Technologies ({researchedTechs.length})
                  </summary>
                  <ul className="mt-2 space-y-1">
                    {researchedTechs.map((techId) => {
                      const rTech = TECHNOLOGIES[techId];
                      const rAtk = rTech?.combatStats?.attackBonus ?? 0;
                      const rDef = rTech?.combatStats?.defenseBonus ?? 0;
                      return (
                        <li
                          key={techId}
                          className="flex items-center justify-between rounded border border-slate-800 bg-slate-900 px-2 py-1 text-[11px]"
                        >
                          <span className="font-medium text-emerald-300">
                            {rTech?.name ?? techId}
                            {(rAtk > 0 || rDef > 0) && (
                              <span className="ml-1.5 text-[10px] text-sky-300">
                                ({rAtk > 0 ? `+${rAtk} Atk` : ''}
                                {rAtk > 0 && rDef > 0 ? ' ' : ''}
                                {rDef > 0 ? `+${rDef} Def` : ''})
                              </span>
                            )}
                          </span>
                          <span className="text-[10px] uppercase text-slate-400">Researched</span>
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}

              {/* Destroy Building (Non-Main) */}
              {building.buildingId !== 'main' && demolishFn && demolishCheck && (
                <section className="flex items-center justify-between gap-2 rounded-lg border border-rose-900/60 bg-rose-950/20 p-3">
                  <div>
                    <div className="font-semibold text-rose-300">Destroy Building</div>
                    {!demolishCheck.allowed && (
                      <div className="text-[11px] text-rose-400">{demolishCheck.reason}</div>
                    )}
                  </div>
                  {!confirmDestroy ? (
                    <button
                      type="button"
                      disabled={isAbandoned || !demolishCheck.allowed}
                      onClick={() => setConfirmDestroy(true)}
                      className="rounded border border-rose-700/70 bg-rose-950/70 px-2.5 py-1 font-semibold text-rose-200 hover:bg-rose-900/70 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Destroy Building
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          demolishFn(building.instanceId);
                          setConfirmDestroy(false);
                          onClose();
                        }}
                        className="rounded bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-500"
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
                  )}
                </section>
              )}
            </div>
          )}
        </>
      ) : null}
    </dialog>
  );
}
