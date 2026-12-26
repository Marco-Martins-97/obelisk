import { useMemo, useState } from 'react';
import {
  BUILDINGS,
  calculateBuildingRepairCost,
  calculateRepairAllCost,
  calculateSelectedRepairCost,
  calculateWallRepairCost,
  getBuildingTierConfig,
} from '@obelisk/shared';
import CostInline from './CostInline.jsx';
import SpriteIcon from './SpriteIcon.jsx';

const CATEGORY_MAP = {
  wall: 'defense',
  watchtower: 'defense',
  warehouse: 'storage',
  granary: 'storage',
  cistern: 'storage',
  barracks: 'military',
  siege_workshop: 'military',
  smithy: 'military',
  expedition_outpost: 'military',
  mine: 'production',
  quarry: 'production',
  clay_pit: 'production',
  timber_camp: 'production',
  kiln: 'production',
  foundry: 'production',
  workshop: 'production',
  windmill: 'production',
  watermill: 'production',
  farm: 'food',
  crop_field: 'food',
  greenhouse: 'food',
  orchard: 'food',
  animal_pen: 'food',
  apiary: 'food',
  firepit: 'food',
  port: 'food',
  main: 'infra',
  house: 'infra',
  well: 'infra',
  stables: 'infra',
  market: 'infra',
  academy: 'infra',
};

const STATUS_TABS = [
  { id: 'damaged', label: 'Damaged (<100%)' },
  { id: 'disabled', label: 'Disabled (0%)' },
  { id: 'all', label: 'All Buildings' },
];

const CATEGORY_TABS = [
  { id: 'all', label: 'All Types' },
  { id: 'defense', label: 'Defense' },
  { id: 'storage', label: 'Storage' },
  { id: 'military', label: 'Military' },
  { id: 'production', label: 'Production' },
  { id: 'food', label: 'Food' },
  { id: 'infra', label: 'Infra' },
];

/**
 * Interactive Maintenance & Repairs card grid (Option A — Compact 2-Column Tactile Cards)
 * mounted inside the `MAIN` building modal.
 * Supports a full-width pinned City Wall banner when damaged, status/category filtering,
 * card-click & checkbox selection with live cost sum, single-card Repair, Repair Selected,
 * and Repair All Damaged.
 *
 * @param {object} props
 * @returns {import('react').JSX.Element}
 */
export default function BuildingRepairTable({
  buildings = [],
  wall = null,
  inventory = {},
  isTestMode = false,
  isAbandoned = false,
  onRepairBuilding,
  onRepairWall,
  onRepairSelected,
  onRepairAll,
}) {
  const [statusFilter, setStatusFilter] = useState('damaged');
  const [catFilter, setCatFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState(() => new Set());

  const rows = useMemo(() => {
    const list = [];
    if (wall && (wall.level ?? 0) > 0 && wall.status !== 'constructing') {
      const wCond = Math.max(0, Math.min(100, wall.condition ?? 100));
      const wTierCfg = getBuildingTierConfig('wall', wall.tier ?? 2);
      list.push({
        id: '__wall__',
        isWall: true,
        buildingId: 'wall',
        name: wTierCfg?.name ?? 'City Wall',
        coords: 'MAIN',
        cat: 'defense',
        tier: wall.tier ?? 2,
        level: wall.level ?? 1,
        condition: wCond,
        cost: wCond < 100 ? calculateWallRepairCost(wall) : {},
      });
    }
    for (const b of buildings ?? []) {
      if (b.status && b.status !== 'active') continue;
      const cond = Math.max(0, Math.min(100, b.condition ?? 100));
      const def = BUILDINGS[b.buildingId];
      const tierCfg = getBuildingTierConfig(b.buildingId, b.tier ?? def?.tier ?? 1);
      list.push({
        id: b.instanceId,
        isWall: false,
        buildingId: b.buildingId,
        name: tierCfg?.name ?? def?.name ?? b.buildingId,
        coords: `(${b.x}, ${b.y})`,
        cat: CATEGORY_MAP[b.buildingId] ?? 'infra',
        tier: b.tier ?? def?.tier ?? 1,
        level: b.level ?? 1,
        condition: cond,
        cost: cond < 100 ? calculateBuildingRepairCost(b) : {},
      });
    }
    return list;
  }, [buildings, wall]);

  const damagedRows = rows.filter((r) => r.condition < 100);
  const disabledCount = rows.filter((r) => r.condition <= 0).length;
  const avgCond =
    rows.length > 0 ? Math.round(rows.reduce((s, r) => s + r.condition, 0) / rows.length) : 100;

  const visibleRows = rows
    .filter((r) =>
      statusFilter === 'all'
        ? true
        : statusFilter === 'disabled'
          ? r.condition <= 0
          : r.condition < 100,
    )
    .filter((r) => (catFilter === 'all' ? true : r.cat === catFilter))
    .sort(
      (a, b) =>
        (b.isWall && b.condition < 100 ? 1 : 0) - (a.isWall && a.condition < 100 ? 1 : 0) ||
        a.condition - b.condition,
    );

  const selectedDamagedIds = [...selectedIds].filter((id) =>
    damagedRows.some((r) => r.id === id),
  );
  const selectedCost = calculateSelectedRepairCost(buildings, selectedDamagedIds, wall);
  const allCost = calculateRepairAllCost(buildings, wall);
  const canAfford = (cost) =>
    isTestMode || Object.entries(cost).every(([k, v]) => (inventory[k] ?? 0) >= v);

  const allVisibleDamaged = visibleRows.filter((r) => r.condition < 100);
  const allVisibleSelected =
    allVisibleDamaged.length > 0 && allVisibleDamaged.every((r) => selectedIds.has(r.id));

  const toggleRow = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const r of allVisibleDamaged) next.delete(r.id);
      } else {
        for (const r of allVisibleDamaged) next.add(r.id);
      }
      return next;
    });
  };

  const pinnedWallRow = visibleRows.find((r) => r.isWall && r.condition < 100) ?? null;
  const gridRows = pinnedWallRow
    ? visibleRows.filter((r) => r.id !== pinnedWallRow.id)
    : visibleRows;

  const handleSingleRepair = (row) => {
    if (row.isWall) onRepairWall?.();
    else onRepairBuilding?.(row.id);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(row.id);
      return next;
    });
  };

  return (
    <section
      aria-label="Maintenance and repairs"
      className="space-y-2.5 rounded-lg border border-slate-700/80 bg-slate-950/75 p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div>
          <h3 className="font-semibold text-amber-300">Maintenance &amp; Repairs</h3>
          <p className="text-[10px] text-slate-400">
            0% structures are disabled until repaired (no level/tier drop). Click cards or checkboxes to batch repair.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
          <span className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5">
            Avg:{' '}
            <strong className={avgCond < 20 ? 'text-rose-400' : avgCond < 70 ? 'text-amber-300' : 'text-emerald-300'}>
              {avgCond}%
            </strong>
          </span>
          <span className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5">
            0%: <strong className="text-rose-400">{disabledCount}</strong>
          </span>
          <span className="rounded border border-slate-800 bg-slate-900 px-1.5 py-0.5">
            Damaged: <strong className="text-amber-300">{damagedRows.length}</strong>
          </span>
          <label className="ml-1 inline-flex cursor-pointer items-center gap-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-slate-300 hover:border-amber-500/60">
            <input
              type="checkbox"
              aria-label="Select all visible damaged structures"
              checked={allVisibleSelected}
              disabled={allVisibleDamaged.length === 0}
              onChange={toggleAllVisible}
              className="accent-amber-500"
            />
            <span>All Visible</span>
          </label>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
        <div className="flex flex-wrap gap-1">
          {STATUS_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusFilter(t.id)}
              className={`rounded border px-2 py-0.5 transition ${
                statusFilter === t.id
                  ? 'border-amber-500/80 bg-amber-500/20 font-semibold text-amber-200'
                  : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          {CATEGORY_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setCatFilter(t.id)}
              className={`rounded border px-1.5 py-0.5 transition ${
                catFilter === t.id
                  ? 'border-sky-500/80 bg-sky-500/20 font-semibold text-sky-200'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
        {visibleRows.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-700 px-3 py-6 text-center text-slate-500">
            No structures match these filters.
          </div>
        ) : (
          <>
            {pinnedWallRow && (() => {
              const isSel = selectedIds.has(pinnedWallRow.id);
              const affordable = canAfford(pinnedWallRow.cost);
              const barClass =
                pinnedWallRow.condition <= 0
                  ? 'bg-rose-500'
                  : pinnedWallRow.condition < 70
                    ? 'bg-amber-400'
                    : 'bg-emerald-400';
              return (
                <article
                  onClick={() => toggleRow(pinnedWallRow.id)}
                  className={`flex cursor-pointer flex-wrap items-center gap-2.5 rounded-lg border bg-gradient-to-r from-sky-950/60 via-slate-900/95 to-slate-900/95 p-2.5 transition ${
                    isSel
                      ? 'border-amber-400 ring-1 ring-amber-400/70'
                      : 'border-sky-500/60 hover:border-sky-400/80'
                  }`}
                >
                  <input
                    type="checkbox"
                    aria-label={`Select ${pinnedWallRow.name} ${pinnedWallRow.coords}`}
                    checked={isSel}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => toggleRow(pinnedWallRow.id)}
                    className="h-3.5 w-3.5 shrink-0 accent-amber-500"
                  />
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-md border border-sky-700/60 bg-slate-950">
                    <SpriteIcon sheet="buildings" name={`wall_t${pinnedWallRow.tier}`} size={24} />
                  </div>
                  <div className="min-w-[160px] flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-100">{pinnedWallRow.name}</span>
                      <span className="rounded border border-sky-500/40 bg-sky-500/20 px-1 py-0.5 text-[9px] font-bold uppercase text-sky-200">
                        WALL
                      </span>
                      {pinnedWallRow.condition <= 0 && (
                        <span className="rounded border border-rose-500/40 bg-rose-500/20 px-1 py-0.5 text-[9px] font-bold uppercase text-rose-200">
                          DISABLED
                        </span>
                      )}
                      <span className="font-mono text-[10px] text-slate-400">
                        T{pinnedWallRow.tier}·L{pinnedWallRow.level} · {pinnedWallRow.coords}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded bg-slate-950">
                        <div className={`h-full ${barClass}`} style={{ width: `${pinnedWallRow.condition}%` }} />
                      </div>
                      <span
                        className={`font-mono text-[10px] font-semibold ${
                          pinnedWallRow.condition <= 0
                            ? 'text-rose-400'
                            : pinnedWallRow.condition < 70
                              ? 'text-amber-300'
                              : 'text-emerald-300'
                        }`}
                      >
                        {Math.round(pinnedWallRow.condition)}%
                      </span>
                    </div>
                  </div>
                  <div className="text-[10px]">
                    <CostInline cost={pinnedWallRow.cost} inventory={inventory} />
                  </div>
                  <button
                    type="button"
                    disabled={isAbandoned || !affordable}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSingleRepair(pinnedWallRow);
                    }}
                    className={`rounded px-2.5 py-1 text-[10px] font-semibold ${
                      !isAbandoned && affordable
                        ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                        : 'cursor-not-allowed bg-slate-800 text-slate-500'
                    }`}
                  >
                    Repair
                  </button>
                </article>
              );
            })()}

            {gridRows.length > 0 && (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {gridRows.map((row) => {
                  const isDamaged = row.condition < 100;
                  const isSel = selectedIds.has(row.id);
                  const affordable = canAfford(row.cost);
                  const barClass =
                    row.condition <= 0
                      ? 'bg-rose-500'
                      : row.condition < 70
                        ? 'bg-amber-400'
                        : 'bg-emerald-400';
                  const toneClass = isSel
                    ? 'border-amber-400 ring-1 ring-amber-400/70'
                    : row.condition <= 0
                      ? 'border-rose-500/60 bg-rose-950/20 hover:bg-rose-950/30'
                      : 'border-slate-700/80 bg-slate-900/70 hover:border-slate-600 hover:bg-slate-900';

                  return (
                    <article
                      key={row.id}
                      onClick={() => isDamaged && toggleRow(row.id)}
                      className={`flex flex-col gap-1.5 rounded-lg border p-2.5 transition ${
                        isDamaged ? 'cursor-pointer' : ''
                      } ${toneClass}`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          aria-label={`Select ${row.name} ${row.coords}`}
                          checked={isSel}
                          disabled={!isDamaged}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleRow(row.id)}
                          className="h-3.5 w-3.5 shrink-0 accent-amber-500"
                        />
                        <div className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-slate-700/80 bg-slate-950">
                          <SpriteIcon sheet="buildings" name={`${row.buildingId}_t${row.tier}`} size={22} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="truncate font-semibold text-slate-100">{row.name}</span>
                            {row.isWall && (
                              <span className="rounded border border-sky-500/40 bg-sky-500/20 px-1 py-0.5 text-[9px] font-bold uppercase text-sky-200">
                                WALL
                              </span>
                            )}
                            {row.condition <= 0 && (
                              <span className="rounded border border-rose-500/40 bg-rose-500/20 px-1 py-0.5 text-[9px] font-bold uppercase text-rose-200">
                                DISABLED
                              </span>
                            )}
                            <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] uppercase text-slate-400">
                              {row.cat}
                            </span>
                          </div>
                          <div className="font-mono text-[10px] text-slate-400">
                            T{row.tier}·L{row.level} · {row.coords}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded bg-slate-950">
                          <div className={`h-full ${barClass}`} style={{ width: `${row.condition}%` }} />
                        </div>
                        <span
                          className={`font-mono text-[10px] ${
                            row.condition <= 0
                              ? 'font-bold text-rose-400'
                              : row.condition < 70
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }`}
                        >
                          {Math.round(row.condition)}%
                        </span>
                      </div>

                      <div className="mt-auto flex items-center justify-between gap-2 border-t border-slate-800/80 pt-1.5">
                        <div className="min-w-0 flex-1 text-[10px]">
                          {isDamaged ? (
                            <CostInline cost={row.cost} inventory={inventory} />
                          ) : (
                            <span className="font-medium text-emerald-400">Healthy</span>
                          )}
                        </div>
                        {isDamaged ? (
                          <button
                            type="button"
                            disabled={isAbandoned || !affordable}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSingleRepair(row);
                            }}
                            className={`shrink-0 rounded px-2 py-0.5 text-[10px] font-semibold ${
                              !isAbandoned && affordable
                                ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                                : 'cursor-not-allowed bg-slate-800 text-slate-500'
                            }`}
                          >
                            Repair
                          </button>
                        ) : (
                          <span className="text-[10px] font-mono text-emerald-400/80">100%</span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/95 px-2.5 py-2 text-[11px] backdrop-blur">
        <div className="min-w-0 flex-1">
          <span className="text-slate-400">Selected ({selectedDamagedIds.length}): </span>
          {selectedDamagedIds.length > 0 ? (
            <CostInline cost={selectedCost} inventory={inventory} />
          ) : (
            <span className="text-slate-500">Click cards or checkboxes to batch repair</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isAbandoned || selectedDamagedIds.length === 0 || !canAfford(selectedCost)}
            onClick={() => {
              onRepairSelected?.(selectedDamagedIds);
              setSelectedIds(new Set());
            }}
            className="rounded bg-sky-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            Repair Selected ({selectedDamagedIds.length})
          </button>
          <button
            type="button"
            disabled={isAbandoned || damagedRows.length === 0 || !canAfford(allCost)}
            onClick={() => {
              onRepairAll?.();
              setSelectedIds(new Set());
            }}
            className="rounded bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
          >
            Repair All ({damagedRows.length})
          </button>
        </div>
      </div>
    </section>
  );
}
