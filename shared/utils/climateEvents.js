/**
 * Deterministic Continental & Regional Climate Event engine (Stage 8).
 *
 * Rolls rare seasonal weather events (~2%/season) deterministically from `(seed, seasonIndex)`
 * with zero `Math.random()`. At most 1 Continental and 1-2 Regional events are active at once.
 *
 * Isomorphic & environment-agnostic: never uses Node/DOM APIs or Math.random().
 */

import { CLIMATE_EVENTS_BALANCE } from '../config/gameBalance.js';
import { DAYS_PER_SEASON, SEASON_NAMES } from '../config/worldConstants.js';
import { createPrng, hashSeed } from '../generators/prng.js';

/** Flat immutable list of all Continental & Regional climate event templates. */
export const ALL_CLIMATE_EVENT_DEFS = Object.freeze([
  ...CLIMATE_EVENTS_BALANCE.continental,
  ...CLIMATE_EVENTS_BALANCE.regional,
]);

/**
 * Creates a Sandbox-triggered climate event instance (either specific `eventId` or deterministic `'random'`).
 * Regional events automatically center on `coords` so their effects apply immediately to the village.
 *
 * @param {object} [params]
 * @returns {object | null} Climate event record compatible with `getActiveClimateEvents`.
 */
export function createSandboxClimateEvent({
  eventId = 'random',
  dayIndex = 0,
  coords = { x: 50, y: 50 },
  seed = 'obelisk-alpha',
  seq = 0,
} = {}) {
  const cleanDay = Math.max(0, Math.floor(Number(dayIndex) || 0));
  const totalSeasons = Math.floor(cleanDay / DAYS_PER_SEASON);
  const season = SEASON_NAMES[totalSeasons % SEASON_NAMES.length];
  const rng = createPrng(hashSeed(`${String(seed)}:sandbox_climate:${cleanDay}:${seq}`));

  const def =
    eventId === 'random'
      ? ALL_CLIMATE_EVENT_DEFS[Math.floor(rng() * ALL_CLIMATE_EVENT_DEFS.length)]
      : ALL_CLIMATE_EVENT_DEFS.find((ev) => ev.id === eventId);
  if (!def) return null;

  const span = Math.max(0, def.maxDurationDays - def.minDurationDays);
  const dur = def.minDurationDays + Math.floor(rng() * (span + 1));
  const rSpan = Math.max(0, (def.maxRadiusTiles ?? 10) - (def.minRadiusTiles ?? 6));
  const radiusTiles =
    def.scope === 'regional'
      ? (def.minRadiusTiles ?? 6) + Math.floor(rng() * (rSpan + 1))
      : undefined;

  return {
    id: def.id,
    name: def.name,
    scope: def.scope,
    season,
    startDay: cleanDay,
    endDay: cleanDay + dur - 1,
    ...(def.scope === 'regional'
      ? { epicenter: { x: coords?.x ?? 50, y: coords?.y ?? 50 }, radiusTiles }
      : {}),
    effects: def.effects,
    description: def.description,
    isForced: true,
  };
}

/**
 * Computes active Continental and Regional climate events for a given world `seed` and `dayIndex` (0-based).
 *
 * @param {object} params
 * @param {string | number} [params.seed='obelisk-alpha']
 * @param {number} [params.dayIndex=0] - 0-based simulation day index (`Math.floor(virtualTimeMs / REAL_MS_PER_INGAME_DAY)`).
 * @param {number} [params.continentSize=100]
 * @param {Array<object>} [params.forcedEvents=[]] - Optional Sandbox-triggered events active over `[startDay..endDay]`.
 * @returns {Array<{
 *   id: string,
 *   name: string,
 *   scope: 'continental' | 'regional',
 *   season: string,
 *   startDay: number,
 *   endDay: number,
 *   epicenter?: { x: number, y: number },
 *   radiusTiles?: number,
 *   effects: Record<string, number>,
 *   description: string,
 * }>} Active climate events covering `dayIndex`.
 */
export function getActiveClimateEvents({
  seed = 'obelisk-alpha',
  dayIndex = 0,
  continentSize = 100,
  forcedEvents = [],
} = {}) {
  const cleanDay = Math.max(0, Math.floor(Number(dayIndex) || 0));
  const totalSeasons = Math.floor(cleanDay / DAYS_PER_SEASON);
  const seasonDay = cleanDay % DAYS_PER_SEASON;
  const season = SEASON_NAMES[totalSeasons % SEASON_NAMES.length];
  const seasonSeed = hashSeed(`${String(seed)}:climate:s${totalSeasons}`);
  const rng = createPrng(seasonSeed);

  const active = [];

  // 1. Continental event roll (max 1 per season, ~2%-3% rare cadence)
  const contPool = CLIMATE_EVENTS_BALANCE.continental.filter((ev) => ev.seasons.includes(season));
  for (const ev of contPool) {
    if (rng() < ev.seasonChance) {
      const span = Math.max(0, ev.maxDurationDays - ev.minDurationDays);
      const dur = ev.minDurationDays + Math.floor(rng() * (span + 1));
      const maxStart = Math.max(0, DAYS_PER_SEASON - dur);
      const startOffset = Math.floor(rng() * (maxStart + 1));
      const startDay = totalSeasons * DAYS_PER_SEASON + startOffset;
      const endDay = startDay + dur - 1;
      if (seasonDay >= startOffset && seasonDay <= startOffset + dur - 1) {
        active.push({
          id: ev.id,
          name: ev.name,
          scope: 'continental',
          season,
          startDay,
          endDay,
          effects: ev.effects,
          description: ev.description,
        });
      }
      break; // Cap at 1 Continental event per season
    }
  }

  // 2. Regional event rolls (up to 2 localized epicenters per season)
  const regPool = CLIMATE_EVENTS_BALANCE.regional.filter((ev) => ev.seasons.includes(season));
  let regionalCount = 0;
  for (const ev of regPool) {
    if (regionalCount >= CLIMATE_EVENTS_BALANCE.maxRegionalActive) break;
    if (rng() < ev.seasonChance) {
      const span = Math.max(0, ev.maxDurationDays - ev.minDurationDays);
      const dur = ev.minDurationDays + Math.floor(rng() * (span + 1));
      const maxStart = Math.max(0, DAYS_PER_SEASON - dur);
      const startOffset = Math.floor(rng() * (maxStart + 1));
      const rSpan = Math.max(0, (ev.maxRadiusTiles ?? 10) - (ev.minRadiusTiles ?? 6));
      const radiusTiles = (ev.minRadiusTiles ?? 6) + Math.floor(rng() * (rSpan + 1));
      const ex = Math.floor(rng() * continentSize);
      const ey = Math.floor(rng() * continentSize);
      regionalCount += 1;

      if (seasonDay >= startOffset && seasonDay <= startOffset + dur - 1) {
        const startDay = totalSeasons * DAYS_PER_SEASON + startOffset;
        const endDay = startDay + dur - 1;
        active.push({
          id: ev.id,
          name: ev.name,
          scope: 'regional',
          season,
          startDay,
          endDay,
          epicenter: { x: ex, y: ey },
          radiusTiles,
          effects: ev.effects,
          description: ev.description,
        });
      }
    }
  }

  for (const forced of forcedEvents ?? []) {
    if (!forced || cleanDay < (forced.startDay ?? 0) || cleanDay > (forced.endDay ?? -1)) continue;
    if (!active.some((ev) => ev.id === forced.id)) {
      active.push(forced);
    }
  }

  return active;
}

/**
 * Aggregates effective climate modifiers for a specific settlement `(x, y)` on `dayIndex`.
 *
 * @param {object} params
 * @returns {{
 *   tempOffsetC: number,
 *   moistureOffset: number,
 *   waterConsumptionMult: number,
 *   travelSpeedMult: number,
 *   extraDecayPerDay: number,
 *   cropGrowthMult: number,
 *   wellOutputMult: number,
 *   gatherYieldMult: number,
 *   windmillSpeedMult: number,
 *   watermillSpeedMult: number,
 *   clayPitOutputMult: number,
 *   mineOutputMult: number,
 *   timberOutputMult: number,
 *   dailyPotassiumBonus: number,
 *   activeEvents: Array<object>,
 * }}
 */
export function getTerritoryClimateModifiers({
  seed = 'obelisk-alpha',
  dayIndex = 0,
  coords = { x: 0, y: 0 },
  continentSize = 100,
  forcedEvents = [],
} = {}) {
  const events = getActiveClimateEvents({ seed, dayIndex, continentSize, forcedEvents });
  const affecting = events.filter((ev) => {
    if (ev.scope === 'continental') return true;
    if (!ev.epicenter || !ev.radiusTiles) return false;
    const dist = Math.hypot((coords?.x ?? 0) - ev.epicenter.x, (coords?.y ?? 0) - ev.epicenter.y);
    return dist <= ev.radiusTiles;
  });

  const out = {
    tempOffsetC: 0,
    moistureOffset: 0,
    waterConsumptionMult: 1,
    travelSpeedMult: 1,
    extraDecayPerDay: 0,
    cropGrowthMult: 1,
    wellOutputMult: 1,
    gatherYieldMult: 1,
    windmillSpeedMult: 1,
    watermillSpeedMult: 1,
    clayPitOutputMult: 1,
    mineOutputMult: 1,
    timberOutputMult: 1,
    dailyPotassiumBonus: 0,
    activeEvents: affecting,
  };

  for (const ev of affecting) {
    const fx = ev.effects ?? {};
    if (fx.tempOffsetC) out.tempOffsetC += fx.tempOffsetC;
    if (fx.moistureOffset) out.moistureOffset += fx.moistureOffset;
    if (fx.waterConsumptionMult) out.waterConsumptionMult *= fx.waterConsumptionMult;
    if (fx.travelSpeedMult) out.travelSpeedMult *= fx.travelSpeedMult;
    if (fx.extraDecayPerDay) out.extraDecayPerDay += fx.extraDecayPerDay;
    if (fx.cropGrowthMult) out.cropGrowthMult *= fx.cropGrowthMult;
    if (fx.wellOutputMult) out.wellOutputMult *= fx.wellOutputMult;
    if (fx.gatherYieldMult) out.gatherYieldMult *= fx.gatherYieldMult;
    if (fx.windmillSpeedMult) out.windmillSpeedMult *= fx.windmillSpeedMult;
    if (fx.watermillSpeedMult) out.watermillSpeedMult *= fx.watermillSpeedMult;
    if (fx.clayPitOutputMult) out.clayPitOutputMult *= fx.clayPitOutputMult;
    if (fx.mineOutputMult) out.mineOutputMult *= fx.mineOutputMult;
    if (fx.timberOutputMult) out.timberOutputMult *= fx.timberOutputMult;
    if (fx.dailyPotassiumBonus) out.dailyPotassiumBonus += fx.dailyPotassiumBonus;
  }

  return out;
}
