import { useState } from 'react';
import { NavLink } from 'react-router';
import HowToPlayModal from './HowToPlayModal.jsx';
import { SPEED_OPTIONS } from '../hooks/useStoneAgeVillage.js';
import { formatClockTime } from '../utils/timeFormat.js';

/**
 * Persistent top navigation bar switching between Offline (`/`) and Sandbox (`/sandbox`),
 * plus live calendar/day-night indicator, How-to-Play guide modal, and Sandbox speed selector.
 *
 * @param {object} props
 * @param {number} props.speedFactor
 * @param {(nextSpeed: number) => void} props.onSpeedChange
 * @param {boolean} [props.showSpeedSelect=true] - When false (Offline mode), locks speed display at 6x.
 * @param {object} props.calendar
 * @param {number | null} [props.temperatureC=null]
 * @param {string} [props.username='User']
 * @param {() => void} props.onResetVillage
 * @returns {import('react').JSX.Element}
 */
export default function TopNavbar({
  speedFactor,
  onSpeedChange,
  showSpeedSelect = true,
  calendar,
  temperatureC = null,
  username = 'User',
  onResetVillage,
}) {
  const [guideOpen, setGuideOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const navLinkClass = ({ isActive }) =>
    `inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
      isActive
        ? 'border-amber-400 bg-amber-500 text-slate-950 underline decoration-2 underline-offset-4'
        : 'border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800'
    }`;

  return (
    <header className="border-b border-slate-800 bg-slate-900/95 px-4 py-2.5">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-lg font-bold tracking-tight text-amber-400">Obelisk</span>

          <nav aria-label="Primary" className="flex items-center gap-2">
            <NavLink to="/" end className={navLinkClass}>
              Offline
            </NavLink>
            <NavLink to="/sandbox" className={navLinkClass}>
              Sandbox
            </NavLink>
          </nav>

          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-sky-300 hover:border-sky-500/70 hover:bg-slate-800"
          >
            How to Play
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span
            aria-label="Active player username"
            title="Active player username"
            className="rounded-md border border-slate-700/80 bg-slate-950 px-2 py-1 font-mono text-[11px] font-semibold text-emerald-300"
          >
            @{username}
          </span>

          <div
            className="flex items-center gap-2 rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1 font-mono text-[11px] text-slate-200"
            aria-label="In-game calendar"
          >
            <span className="capitalize text-amber-300">{calendar.season}</span>
            <span>
              Y{calendar.year} M{calendar.monthOfYear ?? calendar.monthOfSeason} D{calendar.dayOfMonth}
            </span>
            <span className="text-slate-400">{formatClockTime(calendar.hourOfDay)}</span>
            {temperatureC !== null && (
              <span className="font-semibold text-cyan-300" title="Ambient Temperature">
                {temperatureC}°C
              </span>
            )}
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                calendar.isDaylight
                  ? 'bg-amber-400/20 text-amber-300'
                  : 'bg-indigo-500/20 text-indigo-300'
              }`}
            >
              {calendar.daylightPhase}
            </span>
          </div>

          {showSpeedSelect ? (
            <label className="inline-flex items-center gap-1.5 text-slate-300">
              <span>Speed</span>
              <select
                aria-label="Game Speed"
                value={speedFactor}
                onChange={(e) => onSpeedChange(Number(e.target.value))}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-xs text-amber-300 focus:border-amber-400 focus:outline-none"
              >
                {SPEED_OPTIONS.map((factor) => (
                  <option key={factor} value={factor}>
                    {factor}x{factor === 6 ? ' (Default)' : ''}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span
              aria-label="Fixed Game Speed"
              className="rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1 font-mono text-[11px] text-amber-300"
            >
              Speed 6x
            </span>
          )}

          {confirmReset ? (
            <div className="inline-flex items-center gap-1.5" role="group" aria-label="Confirm seed reset">
              <button
                type="button"
                title="Wipes all users, villages, colonies, and saves for this seed"
                onClick={() => {
                  setConfirmReset(false);
                  onResetVillage();
                }}
                className="rounded-md border border-rose-500 bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-500"
              >
                Confirm Wipe
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-slate-300 hover:bg-slate-800"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              title="Wipes all users, villages, colonies, and saves for this seed"
              onClick={() => setConfirmReset(true)}
              className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-300 hover:border-rose-500/70 hover:text-rose-200"
            >
              Reset Save
            </button>
          )}
        </div>
      </div>

      <HowToPlayModal isOpen={guideOpen} onClose={() => setGuideOpen(false)} />
    </header>
  );
}
