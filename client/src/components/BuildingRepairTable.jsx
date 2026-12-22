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
 * Interactive Maintenance & Repairs table mounted inside the `MAIN` building modal.
 * Supports City Wall pinning, status/category filtering, per-row selection with live cost sum,
 * single-row Repair, Repair Selected, and Repair All Damaged.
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

  return (
    <section
      aria-label="Maintenance and repairs table"
      className="space-y-2.5 rounded-lg border border-slate-700/80 bg-slate-950/75 p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div>
          <h3 className="font-semibold text-amber-300">Maintenance &amp; Repairs</h3>
          <p className="text-[10px] text-slate-400">
            0% structures are disabled until repaired (no level/tier drop). Wall pinned when damaged.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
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

      <div className="max-h-56 overflow-x-auto overflow-y-auto rounded border border-slate-800">
        <table className="w-full text-left text-[11px]">
          <thead className="sticky top-0 bg-slate-950 text-[10px] uppercase tracking-wider text-slate-400">
            <tr>
              <th className="w-7 px-2 py-1.5">
                <input
                  type="checkbox"
                  aria-label="Select all visible damaged structures"
                  checked={allVisibleSelected}
                  disabled={allVisibleDamaged.length === 0}
                  onChange={toggleAllVisible}
                  className="accent-amber-500"
                />
              </th>
              <th className="px-2 py-1.5">Structure</th>
              <th className="px-2 py-1.5">T/Lv</th>
              <th className="w-28 px-2 py-1.5">Cond ↑</th>
              <th className="px-2 py-1.5">Cost</th>
              <th className="px-2 py-1.5 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80 bg-slate-900/50">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-4 text-center text-slate-500">
                  No structures match these filters.
                </td>
              </tr>
            ) : (
              visibleRows.map((row) => {
                const isDamaged = row.condition < 100;
                const affordable = canAfford(row.cost);
                const barClass =
                  row.condition <= 0
                    ? 'bg-rose-500'
                    : row.condition < 70
                      ? 'bg-amber-400'
                      : 'bg-emerald-400';
                return (
                  <tr key={row.id} className={row.isWall && isDamaged ? 'bg-sky-950/25' : ''}>
                    <td className="px-2 py-1.5">
                      <input
                        type="checkbox"
                        aria-label={`Select ${row.name} ${row.coords}`}
                        checked={selectedIds.has(row.id)}
                        disabled={!isDamaged}
                        onChange={() => toggleRow(row.id)}
                        className="accent-amber-500"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <SpriteIcon sheet="buildings" name={`${row.buildingId}_t${row.tier}`} size={18} />
                        <div>
                          <div className="font-medium text-slate-100">
                            {row.name}
                            {row.isWall && (
                              <span className="ml-1 rounded bg-sky-500/20 px-1 py-0.5 text-[9px] text-sky-200">
                                WALL
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[9px] text-slate-400">
                            {row.coords} · {row.cat}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-1.5 font-mono text-[10px] text-slate-300">
                      T{row.tier}·L{row.level}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1.5">
                        <div className="h-1.5 flex-1 overflow-hidden rounded bg-slate-800">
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
                    </td>
                    <td className="px-2 py-1.5 text-[10px]">
                      {isDamaged ? (
                        <CostInline cost={row.cost} inventory={inventory} />
                      ) : (
                        <span className="text-emerald-400">Healthy</span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      {isDamaged ? (
                        <button
                          type="button"
                          disabled={isAbandoned || !affordable}
                          onClick={() => {
                            if (row.isWall) onRepairWall?.();
                            else onRepairBuilding?.(row.id);
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              next.delete(row.id);
                              return next;
                            });
                          }}
                          className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                            !isAbandoned && affordable
                              ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                              : 'cursor-not-allowed bg-slate-800 text-slate-500'
                          }`}
                        >
                          Repair
                        </button>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/90 px-2.5 py-2 text-[11px]">
        <div className="min-w-0 flex-1">
          <span className="text-slate-400">Selected ({selectedDamagedIds.length}): </span>
          {selectedDamagedIds.length > 0 ? (
            <CostInline cost={selectedCost} inventory={inventory} />
          ) : (
            <span className="text-slate-500">None selected</span>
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
