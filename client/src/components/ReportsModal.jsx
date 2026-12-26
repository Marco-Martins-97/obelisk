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

function formatResourceMap(map) {
  const entries = Object.entries(map ?? {}).filter(([, q]) => q > 0);
  if (entries.length === 0) return 'None';
  return entries.map(([id, q]) => `${q} ${RESOURCES[id]?.name ?? id}`).join(', ');
}

/**
 * Renders a compact Tribal Wars-style unit breakdown table (`Unit | Sent | Lost | Left`).
 */
function UnitBreakdownTable({ title, sent = null, lost = null, survivors = null, toneClass = 'text-slate-200' }) {
  const unitIds = Array.from(
    new Set([
      ...Object.keys(sent ?? {}),
      ...Object.keys(lost ?? {}),
      ...Object.keys(survivors ?? {}),
    ]),
  ).filter(
    (id) => (sent?.[id] ?? 0) > 0 || (lost?.[id] ?? 0) > 0 || (survivors?.[id] ?? 0) > 0,
  );

  return (
    <div className="rounded border border-slate-800 bg-slate-900/90 p-2">
      <div className={`mb-1 font-semibold ${toneClass}`}>{title}</div>
      {unitIds.length === 0 ? (
        <div className="font-mono text-[10px] text-slate-500">None</div>
      ) : (
        <table className="w-full text-left font-mono text-[10px]">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-0.5 pr-2 font-medium">Unit</th>
              <th className="px-1 py-0.5 text-right font-medium">Sent</th>
              <th className="px-1 py-0.5 text-right font-medium">Lost</th>
              <th className="py-0.5 pl-1 text-right font-medium">Left</th>
            </tr>
          </thead>
          <tbody>
            {unitIds.map((uId) => {
              const s = sent?.[uId] ?? (lost?.[uId] ?? 0) + (survivors?.[uId] ?? 0);
              const l = lost?.[uId] ?? 0;
              const rem = survivors?.[uId] ?? Math.max(0, s - l);
              return (
                <tr key={uId} className="border-b border-slate-800/40 last:border-b-0">
                  <td className="py-0.5 pr-2 text-slate-200">{UNITS[uId]?.name ?? uId}</td>
                  <td className="px-1 py-0.5 text-right text-slate-300">{s}</td>
                  <td className={`px-1 py-0.5 text-right ${l > 0 ? 'text-rose-400' : 'text-slate-500'}`}>
                    {l}
                  </td>
                  <td className={`py-0.5 pl-1 text-right ${rem > 0 ? 'text-emerald-300' : 'text-slate-500'}`}>
                    {rem}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

const REPORT_TABS = [
  { id: 'all', label: 'All' },
  { id: 'battle', label: 'Battles' },
  { id: 'spy', label: 'Spy' },
  { id: 'trade', label: 'Resources' },
  { id: 'support', label: 'Support' },
];

/**
 * Native `<dialog>` modal displaying Tribal Wars-style Reports across 5 categories:
 * `All`, `Battles`, `Spy`, `Resources`, and `Support`.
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
  const counts = {
    all: safeReports.length,
    battle: safeReports.filter((r) => r.kind === 'battle').length,
    spy: safeReports.filter((r) => r.kind === 'spy').length,
    trade: safeReports.filter((r) => r.kind === 'trade').length,
    support: safeReports.filter((r) => r.kind === 'support').length,
  };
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
                Reports ({safeReports.length})
              </h2>
              <p className="text-[11px] text-slate-400">
                Battles, Spy espionage, Resource convoys, and Support garrisons.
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
            {REPORT_TABS.map((tab) => (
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
                {tab.label} ({counts[tab.id] ?? 0})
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
                            {rep.role === 'defender' ? 'SPY RECEIVED' : 'SPY SENT'} ·{' '}
                            {rep.success
                              ? `${rep.survivingSpies}/${rep.attackingSpies} (${pct}%)`
                              : 'FAILED'}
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
                                ? formatResourceMap(
                                    Object.fromEntries(Object.entries(rep.intel.resources).slice(0, 6)),
                                  )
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

                if (rep.kind === 'trade') {
                  const isReceived = rep.direction === 'received';
                  const hasExcess = Object.keys(rep.returnedExcess ?? {}).length > 0;
                  return (
                    <article
                      key={rep.id}
                      className="space-y-2 rounded-lg border border-emerald-800/60 bg-slate-950/85 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200">
                            {isReceived ? 'RESOURCES RECEIVED' : 'RESOURCES SENT'}
                          </span>
                          <strong className="text-slate-100">
                            @{rep.senderUsername} ({rep.fromX},{rep.fromY}) → @{rep.receiverUsername} ({rep.toX},{rep.toY})
                          </strong>
                        </div>
                      </div>
                      <div className="font-mono text-[11px] text-emerald-300">
                        Delivered: {formatResourceMap(rep.delivered)}
                      </div>
                      {hasExcess && (
                        <div className="font-mono text-[11px] text-amber-300">
                          Returned (Target Storage Full): {formatResourceMap(rep.returnedExcess)}
                        </div>
                      )}
                    </article>
                  );
                }

                if (rep.kind === 'support') {
                  const dirLabel =
                    rep.direction === 'received'
                      ? 'SUPPORT RECEIVED'
                      : rep.direction === 'recalled'
                        ? 'SUPPORT RECALLED'
                        : rep.direction === 'sent_back'
                          ? 'SUPPORT RETURNED'
                          : 'SUPPORT SENT';
                  return (
                    <article
                      key={rep.id}
                      className="space-y-2 rounded-lg border border-amber-700/60 bg-slate-950/85 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                            {dirLabel}
                          </span>
                          <strong className="text-slate-100">
                            @{rep.senderUsername} ({rep.fromX},{rep.fromY}) ↔ @{rep.receiverUsername} ({rep.toX},{rep.toY})
                          </strong>
                        </div>
                      </div>
                      <div className="font-mono text-[11px] text-slate-200">
                        Units: {formatUnitMap(rep.units)}
                      </div>
                    </article>
                  );
                }

                const isDefender = rep.role === 'defender' || rep.direction === 'received';
                const defenderSentFallback = rep.defenderSent ?? rep.defenderHomeSent ?? null;
                const defenderLostFallback = rep.defenderLost ?? rep.defenderHomeLost ?? null;
                const defenderLeftFallback = rep.defenderSurvivors ?? rep.defenderHomeSurvivors ?? null;

                return (
                  <article
                    key={rep.id}
                    className="space-y-2 rounded-lg border border-slate-700/80 bg-slate-950/85 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            isDefender
                              ? 'bg-sky-500/20 text-sky-200'
                              : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          {isDefender ? 'ATTACK RECEIVED' : 'ATTACK SENT'}
                        </span>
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
                      {!rep.intelHidden && (
                        <span className="font-mono text-[10px] text-slate-400">
                          Atk {rep.attackerPower ?? 0} vs Def {rep.defenderPower ?? 0}
                        </span>
                      )}
                    </div>

                    {rep.intelHidden ? (
                      <div className="space-y-2">
                        <UnitBreakdownTable
                          title={`Attacker — @${rep.attackerUsername}`}
                          sent={rep.attackerSent}
                          lost={rep.attackerLost}
                          survivors={rep.attackerSurvivors}
                          toneClass="text-amber-300"
                        />
                        <div className="rounded border border-rose-800/60 bg-rose-950/30 p-2 text-[11px] text-rose-200">
                          All attacking units died — no intelligence returned. Defender troops, wall, and buildings remain hidden.
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="grid gap-2 md:grid-cols-2">
                          <UnitBreakdownTable
                            title={`Attacker — @${rep.attackerUsername}`}
                            sent={rep.attackerSent}
                            lost={rep.attackerLost}
                            survivors={rep.attackerSurvivors}
                            toneClass="text-amber-300"
                          />
                          <UnitBreakdownTable
                            title={`Defender — @${rep.defenderUsername}`}
                            sent={defenderSentFallback}
                            lost={defenderLostFallback}
                            survivors={defenderLeftFallback}
                            toneClass="text-sky-300"
                          />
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
                            <div className="font-semibold text-orange-300">Siege Damage</div>
                            <div className="mt-1 font-mono text-slate-300">
                              {rep.buildingDamage ? (
                                <div>
                                  {rep.buildingDamage.name}
                                  {rep.buildingDamage.tier ? ` T${rep.buildingDamage.tier}` : ''}
                                  {rep.buildingDamage.level ? ` Lv${rep.buildingDamage.level}` : ''}:{' '}
                                  {rep.buildingDamage.conditionBefore}% → {rep.buildingDamage.conditionAfter}%
                                </div>
                              ) : (
                                <div>No building damage</div>
                              )}
                            </div>
                          </div>
                          <div className="rounded bg-slate-900 p-2">
                            <div className="font-semibold text-purple-300">Loyalty &amp; Loot</div>
                            <div className="mt-1 font-mono text-slate-300">
                              {rep.loyaltyDropped > 0 ? (
                                <div>
                                  Loyalty: {rep.loyaltyBefore} → {rep.loyaltyAfter}
                                </div>
                              ) : (
                                <div>No loyalty change</div>
                              )}
                              {Object.keys(rep.lootStolen ?? {}).length > 0 && (
                                <div className="text-emerald-300">
                                  Loot: {formatResourceMap(rep.lootStolen)}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        {Array.isArray(rep.defenderBuildingsSnapshot) &&
                          rep.defenderBuildingsSnapshot.length > 0 && (
                            <div className="rounded border border-slate-800 bg-slate-900/90 p-2">
                              <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                Defender Buildings &amp; Levels
                              </div>
                              <div className="grid grid-cols-2 gap-1 font-mono text-[10px] sm:grid-cols-3">
                                {rep.defenderBuildingsSnapshot.map((b) => (
                                  <div
                                    key={b.instanceId}
                                    className="flex items-center justify-between rounded bg-slate-950/70 px-1.5 py-0.5"
                                  >
                                    <span className="truncate text-slate-200">{b.name}</span>
                                    <span className="ml-1 shrink-0 text-amber-300">
                                      T{b.tier}·L{b.level} ({Math.round(b.condition)}%)
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                      </>
                    )}

                    {rep.spyOutcome && (
                      <div className="rounded border border-cyan-800/60 bg-cyan-950/25 p-2 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-semibold text-cyan-200">
                          <span>
                            Attached Spy Intel · {rep.spyOutcome.survivingSpies}/
                            {rep.spyOutcome.attackingSpies} survived (
                            {Math.round((rep.spyOutcome.survivalRatio ?? 0) * 100)}%)
                          </span>
                          <span className="font-mono text-[10px]">
                            Tier {rep.spyOutcome.intelTier ?? 0}
                          </span>
                        </div>
                        {rep.spyOutcome.success && rep.spyOutcome.intel ? (
                          <div className="mt-1 grid gap-1 font-mono text-[10px] text-slate-300 md:grid-cols-3">
                            <div>
                              Remaining Troops: {formatUnitMap(rep.spyOutcome.intel.troops)} · Loyalty:{' '}
                              {rep.spyOutcome.intel.loyalty ?? 100}
                            </div>
                            <div>
                              Remaining Resources:{' '}
                              {rep.spyOutcome.intel.resources
                                ? formatResourceMap(
                                    Object.fromEntries(
                                      Object.entries(rep.spyOutcome.intel.resources).slice(0, 8),
                                    ),
                                  )
                                : 'Locked (<50%)'}
                            </div>
                            <div>
                              Remaining Buildings:{' '}
                              {rep.spyOutcome.intel.buildings
                                ? `${rep.spyOutcome.intel.buildings.length} visible`
                                : 'Locked (<75%)'}
                            </div>
                          </div>
                        ) : (
                          <p className="mt-1 text-[10px] text-rose-300">
                            All attached Spies were intercepted — no intel recovered.
                          </p>
                        )}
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
