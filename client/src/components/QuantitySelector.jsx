/**
 * Reusable quantity selector combining `-`/`+` steppers, `%` preset pills (`0/25/50/75/100%`),
 * an interactive range slider, and a direct numeric readout/input.
 *
 * @param {object} props
 * @param {number} props.value - Currently selected quantity.
 * @param {number} props.max - Maximum selectable quantity.
 * @param {number} [props.min=0] - Minimum selectable quantity.
 * @param {number} [props.step=1] - Step increment for stepper buttons & slider.
 * @param {(next: number) => void} props.onChange - Callback receiving clamped integer value.
 * @param {boolean} [props.disabled=false] - Disables all controls when true.
 * @param {boolean} [props.compact=false] - Uses tighter spacing for popovers and dense menus.
 * @param {string} [props.label='Quantity'] - Accessible label prefix for inputs.
 * @returns {import('react').JSX.Element}
 */
export default function QuantitySelector({
  value,
  max,
  min = 0,
  step = 1,
  onChange,
  disabled = false,
  compact = false,
  label = 'Quantity',
}) {
  const safeMax = Math.max(min, Math.floor(Number(max) || 0));
  const safeMin = Math.max(0, Math.floor(Number(min) || 0));
  const clamped = Math.min(safeMax, Math.max(safeMin, Math.floor(Number(value) || 0)));
  const isLocked = disabled || safeMax <= safeMin;

  const commit = (nextVal) => {
    const num = Math.floor(Number(nextVal) || 0);
    onChange(Math.min(safeMax, Math.max(safeMin, num)));
  };

  const applyPct = (pct) => {
    if (pct <= 0) return commit(safeMin);
    if (pct >= 100) return commit(safeMax);
    commit(Math.round((safeMax * pct) / 100));
  };

  const btnCls = compact
    ? 'rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-200 hover:bg-slate-800 disabled:opacity-40'
    : 'rounded border border-slate-700 bg-slate-900 px-2 py-0.5 font-mono text-[11px] text-slate-200 hover:bg-slate-800 disabled:opacity-40';

  return (
    <div className={`flex flex-col ${compact ? 'gap-1' : 'gap-1.5'}`} aria-label={label}>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={isLocked || clamped <= safeMin}
          onClick={() => commit(clamped - step)}
          aria-label={`Decrease ${label}`}
          className={btnCls}
        >
          -
        </button>
        <input
          type="range"
          min={safeMin}
          max={Math.max(safeMin + 1, safeMax)}
          step={step}
          disabled={isLocked}
          value={clamped}
          onChange={(e) => commit(e.target.value)}
          aria-label={`${label} slider`}
          className="h-1.5 min-w-16 flex-1 cursor-pointer accent-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
        />
        <button
          type="button"
          disabled={isLocked || clamped >= safeMax}
          onClick={() => commit(clamped + step)}
          aria-label={`Increase ${label}`}
          className={btnCls}
        >
          +
        </button>
        <div className="flex items-center gap-1 font-mono text-[11px] text-slate-200">
          <input
            type="number"
            min={safeMin}
            max={safeMax}
            disabled={isLocked}
            value={clamped}
            onChange={(e) => commit(e.target.value)}
            aria-label={`${label} value`}
            className={`${compact ? 'w-11 px-1 py-0.5 text-[10px]' : 'w-14 px-1.5 py-0.5 text-[11px]'} rounded border border-slate-700 bg-slate-950 text-center text-amber-300 focus:border-amber-400 focus:outline-none disabled:opacity-40`}
          />
          <span className="text-slate-400">/{safeMax}</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        {[0, 25, 50, 75, 100].map((pct) => {
          const targetVal =
            pct <= 0 ? safeMin : pct >= 100 ? safeMax : Math.round((safeMax * pct) / 100);
          const isActive = !isLocked && clamped === targetVal && (pct === 0 || safeMax > 0);
          return (
            <button
              key={pct}
              type="button"
              disabled={isLocked}
              onClick={() => applyPct(pct)}
              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition disabled:opacity-40 ${
                isActive
                  ? 'border-amber-400/80 bg-amber-500/25 font-semibold text-amber-200'
                  : 'border-slate-700/80 bg-slate-950 text-slate-400 hover:border-slate-500 hover:text-slate-200'
              }`}
            >
              {pct}%
            </button>
          );
        })}
      </div>
    </div>
  );
}
