import { RESOURCES } from '@obelisk/shared';
import SpriteIcon from './SpriteIcon.jsx';

/**
 * Renders a resource cost breakdown formatted as `have/needed Resource`,
 * where missing items (or missing water jars) are highlighted in red (`text-rose-400`)
 * while sufficient entries stay neutral.
 *
 * @param {object} props
 * @param {Record<string, number>} [props.cost={}] - Required resource quantities keyed by resourceId.
 * @param {Record<string, number>} [props.inventory={}] - Available player stockpile counts.
 * @param {number} [props.waterCost=0] - Optional water jars required (crafting recipes).
 * @param {number} [props.currentWater=0] - Available village water jars.
 * @param {'inline' | 'chips'} [props.layout='inline'] - Inline comma text vs wrapped icon+name chips.
 * @returns {import('react').JSX.Element} Formatted cost breakdown.
 */
export default function CostInline({
  cost = {},
  inventory = {},
  waterCost = 0,
  currentWater = 0,
  layout = 'inline',
}) {
  const entries = Object.entries(cost ?? {}).map(([id, qty]) => ({
    id,
    qty,
    name: RESOURCES[id]?.name ?? id,
    have: inventory[id] ?? 0,
  }));

  if (waterCost > 0) {
    entries.push({
      id: 'water',
      qty: waterCost,
      name: 'Water Jars',
      have: currentWater,
    });
  }

  if (entries.length === 0) {
    return <span className="text-slate-300">Free</span>;
  }

  if (layout === 'chips') {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
        {entries.map((entry) => {
          const isMissing = entry.have < entry.qty;
          return (
            <span
              key={entry.id}
              className="inline-flex items-center gap-1 rounded bg-slate-900/90 px-1.5 py-0.5"
            >
              <SpriteIcon sheet="items" name={entry.id} size={14} />
              <span className={isMissing ? 'font-semibold text-rose-400' : 'text-slate-200'}>
                {entry.have}/{entry.qty} {entry.name}
              </span>
            </span>
          );
        })}
      </span>
    );
  }

  return (
    <>
      {entries.map((entry, idx) => {
        const isMissing = entry.have < entry.qty;
        return (
          <span key={entry.id} className="inline-flex items-center gap-1 align-middle">
            {idx > 0 ? ', ' : ''}
            <SpriteIcon sheet="items" name={entry.id} size={13} />
            <span className={isMissing ? 'font-semibold text-rose-400' : 'text-slate-300'}>
              {entry.have}/{entry.qty} {entry.name}
            </span>
          </span>
        );
      })}
    </>
  );
}
