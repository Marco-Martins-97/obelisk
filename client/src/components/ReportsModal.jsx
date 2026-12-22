import { useEffect, useId, useRef, useState } from 'react';
import { RESOURCES, UNITS } from '@obelisk/shared';

/**
 * Formats a unit count map cleanly (e.g., `24 Spearman, 6 Cavalry`).
 *
 * @param {Record<string, number> | null | undefined} map
 * @returns {string}
 */
function formatUnitMap(map) {
  const entries = Object.entries(map ?? {}).filter(([, q]) => q > 0);
  if (entries.length === 0) return 'None';
  return entries.map(([id, q]) => `${q} ${UNITS[id]?.name ?? id}`).join(', ');
}

/**
 * Native `<dialog>` modal displaying Battle Reports and Tiered Spy Reports (`All` / `Battle` / `Spy`).
 *
 * @param {object} props
 * @param {boolean} props.isOpen
 * @param {Array<object>} [props.reports=[]]
 * @param {() => void} props.onClose
 * @returns {import('react').JSX.Element}
 */
export default function ReportsModal({ isOpen, reports = [], onClose }) {
  const dialogRef = useRef(null);
  const backdropDownRef = useRef(false);
  const titleId = useId();
  const [activeTab, setActiveTab] = useState('all');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    if (isOpen && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!isOpen && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
    return undefined;
  }, [isOpen]);

  const safeReports = Array.isArray(reports) ? reports : [];
  const battleCount = safeReports.filter((r) => r.kind === 'battle').length;
  const spyCount = safeReports.filter((r) => r.kind === 'spy').length;
  const visible = safeReports.filter((r) => activeTab === 'all' || r.kind === activeTab);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        backdropDownRef.current = e.button === 0 && e.target === dialogRef.current;
      }}
      onClick={(e) => {
        if (backdropDownRef.current && e.button === 0 && e.target === dialogRef.current) {
          onClose();
        }
        backdropDownRef.current = false;
      }}
      className="m-auto w-full max-w-3xl rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/75"
    >
      {isOpen && (
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h2 id={titleId} className="text-base font-bold text-amber-300">
                War &amp; Espionage Reports ({safeReports.length})
              </h2>
              <p className="text-[11px] text-slate-400">
                3-Phase battle summaries and tiered Spy intelligence reports.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              Close
            </button>
          </div>

          <div role="tablist" aria-label="Report filter tabs" className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: `All (${safeReports.length})` },
              { id: 'battle', label: `Battle Reports (${battleCount})` },
              { id: 'spy', label: `Spy Reports (${spyCount})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded border px-2.5 py-1 transition ${
                  activeTab === tab.id
                    ? 'border-amber-500/70 bg-amber-500/20 font-semibold text-amber-200'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="max-h-[60vh] space-y-2.5 overflow-y-auto pr-1">
            {visible.length === 0 ? (
              <p className="py-6 text-center text-slate-500">No reports recorded yet.</p>
            ) : (
              visible.map((rep) => {
                if (rep.kind === 'spy') {
                  const pct = Math.round((rep.survivalRatio ?? 0) * 100);
                  return (
                    <article
                      key={rep.id}
                      className="space-y-2 rounded-lg border border-cyan-800/60 bg-slate-950/85 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              rep.success
                                ? 'bg-cyan-500/20 text-cyan-200'
                                : 'bg-rose-500/20 text-rose-300'
                            }`}
                          >
                            {rep.success
                              ? `SPY SUCCESS · ${rep.survivingSpies}/${rep.attackingSpies} (${pct}%)`
                              : 'SPY FAILED'}
                          </span>
                          <strong className="text-slate-100">
                            @{rep.attackerUsername} scouted @{rep.defenderUsername} ({rep.toX}, {rep.toY})
                          </strong>
                        </div>
                        <span className="font-mono text-[10px] text-slate-400">
                          Tier {rep.intelTier ?? 0} Intel
                        </span>
                      </div>
                      {rep.success && rep.intel ? (
                        <div className="grid gap-2 text-[11px] md:grid-cols-3">
                          <div className="rounded bg-slate-900 p-2">
                            <div className="font-semibold text-emerald-300">Troops &amp; Wall</div>
                            <div className="mt-1 font-mono text-slate-300">
                              <div>{formatUnitMap(rep.intel.troops)}</div>
                              <div>
                                Wall: T{rep.intel.wall?.tier ?? 2} Lv{rep.intel.wall?.level ?? 0} (
                                {rep.intel.wall?.condition ?? 100}%)
                              </div>
                              <div>Loyalty: {rep.intel.loyalty ?? 100}</div>
                            </div>
                          </div>
                          <div className="rounded bg-slate-900 p-2">
                            <div className="font-semibold text-amber-300">Resources (≥50%)</div>
                            <div className="mt-1 font-mono text-slate-300">
                              {rep.intel.resources
                                ? Object.entries(rep.intel.resources)
                                    .slice(0, 6)
                                    .map(([id, q]) => `${q} ${RESOURCES[id]?.name ?? id}`)
                                    .join(', ') || 'Empty'
                                : 'Locked (need ≥50% survival)'}
                            </div>
                          </div>
                          <div className="rounded bg-slate-900 p-2">
                            <div className="font-semibold text-sky-300">Buildings (≥75%)</div>
                            <div className="mt-1 font-mono text-slate-300">
                              {rep.intel.buildings
                                ? `${rep.intel.buildings.length} active structures (Targeting Unlocked)`
                                : 'Locked (need ≥75% survival)'}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <p className="text-[11px] text-rose-300">
                          All attacking Spies were intercepted ({rep.defenderLost ?? 0} defending Spies lost).
                        </p>
                      )}
                    </article>
                  );
                }

                return (
                  <article
                    key={rep.id}
                    className="space-y-2 rounded-lg border border-slate-700/80 bg-slate-950/85 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            rep.conquered
                              ? 'bg-purple-500/25 text-purple-200'
                              : rep.attackerWon
                                ? 'bg-emerald-500/20 text-emerald-200'
                                : 'bg-rose-500/20 text-rose-200'
                          }`}
                        >
                          {rep.conquered ? 'CONQUERED' : rep.attackerWon ? 'VICTORY' : 'DEFEAT'}
                        </span>
                        <strong className="text-slate-100">
                          @{rep.attackerUsername} ({rep.fromX},{rep.fromY}) → @{rep.defenderUsername} ({rep.toX},{rep.toY})
                        </strong>
                      </div>
                      <span className="font-mono text-[10px] text-slate-400">
                        Atk {rep.attackerPower ?? 0} vs Def {rep.defenderPower ?? 0}
                      </span>
                    </div>
                    <div className="grid gap-2 text-[11px] md:grid-cols-3">
                      <div className="rounded bg-slate-900 p-2">
                        <div className="font-semibold text-amber-300">Phase 1 — Wall</div>
                        <div className="mt-1 font-mono text-slate-300">
                          Bonus: {rep.initialWallBonus ?? 0}% → {rep.effectiveWallBonus ?? 0}%
                          <div>
                            Condition: {rep.wallConditionBefore ?? 100}% → {rep.wallConditionAfter ?? 100}%
                          </div>
                        </div>
                      </div>
                      <div className="rounded bg-slate-900 p-2">
                        <div className="font-semibold text-rose-300">Phase 2 — Losses</div>
                        <div className="mt-1 font-mono text-slate-300">
                          <div>Atk lost: {formatUnitMap(rep.attackerLost)}</div>
                          <div>Def lost: {formatUnitMap(rep.defenderHomeLost)}</div>
                        </div>
                      </div>
                      <div className="rounded bg-slate-900 p-2">
                        <div className="font-semibold text-orange-300">Phase 3 — Siege &amp; Loyalty</div>
                        <div className="mt-1 font-mono text-slate-300">
                          {rep.buildingDamage ? (
                            <div>
                              {rep.buildingDamage.name}: {rep.buildingDamage.conditionBefore}% →{' '}
                              {rep.buildingDamage.conditionAfter}%
                            </div>
                          ) : (
                            <div>No building damage</div>
                          )}
                          {rep.loyaltyDropped > 0 && (
                            <div className="text-purple-300">
                              Loyalty: {rep.loyaltyBefore} → {rep.loyaltyAfter}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    {Object.keys(rep.lootStolen ?? {}).length > 0 && (
                      <div className="border-t border-slate-800/80 pt-1.5 font-mono text-[11px] text-emerald-300">
                        Loot:{' '}
                        {Object.entries(rep.lootStolen)
                          .map(([id, q]) => `+${q} ${RESOURCES[id]?.name ?? id}`)
                          .join(', ')}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
