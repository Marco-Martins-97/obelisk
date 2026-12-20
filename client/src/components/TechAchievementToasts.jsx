import { useEffect, useRef } from 'react';
import { TECHNOLOGIES, getTechnologyUnlockSummary } from '@obelisk/shared';
import SpriteIcon from './SpriteIcon.jsx';

const AUTO_DISMISS_MS = 5000;
const MAX_VISIBLE_TOASTS = 3;

/**
 * Individual auto-dismissing toast card for a technology unlock achievement.
 */
function TechToastCard({ toast, onDismiss }) {
  const timerRef = useRef(null);
  const tech = TECHNOLOGIES[toast.techId];

  useEffect(() => {
    timerRef.current = window.setTimeout(() => {
      onDismiss(toast.key);
    }, AUTO_DISMISS_MS);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [toast.key, onDismiss]);

  if (!tech) return null;

  const ageLabel = tech.age ? `${tech.age[0].toUpperCase()}${tech.age.slice(1)}` : 'Stone';
  const summary = getTechnologyUnlockSummary(tech.id).summary;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-amber-400/70 bg-slate-950/95 p-3 text-xs text-slate-100 shadow-2xl backdrop-blur"
    >
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-amber-500/40 bg-slate-900">
        <SpriteIcon sheet="overlays" name={`tech_${tech.id}`} size={26} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
            Technology Unlocked
          </span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9px] text-slate-300">
            {ageLabel}
          </span>
        </div>
        <div className="mt-0.5 truncate text-sm font-semibold text-white">{tech.name}</div>
        <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-300">{summary}</div>
      </div>
      <button
        type="button"
        aria-label={`Dismiss ${tech.name} achievement`}
        onClick={() => onDismiss(toast.key)}
        className="shrink-0 rounded px-1 text-slate-400 hover:bg-slate-800 hover:text-white"
      >
        ✕
      </button>
    </div>
  );
}

/**
 * Option 2A: Non-blocking stacked achievement toast container displaying up to 3
 * newly unlocked technologies simultaneously with 5s auto-dismiss and manual close.
 *
 * @param {object} props
 * @param {Array<{ key: string, techId: string }>} [props.toasts=[]] - Active unlock toast queue.
 * @param {(key: string) => void} props.onDismiss - Removes a toast by its unique `key`.
 * @returns {import('react').JSX.Element | null}
 */
export default function TechAchievementToasts({ toasts = [], onDismiss }) {
  const visible = toasts.slice(0, MAX_VISIBLE_TOASTS);
  if (visible.length === 0) return null;

  return (
    <div
      aria-label="Technology achievements"
      className="pointer-events-none fixed right-4 top-20 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2"
    >
      {visible.map((toast) => (
        <TechToastCard key={toast.key} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
