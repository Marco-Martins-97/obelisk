// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { calculateRepairAllCost } from '@obelisk/shared';
import BuildingRepairTable from '../components/BuildingRepairTable.jsx';
import ContinentExpeditionModal from '../components/ContinentExpeditionModal.jsx';
import ReportsModal from '../components/ReportsModal.jsx';
import { VillageHeaderBar } from '../components/VillageHud.jsx';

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

    // Switch back to Damaged, select Wall checkbox, and trigger Repair Selected.
    fireEvent.click(screen.getByRole('button', { name: /Damaged \(<100%\)/i }));
    const wallCheckbox = screen.getByRole('checkbox', { name: /Select .* MAIN/i });
    fireEvent.click(wallCheckbox);
    fireEvent.click(screen.getByRole('button', { name: /Repair Selected \(1\)/i }));
    expect(onRepairSelected).toHaveBeenCalledWith(['__wall__']);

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
    fireEvent.click(screen.getByRole('button', { name: /Attack \/ Siege/i }));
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

    // Switch to Spy tab and confirm button switches to Send Spy Mission.
    fireEvent.click(screen.getByRole('button', { name: /^Spy$/i }));
    expect(screen.getByRole('button', { name: /Send Spy Mission/i })).toBeInTheDocument();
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

  it('filters All, Battle Reports, and Spy Reports inside ReportsModal', () => {
    const reports = [
      {
        id: 'b1',
        kind: 'battle',
        attackerWon: true,
        conquered: false,
        attackerUsername: 'User',
        defenderUsername: 'User2',
        fromX: 10,
        fromY: 10,
        toX: 12,
        toY: 12,
        attackerPower: 500,
        defenderPower: 100,
        initialWallBonus: 20,
        effectiveWallBonus: 10,
        wallConditionBefore: 100,
        wallConditionAfter: 70,
        attackerLost: {},
        defenderHomeLost: { spearman: 5 },
        lootStolen: { berries: 40 },
      },
      {
        id: 's1',
        kind: 'spy',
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
    ];

    render(<ReportsModal isOpen reports={reports} onClose={vi.fn()} />);
    expect(screen.getByText(/VICTORY/i)).toBeInTheDocument();
    expect(screen.getByText(/SPY SUCCESS/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Battle Reports \(1\)/i }));
    expect(screen.getByText(/VICTORY/i)).toBeInTheDocument();
    expect(screen.queryByText(/SPY SUCCESS/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Spy Reports \(1\)/i }));
    expect(screen.queryByText(/VICTORY/i)).not.toBeInTheDocument();
    expect(screen.getByText(/SPY SUCCESS/i)).toBeInTheDocument();
  });
});
