import { useEffect, useId, useRef, useState } from 'react';
import {
  ACADEMY_BALANCE,
  COLONY_STARTER_COST,
  OBELISK_DEPTH_LIST,
  OBELISK_DEPTHS,
  RESOURCES,
  calculateColonizationPlan,
  calculateConquerAbandonedPlan,
  calculateContinentExpeditionPlan,
  calculateObeliskExpeditionPlan,
  calculateSendResourcesPlan,
  calculateSpyMissionPlan,
  calculateSupportPlan,
  calculateWarAttackPlan,
  isSpyOnlySquad,
} from '@obelisk/shared';
import CostInline from './CostInline.jsx';
import QuantitySelector from './QuantitySelector.jsx';
import UnitCard from './UnitCard.jsx';
import { formatRealDurationHMS } from '../utils/timeFormat.js';

const EXPEDITION_ROLES = [
  { id: 'scout', label: 'Scout (Horse, 10 km/h, reveals 3×3)' },
  { id: 'caravan', label: 'Caravan (Donkey, 150 bulk loot haul)' },
  { id: 'wagon', label: 'Heavy Wagon (2 Donkeys, 400 bulk haul)' },
  { id: 'prospector', label: 'Prospector (Surveys rock & ores)' },
  { id: 'builder', label: 'Builder (Required to colonize)' },
  { id: 'gatherer', label: 'Gatherer (Collects stone & wood)' },
  { id: 'hunter', label: 'Hunter (Hunts meat, pelts & animals)' },
  { id: 'spearman', label: 'Spearman (Escort Guard)' },
  { id: 'swordsman', label: 'Swordsman (Heavy Escort)' },
  { id: 'archer', label: 'Archer (Ranged Escort)' },
  { id: 'cavalry', label: 'Cavalry (10 km/h Mounted Escort + 3×3)' },
  { id: 'knight', label: 'Knight (Lord; conquers & lowers Loyalty)' },
  { id: 'spy', label: 'Spy (8 km/h infiltrator, no horse needed)' },
  { id: 'ram', label: 'Battering Ram (2.5 km/h, destroys Walls)' },
  { id: 'catapult', label: 'Catapult (2 km/h, damages buildings)' },
  { id: 'trebuchet', label: 'Trebuchet (1.5 km/h, heavy siege)' },
  { id: 'fishing_boat', label: 'Fishing Boat (60 bulk water haul)' },
  { id: 'transport_ship', label: 'Transport Ship (400 bulk cargo haul)' },
  { id: 'merchant_ship', label: 'Merchant Ship (1,000 bulk galleon)' },
];

const INITIAL_SELECTION = {
  scout: 0,
  caravan: 0,
  wagon: 0,
  prospector: 0,
  builder: 0,
  gatherer: 0,
  hunter: 0,
  spearman: 0,
  swordsman: 0,
  archer: 0,
  cavalry: 0,
  knight: 0,
  spy: 0,
  ram: 0,
  catapult: 0,
  trebuchet: 0,
  fishing_boat: 0,
  transport_ship: 0,
  merchant_ship: 0,
};

/**
 * Continent Map right-click expedition planner modal (`Explore / Loot Ruins`, `Colonize`, `Conquer Abandoned`).
 *
 * @param {object} props
 * @returns {import('react').JSX.Element | null}
 */
export default function ContinentExpeditionModal({
  targetTile,
  spawnTile,
  village,
  ownedTerritories = [],
  abandonedCoords = [],
  abandonedTiers = {},
  otherVillages = [],
  continentSize = 100,
  showFog = true,
  preselectedCargo = null,
  onClearPreselectedCargo = null,
  onTestCreateSettlement = null,
  onSetDiplomacy = null,
  initialMission = null,
  initialFocusUnitId = null,
  onClose,
}) {
  const dialogRef = useRef(null);
  const backdropDownRef = useRef(false);
  const titleId = useId();
  const [unitSelection, setUnitSelection] = useState(INITIAL_SELECTION);
  const [activeUnitId, setActiveUnitId] = useState('scout');
  const [missionType, setMissionType] = useState(initialMission ?? 'explore');
  const [depthId, setDepthId] = useState('outer_ring');
  const [cargoSelection, setCargoSelection] = useState({});
  const [appliedCargoNonce, setAppliedCargoNonce] = useState(null);
  const [targetBuildingInstanceId, setTargetBuildingInstanceId] = useState('');
  const [useKnightConquest, setUseKnightConquest] = useState(true);
  const [lastTargetKey, setLastTargetKey] = useState(null);

  const curTargetKey = targetTile
    ? `${targetTile.x},${targetTile.y}|${initialMission ?? ''}|${initialFocusUnitId ?? ''}`
    : null;
  if (curTargetKey !== lastTargetKey) {
    setLastTargetKey(curTargetKey);
    if (curTargetKey) {
      setUnitSelection({ ...INITIAL_SELECTION });
      setCargoSelection({});
      setTargetBuildingInstanceId('');
      setMissionType(initialMission ?? 'explore');
      setActiveUnitId(initialFocusUnitId || 'scout');
    }
  }

  if (preselectedCargo && preselectedCargo.nonce !== appliedCargoNonce) {
    setAppliedCargoNonce(preselectedCargo.nonce);
    setMissionType('send_resources');
    setCargoSelection({ [preselectedCargo.resourceId]: preselectedCargo.qty });
    onClearPreselectedCargo?.();
  }

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (targetTile && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!targetTile && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
    return undefined;
  }, [targetTile]);

  if (!targetTile) {
    return (
      <dialog ref={dialogRef} onClose={onClose} className="hidden" />
    );
  }

  const { state, freeUnits, storedFood, effectiveSpeedFactor } = village;
  const hasOutpost = state.buildings.some(
    (b) => b.buildingId === 'expedition_outpost' && b.status === 'active',
  );
  const intel = state.discoveredContinentTiles?.[`${targetTile.x},${targetTile.y}`];
  const distTiles = Math.hypot(targetTile.x - spawnTile.x, targetTile.y - spawnTile.y);
  const selectedTotal = Object.values(unitSelection).reduce((s, q) => s + q, 0);
  const coordKey = `${targetTile.x},${targetTile.y}`;
  const isTargetExplored =
    !showFog ||
    !village?.continentFogMask ||
    village.continentFogMask[targetTile.y * continentSize + targetTile.x] === 1;
  const isSelfTile = targetTile.x === spawnTile.x && targetTile.y === spawnTile.y;
  const isAbandonedTarget = (abandonedCoords ?? []).some((a) => `${a.x},${a.y}` === coordKey);
  const visibleAbandonedTarget = isTargetExplored && isAbandonedTarget;
  const isOwnedTarget = (ownedTerritories ?? []).some((t) => `${t.x},${t.y}` === coordKey);
  const otherVillageTarget =
    (otherVillages ?? []).find((v) => `${v.x},${v.y}` === coordKey) ?? null;
  const visibleOtherVillageTarget = isTargetExplored ? otherVillageTarget : null;
  const isOtherOwnedTarget = isOwnedTarget && !isSelfTile;
  const isForeignVillage = Boolean(otherVillageTarget);
  const targetRelation = otherVillageTarget?.relation ?? 'neutral';
  const isAllyBlocked = isForeignVillage && targetRelation === 'ally';
  const spyIntelForTile = state.spyIntel?.[coordKey] ?? null;
  const canPickTargetBuilding = Boolean(
    spyIntelForTile && spyIntelForTile.intelTier >= 3 && Array.isArray(spyIntelForTile.buildings),
  );
  const canColonizeTile =
    Boolean(targetTile.buildable) &&
    isTargetExplored &&
    !targetTile.isObelisk &&
    !targetTile.isRuin &&
    !isOwnedTarget &&
    !isAbandonedTarget &&
    !otherVillageTarget;
  const canTestCreateSettlement =
    Boolean(state.testMode) &&
    Boolean(onTestCreateSettlement) &&
    Boolean(targetTile.buildable) &&
    !targetTile.isObelisk &&
    !targetTile.isRuin &&
    !isOwnedTarget &&
    !isAbandonedTarget &&
    !otherVillageTarget;
  const abandonedMainTier = abandonedTiers?.[coordKey] ?? 2;

  let activeMission = missionType;
  if (targetTile.isObelisk) {
    activeMission = 'obelisk';
  } else if (isOtherOwnedTarget) {
    if (activeMission !== 'support' && activeMission !== 'send_resources') {
      activeMission = 'support';
    }
  } else if (isForeignVillage) {
    if (activeMission !== 'war_attack' && activeMission !== 'send_resources') {
      activeMission = 'war_attack';
    }
  } else if (isAbandonedTarget) {
    if (activeMission !== 'war_attack' && activeMission !== 'explore') {
      activeMission = 'war_attack';
    }
  } else {
    if (
      activeMission === 'obelisk' ||
      activeMission === 'support' ||
      activeMission === 'send_resources' ||
      activeMission === 'war_attack' ||
      activeMission === 'spy_mission' ||
      activeMission === 'conquer_abandoned'
    ) {
      activeMission = 'explore';
    }
    if (activeMission === 'colonize' && !canColonizeTile) {
      activeMission = 'explore';
    }
  }

  const isSpyOnly = activeMission === 'war_attack' && isSpyOnlySquad(unitSelection);
  const hasAttachedSpies = activeMission === 'war_attack' && !isSpyOnly && (unitSelection.spy ?? 0) > 0;
  const hasEnoughFreeUnits = Object.entries(unitSelection).every(
    ([uId, qty]) => qty <= (freeUnits[uId] ?? 0),
  );

  const unitMythicSteels = state.unitMythicSteels ?? {};
  const availableCargoEntries = Object.entries(state.inventory ?? {})
    .filter(([resId, qty]) => qty > 0 && RESOURCES[resId] && RESOURCES[resId].category !== 'livestock')
    .sort(([a], [b]) => a.localeCompare(b));

  const travelSpeedMult = village.climateModifiers?.travelSpeedMult ?? 1;
  let plan = null;
  let missionCheck = null;
  if (selectedTotal > 0) {
    if (activeMission === 'obelisk') {
      missionCheck = calculateObeliskExpeditionPlan({
        from: spawnTile,
        to: targetTile,
        depthId,
        units: unitSelection,
        unitTiers: state.unitTiers ?? {},
        unitGear: state.unitGear ?? {},
        unitMythicSteels,
        storedFood,
        water: state.water ?? 0,
        nowMs: state.virtualTimeMs,
        efficiencyPenalty: state.efficiencyPenalty ?? 0,
        travelSpeedMult,
      });
      plan = missionCheck.plan;
    } else if (activeMission === 'support') {
      missionCheck = calculateSupportPlan({
        from: spawnTile,
        to: targetTile,
        units: unitSelection,
        unitMythicSteels,
        storedFood,
        water: state.water ?? 0,
        nowMs: state.virtualTimeMs,
        efficiencyPenalty: state.efficiencyPenalty ?? 0,
        travelSpeedMult,
      });
      plan = missionCheck.plan;
    } else if (activeMission === 'send_resources') {
      missionCheck = calculateSendResourcesPlan({
        from: spawnTile,
        to: targetTile,
        units: unitSelection,
        unitMythicSteels,
        unlockedTechs: state.unlockedTechs ?? [],
        cargoResources: cargoSelection,
        inventory: state.inventory,
        storedFood,
        water: state.water ?? 0,
        nowMs: state.virtualTimeMs,
        efficiencyPenalty: state.efficiencyPenalty ?? 0,
        travelSpeedMult,
      });
      plan = missionCheck.plan;
    } else if (activeMission === 'colonize') {
      missionCheck = calculateColonizationPlan({
        from: spawnTile,
        to: targetTile,
        targetTile,
        units: unitSelection,
        inventory: state.inventory,
        storedFood,
        water: state.water ?? 0,
        ownedCoords: ownedTerritories,
        abandonedCoords,
        occupiedCoords: otherVillages,
        nowMs: state.virtualTimeMs,
        efficiencyPenalty: state.efficiencyPenalty ?? 0,
        travelSpeedMult,
      });
      plan = missionCheck.plan;
    } else if (activeMission === 'conquer_abandoned') {
      missionCheck = calculateConquerAbandonedPlan({
        from: spawnTile,
        to: targetTile,
        units: unitSelection,
        abandonedMainTier,
        unitTiers: state.unitTiers ?? {},
        unitGear: state.unitGear ?? {},
        storedFood,
        water: state.water ?? 0,
        nowMs: state.virtualTimeMs,
        efficiencyPenalty: state.efficiencyPenalty ?? 0,
        travelSpeedMult,
      });
      plan = missionCheck.plan;
    } else if (activeMission === 'war_attack' && isSpyOnly) {
      missionCheck = calculateSpyMissionPlan({
        from: spawnTile,
        to: targetTile,
        spies: unitSelection.spy ?? 0,
        storedFood,
        water: state.water ?? 0,
        nowMs: state.virtualTimeMs,
        efficiencyPenalty: state.efficiencyPenalty ?? 0,
        travelSpeedMult,
      });
      plan = missionCheck.plan;
    } else if (activeMission === 'war_attack') {
      missionCheck = calculateWarAttackPlan({
        from: spawnTile,
        to: targetTile,
        units: unitSelection,
        unitTiers: state.unitTiers ?? {},
        unitGear: state.unitGear ?? {},
        unitMythicSteels,
        unlockedTechs: state.unlockedTechs ?? [],
        storedFood,
        water: state.water ?? 0,
        nowMs: state.virtualTimeMs,
        efficiencyPenalty: state.efficiencyPenalty ?? 0,
        travelSpeedMult,
      });
      plan = missionCheck.plan;
    } else {
      plan = calculateContinentExpeditionPlan({
        from: spawnTile,
        to: targetTile,
        units: unitSelection,
        unitMythicSteels,
        unlockedTechs: state.unlockedTechs ?? [],
        nowMs: state.virtualTimeMs,
        efficiencyPenalty: state.efficiencyPenalty ?? 0,
        travelSpeedMult,
      });
    }
  }

  const requiresOutpost = activeMission !== 'war_attack';
  const canSend =
    Boolean(plan) &&
    hasEnoughFreeUnits &&
    (!requiresOutpost || hasOutpost) &&
    !(activeMission === 'war_attack' && !isSpyOnly && isAllyBlocked) &&
    !state.isAbandoned &&
    storedFood >= plan.foodNeeded &&
    (state.water ?? 0) >= plan.waterNeeded &&
    (activeMission === 'explore' || Boolean(missionCheck?.allowed));

  const ruinBpsFound = (state.unlockedTechs ?? []).filter((id) =>
    ACADEMY_BALANCE.ruin.pool.includes(id),
  ).length;
  const obeliskBpsFound = (state.unlockedTechs ?? []).filter((id) =>
    ACADEMY_BALANCE.obelisk.pool.includes(id),
  ).length;
  const allObeliskUnlocked = obeliskBpsFound >= ACADEMY_BALANCE.obelisk.pool.length;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        backdropDownRef.current = e.button === 0 && e.target === dialogRef.current;
      }}
      onClick={(e) => {
        if (backdropDownRef.current && e.button === 0 && e.target === dialogRef.current) {
          onClose();
        }
        backdropDownRef.current = false;
      }}
      className="m-auto w-full max-w-2xl rounded-xl border border-slate-700 bg-slate-900 p-5 text-xs text-slate-100 shadow-2xl backdrop:bg-slate-950/75"
    >
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
        <div>
          <h2 id={titleId} className="text-base font-bold text-cyan-300">
            {targetTile.isObelisk
              ? `The Obelisk · (${targetTile.x}, ${targetTile.y})`
              : isOtherOwnedTarget
                ? `Allied Settlement · (${targetTile.x}, ${targetTile.y})`
                : `Continent Expedition · (${targetTile.x}, ${targetTile.y})`}
          </h2>
          <p className="font-mono text-[11px] text-slate-400">
            Distance: {distTiles.toFixed(1)} Continent tiles ({Math.round(distTiles * 25)} Territory sub-tiles ·{' '}
            {(distTiles * 12.5).toFixed(1)} km)
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
        >
          Close
        </button>
      </div>

      <div className="mt-3 space-y-3">
        {targetTile.isRuin && (
          <div className="rounded border border-purple-700/70 bg-purple-950/40 p-2 text-[11px] text-purple-200">
            <strong>Ancient Ruins:</strong> Repeatable treasure raids + drops Ancient Blueprints for the Academy ({ruinBpsFound}/{ACADEMY_BALANCE.ruin.pool.length} decrypted · {state.inventory?.ancient_blueprint ?? 0} in stock).
          </div>
        )}

        {targetTile.isObelisk && (
          <div className="space-y-2 rounded border border-amber-600/70 bg-amber-950/30 p-2.5 text-[11px] text-amber-100">
            <div>
              <strong>The Obelisk:</strong> Lost ancient citadel guarded by lethal automatons ({obeliskBpsFound}/{ACADEMY_BALANCE.obelisk.pool.length} Mythic Alloys unlocked · {state.inventory?.obelisk_blueprint ?? 0} Blueprint in stock).
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {OBELISK_DEPTH_LIST.map((depth) => {
                const selected = depthId === depth.id;
                return (
                  <button
                    key={depth.id}
                    type="button"
                    onClick={() => setDepthId(depth.id)}
                    className={`rounded border px-2 py-1.5 text-left transition ${
                      selected
                        ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                        : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-amber-600/60'
                    }`}
                  >
                    <div className="font-semibold">{depth.name}</div>
                    <div className="text-[10px] text-slate-300">
                      Power: {depth.guardianPower} · {Math.round(depth.blueprintDropChance * 100)}% BP
                    </div>
                    {allObeliskUnlocked && (
                      <div className="text-[10px] font-semibold text-emerald-300">Pool Complete</div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {visibleAbandonedTarget && (
          <div className="rounded border border-rose-700/70 bg-rose-950/40 p-2 text-[11px] text-rose-200">
            <strong>Abandoned Village (Tier {abandonedMainTier}):</strong> Occupied by Bandits (Defense {abandonedMainTier * 40}). Send troops + 1 Knight to conquer &amp; revive.
          </div>
        )}

        {visibleOtherVillageTarget && (
          <div className="space-y-2 rounded border border-slate-600/80 bg-slate-900/75 p-2 text-[11px] text-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong>
                  {visibleOtherVillageTarget.relation === 'ally'
                    ? 'Allied Village'
                    : visibleOtherVillageTarget.relation === 'enemy'
                      ? 'Enemy Village'
                      : 'Neutral Village'}
                  {visibleOtherVillageTarget.isCapital ? ' (Capital)' : ''}
                  {visibleOtherVillageTarget.ownerUsername
                    ? ` · @${visibleOtherVillageTarget.ownerUsername}`
                    : ''}
                </strong>
              </div>
              {onSetDiplomacy && visibleOtherVillageTarget.ownerUsername && (
                <div className="flex items-center gap-1" aria-label="Diplomacy relation">
                  {['neutral', 'ally', 'enemy'].map((rel) => (
                    <button
                      key={rel}
                      type="button"
                      onClick={() => onSetDiplomacy(visibleOtherVillageTarget.ownerUsername, rel)}
                      className={`rounded border px-1.5 py-0.5 text-[10px] capitalize ${
                        targetRelation === rel
                          ? rel === 'ally'
                            ? 'border-sky-400 bg-sky-500/20 font-semibold text-sky-200'
                            : rel === 'enemy'
                              ? 'border-rose-400 bg-rose-500/20 font-semibold text-rose-200'
                              : 'border-amber-400 bg-amber-500/20 font-semibold text-amber-200'
                          : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {rel}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {isAllyBlocked && (
              <div className="rounded border border-sky-600/60 bg-sky-950/40 px-2 py-1 text-[10px] text-sky-200">
                Marked as <strong>Ally</strong> — Attacks are locked to prevent friendly fire.
              </div>
            )}
          </div>
        )}

        {canTestCreateSettlement && (
          <button
            type="button"
            onClick={() => {
              onTestCreateSettlement({ x: targetTile.x, y: targetTile.y });
              onClose();
            }}
            className="w-full rounded border border-amber-500/80 bg-amber-500/20 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/30"
          >
            Create Settlement (Test Mode — Free &amp; Instant, Copper Age)
          </button>
        )}

        <div className="flex flex-wrap gap-1.5 text-[11px]">
          {!targetTile.isObelisk && !isOtherOwnedTarget && !isForeignVillage && (
            <button
              type="button"
              onClick={() => setMissionType('explore')}
              className={`rounded border px-2.5 py-1 font-semibold ${
                activeMission === 'explore'
                  ? 'border-cyan-500 bg-cyan-500/20 text-cyan-200'
                  : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              {targetTile.isRuin ? 'Explore / Loot Ruins' : 'Explore / Raid'}
            </button>
          )}
          {isOtherOwnedTarget && (
            <>
              <button
                type="button"
                onClick={() => setMissionType('support')}
                className={`rounded border px-2.5 py-1 font-semibold ${
                  activeMission === 'support'
                    ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                Send Support
              </button>
              <button
                type="button"
                onClick={() => setMissionType('send_resources')}
                className={`rounded border px-2.5 py-1 font-semibold ${
                  activeMission === 'send_resources'
                    ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                Send Resources
              </button>
            </>
          )}
          {canColonizeTile && (
            <button
              type="button"
              onClick={() => setMissionType('colonize')}
              className={`rounded border px-2.5 py-1 font-semibold ${
                activeMission === 'colonize'
                  ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                  : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              Colonize Settlement
            </button>
          )}
          {isForeignVillage && (
            <>
              <button
                type="button"
                onClick={() => setMissionType('war_attack')}
                className={`rounded border px-2.5 py-1 font-semibold ${
                  activeMission === 'war_attack'
                    ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                Attack / Spy / Siege
              </button>
              <button
                type="button"
                onClick={() => setMissionType('send_resources')}
                className={`rounded border px-2.5 py-1 font-semibold ${
                  activeMission === 'send_resources'
                    ? 'border-emerald-500 bg-emerald-500/20 text-emerald-200'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                Send Resources
              </button>
            </>
          )}
          {isAbandonedTarget && (
            <button
              type="button"
              onClick={() => setMissionType('war_attack')}
              className={`rounded border px-2.5 py-1 font-semibold ${
                activeMission === 'war_attack'
                  ? 'border-rose-500 bg-rose-500/20 text-rose-200'
                  : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              Attack / Conquer (Loyalty)
            </button>
          )}
        </div>

        {intel && (
          <div className="rounded border border-emerald-800/70 bg-emerald-950/30 p-2 font-mono text-[11px]">
            <strong className="text-emerald-300">Surveyed Intel:</strong> Biome: {intel.biome} · Rock:{' '}
            {intel.rockType} · Ores: {intel.availableOres.join(', ')}
          </div>
        )}

        {!hasOutpost && (
          <div className="rounded border border-rose-700/70 bg-rose-950/40 p-2 text-rose-200">
            Build an <strong>Expedition Outpost</strong> (Stone Hammer tech) in your Territory first.
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-slate-300">
            Expedition Squad ({selectedTotal} selected)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={!EXPEDITION_ROLES.some((r) => (freeUnits[r.id] ?? 0) > 0)}
              onClick={() => {
                const next = { ...INITIAL_SELECTION };
                for (const role of EXPEDITION_ROLES) {
                  next[role.id] = freeUnits[role.id] ?? 0;
                }
                setUnitSelection(next);
              }}
              className="rounded border border-emerald-700/70 bg-emerald-950/50 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-900/60 disabled:opacity-40"
            >
              Add All
            </button>
            <button
              type="button"
              disabled={selectedTotal <= 0}
              onClick={() => setUnitSelection({ ...INITIAL_SELECTION })}
              className="rounded border border-rose-700/70 bg-rose-950/50 px-2 py-0.5 text-[11px] font-semibold text-rose-200 hover:bg-rose-900/60 disabled:opacity-40"
            >
              Remove All
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
          {EXPEDITION_ROLES.map((role) => {
            const avail = freeUnits[role.id] ?? 0;
            const val = unitSelection[role.id] ?? 0;
            return (
              <UnitCard
                key={role.id}
                unitId={role.id}
                count={avail}
                selectedCount={val}
                tier={state.unitTiers?.[role.id] ?? 1}
                gear={state.unitGear?.[role.id] ?? null}
                mythicSteel={unitMythicSteels[role.id] ?? null}
                unlockedTechs={state.unlockedTechs ?? []}
                active={activeUnitId === role.id}
                compact
                onClick={() => setActiveUnitId(role.id)}
              />
            );
          })}
        </div>

        {activeUnitId && (
          <div className="rounded border border-slate-800 bg-slate-950/90 p-2">
            <div className="mb-1 flex items-center justify-between text-[11px]">
              <span className="font-semibold text-amber-300">
                {EXPEDITION_ROLES.find((r) => r.id === activeUnitId)?.label ?? activeUnitId}
              </span>
              <span className="font-mono text-slate-400">
                {unitSelection[activeUnitId] ?? 0}/{freeUnits[activeUnitId] ?? 0} selected
              </span>
            </div>
            <QuantitySelector
              label={activeUnitId}
              value={unitSelection[activeUnitId] ?? 0}
              max={freeUnits[activeUnitId] ?? 0}
              onChange={(nextVal) =>
                setUnitSelection((p) => ({ ...p, [activeUnitId]: nextVal }))
              }
              compact
            />
          </div>
        )}

        {activeMission === 'send_resources' && (
          <div className="space-y-1.5 rounded border border-emerald-800/60 bg-emerald-950/20 p-2 text-[11px]">
            <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-emerald-200">
              <span>Cargo Load</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={(plan?.carryCapacity ?? 0) <= 0 || availableCargoEntries.length === 0}
                  onClick={() => {
                    let remainingBulk = plan?.carryCapacity ?? 0;
                    // Reserve enough food value so packing food cargo never empties march rations.
                    let remainingFoodReserve = Math.max(0, plan?.foodNeeded ?? 0);
                    const totalFoodNow = Math.max(0, storedFood ?? 0);
                    let foodAllowance = Math.max(0, totalFoodNow - remainingFoodReserve);
                    const nextCargo = {};
                    for (const [resId, maxQty] of availableCargoEntries) {
                      if (remainingBulk <= 0) break;
                      const resDef = RESOURCES[resId];
                      const unitBulk = resDef?.sizeClass ?? 1;
                      let fitQty = Math.min(maxQty, Math.floor(remainingBulk / unitBulk));
                      if (resDef?.category === 'food') {
                        const unitFoodVal = Math.max(0.001, resDef.foodValue ?? 1);
                        fitQty = Math.min(fitQty, Math.floor(foodAllowance / unitFoodVal));
                        foodAllowance -= fitQty * unitFoodVal;
                      }
                      if (fitQty > 0) {
                        nextCargo[resId] = fitQty;
                        remainingBulk -= fitQty * unitBulk;
                      }
                    }
                    setCargoSelection(nextCargo);
                  }}
                  className="rounded border border-emerald-700/70 bg-emerald-950/50 px-1.5 py-0.5 text-[10px] text-emerald-200 hover:bg-emerald-900/60 disabled:opacity-40"
                >
                  Add All
                </button>
                <button
                  type="button"
                  disabled={Object.values(cargoSelection).every((v) => !v)}
                  onClick={() => setCargoSelection({})}
                  className="rounded border border-rose-700/70 bg-rose-950/50 px-1.5 py-0.5 text-[10px] text-rose-200 hover:bg-rose-900/60 disabled:opacity-40"
                >
                  Remove All
                </button>
                <span className="font-mono">
                  {missionCheck?.cargoBulk ?? 0} / {plan?.carryCapacity ?? 0} bulk
                </span>
              </div>
            </div>
            {availableCargoEntries.length === 0 ? (
              <p className="text-slate-400">Stockpile empty.</p>
            ) : (
              <div className="max-h-32 space-y-1 overflow-y-auto pr-1">
                {availableCargoEntries.map(([resId, maxQty]) => {
                  const chosen = Math.max(0, Math.min(maxQty, Math.floor(cargoSelection[resId] ?? 0)));
                  const res = RESOURCES[resId];
                  return (
                    <div
                      key={resId}
                      className="space-y-1 rounded border border-slate-800 bg-slate-950 px-2 py-1.5"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="truncate text-slate-200">
                          {res?.name ?? resId}{' '}
                          <span className="text-slate-400">
                            (have {maxQty}, bulk {res?.sizeClass ?? 1})
                          </span>
                        </span>
                      </div>
                      <QuantitySelector
                        label={`Cargo amount for ${res?.name ?? resId}`}
                        value={chosen}
                        max={maxQty}
                        onChange={(nextVal) =>
                          setCargoSelection((p) => ({ ...p, [resId]: nextVal }))
                        }
                        compact
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeMission === 'war_attack' && (
          <div className="space-y-2 rounded border border-rose-800/60 bg-rose-950/20 p-2 text-[11px]">
            {isSpyOnly ? (
              <div className="rounded border border-cyan-600/70 bg-cyan-950/40 px-2 py-1.5 text-cyan-100">
                <strong>Spy-only squad</strong> — resolves covertly as a <strong>Spy Mission</strong> &amp; <strong>Spy Report</strong> (no war alert triggered).
              </div>
            ) : (
              <>
                {hasAttachedSpies && (
                  <div className="rounded border border-cyan-700/60 bg-cyan-950/30 px-2 py-1 text-[10px] text-cyan-100">
                    Spies attached ({unitSelection.spy}) — surviving Spies will include tiered intel in the Battle Report.
                  </div>
                )}
                <div>
                  <label
                    htmlFor="siege-target-building"
                    className="mb-1 block font-semibold text-amber-200"
                  >
                    Catapult / Trebuchet Target (Option T-B)
                  </label>
                  <select
                    id="siege-target-building"
                    aria-label="Catapult target building"
                    disabled={!canPickTargetBuilding}
                    value={canPickTargetBuilding ? targetBuildingInstanceId : ''}
                    onChange={(e) => setTargetBuildingInstanceId(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100 disabled:opacity-60"
                  >
                    <option value="">
                      {canPickTargetBuilding
                        ? 'Random Active Building'
                        : 'Random Active Building (needs ≥75% Spy Report)'}
                    </option>
                    {canPickTargetBuilding &&
                      spyIntelForTile.buildings.map((b) => (
                        <option key={b.instanceId} value={b.instanceId}>
                          {b.name} ({b.x},{b.y}) · T{b.tier} · {b.condition}% · Prot {b.protectionPct}%
                        </option>
                      ))}
                  </select>
                </div>
                <label className="flex items-center gap-2 text-purple-200">
                  <input
                    type="checkbox"
                    checked={useKnightConquest}
                    onChange={(e) => setUseKnightConquest(e.target.checked)}
                    className="accent-purple-400"
                  />
                  <span>Use surviving Knight to lower Loyalty (20–35/wave · conquers at 0)</span>
                </label>
              </>
            )}
            {spyIntelForTile && spyIntelForTile.intelTier >= 1 && (
              <div className="rounded border border-cyan-800/50 bg-slate-950/80 p-1.5 font-mono text-[10px] text-cyan-100">
                Last Spy Intel (Tier {spyIntelForTile.intelTier}): Wall T
                {spyIntelForTile.wall?.tier ?? 2} Lv{spyIntelForTile.wall?.level ?? 0} (
                {spyIntelForTile.wall?.condition ?? 100}%) · Loyalty {spyIntelForTile.loyalty ?? 100}
              </div>
            )}
          </div>
        )}

        {activeMission === 'support' && (
          <div className="rounded border border-amber-800/60 bg-amber-950/20 p-2 text-[11px] text-amber-100">
            Troops march 1-way and remain garrisoned until recalled from Origin or sent back by the Target settlement (upkeep remains at Origin).
          </div>
        )}

        {activeMission === 'colonize' && (
          <div className="rounded border border-emerald-800/60 bg-emerald-950/20 p-2 text-[11px] text-slate-200">
            <div>
              <strong>Starter Supplies:</strong> <CostInline cost={COLONY_STARTER_COST} inventory={state.inventory} />
            </div>
            <div className="text-slate-400">
              Requires 1 Builder (returns home), transport carry capacity, and 2× Food/Water. New Colony starts at Copper Age (Tier 2).
            </div>
          </div>
        )}

        {plan && (
          <div className="space-y-1 rounded border border-slate-800 bg-slate-950/90 p-2.5 font-mono text-[11px]">
            <div>
              Rations Needed:{' '}
              <strong className={storedFood >= plan.foodNeeded ? 'text-emerald-300' : 'text-rose-400'}>
                {plan.foodNeeded} Food
              </strong>{' '}
              (have {Math.floor(storedFood)}) ·{' '}
              <strong className={(state.water ?? 0) >= plan.waterNeeded ? 'text-sky-300' : 'text-rose-400'}>
                {plan.waterNeeded} Water
              </strong>{' '}
              (have {state.water})
            </div>
            <div>
              {activeMission === 'support' ? 'One-Way ETA' : 'Round-Trip ETA'}:{' '}
              <strong className="text-amber-300">
                {formatRealDurationHMS(plan.returnsAtMs - state.virtualTimeMs, effectiveSpeedFactor)}
              </strong>{' '}
              · Carry Cap: <strong>{plan.carryCapacity}</strong> bulk
            </div>
            {activeMission === 'obelisk' && missionCheck && (
              <div className="space-y-0.5">
                <div>
                  Squad Attack:{' '}
                  <strong className={missionCheck.combatAttack >= missionCheck.guardianPower ? 'text-emerald-300' : 'text-rose-400'}>
                    {missionCheck.combatAttack}
                  </strong>{' '}
                  vs Guardian Power <strong>{missionCheck.guardianPower}</strong> · Defense{' '}
                  <strong>{missionCheck.combatDefense}</strong>
                </div>
                {missionCheck.willWipeOut && (
                  <div className="font-semibold text-rose-400">
                    WARNING: Attack &lt; {missionCheck.guardianPower} — 100% total wipeout guaranteed!
                  </div>
                )}
              </div>
            )}
            {activeMission === 'conquer_abandoned' && missionCheck && (
              <div>
                Squad Attack: <strong className={missionCheck.combatAttack >= missionCheck.banditPower ? 'text-emerald-300' : 'text-rose-400'}>{missionCheck.combatAttack}</strong> vs Bandits <strong>{missionCheck.banditPower}</strong>
              </div>
            )}
            {!hasEnoughFreeUnits && (
              <div className="text-rose-400">Selected squad exceeds currently available free units.</div>
            )}
            {missionCheck && !missionCheck.allowed && missionCheck.reason && (
              <div className="text-rose-400">{missionCheck.reason}</div>
            )}
            {activeMission === 'explore' && plan.carryCapacity === 0 && (
              <div className="text-amber-300">
                No Caravan/Wagon/Ship assigned: expedition will return with tile intel/fog only (no resources hauled).
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={!canSend}
          onClick={() => {
            const resolvedMission = activeMission === 'war_attack' && isSpyOnly ? 'spy_mission' : activeMission;
            village.dispatchContinentExpedition({
              toX: targetTile.x,
              toY: targetTile.y,
              units: unitSelection,
              missionType: resolvedMission,
              abandonedMainTier,
              depthId,
              cargoResources: cargoSelection,
              targetBuildingInstanceId:
                resolvedMission === 'war_attack' && canPickTargetBuilding
                  ? targetBuildingInstanceId || null
                  : null,
              useKnightConquest: resolvedMission === 'war_attack' ? useKnightConquest : true,
            });
            setUnitSelection({ ...INITIAL_SELECTION });
            setCargoSelection({});
            setTargetBuildingInstanceId('');
            onClose();
          }}
          className="w-full rounded bg-cyan-500 px-3 py-2 font-semibold text-slate-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
        >
          {activeMission === 'obelisk'
            ? `Explore Obelisk (${OBELISK_DEPTHS[depthId]?.name ?? depthId})`
            : activeMission === 'support'
              ? 'Send Support Garrison'
              : activeMission === 'send_resources'
                ? 'Send Resource Convoy'
                : activeMission === 'colonize'
                  ? 'Send Colonization Expedition'
                  : activeMission === 'conquer_abandoned'
                    ? 'Send Conquest Assault'
                    : isSpyOnly
                      ? 'Send Spy Mission'
                      : activeMission === 'war_attack'
                        ? 'Send Siege Attack'
                        : 'Send Expedition'}
        </button>
      </div>
    </dialog>
  );
}
