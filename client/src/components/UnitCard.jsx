import { MYTHIC_STEEL_SPECS, RESOURCES, UNITS, getUnitCarryCapacity } from '@obelisk/shared';
import SpriteIcon from './SpriteIcon.jsx';
import { getUnitAvailabilityColorClass } from '../utils/timeFormat.js';

/**
 * Reusable unit card displaying the unit sprite, name, and either `free/total` (sidebar)
 * or `selected/available` (`0/xx` in Exploration/Dispatch menus).
 * Hovering or focusing reveals a semi-transparent stats popover (no dismiss button).
 *
 * @param {object} props
 * @param {string} props.unitId - Unit template key inside `UNITS`.
 * @param {number} [props.count=0] - Total owned count (sidebar mode).
 * @param {number | null} [props.freeCount=null] - Free/idle count (sidebar mode).
 * @param {number | null} [props.selectedCount=null] - Selected count (dispatch/exploration mode).
 * @param {number} [props.tier=1] - Current unit equipment tier.
 * @param {string | null} [props.mythicSteel=null] - Applied mythic steel ID if any.
 * @param {boolean} [props.active=false] - Highlights card border when selected.
 * @param {boolean} [props.compact=false] - Uses tighter card padding.
 * @param {() => void} [props.onClick=null] - Optional click handler.
 * @returns {import('react').JSX.Element | null}
 */
export default function UnitCard({
  unitId,
  count = 0,
  freeCount = null,
  selectedCount = null,
  tier = 1,
  mythicSteel = null,
  unlockedTechs = [],
  active = false,
  compact = false,
  onClick = null,
}) {
  const def = UNITS[unitId];
  if (!def) return null;

  const isSelectionMode = selectedCount !== null;
  const displayPrimary = isSelectionMode ? selectedCount : (freeCount ?? count);
  const displayTotal = count;
  const mythicSpec = mythicSteel ? MYTHIC_STEEL_SPECS[mythicSteel] : null;
  const gearMult = tier >= 5 ? 2.1 : tier >= 4 ? 1.65 : tier >= 3 ? 1.3 : tier >= 2 ? 1.15 : 1;
  const atk = Math.round((def.attack ?? 0) * gearMult + (mythicSpec?.attackBonus ?? 0));
  const defStat = Math.round((def.defense ?? 0) * gearMult + (mythicSpec?.defenseBonus ?? 0));
  const speed = def.speedKmPerHour ?? def.speedTilesPerHour ?? def.speed ?? 0;
  const carry = getUnitCarryCapacity(unitId, unlockedTechs);
  const gearLabel =
    def.weapon || def.armor
      ? [def.weapon, def.armor].filter(Boolean).join(' / ')
      : Object.keys(def.trainingCost ?? {})
          .map((id) => RESOURCES[id]?.name ?? id)
          .slice(0, 2)
          .join(', ') || 'None';

  const cardClasses = `group relative flex flex-col items-center rounded-lg border text-center transition focus-within:z-30 hover:z-30 ${
    compact ? 'gap-0.5 px-2 py-1.5' : 'gap-1 px-2.5 py-2'
  } ${
    active
      ? 'border-amber-400 bg-amber-500/15'
      : 'border-slate-700/80 bg-slate-950/80 hover:border-slate-500'
  } ${onClick ? 'cursor-pointer' : ''}`;

  const inner = (
    <>
      <SpriteIcon sheet="units" name={unitId} size={compact ? 22 : 28} />
      <span className="max-w-full truncate text-[11px] font-medium text-slate-100">{def.name}</span>
      <span
        className={`font-mono text-[10px] font-semibold ${
          isSelectionMode
            ? displayPrimary > 0
              ? 'text-amber-300'
              : 'text-slate-500'
            : getUnitAvailabilityColorClass(displayPrimary, displayTotal)
        }`}
      >
        {displayPrimary}/{displayTotal}
      </span>

      {/* Semi-transparent hover/focus stats popover */}
      <div
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-40 mb-1.5 w-48 -translate-x-1/2 rounded-lg border border-slate-700/80 bg-slate-950/90 p-2 text-left font-mono text-[10px] text-slate-200 opacity-0 shadow-xl backdrop-blur-sm transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
      >
        <div className="mb-1 flex items-center justify-between border-b border-slate-800 pb-1 font-sans text-[11px] font-semibold text-amber-300">
          <span>{def.name}</span>
          <span className="font-mono text-[10px] text-slate-400">T{tier}</span>
        </div>
        <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
          <span className="text-slate-400">Atk</span>
          <span className="text-right text-rose-300">{atk}</span>
          <span className="text-slate-400">Def</span>
          <span className="text-right text-sky-300">{defStat}</span>
          <span className="text-slate-400">Speed</span>
          <span className="text-right text-emerald-300">{speed} km/h</span>
          <span className="text-slate-400">Carry</span>
          <span className="text-right text-amber-200">{carry} bulk</span>
          <span className="text-slate-400">Pop</span>
          <span className="text-right text-slate-200">{def.popCost ?? 1}</span>
        </div>
        <div className="mt-1 border-t border-slate-800 pt-1 text-[9px] text-slate-400">
          <div>Gear: {gearLabel}</div>
          {mythicSpec && (
            <div className="text-fuchsia-300">Mythic: {mythicSpec.name}</div>
          )}
          {Array.isArray(def.allowedActions) && def.allowedActions.length > 0 && (
            <div className="truncate text-slate-500">
              Actions: {def.allowedActions.join(', ')}
            </div>
          )}
        </div>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={cardClasses}>
        {inner}
      </button>
    );
  }

  return (
    <div tabIndex={0} className={cardClasses}>
      {inner}
    </div>
  );
}
