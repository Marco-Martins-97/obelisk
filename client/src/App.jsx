import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import {
  BUILDING_DEGRADATION_GRACE_DAYS,
  BUILDINGS,
  DEFAULT_CONTINENT_SIZE,
  DEFAULT_TERRITORY_SIZE,
  MAX_VILLAGE_LOGS,
  ROCK_TYPES,
  SAVE_STORAGE_VERSION,
  STARTER_UNLOCKED_TECHS,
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
import ContinentTileActionMenu from './components/ContinentTileActionMenu.jsx';
import MapControls from './components/MapControls.jsx';
import ReportsModal from './components/ReportsModal.jsx';
import TechAchievementToasts from './components/TechAchievementToasts.jsx';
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
  getTileVillageKey,
  getUserProfileKey,
  loadOtherContinentVillages,
  loadUserProfile,
  sanitizeUsername,
  saveUserProfile,
  wipeSeedStorage,
} from './utils/continentVillages.js';
import { clearContinentTransit } from './utils/continentTransit.js';
import {
  checkExistingCapitalInStorage,
  clearTransferCache,
  createSettlementTransferCallbacks,
  loadAbandonedTiers,
} from './utils/settlementTransfers.js';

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
  controlsLayout: 'top',
};

const SANDBOX_CONFIG_STORAGE_KEY = `obelisk_sandbox_config_${SAVE_STORAGE_VERSION}`;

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
  onRegisterIncomingAttack = null,
  onClearIncomingAttack = null,
  onSpyMissionArrive = null,
  onWarAttackArrive = null,
  onStartNewVillage = null,
  onReviveVillage = null,
  onResetSeed = null,
  onTestCreateSettlement = null,
  onSetDiplomacy = null,
  controlsLayout = 'top',
  topControls = null,
}) {
  const isOnline = mode === 'online';
  const village = useStoneAgeVillage({
    mode,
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
    onRegisterIncomingAttack,
    onClearIncomingAttack,
    onSpyMissionArrive,
    onWarAttackArrive,
  });

  const villageWithCapitalFlag = useMemo(
    () => ({ ...village, hasExistingCapital, isSandbox: !isOnline, username }),
    [village, hasExistingCapital, isOnline, username],
  );

  const [selectedBuildingId, setSelectedBuildingId] = useState(null);
  const [tileMenu, setTileMenu] = useState(null);
  const [selectedBuildTier, setSelectedBuildTier] = useState(null);
  const [hoveredBuildPreview, setHoveredBuildPreview] = useState(null);
  const [continentRadialMenu, setContinentRadialMenu] = useState(null);
  const [continentMenuTile, setContinentMenuTile] = useState(null);
  const [continentModalLaunch, setContinentModalLaunch] = useState({
    missionType: null,
    focusUnitId: null,
  });
  const [activeMapView, setActiveMapView] = useState('territory');
  const [activeHudModal, setActiveHudModal] = useState(null);
  const [marketPreselectedItem, setMarketPreselectedItem] = useState(null);
  const [sendPreselectedCargo, setSendPreselectedCargo] = useState(null);
  const [techToasts, setTechToasts] = useState([]);
  const prevTechsRef = useRef({
    storageKey,
    techs: new Set(village.state.unlockedTechs ?? []),
  });
  const toastSeqRef = useRef(0);

  const handleDismissTechToast = useCallback((key) => {
    setTechToasts((prev) => prev.filter((t) => t.key !== key));
  }, []);

  useEffect(() => {
    const currentTechs = village.state.unlockedTechs ?? [];
    if (prevTechsRef.current.storageKey !== storageKey) {
      prevTechsRef.current = { storageKey, techs: new Set(currentTechs) };
      setTechToasts([]);
      return;
    }
    const newlyUnlocked = currentTechs.filter(
      (id) => !prevTechsRef.current.techs.has(id) && !STARTER_UNLOCKED_TECHS.includes(id),
    );
    if (newlyUnlocked.length > 0) {
      prevTechsRef.current = { storageKey, techs: new Set(currentTechs) };
      setTechToasts((prev) => {
        const additions = newlyUnlocked.map((techId) => {
          toastSeqRef.current += 1;
          return { key: `${techId}-${toastSeqRef.current}`, techId };
        });
        return [...prev, ...additions];
      });
    }
  }, [storageKey, village.state.unlockedTechs]);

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
    setContinentRadialMenu(null);
    setContinentModalLaunch({ missionType: 'send_resources', focusUnitId: null });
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
            if (onResetSeed) {
              onResetSeed();
            } else {
              village.resetVillage();
            }
          }}
        />

        {controlsLayout !== 'left' &&
          (typeof topControls === 'function' ? topControls(village, onChangeUsername) : topControls)}

        <VillageHeaderBar
          village={village}
          spawnTile={spawnTile}
          selectedTile={selectedTile}
          territory={territory}
          ownedTerritories={ownedTerritories}
          onSelectTerritory={onSelectTerritory}
          onOpenBuilding={(b) => setSelectedBuildingId(b.instanceId)}
          onOpenModal={setActiveHudModal}
          onStartNewVillage={
            onStartNewVillage
              ? () => {
                  setSelectedBuildingId(null);
                  setTileMenu(null);
                  setContinentRadialMenu(null);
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

      <main className={controlsLayout === 'left' && topControls ? 'mx-auto max-w-[1600px] space-y-4 p-4' : 'mx-auto max-w-7xl space-y-4 p-4'}>
        <div
          className={
            controlsLayout === 'left' && topControls
              ? 'grid items-start gap-4 lg:grid-cols-[248px_1fr_320px] xl:grid-cols-[272px_1fr_340px]'
              : 'grid items-start gap-4 lg:grid-cols-[1fr_360px]'
          }
        >
          {controlsLayout === 'left' && topControls && (
            <aside className="lg:sticky lg:top-[104px] lg:max-h-[calc(100vh-120px)] lg:overflow-y-auto">
              {typeof topControls === 'function' ? topControls(village, onChangeUsername) : topControls}
            </aside>
          )}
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
              onOpenTileMenu={(payload) => setContinentRadialMenu(payload)}
              onSwitchToTerritory={() => {
                setContinentRadialMenu(null);
                setActiveMapView('territory');
              }}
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

            <VillageSidebarPanels
              village={village}
              territory={territory}
              selectedTile={selectedTile}
            />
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

      <ContinentTileActionMenu
        menuState={continentRadialMenu}
        spawnTile={spawnTile}
        ownedTerritories={ownedTerritories}
        abandonedCoords={abandonedCoords}
        otherVillages={otherVillages}
        continentSize={continent.size}
        continentFogMask={village.continentFogMask}
        showFog={isOnline || showFog}
        testMode={Boolean(village.state.testMode)}
        isAbandoned={Boolean(village.state.isAbandoned)}
        onOpenMission={({ tile, missionType, focusUnitId = null }) => {
          setContinentRadialMenu(null);
          setContinentModalLaunch({ missionType, focusUnitId });
          setContinentMenuTile(tile);
        }}
        onOpenVillage={({ x, y }) => {
          setContinentRadialMenu(null);
          onSelectTerritory?.({ x, y });
          setActiveMapView('territory');
        }}
        onSwitchToTerritory={() => {
          setContinentRadialMenu(null);
          setActiveMapView('territory');
        }}
        onTestCreateSettlement={(coords) => {
          setContinentRadialMenu(null);
          onTestCreateSettlement?.(coords);
        }}
        onSetDiplomacy={onSetDiplomacy}
        onClose={() => setContinentRadialMenu(null)}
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
        onTestCreateSettlement={onTestCreateSettlement}
        onSetDiplomacy={onSetDiplomacy}
        initialMission={continentModalLaunch.missionType}
        initialFocusUnitId={continentModalLaunch.focusUnitId}
        onClose={() => {
          setContinentMenuTile(null);
          setContinentModalLaunch({ missionType: null, focusUnitId: null });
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

      <ReportsModal
        isOpen={activeHudModal === 'reports'}
        reports={village.state.battleReports ?? []}
        onClose={() => setActiveHudModal(null)}
      />

      <TechAchievementToasts toasts={techToasts} onDismiss={handleDismissTechToast} />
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
  const [username, setUsername] = useState(loadActiveUsername);
  const [resetNonce, setResetNonce] = useState(0);
  const [selectedCoords, setSelectedCoords] = useState(null);
  const [profileMap, setProfileMap] = useState({});

  const profileCacheKey = `online|${seed}|${username}|${resetNonce}`;
  const techStorageKey = getUserProfileKey('online', username, seed);
  const sharedMarketKey = `obelisk_online_market_${seed}_${SAVE_STORAGE_VERSION}`;
  const getStorageKey = (x, y) => getTileVillageKey('online', seed, x, y);

  const continent = useMemo(
    () => generateContinent(seed, { size: DEFAULT_CONTINENT_SIZE }),
    [seed],
  );

  const rawProfile = profileMap[profileCacheKey] ?? loadUserProfile('online', username, seed);
  const abandonedVillages = useMemo(
    () => rawProfile.abandonedCoords ?? [],
    [rawProfile.abandonedCoords],
  );
  const validSavedOwned = (rawProfile.ownedCoords ?? []).filter(
    (c) =>
      Number.isInteger(c?.x) &&
      Number.isInteger(c?.y) &&
      c.x >= 0 &&
      c.y >= 0 &&
      c.x < continent.size &&
      c.y < continent.size,
  );

  const existingForeignCoords = useMemo(() => {
    const others = loadOtherContinentVillages({
      mode: 'online',
      seed,
      continent,
      ownedTerritories: validSavedOwned,
      abandonedCoords: abandonedVillages,
      activeUsername: username,
    });
    return others
      .filter((v) => v.ownerUsername !== username)
      .map((v) => ({ x: v.x, y: v.y }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, continent, username, resetNonce, rawProfile.ownedCoords.length, abandonedVillages.length]);

  const spawnBaseSeed = username === DEFAULT_USERNAME ? seed : `${seed}:user:${username}`;
  const spawnSeed =
    abandonedVillages.length === 0 ? spawnBaseSeed : `${spawnBaseSeed}:relocate:${abandonedVillages.length}`;
  const fallbackStarterTile = useMemo(() => {
    if (validSavedOwned.length > 0) return validSavedOwned[0];
    return pickStarterSpawnTile(continent, spawnSeed, [...abandonedVillages, ...existingForeignCoords]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [continent, spawnSeed, validSavedOwned.length, abandonedVillages.length, existingForeignCoords.length]);

  const spawnTile =
    validSavedOwned.length > 0
      ? validSavedOwned[0]
      : { x: fallbackStarterTile.x, y: fallbackStarterTile.y };

  const ownedTerritories = useMemo(
    () => (validSavedOwned.length > 0 ? validSavedOwned : [spawnTile]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawProfile.ownedCoords, spawnTile.x, spawnTile.y, continent.size],
  );

  // Lock newly assigned starter tile into the user's profile immediately so switching users never shifts coords.
  useEffect(() => {
    if (validSavedOwned.length === 0) {
      const nextProfile = {
        ...rawProfile,
        ownedCoords: [{ x: spawnTile.x, y: spawnTile.y }],
      };
      saveUserProfile('online', username, seed, nextProfile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileCacheKey, validSavedOwned.length, spawnTile.x, spawnTile.y]);

  const commitProfile = (patchFn) => {
    const current = loadUserProfile('online', username, seed);
    const base = {
      ...current,
      ownedCoords: current.ownedCoords.length > 0 ? current.ownedCoords : ownedTerritories,
    };
    const next = patchFn(base);
    saveUserProfile('online', username, seed, next);
    setProfileMap((prev) => ({ ...prev, [profileCacheKey]: next }));
  };

  const activeCoords =
    selectedCoords && ownedTerritories.some((t) => t.x === selectedCoords.x && t.y === selectedCoords.y)
      ? selectedCoords
      : spawnTile;
  const activeTile = continent.tiles[activeCoords.y * continent.size + activeCoords.x];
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
        diplomacyMap: rawProfile.diplomacy ?? {},
      }),
    [seed, continent, ownedTerritories, activeCoords, abandonedVillages, username, rawProfile.diplomacy],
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
        const fogRaw = window.localStorage.getItem(`${techStorageKey}:continentFog`);
        const colonyState = createInitialVillageState({
          sessionKey: `${targetKey}|${seed}|${x},${y}|${continent.size}|${DEFAULT_TERRITORY_SIZE}`,
          seed,
          spawnTile: { x, y },
          continentSize: continent.size,
          territorySize: DEFAULT_TERRITORY_SIZE,
          ownerUsername: username,
          globalUnlockedTechs: techsRaw ? JSON.parse(techsRaw) : null,
          globalUnlockedBlueprints: bpsRaw ? JSON.parse(bpsRaw) : null,
          globalContinentFogIndices: fogRaw ? JSON.parse(fogRaw) : null,
          startAsCopperColony: true,
        });
        window.localStorage.setItem(targetKey, JSON.stringify(colonyState));
      }
    } catch {
      // Ignore storage errors cleanly.
    }
    commitProfile((p) => ({
      ...p,
      ownedCoords: p.ownedCoords.some((c) => c.x === x && c.y === y)
        ? p.ownedCoords
        : [...p.ownedCoords, { x, y }],
    }));
  };

  const handleConquerComplete = ({ x, y }) => {
    const targetKey = getStorageKey(x, y);
    try {
      const raw = window.localStorage.getItem(targetKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        const revived = {
          ...parsed,
          ownerUsername: username,
          isAbandoned: false,
          starvationDays: 0,
          efficiencyPenalty: 0,
          starvationPopLoss: 0,
          buildings: (parsed.buildings ?? []).map((b) => ({
            ...b,
            condition: Math.max(60, b.condition ?? 60),
            graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
          })),
          logs: [`Conquered and revived by your Knight!`, ...(parsed.logs ?? [])].slice(0, MAX_VILLAGE_LOGS),
        };
        window.localStorage.setItem(targetKey, JSON.stringify(revived));
      }
    } catch {
      // Ignore storage errors cleanly.
    }

    commitProfile((p) => ({
      ...p,
      abandonedCoords: (p.abandonedCoords ?? []).filter((c) => !(c.x === x && c.y === y)),
      ownedCoords: p.ownedCoords.some((c) => c.x === x && c.y === y)
        ? p.ownedCoords
        : [...p.ownedCoords, { x, y }],
    }));
  };

  const handleStartNewVillage = (prevCoords) => {
    commitProfile((p) => {
      const nextAbandoned = (p.abandonedCoords ?? []).some(
        (c) => c.x === prevCoords.x && c.y === prevCoords.y,
      )
        ? p.abandonedCoords
        : [...(p.abandonedCoords ?? []), { x: prevCoords.x, y: prevCoords.y }];
      const remainingOwned = (p.ownedCoords ?? []).filter(
        (c) => !(c.x === prevCoords.x && c.y === prevCoords.y),
      );
      if (remainingOwned.length === 0) {
        const nextStarter = pickStarterSpawnTile(
          continent,
          `${spawnBaseSeed}:relocate:${nextAbandoned.length}`,
          [...nextAbandoned, ...existingForeignCoords],
        );
        return {
          ...p,
          abandonedCoords: nextAbandoned,
          ownedCoords: [{ x: nextStarter.x, y: nextStarter.y }],
        };
      }
      return {
        ...p,
        abandonedCoords: nextAbandoned,
        ownedCoords: remainingOwned,
      };
    });
    setSelectedCoords(null);
  };

  const handleResetSeed = () => {
    wipeSeedStorage('online', seed);
    clearContinentTransit('online', seed);
    clearTransferCache();
    saveActiveUsername(DEFAULT_USERNAME);
    setUsername(DEFAULT_USERNAME);
    setSelectedCoords(null);
    setProfileMap({});
    setResetNonce((n) => n + 1);
  };

  const hasExistingCapital = checkExistingCapitalInStorage(ownedTerritories, activeCoords, getStorageKey);
  const abandonedTiers = loadAbandonedTiers(abandonedVillages, getStorageKey);
  const transferCallbacks = createSettlementTransferCallbacks(getStorageKey, {
    mode: 'online',
    seed,
    commitProfile,
  });

  const handleSetDiplomacy = (targetUsername, relation) => {
    if (!targetUsername || !['neutral', 'ally', 'enemy'].includes(relation)) return;
    commitProfile((p) => ({
      ...p,
      diplomacy: {
        ...(p.diplomacy ?? {}),
        [targetUsername]: relation,
      },
    }));
  };

  return (
    <PlayableVillageWorkspace
      key={`online-${username}-${seed}-${activeCoords.x}-${activeCoords.y}-${resetNonce}`}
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
      onRegisterIncomingAttack={transferCallbacks.onRegisterIncomingAttack}
      onClearIncomingAttack={transferCallbacks.onClearIncomingAttack}
      onSpyMissionArrive={transferCallbacks.onSpyMissionArrive}
      onWarAttackArrive={transferCallbacks.onWarAttackArrive}
      onSetDiplomacy={handleSetDiplomacy}
      onStartNewVillage={handleStartNewVillage}
      onResetSeed={handleResetSeed}
    />
  );
}

/**
 * Sandbox Page (`/sandbox`): localhost-persisted world & territory visualizer + playable sandbox
 * with Stage 2 Dev overlays, Fog toggle, Top/Left controls layout, and speed multiplier.
 *
 * @returns {import('react').JSX.Element}
 */
function SandboxPage() {
  const [config, setConfig] = useState(loadSandboxConfig);
  const [username, setUsername] = useState(loadActiveUsername);
  const [resetNonce, setResetNonce] = useState(0);
  const [selectedCoords, setSelectedCoords] = useState(null);
  const [hoveredSubTile, setHoveredSubTile] = useState(null);
  const [profileMap, setProfileMap] = useState({});

  const profileCacheKey = `sandbox|${config.seed}|${username}|${resetNonce}`;
  const sandboxTechKey = getUserProfileKey('sandbox', username, config.seed);
  const sandboxMarketKey = `obelisk_sandbox_market_${config.seed}_${SAVE_STORAGE_VERSION}`;
  const getSandboxStorageKey = (x, y) => getTileVillageKey('sandbox', config.seed, x, y);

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

  const rawProfile = profileMap[profileCacheKey] ?? loadUserProfile('sandbox', username, config.seed);
  const abandonedVillages = useMemo(
    () => rawProfile.abandonedCoords ?? [],
    [rawProfile.abandonedCoords],
  );
  const validSavedOwned = (rawProfile.ownedCoords ?? []).filter(
    (c) =>
      Number.isInteger(c?.x) &&
      Number.isInteger(c?.y) &&
      c.x >= 0 &&
      c.y >= 0 &&
      c.x < continent.size &&
      c.y < continent.size,
  );

  const existingForeignCoords = useMemo(() => {
    const others = loadOtherContinentVillages({
      mode: 'sandbox',
      seed: config.seed,
      continent,
      ownedTerritories: validSavedOwned,
      abandonedCoords: abandonedVillages,
      activeUsername: username,
    });
    return others
      .filter((v) => v.ownerUsername !== username)
      .map((v) => ({ x: v.x, y: v.y }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.seed, continent, username, resetNonce, rawProfile.ownedCoords.length, abandonedVillages.length]);

  const spawnBaseSeed = username === DEFAULT_USERNAME ? config.seed : `${config.seed}:user:${username}`;
  const fallbackStarterTile = useMemo(() => {
    if (validSavedOwned.length > 0) return validSavedOwned[0];
    return pickStarterSpawnTile(continent, spawnBaseSeed, [...abandonedVillages, ...existingForeignCoords]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [continent, spawnBaseSeed, validSavedOwned.length, abandonedVillages.length, existingForeignCoords.length]);

  const spawnTile =
    validSavedOwned.length > 0
      ? validSavedOwned[0]
      : { x: fallbackStarterTile.x, y: fallbackStarterTile.y };

  const ownedTerritories = useMemo(
    () => (validSavedOwned.length > 0 ? validSavedOwned : [spawnTile]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rawProfile.ownedCoords, spawnTile.x, spawnTile.y, continent.size],
  );

  // Lock newly assigned starter tile into the user's profile immediately so switching users never shifts coords.
  useEffect(() => {
    if (validSavedOwned.length === 0) {
      const nextProfile = {
        ...rawProfile,
        ownedCoords: [{ x: spawnTile.x, y: spawnTile.y }],
      };
      saveUserProfile('sandbox', username, config.seed, nextProfile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileCacheKey, validSavedOwned.length, spawnTile.x, spawnTile.y]);

  const commitProfile = (patchFn) => {
    const current = loadUserProfile('sandbox', username, config.seed);
    const base = {
      ...current,
      ownedCoords: current.ownedCoords.length > 0 ? current.ownedCoords : ownedTerritories,
    };
    const next = patchFn(base);
    saveUserProfile('sandbox', username, config.seed, next);
    setProfileMap((prev) => ({ ...prev, [profileCacheKey]: next }));
  };

  const handleChangeUsername = (rawName) => {
    const clean = sanitizeUsername(rawName);
    if (clean === username) return;
    // Guarantee outgoing user's starter tile is locked before switching away.
    const currentProfile = loadUserProfile('sandbox', username, config.seed);
    if (currentProfile.ownedCoords.length === 0) {
      saveUserProfile('sandbox', username, config.seed, {
        ...currentProfile,
        ownedCoords: ownedTerritories,
      });
    }
    saveActiveUsername(clean);
    setUsername(clean);
    setSelectedCoords(null);
  };

  const initializeCopperColonyAt = (x, y) => {
    const targetKey = getSandboxStorageKey(x, y);
    try {
      if (!window.localStorage.getItem(targetKey)) {
        const techsRaw = window.localStorage.getItem(`${sandboxTechKey}:techs`);
        const bpsRaw = window.localStorage.getItem(`${sandboxTechKey}:blueprints`);
        const fogRaw = window.localStorage.getItem(`${sandboxTechKey}:continentFog`);
        const colonyState = createInitialVillageState({
          sessionKey: `${targetKey}|${config.seed}|${x},${y}|${continent.size}|${config.territorySize}`,
          seed: config.seed,
          spawnTile: { x, y },
          continentSize: continent.size,
          territorySize: config.territorySize,
          ownerUsername: username,
          globalUnlockedTechs: techsRaw ? JSON.parse(techsRaw) : null,
          globalUnlockedBlueprints: bpsRaw ? JSON.parse(bpsRaw) : null,
          globalContinentFogIndices: fogRaw ? JSON.parse(fogRaw) : null,
          startAsCopperColony: true,
        });
        window.localStorage.setItem(targetKey, JSON.stringify(colonyState));
      }
    } catch {
      // Ignore storage errors cleanly.
    }
  };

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
    initializeCopperColonyAt(nextColony.x, nextColony.y);
    commitProfile((p) => ({
      ...p,
      ownedCoords: p.ownedCoords.some((c) => c.x === nextColony.x && c.y === nextColony.y)
        ? p.ownedCoords
        : [...p.ownedCoords, { x: nextColony.x, y: nextColony.y }],
    }));
    setSelectedCoords({ x: nextColony.x, y: nextColony.y });
  };

  const handleStartNewVillage = (prevCoords) => {
    let nextSelected = null;
    commitProfile((p) => {
      const nextAbandoned = (p.abandonedCoords ?? []).some(
        (c) => c.x === prevCoords.x && c.y === prevCoords.y,
      )
        ? p.abandonedCoords
        : [...(p.abandonedCoords ?? []), { x: prevCoords.x, y: prevCoords.y }];
      const remainingOwned = (p.ownedCoords ?? []).filter(
        (c) => !(c.x === prevCoords.x && c.y === prevCoords.y),
      );
      if (remainingOwned.length === 0) {
        const nextSpawn = pickStarterSpawnTile(
          continent,
          `${spawnBaseSeed}:relocate:${nextAbandoned.length}`,
          [...nextAbandoned, ...existingForeignCoords],
        );
        nextSelected = { x: nextSpawn.x, y: nextSpawn.y };
        return {
          ...p,
          abandonedCoords: nextAbandoned,
          ownedCoords: [nextSelected],
        };
      }
      nextSelected = remainingOwned[0];
      return {
        ...p,
        abandonedCoords: nextAbandoned,
        ownedCoords: remainingOwned,
      };
    });
    if (nextSelected) setSelectedCoords(nextSelected);
  };

  const handleResetSeed = () => {
    wipeSeedStorage('sandbox', config.seed);
    clearContinentTransit('sandbox', config.seed);
    clearTransferCache();
    saveActiveUsername(DEFAULT_USERNAME);
    setUsername(DEFAULT_USERNAME);
    setSelectedCoords(null);
    setProfileMap({});
    setResetNonce((n) => n + 1);
  };

  const handleConquerComplete = ({ x, y }) => {
    const targetKey = getSandboxStorageKey(x, y);
    try {
      const raw = window.localStorage.getItem(targetKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        const revived = {
          ...parsed,
          ownerUsername: username,
          isAbandoned: false,
          starvationDays: 0,
          efficiencyPenalty: 0,
          starvationPopLoss: 0,
          buildings: (parsed.buildings ?? []).map((b) => ({
            ...b,
            condition: Math.max(60, b.condition ?? 60),
            graceDaysRemaining: BUILDING_DEGRADATION_GRACE_DAYS,
          })),
          logs: [`Conquered and revived by your Knight!`, ...(parsed.logs ?? [])].slice(0, MAX_VILLAGE_LOGS),
        };
        window.localStorage.setItem(targetKey, JSON.stringify(revived));
      }
    } catch {
      // Ignore storage errors cleanly.
    }

    commitProfile((p) => ({
      ...p,
      abandonedCoords: (p.abandonedCoords ?? []).filter((c) => !(c.x === x && c.y === y)),
      ownedCoords: p.ownedCoords.some((c) => c.x === x && c.y === y)
        ? p.ownedCoords
        : [...p.ownedCoords, { x, y }],
    }));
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
  const transferCallbacks = createSettlementTransferCallbacks(getSandboxStorageKey, {
    mode: 'sandbox',
    seed: config.seed,
    commitProfile,
  });

  const handleSetDiplomacy = (targetUsername, relation) => {
    if (!targetUsername || !['neutral', 'ally', 'enemy'].includes(relation)) return;
    commitProfile((p) => ({
      ...p,
      diplomacy: {
        ...(p.diplomacy ?? {}),
        [targetUsername]: relation,
      },
    }));
  };

  const handleSpawnAbandoned = () => {
    const exclude = [...abandonedVillages, ...ownedTerritories, ...existingForeignCoords];
    const target = pickStarterSpawnTile(
      continent,
      `${spawnBaseSeed}:abandoned:${abandonedVillages.length}`,
      exclude,
    );
    if (
      !target?.buildable ||
      target.isObelisk ||
      target.isRuin ||
      exclude.some((t) => t.x === target.x && t.y === target.y)
    ) {
      return;
    }
    const tier = 2 + (abandonedVillages.length % 3); // T2, T3, T4 cycle
    const targetKey = getSandboxStorageKey(target.x, target.y);
    try {
      const abState = createInitialVillageState({
        sessionKey: `${targetKey}|${config.seed}|${target.x},${target.y}|${continent.size}|${config.territorySize}`,
        seed: config.seed,
        spawnTile: { x: target.x, y: target.y },
        continentSize: continent.size,
        territorySize: config.territorySize,
        ownerUsername: 'Bandits',
        startAsCopperColony: true,
      });
      abState.isAbandoned = true;
      abState.loyalty = 100;
      abState.units = {
        ...(abState.units ?? {}),
        spearman: 6 * tier,
        archer: 3 * tier,
      };
      abState.buildings = abState.buildings.map((b) =>
        b.buildingId === 'main' ? { ...b, tier, condition: 65 } : { ...b, condition: 60 },
      );
      abState.wall = { tier, level: 1, status: 'active', condition: 80, graceDaysRemaining: 0 };
      abState.inventory = {
        ...abState.inventory,
        wood_logs: 150 * tier,
        stone_blocks: 100 * tier,
        berries: 120 * tier,
        copper_ingot: 25 * tier,
      };
      window.localStorage.setItem(targetKey, JSON.stringify(abState));
    } catch {
      // Ignore storage errors cleanly.
    }
    commitProfile((p) => ({
      ...p,
      abandonedCoords: (p.abandonedCoords ?? []).some((c) => c.x === target.x && c.y === target.y)
        ? p.abandonedCoords
        : [...(p.abandonedCoords ?? []), { x: target.x, y: target.y }],
    }));
  };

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
    commitProfile((p) => ({
      ...p,
      abandonedCoords: (p.abandonedCoords ?? []).filter(
        (c) => !(c.x === activeCoords.x && c.y === activeCoords.y),
      ),
      ownedCoords: p.ownedCoords.some((c) => c.x === activeCoords.x && c.y === activeCoords.y)
        ? p.ownedCoords
        : [...p.ownedCoords, { x: activeCoords.x, y: activeCoords.y }],
    }));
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
      onSpawnAbandoned={handleSpawnAbandoned}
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
      controlsLayout={config.controlsLayout ?? 'top'}
      onToggleControlsLayout={() =>
        setConfig((prev) => ({
          ...prev,
          controlsLayout: prev.controlsLayout === 'left' ? 'top' : 'left',
        }))
      }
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
        diplomacyMap: rawProfile.diplomacy ?? {},
      }),
    [config.seed, continent, ownedTerritories, activeCoords, abandonedVillages, username, rawProfile.diplomacy],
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
    initializeCopperColonyAt(x, y);
    commitProfile((p) => ({
      ...p,
      ownedCoords: p.ownedCoords.some((c) => c.x === x && c.y === y)
        ? p.ownedCoords
        : [...p.ownedCoords, { x, y }],
    }));
  };

  const handleTestCreateSettlement = ({ x, y }) => {
    const targetTile = continent.tiles?.[y * continent.size + x];
    if (
      !targetTile?.buildable ||
      targetTile?.isObelisk ||
      targetTile?.isRuin ||
      ownedTerritories.some((t) => t.x === x && t.y === y) ||
      abandonedVillages.some((a) => a.x === x && a.y === y) ||
      existingForeignCoords.some((f) => f.x === x && f.y === y)
    ) {
      return;
    }
    initializeCopperColonyAt(x, y);
    // Reveal the 3x3 fog ring around the new Test Mode settlement in the user's shared continent fog.
    try {
      const fogKey = `${sandboxTechKey}:continentFog`;
      const fogRaw = window.localStorage.getItem(fogKey);
      const mask = new Uint8Array(continent.size * continent.size);
      if (fogRaw) {
        const parsed = JSON.parse(fogRaw);
        if (Array.isArray(parsed)) {
          for (const idx of parsed) {
            if (idx >= 0 && idx < mask.length) mask[idx] = 1;
          }
        }
      }
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < continent.size && ny >= 0 && ny < continent.size) {
            mask[ny * continent.size + nx] = 1;
          }
        }
      }
      const indices = [];
      for (let i = 0; i < mask.length; i += 1) {
        if (mask[i] === 1) indices.push(i);
      }
      window.localStorage.setItem(fogKey, JSON.stringify(indices));
    } catch {
      // Ignore storage errors cleanly.
    }
    commitProfile((p) => ({
      ...p,
      ownedCoords: p.ownedCoords.some((c) => c.x === x && c.y === y)
        ? p.ownedCoords
        : [...p.ownedCoords, { x, y }],
    }));
    setSelectedCoords({ x, y });
  };

  return (
    <PlayableVillageWorkspace
      key={`sandbox-${username}-${resetNonce}`}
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
      onRegisterIncomingAttack={transferCallbacks.onRegisterIncomingAttack}
      onClearIncomingAttack={transferCallbacks.onClearIncomingAttack}
      onSpyMissionArrive={transferCallbacks.onSpyMissionArrive}
      onWarAttackArrive={transferCallbacks.onWarAttackArrive}
      onStartNewVillage={handleStartNewVillage}
      onReviveVillage={handleReviveVillage}
      onResetSeed={handleResetSeed}
      onTestCreateSettlement={handleTestCreateSettlement}
      onSetDiplomacy={handleSetDiplomacy}
      controlsLayout={config.controlsLayout ?? 'top'}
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
