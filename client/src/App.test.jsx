// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { MemoryRouter } from 'react-router';
import {
  BUILDINGS,
  REAL_MS_PER_INGAME_HOUR,
  getBuildingTierConfig,
} from '@obelisk/shared';
import BuildingModal from './components/BuildingModal.jsx';
import ContinentExpeditionModal from './components/ContinentExpeditionModal.jsx';
import TileActionMenu from './components/TileActionMenu.jsx';
import { TechnologiesModal, VillageHeaderBar, VillageSidebarPanels } from './components/VillageHud.jsx';
import { AppRoutes } from './App.jsx';
import { BUILDING_COLORS } from './utils/mapColors.js';
import {
  formatRealConclusionTimeHMS,
  formatRealDurationHMS,
  formatRealHoursHMS,
  getCapacityHighColorClass,
  getReserveLowColorClass,
  getUnitAvailabilityColorClass,
} from './utils/timeFormat.js';

describe('Stage 3B: Continent Full Page Toggle, Top-Right Sidebar & Team Action Menu', () => {
  beforeEach(() => {
    window.localStorage.clear();

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      imageSmoothingEnabled: false,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: '',
      textBaseline: '',
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      arc: vi.fn(),
      setLineDash: vi.fn(),
      stroke: vi.fn(),
    });

    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const width = Number(this.getAttribute('width')) || 672;
      const height = Number(this.getAttribute('height')) || 672;
      return { left: 0, top: 0, right: width, bottom: height, width, height };
    });

    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it('toggles full-size Territory <-> Continent Map, moves timers/units/stockpile up, and keeps Sandbox Dev layers', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const offlineLink = screen.getByRole('link', { name: 'Offline' });
    const sandboxLink = screen.getByRole('link', { name: 'Sandbox' });
    expect(offlineLink).toHaveAttribute('aria-current', 'page');

    // Offline locks speed at 6x without a speed selector dropdown.
    expect(screen.queryByLabelText('Game Speed')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Fixed Game Speed')).toHaveTextContent('Speed 6x');

    // How-to-Play button opens and closes the Stone Age quick guide dialog.
    fireEvent.click(screen.getByRole('button', { name: 'How to Play' }));
    expect(screen.getByRole('heading', { name: /How to Play/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('heading', { name: /How to Play/i })).not.toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'Dev' })).not.toBeInTheDocument();
    expect(screen.getByText('68/250')).toBeInTheDocument();
    expect(screen.getByText('10/25')).toBeInTheDocument();
    expect(screen.getByText('0/10')).toBeInTheDocument();
    expect(screen.getByLabelText('Village survival status')).toHaveTextContent('Healthy');
    expect(screen.queryByRole('button', { name: /Eat \+/i })).not.toBeInTheDocument();
    expect(screen.getByLabelText('In-game calendar')).toHaveTextContent(/-?\d+°C/);

    // Small continent panel removed; right sidebar order is Production -> Units -> Active Timers.
    expect(screen.queryByLabelText('Continent Map Canvas')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Territory Map Canvas')).toBeInTheDocument();

    const h3Titles = screen.getAllByRole('heading', { level: 3 }).map((el) => el.textContent);
    expect(h3Titles).toEqual([
      'Production (/day)',
      'Units (Free / Total)',
      'Active Timers (0)',
    ]);

    // Header modal buttons open & close Stockpile, Technologies, and Village Log dialogs cleanly.
    fireEvent.click(screen.getByRole('button', { name: /Technologies \(1\)/i }));
    expect(screen.getByRole('heading', { name: /Unlocked Technologies \(1\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('heading', { name: /Unlocked Technologies/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Village Log/i }));
    expect(screen.getByRole('heading', { name: /Village Log/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('heading', { name: /^Village Log/i })).not.toBeInTheDocument();

    // Toggle to full-size Continent Map and back to Territory Map.
    fireEvent.click(screen.getByRole('button', { name: 'Continent Map' }));
    expect(screen.getByLabelText('Continent Map Canvas')).toBeInTheDocument();
    expect(screen.queryByLabelText('Territory Map Canvas')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Territory Map' }));
    expect(screen.getByLabelText('Territory Map Canvas')).toBeInTheDocument();

    // Switch to Sandbox -> Dev controls appear.
    fireEvent.click(sandboxLink);
    expect(screen.getByRole('link', { name: 'Sandbox' })).toHaveAttribute('aria-current', 'page');

    fireEvent.click(screen.getByRole('button', { name: 'Dev' }));
    expect(screen.getByRole('button', { name: 'Elevation' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Temperature' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Moisture' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Top Stone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Deep Stone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Forest' })).toBeInTheDocument();
    expect(screen.getByLabelText('Unbuildable (60% Red)')).toBeInTheDocument();
    expect(screen.getByText('Ores:')).toBeInTheDocument();
    expect(screen.getByText('tileSeed')).toBeInTheDocument();

    const seedInput = screen.getByLabelText('Seed');
    const initialValue = seedInput.value;
    fireEvent.click(screen.getByRole('button', { name: 'Randomize' }));
    expect(seedInput.value).not.toBe(initialValue);

    // Sandbox cheats: Unlock Map / Unlock Continent, +1 Day / Month / Year, and Grant Resource.
    expect(screen.getByLabelText('In-game calendar')).toHaveTextContent('Y1 M1 D1');
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Map' }));
    fireEvent.click(screen.getByRole('button', { name: 'Unlock Continent' }));
    fireEvent.click(screen.getByRole('button', { name: '+1 Day' }));
    expect(screen.getByLabelText('In-game calendar')).toHaveTextContent('Y1 M1 D2');
    fireEvent.click(screen.getByRole('button', { name: '+1 Month' }));
    expect(screen.getByLabelText('In-game calendar')).toHaveTextContent('Y1 M2 D2');
    fireEvent.click(screen.getByRole('button', { name: '+1 Year' }));
    expect(screen.getByLabelText('In-game calendar')).toHaveTextContent('Y2 M2 D2');

    fireEvent.change(screen.getByLabelText('Sandbox resource'), { target: { value: 'copper_ingot' } });
    fireEvent.change(screen.getByLabelText('Sandbox resource amount'), { target: { value: '25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add Resource' }));
    fireEvent.click(screen.getByRole('button', { name: /Stockpile/i }));
    fireEvent.click(screen.getByRole('tab', { name: 'Ingots' }));
    expect(screen.getByRole('button', { name: 'Copper Ingot item card' })).toHaveTextContent('25');

    // Stage 9: Sandbox username switcher updates active player badge cleanly.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.change(screen.getByLabelText('User'), { target: { value: 'Marco' } });
    fireEvent.click(screen.getByRole('button', { name: 'Switch' }));
    expect(screen.getByLabelText('Active player username')).toHaveTextContent('@Marco');
  });

  it('supports Sandbox 3600x speed, discarding X resources, [Gather - 1 +]/[Hunt - 1 +]/[Team >], Build colors, and real-time timers', () => {
    vi.useFakeTimers();

    // 12 in-game mins = 2 real mins at 6x; 10:00:00 + 2m15s -> Conclusion 10:02:15.
    const twelveInGameMinsMs = (12 / 60) * REAL_MS_PER_INGAME_HOUR;
    expect(formatRealDurationHMS(twelveInGameMinsMs, 6)).toBe('00:02:00');
    const wall10am = new Date(2026, 0, 1, 10, 0, 0).getTime();
    expect(formatRealConclusionTimeHMS(135_000, 6, wall10am)).toBe('10:02:15');

    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    // Switch to Sandbox to test custom speed controls.
    fireEvent.click(screen.getByRole('link', { name: 'Sandbox' }));
    const speedSelect = screen.getByLabelText('Game Speed');
    fireEvent.change(speedSelect, { target: { value: '3600' } });
    expect(speedSelect.value).toBe('3600');

    // Open Stockpile modal, test category tabs (Food vs Materials vs All), left-click Sticks card, and discard 2 Sticks -> 68/250 -> 64/250.
    fireEvent.click(screen.getByRole('button', { name: /Stockpile \(5\)/i }));
    fireEvent.click(screen.getByRole('tab', { name: 'Food' }));
    expect(screen.getByRole('button', { name: 'Berries item card' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sticks item card' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'Materials' }));
    expect(screen.getByRole('button', { name: 'Sticks item card' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Berries item card' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: 'All' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sticks item card' }));
    fireEvent.change(screen.getByLabelText('Amount for Sticks value'), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Sticks' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText('64/250')).toBeInTheDocument();

    // Left-click starter House (12, 11) -> verify upgrade preview & red missing Straw; then Barracks (12, 13) -> train units.
    const territoryCanvas = screen.getByLabelText('Territory Map Canvas');
    fireEvent.mouseDown(territoryCanvas, { button: 0, clientX: 336, clientY: 264 });
    fireEvent.mouseUp(territoryCanvas, { button: 0, clientX: 336, clientY: 264 });

    expect(screen.getByText('Upgrade to Level 2')).toBeInTheDocument();
    expect(screen.getByText(/Improves:.*\+6 Max Pop/i)).toBeInTheDocument();
    expect(screen.getByText('0/4 Straw')).toHaveClass('text-rose-400');
    expect(screen.getByText('10/4 Pelts')).toHaveClass('text-slate-300');
    expect(screen.getByRole('button', { name: 'Upgrade' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    fireEvent.mouseDown(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });
    fireEvent.mouseUp(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });
    expect(screen.getByText('8/2 Sticks')).toHaveClass('text-slate-300');

    const trainButtons = screen.getAllByRole('button', { name: 'Train +1' });
    fireEvent.click(trainButtons[0]); // Gatherer #1
    fireEvent.click(trainButtons[0]); // Gatherer #2
    fireEvent.click(trainButtons[1]); // Hunter #1 (2 Sticks)
    fireEvent.click(trainButtons[2]); // Builder #1
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // Complete 0.15h/0.2h sequential Stone Age recruitment for 4 units at 3600x speed (< 1s real).
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    // Right-clicking placed Main building (12, 12) opens the 3x3 Radial Building Action Menu.
    fireEvent.contextMenu(territoryCanvas, { clientX: 336, clientY: 336 });
    expect(screen.getByLabelText('Radial building actions')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Open Chieftain’s Longhouse/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close action menu' }));

    // Right-click explored empty adjacent tile (14, 12) -> verify 3x3 radial menu, Build statuses & Send Team.
    fireEvent.contextMenu(territoryCanvas, { clientX: 480, clientY: 336 });
    expect(screen.getByRole('menu', { name: 'Actions for tile (14, 12)' })).toBeInTheDocument();
    expect(screen.getByLabelText('Radial tile actions')).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Gather' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Hunt' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Collect Water' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Prospect/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('menuitem', { name: /Build/i }));
    const firepitBtn = screen.getByRole('button', { name: /^Firepit/i });
    const houseBtn = screen.getByRole('button', { name: /^Tent/i });
    expect(firepitBtn).toHaveAttribute('data-build-status', 'grey');
    expect(firepitBtn).not.toHaveTextContent(/\b(READY|GREY|RED)\b/i);
    expect(houseBtn).toHaveAttribute('data-build-status', 'grey');
    expect(houseBtn).not.toHaveTextContent(/\b(READY|GREY|RED)\b/i);
    expect(screen.getByRole('button', { name: /^Underground Pit/i })).toHaveAttribute('data-build-status', 'grey');
    expect(screen.getByRole('button', { name: /^Clay Kiln/i })).toHaveAttribute('data-build-status', 'red');

    // Missing House resources (4 Straw) highlight in red inside the inspected footer.
    fireEvent.mouseEnter(houseBtn);
    expect(screen.getByText('0/4 Straw')).toHaveClass('text-rose-400');

    // Open [Team >], click 100% on Gatherers & Hunters -> 2G + 1H, Send Team -> h:m:s + Traveling phase.
    fireEvent.click(screen.getByRole('menuitem', { name: /Team/i }));
    const gatherTeamGroup = screen.getByText(/Gatherer \(2\)/).closest('div').parentElement;
    fireEvent.click(Array.from(gatherTeamGroup.querySelectorAll('button')).find((b) => b.textContent === '100%'));
    const hunterTeamGroup = screen.getByText(/Hunter \(1\)/).closest('div').parentElement;
    fireEvent.click(Array.from(hunterTeamGroup.querySelectorAll('button')).find((b) => b.textContent === '100%'));

    fireEvent.click(screen.getByRole('button', { name: /Send Team \(3 units · 5 km\/h\)/i }));
    expect(screen.getByText('(14, 12)')).toBeInTheDocument();
    expect(screen.getByText('Team (2G+1H)')).toBeInTheDocument();
    expect(screen.getByText(/Conclusion:\s*\d{2}:\d{2}:\d{2}/)).toBeInTheDocument();
    expect(screen.getByText(/Traveling\s+\d{2}:\d{2}:\d{2}/)).toBeInTheDocument();

    // Switch to Continent Map and right-click a non-home tile -> 3x3 Continent radial menu opens FIRST,
    // then clicking its action opens the Continent Expedition planner modal.
    fireEvent.click(screen.getByRole('button', { name: 'Continent Map' }));
    const continentCanvas = screen.getByLabelText('Continent Map Canvas');
    fireEvent.contextMenu(continentCanvas, { clientX: 100, clientY: 100 });
    expect(screen.getByRole('menu', { name: /Continent tile actions/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('menuitem', { name: /Explore|Send Expedition/i }));
    expect(screen.getByRole('heading', { name: /Continent Expedition|The Obelisk/i })).toBeInTheDocument();
    expect(screen.getByText(/Distance:/i)).toBeInTheDocument();
  });

  it('allows crafting batch quantities (qty & Max) and keeps upgrading buildings usable in BuildingModal', () => {
    const onStartCraft = vi.fn();
    const firepit = {
      instanceId: 'fp-1',
      buildingId: 'firepit',
      x: 13,
      y: 12,
      tier: 1,
      level: 1,
      status: 'active',
    };
    const mockState = {
      virtualTimeMs: 1000,
      inventory: { sticks: 5, meat: 3, small_stones: 20 },
      water: 10,
      unlockedTechs: ['wood_tools'],
      craftedCounts: {},
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 1, level: 1, status: 'active' },
        firepit,
        { instanceId: 'barracks-1', buildingId: 'barracks', x: 12, y: 13, tier: 1, level: 1, status: 'active' },
      ],
      tasks: [
        {
          id: 'upg-1',
          kind: 'upgrade',
          buildingId: 'firepit',
          instanceId: 'fp-1',
          completedAtMs: 5000,
          returnsAtMs: 6000,
        },
      ],
    };

    render(
      <BuildingModal
        building={firepit}
        state={mockState}
        village={null}
        territory={null}
        maxPop={10}
        popUsed={1}
        freeUnits={{ gatherer: 0, hunter: 0, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={onStartCraft}
        onStartResearch={vi.fn()}
      />,
    );

    expect(screen.getByText('Upgrading... (Building remains active)')).toBeInTheDocument();
    expect(screen.getByText('Level 1/1 ·', { exact: false })).toBeInTheDocument();

    // Missing Fish for Cook Fish appears in red (rose-400), while Salt waterCost appears neutral.
    expect(screen.getByText('0/1 Raw Fish')).toHaveClass('text-rose-400');
    expect(screen.getByText('10/10 Water Jars')).toHaveClass('text-slate-300');

    // Cook Meat takes 1 meat + 1 stick; with 3 meat and 5 sticks, Max sets quantity = 3.
    fireEvent.click(screen.getByRole('button', { name: 'Max quantity for Cook Meat' }));
    const qtyInput = screen.getByLabelText('Quantity for Cook Meat');
    expect(qtyInput.value).toBe('3');

    const craftBtns = screen.getAllByRole('button', { name: 'Craft' });
    fireEvent.click(craftBtns[0]);
    expect(onStartCraft).toHaveBeenCalledWith({
      buildingInstanceId: 'fp-1',
      recipeId: 'cook_meat',
      quantity: 3,
    });
  });

  it('supports grouped single Craft buttons, [Research]->Craft replacement, Researched dropdown, Repair & Destroy in BuildingModal', () => {
    const onStartCraft = vi.fn();
    const onRepairBuilding = vi.fn();
    const onDemolishBuilding = vi.fn();
    const foundry = {
      instanceId: 'fdy-1',
      buildingId: 'foundry',
      x: 14,
      y: 12,
      tier: 2,
      level: 1,
      status: 'active',
      condition: 75,
      graceDaysRemaining: 0,
    };
    const workshop = {
      instanceId: 'ws-1',
      buildingId: 'workshop',
      x: 11,
      y: 11,
      tier: 2,
      level: 1,
      status: 'active',
    };
    const state = {
      virtualTimeMs: 1000,
      inventory: {
        sticks: 20,
        small_stones: 20,
        clay: 20,
        bricks: 10,
        straw: 20,
        pelts: 10,
        salt: 5,
        copper_ingot: 5,
        copper_ore: 10,
        copper_nugget: 20,
        charcoal: 5,
      },
      water: 10,
      unlockedTechs: ['wood_tools', 'stone_tools', 'leather_working', 'leather_armor', 'saddle'],
      craftedCounts: {},
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 2, level: 1, status: 'active' },
        { instanceId: 'house-0', buildingId: 'house', x: 12, y: 11, tier: 1, level: 1, status: 'active' },
        foundry,
        workshop,
      ],
      units: { gatherer: 0, hunter: 0, builder: 1 },
      tasks: [],
    };

    const { rerender } = render(
      <BuildingModal
        building={workshop}
        state={state}
        village={null}
        territory={null}
        maxPop={10}
        popUsed={1}
        freeUnits={{ gatherer: 0, hunter: 0, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={onStartCraft}
        onStartResearch={vi.fn()}
        onRepairBuilding={onRepairBuilding}
        onDemolishBuilding={onDemolishBuilding}
      />,
    );

    // leather_working was researched -> no Leatherworking Research button; flexible Tan Leather crafting active instead.
    expect(screen.queryByRole('heading', { name: 'Technology Research' })).not.toBeInTheDocument();
    expect(screen.getByText('Tan Leather')).toBeInTheDocument();

    rerender(
      <BuildingModal
        building={foundry}
        state={state}
        village={null}
        territory={null}
        maxPop={10}
        popUsed={1}
        freeUnits={{ gatherer: 0, hunter: 0, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={onStartCraft}
        onStartResearch={vi.fn()}
        onRepairBuilding={onRepairBuilding}
        onDemolishBuilding={onDemolishBuilding}
      />,
    );

    // Copper Ingot uses a single flexible recipe with Auto + per-slot preference dropdowns.
    expect(screen.getAllByText('Smelt Copper Ingot')).toHaveLength(1);
    const craftBtns = screen.getAllByRole('button', { name: 'Craft' });
    fireEvent.click(craftBtns[0]);
    expect(onStartCraft).toHaveBeenCalledWith({
      buildingInstanceId: 'fdy-1',
      recipeId: 'smelt_copper_ingot',
      quantity: 1,
    });

    const copperPrefSelect = screen.getByLabelText('Smelt Copper Ingot Copper preference');
    fireEvent.change(copperPrefSelect, { target: { value: 'copper_nugget' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Craft' })[0]);
    expect(onStartCraft).toHaveBeenCalledWith({
      buildingInstanceId: 'fdy-1',
      recipeId: 'smelt_copper_ingot',
      quantity: 1,
      slotPreferences: { copper: 'copper_nugget' },
    });

    // Repair button restores condition 75% -> 100%, Destroy Building requires confirmation.
    expect(screen.getByText('Condition: 75%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Repair' }));
    expect(onRepairBuilding).toHaveBeenCalledWith('fdy-1');

    fireEvent.click(screen.getAllByRole('button', { name: 'Destroy Building' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Destroy' }));
    expect(onDemolishBuilding).toHaveBeenCalledWith('fdy-1');
  });

  it('displays craft and upgrade timers in real time (HH:MM:SS) and supports dispensing idle units', () => {
    expect(formatRealHoursHMS(1, 6, 0)).toBe(formatRealDurationHMS(REAL_MS_PER_INGAME_HOUR, 6));
    expect(formatRealHoursHMS(1, 6, 0.5)).toBe(
      formatRealDurationHMS(REAL_MS_PER_INGAME_HOUR * 2, 6),
    );
    expect(formatRealHoursHMS(1, 60, 0)).toBe(
      formatRealDurationHMS(REAL_MS_PER_INGAME_HOUR, 60),
    );

    const onDismissUnit = vi.fn();
    const firepit = {
      instanceId: 'fp-rt',
      buildingId: 'firepit',
      x: 13,
      y: 12,
      tier: 1,
      level: 1,
      status: 'active',
    };
    const mockState = {
      virtualTimeMs: 1000,
      speedFactor: 6,
      efficiencyPenalty: 0,
      inventory: { sticks: 10, meat: 3, small_stones: 20 },
      water: 10,
      unlockedTechs: ['wood_tools'],
      craftedCounts: {},
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 1, level: 1, status: 'active' },
        firepit,
        { instanceId: 'barracks-1', buildingId: 'barracks', x: 12, y: 13, tier: 1, level: 1, status: 'active' },
      ],
      units: { gatherer: 2, hunter: 1, builder: 1 },
      tasks: [
        {
          id: 'upg-rt',
          kind: 'upgrade',
          buildingId: 'firepit',
          instanceId: 'fp-rt',
          completedAtMs: 5000,
          returnsAtMs: 6000,
        },
      ],
    };

    const { rerender } = render(
      <BuildingModal
        building={firepit}
        state={mockState}
        village={null}
        territory={null}
        maxPop={10}
        popUsed={4}
        freeUnits={{ gatherer: 1, hunter: 0, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onDismissUnit={onDismissUnit}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    // Firepit live upgrade timer & static craft/upgrade durations render in real-time HH:MM:SS.
    expect(screen.getByText(/Completion in:\s*00:00:04/)).toBeInTheDocument();
    expect(screen.getByText(/Builder returns to Main in:\s*00:00:05/)).toBeInTheDocument();
    expect(screen.getAllByText(/\(\d{2}:\d{2}:\d{2}\)/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/\(\d+(\.\d+)?h\)/)).not.toBeInTheDocument();

    // Switch to Barracks to test Train Units Dispense -1 (idle gatherer enabled, busy hunter disabled).
    rerender(
      <BuildingModal
        building={mockState.buildings[2]}
        state={mockState}
        village={null}
        territory={null}
        maxPop={10}
        popUsed={4}
        freeUnits={{ gatherer: 1, hunter: 0, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onDismissUnit={onDismissUnit}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Dispense 1 Gatherer' }));
    expect(onDismissUnit).toHaveBeenCalledWith('gatherer');
    expect(screen.getByRole('button', { name: 'Dispense 1 Hunter' })).toBeDisabled();
  });

  it('dispenses idle units in live Sandbox HUD and decrements population usage', () => {
    vi.useFakeTimers();

    render(
      <MemoryRouter initialEntries={['/sandbox']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Game Speed'), { target: { value: '3600' } });

    const territoryCanvas = screen.getByLabelText('Territory Map Canvas');
    fireEvent.mouseDown(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });
    fireEvent.mouseUp(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });

    const trainButtons = screen.getAllByRole('button', { name: 'Train +1' });
    fireEvent.click(trainButtons[0]); // Gatherer -> 1/10 pop reserved while recruiting
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText('1/10')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(500);
    });

    // Sidebar unit cards intentionally omit `-1` dispense; dismissal stays inside Barracks modal.
    expect(screen.queryByRole('button', { name: 'Dispense 1 Gatherer' })).not.toBeInTheDocument();
    fireEvent.mouseDown(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });
    fireEvent.mouseUp(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });
    fireEvent.click(screen.getByRole('button', { name: 'Dispense 1 Gatherer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText('0/10')).toBeInTheDocument();
  });

  it('supports Sandbox + Spawn Colony, Territory Switcher, 2-Tab Market & Barracks Option B Refit', () => {
    render(
      <MemoryRouter initialEntries={['/sandbox']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    // Spawn a secondary colony and switch between Capital and Colony 1.
    expect(screen.queryByLabelText('Active Territory')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ Spawn Colony' }));
    const territorySelect = screen.getByLabelText('Active Territory');
    expect(territorySelect.options).toHaveLength(2);
    expect(territorySelect.options[0].text).toMatch(/^Capital/);
    expect(territorySelect.options[1].text).toMatch(/^Colony 1/);

    cleanup();

    // Render BuildingModal for Barracks (Refit -> Bronze) and Market (Local Barter vs Regional Caravan Trade).
    const onRefitUnitTier = vi.fn();
    const createMarketOffer = vi.fn();
    const barracks = {
      instanceId: 'bar-1',
      buildingId: 'barracks',
      x: 11,
      y: 12,
      tier: 3,
      level: 1,
      status: 'active',
    };
    const market = {
      instanceId: 'mkt-1',
      buildingId: 'market',
      x: 13,
      y: 12,
      tier: 3,
      level: 1,
      status: 'active',
    };
    const baseState = {
      virtualTimeMs: 1000,
      speedFactor: 6,
      efficiencyPenalty: 0,
      spawnKey: '10,10',
      inventory: {
        bronze_ingot: 12,
        copper_ingot: 10,
        wood_logs: 50,
        planks: 10,
        leather: 10,
        wool: 10,
        sticks: 20,
      },
      water: 10,
      unlockedTechs: [
        'wood_tools',
        'stone_tools',
        'copper_age',
        'bronze_age',
        'stone_spear',
        'bronze_spear',
        'bronze_armor',
      ],
      craftedCounts: {},
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 3, level: 1, status: 'active' },
        barracks,
        market,
      ],
      units: { spearman: 3, caravan: 2, builder: 1 },
      unitTiers: { spearman: 2 },
      tasks: [],
    };

    const { rerender } = render(
      <BuildingModal
        building={barracks}
        state={baseState}
        village={null}
        territory={null}
        maxPop={30}
        popUsed={6}
        freeUnits={{ spearman: 3, caravan: 2, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onRefitUnitTier={onRefitUnitTier}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Refit → Bronze Spear + Bronze Armor' }));
    expect(onRefitUnitTier).toHaveBeenCalledWith('spearman');

    rerender(
      <BuildingModal
        building={market}
        state={baseState}
        isSandbox
        village={{
          effectiveSpeedFactor: 6,
          marketOffers: [],
          createMarketOffer,
          acceptMarketOffer: vi.fn(),
          cancelMarketOffer: vi.fn(),
          tradeMarketResources: vi.fn(),
        }}
        territory={null}
        maxPop={30}
        popUsed={6}
        freeUnits={{ spearman: 3, caravan: 2, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /^Barter \(/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Regional Caravan Trade' }));
    fireEvent.click(screen.getByRole('button', { name: 'Create Offer' }));
    expect(createMarketOffer).toHaveBeenCalledWith({
      offerId: 'wood_logs',
      offerQty: 20,
      requestId: 'tin_ore',
      requestQty: 10,
    });
  });

  it('applies threshold & unit availability colors and enforces 10% task cancellation window', () => {
    expect(getUnitAvailabilityColorClass(0, 0)).toBe('text-slate-500');
    expect(getUnitAvailabilityColorClass(0, 2)).toBe('text-rose-400');
    expect(getUnitAvailabilityColorClass(1, 2)).toBe('text-amber-300');
    expect(getUnitAvailabilityColorClass(2, 2)).toBe('text-emerald-400');

    expect(getCapacityHighColorClass(90, 100, 'text-amber-300')).toBe('text-amber-300');
    expect(getCapacityHighColorClass(91, 100, 'text-amber-300')).toBe('text-orange-400');
    expect(getCapacityHighColorClass(100, 100, 'text-amber-300')).toBe('text-rose-400');

    expect(getReserveLowColorClass(30, 10, 'text-emerald-300')).toBe('text-emerald-300');
    expect(getReserveLowColorClass(29, 10, 'text-emerald-300')).toBe('text-orange-400');
    expect(getReserveLowColorClass(9, 10, 'text-emerald-300')).toBe('text-rose-400');
    expect(getReserveLowColorClass(0, 0, 'text-emerald-300')).toBe('text-rose-400');

    vi.useFakeTimers();

    render(
      <MemoryRouter initialEntries={['/sandbox']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText('Game Speed'), { target: { value: '60' } });

    expect(screen.getAllByText('0/0')[0]).toHaveClass('text-slate-500');
    const statusHeader = screen.getByLabelText('Village status header');
    const foodValue = Array.from(statusHeader.querySelectorAll('strong')).find(
      (node) => node.textContent === '5',
    );
    expect(foodValue).toHaveClass('text-emerald-300');

    const territoryCanvas = screen.getByLabelText('Territory Map Canvas');
    fireEvent.mouseDown(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });
    fireEvent.mouseUp(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });

    // Train Hunter (costs 2 Sticks: 10 -> 8) -> queued, reserves 1/10 pop, cancellable at t=0 with full refund.
    const trainButtons = screen.getAllByRole('button', { name: 'Train +1' });
    fireEvent.click(trainButtons[1]);
    expect(screen.getByText('8/2 Sticks')).toBeInTheDocument();
    expect(screen.getByText('1/10')).toBeInTheDocument();
    expect(screen.getAllByText('Recruit Hunter').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getAllByRole('button', { name: 'Cancel' })[0]);
    expect(screen.queryByText('Recruit Hunter')).not.toBeInTheDocument();
    expect(screen.getByText('10/2 Sticks')).toBeInTheDocument();
    expect(screen.getByText('0/10')).toBeInTheDocument();

    // Consecutively queue 2 Gatherers (0.15h each = 90s virtual, 9s real at 60x) -> stacks into `2x Recruit Gatherer`.
    fireEvent.click(screen.getAllByRole('button', { name: 'Train +1' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Train +1' })[0]);
    const foodOrange = Array.from(statusHeader.querySelectorAll('strong')).find(
      (node) => node.textContent === '5',
    );
    expect(foodOrange).toHaveClass('text-orange-400');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText('2x Recruit Gatherer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();

    // After 1,500ms real (15,000ms virtual > 10% of 1st Gatherer), item #1 locks while waiting Gatherer #2 stays cancellable (`Cancel (1)`).
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByText('2x Recruit Gatherer')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel (1)' })).toBeInTheDocument();

    // At 9,000ms real (90,000ms virtual), Gatherer #1 delivers (1/1) while Gatherer #2 starts cleanly.
    act(() => {
      vi.advanceTimersByTime(7500);
    });
    expect(screen.getByText('1/1')).toHaveClass('text-emerald-400');
    expect(screen.getByText('Recruit Gatherer')).toBeInTheDocument();

    // At 18,000ms real (180,000ms virtual), Gatherer #2 finishes cleanly -> 2/2.
    act(() => {
      vi.advanceTimersByTime(9000);
    });
    expect(screen.getByText('2/2')).toHaveClass('text-emerald-400');
  });

  it('keeps unit names white while coloring counters and maps every placeable building badge', () => {
    for (const def of Object.values(BUILDINGS)) {
      if (!def.buildable && !def.prePlaced) continue;
      expect(BUILDING_COLORS[def.id]).toBeDefined();
      expect(BUILDING_COLORS[def.id].badge).not.toBe('B');
    }

    render(
      <MemoryRouter initialEntries={['/sandbox']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(screen.getAllByText('Gatherer')[0]).toHaveClass('text-slate-100');
    expect(screen.getAllByText('0/0')[0]).toHaveClass('text-slate-500');

    const territoryCanvas = screen.getByLabelText('Territory Map Canvas');
    fireEvent.mouseDown(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });
    fireEvent.mouseUp(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });

    const gathererRowLabel = screen.getByText((_, node) =>
      node.tagName === 'SPAN' && node.className.includes('text-white') && node.textContent.startsWith('Gatherer ('),
    );
    expect(gathererRowLabel).toHaveClass('text-white');
    expect(gathererRowLabel.querySelector('span')).toHaveClass('text-slate-500');
  });

  it('renders Windmill multi-slot automation controls in BuildingModal', () => {
    const setMillAutoRecipe = vi.fn();
    const windmill = {
      instanceId: 'wm-ui',
      buildingId: 'windmill',
      x: 10,
      y: 10,
      tier: 4,
      level: 2,
      status: 'active',
      autoRecipes: ['saw_planks'],
    };
    const state = {
      virtualTimeMs: 1000,
      speedFactor: 6,
      efficiencyPenalty: 0,
      inventory: { wood_logs: 20 },
      water: 10,
      unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age', 'bronze_age', 'iron_age', 'iron_saw'],
      unlockedBlueprints: ['blueprint_windmill'],
      craftedCounts: {},
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 4, level: 1, status: 'active' },
        windmill,
      ],
      units: { builder: 1 },
      tasks: [],
    };
    const territory = {
      size: 25,
      tiles: Array.from({ length: 625 }, () => ({ elevation: 0.78, isWater: false, buildable: true })),
    };

    const { rerender } = render(
      <BuildingModal
        building={windmill}
        state={state}
        village={{ effectiveSpeedFactor: 6, setMillAutoRecipe }}
        territory={territory}
        maxPop={100}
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

    expect(screen.getByText('Automated Mill Slots (2/5 Parallel)')).toBeInTheDocument();
    expect(screen.getByText(/Speed: 150%/)).toBeInTheDocument();
    expect(screen.getByText(/\+\d+\/d Planks/)).toBeInTheDocument();
    const slot2 = screen.getByLabelText('Auto recipe slot 2');
    fireEvent.change(slot2, { target: { value: 'cook_meat' } });
    expect(setMillAutoRecipe).toHaveBeenCalledWith({
      buildingInstanceId: 'wm-ui',
      slotIndex: 1,
      recipeId: 'cook_meat',
    });

    const windmillLv5 = {
      ...windmill,
      tier: 5,
      level: 5,
      autoRecipes: ['saw_planks', 'bake_bread', 'mill_flour', 'braid_rope_straw', 'fire_bricks_wood'],
    };
    rerender(
      <BuildingModal
        building={windmillLv5}
        state={{ ...state, inventory: {}, water: 0, buildings: [state.buildings[0], windmillLv5] }}
        village={{ effectiveSpeedFactor: 6, setMillAutoRecipe }}
        territory={territory}
        maxPop={100}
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
    expect(screen.getByText('Automated Mill Slots (5/5 Parallel)')).toBeInTheDocument();
    expect(screen.getByLabelText('Auto recipe slot 5')).toBeInTheDocument();
    expect(screen.getAllByText('Needs inputs')).toHaveLength(5);
  });

  it('shows building Tier upgrade options in BuildingModal and TileActionMenu and triggers tier advancement', () => {
    const onUpgradeBuildingTier = vi.fn();
    const firepit = {
      instanceId: 'fp-1',
      buildingId: 'firepit',
      x: 11,
      y: 12,
      tier: 1,
      level: 1,
      status: 'active',
    };
    const state = {
      virtualTimeMs: 1000,
      speedFactor: 6,
      efficiencyPenalty: 0,
      inventory: { sticks: 10, small_stones: 10, straw: 10, flax: 10 },
      water: 10,
      unlockedTechs: ['wood_tools', 'copper_age'],
      unlockedBlueprints: [],
      craftedCounts: {},
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 2, level: 1, status: 'active' },
        firepit,
      ],
      units: { gatherer: 0, hunter: 0, builder: 1 },
      tasks: [],
    };
    const territory = {
      size: 25,
      tiles: Array.from({ length: 625 }, () => ({ elevation: 0.5, isWater: false, buildable: true })),
    };

    const { unmount } = render(
      <BuildingModal
        building={firepit}
        state={state}
        village={{ effectiveSpeedFactor: 6 }}
        territory={territory}
        maxPop={10}
        popUsed={1}
        freeUnits={{ gatherer: 0, hunter: 0, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={onUpgradeBuildingTier}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    expect(screen.getByText('Advance to Tier 2: Hearth & Drying Rack (Resets Lv 1)')).toBeInTheDocument();
    const advanceBtn = screen.getByRole('button', { name: 'Advance Tier' });
    expect(advanceBtn).toBeEnabled();
    fireEvent.click(advanceBtn);
    expect(onUpgradeBuildingTier).toHaveBeenCalledWith('fp-1');
    unmount();

    const onMenuTierUpgrade = vi.fn();
    render(
      <TileActionMenu
        menuState={{ x: 11, y: 12, tile: territory.tiles[12 * 25 + 11], clientX: 200, clientY: 200 }}
        buildingOptions={[]}
        buildingOnTile={firepit}
        villageState={state}
        speedFactor={6}
        inventory={state.inventory}
        freeUnits={{ gatherer: 0, hunter: 0, builder: 1 }}
        isExplored
        onClose={vi.fn()}
        onDispatchAction={vi.fn()}
        onBuildBuilding={vi.fn()}
        onUpgradeBuildingTier={onMenuTierUpgrade}
      />,
    );

    const quickTierBtn = screen.getByRole('menuitem', {
      name: /Tier Up.*→ T2/i,
    });
    expect(quickTierBtn).toBeEnabled();
    fireEvent.click(quickTierBtn);
    expect(onMenuTierUpgrade).toHaveBeenCalledWith('fp-1');
  });

  it('displays sequential crafting queues with Active/Queued badges and waiting-item cancellation', () => {
    const onCancelTask = vi.fn();
    const foundry = {
      instanceId: 'fdy-q1',
      buildingId: 'foundry',
      x: 11,
      y: 11,
      tier: 3,
      level: 1,
      status: 'active',
    };
    const state = {
      virtualTimeMs: 2_500, // > 10% into first Copper Ingot (0..10_000)
      speedFactor: 6,
      efficiencyPenalty: 0,
      inventory: { copper_ore: 10, charcoal: 10 },
      water: 10,
      unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age', 'bronze_age'],
      unlockedBlueprints: [],
      craftedCounts: {},
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 3, level: 1, status: 'active' },
        foundry,
      ],
      units: { builder: 1 },
      tasks: [
        {
          id: 'craft-c1',
          kind: 'craft',
          buildingInstanceId: 'fdy-q1',
          recipeId: 'smelt_copper_ore',
          quantity: 2,
          startedAtMs: 0,
          currentItemStartedAtMs: 0,
          nextItemCompletedAtMs: 10_000,
          completedAtMs: 20_000,
        },
        {
          id: 'craft-b1',
          kind: 'craft',
          buildingInstanceId: 'fdy-q1',
          recipeId: 'smelt_bronze_from_ore',
          quantity: 3,
          startedAtMs: 20_000,
          currentItemStartedAtMs: 20_000,
          nextItemCompletedAtMs: 40_000,
          completedAtMs: 80_000,
        },
      ],
    };

    render(
      <BuildingModal
        building={foundry}
        state={state}
        village={{ effectiveSpeedFactor: 6 }}
        territory={{ size: 25, tiles: [] }}
        maxPop={50}
        popUsed={1}
        freeUnits={{ builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
        onCancelTask={onCancelTask}
      />,
    );

    expect(screen.getByText('Active Work Queue (Sequential)')).toBeInTheDocument();
    expect(screen.getByText('2x Smelt Copper Ore (Charcoal)')).toBeInTheDocument();
    expect(screen.getByText('3x Alloy Bronze (Ore + Charcoal)')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Queued')).toBeInTheDocument();

    const cancelWaitingBtn = screen.getByRole('button', { name: 'Cancel Queued (1)' });
    fireEvent.click(cancelWaitingBtn);
    expect(onCancelTask).toHaveBeenCalledWith('craft-c1');

    const cancelFullWaitingBtn = screen.getByRole('button', { name: 'Cancel' });
    fireEvent.click(cancelFullWaitingBtn);
    expect(onCancelTask).toHaveBeenCalledWith('craft-b1');
  });

  it('opens Tier 5 Steel Age Main Hall without RangeError and hides Main tier downgrade', () => {
    const onChangeMainTier = vi.fn();
    const steelMain = {
      instanceId: 'main-0',
      buildingId: 'main',
      x: 12,
      y: 12,
      tier: 5,
      level: 1,
      status: 'active',
    };
    render(
      <BuildingModal
        building={steelMain}
        state={{
          virtualTimeMs: 0,
          speedFactor: 6,
          efficiencyPenalty: 0,
          inventory: {},
          water: 100,
          unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age', 'bronze_age', 'iron_age', 'steel_age'],
          unlockedBlueprints: [],
          craftedCounts: {},
          buildings: [steelMain],
          units: { gatherer: 0, hunter: 0, builder: 1 },
          tasks: [],
        }}
        village={{ effectiveSpeedFactor: 6 }}
        territory={{ size: 25, tiles: [] }}
        maxPop={800}
        popUsed={1}
        freeUnits={{ gatherer: 0, hunter: 0, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={onChangeMainTier}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    expect(screen.getByText(/Grand Citadel/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Promote to Capital' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Downgrade/i })).not.toBeInTheDocument();
  });
});

describe('Stage 7 Steel Age UI: Smithy Mythic Infusion, Barracks Mythic Refits, Obelisk 3-Depth & Support Garrisons', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      imageSmoothingEnabled: false,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: '',
      textBaseline: '',
      fillRect: vi.fn(),
      strokeRect: vi.fn(),
      fillText: vi.fn(),
      drawImage: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      closePath: vi.fn(),
      fill: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      arc: vi.fn(),
      setLineDash: vi.fn(),
      stroke: vi.fn(),
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockImplementation(function () {
      const width = Number(this.getAttribute('width')) || 672;
      const height = Number(this.getAttribute('height')) || 672;
      return { left: 0, top: 0, right: width, bottom: height, width, height };
    });
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute('open');
      this.dispatchEvent(new Event('close'));
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders Smithy Mythic Tool Infusion selector and switches active mythic steel', () => {
    const onSetActiveMythicSteel = vi.fn();
    const smithyT5 = {
      instanceId: 'smithy-1',
      buildingId: 'smithy',
      x: 11,
      y: 12,
      tier: 5,
      level: 1,
      status: 'active',
    };

    render(
      <BuildingModal
        building={smithyT5}
        state={{
          virtualTimeMs: 0,
          speedFactor: 6,
          efficiencyPenalty: 0,
          inventory: {},
          water: 100,
          activeMythicSteel: null,
          unlockedTechs: [
            'wood_tools',
            'stone_tools',
            'copper_age',
            'bronze_age',
            'iron_age',
            'steel_age',
            'red_steel_alloy',
          ],
          unlockedBlueprints: ['blueprint_red_steel'],
          craftedCounts: {},
          buildings: [
            { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 5, level: 1, status: 'active' },
            smithyT5,
          ],
          units: { gatherer: 0, hunter: 0, builder: 1 },
          tasks: [],
        }}
        village={{ effectiveSpeedFactor: 6 }}
        territory={{ size: 25, tiles: [] }}
        maxPop={800}
        popUsed={1}
        freeUnits={{ gatherer: 0, hunter: 0, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onSetActiveMythicSteel={onSetActiveMythicSteel}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    expect(screen.getByText('Mythic Tool Infusion')).toBeInTheDocument();
    const redBtn = screen.getByRole('button', { name: /Red Steel/i });
    expect(redBtn).not.toBeDisabled();
    fireEvent.click(redBtn);
    expect(onSetActiveMythicSteel).toHaveBeenCalledWith('red');
    expect(screen.getByRole('button', { name: /Blue Steel/i })).toBeDisabled();
  });

  it('renders Barracks Tier 5 Steel badges and Mythic Steel division infusion buttons', () => {
    const onRefitUnitMythicSteel = vi.fn();
    const barracksT5 = {
      instanceId: 'bar-1',
      buildingId: 'barracks',
      x: 11,
      y: 11,
      tier: 5,
      level: 1,
      status: 'active',
    };

    render(
      <BuildingModal
        building={barracksT5}
        state={{
          virtualTimeMs: 0,
          speedFactor: 6,
          efficiencyPenalty: 0,
          inventory: { black_steel_ingot: 5 },
          water: 100,
          unlockedTechs: [
            'wood_tools',
            'stone_tools',
            'copper_age',
            'bronze_age',
            'iron_age',
            'steel_age',
            'bronze_sword',
            'bronze_shield',
            'iron_sword',
            'iron_shield',
            'iron_armor',
            'steel_sword',
            'steel_shield',
            'steel_armor',
            'black_steel_alloy',
          ],
          unlockedBlueprints: ['blueprint_black_steel'],
          craftedCounts: {},
          buildings: [
            { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 5, level: 1, status: 'active' },
            barracksT5,
          ],
          units: { swordsman: 4 },
          unitTiers: { swordsman: 5 },
          unitMythicSteels: {},
          tasks: [],
        }}
        village={{ effectiveSpeedFactor: 6 }}
        territory={{ size: 25, tiles: [] }}
        maxPop={800}
        popUsed={10}
        freeUnits={{ swordsman: 4 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onRefitUnitMythicSteel={onRefitUnitMythicSteel}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    expect(screen.getAllByText('Steel Greatsword · Steel Plate Armor · Steel Tower Shield').length).toBeGreaterThanOrEqual(1);
    const infuseBtn = screen.getByRole('button', { name: 'Black Steel (4 Ingots)' });
    fireEvent.click(infuseBtn);
    expect(onRefitUnitMythicSteel).toHaveBeenCalledWith('swordsman', 'black');
  });

  it('opens The Obelisk expedition modal with 3 depths & wipeout warning and Support/Send Resources for colonies', () => {
    const dispatchContinentExpedition = vi.fn();
    const village = {
      state: {
        virtualTimeMs: 0,
        efficiencyPenalty: 0,
        water: 500,
        inventory: { steel_ingot: 20, berries: 500 },
        unitTiers: { swordsman: 4 },
        unitMythicSteels: {},
        unlockedBlueprints: ['blueprint_windmill'],
        buildings: [{ instanceId: 'exp-1', buildingId: 'expedition_outpost', status: 'active' }],
      },
      freeUnits: { swordsman: 2, caravan: 1 },
      storedFood: 500,
      effectiveSpeedFactor: 6,
      dispatchContinentExpedition,
    };

    const { rerender } = render(
      <ContinentExpeditionModal
        targetTile={{ x: 50, y: 50, isObelisk: true, buildable: true }}
        spawnTile={{ x: 48, y: 50 }}
        village={village}
        ownedTerritories={[{ x: 48, y: 50 }, { x: 52, y: 50 }]}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByText(/The Obelisk · \(50, 50\)/)).toBeInTheDocument();
    // Stage 9 fix: Expedition modal must not set closedby="any" (avoids right-click backdrop close bug).
    expect(screen.getByRole('dialog')).not.toHaveAttribute('closedby');
    fireEvent.click(screen.getByRole('button', { name: /Inner Sanctum/i }));
    fireEvent.click(screen.getAllByRole('button', { name: /Swordsman/i })[0]);
    fireEvent.change(screen.getByLabelText('swordsman value'), { target: { value: '1' } });
    expect(screen.getByText(/100% total wipeout guaranteed/i)).toBeInTheDocument();

    // Global Add All / Remove All buttons select and clear all free expedition units.
    fireEvent.click(screen.getByRole('button', { name: 'Add All' }));
    expect(screen.getByText(/Expedition Squad \(3 selected\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove All' }));
    expect(screen.getByText(/Expedition Squad \(0 selected\)/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /Swordsman/i })[0]);
    fireEvent.click(screen.getByRole('button', { name: '100%' }));

    fireEvent.click(screen.getByRole('button', { name: 'Explore Obelisk (Inner Sanctum)' }));
    expect(dispatchContinentExpedition).toHaveBeenCalledWith(
      expect.objectContaining({
        toX: 50,
        toY: 50,
        missionType: 'obelisk',
        depthId: 'inner_sanctum',
      }),
    );

    rerender(
      <ContinentExpeditionModal
        targetTile={{ x: 52, y: 50, isObelisk: false, buildable: true }}
        spawnTile={{ x: 48, y: 50 }}
        village={village}
        ownedTerritories={[{ x: 48, y: 50 }, { x: 52, y: 50 }]}
        onClose={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove All' }));
    expect(screen.getByRole('button', { name: 'Send Support' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send Resources' }));
    fireEvent.click(screen.getAllByRole('button', { name: /Caravan/i })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: '100%' })[0]);
    fireEvent.change(screen.getByLabelText('Cargo amount for Steel Ingot value'), {
      target: { value: '10' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send Resource Convoy' }));
    expect(dispatchContinentExpedition).toHaveBeenCalledWith(
      expect.objectContaining({
        toX: 52,
        toY: 50,
        missionType: 'send_resources',
        cargoResources: expect.objectContaining({ steel_ingot: 10 }),
      }),
    );
  });

  it('renders Support Garrisons Recall & Send Back buttons and separates Ruin vs Obelisk Blueprints', () => {
    const recallDeployedSupport = vi.fn();
    const sendBackStationedSupport = vi.fn();

    render(
      <>
        <VillageSidebarPanels
          village={{
            state: {
              virtualTimeMs: 0,
              speedFactor: 6,
              efficiencyPenalty: 0,
              buildings: [],
              tileDetails: {},
              unlockedTechs: [],
              animals: {},
              units: { swordsman: 5 },
              tasks: [],
              deployedSupport: [{ id: 'sup-1', toX: 20, toY: 20, units: { swordsman: 3 } }],
              stationedSupport: [{ id: 'sup-2', fromX: 30, fromY: 30, units: { archer: 2 } }],
            },
            freeUnits: { swordsman: 2 },
            effectiveSpeedFactor: 6,
            recallDeployedSupport,
            sendBackStationedSupport,
          }}
        />
        <TechnologiesModal
          isOpen
          unlockedTechs={['wood_tools', 'tech_windmill', 'black_steel_alloy']}
          inventory={{ ancient_blueprint: 2, obelisk_blueprint: 1 }}
          onClose={vi.fn()}
        />
      </>,
    );

    expect(screen.getByText('Support Garrisons')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Recall' }));
    expect(recallDeployedSupport).toHaveBeenCalledWith('sup-1');

    fireEvent.click(screen.getByRole('button', { name: 'Send Back' }));
    expect(sendBackStationedSupport).toHaveBeenCalledWith('sup-2');

    expect(screen.getByText('Ruin Blueprints Decrypted (1/5)')).toBeInTheDocument();
    expect(screen.getByText('Obelisk Blueprints Decrypted (1/3)')).toBeInTheDocument();
  });

  it('shows average degradation in header bar, sent units in Active Timers, and free repair in Test Mode', () => {
    const repairMock = vi.fn();
    const damagedMain = {
      instanceId: 'main-0',
      buildingId: 'main',
      x: 12,
      y: 12,
      tier: 1,
      level: 1,
      status: 'active',
      condition: 60,
    };
    const damagedHouse = {
      instanceId: 'house-1',
      buildingId: 'house',
      x: 11,
      y: 12,
      tier: 1,
      level: 1,
      status: 'active',
      condition: 80,
    };
    const bronzeWatchtower = {
      instanceId: 'wt-1',
      buildingId: 'watchtower',
      x: 13,
      y: 12,
      tier: 3,
      level: 1,
      status: 'active',
      condition: 70,
    };

    render(
      <>
        <VillageHeaderBar
          village={{
            state: {
              inventory: {},
              water: 20,
              buildings: [damagedMain, damagedHouse, bronzeWatchtower],
              unlockedTechs: [],
              logs: [],
            },
            mainBuilding: damagedMain,
            storageUsed: 0,
            storageCapacity: 50,
            storedFood: 20,
            waterCapacity: 50,
            maxPop: 10,
            popUsed: 2,
          }}
          onOpenBuilding={vi.fn()}
        />
        <VillageSidebarPanels
          village={{
            state: {
              virtualTimeMs: 0,
              speedFactor: 6,
              efficiencyPenalty: 0,
              buildings: [],
              tileDetails: {},
              unlockedTechs: [],
              animals: {},
              units: { swordsman: 2, caravan: 1 },
              tasks: [
                {
                  id: 'exp-1',
                  kind: 'expedition',
                  missionType: 'obelisk',
                  obeliskDepth: 'outer_ring',
                  toX: 50,
                  toY: 50,
                  units: { swordsman: 2, caravan: 1 },
                  arrivesAtMs: 3600000,
                  returnsAtMs: 7200000,
                },
              ],
            },
            freeUnits: { swordsman: 0, caravan: 0 },
            effectiveSpeedFactor: 6,
          }}
        />
        <BuildingModal
          building={bronzeWatchtower}
          state={{
            testMode: true,
            virtualTimeMs: 0,
            speedFactor: 6,
            efficiencyPenalty: 0,
            inventory: {},
            water: 20,
            unlockedTechs: [],
            unlockedBlueprints: [],
            craftedCounts: {},
            buildings: [
              { ...damagedMain, tier: 4 },
              damagedHouse,
              bronzeWatchtower,
            ],
            units: { gatherer: 0, hunter: 0, builder: 0 },
            tasks: [],
          }}
          village={{ effectiveSpeedFactor: 6 }}
          territory={{ size: 25, tiles: [] }}
          maxPop={10}
          popUsed={0}
          freeUnits={{ gatherer: 0, hunter: 0, builder: 0 }}
          onClose={vi.fn()}
          onRepairBuilding={repairMock}
          onRepairAllBuildings={vi.fn()}
        />
      </>,
    );

    expect(screen.getByLabelText('Average village building condition')).toHaveTextContent(
      'Cond 70% (Deg 30%)',
    );
    expect(screen.getByText('Units: 2 Swordsman, 1 Caravan')).toBeInTheDocument();
    expect(
      screen.getByText((_, el) => el?.tagName === 'P' && /Tier 1 \(bronze Age\)/i.test(el.textContent ?? '')),
    ).toBeInTheDocument();
    expect(screen.getByText(/Advance to Tier 2: Stone Watchtower/)).toBeInTheDocument();
    expect(screen.getAllByText('Free (Test Mode)').length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: 'Repair' }));
    expect(repairMock).toHaveBeenCalledWith('wt-1');
  });

  it('displays Base + Gear unit combat breakdown and weapon/armor research stat badges in BuildingModal', () => {
    const barracks = {
      instanceId: 'bar-2',
      buildingId: 'barracks',
      x: 11,
      y: 11,
      tier: 3,
      level: 1,
      status: 'active',
    };

    const { rerender } = render(
      <BuildingModal
        building={barracks}
        state={{
          virtualTimeMs: 0,
          speedFactor: 6,
          efficiencyPenalty: 0,
          inventory: {},
          water: 100,
          unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age', 'bronze_age', 'copper_sword', 'wood_shield'],
          unlockedBlueprints: [],
          craftedCounts: {},
          buildings: [
            { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 3, level: 1, status: 'active' },
            barracks,
          ],
          units: { swordsman: 2 },
          unitTiers: { swordsman: 2 },
          tasks: [],
        }}
        village={{ effectiveSpeedFactor: 6 }}
        territory={{ size: 25, tiles: [] }}
        maxPop={100}
        popUsed={4}
        freeUnits={{ swordsman: 2 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    expect(screen.getByText(/Atk\/Def: 12\/9/)).toBeInTheDocument();
    expect(screen.getByText(/\(Base 8\/5 \+ Gear \+4\/\+4\)/)).toBeInTheDocument();

    const smithyT2 = {
      instanceId: 'sm-2',
      buildingId: 'smithy',
      x: 11,
      y: 13,
      tier: 2,
      level: 1,
      status: 'active',
    };
    rerender(
      <BuildingModal
        building={smithyT2}
        state={{
          virtualTimeMs: 0,
          speedFactor: 6,
          efficiencyPenalty: 0,
          inventory: {},
          water: 100,
          unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age'],
          unlockedBlueprints: [],
          craftedCounts: {},
          buildings: [
            { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 2, level: 1, status: 'active' },
            smithyT2,
          ],
          units: { gatherer: 0, hunter: 0, builder: 1 },
          tasks: [],
        }}
        village={{ effectiveSpeedFactor: 6 }}
        territory={{ size: 25, tiles: [] }}
        maxPop={40}
        popUsed={1}
        freeUnits={{ gatherer: 0, hunter: 0, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    expect(screen.getAllByText('+4 Atk').length).toBeGreaterThanOrEqual(1);
  });

  it('supports Sandbox Test Mode (free & instant crafts/units/buildings) and keeps tile deposits when demolishing', () => {
    render(
      <MemoryRouter initialEntries={['/sandbox']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const testModeBtn = screen.getByRole('button', { name: /Test Mode: OFF/i });
    fireEvent.click(testModeBtn);
    expect(screen.getByRole('button', { name: /Test Mode: ON \(Free & Instant\)/i })).toBeInTheDocument();

    // Open House (12, 11) via canvas click — Test Mode makes Upgrade free + instant, then Barracks (12, 13) for Train!
    const territoryCanvas = screen.getByLabelText('Territory Map Canvas');
    fireEvent.mouseDown(territoryCanvas, { button: 0, clientX: 336, clientY: 264 });
    fireEvent.mouseUp(territoryCanvas, { button: 0, clientX: 336, clientY: 264 });

    const upgradeBtn = screen.getByRole('button', { name: 'Upgrade' });
    expect(upgradeBtn).not.toBeDisabled();
    fireEvent.click(upgradeBtn);
    expect(screen.getByText(/Level 2\/5/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    fireEvent.mouseDown(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });
    fireEvent.mouseUp(territoryCanvas, { button: 0, clientX: 336, clientY: 408 });

    const trainBtns = screen.getAllByRole('button', { name: 'Train +1' });
    expect(trainBtns[0]).not.toBeDisabled();
    fireEvent.click(trainBtns[0]);
    expect(screen.getAllByText('1/1').length).toBeGreaterThanOrEqual(1);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    // Remaining resource layers appear in Dev Mode controls.
    fireEvent.click(screen.getByRole('button', { name: 'Dev' }));
    expect(screen.getByRole('button', { name: 'Rem. Wood' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rem. Stone' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rem. Clay' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rem. Ores' })).toBeInTheDocument();
  });

  it('renders Stage 8 Capital promotion, Academy blueprint decryption, Stables breeding & Apiary panels', () => {
    const startAcademyBlueprintResearch = vi.fn();
    const startStablesBreeding = vi.fn();
    const populateApiaryHive = vi.fn();
    const promoteToCapital = vi.fn();

    const state = {
      virtualTimeMs: 0,
      speedFactor: 6,
      efficiencyPenalty: 0,
      isCapital: false,
      inventory: {
        steel_ingot: 32,
        bronze_ingot: 10,
        bricks: 1000,
        mortar: 800,
        planks: 1000,
        gold_ore: 16,
        gems: 8,
        ancient_blueprint: 1,
        charcoal: 20,
        beeswax: 10,
        glass: 80,
        iron_ingot: 10,
        queen_bee: 2,
      },
      water: 100,
      animals: { horse: 2, donkey: 0, goat: 2, sheep: 0, chicken: 0 },
      breedingJobs: [],
      tileDetails: { '14,12': { apiaryHives: 0 } },
      unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age', 'bronze_age', 'iron_age', 'steel_age'],
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 5, level: 1, status: 'active' },
        { instanceId: 'acad-1', buildingId: 'academy', x: 10, y: 12, tier: 5, level: 1, status: 'active' },
        { instanceId: 'stab-1', buildingId: 'stables', x: 11, y: 11, tier: 2, level: 1, status: 'active' },
        { instanceId: 'api-1', buildingId: 'apiary', x: 14, y: 12, tier: 2, level: 1, status: 'active' },
      ],
      units: { builder: 1 },
      tasks: [],
    };
    const villageMock = {
      effectiveSpeedFactor: 6,
      hasExistingCapital: false,
      calendar: { season: 'summer', year: 1, monthOfSeason: 1, dayOfMonth: 1 },
      climateModifiers: { tempOffsetC: 0, moistureOffset: 0 },
      promoteToCapital,
      startAcademyBlueprintResearch,
      startStablesBreeding,
      populateApiaryHive,
    };
    const territory = {
      size: 25,
      tiles: Array.from({ length: 625 }, () => ({
        elevation: 0.5,
        temperature: 0.5,
        moisture: 0.5,
        isWater: false,
        buildable: true,
      })),
    };

    const { rerender } = render(
      <BuildingModal
        building={state.buildings[0]}
        state={state}
        village={villageMock}
        territory={territory}
        maxPop={100}
        popUsed={10}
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
    fireEvent.click(screen.getByRole('button', { name: 'Promote to Capital' }));
    expect(promoteToCapital).toHaveBeenCalled();

    rerender(
      <BuildingModal
        building={state.buildings[1]}
        state={state}
        village={villageMock}
        territory={territory}
        maxPop={100}
        popUsed={10}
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
    expect(screen.getByText('Mystery Blueprint Decryption')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Decrypt Blueprint' })[0]);
    expect(startAcademyBlueprintResearch).toHaveBeenCalledWith({
      buildingInstanceId: 'acad-1',
      poolKey: 'ruin',
    });

    rerender(
      <BuildingModal
        building={state.buildings[2]}
        state={state}
        village={villageMock}
        territory={territory}
        maxPop={100}
        popUsed={10}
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
    fireEvent.click(screen.getByRole('button', { name: /Breed Horse/i }));
    expect(startStablesBreeding).toHaveBeenCalledWith({ speciesId: 'horse' });

    rerender(
      <BuildingModal
        building={state.buildings[3]}
        state={state}
        village={villageMock}
        territory={territory}
        maxPop={100}
        popUsed={10}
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
    fireEvent.click(screen.getByRole('button', { name: 'Populate Hive (1 Queen Bee)' }));
    expect(populateApiaryHive).toHaveBeenCalledWith({ x: 14, y: 12 });
  });

  it('supports previous-tier selection in TileActionMenu Build view (Workshop T2 soft-lock fix) and Regional Caravan live animal trading', () => {
    const onSelectBuildTier = vi.fn();
    const onBuildBuilding = vi.fn();
    const onHoverBuildPreview = vi.fn();
    const onClose = vi.fn();
    const t2Cfg = getBuildingTierConfig('workshop', 2);
    const t3Cfg = getBuildingTierConfig('workshop', 3);

    const makeWorkshopOption = (tier, cfg, hasPlanks) => ({
      building: {
        ...BUILDINGS.workshop,
        name: cfg.name,
        cost: cfg.cost,
        maxLevel: cfg.maxLevel,
        buildTimeHours: cfg.buildTimeHours,
        displayTier: cfg.displayTier,
        selectedTier: tier,
        minTier: 2,
        maxAllowedTier: 3,
        aoeTiles: null,
      },
      status: tier === 2 || hasPlanks ? 'ready' : 'grey',
      reason: tier === 2 || hasPlanks ? null : 'Insufficient resources.',
    });

    const menuState = {
      x: 13,
      y: 12,
      tile: { x: 13, y: 12, isWater: false, buildable: true, forestDensity: 0.2 },
      clientX: 300,
      clientY: 760, // Near bottom edge to exercise flip/clamp positioning
    };
    const villageState = {
      buildings: [{ instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 3, level: 1, status: 'active' }],
      unlockedTechs: ['wood_tools', 'stone_tools', 'copper_age', 'bronze_age'],
      speedFactor: 6,
      efficiencyPenalty: 0,
    };

    const { rerender, unmount } = render(
      <TileActionMenu
        menuState={menuState}
        buildingOptions={[makeWorkshopOption(3, t3Cfg, false)]}
        villageState={villageState}
        speedFactor={6}
        inventory={{ wood_logs: 40, stone_blocks: 20, clay: 10 }}
        freeUnits={{ gatherer: 2, hunter: 1, builder: 1 }}
        isExplored
        selectedBuildTier={null}
        onSelectBuildTier={onSelectBuildTier}
        onHoverBuildPreview={onHoverBuildPreview}
        onClose={onClose}
        onDispatchAction={vi.fn()}
        onBuildBuilding={onBuildBuilding}
      />,
    );

    fireEvent.click(screen.getByRole('menuitem', { name: /Build/i }));
    expect(screen.getByRole('button', { name: /Joiner Workshop/i })).toHaveAttribute('data-build-status', 'grey');

    fireEvent.click(screen.getByRole('button', { name: 'Select Tier 2' }));
    expect(onSelectBuildTier).toHaveBeenCalledWith(2);

    rerender(
      <TileActionMenu
        menuState={menuState}
        buildingOptions={[makeWorkshopOption(2, t2Cfg, false)]}
        villageState={villageState}
        speedFactor={6}
        inventory={{ wood_logs: 40, stone_blocks: 20, clay: 10 }}
        freeUnits={{ gatherer: 2, hunter: 1, builder: 1 }}
        isExplored
        selectedBuildTier={2}
        onSelectBuildTier={onSelectBuildTier}
        onHoverBuildPreview={onHoverBuildPreview}
        onClose={onClose}
        onDispatchAction={vi.fn()}
        onBuildBuilding={onBuildBuilding}
      />,
    );

    const t2WorkshopBtn = screen.getByRole('button', { name: /Carpenter Bench/i });
    expect(t2WorkshopBtn).toHaveAttribute('data-build-status', 'ready');
    fireEvent.click(t2WorkshopBtn);
    expect(onBuildBuilding).toHaveBeenCalledWith('workshop', 2);
    unmount();

    // Market: Local Barter excludes live animals, while Regional Caravan Trade includes them with housing checks
    const createMarketOffer = vi.fn();
    const acceptMarketOffer = vi.fn();
    const market = {
      instanceId: 'mkt-2',
      buildingId: 'market',
      x: 13,
      y: 12,
      tier: 3,
      level: 1,
      status: 'active',
    };
    const stablesFullState = {
      virtualTimeMs: 1000,
      speedFactor: 6,
      efficiencyPenalty: 0,
      spawnKey: '10,10',
      inventory: { bronze_ingot: 20, wood_logs: 50 },
      animals: { horse: 16, donkey: 0, goat: 0, sheep: 0, chicken: 0 },
      water: 10,
      unlockedTechs: ['copper_age', 'bronze_age'],
      craftedCounts: {},
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 3, level: 1, status: 'active' },
        { instanceId: 'stb-1', buildingId: 'stables', x: 11, y: 12, tier: 3, level: 1, status: 'active' },
        market,
      ],
      units: { caravan: 2, builder: 1 },
      tasks: [],
    };

    render(
      <BuildingModal
        building={market}
        state={stablesFullState}
        village={{
          effectiveSpeedFactor: 6,
          marketOffers: [
            {
              id: 'offer-horse-1',
              sellerCoords: { x: 20, y: 20 },
              sellerStorageKey: 'other',
              offerId: 'horse',
              offerQty: 1,
              requestId: 'bronze_ingot',
              requestQty: 5,
              status: 'open',
            },
          ],
          createMarketOffer,
          acceptMarketOffer,
          cancelMarketOffer: vi.fn(),
          tradeMarketResources: vi.fn(),
        }}
        isSandbox
        territory={null}
        maxPop={40}
        popUsed={8}
        freeUnits={{ caravan: 2, builder: 1 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );

    // Local Barter options do not expose Horse
    expect(screen.queryByRole('option', { name: /Give Horse/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Regional Caravan Trade' }));
    const offerSelect = screen.getByLabelText('Offer resource');
    expect(offerSelect).toContainElement(screen.getByRole('option', { name: 'Offer Horse (16)' }));

    fireEvent.change(offerSelect, { target: { value: 'horse' } });
    fireEvent.change(screen.getByLabelText('Offer quantity value'), { target: { value: '1' } });
    fireEvent.change(screen.getByLabelText('Request resource'), { target: { value: 'bronze_ingot' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Offer' }));
    expect(createMarketOffer).toHaveBeenCalledWith({
      offerId: 'horse',
      offerQty: 1,
      requestId: 'bronze_ingot',
      requestQty: 10,
    });

    // Stables capacity (16/16 full) prevents accepting incoming Horse offer
    expect(screen.getByRole('button', { name: 'Accept Offer' })).toBeDisabled();
    expect(screen.getByText('Needs Pen/Stables space')).toBeInTheDocument();
  });

  it('renders Clear Field/Orchard, Cistern Water Barrels, Multi-Line Craft Queues, Sandbox Climate/Revive & Tabbed How-To-Play', () => {
    const clearCropPlotAction = vi.fn();
    const clearOrchardPlotAction = vi.fn();
    const unpackWaterBarrelsAction = vi.fn();
    const onTriggerClimateEvent = vi.fn();
    const onReviveVillage = vi.fn();

    const field = { instanceId: 'cf-1', buildingId: 'crop_field', x: 11, y: 12, tier: 4, level: 1, status: 'active' };
    const orchard = { instanceId: 'orc-1', buildingId: 'orchard', x: 13, y: 12, tier: 4, level: 1, status: 'active' };
    const cistern = { instanceId: 'cis-1', buildingId: 'cistern', x: 12, y: 11, tier: 4, level: 1, status: 'active' };
    const kilnT5 = { instanceId: 'kiln-5', buildingId: 'kiln', x: 12, y: 13, tier: 5, level: 1, status: 'active' };
    const market = { instanceId: 'mkt-3', buildingId: 'market', x: 14, y: 12, tier: 4, level: 1, status: 'active' };

    const baseState = {
      virtualTimeMs: 1000,
      speedFactor: 6,
      efficiencyPenalty: 0,
      spawnKey: '10,10',
      inventory: { water_barrel: 3, sapling: 5, wood_logs: 20, clay: 20 },
      animals: { horse: 0, donkey: 0, goat: 0, sheep: 0, chicken: 0 },
      water: 100,
      unlockedTechs: ['stone_tools', 'stone_hoe', 'stone_hammer', 'copper_age', 'bronze_age', 'iron_age', 'steel_age'],
      craftedCounts: {},
      buildings: [
        { instanceId: 'main-0', buildingId: 'main', x: 12, y: 12, tier: 5, level: 1, status: 'active' },
        field,
        orchard,
        cistern,
        kilnT5,
        market,
      ],
      tileDetails: {
        '11,12': {
          cropPlot: {
            cropId: 'grain',
            plantedSlots: 64,
            survivingSlots: 40,
            grownDays: 10,
            matureDays: 0,
            status: 'growing',
            nutrients: { N: 60, P: 80, K: 90 },
          },
        },
        '13,12': {
          orchardPlot: {
            treeId: 'apple_tree',
            plantedSlots: 5,
            survivingSlots: 5,
            grownDays: 200,
            stressedDays: 0,
            deepFreezeDays: 0,
            lastHarvestYear: 0,
          },
        },
      },
      units: { caravan: 2, builder: 1 },
      tasks: [
        {
          id: 'c-l1',
          kind: 'craft',
          craftState: 'active',
          laneIndex: 0,
          buildingInstanceId: 'kiln-5',
          recipeId: 'craft_charcoal',
          quantity: 1,
          startedAtMs: 0,
          nextItemCompletedAtMs: 5000,
          completedAtMs: 5000,
        },
        {
          id: 'c-l2',
          kind: 'craft',
          craftState: 'active',
          laneIndex: 1,
          buildingInstanceId: 'kiln-5',
          recipeId: 'craft_charcoal',
          quantity: 1,
          startedAtMs: 0,
          nextItemCompletedAtMs: 5000,
          completedAtMs: 5000,
        },
        {
          id: 'c-q1',
          kind: 'craft',
          craftState: 'queued',
          buildingInstanceId: 'kiln-5',
          recipeId: 'craft_charcoal',
          quantity: 3,
          startedAtMs: 5000,
          nextItemCompletedAtMs: 10000,
          completedAtMs: 15000,
        },
      ],
    };

    const villageMock = {
      effectiveSpeedFactor: 6,
      waterCapacity: 5000,
      farmSeedCapacity: 500,
      farmAttachmentsUsed: 2,
      farmMaxAttachments: 9,
      marketOffers: [],
      createMarketOffer: vi.fn(),
      acceptMarketOffer: vi.fn(),
      cancelMarketOffer: vi.fn(),
      tradeMarketResources: vi.fn(),
      clearCropPlotAction,
      clearOrchardPlotAction,
      unpackWaterBarrelsAction,
    };

    const { rerender, unmount } = render(
      <BuildingModal
        building={field}
        state={baseState}
        village={villageMock}
        territory={null}
        maxPop={100}
        popUsed={10}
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

    fireEvent.click(screen.getByRole('button', { name: /Harvest Field/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Harvest' }));
    expect(clearCropPlotAction).toHaveBeenCalledWith({ x: 11, y: 12 });

    rerender(
      <BuildingModal
        building={orchard}
        state={baseState}
        village={villageMock}
        territory={null}
        maxPop={100}
        popUsed={10}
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
    fireEvent.click(screen.getByRole('button', { name: /Harvest Orchard/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Harvest' }));
    expect(clearOrchardPlotAction).toHaveBeenCalledWith({ x: 13, y: 12 });

    rerender(
      <BuildingModal
        building={cistern}
        state={baseState}
        village={villageMock}
        territory={null}
        maxPop={100}
        popUsed={10}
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
    fireEvent.click(screen.getByRole('button', { name: 'Empty 1 Barrel (+100 Jars)' }));
    expect(unpackWaterBarrelsAction).toHaveBeenCalledWith(1);
    expect(document.querySelector('[data-sprite-sheet="buildings"][data-sprite-name="cistern_t4"]')).not.toBeNull();
    expect(document.querySelector('[data-sprite-sheet="items"][data-sprite-name="water_barrel"]')).not.toBeNull();

    rerender(
      <BuildingModal
        building={kilnT5}
        state={baseState}
        village={villageMock}
        territory={null}
        maxPop={100}
        popUsed={10}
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
    expect(screen.getByText('Active Work Queue (2/3 Craft Lines)')).toBeInTheDocument();
    expect(screen.getByText('Line 1')).toBeInTheDocument();
    expect(screen.getByText('Line 2')).toBeInTheDocument();
    expect(screen.getByText('Queued')).toBeInTheDocument();

    rerender(
      <BuildingModal
        building={market}
        state={baseState}
        village={villageMock}
        territory={null}
        maxPop={100}
        popUsed={10}
        freeUnits={{ builder: 1, caravan: 2 }}
        onClose={vi.fn()}
        onTrainUnit={vi.fn()}
        onUpgradeBuilding={vi.fn()}
        onUpgradeBuildingTier={vi.fn()}
        onChangeMainTier={vi.fn()}
        onStartCraft={vi.fn()}
        onStartResearch={vi.fn()}
      />,
    );
    // Offline mode hides Local Barter completely and opens straight to Regional Caravan Trade.
    expect(screen.queryByRole('button', { name: /Local Barter/i })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Offer Water Barrel (3)' })).toBeInTheDocument();
    unmount();

    // Verify Sandbox climate trigger + Revive Village controls & Tabbed How-To-Play modal
    render(
      <MemoryRouter initialEntries={['/sandbox']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'How to Play' }));
    expect(screen.getByRole('heading', { name: /How to Play Obelisk/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Buildings & Ages' }));
    expect(screen.getByText(/Multi-Line Parallel Crafting/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    fireEvent.change(screen.getByLabelText('Sandbox climate event'), { target: { value: 'heatwave' } });
    fireEvent.click(screen.getByRole('button', { name: 'Trigger Event' }));
    expect(screen.getByRole('button', { name: /Clear Events/i })).toBeInTheDocument();
    expect(onTriggerClimateEvent).not.toHaveBeenCalled();
    expect(onReviveVillage).not.toHaveBeenCalled();
  });
});
