// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ContinentExpeditionModal from '../components/ContinentExpeditionModal.jsx';
import { VillageHeaderBar } from '../components/VillageHud.jsx';

describe('Stage 10 Fixes UI: Test Mode settlement & split Warehouse/Granary HUD', () => {
  const baseVillage = (overrides = {}) => {
    const { state: stateOverrides, ...rest } = overrides;
    return {
      state: {
        virtualTimeMs: 0,
        testMode: false,
        isAbandoned: false,
        inventory: { sticks: 10, berries: 20 },
        water: 100,
        units: { builder: 0, scout: 0 },
        buildings: [{ instanceId: 'main-1', buildingId: 'main', tier: 2, level: 1, status: 'active' }],
        unlockedTechs: ['copper_age'],
        tasks: [],
        logs: [],
        efficiencyPenalty: 0,
        ...(stateOverrides ?? {}),
      },
      freeUnits: { builder: 0, scout: 0 },
      storedFood: 20,
      effectiveSpeedFactor: 1,
      mainBuilding: { instanceId: 'main-1', buildingId: 'main', tier: 2, level: 1, status: 'active' },
      storageUsed: 30,
      storageCapacity: 1000,
      storageBreakdown: {
        nonFoodUsed: 10,
        foodUsed: 20,
        warehouseCapacity: 600,
        granaryCapacity: 400,
        granaryUsed: 20,
        foodOverflowInWarehouse: 0,
        warehouseUsed: 10,
        totalUsed: 30,
        totalCapacity: 1000,
        warehouseFree: 590,
        granaryFree: 380,
        preservedSpoilageMultiplier: 0.55,
      },
      waterCapacity: 200,
      maxPop: 20,
      popUsed: 2,
      starvationStage: { id: 'healthy', label: 'Healthy', efficiencyPenalty: 0, severity: 'ok' },
      ...rest,
    };
  };

  it('shows Test Mode Create Settlement button only when testMode is ON on empty buildable non-POI tiles', () => {
    const onTestCreateSettlement = vi.fn();
    const onClose = vi.fn();
    const targetTile = { x: 40, y: 42, biome: 'grassland', buildable: true, isObelisk: false, isRuin: false };

    const { rerender } = render(
      <ContinentExpeditionModal
        targetTile={targetTile}
        spawnTile={{ x: 50, y: 50 }}
        village={baseVillage({ state: { testMode: false } })}
        ownedTerritories={[{ x: 50, y: 50 }]}
        onTestCreateSettlement={onTestCreateSettlement}
        onClose={onClose}
      />,
    );
    expect(screen.queryByRole('button', { name: /Create Settlement \(Test Mode/i })).not.toBeInTheDocument();

    rerender(
      <ContinentExpeditionModal
        targetTile={targetTile}
        spawnTile={{ x: 50, y: 50 }}
        village={baseVillage({ state: { testMode: true } })}
        ownedTerritories={[{ x: 50, y: 50 }]}
        onTestCreateSettlement={onTestCreateSettlement}
        onClose={onClose}
      />,
    );
    const btn = screen.getByRole('button', { name: /Create Settlement \(Test Mode/i });
    fireEvent.click(btn);
    expect(onTestCreateSettlement).toHaveBeenCalledWith({ x: 40, y: 42 });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Hidden on Obelisk/Ruin tiles even in Test Mode.
    rerender(
      <ContinentExpeditionModal
        targetTile={{ ...targetTile, isObelisk: true }}
        spawnTile={{ x: 50, y: 50 }}
        village={baseVillage({ state: { testMode: true } })}
        ownedTerritories={[{ x: 50, y: 50 }]}
        onTestCreateSettlement={onTestCreateSettlement}
        onClose={onClose}
      />,
    );
    expect(screen.queryByRole('button', { name: /Create Settlement \(Test Mode/i })).not.toBeInTheDocument();
  });

  it('displays separate Warehouse and Granary capacities and warns on food overflow in Warehouse', () => {
    const village = baseVillage({
      storageBreakdown: {
        nonFoodUsed: 120,
        foodUsed: 480,
        warehouseCapacity: 600,
        granaryCapacity: 400,
        granaryUsed: 400,
        foodOverflowInWarehouse: 80,
        warehouseUsed: 200,
        totalUsed: 600,
        totalCapacity: 1000,
        warehouseFree: 400,
        granaryFree: 0,
        preservedSpoilageMultiplier: 0.55,
      },
    });
    render(
      <VillageHeaderBar
        village={village}
        onOpenBuilding={vi.fn()}
        onOpenModal={vi.fn()}
      />,
    );
    const header = screen.getByLabelText('Village status header');
    expect(header).toHaveTextContent('Warehouse: 200/600');
    expect(header).toHaveTextContent('+80 food');
    expect(header).toHaveTextContent('Granary: 400/400');
  });
});
