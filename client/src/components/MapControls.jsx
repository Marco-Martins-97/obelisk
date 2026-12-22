import { useState } from 'react';
import { ALL_CLIMATE_EVENT_DEFS, DAYS_PER_MONTH, DAYS_PER_YEAR, ORES, RESOURCES } from '@obelisk/shared';

const BASE_DEV_LAYERS = [
  { id: 'biome', label: 'Biome' },
  { id: 'elevation', label: 'Elevation' },
  { id: 'temperature', label: 'Temperature' },
  { id: 'moisture', label: 'Moisture' },
  { id: 'rock', label: 'Top Stone' },
  { id: 'deepRock', label: 'Deep Stone' },
  { id: 'forest', label: 'Forest' },
];

const REMAINING_RESOURCE_LAYERS = [
  { id: 'rem:wood', label: 'Rem. Wood' },
  { id: 'rem:stone', label: 'Rem. Stone' },
  { id: 'rem:clay', label: 'Rem. Clay' },
  { id: 'rem:ores', label: 'Rem. Ores' },
];

/**
 * Top control bar for switching between Gameplay and Dev map views,
 * toggling Dev data layers (including per-ore Territory layers), and configuring seed & sizes.
 *
 * @param {object} props
 * @param {string} props.seed
 * @param {(nextSeed: string) => void} props.onApplySeed
 * @param {() => void} props.onRandomizeSeed
 * @param {number} props.continentSize
 * @param {(size: number) => void} props.onContinentSizeChange
 * @param {number} props.territorySize
 * @param {(size: number) => void} props.onTerritorySizeChange
 * @param {'gameplay' | 'dev'} props.viewMode
 * @param {(mode: 'gameplay' | 'dev') => void} props.onViewModeChange
 * @param {string} props.devLayer
 * @param {(layer: string) => void} props.onDevLayerChange
 * @param {Array<string>} props.availableOres - Ores hosted by the selected tile's rockType.
 * @param {boolean} props.highlightUnbuildable
 * @param {(show: boolean) => void} props.onToggleUnbuildable
 * @param {boolean} props.showObelisk
 * @param {(show: boolean) => void} props.onToggleObelisk
 * @param {boolean} [props.showFog=true]
 * @param {(show: boolean) => void} [props.onToggleFog]
 * @param {() => void} [props.onUnlockTerritory]
 * @param {() => void} [props.onUnlockContinent]
 * @param {() => void} [props.onSpawnColony]
 * @param {(days: number) => void} [props.onJumpDays]
 * @param {(params: { resourceId: string, amount: number }) => void} [props.onGrantResource]
 * @param {boolean} [props.testMode=false]
 * @param {(enabled: boolean) => void} [props.onToggleTestMode]
 * @returns {import('react').JSX.Element}
 */
export default function MapControls({
  seed,
  onApplySeed,
  onRandomizeSeed,
  continentSize,
  onContinentSizeChange,
  territorySize,
  onTerritorySizeChange,
  viewMode,
  onViewModeChange,
  devLayer,
  onDevLayerChange,
  availableOres,
  highlightUnbuildable,
  onToggleUnbuildable,
  showObelisk,
  onToggleObelisk,
  showFog = true,
  onToggleFog,
  onUnlockTerritory,
  onUnlockContinent,
  onSpawnColony,
  onSpawnAbandoned,
  onJumpDays,
  onGrantResource,
  testMode = false,
  onToggleTestMode,
  isAbandoned = false,
  onReviveVillage,
  onTriggerClimateEvent,
  onClearClimateEvents,
  activeForcedClimateCount = 0,
  username = 'User',
  onChangeUsername = null,
  controlsLayout = 'top',
  onToggleControlsLayout = null,
}) {
  const isLeft = controlsLayout === 'left';
  const [draftSeed, setDraftSeed] = useState(seed);
  const [prevSeed, setPrevSeed] = useState(seed);
  const [draftUsername, setDraftUsername] = useState(username);
  const [prevUsername, setPrevUsername] = useState(username);
  const [selectedResourceId, setSelectedResourceId] = useState('sticks');
  const [resourceAmount, setResourceAmount] = useState(50);
  const [selectedClimateId, setSelectedClimateId] = useState('random');

  if (prevSeed !== seed) {
    setPrevSeed(seed);
    setDraftSeed(seed);
  }
  if (prevUsername !== username) {
    setPrevUsername(username);
    setDraftUsername(username);
  }

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleaned = draftSeed.trim();
    if (cleaned) onApplySeed(cleaned);
  };

  const handleUsernameSubmit = (e) => {
    e.preventDefault();
    if (!onChangeUsername) return;
    const cleaned = draftUsername.trim();
    if (cleaned) onChangeUsername(cleaned);
  };

  return (
    <section
      aria-label="Sandbox map controls"
      className={
        isLeft
          ? 'flex flex-col gap-3 rounded-lg border border-slate-800 bg-slate-900/90 p-3'
          : 'border-b border-slate-800 bg-slate-900/90 px-4 py-3'
      }
    >
      <div
        className={
          isLeft
            ? 'flex flex-col gap-2.5'
            : 'mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3'
        }
      >
        <div className={isLeft ? 'flex flex-col gap-2' : 'flex flex-wrap items-center gap-3'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              className="inline-flex rounded-lg border border-slate-700 bg-slate-950 p-0.5 text-xs"
              role="group"
              aria-label="Map view mode"
            >
              <button
                type="button"
                aria-pressed={viewMode === 'gameplay'}
                onClick={() => onViewModeChange('gameplay')}
                className={`rounded-md px-3 py-1 font-medium transition ${
                  viewMode === 'gameplay'
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Gameplay
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'dev'}
                onClick={() => onViewModeChange('dev')}
                className={`rounded-md px-3 py-1 font-medium transition ${
                  viewMode === 'dev'
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Dev
              </button>
            </div>

            {onToggleControlsLayout && (
              <button
                type="button"
                aria-label="Toggle controls layout"
                onClick={onToggleControlsLayout}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-amber-400/70 hover:text-amber-200"
              >
                {isLeft ? 'Dock Top' : 'Dock Left'}
              </button>
            )}
          </div>

          {onToggleFog && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={showFog}
                onChange={(e) => onToggleFog(e.target.checked)}
                className="accent-amber-400"
              />
              Fog of War
            </label>
          )}

          {onChangeUsername && (
            <form
              onSubmit={handleUsernameSubmit}
              className={
                isLeft
                  ? 'flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-2 text-xs'
                  : 'inline-flex items-center gap-1.5 border-l border-slate-800 pl-3 text-xs'
              }
            >
              <label htmlFor="sandbox-username-input" className="text-slate-400">
                User
              </label>
              <input
                id="sandbox-username-input"
                type="text"
                maxLength={24}
                value={draftUsername}
                onChange={(e) => setDraftUsername(e.target.value)}
                className="w-28 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-emerald-300 focus:border-emerald-400 focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-md border border-emerald-700/70 bg-emerald-950/60 px-2 py-1 font-medium text-emerald-200 hover:bg-emerald-900/70"
              >
                Switch
              </button>
            </form>
          )}
        </div>

        <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="world-seed-input" className="text-slate-400">
            Seed
          </label>
          <input
            id="world-seed-input"
            type="text"
            value={draftSeed}
            onChange={(e) => setDraftSeed(e.target.value)}
            className="w-36 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-slate-100 focus:border-amber-400 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-md bg-slate-800 px-2.5 py-1 font-medium text-slate-100 hover:bg-slate-700"
          >
            Apply
          </button>
          <button
            type="button"
            onClick={onRandomizeSeed}
            className="rounded-md border border-slate-700 px-2.5 py-1 font-medium text-slate-200 hover:bg-slate-800"
          >
            Randomize
          </button>

          <label htmlFor="continent-size-input" className="ml-2 text-slate-400">
            Continent
          </label>
          <input
            id="continent-size-input"
            type="number"
            min={10}
            max={300}
            value={continentSize}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (Number.isInteger(val) && val >= 10 && val <= 300) onContinentSizeChange(val);
            }}
            className="w-16 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
          />

          <label htmlFor="territory-size-input" className="text-slate-400">
            Territory
          </label>
          <input
            id="territory-size-input"
            type="number"
            min={9}
            max={75}
            value={territorySize}
            onChange={(e) => {
              const val = Number(e.target.value);
              if (Number.isInteger(val) && val >= 9 && val <= 75) onTerritorySizeChange(val);
            }}
            className="w-16 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
          />
        </form>
      </div>

      {viewMode === 'dev' && (
        <div
          className={
            isLeft
              ? 'flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-2 text-xs'
              : 'mx-auto mt-2.5 flex max-w-7xl flex-wrap items-center gap-2 text-xs'
          }
        >
          <span className="text-slate-400">Layer:</span>
          {BASE_DEV_LAYERS.map((layer) => (
            <button
              key={layer.id}
              type="button"
              aria-pressed={devLayer === layer.id}
              onClick={() => onDevLayerChange(layer.id)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                devLayer === layer.id
                  ? 'bg-sky-500/20 text-sky-300 ring-1 ring-sky-400'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {layer.label}
            </button>
          ))}

          <span className="ml-2 text-slate-400">Ores:</span>
          {availableOres.map((oreId) => {
            const layerId = `ore:${oreId}`;
            const oreName = ORES[oreId]?.name ?? oreId;
            return (
              <button
                key={layerId}
                type="button"
                aria-pressed={devLayer === layerId}
                onClick={() => onDevLayerChange(layerId)}
                className={`rounded-md px-2.5 py-1 font-medium transition ${
                  devLayer === layerId
                    ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-400'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {oreName}
              </button>
            );
          })}

          <span className="ml-2 text-slate-400">Remaining:</span>
          {REMAINING_RESOURCE_LAYERS.map((layer) => (
            <button
              key={layer.id}
              type="button"
              aria-pressed={devLayer === layer.id}
              onClick={() => onDevLayerChange(layer.id)}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                devLayer === layer.id
                  ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {layer.label}
            </button>
          ))}

          <div className={isLeft ? 'flex flex-col gap-1.5 pt-1' : 'ml-auto flex items-center gap-3'}>
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-300">
              <input
                type="checkbox"
                checked={highlightUnbuildable}
                onChange={(e) => onToggleUnbuildable(e.target.checked)}
                className="accent-rose-500"
              />
              Unbuildable (60% Red)
            </label>

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-slate-300">
              <input
                type="checkbox"
                checked={showObelisk}
                onChange={(e) => onToggleObelisk(e.target.checked)}
                className="accent-amber-400"
              />
              Show Obelisk Marker
            </label>
          </div>
        </div>
      )}

      {(onUnlockTerritory || onUnlockContinent || onSpawnColony || onToggleTestMode || onJumpDays || onGrantResource || onTriggerClimateEvent || (isAbandoned && onReviveVillage)) && (
        <div
          aria-label="Sandbox cheat tools"
          className={
            isLeft
              ? 'flex flex-col gap-2 border-t border-slate-800 pt-2.5 text-xs'
              : 'mx-auto mt-2.5 flex max-w-7xl flex-wrap items-center gap-2 border-t border-slate-800 pt-2.5 text-xs'
          }
        >
          {onToggleTestMode && (
            <button
              type="button"
              aria-pressed={Boolean(testMode)}
              onClick={() => onToggleTestMode(!testMode)}
              className={`rounded-md border px-2.5 py-1 font-semibold transition ${
                testMode
                  ? 'border-fuchsia-400 bg-fuchsia-500 text-slate-950'
                  : 'border-fuchsia-700/70 bg-fuchsia-950/60 text-fuchsia-200 hover:bg-fuchsia-900/70'
              }`}
            >
              Test Mode: {testMode ? 'ON (Free & Instant)' : 'OFF'}
            </button>
          )}
          {isAbandoned && onReviveVillage && (
            <button
              type="button"
              onClick={onReviveVillage}
              className="rounded-md border border-emerald-500 bg-emerald-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-emerald-400"
            >
              Revive Village
            </button>
          )}
          {onUnlockTerritory && (
            <button
              type="button"
              onClick={onUnlockTerritory}
              className="rounded-md border border-emerald-700/70 bg-emerald-950/60 px-2.5 py-1 font-medium text-emerald-200 hover:bg-emerald-900/70"
            >
              Unlock Map
            </button>
          )}
          {onUnlockContinent && (
            <button
              type="button"
              onClick={onUnlockContinent}
              className="rounded-md border border-emerald-700/70 bg-emerald-950/60 px-2.5 py-1 font-medium text-emerald-200 hover:bg-emerald-900/70"
            >
              Unlock Continent
            </button>
          )}
          {onSpawnColony && (
            <button
              type="button"
              onClick={onSpawnColony}
              className="rounded-md border border-violet-700/70 bg-violet-950/60 px-2.5 py-1 font-medium text-violet-200 hover:bg-violet-900/70"
            >
              + Spawn Colony
            </button>
          )}
          {onSpawnAbandoned && (
            <button
              type="button"
              onClick={onSpawnAbandoned}
              className="rounded-md border border-rose-700/70 bg-rose-950/60 px-2.5 py-1 font-medium text-rose-200 hover:bg-rose-900/70"
            >
              + Spawn Abandoned
            </button>
          )}

          {onJumpDays && (
            <div
              className={
                isLeft
                  ? 'flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-2'
                  : 'flex items-center gap-1.5 border-l border-slate-800 pl-2'
              }
            >
              <button
                type="button"
                onClick={() => onJumpDays(1)}
                className="rounded-md border border-sky-700/70 bg-sky-950/60 px-2.5 py-1 font-medium text-sky-200 hover:bg-sky-900/70"
              >
                +1 Day
              </button>
              <button
                type="button"
                onClick={() => onJumpDays(DAYS_PER_MONTH)}
                className="rounded-md border border-sky-700/70 bg-sky-950/60 px-2.5 py-1 font-medium text-sky-200 hover:bg-sky-900/70"
              >
                +1 Month
              </button>
              <button
                type="button"
                onClick={() => onJumpDays(DAYS_PER_YEAR)}
                className="rounded-md border border-sky-700/70 bg-sky-950/60 px-2.5 py-1 font-medium text-sky-200 hover:bg-sky-900/70"
              >
                +1 Year
              </button>
            </div>
          )}

          {onGrantResource && (
            <div className={isLeft ? 'flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-2' : 'ml-auto flex flex-wrap items-center gap-1.5'}>
              <select
                aria-label="Sandbox resource"
                value={selectedResourceId}
                onChange={(e) => setSelectedResourceId(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              >
                {Object.values(RESOURCES).map((res) => (
                  <option key={res.id} value={res.id}>
                    {res.name}
                  </option>
                ))}
                <option value="water">Water Jars</option>
              </select>
              <input
                type="number"
                min={1}
                max={100000}
                aria-label="Sandbox resource amount"
                value={resourceAmount}
                onChange={(e) => setResourceAmount(Math.max(1, Number(e.target.value) || 1))}
                className="w-20 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-center font-mono text-slate-100"
              />
              <button
                type="button"
                onClick={() =>
                  onGrantResource({ resourceId: selectedResourceId, amount: resourceAmount })
                }
                className="rounded-md bg-amber-500 px-2.5 py-1 font-semibold text-slate-950 hover:bg-amber-400"
              >
                Add Resource
              </button>
            </div>
          )}

          {onTriggerClimateEvent && (
            <div
              className={
                isLeft
                  ? 'flex flex-wrap items-center gap-1.5 border-t border-slate-800 pt-2'
                  : 'flex flex-wrap items-center gap-1.5 border-l border-slate-800 pl-2'
              }
            >
              <select
                aria-label="Sandbox climate event"
                value={selectedClimateId}
                onChange={(e) => setSelectedClimateId(e.target.value)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
              >
                <option value="random">Random Climate Event</option>
                {ALL_CLIMATE_EVENT_DEFS.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.name} ({ev.scope})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onTriggerClimateEvent(selectedClimateId)}
                className="rounded-md border border-cyan-600/70 bg-cyan-950/60 px-2.5 py-1 font-semibold text-cyan-200 hover:bg-cyan-900/70"
              >
                Trigger Event
              </button>
              {activeForcedClimateCount > 0 && onClearClimateEvents && (
                <button
                  type="button"
                  onClick={onClearClimateEvents}
                  className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-slate-300 hover:bg-slate-800"
                >
                  Clear Events ({activeForcedClimateCount})
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
