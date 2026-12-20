// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import {
  BUILDINGS,
  RATS_BALANCE,
  REAL_MS_PER_INGAME_DAY,
  REAL_MS_PER_INGAME_HOUR,
  TEAM_ELIGIBLE_UNIT_IDS,
  TECHNOLOGIES,
  UNITS,
  advanceContinuousFarming,
  advanceDailyRats,
  calculateContinentExpeditionPlan,
  createPrng,
  getBuildingUpgradePreview,
  getFarmingDailyProductionStreams,
  getTechnologyUnlockSummary,
  getUnitCarryCapacity,
  getVillageDailyProductionSummary,
  harvestCropPlot,
  harvestOrchardPlot,
  resolveTeamActionYield,
  rollWildAnimalCapture,
  splitDaylightAndNightMs,
} from '@obelisk/shared';
import BuildingModal from '../components/BuildingModal.jsx';
import MapControls from '../components/MapControls.jsx';
import TechAchievementToasts from '../components/TechAchievementToasts.jsx';
import TileActionMenu from '../components/TileActionMenu.jsx';
import TopNavbar from '../components/TopNavbar.jsx';
import UnitCard from '../components/UnitCard.jsx';
import { StockpileModal, VillageSidebarPanels } from '../components/VillageHud.jsx';
import { AppRoutes } from '../App.jsx';
import {
  getTileVillageKey,
  getUserProfileKey,
  loadUserProfile,
  saveUserProfile,
  wipeSeedStorage,
} from './continentVillages.js';

describe('Stage 9 Fixes — Per-User Persistence, Wipe Seed, Balance & UI', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('persists separate profiles per user and wipes all seed data cleanly', () => {
    saveUserProfile('sandbox', 'User', 'seed-a', {
      ownedCoords: [{ x: 10, y: 10 }],
      abandonedCoords: [],
      unlockedTechs: ['wood_tools', 'stone_tools'],
      continentFogIndices: [1010, 1011],
    });
    window.localStorage.setItem(
      getTileVillageKey('sandbox', 'seed-a', 10, 10),
      JSON.stringify({ ownerUsername: 'User', seed: 'seed-a', spawnKey: '10,10' }),
    );
    saveUserProfile('sandbox', 'User2', 'seed-a', {
      ownedCoords: [{ x: 20, y: 20 }],
      abandonedCoords: [],
      unlockedTechs: ['wood_tools'],
      continentFogIndices: [2020],
    });
    window.localStorage.setItem(
      getTileVillageKey('sandbox', 'seed-a', 20, 20),
      JSON.stringify({ ownerUsername: 'User2', seed: 'seed-a', spawnKey: '20,20' }),
    );
    window.localStorage.setItem(
      'obelisk_sandbox_market_seed-a_v1',
      JSON.stringify([]),
    );
    // Unrelated seed must survive wipeSeedStorage('sandbox', 'seed-a')
    saveUserProfile('sandbox', 'User', 'seed-b', {
      ownedCoords: [{ x: 5, y: 5 }],
      abandonedCoords: [],
    });

    expect(loadUserProfile('sandbox', 'User', 'seed-a').ownedCoords).toEqual([{ x: 10, y: 10 }]);
    expect(loadUserProfile('sandbox', 'User2', 'seed-a').ownedCoords).toEqual([{ x: 20, y: 20 }]);
    expect(loadUserProfile('sandbox', 'User', 'seed-a').continentFogIndices).toEqual([1010, 1011]);

    const removed = wipeSeedStorage('sandbox', 'seed-a');
    expect(removed).toBeGreaterThanOrEqual(4);
    expect(window.localStorage.getItem(getUserProfileKey('sandbox', 'User', 'seed-a'))).toBeNull();
    expect(window.localStorage.getItem(getUserProfileKey('sandbox', 'User2', 'seed-a'))).toBeNull();
    expect(window.localStorage.getItem(getTileVillageKey('sandbox', 'seed-a', 10, 10))).toBeNull();
    expect(window.localStorage.getItem(getTileVillageKey('sandbox', 'seed-a', 20, 20))).toBeNull();
    expect(loadUserProfile('sandbox', 'User', 'seed-b').ownedCoords).toEqual([{ x: 5, y: 5 }]);
  });

  it('fixes UnitCard speed (km/h) and renders carry capacity (bulk)', () => {
    render(<UnitCard unitId="spearman" count={10} freeCount={8} tier={2} />);
    expect(screen.getByText('5 km/h')).toBeInTheDocument();
    expect(screen.getByText('18 bulk')).toBeInTheDocument();

    const plan = calculateContinentExpeditionPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      units: { spearman: 100, caravan: 10 },
    });
    expect(plan.carryCapacity).toBe(3300);
    expect(UNITS.builder.carryCapacity).toBe(0);
    expect(UNITS.prospector.carryCapacity).toBe(0);
    expect(UNITS.scout.carryCapacity).toBe(0);
  });

  it('rebalances rats threshold to <70% condition and caps at 5,000', () => {
    expect(RATS_BALANCE.conditionThreshold).toBe(70);
    expect(RATS_BALANCE.maxRats).toBe(5000);
    expect(
      advanceDailyRats({ rats: 0, buildings: [{ status: 'active', condition: 75 }] }).rats,
    ).toBe(0);
    expect(
      advanceDailyRats({ rats: 0, buildings: [{ status: 'active', condition: 60 }] }).rats,
    ).toBe(25);
    expect(
      advanceDailyRats({ rats: 4990, buildings: [{ status: 'active', condition: 20 }] }).rats,
    ).toBe(5000);
  });

  it('auto-assigns Option T1 roles and caps loot by team carry capacity', () => {
    const waterOut = resolveTeamActionYield({
      units: { spearman: 2 },
      action: 'team',
      tile: { isWater: true, waterType: 'river', buildable: false },
      rng: createPrng(7),
    });
    expect(waterOut.waterBowls).toBe(20);
    expect(waterOut.carryCapacity).toBe(36);
    expect(waterOut.carryUsed).toBeLessThanOrEqual(36);

    const landOut = resolveTeamActionYield({
      units: { gatherer: 1, hunter: 1, spearman: 1 },
      action: 'team',
      tile: { isWater: false, buildable: true, forestDensity: 0.7 },
      rng: createPrng(11),
    });
    expect(landOut.rollsExecuted).toBeGreaterThanOrEqual(4); // Option 1A Fill-to-Bag rolls up to bag cap
    expect(landOut.carryCapacity).toBe(16 + 14 + 18);
    expect(landOut.carryUsed).toBeGreaterThan(0);
    expect(landOut.carryUsed).toBeLessThanOrEqual(landOut.carryCapacity);
  });

  it('adds Woven Baskets tech at Firepit, unlocks Caravans, doubles Gatherer/Hunter carry & fills bags (Option 1A)', () => {
    expect(TECHNOLOGIES.baskets.researchedAt).toBe('firepit');
    expect(TECHNOLOGIES.baskets.prerequisites).toEqual(['wood_tools']);
    expect(BUILDINGS.firepit.researchesTechs).toContain('baskets');
    expect(UNITS.caravan.requiredTechs).toContain('baskets');

    expect(getUnitCarryCapacity('gatherer', ['wood_tools'])).toBe(16);
    expect(getUnitCarryCapacity('hunter', ['wood_tools'])).toBe(14);
    expect(getUnitCarryCapacity('gatherer', ['wood_tools', 'baskets'])).toBe(32);
    expect(getUnitCarryCapacity('hunter', ['wood_tools', 'baskets'])).toBe(28);
    expect(getUnitCarryCapacity('spearman', ['wood_tools', 'baskets'])).toBe(18);

    const noBasketHaul = resolveTeamActionYield({
      units: { gatherer: 1 },
      action: 'team',
      tile: { isWater: false, buildable: true, forestDensity: 0.8 },
      unlockedTechs: ['wood_tools', 'stone_tools'],
      rng: createPrng(99),
    });
    const basketHaul = resolveTeamActionYield({
      units: { gatherer: 1 },
      action: 'team',
      tile: { isWater: false, buildable: true, forestDensity: 0.8 },
      unlockedTechs: ['wood_tools', 'stone_tools', 'baskets'],
      rng: createPrng(99),
    });
    expect(noBasketHaul.carryCapacity).toBe(16);
    expect(basketHaul.carryCapacity).toBe(32);
    expect(basketHaul.carryUsed).toBeGreaterThan(noBasketHaul.carryUsed);
    expect(basketHaul.carryUsed).toBeLessThanOrEqual(32);

    render(
      <UnitCard
        unitId="gatherer"
        count={4}
        freeCount={4}
        unlockedTechs={['wood_tools', 'baskets']}
      />,
    );
    expect(screen.getByText('32 bulk')).toBeInTheDocument();
  });

  it('includes action speed %, craft lines, vessel cap, farm yield %, city zone & unlocks in getBuildingUpgradePreview', () => {
    const workshopLv1 = getBuildingUpgradePreview({
      building: { buildingId: 'workshop', tier: 3, level: 1 },
    });
    expect(workshopLv1.current.actionSpeedPct).toBeGreaterThanOrEqual(100);
    expect(workshopLv1.nextLevel.metrics.some((m) => m.key === 'actionSpeedPct' && m.label === 'Craft Speed' && m.delta > 0)).toBe(true);
    expect(workshopLv1.nextTier.metrics.some((m) => m.key === 'craftLines' && m.next === 2)).toBe(true);

    const smithyLv1 = getBuildingUpgradePreview({
      building: { buildingId: 'smithy', tier: 2, level: 1 },
    });
    expect(smithyLv1.speedLabel).toBe('Research Speed');
    expect(smithyLv1.nextTier.metrics.some((m) => m.label === 'Research Speed' && m.delta > 0)).toBe(true);

    const cropLv1 = getBuildingUpgradePreview({
      building: { buildingId: 'crop_field', tier: 2, level: 1 },
    });
    expect(cropLv1.nextLevel.metrics.some((m) => m.key === 'farmYieldPct' && m.delta === 10)).toBe(true);

    const portT3 = getBuildingUpgradePreview({
      building: { buildingId: 'port', tier: 3, level: 1 },
    });
    expect(portT3.nextTier.metrics.some((m) => m.key === 'vesselCap' && m.next === 12)).toBe(true);

    const mainT1 = getBuildingUpgradePreview({
      building: { buildingId: 'main', tier: 1, level: 1 },
    });
    expect(mainT1.nextTier.metrics.some((m) => m.key === 'cityZoneTiles' && m.next === 5)).toBe(true);
    expect(mainT1.nextTier.unlocks.length).toBeGreaterThan(0);

    const mineT3 = getBuildingUpgradePreview({
      building: { buildingId: 'mine', tier: 3, level: 1 },
    });
    expect(mineT3.nextTier.unlocks).toContain('Deep Stone Ores');
    expect(mineT3.nextLevel.metrics.some((m) => m.key === 'workers')).toBe(false);
    expect(mineT3.nextTier.metrics.some((m) => m.key === 'workers')).toBe(false);
    expect(typeof mineT3.nextLevel.workerDelta).toBe('number');
    expect(typeof mineT3.nextTier.workerDelta).toBe('number');
  });

  it('renders up to 3 stacked TechAchievementToasts with manual dismiss and 5s auto-dismiss', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    render(
      <TechAchievementToasts
        toasts={[
          { key: 't1', techId: 'baskets' },
          { key: 't2', techId: 'stone_tools' },
          { key: 't3', techId: 'copper_age' },
          { key: 't4', techId: 'copper_pickaxe' },
        ]}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getAllByRole('status')).toHaveLength(3);
    expect(screen.getByText('Woven Baskets')).toBeInTheDocument();
    expect(screen.queryByText('Copper Pickaxe')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss Woven Baskets achievement' }));
    expect(onDismiss).toHaveBeenCalledWith('t1');

    vi.advanceTimersByTime(5000);
    expect(onDismiss).toHaveBeenCalledWith('t2');
    expect(onDismiss).toHaveBeenCalledWith('t3');
    vi.useRealTimers();
  });

  it('derives dynamic technology unlock chips in BuildingModal and TechAchievementToasts', () => {
    const basketsInfo = getTechnologyUnlockSummary('baskets');
    expect(basketsInfo.units).toContain('Caravan');
    expect(basketsInfo.modifiers).toContain('2× Gatherer/Hunter Carry (32/28)');

    const stoneToolsInfo = getTechnologyUnlockSummary('stone_tools');
    expect(stoneToolsInfo.buildings).toEqual(
      expect.arrayContaining(['Clay Kiln', 'Primitive Copper Smelter']),
    );
    expect(stoneToolsInfo.modifiers).toEqual(
      expect.arrayContaining(['+20% Work Speed', '+1 Yield', '-50% Empty Rolls']),
    );

    const ironPickInfo = getTechnologyUnlockSummary('iron_pickaxe');
    expect(ironPickInfo.modifiers).toContain('Deep Stone Prospecting');

    const firepit = {
      instanceId: 'fp-1',
      buildingId: 'firepit',
      x: 13,
      y: 12,
      tier: 1,
      level: 1,
      status: 'active',
    };
    render(
      <BuildingModal
        building={firepit}
        state={{
          virtualTimeMs: 0,
          speedFactor: 6,
          efficiencyPenalty: 0,
          inventory: { straw: 10, sticks: 10, small_stones: 10 },
          water: 10,
          unlockedTechs: ['wood_tools'],
          unlockedBlueprints: [],
          craftedCounts: {},
          buildings: [
            { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 1, level: 1, status: 'active' },
            firepit,
          ],
          units: { gatherer: 1, hunter: 0, builder: 1 },
          tasks: [],
        }}
        village={{ effectiveSpeedFactor: 6 }}
        territory={{ size: 25, tiles: [] }}
        maxPop={10}
        popUsed={2}
        freeUnits={{ gatherer: 1, hunter: 0, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    expect(screen.getByText('Unit: Caravan')).toBeInTheDocument();
    expect(screen.getByText('2× Gatherer/Hunter Carry (32/28)')).toBeInTheDocument();
    expect(screen.getByText('Building: Clay Kiln')).toBeInTheDocument();
    expect(screen.getByText('Building: Primitive Copper Smelter')).toBeInTheDocument();
    expect(screen.getByText('+20% Work Speed')).toBeInTheDocument();
  });

  it('restores 25% animal capture at copper_age, harvests 1:1 crop/fruit, isolates Farmstead F1 production & shows Firepit food nutrition', () => {
    // 1. Animal capture: 25% base at copper_age, 0% before copper_age
    expect(
      rollWildAnimalCapture({ unlockedTechs: ['wood_tools'], eligibleSpecies: ['goat'], rng: () => 0.1 })
        .captured,
    ).toBe(false);
    expect(
      rollWildAnimalCapture({ unlockedTechs: ['copper_age'], eligibleSpecies: ['goat'], rng: () => 0.24 })
        .captured,
    ).toBe(true);
    expect(
      rollWildAnimalCapture({ unlockedTechs: ['copper_age'], eligibleSpecies: ['goat'], rng: () => 0.26 })
        .captured,
    ).toBe(false);

    // 2. Harvest 1:1 (preserves N/P/K on crops, returns fruit NOT saplings on orchard)
    const cropOut = harvestCropPlot({
      cropId: 'rye',
      plantedSlots: 24,
      survivingSlots: 24,
      status: 'producing',
      nutrients: { N: 40, P: 60, K: 80 },
    });
    expect(cropOut.itemId).toBe('rye');
    expect(cropOut.quantity).toBe(24);
    expect(cropOut.plot.plantedSlots).toBe(0);
    expect(cropOut.plot.nutrients).toEqual({ N: 40, P: 60, K: 80 });

    const orchardOut = harvestOrchardPlot({
      treeId: 'apple_tree',
      plantedSlots: 9,
      survivingSlots: 9,
      status: 'producing',
    });
    expect(orchardOut.itemId).toBe('apples');
    expect(orchardOut.quantity).toBe(9);
    expect(orchardOut.plot.plantedSlots).toBe(0);

    // 3. Option F1: includeFarmAttachments separates farm outputs from sidebar Production (/day)
    const territory = {
      size: 25,
      tiles: Array.from({ length: 625 }, () => ({ isWater: false, buildable: true, moisture: 0.5 })),
    };
    const buildings = [
      { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 3, level: 1, status: 'active' },
      { instanceId: 'well-0', buildingId: 'well', x: 10, y: 12, tier: 2, level: 1, status: 'active' },
      { instanceId: 'cf-0', buildingId: 'crop_field', x: 13, y: 12, tier: 2, level: 1, status: 'active' },
      { instanceId: 'pen-0', buildingId: 'animal_pen', x: 14, y: 12, tier: 2, level: 1, status: 'active' },
      { instanceId: 'farm-0', buildingId: 'farm', x: 13, y: 13, tier: 2, level: 1, status: 'active' },
    ];
    const tileDetails = {
      '13,12': {
        cropPlot: {
          cropId: 'rye',
          plantedSlots: 15,
          survivingSlots: 15,
          status: 'producing',
          nutrients: { N: 80, P: 80, K: 80 },
        },
      },
    };
    const withFarm = getVillageDailyProductionSummary({
      buildings,
      territory,
      tileDetails,
      animals: { goat: 2 },
      ambientTempC: 18,
      includeFarmAttachments: true,
    });
    const withoutFarm = getVillageDailyProductionSummary({
      buildings,
      territory,
      tileDetails,
      animals: { goat: 2 },
      ambientTempC: 18,
      includeFarmAttachments: false,
    });
    expect(withFarm.some((s) => s.resourceId === 'rye')).toBe(true);
    expect(withFarm.some((s) => s.resourceId === 'milk')).toBe(true);
    expect(withoutFarm.some((s) => s.resourceId === 'rye')).toBe(false);
    expect(withoutFarm.some((s) => s.resourceId === 'milk')).toBe(false);
    expect(withoutFarm.some((s) => s.resourceId === 'water')).toBe(true);

    // 4. Firepit craft nutrition badge + Farmstead production panel (no Seed Vault)
    const firepit = { instanceId: 'fp-1', buildingId: 'firepit', x: 11, y: 11, tier: 1, level: 1, status: 'active' };
    const { rerender } = render(
      <BuildingModal
        building={firepit}
        state={{
          virtualTimeMs: 0,
          speedFactor: 6,
          efficiencyPenalty: 0,
          inventory: { meat: 5, sticks: 5 },
          water: 10,
          unlockedTechs: ['wood_tools'],
          unlockedBlueprints: [],
          craftedCounts: {},
          buildings: [buildings[0], firepit],
          units: { builder: 1 },
          tasks: [],
        }}
        village={{ effectiveSpeedFactor: 6, calendar: { season: 'spring' }, climateModifiers: {} }}
        territory={territory}
        maxPop={10}
        popUsed={1}
        freeUnits={{ builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );
    expect(screen.getAllByText(/\+\d+ Food/).length).toBeGreaterThan(0);

    rerender(
      <BuildingModal
        building={buildings[4]}
        state={{
          virtualTimeMs: 0,
          speedFactor: 6,
          efficiencyPenalty: 0,
          inventory: {},
          water: 10,
          unlockedTechs: ['wood_tools', 'copper_age'],
          unlockedBlueprints: [],
          craftedCounts: {},
          buildings,
          tileDetails,
          animals: { goat: 2 },
          units: { builder: 1 },
          tasks: [],
        }}
        village={{
          effectiveSpeedFactor: 6,
          calendar: { season: 'spring' },
          climateModifiers: {},
          farmAttachmentsUsed: 2,
          farmMaxAttachments: 3,
        }}
        territory={territory}
        maxPop={20}
        popUsed={2}
        freeUnits={{ builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );
    expect(screen.getByText('Farmstead Production (/day)')).toBeInTheDocument();
    expect(screen.queryByText('Farmstead Seed Vault')).not.toBeInTheDocument();
    expect(screen.getAllByText(/\+15\/d/).length).toBeGreaterThan(0);
  });

  it('splits daylight/night intervals in O(1) and pauses borderline crops at night without login-timing exploits', () => {
    const H = REAL_MS_PER_INGAME_HOUR;
    // 00:00 -> 06:00 is pure night
    expect(splitDaylightAndNightMs(0, 6 * H)).toEqual({ daylightMs: 0, nightMs: 6 * H });
    // 06:00 -> 18:00 is pure daylight
    expect(splitDaylightAndNightMs(6 * H, 18 * H)).toEqual({ daylightMs: 12 * H, nightMs: 0 });
    // 10:00 -> 22:00 is 8h day + 4h night
    expect(splitDaylightAndNightMs(10 * H, 22 * H)).toEqual({ daylightMs: 8 * H, nightMs: 4 * H });
    // 3 full days = 36h day + 36h night
    expect(splitDaylightAndNightMs(0, 72 * H)).toEqual({ daylightMs: 36 * H, nightMs: 36 * H });

    const territory = {
      size: 25,
      tiles: Array.from({ length: 625 }, () => ({ isWater: false, buildable: true, moisture: 0.5 })),
    };
    const buildings = [
      { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 3, level: 1, status: 'active' },
      { instanceId: 'wh-0', buildingId: 'warehouse', x: 11, y: 12, tier: 3, level: 1, status: 'active' },
      { instanceId: 'cf-1', buildingId: 'crop_field', x: 13, y: 12, tier: 2, level: 1, status: 'active' },
    ];
    const tileDetails = {
      '13,12': {
        cropPlot: {
          cropId: 'grain', // Wheat minTempC: 4
          plantedSlots: 20,
          survivingSlots: 20,
          status: 'producing',
          nutrients: { N: 80, P: 80, K: 80 },
        },
      },
    };

    // Borderline tile: Day 5°C (OK), Night 1°C (PAUSED)
    const streams = getFarmingDailyProductionStreams({
      buildings,
      territory,
      tileDetails,
      dayTempC: 5,
      nightTempC: 1,
      isDaylightNow: false,
    });
    const wheatStream = streams.find((s) => s.resourceId === 'grain');
    expect(wheatStream.activeFraction).toBe(0.5);
    expect(wheatStream.ratePerDay).toBe(10);
    expect(wheatStream.pausedByClimate).toBe(true);

    // Pure 12h night interval produces 0 wheat
    const pureNight = advanceContinuousFarming({
      buildings,
      territory,
      tileDetails,
      inventory: {},
      productionCarry: {},
      dayTempC: 5,
      nightTempC: 1,
      daylightMs: 0,
      nightMs: 12 * H,
      isDaylightNow: false,
      deltaVirtualMs: 12 * H,
    });
    expect(pureNight.inventory.grain ?? 0).toBe(0);
    expect(pureNight.tileDetails['13,12'].cropPlot.pausedByClimate).toBe(true);

    // Full 24h catch-up credits EXACT 50% (10 grain) regardless of whether login is Day or Night
    const catchupNight = advanceContinuousFarming({
      buildings,
      territory,
      tileDetails,
      inventory: {},
      productionCarry: {},
      dayTempC: 5,
      nightTempC: 1,
      daylightMs: 12 * H,
      nightMs: 12 * H,
      isDaylightNow: false,
      deltaVirtualMs: 24 * H,
    });
    const catchupDay = advanceContinuousFarming({
      buildings,
      territory,
      tileDetails,
      inventory: {},
      productionCarry: {},
      dayTempC: 5,
      nightTempC: 1,
      daylightMs: 12 * H,
      nightMs: 12 * H,
      isDaylightNow: true,
      deltaVirtualMs: 24 * H,
    });
    expect(catchupNight.inventory.grain).toBe(10);
    expect(catchupDay.inventory.grain).toBe(10);
    expect(catchupNight.tileDetails['13,12'].cropPlot.pausedByClimate).toBe(true);
    expect(catchupDay.tileDetails['13,12'].cropPlot.pausedByClimate).toBe(false);
  });

  it('produces crops, orchards, and apiaries continuously with dailyPotassiumBonus', () => {
    const territory = {
      size: 25,
      tiles: Array.from({ length: 625 }, () => ({ isWater: false, buildable: true, moisture: 0.5 })),
    };
    const buildings = [
      { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 3, level: 1, status: 'active' },
      { instanceId: 'wh-0', buildingId: 'warehouse', x: 11, y: 12, tier: 3, level: 1, status: 'active' },
      { instanceId: 'cf-1', buildingId: 'crop_field', x: 13, y: 12, tier: 2, level: 1, status: 'active' },
      { instanceId: 'ap-1', buildingId: 'apiary', x: 14, y: 12, tier: 3, level: 1, status: 'active' },
    ];
    const tileDetails = {
      '13,12': {
        cropPlot: {
          cropId: 'rye',
          plantedSlots: 20,
          survivingSlots: 20,
          status: 'producing',
          nutrients: { N: 80, P: 80, K: 50 },
        },
      },
      '14,12': { apiaryHives: 2 },
    };

    const streams = getFarmingDailyProductionStreams({
      buildings,
      territory,
      tileDetails,
      ambientTempC: 18,
    });
    expect(streams.some((s) => s.resourceId === 'rye' && s.ratePerDay === 20)).toBe(true);
    expect(streams.some((s) => s.resourceId === 'honeycomb' && s.ratePerDay === 2)).toBe(true);

    const halfDay = advanceContinuousFarming({
      buildings,
      territory,
      tileDetails,
      inventory: {},
      productionCarry: {},
      ambientTempC: 18,
      dailyPotassiumBonus: 4,
      deltaVirtualMs: REAL_MS_PER_INGAME_DAY * 0.5,
    });
    expect(halfDay.inventory.rye).toBe(10);
    expect(halfDay.inventory.honeycomb).toBe(1);
    // K starts at 50, regenerates +2*0.5 (+1) and dailyPotassiumBonus +4*0.5 (+2) => 53
    expect(halfDay.tileDetails['13,12'].cropPlot.nutrients.K).toBe(53);
  });

  it('restricts Option T1 Send Team menu strictly to TEAM_ELIGIBLE_UNIT_IDS', () => {
    expect(TEAM_ELIGIBLE_UNIT_IDS).toEqual([
      'gatherer',
      'hunter',
      'spearman',
      'swordsman',
      'archer',
      'cavalry',
      'knight',
    ]);

    render(
      <TileActionMenu
        menuState={{
          x: 14,
          y: 12,
          tile: { isWater: false, buildable: true, forestDensity: 0.1 },
          clientX: 400,
          clientY: 300,
        }}
        buildingOptions={[]}
        freeUnits={{
          gatherer: 2,
          hunter: 1,
          builder: 3,
          prospector: 2,
          scout: 2,
          caravan: 2,
          wagon: 1,
          fishing_boat: 1,
          spearman: 4,
        }}
        isExplored
        onClose={vi.fn()}
        onDispatchAction={vi.fn()}
        onBuildBuilding={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('menuitem', { name: /Send Team/i }));
    expect(screen.getByText(/Gatherer \(2\)/)).toBeInTheDocument();
    expect(screen.getByText(/Spearman \(4\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Builder \(/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Prospector \(/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Scout \(/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Caravan \(/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Wagon \(/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Fishing Boat \(/i)).not.toBeInTheDocument();
  });

  it('requires inline confirmation before wiping seed save in TopNavbar', () => {
    const onResetVillage = vi.fn();
    render(
      <MemoryRouter>
        <TopNavbar
          speedFactor={6}
          onSpeedChange={vi.fn()}
          calendar={{ season: 'spring', year: 1, monthOfYear: 1, dayOfMonth: 1, hourOfDay: 8, isDaylight: true, daylightPhase: 'day' }}
          onResetVillage={onResetVillage}
        />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Reset Save' }));
    expect(onResetVillage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onResetVillage).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Reset Save' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Wipe' }));
    expect(onResetVillage).toHaveBeenCalledTimes(1);
  });

  it('toggles MapControls layout between Top bar and Left sidebar', () => {
    const onToggle = vi.fn();
    render(
      <MapControls
        seed="obelisk-alpha"
        onApplySeed={vi.fn()}
        onRandomizeSeed={vi.fn()}
        continentSize={100}
        onContinentSizeChange={vi.fn()}
        territorySize={25}
        onTerritorySizeChange={vi.fn()}
        viewMode="gameplay"
        onViewModeChange={vi.fn()}
        devLayer="biome"
        onDevLayerChange={vi.fn()}
        availableOres={[]}
        highlightUnbuildable={false}
        onToggleUnbuildable={vi.fn()}
        showObelisk
        onToggleObelisk={vi.fn()}
        controlsLayout="top"
        onToggleControlsLayout={onToggle}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Toggle controls layout' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it('renders Stockpile Option S1 pinned details bar with overflow-x-hidden', () => {
    render(
      <StockpileModal
        isOpen
        village={{
          state: { inventory: { sticks: 12, berries: 8 }, buildings: [], isAbandoned: false },
          removeResource: vi.fn(),
          storageUsed: 20,
          storageCapacity: 250,
        }}
        onClose={vi.fn()}
      />,
    );

    const detailsBar = screen.getByLabelText('Pinned item details');
    expect(detailsBar).toBeInTheDocument();
    expect(detailsBar.textContent).toMatch(/Berries/);
    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Sticks item card' }));
    expect(detailsBar.textContent).toMatch(/Sticks/);
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('preserves User exact tile coordinates and state across User -> User2 -> User switching', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: '',
      textBaseline: '',
      imageSmoothingEnabled: false,
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      arc: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
    });

    render(
      <MemoryRouter initialEntries={['/sandbox']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const userCoordBadge = screen.getByText(/^World \(\d+, \d+\)$/).textContent;
    const userInput = screen.getByLabelText('User');

    // Switch to User2 -> gets a distinct tile
    fireEvent.change(userInput, { target: { value: 'User2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch' }));
    const user2CoordBadge = screen.getByText(/^World \(\d+, \d+\)$/).textContent;
    expect(user2CoordBadge).not.toBe(userCoordBadge);

    // Switch back to User -> exact original tile restored
    fireEvent.change(screen.getByLabelText('User'), { target: { value: 'User' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect(screen.getByText(/^World \(\d+, \d+\)$/).textContent).toBe(userCoordBadge);
  });

  it('displays extraction remaining as %, hides Stables manure in sidebar, and combines Stables + Barn manure in Farmstead & Stables modals', () => {
    const territory = {
      size: 25,
      biome: 'grassland',
      tiles: Array.from({ length: 625 }, () => ({
        isWater: false,
        buildable: true,
        forestDensity: 0,
        moisture: 0.5,
        temperature: 0.5,
        ores: {},
      })),
    };
    const farmBld = { instanceId: 'farm-1', buildingId: 'farm', x: 12, y: 12, tier: 2, level: 1, status: 'active' };
    const penBld = { instanceId: 'pen-1', buildingId: 'animal_pen', x: 12, y: 11, tier: 2, level: 1, status: 'active' };
    const stablesBld = { instanceId: 'stb-1', buildingId: 'stables', x: 13, y: 12, tier: 3, level: 1, status: 'active' };
    const clayBld = { instanceId: 'clay-1', buildingId: 'clay_pit', x: 11, y: 12, tier: 2, level: 1, status: 'active' };

    const villageBase = {
      state: {
        buildings: [farmBld, penBld, stablesBld, clayBld],
        animals: { goat: 2, horse: 3 },
        breedingJobs: [],
        inventory: {},
        tileDetails: { '11,12': { clayLeft: 2500 } },
        unlockedTechs: ['copper_age'],
        tasks: [],
        isAbandoned: false,
        units: {},
      },
      territory,
      farmAttachmentsUsed: 1,
      farmMaxAttachments: 3,
      stablesBreedingSlots: 2,
      stablesCapacity: 16,
      animalHousing: { penUsed: 2, penCap: 6, stablesUsed: 3, stablesCap: 16 },
      calendar: { season: 'summer', dayOfSeason: 1, hourOfDay: 12, isDaylight: true },
      worldTileTemperature: 0.5,
      climateModifiers: {},
      storageUsed: 0,
      storageCapacity: 500,
      maxPop: 20,
      popUsed: 4,
      freeUnits: {},
    };

    // 1. Sidebar Production hides Stables manure and displays extraction remaining in %
    render(<VillageSidebarPanels village={villageBase} territory={territory} />);
    expect(screen.getByText(/50% left/)).toBeInTheDocument();
    expect(screen.queryByText(/2,500 left/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^Manure$/)).not.toBeInTheDocument();
    cleanup();

    // 2. Farmstead modal combines Stables (3) + Animal Pen (2) = +5/d Manure
    render(
      <BuildingModal
        building={farmBld}
        state={villageBase.state}
        village={villageBase}
        territory={territory}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText('Farmstead Production (/day)')).toBeInTheDocument();
    expect(screen.getByText('+5/d')).toBeInTheDocument();
    cleanup();

    // 3. Stables modal displays +1 slot/Tier label and total Stables manure readout
    render(
      <BuildingModal
        building={stablesBld}
        state={villageBase.state}
        village={villageBase}
        territory={territory}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(/All-Species Breeding \(\+1 slot\/Tier: 1–4/)).toBeInTheDocument();
    expect(screen.getByText('Total Manure: +3/d (counted in Farmstead)')).toBeInTheDocument();
  });

  it('renders real UnitCard combat stats and Weapon/Armor/Shield labels under Option A + A2', () => {
    render(
      <UnitCard
        unitId="spearman"
        count={4}
        freeCount={4}
        gear={{ weapon: 'bronze_spear', shield: null, armor: 'leather_armor' }}
        unlockedTechs={['copper_age', 'bronze_spear', 'leather_armor']}
      />,
    );
    expect(screen.getByText('T3')).toBeInTheDocument();
    expect(screen.getByText('14 (6+8)')).toBeInTheDocument();
    expect(screen.getByText('16 (10+6)')).toBeInTheDocument();
    expect(screen.getByText('Weapon: Bronze Spear')).toBeInTheDocument();
    expect(screen.getByText('Armor: Leather Armor')).toBeInTheDocument();
  });
});
