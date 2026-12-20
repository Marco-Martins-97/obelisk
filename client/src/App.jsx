import { useEffect, useMemo, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import {
  BUILDING_DEGRADATION_GRACE_DAYS,
  BUILDINGS,
  DEFAULT_CONTINENT_SIZE,
  DEFAULT_TERRITORY_SIZE,
  RESOURCES,
  ROCK_TYPES,
  SAVE_STORAGE_VERSION,
  buildProspectionReport,
  generateContinent,
  generateTerritory,
  getAmbientTemperatureCelsius,
  getWorldTileContext,
  pickStarterSpawnTile,
} from '@obelisk/shared';
import BuildingModal from './components/BuildingModal.jsx';
import ContinentCanvas from './components/ContinentCanvas.jsx';
import ContinentExpeditionModal from './components/ContinentExpeditionModal.jsx';
import MapControls from './components/MapControls.jsx';
import TerritoryCanvas from './components/TerritoryCanvas.jsx';
import TileActionMenu from './components/TileActionMenu.jsx';
import TileInspector from './components/TileInspector.jsx';
import TopNavbar from './components/TopNavbar.jsx';
import {
  StockpileModal,
  TechnologiesModal,
  VillageHeaderBar,
  VillageLogModal,
  VillageSidebarPanels,
} from './components/VillageHud.jsx';
import { createInitialVillageState, useStoneAgeVillage } from './hooks/useStoneAgeVillage.js';
import {
  ACTIVE_USERNAME_STORAGE_KEY,
  DEFAULT_USERNAME,
  loadOtherContinentVillages,
  sanitizeUsername,
} from './utils/continentVillages.js';

/** Loads the persisted active username from `localStorage` (`'User'` default). */
function loadActiveUsername() {
  try {
    return sanitizeUsername(window.localStorage.getItem(ACTIVE_USERNAME_STORAGE_KEY) || DEFAULT_USERNAME);
  } catch {
    return DEFAULT_USERNAME;
  }
}

/** Saves the active player username cleanly to `localStorage`. */
function saveActiveUsername(name) {
  try {
    window.localStorage.setItem(ACTIVE_USERNAME_STORAGE_KEY, sanitizeUsername(name));
  } catch {
    // Ignore storage errors cleanly.
  }
}

const DEFAULT_SANDBOX_CONFIG = {
  seed: 'obelisk-alpha',
  continentSize: DEFAULT_CONTINENT_SIZE,
  territorySize: DEFAULT_TERRITORY_SIZE,
  viewMode: 'gameplay',
  devLayer: 'biome',
  highlightUnbuildable: false,
  showObelisk: true,
  showFog: true,
};

const SANDBOX_CONFIG_STORAGE_KEY = `obelisk_sandbox_config_${SAVE_STORAGE_VERSION}`;

/**
 * Patches an existing territory snapshot in `localStorage` atomically and returns whether it succeeded.
 *
 * @param {string} targetKey - LocalStorage key for the target territory.
 * @param {(prev: object) => object | null} updater - Pure snapshot transform callback.
 * @returns {boolean} True when patched successfully.
 */
function patchTerritoryStorage(targetKey, updater) {
  if (!targetKey) return false;
  try {
    const raw = window.localStorage.getItem(targetKey);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    const next = updater(parsed);
    if (!next) return false;
    window.localStorage.setItem(targetKey, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads saved Sandbox generator/layer preferences from `localStorage`.
 *
 * @returns {object} Sandbox configuration defaults merged with saved entries.
 */
function loadSandboxConfig() {
  try {
    const raw = window.localStorage.getItem(SANDBOX_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_SANDBOX_CONFIG;
    return { ...DEFAULT_SANDBOX_CONFIG, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_SANDBOX_CONFIG;
  }
}

/** Loads previously abandoned Continent coordinates persisted under `key`. */
function loadAbandonedVillages(key) {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Saves abandoned Continent coordinates cleanly under `key`. */
function saveAbandonedVillages(key, list) {
  try {
    window.localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Ignore quota or disabled storage cleanly.
  }
}

/** Reads whether any owned territory (other than `activeCoords`) is already a promoted Capital. */
function checkExistingCapitalInStorage(ownedTerritories, activeCoords, getStorageKey) {
  for (const t of ownedTerritories ?? []) {
    if (t.x === activeCoords.x && t.y === activeCoords.y) continue;
    try {
      const raw = window.localStorage.getItem(getStorageKey(t.x, t.y));
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed?.isCapital) return true;
    } catch {
      // Ignore malformed saves cleanly.
    }
  }
  return false;
}

/** Reads saved mainTier values for abandoned villages so Bandit power scales accurately. */
function loadAbandonedTiers(abandonedCoords, getStorageKey) {
  const tiers = {};
  for (const c of abandonedCoords ?? []) {
    try {
      const raw = window.localStorage.getItem(getStorageKey(c.x, c.y));
      if (raw) {
        const parsed = JSON.parse(raw);
        const main = parsed?.buildings?.find((b) => b.buildingId === 'main');
        tiers[`${c.x},${c.y}`] = main?.tier ?? 2;
      }
    } catch {
      // Fallback to tier 2.
    }
  }
  return tiers;
}

/**
 * Creates cross-settlement localStorage transfer callbacks for Support Garrisons and Resource Convoys.
 *
 * @param {(x: number, y: number) => string} getKeyFn - Resolves target territory storageKey by coordinates.
 * @returns {object} Callback bundle wired into `useStoneAgeVillage`.
 */
function createSettlementTransferCallbacks(getKeyFn) {
  return {
    onSupportArrive: ({ id, fromX, fromY, toX, toY, units, unitTiers, unitMythicSteels }) => {
      patchTerritoryStorage(getKeyFn(toX, toY), (parsed) => {
        const existing = Array.isArray(parsed.stationedSupport) ? parsed.stationedSupport : [];
        if (existing.some((s) => s.id === id)) return parsed;
        return {
          ...parsed,
          stationedSupport: [
            ...existing,
            { id, fromX, fromY, units, unitTiers, unitMythicSteels },
          ],
          logs: [
            `Allied support garrison arrived from (${fromX}, ${fromY}).`,
            ...(parsed.logs ?? []),
          ].slice(0, 24),
        };
      });
    },
    onResourcesArrive: ({ fromX, fromY, toX, toY, cargoResources }) => {
      patchTerritoryStorage(getKeyFn(toX, toY), (parsed) => {
        const nextInv = { ...(parsed.inventory ?? {}) };
        for (const [resId, qty] of Object.entries(cargoResources ?? {})) {
          if (qty > 0) nextInv[resId] = (nextInv[resId] ?? 0) + qty;
        }
        const summary = Object.entries(cargoResources ?? {})
          .map(([id, q]) => `+${q} ${RESOURCES[id]?.name ?? id}`)
          .join(', ');
        return {
          ...parsed,
          inventory: nextInv,
          logs: [
            `Received supply convoy from (${fromX}, ${fromY}): ${summary}.`,
            ...(parsed.logs ?? []),
          ].slice(0, 24),
        };
      });
    },
    onRecallSupportFromTarget: ({ supportId, fromX, fromY, toX, toY }) => {
      patchTerritoryStorage(getKeyFn(toX, toY), (parsed) => ({
        ...parsed,
        stationedSupport: (parsed.stationedSupport ?? []).filter((s) => s.id !== supportId),
        logs: [
          `Support from (${fromX}, ${fromY}) was recalled home.`,
          ...(parsed.logs ?? []),
        ].slice(0, 24),
      }));
    },
    onSendBackSupportToOrigin: ({ supportId, fromX, fromY, toX, toY, units, oneWayMs }) => {
      patchTerritoryStorage(getKeyFn(fromX, fromY), (parsed) => {
        const curClock = parsed.virtualTimeMs ?? 0;
        const seq = parsed.nextSeq ?? 1;
        const returnsAtMs = curClock + Math.max(0, oneWayMs ?? 0);
        return {
          ...parsed,
          nextSeq: seq + 1,
          deployedSupport: (parsed.deployedSupport ?? []).filter((s) => s.id !== supportId),
          tasks: [
            ...(parsed.tasks ?? []),
            {
              id: `supret-${seq}`,
              kind: 'support_return',
              supportId,
              units: { ...(units ?? {}) },
              toX,
              toY,
              startedAtMs: curClock,
              arrivesAtMs: returnsAtMs,
              completedAtMs: returnsAtMs,
              returnsAtMs,
              resolvedReturn: false,
            },
          ],
          logs: [
            `Support at (${toX}, ${toY}) was sent back and is returning home.`,
            ...(parsed.logs ?? []),
          ].slice(0, 24),
        };
      });
    },
  };
}

/**
 * Shared playable Stone Age workspace parameterized for either Online (`/`) or Sandbox (`/sandbox`).
 * Online hides all dev telemetry and tile info (`coordsOnlyTooltip`), whereas Sandbox mounts
 * terrain heatmaps, inspector metadata, and optional Fog of War controls.
 *
 * @param {object} props
 * @param {'online' | 'sandbox'} props.mode
 * @param {string} props.storageKey
 * @param {string} props.seed
 * @param {object} props.continent
 * @param {object} props.spawnTile
 * @param {object} props.selectedTile
 * @param {object} props.territory
 * @param {number} props.territorySize
 * @param {'gameplay' | 'dev'} props.viewMode
 * @param {string} props.devLayer
 * @param {boolean} props.highlightUnbuildable
 * @param {boolean} props.showObelisk
 * @param {boolean} props.showFog
 * @param {object | null} props.hoveredSubTile
 * @param {(tile: object | null) => void} props.onHoverSubTile
 * @param {(coords: { x: number, y: number }) => void} [props.onSelectContinentTile]
 * @param {import('react').ReactNode} [props.topControls]
 * @returns {import('react').JSX.Element}
 */
function PlayableVillageWorkspace({
  mode,
  username = DEFAULT_USERNAME,
  onChangeUsername = null,
  storageKey,
  seed,
  continent,
  spawnTile,
  selectedTile,
  territory,
  viewMode,
  devLayer,
  highlightUnbuildable,
  showObelisk,
  showFog,
  hoveredSubTile,
  onHoverSubTile,
  onSelectContinentTile,
  abandonedCoords = [],
  abandonedTiers = {},
  ownedTerritories = [],
  otherVillages = [],
  onSelectTerritory = null,
  marketStorageKey = null,
  techStorageKey = null,
  hasExistingCapital = false,
  onColonizeComplete = null,
  onConquerComplete = null,
  onSupportArrive = null,
  onResourcesArrive = null,
  onRecallSupportFromTarget = null,
  onSendBackSupportToOrigin = null,
  onStartNewVillage = null,
  onReviveVillage = null,
  topControls = null,
}) {
  const isOnline = mode === 'online';
  const village = useStoneAgeVillage({
    storageKey,
    seed,
    spawnTile,
    continentSize: continent.size,
    territory,
    continent,
    fixedSpeedFactor: isOnline ? 6 : null,
    marketStorageKey,
    techStorageKey,
    username,
    isSandbox: !isOnline,
    hasExistingCapital,
    onColonizeComplete,
    onConquerComplete,
    onSupportArrive,
    onResourcesArrive,
    onRecallSupportFromTarget,
    onSendBackSupportToOrigin,
  });

  const villageWithCapitalFlag = useMemo(
    () => ({ ...village, hasExistingCapital, isSandbox: !isOnline, username }),
    [village, hasExistingCapital, isOnline, username],
  );

  const [selectedBuildingId, setSelectedBuildingId] = useState(null);
  const [tileMenu, setTileMenu] = useState(null);
  const [selectedBuildTier, setSelectedBuildTier] = useState(null);
  const [hoveredBuildPreview, setHoveredBuildPreview] = useState(null);
  const [continentMenuTile, setContinentMenuTile] = useState(null);
  const [activeMapView, setActiveMapView] = useState('territory');
  const [activeHudModal, setActiveHudModal] = useState(null);
  const [marketPreselectedItem, setMarketPreselectedItem] = useState(null);
  const [sendPreselectedCargo, setSendPreselectedCargo] = useState(null);

  const handleOpenMarketWithItem = (resourceId, qty = 1) => {
    const marketBuilding = village.state.buildings.find(
      (b) => b.buildingId === 'market' && b.status === 'active',
    );
    if (!marketBuilding) return;
    setActiveHudModal(null);
    setMarketPreselectedItem({ resourceId, qty, nonce: Date.now() });
    setSelectedBuildingId(marketBuilding.instanceId);
  };

  const handleOpenSendCargoToColony = ({ targetCoords, resourceId, qty }) => {
    const targetTile = continent.tiles?.[targetCoords.y * continent.size + targetCoords.x];
    if (!targetTile) return;
    setActiveHudModal(null);
    setSendPreselectedCargo({ resourceId, qty, nonce: Date.now() });
    setContinentMenuTile(targetTile);
  };

  const selectedBuilding =
    village.state.buildings.find((b) => b.instanceId === selectedBuildingId) ?? null;

  const menuTile = tileMenu
    ? territory.tiles[tileMenu.y * territory.size + tileMenu.x]
    : null;
  const buildingOnMenuTile = tileMenu
    ? (village.state.buildings.find((b) => b.x === tileMenu.x && b.y === tileMenu.y) ?? null)
    : null;
  const menuBuildingOptions = tileMenu
    ? village.evaluateBuildingOptions(tileMenu.x, tileMenu.y, selectedBuildTier)
    : [];
  const activeAoePreview = hoveredBuildPreview
    ? hoveredBuildPreview
    : buildingOnMenuTile && BUILDINGS[buildingOnMenuTile.buildingId]?.aoeByTier
      ? {
          buildingId: buildingOnMenuTile.buildingId,
          tier: buildingOnMenuTile.tier ?? BUILDINGS[buildingOnMenuTile.buildingId].tier,
          x: buildingOnMenuTile.x,
          y: buildingOnMenuTile.y,
          mode: 'existing',
        }
      : selectedBuilding && BUILDINGS[selectedBuilding.buildingId]?.aoeByTier
        ? {
            buildingId: selectedBuilding.buildingId,
            tier: selectedBuilding.tier ?? BUILDINGS[selectedBuilding.buildingId].tier,
            x: selectedBuilding.x,
            y: selectedBuilding.y,
            mode: 'existing',
          }
        : null;
  const menuIsExplored = tileMenu
    ? village.territoryFogMask[tileMenu.y * territory.size + tileMenu.x] === 1
    : false;
  const menuProspectionReport =
    tileMenu &&
    menuTile &&
    village.state.tileDetails?.[`${tileMenu.x},${tileMenu.y}`]?.prospected
      ? buildProspectionReport(menuTile, territory, village.state.unlockedTechs)
      : null;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Sticky header stack: TopNavbar -> (optional MapControls) -> VillageHeaderBar */}
      <div className="sticky top-0 z-40 bg-slate-950/95 backdrop-blur">
        <TopNavbar
          speedFactor={isOnline ? 6 : village.state.speedFactor}
          onSpeedChange={village.setSpeedFactor}
          showSpeedSelect={!isOnline}
          calendar={village.calendar}
          username={username}
          temperatureC={
            getAmbientTemperatureCelsius(selectedTile.temperature, village.calendar) +
            (village.climateModifiers?.tempOffsetC ?? 0)
          }
          onResetVillage={() => {
            setSelectedBuildingId(null);
            setTileMenu(null);
            setSelectedBuildTier(null);
            setHoveredBuildPreview(null);
            setActiveHudModal(null);
            village.resetVillage();
          }}
        />

        {typeof topControls === 'function' ? topControls(village, onChangeUsername) : topControls}

        <VillageHeaderBar
          village={village}
          spawnTile={spawnTile}
          ownedTerritories={ownedTerritories}
          onSelectTerritory={onSelectTerritory}
          onOpenBuilding={(b) => setSelectedBuildingId(b.instanceId)}
          onOpenModal={setActiveHudModal}
          onStartNewVillage={
            onStartNewVillage
              ? () => {
                  setSelectedBuildingId(null);
                  setTileMenu(null);
                  setSelectedBuildTier(null);
                  setHoveredBuildPreview(null);
                  setActiveHudModal(null);
                  onStartNewVillage(spawnTile);
                }
              : null
          }
          onReviveVillage={!isOnline ? () => onReviveVillage?.(village) : null}
        />
      </div>

      <main className="mx-auto max-w-7xl space-y-4 p-4">
        <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
          {activeMapView === 'territory' ? (
            <TerritoryCanvas
              key={`${mode}-${territory.size}-${selectedTile.tileSeed}`}
              territory={territory}
              viewMode={isOnline ? 'gameplay' : viewMode}
              devLayer={devLayer}
              highlightUnbuildable={!isOnline && highlightUnbuildable}
              territoryFog={village.territoryFogMask}
              showFog={isOnline || showFog}
              coordsOnlyTooltip={isOnline}
              buildings={village.state.buildings}
              isCapital={village.isCapital}
              wall={village.state.wall}
              tileDetails={village.state.tileDetails}
              activeTasks={village.state.tasks}
              calendar={village.calendar}
              selectedTileCoords={tileMenu ? { x: tileMenu.x, y: tileMenu.y } : null}
              aoePreview={activeAoePreview}
              onHoverSubTile={onHoverSubTile}
              onSelectBuilding={(b) => setSelectedBuildingId(b.instanceId)}
              onOpenTileMenu={(payload) => {
                setSelectedBuildTier(null);
                setHoveredBuildPreview(null);
                setTileMenu(payload);
              }}
              onSwitchToContinent={() => {
                setTileMenu(null);
                setSelectedBuildTier(null);
                setHoveredBuildPreview(null);
                setActiveMapView('continent');
              }}
            />
          ) : (
            <ContinentCanvas
              key={`${mode}-continent-${continent.size}-${spawnTile.x}-${spawnTile.y}`}
              continent={continent}
              viewMode={isOnline ? 'gameplay' : viewMode}
              devLayer={devLayer}
              highlightUnbuildable={!isOnline && highlightUnbuildable}
              showObelisk={!isOnline && showObelisk}
              continentFog={village.continentFogMask}
              showFog={isOnline || showFog}
              coordsOnlyTooltip={isOnline}
              villageCoords={spawnTile}
              ownedTerritories={ownedTerritories}
              abandonedCoords={abandonedCoords}
              otherVillages={otherVillages}
              activeClimateEvents={village.activeClimateEvents}
              activeTasks={village.state.tasks}
              isCapital={village.isCapital}
              selectedCoords={{ x: selectedTile.x, y: selectedTile.y }}
              onSelectTile={onSelectContinentTile}
              onOpenTileMenu={(payload) => setContinentMenuTile(payload.tile)}
              onSwitchToTerritory={() => setActiveMapView('territory')}
            />
          )}

          <div className="flex flex-col gap-3">
            {!isOnline && (
              <TileInspector
                selectedTile={selectedTile}
                hoveredSubTile={hoveredSubTile}
                viewMode={viewMode}
                tileDetails={village.state.tileDetails}
              />
            )}

            <VillageSidebarPanels village={village} territory={territory} />
          </div>
        </div>
      </main>

      {tileMenu && (
        <TileActionMenu
          menuState={{ ...tileMenu, tile: menuTile }}
          buildingOptions={menuBuildingOptions}
          buildingOnTile={buildingOnMenuTile}
          villageState={village.state}
          speedFactor={village.effectiveSpeedFactor}
          inventory={village.state.inventory}
          freeUnits={village.freeUnits}
          isExplored={menuIsExplored}
          isAbandoned={Boolean(village.state.isAbandoned)}
          prospectionReport={menuProspectionReport}
          selectedBuildTier={selectedBuildTier}
          onSelectBuildTier={setSelectedBuildTier}
          onHoverBuildPreview={setHoveredBuildPreview}
          onClose={() => {
            setTileMenu(null);
            setSelectedBuildTier(null);
            setHoveredBuildPreview(null);
          }}
          onDispatchAction={(action, units) =>
            village.dispatchTileAction({ action, x: tileMenu.x, y: tileMenu.y, units })
          }
          onBuildBuilding={(buildingId, targetTier = null) =>
            village.startBuildBuilding({
              buildingId,
              x: tileMenu.x,
              y: tileMenu.y,
              targetTier,
            })
          }
          onProspect={() => village.prospectTile({ x: tileMenu.x, y: tileMenu.y })}
          onOpenBuilding={(b) => setSelectedBuildingId(b.instanceId)}
          onRepairBuilding={village.repairBuilding}
          onRepairAllBuildings={village.repairAllBuildings}
          onUpgradeBuilding={village.startUpgradeBuilding}
          onUpgradeBuildingTier={village.startUpgradeBuildingTier}
          onDemolishBuilding={(instanceId) => {
            if (selectedBuildingId === instanceId) setSelectedBuildingId(null);
            village.demolishBuilding(instanceId);
          }}
          onQuickCraft={village.startCraftRecipe}
          onOpenStockpile={() => setActiveHudModal('stockpile')}
        />
      )}

      <BuildingModal
        building={selectedBuilding}
        state={village.state}
        village={villageWithCapitalFlag}
        territory={territory}
        maxPop={village.maxPop}
        popUsed={village.popUsed}
        freeUnits={village.freeUnits}
        isSandbox={!isOnline}
        marketPreselectedItem={marketPreselectedItem}
        onClearMarketPreselect={() => setMarketPreselectedItem(null)}
        onOpenStockpile={() => setActiveHudModal('stockpile')}
        onClose={() => {
          setSelectedBuildingId(null);
          setMarketPreselectedItem(null);
        }}
        onTrainUnit={village.trainUnit}
        onRefitUnitTier={village.refitUnitTier}
        onRefitUnitMythicSteel={village.refitUnitMythicSteel}
        onSetActiveMythicSteel={village.setActiveMythicSteel}
        onDismissUnit={village.dismissUnit}
        onUpgradeBuilding={village.startUpgradeBuilding}
        onUpgradeBuildingTier={village.startUpgradeBuildingTier}
        onChangeMainTier={village.changeMainTier}
        onStartCraft={village.startCraftRecipe}
        onStartResearch={village.startResearchTech}
        onRepairBuilding={village.repairBuilding}
        onRepairAllBuildings={village.repairAllBuildings}
        onCancelTask={village.cancelTask}
        onDemolishBuilding={(instanceId) => {
          setSelectedBuildingId(null);
          village.demolishBuilding(instanceId);
        }}
      />

      <ContinentExpeditionModal
        targetTile={continentMenuTile}
        spawnTile={spawnTile}
        village={village}
        ownedTerritories={ownedTerritories}
        abandonedCoords={abandonedCoords}
        abandonedTiers={abandonedTiers}
        otherVillages={otherVillages}
        continentSize={continent.size}
        showFog={isOnline || showFog}
        preselectedCargo={sendPreselectedCargo}
        onClearPreselectedCargo={() => setSendPreselectedCargo(null)}
        onClose={() => {
          setContinentMenuTile(null);
          setSendPreselectedCargo(null);
        }}
      />

      <StockpileModal
        isOpen={activeHudModal === 'stockpile'}
        village={village}
        ownedTerritories={ownedTerritories}
        activeCoords={spawnTile}
        onTradeItem={handleOpenMarketWithItem}
        onSendItemToColony={handleOpenSendCargoToColony}
        onClose={() => setActiveHudModal(null)}
      />

      <TechnologiesModal
        isOpen={activeHudModal === 'techs'}
        unlockedTechs={village.state.unlockedTechs}
        inventory={village.state.inventory}
        onClose={() => setActiveHudModal(null)}
      />

      <VillageLogModal
        isOpen={activeHudModal === 'logs'}
        logs={village.state.logs}
        onClose={() => setActiveHudModal(null)}
      />
    </div>
  );
}

/**
 * Online Play Page (`/`): clean Stone Age gameplay viewport with Territory + Continent Fog of War,
 * coordinate-only tooltips, left-click Building Menu, right-click Action/Build Menu, and speed control.
 *
 * @returns {import('react').JSX.Element}
 */
function OnlinePage() {
  const seed = 'obelisk-alpha';
  const [username] = useState(loadActiveUsername);
  const abandonedKey = `obelisk_abandoned_online_u_${username}_${seed}_${SAVE_STORAGE_VERSION}`;
  const coloniesKey = `obelisk_colonies_online_u_${username}_${seed}_${SAVE_STORAGE_VERSION}`;
  const techStorageKey = `obelisk_online_u_${username}_meta_${seed}_${SAVE_STORAGE_VERSION}`;
  const sharedMarketKey = `obelisk_online_market_${seed}_${SAVE_STORAGE_VERSION}`;
  const [abandonedVillages, setAbandonedVillages] = useState(() =>
    loadAbandonedVillages(abandonedKey),
  );
  const [extraColonies, setExtraColonies] = useState(() => loadAbandonedVillages(coloniesKey));
  const [selectedCoords, setSelectedCoords] = useState(null);

  const continent = useMemo(
    () => generateContinent(seed, { size: DEFAULT_CONTINENT_SIZE }),
    [seed],
  );
  const existingForeignCoords = useMemo(() => {
    const others = loadOtherContinentVillages({
      mode: 'online',
      seed,
      continent,
      ownedTerritories: [],
      abandonedCoords: abandonedVillages,
      activeUsername: username,
    });
    return others
      .filter((v) => v.ownerUsername !== username)
      .map((v) => ({ x: v.x, y: v.y }));
  }, [seed, continent, abandonedVillages, username]);
  const spawnBaseSeed = username === DEFAULT_USERNAME ? seed : `${seed}:user:${username}`;
  const spawnSeed =
    abandonedVillages.length === 0 ? spawnBaseSeed : `${spawnBaseSeed}:relocate:${abandonedVillages.length}`;
  const spawnTile = useMemo(
    () => pickStarterSpawnTile(continent, spawnSeed, [...abandonedVillages, ...existingForeignCoords]),
    [continent, spawnSeed, abandonedVillages, existingForeignCoords],
  );
  const ownedTerritories = useMemo(() => {
    const base = [{ x: spawnTile.x, y: spawnTile.y }];
    for (const c of extraColonies) {
      if (!base.some((t) => t.x === c.x && t.y === c.y) && c.x < continent.size && c.y < continent.size) {
        base.push({ x: c.x, y: c.y });
      }
    }
    return base;
  }, [spawnTile.x, spawnTile.y, extraColonies, continent.size]);

  const activeCoords =
    selectedCoords && ownedTerritories.some((t) => t.x === selectedCoords.x && t.y === selectedCoords.y)
      ? selectedCoords
      : spawnTile;
  const activeTile = continent.tiles[activeCoords.y * continent.size + activeCoords.x];
  const getStorageKey = (x, y) =>
    `obelisk_online_u_${username}_village_${SAVE_STORAGE_VERSION}_${seed}_${x}_${y}`;
  const territory = useMemo(() => {
    const context = getWorldTileContext(continent, activeCoords.x, activeCoords.y);
    return generateTerritory(activeTile.tileSeed, context, { size: DEFAULT_TERRITORY_SIZE });
  }, [continent, activeCoords.x, activeCoords.y, activeTile.tileSeed]);

  const otherVillages = useMemo(
    () =>
      loadOtherContinentVillages({
        mode: 'online',
        seed,
        continent,
        ownedTerritories: [...ownedTerritories, activeCoords],
        abandonedCoords: abandonedVillages,
        activeUsername: username,
      }),
    [seed, continent, ownedTerritories, activeCoords, abandonedVillages, username],
  );

  const handleColonizeComplete = ({ x, y }) => {
    const targetTile = continent.tiles?.[y * continent.size + x];
    if (
      !targetTile?.buildable ||
      targetTile?.isObelisk ||
      targetTile?.isRuin ||
      abandonedVillages.some((a) => a.x === x && a.y === y) ||
      otherVillages.some((v) => v.x === x && v.y === y)
    ) {
      return;
    }
    const targetKey = getStorageKey(x, y);
    try {
      if (!window.localStorage.getItem(targetKey)) {
        const techsRaw = window.localStorage.getItem(`${techStorageKey}:techs`);
        const bpsRaw = window.localStorage.getItem(`${techStorageKey}:blueprints`);
        const colonyState = createInitialVillageState({
          sessionKey: `${targetKey}|${seed}|${x},${y}|${continent.size}|${DEFAULT_TERRITORY_SIZE}`,
          seed,
          spawnTile: { x, y },
          continentSize: continent.size,
          territorySize: DEFAULT_TERRITORY_SIZE,
          ownerUsername: username,
          globalUnlockedTechs: techsRaw ? JSON.parse(techsRaw) : null,
          globalUnlockedBlueprints: bpsRaw ? JSON.parse(bpsRaw) : null,
          startAsCopperColony: true,
        });
        window.localStorage.setItem(targetKey, JSON.stringify(colonyState));
      }
    } catch {
      // Ignore storage errors cleanly.
    }
    const nextExtras = extraColonies.some((c) => c.x === x && c.y === y)
      ? extraColonies
      : [...extraColonies, { x, y }];
    saveAbandonedVillages(coloniesKey, nextExtras);
    setExtraColonies(nextExtras);
  };

  const handleConquerComplete = ({ x, y }) => {
    const nextAbandoned = abandonedVillages.filter((c) => !(c.x === x && c.y === y));
    saveAbandonedVillages(abandonedKey, nextAbandoned);
    setAbandonedVillages(nextAbandoned);

    const targetKey = getStorageKey(x, y);
    try {
      const raw = window.localStorage.getItem(targetKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        const revived = {
          ...parsed,
          isAbandoned: false,
          starvationDays: 0,
          efficiencyPenalty: 0,
          starvationPopLoss: 0,
          buildings: (parsed.buildings ?? []).map((b) => ({
            ...b,
            condition: Math.max(60, b.condition ?? 60),
            graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
          })),
          logs: [`Conquered and revived by your Knight!`, ...(parsed.logs ?? [])].slice(0, 24),
        };
        window.localStorage.setItem(targetKey, JSON.stringify(revived));
      }
    } catch {
      // Ignore storage errors cleanly.
    }

    const nextExtras = extraColonies.some((c) => c.x === x && c.y === y)
      ? extraColonies
      : [...extraColonies, { x, y }];
    saveAbandonedVillages(coloniesKey, nextExtras);
    setExtraColonies(nextExtras);
  };

  const handleStartNewVillage = (prevCoords) => {
    const nextAbandoned = abandonedVillages.some(
      (c) => c.x === prevCoords.x && c.y === prevCoords.y,
    )
      ? abandonedVillages
      : [...abandonedVillages, { x: prevCoords.x, y: prevCoords.y }];
    saveAbandonedVillages(abandonedKey, nextAbandoned);
    setAbandonedVillages(nextAbandoned);
    setSelectedCoords(null);
  };

  const hasExistingCapital = checkExistingCapitalInStorage(ownedTerritories, activeCoords, getStorageKey);
  const abandonedTiers = loadAbandonedTiers(abandonedVillages, getStorageKey);
  const transferCallbacks = createSettlementTransferCallbacks(getStorageKey);

  return (
    <PlayableVillageWorkspace
      key={`online-${username}-${seed}-${activeCoords.x}-${activeCoords.y}`}
      mode="online"
      username={username}
      storageKey={getStorageKey(activeCoords.x, activeCoords.y)}
      marketStorageKey={sharedMarketKey}
      techStorageKey={techStorageKey}
      seed={seed}
      continent={continent}
      spawnTile={activeCoords}
      selectedTile={activeTile}
      territory={territory}
      territorySize={DEFAULT_TERRITORY_SIZE}
      viewMode="gameplay"
      devLayer="biome"
      highlightUnbuildable={false}
      showObelisk={false}
      showFog
      hoveredSubTile={null}
      onHoverSubTile={() => {}}
      abandonedCoords={abandonedVillages}
      abandonedTiers={abandonedTiers}
      ownedTerritories={ownedTerritories}
      otherVillages={otherVillages}
      onSelectTerritory={setSelectedCoords}
      hasExistingCapital={hasExistingCapital}
      onColonizeComplete={handleColonizeComplete}
      onConquerComplete={handleConquerComplete}
      onSupportArrive={transferCallbacks.onSupportArrive}
      onResourcesArrive={transferCallbacks.onResourcesArrive}
      onRecallSupportFromTarget={transferCallbacks.onRecallSupportFromTarget}
      onSendBackSupportToOrigin={transferCallbacks.onSendBackSupportToOrigin}
      onStartNewVillage={handleStartNewVillage}
    />
  );
}

/**
 * Sandbox Page (`/sandbox`): localhost-persisted world & territory visualizer + playable sandbox
 * with Stage 2 Dev overlays, Fog toggle, and speed multiplier.
 *
 * @returns {import('react').JSX.Element}
 */
function SandboxPage() {
  const [config, setConfig] = useState(loadSandboxConfig);
  const [username, setUsername] = useState(loadActiveUsername);
  const [selectedCoords, setSelectedCoords] = useState(null);
  const [hoveredSubTile, setHoveredSubTile] = useState(null);
  const sandboxAbandonedKey = `obelisk_abandoned_sandbox_u_${username}_${config.seed}_${SAVE_STORAGE_VERSION}`;
  const sandboxColoniesKey = `obelisk_sandbox_colonies_u_${username}_${config.seed}_${SAVE_STORAGE_VERSION}`;
  const sandboxTechKey = `obelisk_sandbox_u_${username}_meta_${config.seed}_${SAVE_STORAGE_VERSION}`;
  const [abandonedMap, setAbandonedMap] = useState({});
  const [coloniesMap, setColoniesMap] = useState({});
  const abandonedVillages = abandonedMap[sandboxAbandonedKey] ?? loadAbandonedVillages(sandboxAbandonedKey);
  const extraColonies = coloniesMap[sandboxColoniesKey] ?? loadAbandonedVillages(sandboxColoniesKey);

  const handleChangeUsername = (rawName) => {
    const clean = sanitizeUsername(rawName);
    if (clean === username) return;
    saveActiveUsername(clean);
    setUsername(clean);
    setSelectedCoords(null);
  };

  useEffect(() => {
    try {
      window.localStorage.setItem(SANDBOX_CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // Ignore disabled storage cleanly.
    }
  }, [config]);

  const continent = useMemo(
    () => generateContinent(config.seed, { size: config.continentSize }),
    [config.seed, config.continentSize],
  );
  const existingForeignCoords = useMemo(() => {
    const others = loadOtherContinentVillages({
      mode: 'sandbox',
      seed: config.seed,
      continent,
      ownedTerritories: [],
      abandonedCoords: abandonedVillages,
      activeUsername: username,
    });
    return others
      .filter((v) => v.ownerUsername !== username)
      .map((v) => ({ x: v.x, y: v.y }));
  }, [config.seed, continent, abandonedVillages, username]);
  const spawnBaseSeed = username === DEFAULT_USERNAME ? config.seed : `${config.seed}:user:${username}`;
  const spawnTile = useMemo(
    () => pickStarterSpawnTile(continent, spawnBaseSeed, [...abandonedVillages, ...existingForeignCoords]),
    [continent, spawnBaseSeed, abandonedVillages, existingForeignCoords],
  );
  const ownedTerritories = useMemo(() => {
    const base = [{ x: spawnTile.x, y: spawnTile.y }];
    for (const c of extraColonies) {
      if (!base.some((t) => t.x === c.x && t.y === c.y) && c.x < continent.size && c.y < continent.size) {
        base.push({ x: c.x, y: c.y });
      }
    }
    return base;
  }, [spawnTile.x, spawnTile.y, extraColonies, continent.size]);

  const handleSpawnColony = () => {
    const exclude = [...abandonedVillages, ...ownedTerritories, ...existingForeignCoords];
    const nextColony = pickStarterSpawnTile(
      continent,
      `${spawnBaseSeed}:colony:${ownedTerritories.length}`,
      exclude,
    );
    if (
      !nextColony?.buildable ||
      nextColony?.isObelisk ||
      nextColony?.isRuin ||
      exclude.some((t) => t.x === nextColony.x && t.y === nextColony.y)
    ) {
      return;
    }
    const nextExtras = [...extraColonies, { x: nextColony.x, y: nextColony.y }];
    saveAbandonedVillages(sandboxColoniesKey, nextExtras);
    setColoniesMap((prev) => ({ ...prev, [sandboxColoniesKey]: nextExtras }));
    setSelectedCoords({ x: nextColony.x, y: nextColony.y });
  };

  const handleStartNewVillage = (prevCoords) => {
    const nextAbandoned = abandonedVillages.some(
      (c) => c.x === prevCoords.x && c.y === prevCoords.y,
    )
      ? abandonedVillages
      : [...abandonedVillages, { x: prevCoords.x, y: prevCoords.y }];
    saveAbandonedVillages(sandboxAbandonedKey, nextAbandoned);
    setAbandonedMap((prev) => ({ ...prev, [sandboxAbandonedKey]: nextAbandoned }));
    const nextSpawn = pickStarterSpawnTile(
      continent,
      `${spawnBaseSeed}:relocate:${nextAbandoned.length}`,
      [...nextAbandoned, ...ownedTerritories, ...existingForeignCoords],
    );
    setSelectedCoords({ x: nextSpawn.x, y: nextSpawn.y });
  };

  const getSandboxStorageKey = (x, y) =>
    `obelisk_sandbox_u_${username}_village_${SAVE_STORAGE_VERSION}_${config.seed}_${x}_${y}`;
  const sandboxMarketKey = `obelisk_sandbox_market_${config.seed}_${SAVE_STORAGE_VERSION}`;

  const handleConquerComplete = ({ x, y }) => {
    const nextAbandoned = abandonedVillages.filter((c) => !(c.x === x && c.y === y));
    saveAbandonedVillages(sandboxAbandonedKey, nextAbandoned);
    setAbandonedMap((prev) => ({ ...prev, [sandboxAbandonedKey]: nextAbandoned }));

    const targetKey = getSandboxStorageKey(x, y);
    try {
      const raw = window.localStorage.getItem(targetKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        const revived = {
          ...parsed,
          isAbandoned: false,
          starvationDays: 0,
          efficiencyPenalty: 0,
          starvationPopLoss: 0,
          buildings: (parsed.buildings ?? []).map((b) => ({
            ...b,
            condition: Math.max(60, b.condition ?? 60),
            graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
          })),
          logs: [`Conquered and revived by your Knight!`, ...(parsed.logs ?? [])].slice(0, 24),
        };
        window.localStorage.setItem(targetKey, JSON.stringify(revived));
      }
    } catch {
      // Ignore storage errors cleanly.
    }

    const nextExtras = extraColonies.some((c) => c.x === x && c.y === y)
      ? extraColonies
      : [...extraColonies, { x, y }];
    saveAbandonedVillages(sandboxColoniesKey, nextExtras);
    setColoniesMap((prev) => ({ ...prev, [sandboxColoniesKey]: nextExtras }));
  };

  const activeCoords =
    selectedCoords &&
    selectedCoords.x < continent.size &&
    selectedCoords.y < continent.size
      ? selectedCoords
      : spawnTile;
  const hasExistingCapital = checkExistingCapitalInStorage(
    ownedTerritories,
    activeCoords,
    getSandboxStorageKey,
  );
  const abandonedTiers = loadAbandonedTiers(abandonedVillages, getSandboxStorageKey);
  const transferCallbacks = createSettlementTransferCallbacks(getSandboxStorageKey);

  const selectedTile = continent.tiles[activeCoords.y * continent.size + activeCoords.x];
  const rockInfo = ROCK_TYPES.find((r) => r.id === selectedTile.rockType) ?? ROCK_TYPES[0];
  const deepRockInfo =
    ROCK_TYPES.find((r) => r.id === (selectedTile.deepRockType ?? selectedTile.rockType)) ?? rockInfo;

  const territory = useMemo(() => {
    const context = getWorldTileContext(continent, activeCoords.x, activeCoords.y);
    return generateTerritory(selectedTile.tileSeed, context, { size: config.territorySize });
  }, [continent, activeCoords.x, activeCoords.y, selectedTile.tileSeed, config.territorySize]);

  const availableOres = Array.isArray(territory.availableOres) && territory.availableOres.length > 0
    ? territory.availableOres
    : Array.from(new Set([...(rockInfo.topOres ?? rockInfo.ores ?? []), ...(deepRockInfo.deepOres ?? deepRockInfo.ores ?? [])]));

  const activeDevLayer =
    config.devLayer.startsWith('ore:') && !availableOres.includes(config.devLayer.slice(4))
      ? `ore:${availableOres[0]}`
      : config.devLayer;

  const handleRandomizeSeed = () => {
    const randomSuffix = Math.floor(Date.now() % 1000000).toString(36);
    setConfig((prev) => ({ ...prev, seed: `obelisk-${randomSuffix}` }));
    setSelectedCoords(null);
  };

  const handleReviveVillage = (village) => {
    village.reviveVillage?.();
    const nextAbandoned = abandonedVillages.filter(
      (c) => !(c.x === activeCoords.x && c.y === activeCoords.y),
    );
    if (nextAbandoned.length !== abandonedVillages.length) {
      saveAbandonedVillages(sandboxAbandonedKey, nextAbandoned);
      setAbandonedMap((prev) => ({ ...prev, [sandboxAbandonedKey]: nextAbandoned }));
    }
  };

  const controls = (village) => (
    <MapControls
      seed={config.seed}
      onApplySeed={(next) => {
        setConfig((prev) => ({ ...prev, seed: next }));
        setSelectedCoords(null);
      }}
      onRandomizeSeed={handleRandomizeSeed}
      continentSize={config.continentSize}
      onContinentSizeChange={(size) => {
        setConfig((prev) => ({ ...prev, continentSize: size }));
        setSelectedCoords(null);
      }}
      territorySize={config.territorySize}
      onTerritorySizeChange={(size) => setConfig((prev) => ({ ...prev, territorySize: size }))}
      viewMode={config.viewMode}
      onViewModeChange={(viewMode) => setConfig((prev) => ({ ...prev, viewMode }))}
      devLayer={activeDevLayer}
      onDevLayerChange={(devLayer) => setConfig((prev) => ({ ...prev, devLayer }))}
      availableOres={availableOres}
      highlightUnbuildable={config.highlightUnbuildable}
      onToggleUnbuildable={(val) =>
        setConfig((prev) => ({ ...prev, highlightUnbuildable: val }))
      }
      showObelisk={config.showObelisk}
      onToggleObelisk={(val) => setConfig((prev) => ({ ...prev, showObelisk: val }))}
      showFog={config.showFog}
      onToggleFog={(val) => setConfig((prev) => ({ ...prev, showFog: val }))}
      onUnlockTerritory={village.unlockAllTerritoryFog}
      onUnlockContinent={village.unlockAllContinentFog}
      onSpawnColony={handleSpawnColony}
      onJumpDays={village.jumpSimulationDays}
      onGrantResource={village.grantSandboxResource}
      testMode={Boolean(village.state.testMode)}
      onToggleTestMode={village.setTestMode}
      isAbandoned={Boolean(village.state.isAbandoned)}
      onReviveVillage={() => handleReviveVillage(village)}
      onTriggerClimateEvent={village.triggerSandboxClimateEvent}
      onClearClimateEvents={village.clearSandboxClimateEvents}
      activeForcedClimateCount={(village.state.forcedClimateEvents ?? []).length}
      username={username}
      onChangeUsername={handleChangeUsername}
    />
  );

  const otherVillages = useMemo(
    () =>
      loadOtherContinentVillages({
        mode: 'sandbox',
        seed: config.seed,
        continent,
        ownedTerritories: [...ownedTerritories, activeCoords],
        abandonedCoords: abandonedVillages,
        activeUsername: username,
      }),
    [config.seed, continent, ownedTerritories, activeCoords, abandonedVillages, username],
  );

  const handleColonizeComplete = ({ x, y }) => {
    const targetTile = continent.tiles?.[y * continent.size + x];
    if (
      !targetTile?.buildable ||
      targetTile?.isObelisk ||
      targetTile?.isRuin ||
      abandonedVillages.some((a) => a.x === x && a.y === y) ||
      otherVillages.some((v) => v.x === x && v.y === y)
    ) {
      return;
    }
    const targetKey = getSandboxStorageKey(x, y);
    try {
      if (!window.localStorage.getItem(targetKey)) {
        const techsRaw = window.localStorage.getItem(`${sandboxTechKey}:techs`);
        const bpsRaw = window.localStorage.getItem(`${sandboxTechKey}:blueprints`);
        const colonyState = createInitialVillageState({
          sessionKey: `${targetKey}|${config.seed}|${x},${y}|${continent.size}|${config.territorySize}`,
          seed: config.seed,
          spawnTile: { x, y },
          continentSize: continent.size,
          territorySize: config.territorySize,
          ownerUsername: username,
          globalUnlockedTechs: techsRaw ? JSON.parse(techsRaw) : null,
          globalUnlockedBlueprints: bpsRaw ? JSON.parse(bpsRaw) : null,
          startAsCopperColony: true,
        });
        window.localStorage.setItem(targetKey, JSON.stringify(colonyState));
      }
    } catch {
      // Ignore storage errors cleanly.
    }
    const nextExtras = extraColonies.some((c) => c.x === x && c.y === y)
      ? extraColonies
      : [...extraColonies, { x, y }];
    saveAbandonedVillages(sandboxColoniesKey, nextExtras);
    setColoniesMap((prev) => ({ ...prev, [sandboxColoniesKey]: nextExtras }));
  };

  return (
    <PlayableVillageWorkspace
      key={`sandbox-${username}`}
      mode="sandbox"
      username={username}
      onChangeUsername={handleChangeUsername}
      storageKey={getSandboxStorageKey(activeCoords.x, activeCoords.y)}
      marketStorageKey={sandboxMarketKey}
      techStorageKey={sandboxTechKey}
      seed={config.seed}
      continent={continent}
      spawnTile={activeCoords}
      selectedTile={selectedTile}
      territory={territory}
      territorySize={config.territorySize}
      viewMode={config.viewMode}
      devLayer={activeDevLayer}
      highlightUnbuildable={config.highlightUnbuildable}
      showObelisk={config.showObelisk}
      showFog={config.showFog}
      hoveredSubTile={hoveredSubTile}
      onHoverSubTile={setHoveredSubTile}
      onSelectContinentTile={(coords) => {
        if (!coords) return;
        const clickedTile = continent.tiles?.[coords.y * continent.size + coords.x];
        if (!clickedTile?.buildable || clickedTile.isObelisk || clickedTile.isRuin) return;
        setSelectedCoords(coords);
      }}
      abandonedCoords={abandonedVillages}
      abandonedTiers={abandonedTiers}
      ownedTerritories={ownedTerritories}
      otherVillages={otherVillages}
      onSelectTerritory={setSelectedCoords}
      hasExistingCapital={hasExistingCapital}
      onColonizeComplete={handleColonizeComplete}
      onConquerComplete={handleConquerComplete}
      onSupportArrive={transferCallbacks.onSupportArrive}
      onResourcesArrive={transferCallbacks.onResourcesArrive}
      onRecallSupportFromTarget={transferCallbacks.onRecallSupportFromTarget}
      onSendBackSupportToOrigin={transferCallbacks.onSendBackSupportToOrigin}
      onStartNewVillage={handleStartNewVillage}
      onReviveVillage={handleReviveVillage}
      topControls={controls}
    />
  );
}

/**
 * Route outlet separating Online (`/`) and Sandbox (`/sandbox`) views cleanly for both runtime and tests.
 *
 * @returns {import('react').JSX.Element}
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<OnlinePage />} />
      <Route path="/sandbox" element={<SandboxPage />} />
    </Routes>
  );
}

/**
 * Root application shell wrapped in BrowserRouter.
 *
 * @returns {import('react').JSX.Element}
 */
export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
