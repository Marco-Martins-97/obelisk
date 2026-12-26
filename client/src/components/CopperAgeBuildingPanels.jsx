import { useState } from 'react';
import {
  ANIMAL_PEN_SPECIES,
  BREEDING_BALANCE,
  BUILDINGS,
  CROPS,
  FARMING_BALANCE,
  FERTILIZER_TO_NUTRIENT,
  GREENHOUSE_BALANCE,
  LIVESTOCK,
  MILL_ALLOWED_RECIPE_BUILDINGS,
  resolveRecipeInputs,
  ORCHARD_TREES,
  RECIPES,
  RESOURCES,
  STABLES_SPECIES,
  UNITS,
  calculateLevelUpgradeCost,
  calculateLevelUpgradeTimeHours,
  calculateLocalBarterExchange,
  calculateMarketTradePlan,
  calculateMarketTransportCap,
  calculateTierLevelValue,
  canStartStablesBreeding,
  getActiveTransportUnitCount,
  getAmbientTemperatureCelsius,
  getAnimalHousingRemainingForSpecies,
  getBuildingDailyProduction,
  getBuildingTierConfig,
  getBuildingUpgradePreview,
  getFarmingDailyProductionStreams,
  getMillEfficiencyMultiplier,
  getMillSlotCount,
  getMillSlotDailyRate,
  getTotalStablesBreedingSlots,
  isLiveAnimalResourceId,
} from '@obelisk/shared';
import CostInline from './CostInline.jsx';
import QuantitySelector from './QuantitySelector.jsx';
import SpriteIcon from './SpriteIcon.jsx';
import { formatRealDurationHMS, formatRealHoursHMS } from '../utils/timeFormat.js';

/**
 * Renders specialized Stage 4-8 building management controls inside BuildingModal:
 * - Main: City Wall builder/upgrade
 * - Extraction (Mine, Timber Camp, Quarry, Clay Pit, Well): Pooled AoE output & deposits left
 * - Farmstead: Seed Vault & attachment counter
 * - Crop Field: All-year 64..256 slots, Soil Nutrients N/P/K, moisture/temp ranges, Plant / Fertilize / Harvest
 * - Orchard: 5 climate tree species, 9..36 slots, climate stress & harvests
 * - Animal Pen: Goat, Sheep, Chicken housing & slaughter
 * - Stables: Horse, Donkey housing & all-species Breeding Nursery
 * - Apiary: Queen Bee hives & cold-pause Honeycomb production
 * - Market: 1:1 Barter, Regional Caravan Trade, & transport unit cap
 * - Windmill/Watermill: Automated recipe slots (Firepit/Workshop/Kiln)
 *
 * @param {object} props
 * @returns {import('react').JSX.Element | null}
 */
export default function CopperAgeBuildingPanels({
  building,
  state,
  village,
  territory,
  freeUnits,
  isSandbox = false,
  marketPreselectedItem = null,
  onClearMarketPreselect = null,
}) {
  const [selectedCrop, setSelectedCrop] = useState('grain');
  const [plantCount, setPlantCount] = useState(1);
  const [selectedTree, setSelectedTree] = useState('apple_tree');
  const [treePlantCount, setTreePlantCount] = useState(1);
  const [tradeGiveId, setTradeGiveId] = useState('sticks');
  const [tradeReceiveId, setTradeReceiveId] = useState('small_stones');
  const [tradeQty, setTradeQty] = useState(5);
  const [marketTab, setMarketTab] = useState(isSandbox ? 'local' : 'regional');
  const [offerResId, setOfferResId] = useState('wood_logs');
  const [offerResQty, setOfferResQty] = useState(20);
  const [requestResId, setRequestResId] = useState('tin_ore');
  const [requestResQty, setRequestResQty] = useState(10);
  const [confirmClearCrop, setConfirmClearCrop] = useState(false);
  const [confirmClearOrchard, setConfirmClearOrchard] = useState(false);
  const [appliedPreselectNonce, setAppliedPreselectNonce] = useState(null);

  if (marketPreselectedItem && marketPreselectedItem.nonce !== appliedPreselectNonce) {
    setAppliedPreselectNonce(marketPreselectedItem.nonce);
    setMarketTab('regional');
    setOfferResId(marketPreselectedItem.resourceId);
    setOfferResQty(Math.max(1, marketPreselectedItem.qty || 1));
    if (isSandbox && marketPreselectedItem.resourceId !== 'water_barrel') {
      setTradeGiveId(marketPreselectedItem.resourceId);
      setTradeQty(Math.max(1, marketPreselectedItem.qty || 1));
    }
    onClearMarketPreselect?.();
  }

  if (!building || building.status !== 'active') return null;

  const def = BUILDINGS[building.buildingId];
  const isAbandoned = Boolean(state.isAbandoned);
  const main = state.buildings.find((b) => b.buildingId === 'main') ?? building;
  const tile = territory?.tiles?.[building.y * (territory?.size ?? 25) + building.x];
  const coordKey = `${building.x},${building.y}`;
  const tileDetail = state.tileDetails?.[coordKey] ?? {};

  const localBarterIds = Object.keys(RESOURCES).filter(
    (id) =>
      RESOURCES[id]?.category !== 'livestock' &&
      id !== 'water_barrel' &&
      id !== 'ancient_blueprint' &&
      id !== 'obelisk_blueprint',
  );
  const regionalTradeableIds = Object.keys(RESOURCES).filter(
    (id) => id !== 'ancient_blueprint' && id !== 'obelisk_blueprint',
  );
  const getOwnedAssetQty = (id) =>
    isLiveAnimalResourceId(id) ? (state.animals?.[id] ?? 0) : (state.inventory[id] ?? 0);

  // 1. Main City Wall card
  const renderWallSection = () => {
    if (building.buildingId !== 'main' || (main.tier ?? 1) < 2) return null;
    const wall = state.wall ?? { tier: 2, level: 0, status: 'none' };
    const wallDef = BUILDINGS.wall;
    const isConstructing = wall.status === 'constructing';
    const isResetTier = wall.level >= wallDef.maxLevel;
    const nextTier = isResetTier ? wall.tier + 1 : wall.tier;
    const nextLv = isResetTier ? 1 : wall.level + 1;
    const atCap = nextTier > (main.tier ?? 1) || nextTier > wallDef.maxTier;
    const nextWallTierCfg = getBuildingTierConfig('wall', nextTier);
    const wallCost =
      nextLv === 1
        ? { ...(nextWallTierCfg.cost ?? wallDef.cost) }
        : calculateLevelUpgradeCost('wall', nextTier, nextLv);
    const wallHours =
      nextLv === 1
        ? (nextWallTierCfg.buildTimeHours ?? wallDef.buildTimeHours)
        : calculateLevelUpgradeTimeHours('wall', nextTier, nextLv);
    const hasSpear = state.unlockedTechs.includes('copper_age');
    const isTestMode = Boolean(state.testMode);
    const canAfford =
      isTestMode || Object.entries(wallCost).every(([id, q]) => (state.inventory[id] ?? 0) >= q);
    const canUpgradeWall =
      !isAbandoned &&
      !isConstructing &&
      hasSpear &&
      !atCap &&
      (isTestMode || (canAfford && freeUnits.builder >= 1));
    const wallPreview = getBuildingUpgradePreview({
      building: { buildingId: 'wall', tier: wall.tier, level: wall.level },
    });
    const wallNextSummary = isResetTier
      ? wallPreview.nextTier?.summary
      : wallPreview.nextLevel?.summary;

    return (
      <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-amber-200">
              City Wall {wall.level > 0 ? `(Tier ${wall.tier} Lv ${wall.level})` : '(Not Built)'}
            </h3>
            <p className="text-[11px] text-slate-400">
              Defense: {village.wallBonuses?.defensePercent ?? 0}% · Degradation Reduction:{' '}
              {village.wallBonuses?.defensePercent ?? 0}%
            </p>
            {wallNextSummary && !atCap && (
              <p className="text-[11px] font-medium text-emerald-300">
                Improves: {wallNextSummary}
              </p>
            )}
            {!hasSpear && (
              <p className="text-[11px] text-rose-400">Requires Stone Spear tech at Smithy.</p>
            )}
            {!isConstructing && !atCap && (
              <p className="text-[11px] text-slate-300">
                {wall.level === 0 ? 'Build' : `Upgrade -> T${nextTier} Lv ${nextLv}`}:{' '}
                <CostInline cost={wallCost} inventory={state.inventory} /> ·{' '}
                {formatRealHoursHMS(
                  wallHours,
                  village.effectiveSpeedFactor ?? state.speedFactor ?? 6,
                  state.efficiencyPenalty ?? 0,
                )}
              </p>
            )}
          </div>
          {isConstructing ? (
            <span className="rounded bg-amber-500/20 px-2 py-1 font-mono text-amber-300">
              Building...
            </span>
          ) : !atCap ? (
            <button
              type="button"
              disabled={!canUpgradeWall}
              onClick={() => village.startUpgradeWall()}
              className={`rounded px-2.5 py-1 font-semibold ${
                canUpgradeWall
                  ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                  : 'cursor-not-allowed bg-slate-800 text-slate-500'
              }`}
            >
              {wall.level === 0 ? 'Build Wall' : 'Upgrade Wall'}
            </button>
          ) : (
            <span className="rounded bg-emerald-500/20 px-2 py-1 text-emerald-300">Maxed</span>
          )}
        </div>
      </section>
    );
  };

  // 2. Continuous Auto-Production readout (Mine, Timber Camp, Quarry, Clay Pit, Well)
  const renderProductionSection = () => {
    if (!def?.productionTierBases || !tile) return null;
    const streams = getBuildingDailyProduction({
      building,
      tile,
      tileDetail,
      tileDetails: state.tileDetails ?? {},
      territory,
      unlockedTechs: state.unlockedTechs,
      activeMythicSteel: state.activeMythicSteel ?? null,
      efficiencyPenalty: state.efficiencyPenalty ?? 0,
      climateModifiers: village.climateModifiers ?? {},
      idleFishingBoats: village.idleFishingBoats ?? 0,
    });

    return (
      <section className="rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <h3 className="mb-1.5 font-semibold text-sky-300">Continuous Production (Per In-Game Day)</h3>
        {streams.length === 0 ? (
          <p className="text-[11px] text-rose-300">
            Production halted (deposit depleted or no active veins &gt;= 5%).
          </p>
        ) : (
          <ul className="space-y-1 font-mono text-[11px]">
            {streams.map((s) => (
              <li
                key={s.resourceId}
                className="flex items-center justify-between rounded border border-slate-800 bg-slate-900 px-2 py-1"
              >
                <span className="text-slate-200">{RESOURCES[s.resourceId]?.name ?? s.resourceId}</span>
                <span className="text-emerald-300">
                  +{s.ratePerDay}/day
                  {s.remainingPct !== null && s.remainingPct !== undefined
                    ? ` · ${s.remainingPct}% left`
                    : s.remaining !== null
                      ? ` · ${s.remaining.toLocaleString()} left`
                      : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    );
  };

  // 3. Farmstead Attachments & Production (/day) — Seed Vault removed (Option F1)
  const renderFarmSection = () => {
    if (building.buildingId !== 'farm') return null;
    const baseTempNorm = village.worldTileTemperature ?? tile?.temperature ?? 0.5;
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
    const farmStreams = getFarmingDailyProductionStreams({
      buildings: state.buildings ?? [],
      territory,
      tileDetails: state.tileDetails ?? {},
      ambientTempC: meanAmbientTempC,
      dayTempC,
      nightTempC,
      isDaylightNow: village.calendar?.isDaylight ?? null,
      moistureOffset: village.climateModifiers?.moistureOffset ?? 0,
      cropGrowthMult: village.climateModifiers?.cropGrowthMult ?? 1,
    });
    const activePens = (state.buildings ?? []).filter(
      (b) => b.buildingId === 'animal_pen' && (!b.status || b.status === 'active'),
    );
    const activeStables = (state.buildings ?? []).filter(
      (b) => b.buildingId === 'stables' && (!b.status || b.status === 'active'),
    );
    const penOutputs = [];
    if (activePens.length > 0) {
      for (const animalId of ANIMAL_PEN_SPECIES) {
        const qty = Math.max(0, Math.floor(state.animals?.[animalId] ?? 0));
        const spec = LIVESTOCK[animalId];
        if (!spec || qty <= 0) continue;
        if (spec.dailyManure > 0) {
          penOutputs.push({
            resourceId: 'manure',
            name: RESOURCES.manure?.name ?? 'Manure',
            ratePerDay: Math.round(qty * spec.dailyManure * 100) / 100,
          });
        }
        if (spec.dailyOutputId && spec.dailyOutputQty > 0) {
          penOutputs.push({
            resourceId: spec.dailyOutputId,
            name: RESOURCES[spec.dailyOutputId]?.name ?? spec.dailyOutputId,
            ratePerDay: Math.round(qty * spec.dailyOutputQty * 100) / 100,
          });
        }
      }
    }
    const stablesOutputs = [];
    if (activeStables.length > 0) {
      for (const animalId of STABLES_SPECIES) {
        const qty = Math.max(0, Math.floor(state.animals?.[animalId] ?? 0));
        const spec = LIVESTOCK[animalId];
        if (!spec || qty <= 0) continue;
        if (spec.dailyManure > 0) {
          stablesOutputs.push({
            resourceId: 'manure',
            name: RESOURCES.manure?.name ?? 'Manure',
            ratePerDay: Math.round(qty * spec.dailyManure * 100) / 100,
          });
        }
      }
    }

    const totalsMap = new Map();
    const addTotal = (resId, name, rate) => {
      if (!rate || rate <= 0) return;
      const cur = totalsMap.get(resId) ?? { resourceId: resId, name, ratePerDay: 0 };
      cur.ratePerDay = Math.round((cur.ratePerDay + rate) * 100) / 100;
      totalsMap.set(resId, cur);
    };
    for (const s of farmStreams) addTotal(s.resourceId, s.name, s.ratePerDay);
    for (const p of penOutputs) addTotal(p.resourceId, p.name, p.ratePerDay);
    for (const st of stablesOutputs) addTotal(st.resourceId, st.name, st.ratePerDay);
    const totals = Array.from(totalsMap.values()).sort((a, b) => b.ratePerDay - a.ratePerDay);

    const attachmentRows = (state.buildings ?? []).filter(
      (b) =>
        ['crop_field', 'greenhouse', 'orchard', 'apiary', 'animal_pen', 'stables'].includes(b.buildingId) &&
        (!b.status || b.status === 'active'),
    );

    return (
      <section className="space-y-2.5 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-lime-300">Farmstead Production (/day)</h3>
          <span className="font-mono text-[11px] text-slate-300">
            Attachments: {village.farmAttachmentsUsed}/{village.farmMaxAttachments}
          </span>
        </div>

        {totals.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 font-mono text-[11px]">
            {totals.map((entry) => (
              <span
                key={entry.resourceId}
                className="inline-flex items-center gap-1.5 rounded border border-emerald-700/60 bg-emerald-950/50 px-2 py-1 text-emerald-200"
              >
                <SpriteIcon sheet="items" name={entry.resourceId} size={14} />
                <span>{entry.name}</span>
                <strong className="text-emerald-300">+{entry.ratePerDay}/d</strong>
              </span>
            ))}
          </div>
        ) : (
          <p className="text-[11px] text-slate-500">
            No active farm output yet. Plant Crop Fields, Greenhouses, Orchards, Apiaries, or house livestock in an Animal Pen / Stables.
          </p>
        )}

        {attachmentRows.length > 0 && (
          <div className="max-h-48 space-y-1.5 overflow-y-auto pr-1 font-mono text-[11px]">
            {attachmentRows.map((att) => {
              const key = `${att.x},${att.y}`;
              const bCfg = getBuildingTierConfig(att.buildingId, att.tier ?? BUILDINGS[att.buildingId]?.tier ?? 2);
              const myStreams =
                att.buildingId === 'animal_pen'
                  ? penOutputs
                  : att.buildingId === 'stables'
                    ? stablesOutputs
                    : farmStreams.filter((s) => s.buildingKey === key);
              const paused = myStreams.some((s) => s.pausedByClimate);
              const isHalfDay = myStreams.some((s) => s.activeFraction === 0.5);
              const activeRateText = myStreams
                .filter((s) => s.ratePerDay > 0)
                .map((s) => `+${s.ratePerDay} ${s.name}/d`)
                .join(' · ');

              return (
                <div
                  key={att.instanceId ?? key}
                  className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-slate-200">
                      {bCfg.name} <span className="text-slate-500">({att.x}, {att.y})</span>
                    </div>
                    <div className="truncate text-[10px] text-slate-400">
                      {activeRateText
                        ? `${activeRateText}${isHalfDay ? ' (50% day/night)' : ''}`
                        : paused
                          ? 'Paused by climate'
                          : 'Empty / idle'}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      paused
                        ? 'bg-amber-500/20 text-amber-300'
                        : activeRateText
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {paused
                      ? isHalfDay
                        ? 'Paused (50%)'
                        : 'Paused'
                      : activeRateText
                        ? isHalfDay
                          ? 'Active (50%)'
                          : 'Producing'
                        : 'Empty'}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  };

  // 4. Crop Field & Greenhouse (daily auto-production per planted seed, climate pause without death)
  const renderCropFieldSection = () => {
    const isGreenhouse = building.buildingId === 'greenhouse';
    if (building.buildingId !== 'crop_field' && !isGreenhouse) return null;
    const maxSlots = BUILDINGS[building.buildingId]?.slotsByTier?.[building.tier ?? 2] ?? 64;
    const plot = tileDetail.cropPlot ?? {
      cropId: null,
      plantedSlots: 0,
      survivingSlots: 0,
      status: 'empty',
      pausedByClimate: false,
      lastDailyYield: 0,
      nutrients: { N: 100, P: 100, K: 100 },
    };
    const activeCropId = plot.plantedSlots > 0 && plot.cropId ? plot.cropId : selectedCrop;
    const crop = CROPS[activeCropId] ?? CROPS.grain;
    const baseTempNorm = village.worldTileTemperature ?? tile?.temperature ?? 0.5;
    const tempOffsetC = village.climateModifiers?.tempOffsetC ?? 0;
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
    const isDayNow = village.calendar?.isDaylight ?? true;
    const ambientTempC = isDayNow ? dayTempC : nightTempC;
    const effectiveMoisture = tile
      ? Math.max(0, Math.min(1, (tile.moisture ?? 0.5) + (village.climateModifiers?.moistureOffset ?? 0)))
      : null;

    const rawNutrients = plot.nutrients ?? {};
    const nutrients = {
      N: rawNutrients.N ?? 100,
      P: rawNutrients.P ?? 100,
      K: rawNutrients.K ?? 100,
    };
    const tempBuffer = isGreenhouse ? (GREENHOUSE_BALANCE.tempBufferC ?? 10) : 0;
    const minSafeTemp = crop.minTempC - tempBuffer;
    const maxSafeTemp = crop.maxTempC + tempBuffer;
    const effMoistForCheck =
      effectiveMoisture === null
        ? 0.5
        : isGreenhouse
          ? Math.max(GREENHOUSE_BALANCE.minMoisture, Math.min(GREENHOUSE_BALANCE.maxMoisture, effectiveMoisture))
          : effectiveMoisture;
    const moistOk =
      effMoistForCheck >= (crop.minMoisture ?? 0) && effMoistForCheck <= (crop.maxMoisture ?? 1);
    const dayOk = moistOk && dayTempC >= minSafeTemp && dayTempC <= maxSafeTemp;
    const nightOk = moistOk && nightTempC >= minSafeTemp && nightTempC <= maxSafeTemp;
    const activeFrac = (dayOk ? 0.5 : 0) + (nightOk ? 0.5 : 0);
    const livePaused = plot.plantedSlots > 0 && !(isDayNow ? dayOk : nightOk);
    const freeSlots = Math.max(0, maxSlots - (plot.plantedSlots ?? 0));
    const availSeeds = state.inventory[crop.seedItemId] ?? 0;
    const maxPlantable = Math.min(freeSlots, availSeeds);
    const safePlantCount = Math.max(0, Math.min(maxPlantable, plantCount || maxPlantable));
    const activeNutrient = nutrients[crop.nutrientType] ?? 100;
    const isDepleted = activeNutrient <= 0;
    const levelMult =
      1 + Math.max(0, (building.level ?? 1) - 1) * FARMING_BALANCE.cropYieldLevelStep;
    const estDaily =
      activeFrac <= 0
        ? 0
        : Math.max(
            0,
            Math.round(
              (plot.plantedSlots ?? 0) *
                (crop.dailyYieldPerPlant ?? 1) *
                levelMult *
                (isDepleted ? 0.25 : 1) *
                activeFrac *
                10,
            ) / 10,
          );

    return (
      <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className={`font-semibold ${isGreenhouse ? 'text-emerald-300' : 'text-lime-300'}`}>
            {isGreenhouse ? 'Greenhouse' : 'Crop Field'} ({plot.plantedSlots ?? 0}/{maxSlots} Slots)
            {isGreenhouse && (
              <span className="ml-1.5 rounded border border-emerald-600/60 bg-emerald-950/60 px-1.5 py-0.5 font-mono text-[10px] text-emerald-200">
                ±{tempBuffer}°C Buffer
              </span>
            )}
          </h3>
          <span className="font-mono text-[11px] uppercase text-amber-300">
            {livePaused
              ? activeFrac === 0.5
                ? `PAUSED (${isDayNow ? 'DAY' : 'NIGHT'} · 50% RATE)`
                : 'PAUSED (CLIMATE)'
              : plot.plantedSlots > 0
                ? activeFrac === 0.5
                  ? 'PRODUCING (50% DAY/NIGHT)'
                  : 'PRODUCING'
                : 'EMPTY'}
            {effectiveMoisture !== null ? ` · Moist ${Math.round(effectiveMoisture * 100)}%` : ''}
            {` · Now ${ambientTempC}°C (${dayTempC}°/${nightTempC}°)`}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
          {[
            { key: 'N', title: 'Nitrogen (N)' },
            { key: 'P', title: 'Phosphorus (P)' },
            { key: 'K', title: 'Potassium (K)' },
          ].map(({ key, title }) => (
            <div key={key} className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-center">
              {title}:{' '}
              <strong className={nutrients[key] > 0 ? 'text-emerald-300' : 'text-rose-400'}>
                {Math.round(nutrients[key])}%
              </strong>
            </div>
          ))}
        </div>

        {plot.plantedSlots > 0 && crop && (
          <div className="rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5 font-mono text-[11px]">
            <div>
              {crop.name} ({plot.plantedSlots}/{maxSlots} planted) · Safe: {crop.minTempC - tempBuffer}..
              {crop.maxTempC + tempBuffer}°C · Moist {Math.round((crop.minMoisture ?? 0) * 100)}..
              {Math.round((crop.maxMoisture ?? 1) * 100)}%
            </div>
            <div className="text-slate-300">
              Auto-Output:{' '}
              <strong className={estDaily > 0 ? 'text-emerald-300' : 'text-amber-300'}>
                +{estDaily}/day
              </strong>{' '}
              (deposited continuously)
              {isDepleted && (
                <span className="ml-1 text-rose-400">· 0% Nutrient (25% output — Fertilize!)</span>
              )}
              {livePaused && (
                <span className="ml-1 text-amber-300">
                  {activeFrac === 0.5 && moistOk
                    ? `· Paused at ${isDayNow ? 'Day' : 'Night'} (${ambientTempC}°C) · Resumes at ${isDayNow ? `Night (${nightTempC}°C)` : `Day (${dayTempC}°C)`}`
                    : '· Paused outside temp/moisture (no death)'}
                </span>
              )}
            </div>
          </div>
        )}

        <div className="space-y-2">
          {freeSlots > 0 && (
            <div className="space-y-1.5 rounded border border-slate-800 bg-slate-900/70 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {plot.plantedSlots === 0 ? (
                  <select
                    value={selectedCrop}
                    onChange={(e) => setSelectedCrop(e.target.value)}
                    className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-100"
                  >
                    {Object.values(CROPS).map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.nutrientType}, {c.minTempC - tempBuffer}..{c.maxTempC + tempBuffer}°C, Moist{' '}
                        {Math.round((c.minMoisture ?? 0) * 100)}–{Math.round((c.maxMoisture ?? 1) * 100)}%)
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-[11px] text-slate-300">
                    Add more {crop.name} ({availSeeds} seeds avail, {freeSlots} free slots)
                  </span>
                )}
                <button
                  type="button"
                  disabled={isAbandoned || maxPlantable <= 0 || safePlantCount <= 0}
                  onClick={() =>
                    village.plantCropPlotAction({
                      x: building.x,
                      y: building.y,
                      cropId: activeCropId,
                      count: safePlantCount,
                    })
                  }
                  className="rounded bg-lime-600 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-lime-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                >
                  Plant {safePlantCount} ({availSeeds} avail)
                </button>
              </div>
              {maxPlantable > 0 && (
                <QuantitySelector
                  label="Seeds to plant"
                  value={safePlantCount}
                  min={1}
                  max={maxPlantable}
                  onChange={setPlantCount}
                  compact
                />
              )}
            </div>
          )}

          {plot.plantedSlots > 0 && village.clearCropPlotAction && (
            !confirmClearCrop ? (
              <button
                type="button"
                disabled={isAbandoned}
                onClick={() => setConfirmClearCrop(true)}
                className="rounded border border-amber-600/70 bg-amber-950/60 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-900/70 disabled:opacity-40"
              >
                Harvest {isGreenhouse ? 'Greenhouse' : 'Field'} (+{plot.plantedSlots}{' '}
                {RESOURCES[crop.harvestItemId]?.name ?? crop.harvestItemId})
              </button>
            ) : (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={isAbandoned}
                  onClick={() => {
                    village.clearCropPlotAction({ x: building.x, y: building.y });
                    setConfirmClearCrop(false);
                  }}
                  className="rounded bg-amber-500 px-2 py-1 font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Confirm Harvest
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearCrop(false)}
                  className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            )
          )}

          {Object.entries(FERTILIZER_TO_NUTRIENT).map(([itemId, nKey]) => (
            <button
              key={itemId}
              type="button"
              disabled={isAbandoned || (state.inventory[itemId] ?? 0) < 1}
              onClick={() =>
                village.fertilizeCropPlotAction({ x: building.x, y: building.y, itemId })
              }
              className="rounded border border-emerald-700 bg-emerald-950/60 px-2 py-1 text-[11px] text-emerald-200 hover:bg-emerald-900/70 disabled:cursor-not-allowed disabled:opacity-40"
            >
              +{nKey} {RESOURCES[itemId]?.name ?? itemId} ({state.inventory[itemId] ?? 0})
            </button>
          ))}
        </div>
      </section>
    );
  };

  // 5. Orchard (9..36 tree slots, 5 climate species)
  const renderOrchardSection = () => {
    if (building.buildingId !== 'orchard') return null;
    const maxSlots = BUILDINGS.orchard.slotsByTier?.[building.tier ?? 2] ?? 9;
    const plot = tileDetail.orchardPlot ?? {
      treeId: null,
      plantedSlots: 0,
      survivingSlots: 0,
      pausedByClimate: false,
    };
    const plantedCount = plot.plantedSlots ?? plot.survivingSlots ?? 0;
    const effectiveTreeId = plantedCount > 0 && plot.treeId ? plot.treeId : selectedTree;
    const tree = ORCHARD_TREES[effectiveTreeId] ?? ORCHARD_TREES.apple_tree;
    const saplingsAvail = state.inventory[tree.saplingItemId] ?? 0;
    const freeSlots = Math.max(0, maxSlots - plantedCount);
    const maxPlantable = Math.min(freeSlots, saplingsAvail);
    const safeTreeCount = Math.max(0, Math.min(maxPlantable, treePlantCount || maxPlantable));
    const baseTempNorm = village.worldTileTemperature ?? tile?.temperature ?? 0.5;
    const tempOffsetC = village.climateModifiers?.tempOffsetC ?? 0;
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
    const isDayNow = village.calendar?.isDaylight ?? true;
    const liveTempC = isDayNow ? dayTempC : nightTempC;
    const effectiveMoisture = tile
      ? Math.max(0, Math.min(1, (tile.moisture ?? 0.5) + (village.climateModifiers?.moistureOffset ?? 0)))
      : 0.5;
    const moistOk =
      effectiveMoisture >= (tree.minMoisture ?? 0) && effectiveMoisture <= (tree.maxMoisture ?? 1);
    const dayOk = moistOk && dayTempC >= tree.minTempC && dayTempC <= tree.maxTempC;
    const nightOk = moistOk && nightTempC >= tree.minTempC && nightTempC <= tree.maxTempC;
    const activeFrac = (dayOk ? 0.5 : 0) + (nightOk ? 0.5 : 0);
    const livePaused = plantedCount > 0 && !(isDayNow ? dayOk : nightOk);
    const levelMult =
      1 + Math.max(0, (building.level ?? 1) - 1) * FARMING_BALANCE.orchardYieldLevelStep;
    const estDaily =
      activeFrac <= 0
        ? 0
        : Math.max(
            0,
            Math.round(plantedCount * (tree.dailyYieldPerTree ?? 1) * levelMult * activeFrac * 10) /
              10,
          );

    return (
      <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-emerald-300">
            Orchard ({plantedCount}/{maxSlots} Tree Slots)
          </h3>
          <span className="font-mono text-[11px] uppercase text-amber-300">
            {livePaused
              ? activeFrac === 0.5
                ? `PAUSED (${isDayNow ? 'DAY' : 'NIGHT'} · 50% RATE)`
                : 'PAUSED (CLIMATE)'
              : plantedCount > 0
                ? activeFrac === 0.5
                  ? 'PRODUCING (50% DAY/NIGHT)'
                  : 'PRODUCING'
                : 'EMPTY'}
            {` · Now ${liveTempC}°C (${dayTempC}°/${nightTempC}°)`}
          </span>
        </div>
        <div className="font-mono text-[11px] text-slate-300">
          {tree.name}: {plantedCount}/{maxSlots} trees (Safe {tree.minTempC}..{tree.maxTempC}°C) ·{' '}
          Auto-Output:{' '}
          <strong className={estDaily > 0 ? 'text-emerald-300' : 'text-amber-300'}>
            +{estDaily} {RESOURCES[tree.outputItemId]?.name ?? 'Fruit'}/day
          </strong>
          {livePaused && (
            <span className="ml-1 text-amber-300">
              {activeFrac === 0.5 && moistOk
                ? `· Paused at ${isDayNow ? 'Day' : 'Night'} (${liveTempC}°C) · Resumes at ${isDayNow ? `Night (${nightTempC}°C)` : `Day (${dayTempC}°C)`}`
                : '· Paused by temperature (no death)'}
            </span>
          )}
        </div>
        <div className="space-y-2">
          {freeSlots > 0 && (
            <div className="space-y-1.5 rounded border border-slate-800 bg-slate-900/70 p-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {plantedCount === 0 && (
                  <select
                    value={selectedTree}
                    onChange={(e) => setSelectedTree(e.target.value)}
                    className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-100"
                  >
                    {Object.values(ORCHARD_TREES).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.minTempC}..{t.maxTempC}°C)
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  disabled={isAbandoned || maxPlantable <= 0 || safeTreeCount <= 0}
                  onClick={() =>
                    village.plantOrchardAction({
                      x: building.x,
                      y: building.y,
                      treeId: effectiveTreeId,
                      count: safeTreeCount,
                    })
                  }
                  className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                >
                  Plant {safeTreeCount} {RESOURCES[tree.saplingItemId]?.name ?? 'Saplings'} ({saplingsAvail} avail)
                </button>
              </div>
              {maxPlantable > 0 && (
                <QuantitySelector
                  label="Saplings to plant"
                  value={safeTreeCount}
                  min={1}
                  max={maxPlantable}
                  onChange={setTreePlantCount}
                  compact
                />
              )}
            </div>
          )}
          {plantedCount > 0 && village.clearOrchardPlotAction && (
            !confirmClearOrchard ? (
              <button
                type="button"
                disabled={isAbandoned}
                onClick={() => setConfirmClearOrchard(true)}
                className="rounded border border-amber-600/70 bg-amber-950/60 px-2.5 py-1 font-semibold text-amber-200 hover:bg-amber-900/70 disabled:opacity-40"
              >
                Harvest Orchard (+{plantedCount} {RESOURCES[tree.outputItemId]?.name ?? 'Fruit'})
              </button>
            ) : (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={isAbandoned}
                  onClick={() => {
                    village.clearOrchardPlotAction({ x: building.x, y: building.y });
                    setConfirmClearOrchard(false);
                  }}
                  className="rounded bg-amber-500 px-2 py-1 font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Confirm Harvest
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClearOrchard(false)}
                  className="rounded border border-slate-700 px-2 py-1 text-slate-300 hover:bg-slate-800"
                >
                  Cancel
                </button>
              </div>
            )
          )}
        </div>
      </section>
    );
  };

  // 6. Animal Pen overview (Farm Livestock: Goat, Sheep, Chicken)
  const renderAnimalPenSection = () => {
    if (building.buildingId !== 'animal_pen') return null;
    const cap = calculateTierLevelValue(
      def.penCapacityTierBases,
      building.tier ?? def.tier,
      building.level ?? 1,
      def.maxLevel,
    );
    const animals = state.animals ?? {};
    const penUsed =
      village.animalHousing?.penUsed ??
      ANIMAL_PEN_SPECIES.reduce((s, id) => s + (animals[id] ?? 0), 0);

    return (
      <section className="space-y-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-amber-200">Animal Pen Livestock</h3>
          <span className="font-mono text-[11px] text-slate-300">
            Pen: {penUsed}/{village.animalPenCapacity ?? cap} (+{cap} here)
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
          {ANIMAL_PEN_SPECIES.map((specId) => {
            const spec = LIVESTOCK[specId];
            if (!spec) return null;
            const count = animals[spec.id] ?? 0;
            const slaughterText = Object.entries(spec.slaughterYield ?? {})
              .map(([id, q]) => `+${q} ${RESOURCES[id]?.name ?? id}`)
              .join(', ');
            return (
              <div key={spec.id} className="rounded border border-slate-800 bg-slate-900 px-2 py-1.5">
                <div className="flex items-center justify-between gap-2 text-slate-100">
                  <span className="inline-flex items-center gap-1.5">
                    <SpriteIcon sheet="items" name={spec.id} size={16} />
                    <span>
                      {spec.name}: <strong>{count}</strong>
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Kill 1 ${spec.name}`}
                    disabled={isAbandoned || count < 1}
                    onClick={() => village.slaughterAnimal({ animalId: spec.id, count: 1 })}
                    className="rounded border border-rose-700/70 bg-rose-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-900/70 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Kill -1
                  </button>
                </div>
                <div className="text-[10px] text-slate-400">
                  Daily: +1 Manure{spec.dailyOutputId ? `, +1 ${RESOURCES[spec.dailyOutputId]?.name}` : ''}
                </div>
                <div className="text-[10px] text-slate-500">Slaughter: {slaughterText}</div>
              </div>
            );
          })}
        </div>
        <p className="text-[10px] text-slate-500">
          Horses &amp; Donkeys are housed in Stables. Stables also hosts the all-species Breeding Nursery.
        </p>
      </section>
    );
  };

  // 6b. Stables (Mount Housing: Horse/Donkey + All-Species Breeding Nursery)
  const renderStablesSection = () => {
    if (building.buildingId !== 'stables') return null;
    const cap = calculateTierLevelValue(
      def.penCapacityTierBases,
      building.tier ?? def.tier,
      building.level ?? 1,
      def.maxLevel,
    );
    const animals = state.animals ?? {};
    const breedingJobs = state.breedingJobs ?? [];
    const totalSlots = village.stablesBreedingSlots ?? getTotalStablesBreedingSlots(state.buildings);
    const stablesUsed =
      village.animalHousing?.stablesUsed ??
      STABLES_SPECIES.reduce((s, id) => s + (animals[id] ?? 0), 0);
    const stablesDailyManure = STABLES_SPECIES.reduce((sum, specId) => {
      const qty = Math.max(0, Math.floor(animals[specId] ?? 0));
      const spec = LIVESTOCK[specId];
      return sum + qty * (spec?.dailyManure ?? 0);
    }, 0);

    return (
      <section className="space-y-3 rounded-lg border border-amber-800/60 bg-slate-950/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-amber-300">Stables &amp; Breeding Nursery</h3>
          <span className="font-mono text-[11px] text-slate-300">
            Mounts: {stablesUsed}/{village.stablesCapacity ?? cap} · Breeding: {breedingJobs.length}/{totalSlots}
          </span>
        </div>
        <div className="font-mono text-[10px] text-amber-200/90">
          Total Manure: +{stablesDailyManure}/d (counted in Farmstead)
        </div>

        <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
          {STABLES_SPECIES.map((specId) => {
            const spec = LIVESTOCK[specId];
            if (!spec) return null;
            const count = animals[spec.id] ?? 0;
            return (
              <div key={spec.id} className="rounded border border-slate-800 bg-slate-900 px-2 py-1.5">
                <div className="flex items-center justify-between gap-2 text-slate-100">
                  <span className="inline-flex items-center gap-1.5">
                    <SpriteIcon sheet="items" name={spec.id} size={16} />
                    <span>
                      {spec.name}: <strong>{count}</strong>
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Kill 1 ${spec.name}`}
                    disabled={isAbandoned || count < 1}
                    onClick={() => village.slaughterAnimal({ animalId: spec.id, count: 1 })}
                    className="rounded border border-rose-700/70 bg-rose-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-900/70 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Kill -1
                  </button>
                </div>
                <div className="text-[10px] text-slate-400">Daily: +{spec.dailyManure} Manure</div>
              </div>
            );
          })}
        </div>

        <div className="space-y-1.5 border-t border-slate-800 pt-2">
          <div className="text-[11px] font-semibold text-amber-200">
            All-Species Breeding (+1 slot/Tier: 1–4, -10% timers/Lv)
          </div>
          <div className="grid grid-cols-2 gap-1.5 text-[10px] sm:grid-cols-3">
            {Object.values(LIVESTOCK).map((spec) => {
              const check = canStartStablesBreeding({
                species: spec.id,
                animals,
                buildings: state.buildings,
                breedingJobs,
              });
              const timers = BREEDING_BALANCE.speciesTimers[spec.id];
              return (
                <button
                  key={spec.id}
                  type="button"
                  disabled={isAbandoned || !check.allowed}
                  title={check.reason ?? `Gestation ${timers?.gestationDays ?? '?'}d + Growth ${timers?.growthDays ?? '?'}d`}
                  onClick={() => village.startStablesBreeding?.({ speciesId: spec.id })}
                  className={`rounded border px-2 py-1.5 text-left transition ${
                    !isAbandoned && check.allowed
                      ? 'border-emerald-600/60 bg-emerald-950/50 text-emerald-100 hover:bg-emerald-900/60'
                      : 'cursor-not-allowed border-slate-800 bg-slate-900/70 text-slate-500'
                  }`}
                >
                  <div className="font-semibold">Breed {spec.name}</div>
                  <div className="text-[9px] text-slate-400">
                    {timers ? `${timers.gestationDays}d + ${timers.growthDays}d` : ''}
                  </div>
                </button>
              );
            })}
          </div>

          {breedingJobs.length > 0 && (
            <div className="space-y-1 pt-1 font-mono text-[10px]">
              {breedingJobs.map((job) => (
                <div
                  key={job.id}
                  className="flex items-center justify-between rounded border border-slate-800 bg-slate-900 px-2 py-1 text-slate-200"
                >
                  <span>{LIVESTOCK[job.species]?.name ?? job.species}</span>
                  <span>
                    {job.phase === 'gestation'
                      ? `Gestation ${job.gestationProgressDays}/${job.gestationDaysRequired}d`
                      : job.phase === 'growth'
                        ? `Growing ${job.growthProgressDays}/${job.growthDaysRequired}d${job.pausedByHunger ? ' (Paused: Hunger)' : ''}`
                        : 'Ready (Needs Housing Space)'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  };

  // 6c. Apiary (Queen Bee hives + Cold Pause < 5°C)
  const renderApiarySection = () => {
    if (building.buildingId !== 'apiary') return null;
    const maxHives = BUILDINGS.apiary.beehivesByTier?.[building.tier ?? 2] ?? 1;
    const activeHives = Math.min(maxHives, Math.max(0, Math.floor(tileDetail.apiaryHives ?? 0)));
    const queenAvail = state.inventory?.queen_bee ?? 0;
    const levelBonus = 1 + Math.max(0, (building.level ?? 1) - 1) * FARMING_BALANCE.apiaryYieldLevelStep;
    const dailyHoney = Math.round(activeHives * levelBonus * 100) / 100;
    const baseTempC = getAmbientTemperatureCelsius(tile?.temperature ?? 0.5, village.calendar);
    const effTempC = baseTempC + (village.climateModifiers?.tempOffsetC ?? 0);
    const coldPaused = effTempC < FARMING_BALANCE.apiaryMinTempC;

    return (
      <section className="space-y-2 rounded-lg border border-yellow-700/50 bg-slate-950/70 p-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-yellow-300">
            Apiary Hives ({activeHives}/{maxHives})
          </h3>
          <span className="font-mono text-[11px] text-slate-300">
            {coldPaused
              ? `PAUSED (${effTempC.toFixed(1)}°C < ${FARMING_BALANCE.apiaryMinTempC}°C)`
              : `+${dailyHoney} Honeycomb/day`}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-400">
            Queen Bees in Stock: <strong className="text-yellow-200">{queenAvail}</strong> (Caught by Forest Hunters)
          </span>
          <button
            type="button"
            disabled={isAbandoned || activeHives >= maxHives || (!state.testMode && queenAvail < 1)}
            onClick={() => village.populateApiaryHive?.({ x: building.x, y: building.y })}
            className="rounded bg-yellow-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-yellow-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            Populate Hive (1 Queen Bee)
          </button>
        </div>
      </section>
    );
  };

  // 7. Market (Offline: Regional Caravan Trade only; Sandbox: sizeClass Local Barter + Regional Trade)
  const renderMarketSection = () => {
    if (building.buildingId !== 'market') return null;
    const activeTab = isSandbox ? marketTab : 'regional';
    const availGive = state.inventory[tradeGiveId] ?? 0;
    const barterPreview = calculateLocalBarterExchange({
      giveId: tradeGiveId,
      giveQty: Math.min(availGive, tradeQty),
      receiveId: tradeReceiveId,
    });
    const validTrade =
      isSandbox &&
      !isAbandoned &&
      tradeGiveId !== tradeReceiveId &&
      barterPreview.receiveQty > 0 &&
      availGive >= barterPreview.usedGiveQty;

    const regionalEnabled = Boolean(village.createMarketOffer);
    const activeSpeed = village.effectiveSpeedFactor ?? state.speedFactor ?? 6;
    const offers = (village.marketOffers ?? []).filter((o) => o.status !== 'completed');
    const isOwnOffer = (offer) =>
      `${offer.sellerCoords?.x},${offer.sellerCoords?.y}` === state.spawnKey &&
      (!offer.sellerUsername || !village.username || offer.sellerUsername === village.username);
    const myOffers = offers.filter(isOwnOffer);
    const worldOffers = offers.filter((o) => !isOwnOffer(o));

    const offerUnitBulk = RESOURCES[offerResId]?.sizeClass ?? 2;
    const caravansNeeded = Math.max(
      1,
      Math.ceil((Math.max(1, offerResQty) * offerUnitBulk) / (UNITS.caravan?.carryCapacity ?? 150)),
    );
    const freeCaravans = freeUnits?.caravan ?? 0;
    const ownedOfferQty = getOwnedAssetQty(offerResId);
    const postOfferAnimals = isLiveAnimalResourceId(offerResId)
      ? {
          ...(state.animals ?? {}),
          [offerResId]: Math.max(0, (state.animals?.[offerResId] ?? 0) - offerResQty),
        }
      : (state.animals ?? {});
    const needsSellerAnimalSpace = isLiveAnimalResourceId(requestResId);
    const hasSellerAnimalSpace =
      !needsSellerAnimalSpace ||
      getAnimalHousingRemainingForSpecies(requestResId, postOfferAnimals, state.buildings) >=
        requestResQty;
    const validOffer =
      regionalEnabled &&
      !isAbandoned &&
      offerResId !== requestResId &&
      offerResQty > 0 &&
      requestResQty > 0 &&
      ownedOfferQty >= offerResQty &&
      hasSellerAnimalSpace &&
      freeCaravans >= caravansNeeded;

    const [myX, myY] = (state.spawnKey ?? '0,0').split(',').map(Number);
    const renderOfferCard = (offer, isOwn) => {
      const postPayAnimals = isLiveAnimalResourceId(offer.requestId)
        ? {
            ...(state.animals ?? {}),
            [offer.requestId]: Math.max(
              0,
              (state.animals?.[offer.requestId] ?? 0) - offer.requestQty,
            ),
          }
        : (state.animals ?? {});
      const hasBuyerAnimalSpace =
        !isLiveAnimalResourceId(offer.offerId) ||
        getAnimalHousingRemainingForSpecies(
          offer.offerId,
          postPayAnimals,
          state.buildings,
        ) >= offer.offerQty;
      const canAccept =
        !isOwn &&
        offer.status === 'open' &&
        !isAbandoned &&
        getOwnedAssetQty(offer.requestId) >= offer.requestQty &&
        hasBuyerAnimalSpace;
      const offerName = RESOURCES[offer.offerId]?.name ?? offer.offerId;
      const reqName = RESOURCES[offer.requestId]?.name ?? offer.requestId;
      const distPlan = calculateMarketTradePlan({
        from: offer.sellerCoords,
        to: { x: myX || 0, y: myY || 0 },
        offerId: offer.offerId,
        offerQty: offer.offerQty,
        nowMs: state.virtualTimeMs,
        efficiencyPenalty: state.efficiencyPenalty ?? 0,
        travelSpeedMult: village.climateModifiers?.travelSpeedMult ?? 1,
      });
      const phaseLabel =
        offer.status === 'open'
          ? isOwn
            ? `Open Escrow (${offer.caravansNeeded ?? 1} Caravan locked)`
            : `Open · ${distPlan.distanceTiles.toFixed(1)} tiles · 1-way ${formatRealDurationHMS(distPlan.oneWayTravelMs, activeSpeed)} · RT ${formatRealDurationHMS(distPlan.returnsAtMs - state.virtualTimeMs, activeSpeed)}`
          : offer.buyerDelivered
            ? `Caravan returning to (${offer.sellerCoords.x},${offer.sellerCoords.y}): ${formatRealDurationHMS(offer.returnsAtMs - state.virtualTimeMs, activeSpeed)}`
            : `Caravan en route to (${offer.buyerCoords?.x},${offer.buyerCoords?.y}): ${formatRealDurationHMS(offer.arrivesAtMs - state.virtualTimeMs, activeSpeed)}`;

      return (
        <div
          key={offer.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900 px-2.5 py-2"
        >
          <div className="min-w-0 flex-1">
            <div className="font-medium text-slate-100">
              <span className="font-mono text-[10px] text-emerald-300">
                @{offer.sellerUsername ?? 'User'}
              </span>{' '}
              ({offer.sellerCoords.x},{offer.sellerCoords.y}): {offer.offerQty} {offerName} →{' '}
              {offer.requestQty} {reqName}
            </div>
            <div className="font-mono text-[10px] text-amber-300">{phaseLabel}</div>
          </div>
          {offer.status === 'open' && isOwn && (
            <button
              type="button"
              onClick={() => village.cancelMarketOffer(offer.id)}
              className="rounded border border-rose-700/70 bg-rose-950/60 px-2 py-1 text-rose-200 hover:bg-rose-900/70"
            >
              Cancel
            </button>
          )}
          {offer.status === 'open' && !isOwn && (
            <div className="flex flex-col items-end gap-0.5">
              <button
                type="button"
                disabled={!canAccept}
                onClick={() => village.acceptMarketOffer(offer.id)}
                className="rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
              >
                Accept Offer
              </button>
              {!hasBuyerAnimalSpace && (
                <span className="text-[10px] text-rose-400">Needs Pen/Stables space</span>
              )}
            </div>
          )}
        </div>
      );
    };

    return (
      <section className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-violet-300">
            Market Exchange · Transports:{' '}
            {village.activeTransportCount ?? getActiveTransportUnitCount(state.units, state.tasks)}/
            {village.marketTransportCap ?? calculateMarketTransportCap(state.buildings)}
          </h3>
          {isSandbox && (
            <div className="inline-flex rounded border border-slate-700 bg-slate-900 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setMarketTab('local')}
                className={`rounded px-2 py-0.5 font-medium ${
                  activeTab === 'local'
                    ? 'bg-violet-500 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Local Barter (Sandbox)
              </button>
              <button
                type="button"
                onClick={() => setMarketTab('regional')}
                className={`rounded px-2 py-0.5 font-medium ${
                  activeTab === 'regional'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Regional Caravan Trade
              </button>
            </div>
          )}
        </div>

        {activeTab === 'local' && isSandbox ? (
          <div className="space-y-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={tradeGiveId}
                onChange={(e) => setTradeGiveId(e.target.value)}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
              >
                {localBarterIds.map((id) => (
                  <option key={id} value={id}>
                    Give {RESOURCES[id].name} (S{RESOURCES[id].sizeClass ?? 1}, {state.inventory[id] ?? 0})
                  </option>
                ))}
              </select>
              <span className="text-slate-400">→</span>
              <select
                value={tradeReceiveId}
                onChange={(e) => setTradeReceiveId(e.target.value)}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-100"
              >
                {localBarterIds.map((id) => (
                  <option key={id} value={id}>
                    Get {RESOURCES[id].name} (S{RESOURCES[id].sizeClass ?? 1})
                  </option>
                ))}
              </select>
              <span className="font-mono text-[10px] text-amber-300">
                Ratio {barterPreview.giveSize}:{barterPreview.receiveSize} → Give{' '}
                {barterPreview.usedGiveQty} get {barterPreview.receiveQty}
              </span>
            </div>
            <QuantitySelector
              label="Local barter quantity"
              value={Math.min(Math.max(1, availGive), tradeQty)}
              min={1}
              max={Math.max(1, availGive)}
              disabled={availGive <= 0}
              onChange={setTradeQty}
              compact
            />
            <button
              type="button"
              disabled={!validTrade}
              onClick={() =>
                village.tradeMarketResources({
                  giveId: tradeGiveId,
                  giveQty: Math.min(availGive, tradeQty),
                  receiveId: tradeReceiveId,
                })
              }
              className="rounded bg-violet-500 px-2.5 py-1 font-semibold text-white hover:bg-violet-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
            >
              Barter ({barterPreview.usedGiveQty} → {barterPreview.receiveQty})
            </button>
          </div>
        ) : !regionalEnabled ? (
          <p className="text-[11px] text-slate-400">
            Regional Caravan Trade requires an active market board.
          </p>
        ) : (
          <div className="space-y-3 text-[11px]">
            <div className="space-y-2 rounded border border-slate-800 bg-slate-900/90 p-2.5">
              <div className="flex items-center justify-between text-amber-200">
                <span className="font-semibold">Create Offer</span>
                <span className="font-mono text-slate-300">
                  Free Caravans: {freeCaravans} (Needs {caravansNeeded})
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label="Offer resource"
                  value={offerResId}
                  onChange={(e) => setOfferResId(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                >
                  {regionalTradeableIds.map((id) => (
                    <option key={id} value={id}>
                      Offer {RESOURCES[id].name} ({getOwnedAssetQty(id)})
                    </option>
                  ))}
                </select>
                <span className="text-slate-400">for</span>
                <input
                  type="number"
                  min={1}
                  aria-label="Request quantity"
                  value={requestResQty}
                  onChange={(e) => setRequestResQty(Math.max(1, Number(e.target.value) || 1))}
                  className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 text-slate-100"
                />
                <select
                  aria-label="Request resource"
                  value={requestResId}
                  onChange={(e) => setRequestResId(e.target.value)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                >
                  {regionalTradeableIds.map((id) => (
                    <option key={id} value={id}>
                      Want {RESOURCES[id].name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!validOffer}
                  onClick={() =>
                    village.createMarketOffer({
                      offerId: offerResId,
                      offerQty: offerResQty,
                      requestId: requestResId,
                      requestQty: requestResQty,
                    })
                  }
                  className="rounded bg-amber-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                >
                  Create Offer
                </button>
              </div>
              <QuantitySelector
                label="Offer quantity"
                value={Math.min(Math.max(1, ownedOfferQty), offerResQty)}
                min={1}
                max={Math.max(1, ownedOfferQty)}
                disabled={ownedOfferQty <= 0}
                onChange={setOfferResQty}
                compact
              />
              {!hasSellerAnimalSpace && (
                <p className="text-[10px] text-rose-400">
                  Needs free Pen/Stables housing slots to receive {requestResQty}{' '}
                  {RESOURCES[requestResId]?.name ?? requestResId}.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="font-semibold text-amber-300">
                My Active Offers &amp; Caravans ({myOffers.length})
              </div>
              {myOffers.length === 0 ? (
                <p className="text-slate-500">You have no active trade offers.</p>
              ) : (
                myOffers.map((offer) => renderOfferCard(offer, true))
              )}
            </div>

            <div className="space-y-1.5">
              <div className="font-semibold text-sky-300">
                World Offers ({worldOffers.length})
              </div>
              {worldOffers.length === 0 ? (
                <p className="text-slate-500">No offers from other villages yet.</p>
              ) : (
                worldOffers.map((offer) => renderOfferCard(offer, false))
              )}
            </div>
          </div>
        )}
      </section>
    );
  };

  // 8. Windmill & Watermill Automated Recipe Slots (1 parallel slot per level)
  const renderMillAutomationSection = () => {
    if (building.buildingId !== 'windmill' && building.buildingId !== 'watermill') return null;
    const slotCount = getMillSlotCount(building);
    const millEff = getMillEfficiencyMultiplier(building, tile, village.climateModifiers);
    const effPct = Math.round(millEff * 100);
    const unlockedSet = new Set(state.unlockedTechs ?? []);
    const availableByOutput = new Map();
    for (const r of Object.values(RECIPES)) {
      if (!MILL_ALLOWED_RECIPE_BUILDINGS.includes(r.buildingId)) continue;
      if (r.requiredTech && !unlockedSet.has(r.requiredTech)) continue;
      const outId = r.primaryOutputId ?? Object.keys(r.outputs ?? {})[0];
      const existing = availableByOutput.get(outId);
      const isFlexible = Array.isArray(r.inputSlots) && r.inputSlots.length > 0;
      if (!existing || (isFlexible && !(Array.isArray(existing.inputSlots) && existing.inputSlots.length > 0))) {
        availableByOutput.set(outId, r);
      }
    }
    const availableRecipes = Array.from(availableByOutput.values());
    const assigned = Array.isArray(building.autoRecipes) ? building.autoRecipes : [];

    return (
      <section className="space-y-2 rounded-lg border border-cyan-800/60 bg-slate-950/70 p-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-cyan-300">
            Automated Mill Slots ({slotCount}/{def.maxLevel} Parallel)
          </h3>
          <span className="font-mono text-[11px] text-emerald-300">
            Speed: {effPct}% {building.buildingId === 'windmill' ? '(Elevation Bonus)' : '(Stable River Flow)'}
          </span>
        </div>
        <div className="space-y-1.5 text-[11px]">
          {Array.from({ length: slotCount }, (_, slotIdx) => {
            const currentId = assigned[slotIdx] ?? '';
            const activeRecipe = currentId ? RECIPES[currentId] : null;
            const rate = activeRecipe
              ? getMillSlotDailyRate({
                  building,
                  tile,
                  recipe: activeRecipe,
                  climateModifiers: village.climateModifiers,
                  efficiencyPenalty: state.efficiencyPenalty ?? 0,
                  isCapital: Boolean(state.isCapital),
                })
              : null;
            const batchesPerDay = rate ? Math.round(rate.batchesPerDay * 10) / 10 : 0;
            const primaryOutId =
              activeRecipe?.primaryOutputId ?? Object.keys(activeRecipe?.outputs ?? {})[0];
            const primaryOutQty =
              rate && primaryOutId ? Math.round((rate.outputsPerDay[primaryOutId] ?? 0) * 10) / 10 : 0;
            const primaryOutName = primaryOutId ? (RESOURCES[primaryOutId]?.name ?? primaryOutId) : '';
            const canCurrentlyRun = activeRecipe
              ? resolveRecipeInputs({
                  recipe: activeRecipe,
                  inventory: state.inventory ?? {},
                  water: state.water ?? 0,
                  quantity: 1,
                }).canCraft
              : false;
            return (
              <div
                key={slotIdx}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900 px-2.5 py-1.5"
              >
                <span className="font-mono text-slate-300">Slot {slotIdx + 1}:</span>
                <select
                  aria-label={`Auto recipe slot ${slotIdx + 1}`}
                  disabled={isAbandoned}
                  value={currentId}
                  onChange={(e) =>
                    village.setMillAutoRecipe?.({
                      buildingInstanceId: building.instanceId,
                      slotIndex: slotIdx,
                      recipeId: e.target.value || null,
                    })
                  }
                  className="min-w-[180px] flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                >
                  <option value="">— Idle (Select Recipe) —</option>
                  {availableRecipes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                {activeRecipe && (
                  <span className="font-mono text-[10px] text-amber-300">
                    ~{batchesPerDay}×/d
                    {primaryOutName ? ` (+${primaryOutQty}/d ${primaryOutName})` : ''}
                  </span>
                )}
                {activeRecipe && !canCurrentlyRun && (
                  <span className="font-mono text-[10px] text-rose-400">Needs inputs</span>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  return (
    <>
      {renderWallSection()}
      {building.buildingId === 'cistern' && (() => {
        const barrels = state.inventory?.water_barrel ?? 0;
        const wCap = village.waterCapacity ?? 0;
        const hasWaterSpace = (state.water ?? 0) < wCap;
        return (
          <section className="space-y-2 rounded-lg border border-sky-800/60 bg-slate-950/70 p-3">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 font-semibold text-sky-300">
                <SpriteIcon sheet="items" name="water_barrel" size={16} />
                <span>Cistern Reserve &amp; Water Barrels</span>
              </h3>
              <span className="font-mono text-[11px] text-slate-300">
                {state.water ?? 0}/{wCap} Water Jars · Barrels: {barrels}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <button
                type="button"
                disabled={isAbandoned || barrels < 1 || !hasWaterSpace || !village.unpackWaterBarrelsAction}
                onClick={() => village.unpackWaterBarrelsAction(1)}
                className="rounded bg-sky-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
              >
                Empty 1 Barrel (+100 Jars)
              </button>
              <button
                type="button"
                disabled={isAbandoned || barrels < 1 || !hasWaterSpace || !village.unpackWaterBarrelsAction}
                onClick={() => village.unpackWaterBarrelsAction('fill')}
                className="rounded border border-sky-600/70 bg-sky-950/60 px-2.5 py-1 font-semibold text-sky-200 hover:bg-sky-900/70 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Fill Cistern
              </button>
            </div>
          </section>
        );
      })()}
      {renderProductionSection()}
      {renderMillAutomationSection()}
      {renderFarmSection()}
      {renderCropFieldSection()}
      {renderOrchardSection()}
      {renderApiarySection()}
      {renderAnimalPenSection()}
      {renderStablesSection()}
      {renderMarketSection()}
    </>
  );
}
