// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculateRepairAllCost, generateContinent, generateTerritory, getWorldTileContext } from '@obelisk/shared';
import BuildingRepairTable from '../components/BuildingRepairTable.jsx';
import ContinentExpeditionModal from '../components/ContinentExpeditionModal.jsx';
import ContinentTileActionMenu from '../components/ContinentTileActionMenu.jsx';
import CopperAgeBuildingPanels from '../components/CopperAgeBuildingPanels.jsx';
import ReportsModal from '../components/ReportsModal.jsx';
import { VillageHeaderBar, VillageLogModal } from '../components/VillageHud.jsx';
import {
  clearContinentTransit,
  enqueueContinentTransit,
  rescaleTransitForSpeedChange,
  syncContinentTransit,
} from './continentTransit.js';
import { advanceVillageSimulation } from '../hooks/useStoneAgeVillage.js';
import { getTileVillageKey } from './continentVillages.js';
import { resolveExcavationSpriteKey } from './spriteAtlas.js';
import { clearTransferCacheForTests, createSettlementTransferCallbacks } from './settlementTransfers.js';

afterEach(cleanup);

describe('Stage 10 Phase 2 UI: Repair Table, Diplomacy/Spy Gate, Alerts & Reports', () => {
  it('renders BuildingRepairTable with pinned Wall, filters, checkboxes, and repair actions', () => {
    const onRepairBuilding = vi.fn();
    const onRepairWall = vi.fn();
    const onRepairSelected = vi.fn();
    const onRepairAll = vi.fn();

    const buildings = [
      { instanceId: 'b1', buildingId: 'house', tier: 2, level: 1, x: 10, y: 10, status: 'active', condition: 0 },
      { instanceId: 'b2', buildingId: 'warehouse', tier: 2, level: 1, x: 11, y: 10, status: 'active', condition: 65 },
      { instanceId: 'b3', buildingId: 'barracks', tier: 2, level: 1, x: 13, y: 10, status: 'active', condition: 100 },
    ];
    const wall = { tier: 2, level: 2, status: 'active', condition: 50 };
    const needed = calculateRepairAllCost(buildings, wall);
    const inventory = Object.fromEntries(Object.entries(needed).map(([k, v]) => [k, Math.max(5000, v * 2)]));

    render(
      <BuildingRepairTable
        buildings={buildings}
        wall={wall}
        inventory={inventory}
        onRepairBuilding={onRepairBuilding}
        onRepairWall={onRepairWall}
        onRepairSelected={onRepairSelected}
        onRepairAll={onRepairAll}
      />,
    );

    // Default shows Damaged (<100%): Wall pinned first, plus house (0%) and warehouse (65%); barracks (100%) hidden.
    expect(screen.getByText('WALL')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.queryByText('100%')).not.toBeInTheDocument();

    // Filter to Disabled (0%) shows only the 0% building.
    fireEvent.click(screen.getByRole('button', { name: /Disabled \(0%\)/i }));
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.queryByText('50%')).not.toBeInTheDocument();

    // Switch back to Damaged, test card-click selection, All Visible, and single Repair without toggling.
    fireEvent.click(screen.getByRole('button', { name: /Damaged \(<100%\)/i }));
    const wallCheckbox = screen.getByRole('checkbox', { name: /Select .* MAIN/i });
    fireEvent.click(wallCheckbox);
    fireEvent.click(screen.getByRole('button', { name: /Repair Selected \(1\)/i }));
    expect(onRepairSelected).toHaveBeenCalledWith(['__wall__']);

    // Clicking a damaged card toggles selection directly.
    fireEvent.click(screen.getByText('65%').closest('article'));
    expect(screen.getByRole('button', { name: /Repair Selected \(1\)/i })).toBeEnabled();

    // Clicking Repair on the pinned Wall calls onRepairWall without adding Wall to selection.
    const wallArticle = screen.getByText('WALL').closest('article');
    fireEvent.click(wallArticle.querySelector('button'));
    expect(onRepairWall).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Repair Selected \(1\)/i })).toBeEnabled();

    // Clicking Repair on the 0% building card calls onRepairBuilding with its instanceId.
    const zeroArticle = screen.getByText('0%').closest('article');
    fireEvent.click(zeroArticle.querySelector('button'));
    expect(onRepairBuilding).toHaveBeenCalledWith('b1');

    // Select all visible damaged structures selects all 3 damaged cards.
    fireEvent.click(screen.getByRole('checkbox', { name: /Select all visible damaged structures/i }));
    expect(screen.getByRole('button', { name: /Repair Selected \(3\)/i })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: /Repair All \(3\)/i }));
    expect(onRepairAll).toHaveBeenCalledTimes(1);
  });

  it('locks attacks against Allies and gates Option T-B catapult targeting behind >=75% Spy intel', () => {
    const dispatchContinentExpedition = vi.fn();
    const onSetDiplomacy = vi.fn();
    const baseVillage = (spyIntel = {}) => ({
      state: {
        virtualTimeMs: 0,
        testMode: false,
        isAbandoned: false,
        inventory: { berries: 500 },
        water: 500,
        units: { spearman: 10, spy: 5, catapult: 2 },
        buildings: [
          { instanceId: 'main-1', buildingId: 'main', tier: 4, level: 1, status: 'active' },
          { instanceId: 'out-1', buildingId: 'expedition_outpost', tier: 2, level: 1, status: 'active' },
        ],
        unlockedTechs: ['copper_age', 'tech_catapult'],
        tasks: [],
        logs: [],
        efficiencyPenalty: 0,
        spyIntel,
      },
      freeUnits: { spearman: 10, spy: 5, catapult: 2 },
      storedFood: 500,
      effectiveSpeedFactor: 1,
      dispatchContinentExpedition,
    });

    const targetTile = { x: 45, y: 45, biome: 'grassland', buildable: true };
    const allyVillage = { x: 45, y: 45, ownerUsername: 'User2', relation: 'ally' };

    const { rerender } = render(
      <ContinentExpeditionModal
        targetTile={targetTile}
        spawnTile={{ x: 40, y: 40 }}
        village={baseVillage({})}
        otherVillages={[allyVillage]}
        showFog={false}
        onSetDiplomacy={onSetDiplomacy}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(/Attacks are locked to prevent friendly fire/i)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /Catapult target building/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Send Siege Attack/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'enemy' }));
    expect(onSetDiplomacy).toHaveBeenCalledWith('User2', 'enemy');

    const enemyVillage = { x: 45, y: 45, ownerUsername: 'User2', relation: 'enemy' };
    rerender(
      <ContinentExpeditionModal
        targetTile={targetTile}
        spawnTile={{ x: 40, y: 40 }}
        village={baseVillage({
          '45,45': {
            intelTier: 3,
            wall: { tier: 2, level: 2, condition: 80 },
            loyalty: 100,
            buildings: [
              { instanceId: 'wh-9', buildingId: 'warehouse', name: 'Warehouse', x: 12, y: 12, tier: 2, level: 1, condition: 90, protectionPct: 20 },
            ],
          },
        })}
        otherVillages={[enemyVillage]}
        showFog={false}
        onSetDiplomacy={onSetDiplomacy}
        onClose={vi.fn()}
      />,
    );

    const targetSelect = screen.getByRole('combobox', { name: /Catapult target building/i });
    expect(targetSelect).not.toBeDisabled();
    fireEvent.change(targetSelect, { target: { value: 'wh-9' } });
    expect(screen.getByText(/Last Spy Intel \(Tier 3\)/i)).toBeInTheDocument();

    // Selecting ONLY Spies auto-switches to covert Spy Mission (no war alert, Spy Report).
    fireEvent.click(screen.getAllByText('Spy')[0].closest('button'));
    fireEvent.change(screen.getByRole('spinbutton', { name: /spy/i }), { target: { value: '3' } });
    expect(screen.getByText(/Spy-only squad/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send Spy Mission/i })).toBeEnabled();

    // Adding a Spearman switches back to a Siege Attack with attached Spies.
    fireEvent.click(screen.getAllByText('Spearman')[0].closest('button'));
    fireEvent.change(screen.getByRole('spinbutton', { name: /spearman/i }), { target: { value: '4' } });
    expect(screen.getByText(/Spies attached \(3\)/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Send Siege Attack/i })).toBeEnabled();

    // Dispatch wave 1 -> resets selection so a 2nd simultaneous wave can be sent cleanly.
    fireEvent.click(screen.getByRole('button', { name: /Send Siege Attack/i }));
    expect(dispatchContinentExpedition).toHaveBeenCalledTimes(1);
    expect(dispatchContinentExpedition.mock.calls[0][0].missionType).toBe('war_attack');
    expect(screen.getByText(/Expedition Squad \(0 selected\)/i)).toBeInTheDocument();
  });

  it('guarantees single building damage, wall damage, and loot under StrictMode double-call', () => {
    window.localStorage.clear();
    clearTransferCacheForTests();

    const targetKey = 'test_target_45_45';
    const defenderSnapshot = {
      ownerUsername: 'Bandits',
      isAbandoned: true,
      loyalty: 20,
      units: { spearman: 2 },
      wall: { tier: 2, level: 2, status: 'active', condition: 100 },
      buildings: [
        { instanceId: 'wh-1', buildingId: 'warehouse', tier: 2, level: 1, x: 12, y: 12, condition: 100, status: 'active' },
      ],
      inventory: { wood_logs: 200, berries: 200 },
      incomingAttacks: [{ id: 'exp-1', fromX: 40, fromY: 40, attackerUsername: 'User' }],
      battleReports: [],
      logs: [],
    };
    window.localStorage.setItem(targetKey, JSON.stringify(defenderSnapshot));

    const commitProfile = vi.fn();
    const callbacks = createSettlementTransferCallbacks(() => targetKey, {
      mode: 'sandbox',
      seed: 'strict-test',
      commitProfile,
    });

    const payload = {
      taskId: 'exp-1',
      fromX: 40,
      fromY: 40,
      toX: 45,
      toY: 45,
      attackerUsername: 'User',
      attackerUnits: { swordsman: 60, ram: 10, catapult: 8, knight: 2 },
      attackerUnitTiers: { swordsman: 2, knight: 4 },
      attackerUnitGear: {},
      attackerUnitMythicSteels: {},
      attackerUnlockedTechs: ['copper_age'],
      targetBuildingInstanceId: 'wh-1',
      useKnightConquest: true,
      seed: 'strict-test',
      nowMs: 12345,
    };

    // Simulate React StrictMode invoking the arrival callback twice synchronously.
    const res1 = callbacks.onWarAttackArrive(payload);
    const res2 = callbacks.onWarAttackArrive(payload);

    expect(res1.attackerWon).toBe(true);
    expect(res1.wallConditionAfter).toBeLessThan(100);
    expect(res1.buildingDamage.conditionAfter).toBeLessThan(100);
    const totalLoot1 = Object.values(res1.lootStolen).reduce((s, q) => s + q, 0);
    expect(totalLoot1).toBeGreaterThan(0);
    expect(res2).toEqual(res1);

    const after = JSON.parse(window.localStorage.getItem(targetKey));
    expect(after.battleReports).toHaveLength(1);
    expect(after.wall.condition).toBe(res1.wallConditionAfter);
    expect(after.buildings[0].condition).toBe(res1.buildingDamage.conditionAfter);
    const totalRemaining = Object.values(after.inventory).reduce((s, q) => s + q, 0);
    expect(totalRemaining).toBe(400 - totalLoot1);
    expect(after.incomingAttacks).toHaveLength(0);
    expect(after.ownerUsername).toBe('User');
    expect(after.isAbandoned).toBe(false);
    expect(commitProfile).toHaveBeenCalledTimes(1);
  });

  it('filters VillageLogModal entries by domain category tabs', () => {
    const logs = [
      'Victory raiding (12, 14)',
      { id: 'l2', text: 'Built Timber Camp at (8, 9)', category: 'build', ts: 10 },
      'Food shortage — Warning (-20% eff)',
      'Crafted Bread.',
    ];
    render(<VillageLogModal isOpen logs={logs} onClose={vi.fn()} />);

    expect(screen.getByRole('tab', { name: /All \(4\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /War & Spy \(1\)/i }));
    expect(screen.getByText(/Victory raiding/i)).toBeInTheDocument();
    expect(screen.queryByText(/Crafted Bread/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Survival & World \(1\)/i }));
    expect(screen.getByText(/Food shortage/i)).toBeInTheDocument();
    expect(screen.queryByText(/Built Timber Camp/i)).not.toBeInTheDocument();
  });

  it('opens ContinentTileActionMenu 3x3 slots per tile archetype and respects Ally lock & Test Mode', () => {
    const onOpenMission = vi.fn();
    const onOpenVillage = vi.fn();
    const onTestCreateSettlement = vi.fn();
    const onSetDiplomacy = vi.fn();
    const onClose = vi.fn();
    const fogMask = new Uint8Array(100 * 100);
    fogMask[52 * 100 + 48] = 1; // (48, 52) explored

    const { rerender } = render(
      <ContinentTileActionMenu
        menuState={{ x: 60, y: 40, tile: { x: 60, y: 40, buildable: true }, clientX: 200, clientY: 200 }}
        spawnTile={{ x: 50, y: 50 }}
        continentFogMask={fogMask}
        showFog
        onOpenMission={onOpenMission}
        onClose={onClose}
      />,
    );
    expect(screen.getAllByRole('menuitem')).toHaveLength(1);
    expect(screen.getByRole('menuitem', { name: /Explore/i })).toBeInTheDocument();

    // Empty explored buildable tile with Test Mode ON -> Explore, Set Colony, Instant Settle.
    rerender(
      <ContinentTileActionMenu
        menuState={{ x: 48, y: 52, tile: { x: 48, y: 52, buildable: true }, clientX: 200, clientY: 200 }}
        spawnTile={{ x: 50, y: 50 }}
        continentFogMask={fogMask}
        showFog
        testMode
        onOpenMission={onOpenMission}
        onTestCreateSettlement={onTestCreateSettlement}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole('menuitem', { name: /Set Colony/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /Instant Settle/i }));
    expect(onTestCreateSettlement).toHaveBeenCalledWith({ x: 48, y: 52 });

    // Ruins & Obelisk -> single Send Expedition slot.
    rerender(
      <ContinentTileActionMenu
        menuState={{ x: 48, y: 52, tile: { x: 48, y: 52, isRuin: true }, clientX: 200, clientY: 200 }}
        spawnTile={{ x: 50, y: 50 }}
        showFog={false}
        onOpenMission={onOpenMission}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole('menuitem', { name: /Send Expedition/i })).toBeInTheDocument();

    rerender(
      <ContinentTileActionMenu
        menuState={{ x: 48, y: 52, tile: { x: 48, y: 52, isObelisk: true }, clientX: 200, clientY: 200 }}
        spawnTile={{ x: 50, y: 50 }}
        showFog={false}
        onOpenMission={onOpenMission}
        onClose={onClose}
      />,
    );
    fireEvent.click(screen.getByRole('menuitem', { name: /Send Expedition/i }));
    expect(onOpenMission).toHaveBeenCalledWith({ tile: { x: 48, y: 52, isObelisk: true }, missionType: 'obelisk' });

    // My other Colony -> Open Village, Send Resources, Send Support.
    rerender(
      <ContinentTileActionMenu
        menuState={{ x: 46, y: 54, tile: { x: 46, y: 54, buildable: true }, clientX: 200, clientY: 200 }}
        spawnTile={{ x: 50, y: 50 }}
        ownedTerritories={[{ x: 50, y: 50 }, { x: 46, y: 54 }]}
        showFog={false}
        onOpenMission={onOpenMission}
        onOpenVillage={onOpenVillage}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole('menuitem', { name: /Send Resources/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Send Support/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /Open Village/i }));
    expect(onOpenVillage).toHaveBeenCalledWith({ x: 46, y: 54 });

    // Foreign Ally village -> Attack locked, Send Resources & Quick Spy active, Diplomacy toggle works.
    rerender(
      <ContinentTileActionMenu
        menuState={{ x: 41, y: 45, tile: { x: 41, y: 45, buildable: true }, clientX: 200, clientY: 200 }}
        spawnTile={{ x: 50, y: 50 }}
        otherVillages={[{ x: 41, y: 45, ownerUsername: 'User2', relation: 'ally' }]}
        showFog={false}
        onOpenMission={onOpenMission}
        onSetDiplomacy={onSetDiplomacy}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole('menuitem', { name: /Send Attack/i })).toBeDisabled();
    expect(screen.getByRole('menuitem', { name: /Send Resources/i })).toBeEnabled();
    expect(screen.getByRole('menuitem', { name: /Quick Spy/i })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'enemy' }));
    expect(onSetDiplomacy).toHaveBeenCalledWith('User2', 'enemy');

    // Abandoned Village -> unified Send Attack slot.
    rerender(
      <ContinentTileActionMenu
        menuState={{ x: 57, y: 43, tile: { x: 57, y: 43, buildable: true }, clientX: 200, clientY: 200 }}
        spawnTile={{ x: 50, y: 50 }}
        abandonedCoords={[{ x: 57, y: 43 }]}
        showFog={false}
        onOpenMission={onOpenMission}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole('menuitem', { name: /Send Attack/i })).toBeEnabled();
  });

  it('displays Incoming Attack banner, A1 lowConditionDays warning, and Reports button in VillageHeaderBar', () => {
    const onOpenModal = vi.fn();
    render(
      <VillageHeaderBar
        village={{
          state: {
            virtualTimeMs: 0,
            inventory: {},
            water: 100,
            buildings: [{ instanceId: 'main-1', buildingId: 'main', tier: 2, level: 1, status: 'active', condition: 15 }],
            unlockedTechs: ['copper_age'],
            logs: [],
            rats: 0,
            lowConditionDays: 4,
            incomingAttacks: [{ id: 'atk-1', attackerUsername: 'User2', fromX: 12, fromY: 14 }],
            battleReports: [{ id: 'r1', kind: 'battle' }],
          },
          mainBuilding: { instanceId: 'main-1', buildingId: 'main', tier: 2, level: 1, status: 'active' },
          storageUsed: 0,
          storageCapacity: 500,
          storedFood: 0,
          waterCapacity: 200,
          maxPop: 20,
          popUsed: 2,
          starvationStage: { id: 'healthy', label: 'Healthy', efficiencyPenalty: 0, severity: 'ok' },
        }}
        onOpenBuilding={vi.fn()}
        onOpenModal={onOpenModal}
      />,
    );

    expect(screen.getByRole('alert', { name: /Incoming attack alert/i })).toBeInTheDocument();
    expect(screen.getByRole('alert', { name: /Low durability abandonment warning/i })).toHaveTextContent('4/6');
    fireEvent.click(screen.getByRole('button', { name: /Reports \(1\)/i }));
    expect(onOpenModal).toHaveBeenCalledWith('reports');
  });

  it('filters All, Battles, Spy, Resources, and Support inside ReportsModal with Tribal Wars fog', () => {
    const reports = [
      {
        id: 'b1',
        kind: 'battle',
        direction: 'sent',
        role: 'attacker',
        attackerWon: false,
        attackerWipedOut: true,
        intelHidden: true,
        conquered: false,
        attackerUsername: 'User',
        defenderUsername: 'User2',
        fromX: 10,
        fromY: 10,
        toX: 12,
        toY: 12,
        attackerSent: { spearman: 5 },
        attackerLost: { spearman: 5 },
        attackerSurvivors: {},
        defenderSent: null,
        defenderBuildingsSnapshot: null,
      },
      {
        id: 's1',
        kind: 'spy',
        role: 'attacker',
        success: true,
        intelTier: 2,
        survivalRatio: 0.5,
        attackingSpies: 8,
        survivingSpies: 4,
        attackerUsername: 'User',
        defenderUsername: 'User2',
        toX: 12,
        toY: 12,
        intel: { troops: { spearman: 10 }, wall: { tier: 2, level: 1, condition: 80 }, loyalty: 100, resources: { wood_logs: 90 }, buildings: null },
      },
      {
        id: 't1',
        kind: 'trade',
        direction: 'received',
        fromX: 10,
        fromY: 10,
        toX: 12,
        toY: 12,
        senderUsername: 'User',
        receiverUsername: 'User2',
        delivered: { wood_logs: 40 },
        returnedExcess: { wood_logs: 10 },
      },
      {
        id: 'sup1',
        kind: 'support',
        direction: 'received',
        fromX: 10,
        fromY: 10,
        toX: 12,
        toY: 12,
        senderUsername: 'User',
        receiverUsername: 'User2',
        units: { spearman: 12 },
      },
    ];

    render(<ReportsModal isOpen reports={reports} onClose={vi.fn()} />);
    expect(screen.getByText(/All attacking units died/i)).toBeInTheDocument();
    expect(screen.getByText(/SPY SENT/i)).toBeInTheDocument();
    expect(screen.getByText(/RESOURCES RECEIVED/i)).toBeInTheDocument();
    expect(screen.getByText(/Returned \(Target Storage Full\)/i)).toBeInTheDocument();
    expect(screen.getByText(/SUPPORT RECEIVED/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Battles \(1\)/i }));
    expect(screen.getByText(/ATTACK SENT/i)).toBeInTheDocument();
    expect(screen.queryByText(/SPY SENT/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Resources \(1\)/i }));
    expect(screen.getByText(/40 Wood Logs/i)).toBeInTheDocument();
    expect(screen.queryByText(/SUPPORT RECEIVED/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Support \(1\)/i }));
    expect(screen.getByText(/12 Spearman/i)).toBeInTheDocument();
  });

  it('syncs async cross-village Resources (returning excess), Support, and wiped-out Attacks for BOTH sides', () => {
    window.localStorage.clear();
    clearTransferCacheForTests();
    const seed = 'async-transit-seed';
    clearContinentTransit('sandbox', seed);

    const kA = getTileVillageKey('sandbox', seed, 10, 10);
    const kB = getTileVillageKey('sandbox', seed, 12, 10);
    window.localStorage.setItem(
      kA,
      JSON.stringify({
        ownerUsername: 'User',
        virtualTimeMs: 1000,
        inventory: { wood_logs: 10 },
        units: { caravan: 2, spearman: 20 },
        buildings: [{ instanceId: 'wh-a', buildingId: 'warehouse', tier: 2, level: 1, status: 'active' }],
        tasks: [
          { id: 'exp-1', kind: 'expedition', missionType: 'send_resources', toX: 12, toY: 10, units: { caravan: 1 }, transitManaged: true },
          { id: 'exp-2', kind: 'expedition', missionType: 'support', toX: 12, toY: 10, units: { spearman: 10 }, transitManaged: true },
          { id: 'exp-3', kind: 'expedition', missionType: 'war_attack', toX: 12, toY: 10, units: { spearman: 2 }, transitManaged: true },
        ],
        battleReports: [],
        deployedSupport: [],
        logs: [],
      }),
    );
    window.localStorage.setItem(
      kB,
      JSON.stringify({
        ownerUsername: 'User2',
        virtualTimeMs: 1000,
        inventory: {},
        units: { spearman: 50 },
        buildings: [{ instanceId: 'wh-b', buildingId: 'warehouse', tier: 1, level: 1, status: 'active' }],
        wall: { tier: 2, level: 2, status: 'active', condition: 100 },
        stationedSupport: [],
        incomingAttacks: [],
        battleReports: [],
        logs: [],
      }),
    );

    const cb = createSettlementTransferCallbacks((x, y) => getTileVillageKey('sandbox', seed, x, y), {
      mode: 'sandbox',
      seed,
    });

    enqueueContinentTransit({
      mode: 'sandbox',
      seed,
      entry: {
        id: 'tr-1', taskId: 'exp-1', missionType: 'send_resources',
        fromKey: kA, toKey: kB, fromX: 10, fromY: 10, toX: 12, toY: 10,
        senderUsername: 'User', units: { caravan: 1 }, cargoResources: { wood_logs: 100 },
        startedAtMs: 1000, arrivesAtVirtualMs: 2000, arrivesAtRealMs: 5000, returnsAtRealMs: 9000,
      },
    });
    enqueueContinentTransit({
      mode: 'sandbox',
      seed,
      entry: {
        id: 'tr-2', taskId: 'exp-2', missionType: 'support', supportId: 'sup-2',
        fromKey: kA, toKey: kB, fromX: 10, fromY: 10, toX: 12, toY: 10,
        senderUsername: 'User', units: { spearman: 10 },
        startedAtMs: 1000, arrivesAtVirtualMs: 2000, arrivesAtRealMs: 5000, returnsAtRealMs: 5000,
      },
    });
    enqueueContinentTransit({
      mode: 'sandbox',
      seed,
      entry: {
        id: 'tr-3', taskId: 'exp-3', missionType: 'war_attack',
        fromKey: kA, toKey: kB, fromX: 10, fromY: 10, toX: 12, toY: 10,
        senderUsername: 'User', units: { spearman: 2 },
        startedAtMs: 1000, arrivesAtVirtualMs: 2000, arrivesAtRealMs: 5000, returnsAtRealMs: 9000,
      },
    });

    // Arrive all 3 simultaneously while viewing @User2 (receiver)!
    const step1 = syncContinentTransit({ mode: 'sandbox', seed, nowRealMs: 6000, activeStorageKey: kB, callbacks: cb });
    expect(step1.activeStorageTouched).toBe(true);

    const aAfterArrive = JSON.parse(window.localStorage.getItem(kA));
    const bAfterArrive = JSON.parse(window.localStorage.getItem(kB));
    // Warehouse T1 cap = 250; wood_logs size = 3 -> floor(250/3) = 83 delivered, 17 returned as excess.
    expect(bAfterArrive.inventory.wood_logs).toBe(83);
    expect(bAfterArrive.stationedSupport).toHaveLength(1);
    expect(aAfterArrive.deployedSupport).toHaveLength(1);
    expect(aAfterArrive.units.spearman).toBe(18); // 2 wiped out immediately on arrival
    expect(aAfterArrive.battleReports.find((r) => r.kind === 'battle')?.intelHidden).toBe(true);
    expect(bAfterArrive.battleReports.find((r) => r.kind === 'battle')?.defenderBuildingsSnapshot).toHaveLength(1);
    const atkTradeRep = aAfterArrive.battleReports.find((r) => r.kind === 'trade' && r.direction === 'sent');
    expect(atkTradeRep?.delivered?.wood_logs).toBe(83);
    expect(atkTradeRep?.returnedExcess?.wood_logs).toBe(17);
    expect(bAfterArrive.battleReports.some((r) => r.kind === 'trade' && r.direction === 'received')).toBe(true);
    expect(aAfterArrive.battleReports.some((r) => r.kind === 'support' && r.direction === 'sent')).toBe(true);
    expect(bAfterArrive.battleReports.some((r) => r.kind === 'support' && r.direction === 'received')).toBe(true);
    // Wiped-out attack and 1-way support removed immediately; only returning caravan remains.
    expect(aAfterArrive.tasks.map((t) => t.id)).toEqual(['exp-1']);

    // Return leg frees caravan & refunds the 17 excess wood_logs back to @User (10 + 17 = 27).
    syncContinentTransit({ mode: 'sandbox', seed, nowRealMs: 10000, activeStorageKey: kA, callbacks: cb });
    const aAfterReturn = JSON.parse(window.localStorage.getItem(kA));
    expect(aAfterReturn.tasks).toHaveLength(0);
    expect(aAfterReturn.inventory.wood_logs).toBe(27);
    expect((aAfterReturn.inventory.wood_logs ?? 0) + (bAfterArrive.inventory.wood_logs ?? 0)).toBe(110);
  });

  it('shows Production halted when all AoE tiles are drained and hides deep ores on T2 Mine sprite', () => {
    const continent = generateContinent('ext-audit-seed', { size: 40 });
    const ctx = getWorldTileContext(continent, 20, 20);
    const territory = generateTerritory(continent.tiles[20 * 40 + 20].tileSeed, ctx, { size: 25 });
    const qTile = territory.tiles[12 * 25 + 12];
    qTile.isWater = false;
    qTile.buildable = true;
    // Drain all 5 '+' AoE tiles around (12, 12) for Quarry T3.
    const depletedDetails = {
      '12,12': { stoneLeft: 0 },
      '11,12': { stoneLeft: 0 },
      '13,12': { stoneLeft: 0 },
      '12,11': { stoneLeft: 0 },
      '12,13': { stoneLeft: 0 },
    };
    render(
      <CopperAgeBuildingPanels
        building={{ instanceId: 'q1', buildingId: 'quarry', x: 12, y: 12, tier: 3, level: 1, status: 'active' }}
        state={{
          virtualTimeMs: 0,
          inventory: {},
          animals: {},
          buildings: [{ instanceId: 'main-1', buildingId: 'main', tier: 3, level: 1, status: 'active' }],
          unlockedTechs: ['copper_age'],
          tileDetails: depletedDetails,
          tasks: [],
        }}
        village={{ climateModifiers: {}, idleFishingBoats: 0 }}
        territory={territory}
        freeUnits={{ builder: 1 }}
      />,
    );
    expect(screen.getByText(/Production halted/i)).toBeInTheDocument();

    // T2 Mine sprite must show mine_tile_zero when top-layer copper ore is drained even if deep coal ore remains.
    const mineSubTile = {
      x: 5,
      y: 5,
      isWater: false,
      buildable: true,
      ores: { copper: 0.8, coal: 0.8 },
    };
    const t2Sprite = resolveExcavationSpriteKey(mineSubTile, { oreLeft: { copper: 0, coal: 8000 } }, 'mine', 2);
    const t4Sprite = resolveExcavationSpriteKey(mineSubTile, { oreLeft: { copper: 0, coal: 8000 } }, 'mine', 4);
    expect(t2Sprite).toBe('mine_tile_zero');
    expect(t4Sprite).toBe('mine_tile_med');
  });

  it('resolves unit_action, obelisk, explore, and prospect calculations before returning (and drops wipeouts immediately)', () => {
    const continent = generateContinent('lifecycle-seed', { size: 40 });
    const spawnTile = { x: 20, y: 20 };
    const ctx = getWorldTileContext(continent, 20, 20);
    const territory = generateTerritory(continent.tiles[20 * 40 + 20].tileSeed, ctx, { size: 25 });
    const forestIdx = 12 * 25 + 11;
    territory.tiles[forestIdx] = {
      ...territory.tiles[forestIdx],
      x: 11,
      y: 12,
      isWater: false,
      buildable: true,
      forestDensity: 0.9,
      ores: {},
    };

    const makeBase = (tasks) => ({
      seed: 'lifecycle-seed',
      ownerUsername: 'User',
      virtualTimeMs: 0,
      lastSurvivalDayIndex: 0,
      nextSeq: 1,
      territorySize: 25,
      continentSize: 40,
      territoryFog: new Uint8Array(25 * 25).fill(1),
      continentFog: new Uint8Array(40 * 40),
      discoveredContinentTiles: {},
      tileDetails: { '11,12': { forestLeft: 500 } },
      inventory: {},
      water: 10,
      foodCarry: 0,
      animals: {},
      units: { gatherer: 2, prospector: 1, swordsman: 2, scout: 1 },
      unitTiers: { swordsman: 1 },
      unitGear: {},
      unitMythicSteels: {},
      unlockedTechs: ['copper_age'],
      unlockedBlueprints: [],
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', tier: 2, level: 1, x: 12, y: 12, status: 'active' },
        { instanceId: 'wh-1', buildingId: 'warehouse', tier: 2, level: 1, x: 13, y: 12, status: 'active' },
      ],
      wall: { tier: 2, level: 0, status: 'none', condition: 100 },
      deployedSupport: [],
      stationedSupport: [],
      incomingAttacks: [],
      battleReports: [],
      spyIntel: {},
      logs: [],
      tasks,
    });

    // 1. Gather team resolves yield & deducts forestLeft at completedAtMs (1000), credits inventory at returnsAtMs (2000).
    const gatherBase = makeBase([
      {
        id: 'act-1',
        kind: 'unit_action',
        unitId: 'gatherer',
        units: { gatherer: 20 },
        roleUnits: { gatherer: 20 },
        action: 'gather',
        x: 11,
        y: 12,
        startedAtMs: 0,
        arrivesAtMs: 500,
        completedAtMs: 1000,
        returnsAtMs: 2000,
        resolvedWork: false,
        resolvedReturn: false,
      },
    ]);
    gatherBase.units.gatherer = 20;
    const atWorkEnd = advanceVillageSimulation(gatherBase, 1000, territory, spawnTile, continent);
    expect(atWorkEnd.tasks).toHaveLength(1);
    expect(atWorkEnd.tasks[0].resolvedWork).toBe(true);
    expect(atWorkEnd.tileDetails['11,12'].forestLeft).toBeLessThan(500);
    expect(Object.keys(atWorkEnd.inventory)).toHaveLength(0);

    const atReturn = advanceVillageSimulation(atWorkEnd, 2000, territory, spawnTile, continent);
    expect(atReturn.tasks).toHaveLength(0);
    expect(Object.values(atReturn.inventory).reduce((s, q) => s + q, 0)).toBeGreaterThan(0);

    // 2. Prospector flags tileDetails.prospected at completedAtMs (before returnsAtMs).
    const prosBase = makeBase([
      {
        id: 'pros-1',
        kind: 'prospect',
        unitId: 'prospector',
        x: 10,
        y: 12,
        startedAtMs: 0,
        arrivesAtMs: 500,
        completedAtMs: 1000,
        returnsAtMs: 2000,
        resolvedWork: false,
        resolvedReturn: false,
      },
    ]);
    const prosMid = advanceVillageSimulation(prosBase, 1000, territory, spawnTile, continent);
    expect(prosMid.tileDetails['10,12']?.prospected).toBe(true);
    expect(prosMid.tasks).toHaveLength(1);

    // 3. Obelisk wipeout removes task & deducts dead units immediately at completedAtMs (no phantom return phase).
    const obBase = makeBase([
      {
        id: 'exp-ob',
        kind: 'expedition',
        missionType: 'obelisk',
        obeliskDepth: 'core',
        toX: 22,
        toY: 20,
        units: { swordsman: 2 },
        startedAtMs: 0,
        arrivesAtMs: 500,
        completedAtMs: 1000,
        returnsAtMs: 2000,
        resolvedArrive: false,
        resolvedWork: false,
        resolvedReturn: false,
      },
    ]);
    const obAfterWork = advanceVillageSimulation(obBase, 1000, territory, spawnTile, continent);
    expect(obAfterWork.units.swordsman).toBe(0);
    expect(obAfterWork.tasks).toHaveLength(0);
    expect(obAfterWork.logs.some((l) => /WIPEOUT/i.test(l.text ?? l))).toBe(true);

    // 4. Explore records tileIntel & reveals fog at completedAtMs (before returnsAtMs).
    const exploreBase = makeBase([
      {
        id: 'exp-scout',
        kind: 'expedition',
        missionType: 'explore',
        toX: 22,
        toY: 20,
        units: { scout: 1 },
        startedAtMs: 0,
        arrivesAtMs: 500,
        completedAtMs: 1000,
        returnsAtMs: 2000,
        resolvedArrive: false,
        resolvedWork: false,
        resolvedReturn: false,
      },
    ]);
    const expMid = advanceVillageSimulation(exploreBase, 1000, territory, spawnTile, continent);
    expect(expMid.discoveredContinentTiles['22,20']).toBeDefined();
    expect(expMid.tasks).toHaveLength(1);
    const expDone = advanceVillageSimulation(expMid, 2000, territory, spawnTile, continent);
    expect(expDone.tasks).toHaveLength(0);
  });

  it('syncs war_attack transit on virtual clock after speed change and updates returning task units to survivors', () => {
    window.localStorage.clear();
    clearTransferCacheForTests();
    const seed = 'transit-clock-seed';
    clearContinentTransit('sandbox', seed);

    const kA = getTileVillageKey('sandbox', seed, 10, 10);
    const kB = getTileVillageKey('sandbox', seed, 12, 10);
    window.localStorage.setItem(
      kA,
      JSON.stringify({
        ownerUsername: 'User',
        virtualTimeMs: 1000,
        units: { swordsman: 50, spy: 2 },
        buildings: [{ instanceId: 'wh-a', buildingId: 'warehouse', tier: 2, level: 1, status: 'active' }],
        inventory: {},
        tasks: [
          {
            id: 'exp-w',
            kind: 'expedition',
            missionType: 'war_attack',
            transitManaged: true,
            toX: 12,
            toY: 10,
            units: { swordsman: 50, spy: 2 },
            arrivesAtMs: 5000,
            returnsAtMs: 9000,
          },
        ],
        battleReports: [],
        logs: [],
      }),
    );
    window.localStorage.setItem(
      kB,
      JSON.stringify({
        ownerUsername: 'User2',
        virtualTimeMs: 1000,
        units: { spearman: 2, spy: 1 },
        buildings: [{ instanceId: 'wh-b', buildingId: 'warehouse', tier: 2, level: 1, status: 'active' }],
        wall: { tier: 2, level: 1, status: 'active', condition: 100 },
        inventory: { wood_logs: 100 },
        stationedSupport: [],
        incomingAttacks: [],
        battleReports: [],
        logs: [],
      }),
    );

    const cb = createSettlementTransferCallbacks((x, y) => getTileVillageKey('sandbox', seed, x, y), {
      mode: 'sandbox',
      seed,
    });
    enqueueContinentTransit({
      mode: 'sandbox',
      seed,
      entry: {
        id: 'tr-w',
        taskId: 'exp-w',
        missionType: 'war_attack',
        fromKey: kA,
        toKey: kB,
        fromX: 10,
        fromY: 10,
        toX: 12,
        toY: 10,
        senderUsername: 'User',
        units: { swordsman: 50, spy: 2 },
        startedAtMs: 1000,
        arrivesAtVirtualMs: 5000,
        returnsAtVirtualMs: 9000,
        arrivesAtRealMs: 100000,
        returnsAtRealMs: 200000,
      },
    });

    // Speed increase rescales remaining real-time ETAs cleanly.
    rescaleTransitForSpeedChange({
      mode: 'sandbox',
      seed,
      villageStorageKey: kA,
      prevSpeed: 6,
      nextSpeed: 60,
      nowRealMs: 0,
    });

    // Even if real clock hasn't hit arrivesAtRealMs, activeVirtualTimeMs >= arrivesAtVirtualMs triggers arrival immediately.
    syncContinentTransit({
      mode: 'sandbox',
      seed,
      nowRealMs: 1000,
      activeStorageKey: kA,
      activeVirtualTimeMs: 5000,
      callbacks: cb,
    });

    const aMid = JSON.parse(window.localStorage.getItem(kA));
    const rep = aMid.battleReports[0];
    expect(rep.attackerWon).toBe(true);
    // Returning task holds only surviving units (dead troops no longer lock freeUnits).
    expect(aMid.tasks).toHaveLength(1);
    expect(aMid.tasks[0].units).toEqual(rep.attackerSurvivors);
    // Embedded spy intel reflects remaining defender wood_logs after looting.
    if (rep.spyOutcome?.success && rep.spyOutcome.intel?.resources) {
      expect(rep.spyOutcome.intel.resources.wood_logs ?? 0).toBe(
        Math.max(0, 100 - (rep.lootStolen.wood_logs ?? 0)),
      );
    }

    // advanceVillageSimulation never drops transitManaged tasks prematurely even past returnsAtMs.
    const kept = advanceVillageSimulation(
      {
        ...aMid,
        seed,
        lastSurvivalDayIndex: 0,
        nextSeq: 1,
        territorySize: 25,
        continentSize: 40,
        territoryFog: new Uint8Array(625).fill(1),
        continentFog: new Uint8Array(1600),
        unlockedTechs: ['copper_age'],
        unlockedBlueprints: [],
        tileDetails: {},
        spyIntel: {},
      },
      12000,
      { size: 25, tiles: new Array(625).fill({ isWater: false, buildable: true, ores: {} }) },
      { x: 10, y: 10 },
      null,
    );
    expect(kept.tasks.some((t) => t.id === 'exp-w')).toBe(true);
  });
});
