import {
  MAX_VILLAGE_LOGS,
  RESOURCES,
  addItemsToSplitStorage,
  buildAttackerBattleReport,
  createPrng,
  hashCoords,
  normalizeVillageLogs,
  resolveSpyMission,
  resolveWarBattle,
} from '@obelisk/shared';
import {
  loadUserProfile,
  resolveVillageStorageKey,
  saveUserProfile,
} from './continentVillages.js';

/**
 * Patches an existing territory snapshot in `localStorage` atomically and returns whether it succeeded.
 *
 * @param {string} targetKey - LocalStorage key for the target territory.
 * @param {(prev: object) => object | null} updater - Pure snapshot transform callback.
 * @returns {boolean} True when patched successfully.
 */
export function patchTerritoryStorage(targetKey, updater) {
  if (!targetKey) return false;
  try {
    const raw = window.localStorage.getItem(targetKey);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    const next = updater(parsed);
    if (!next) return false;
    window.localStorage.setItem(targetKey, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

/**
 * Reads whether any owned territory (other than `activeCoords`) is already a promoted Capital.
 *
 * @param {Array<{ x: number, y: number }>} ownedTerritories
 * @param {{ x: number, y: number }} activeCoords
 * @param {(x: number, y: number) => string} getStorageKey
 * @returns {boolean}
 */
export function checkExistingCapitalInStorage(ownedTerritories, activeCoords, getStorageKey) {
  for (const t of ownedTerritories ?? []) {
    if (t.x === activeCoords.x && t.y === activeCoords.y) continue;
    try {
      const raw = window.localStorage.getItem(getStorageKey(t.x, t.y));
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (parsed?.isCapital) return true;
    } catch {
      // Ignore malformed saves cleanly.
    }
  }
  return false;
}

/**
 * Reads saved mainTier values for abandoned villages so Bandit power scales accurately.
 *
 * @param {Array<{ x: number, y: number }>} abandonedCoords
 * @param {(x: number, y: number) => string} getStorageKey
 * @returns {Record<string, number>}
 */
export function loadAbandonedTiers(abandonedCoords, getStorageKey) {
  const tiers = {};
  for (const c of abandonedCoords ?? []) {
    try {
      const raw = window.localStorage.getItem(getStorageKey(c.x, c.y));
      if (raw) {
        const parsed = JSON.parse(raw);
        const main = parsed?.buildings?.find((b) => b.buildingId === 'main');
        tiers[`${c.x},${c.y}`] = main?.tier ?? 2;
      }
    } catch {
      // Fallback to tier 2.
    }
  }
  return tiers;
}

const RESOLVED_TRANSFER_CACHE = new Map();
const MAX_TRANSFER_CACHE_SIZE = 200;

/**
 * Clears the in-memory transfer idempotency cache (used on seed reset & by tests).
 */
export function clearTransferCache() {
  RESOLVED_TRANSFER_CACHE.clear();
}

/** Backwards-compatible test alias. */
export const clearTransferCacheForTests = clearTransferCache;

function recordTransferCache(key, value) {
  if (!key) return;
  if (RESOLVED_TRANSFER_CACHE.size >= MAX_TRANSFER_CACHE_SIZE) {
    const oldestKey = RESOLVED_TRANSFER_CACHE.keys().next().value;
    if (oldestKey !== undefined) RESOLVED_TRANSFER_CACHE.delete(oldestKey);
  }
  RESOLVED_TRANSFER_CACHE.set(key, value);
}

function buildCacheKey({ fromX, fromY, toX, toY, kind, taskId, startedAtMs = 0 }) {
  if (!taskId) return '';
  return `${fromX ?? '?'},${fromY ?? '?'}|${toX ?? '?'},${toY ?? '?'}|${kind}|${taskId}|${startedAtMs ?? 0}`;
}

/**
 * Creates cross-settlement localStorage transfer callbacks for Support Garrisons,
 * Resource Convoys, Spy Missions, and War Attacks.
 *
 * Strictly idempotent per `(from, to, kind, taskId, startedAtMs)` so React `<StrictMode>`
 * double-invocation never double-damages or drains loot, while two different colonies with
 * matching `nextSeq` values never collide.
 *
 * @param {(x: number, y: number) => string} getKeyFn - Resolves target territory storageKey by coordinates.
 * @param {{ mode?: string, seed?: string, commitProfile?: Function } | null} [warContext=null]
 * @returns {object} Callback bundle wired into `useStoneAgeVillage` and `continentTransit`.
 */
export function createSettlementTransferCallbacks(getKeyFn, warContext = null) {
  const mode = warContext?.mode ?? 'sandbox';
  const seed = warContext?.seed ?? '';
  const commitOwnerProfile = warContext?.commitProfile ?? null;

  const resolveKey = (x, y) => {
    if (seed) {
      const resolved = resolveVillageStorageKey(mode, seed, x, y);
      if (resolved && typeof window !== 'undefined' && window.localStorage.getItem(resolved)) {
        return resolved;
      }
    }
    return getKeyFn?.(x, y) ?? (seed ? resolveVillageStorageKey(mode, seed, x, y) : '');
  };

  const transferOwnershipOnConquest = ({ x, y, defenderUsername, attackerUsername }) => {
    if (!seed || !attackerUsername) return;
    if (defenderUsername && defenderUsername !== attackerUsername) {
      const defProfile = loadUserProfile(mode, defenderUsername, seed);
      if (defProfile.ownedCoords.some((c) => c.x === x && c.y === y)) {
        saveUserProfile(mode, defenderUsername, seed, {
          ...defProfile,
          ownedCoords: defProfile.ownedCoords.filter((c) => !(c.x === x && c.y === y)),
        });
      }
    }
    commitOwnerProfile?.((p) => ({
      ...p,
      abandonedCoords: (p.abandonedCoords ?? []).filter((c) => !(c.x === x && c.y === y)),
      ownedCoords: p.ownedCoords.some((c) => c.x === x && c.y === y)
        ? p.ownedCoords
        : [...p.ownedCoords, { x, y }],
    }));
  };

  return {
    onRegisterIncomingAttack: ({ id, fromX, fromY, toX, toY, attackerUsername, missionType, arrivesAtMs }) => {
      patchTerritoryStorage(resolveKey(toX, toY), (parsed) => {
        const list = Array.isArray(parsed.incomingAttacks) ? parsed.incomingAttacks : [];
        if (list.some((a) => a.id === id)) return parsed;
        return {
          ...parsed,
          incomingAttacks: [
            ...list,
            { id, fromX, fromY, attackerUsername, missionType, arrivesAtMs },
          ],
        };
      });
    },
    onClearIncomingAttack: ({ id, toX, toY }) => {
      patchTerritoryStorage(resolveKey(toX, toY), (parsed) => ({
        ...parsed,
        incomingAttacks: (parsed.incomingAttacks ?? []).filter((a) => a.id !== id),
      }));
    },
    onSpyMissionArrive: ({
      taskId,
      startedAtMs = 0,
      fromX,
      fromY,
      toX,
      toY,
      attackerUsername,
      attackingSpies,
      nowMs = 0,
    }) => {
      const targetKey = resolveKey(toX, toY);
      const cacheKey = buildCacheKey({ fromX, fromY, toX, toY, kind: 'spy', taskId, startedAtMs });
      if (cacheKey && RESOLVED_TRANSFER_CACHE.has(cacheKey)) {
        return RESOLVED_TRANSFER_CACHE.get(cacheKey);
      }
      let result = null;
      patchTerritoryStorage(targetKey, (parsed) => {
        if (cacheKey && (parsed.processedTaskIds ?? []).includes(cacheKey)) {
          return parsed;
        }
        const defenderUsername = parsed.ownerUsername ?? 'Unknown';
        const outcome = resolveSpyMission({
          attackingSpies,
          defenderState: parsed,
          nowMs,
        });
        result = { ...outcome, defenderUsername };
        const nextUnits = { ...(parsed.units ?? {}) };
        if (outcome.homeSpyLost > 0) {
          nextUnits.spy = Math.max(0, (nextUnits.spy ?? 0) - outcome.homeSpyLost);
        }
        const nextSupport = (parsed.stationedSupport ?? []).map((entry) => {
          const lost = outcome.supportLostById?.[entry.id]?.spy ?? 0;
          if (lost <= 0) return entry;
          const u = { ...(entry.units ?? {}) };
          u.spy = Math.max(0, (u.spy ?? 0) - lost);
          return { ...entry, units: u };
        });
        const defReport = {
          id: `rep-spy-def-${taskId}-${nowMs}`,
          kind: 'spy',
          direction: 'received',
          createdAtMs: nowMs,
          role: 'defender',
          fromX,
          fromY,
          toX,
          toY,
          attackerUsername,
          defenderUsername,
          success: outcome.success,
          intelTier: outcome.intelTier,
          survivalRatio: outcome.survivalRatio,
          attackingSpies: outcome.attackingSpies,
          survivingSpies: outcome.survivingSpies,
          attackerLost: outcome.attackerLost,
          defenderLost: outcome.defenderLost,
          intel: outcome.intel,
        };
        return {
          ...parsed,
          units: nextUnits,
          stationedSupport: nextSupport,
          processedTaskIds: cacheKey
            ? [...(parsed.processedTaskIds ?? []), cacheKey].slice(-80)
            : parsed.processedTaskIds,
          battleReports: [defReport, ...(parsed.battleReports ?? [])].slice(0, 60),
          logs: normalizeVillageLogs(
            [
              `Enemy Spies from @${attackerUsername} (${fromX},${fromY}) detected — caught ${outcome.attackerLost}/${outcome.attackingSpies}.`,
              ...(parsed.logs ?? []),
            ],
            nowMs,
            MAX_VILLAGE_LOGS,
          ),
        };
      });
      if (cacheKey && result) recordTransferCache(cacheKey, result);
      return result;
    },
    onWarAttackArrive: ({
      taskId,
      startedAtMs = 0,
      fromX,
      fromY,
      toX,
      toY,
      attackerUsername,
      attackerUnits,
      attackerUnitTiers,
      attackerUnitGear,
      attackerUnitMythicSteels,
      attackerUnlockedTechs,
      targetBuildingInstanceId,
      useKnightConquest,
      seed: battleSeed,
      nowMs = 0,
    }) => {
      const targetKey = resolveKey(toX, toY);
      const cacheKey = buildCacheKey({ fromX, fromY, toX, toY, kind: 'war', taskId, startedAtMs });
      if (cacheKey && RESOLVED_TRANSFER_CACHE.has(cacheKey)) {
        return RESOLVED_TRANSFER_CACHE.get(cacheKey);
      }
      let result = null;
      let conqueredInfo = null;
      patchTerritoryStorage(targetKey, (parsed) => {
        if (cacheKey && (parsed.processedTaskIds ?? []).includes(cacheKey)) {
          return parsed;
        }
        const defenderUsername = parsed.ownerUsername ?? 'Unknown';
        const rng = createPrng(hashCoords(battleSeed || seed || 'war', toX, toY, nowMs % 100000));
        const outcome = resolveWarBattle({
          attackerUnits,
          attackerUnitTiers,
          attackerUnitGear,
          attackerUnitMythicSteels,
          attackerUnlockedTechs,
          targetBuildingInstanceId,
          useKnightConquest,
          defenderState: parsed,
          rng,
          nowMs,
        });

        const baseReportMeta = {
          kind: 'battle',
          createdAtMs: nowMs,
          fromX,
          fromY,
          toX,
          toY,
          attackerUsername,
          defenderUsername,
          ...outcome,
        };
        const attackerReport = buildAttackerBattleReport({
          ...baseReportMeta,
          id: `rep-war-atk-${taskId}-${nowMs}`,
          role: 'attacker',
          direction: 'sent',
        });
        const defReport = {
          ...baseReportMeta,
          id: `rep-war-def-${taskId}-${nowMs}`,
          role: 'defender',
          direction: 'received',
          intelHidden: false,
        };
        result = { ...outcome, defenderUsername, attackerReport };

        const nextUnits = { ...(parsed.units ?? {}) };
        for (const [uId, lost] of Object.entries(outcome.defenderHomeLost ?? {})) {
          if (lost > 0) nextUnits[uId] = Math.max(0, (nextUnits[uId] ?? 0) - lost);
        }
        const nextSupport = (parsed.stationedSupport ?? [])
          .map((entry) => {
            const lostMap = outcome.supportLostById?.[entry.id];
            if (!lostMap) return entry;
            const u = { ...(entry.units ?? {}) };
            for (const [uId, lost] of Object.entries(lostMap)) {
              if (lost > 0) u[uId] = Math.max(0, (u[uId] ?? 0) - lost);
            }
            return { ...entry, units: u };
          })
          .filter((entry) => Object.values(entry.units ?? {}).some((q) => q > 0));

        const nextInv = { ...(parsed.inventory ?? {}) };
        for (const [resId, stolen] of Object.entries(outcome.lootStolen ?? {})) {
          nextInv[resId] = Math.max(0, (nextInv[resId] ?? 0) - stolen);
          if (nextInv[resId] <= 0) delete nextInv[resId];
        }

        const nextBuildings = (parsed.buildings ?? []).map((b) =>
          outcome.buildingDamage && b.instanceId === outcome.buildingDamage.instanceId
            ? { ...b, condition: outcome.buildingDamage.conditionAfter }
            : b,
        );
        const nextWall = parsed.wall
          ? { ...parsed.wall, condition: outcome.wallConditionAfter }
          : parsed.wall;

        let nextIsCapital = Boolean(parsed.isCapital);
        if (outcome.conquered) {
          const attackerProfile = loadUserProfile(mode, attackerUsername, seed);
          const attackerHasCapital = checkExistingCapitalInStorage(
            attackerProfile.ownedCoords,
            { x: toX, y: toY },
            resolveKey,
          );
          if (nextIsCapital && attackerHasCapital) {
            nextIsCapital = false;
          }
          conqueredInfo = { x: toX, y: toY, defenderUsername, attackerUsername };
        }

        return {
          ...parsed,
          ownerUsername: outcome.conquered ? attackerUsername : parsed.ownerUsername,
          isCapital: nextIsCapital,
          isAbandoned: outcome.conquered ? false : parsed.isAbandoned,
          units: nextUnits,
          stationedSupport: nextSupport,
          inventory: nextInv,
          buildings: nextBuildings,
          wall: nextWall,
          loyalty: outcome.loyaltyAfter,
          processedTaskIds: cacheKey
            ? [...(parsed.processedTaskIds ?? []), cacheKey].slice(-80)
            : parsed.processedTaskIds,
          incomingAttacks: (parsed.incomingAttacks ?? []).filter((a) => a.id !== taskId),
          battleReports: [defReport, ...(parsed.battleReports ?? [])].slice(0, 60),
          logs: normalizeVillageLogs(
            [
              outcome.conquered
                ? `Territory conquered by @${attackerUsername} (${fromX},${fromY})!`
                : outcome.attackerWon
                  ? `Defeated by attack from @${attackerUsername} (${fromX},${fromY}).`
                  : `Repelled attack from @${attackerUsername} (${fromX},${fromY})!`,
              ...(parsed.logs ?? []),
            ],
            nowMs,
            MAX_VILLAGE_LOGS,
          ),
        };
      });

      if (conqueredInfo) {
        transferOwnershipOnConquest(conqueredInfo);
      }
      if (cacheKey && result) recordTransferCache(cacheKey, result);
      return result;
    },
    onSupportArrive: ({
      id,
      startedAtMs = 0,
      fromX,
      fromY,
      toX,
      toY,
      senderUsername = 'Ally',
      units,
      unitTiers,
      unitGear,
      unitMythicSteels,
      nowMs = 0,
    }) => {
      const targetKey = resolveKey(toX, toY);
      const cacheKey = buildCacheKey({ fromX, fromY, toX, toY, kind: 'support', taskId: id, startedAtMs });
      if (cacheKey && RESOLVED_TRANSFER_CACHE.has(cacheKey)) {
        return RESOLVED_TRANSFER_CACHE.get(cacheKey);
      }
      let result = null;
      patchTerritoryStorage(targetKey, (parsed) => {
        if (cacheKey && (parsed.processedTaskIds ?? []).includes(cacheKey)) return parsed;
        const receiverUsername = parsed.ownerUsername ?? 'Unknown';
        const existing = Array.isArray(parsed.stationedSupport) ? parsed.stationedSupport : [];
        if (existing.some((s) => s.id === id)) return parsed;
        result = { receiverUsername };
        const supReport = {
          id: `rep-sup-rec-${id}-${nowMs}`,
          kind: 'support',
          direction: 'received',
          createdAtMs: nowMs,
          fromX,
          fromY,
          toX,
          toY,
          senderUsername,
          receiverUsername,
          units: { ...(units ?? {}) },
        };
        return {
          ...parsed,
          stationedSupport: [
            ...existing,
            { id, fromX, fromY, senderUsername, units, unitTiers, unitGear: unitGear ?? {}, unitMythicSteels },
          ],
          processedTaskIds: cacheKey
            ? [...(parsed.processedTaskIds ?? []), cacheKey].slice(-80)
            : parsed.processedTaskIds,
          battleReports: [supReport, ...(parsed.battleReports ?? [])].slice(0, 60),
          logs: normalizeVillageLogs(
            [
              `Support garrison arrived from @${senderUsername} (${fromX}, ${fromY}).`,
              ...(parsed.logs ?? []),
            ],
            nowMs,
            MAX_VILLAGE_LOGS,
          ),
        };
      });
      if (cacheKey && result) recordTransferCache(cacheKey, result);
      return result;
    },
    onResourcesArrive: ({
      taskId,
      startedAtMs = 0,
      fromX,
      fromY,
      toX,
      toY,
      senderUsername = 'Player',
      cargoResources,
      nowMs = 0,
    }) => {
      const targetKey = resolveKey(toX, toY);
      const cacheKey = buildCacheKey({ fromX, fromY, toX, toY, kind: 'res', taskId, startedAtMs });
      if (cacheKey && RESOLVED_TRANSFER_CACHE.has(cacheKey)) {
        return RESOLVED_TRANSFER_CACHE.get(cacheKey);
      }
      let result = null;
      patchTerritoryStorage(targetKey, (parsed) => {
        if (cacheKey && (parsed.processedTaskIds ?? []).includes(cacheKey)) return parsed;
        const receiverUsername = parsed.ownerUsername ?? 'Unknown';
        const added = addItemsToSplitStorage(
          parsed.inventory ?? {},
          cargoResources ?? {},
          parsed.buildings ?? [],
        );
        const delivered = added.added ?? {};
        const returnedExcess = {};
        for (const [resId, rawQty] of Object.entries(cargoResources ?? {})) {
          const sentQty = Math.max(0, Math.floor(Number(rawQty) || 0));
          const gotQty = delivered[resId] ?? 0;
          const diff = sentQty - gotQty;
          if (diff > 0) returnedExcess[resId] = diff;
        }
        result = { delivered, returnedExcess, receiverUsername };

        const deliveredText = Object.entries(delivered)
          .map(([id, q]) => `+${q} ${RESOURCES[id]?.name ?? id}`)
          .join(', ');
        const excessText = Object.entries(returnedExcess)
          .map(([id, q]) => `${q} ${RESOURCES[id]?.name ?? id}`)
          .join(', ');
        const recReport = {
          id: `rep-res-rec-${taskId}-${nowMs}`,
          kind: 'trade',
          direction: 'received',
          createdAtMs: nowMs,
          fromX,
          fromY,
          toX,
          toY,
          senderUsername,
          receiverUsername,
          delivered,
          returnedExcess,
        };

        return {
          ...parsed,
          inventory: added.inventory,
          processedTaskIds: cacheKey
            ? [...(parsed.processedTaskIds ?? []), cacheKey].slice(-80)
            : parsed.processedTaskIds,
          battleReports: [recReport, ...(parsed.battleReports ?? [])].slice(0, 60),
          logs: normalizeVillageLogs(
            [
              `Received supply convoy from @${senderUsername} (${fromX}, ${fromY}): ${deliveredText || 'none'}${excessText ? ` (${excessText} returned — storage full)` : ''}.`,
              ...(parsed.logs ?? []),
            ],
            nowMs,
            MAX_VILLAGE_LOGS,
          ),
        };
      });
      if (cacheKey && result) recordTransferCache(cacheKey, result);
      return result;
    },
    onRecallSupportFromTarget: ({ supportId, fromX, fromY, toX, toY, nowMs = 0 }) => {
      patchTerritoryStorage(resolveKey(toX, toY), (parsed) => {
        const matched = (parsed.stationedSupport ?? []).find((s) => s.id === supportId);
        const recReport = {
          id: `rep-sup-rcl-${supportId}-${nowMs || Date.now()}`,
          kind: 'support',
          direction: 'recalled',
          createdAtMs: nowMs,
          fromX,
          fromY,
          toX,
          toY,
          senderUsername: matched?.senderUsername ?? 'Ally',
          receiverUsername: parsed.ownerUsername ?? 'Unknown',
          units: { ...(matched?.units ?? {}) },
        };
        return {
          ...parsed,
          stationedSupport: (parsed.stationedSupport ?? []).filter((s) => s.id !== supportId),
          battleReports: [recReport, ...(parsed.battleReports ?? [])].slice(0, 60),
          logs: normalizeVillageLogs(
            [
              `Support from (${fromX}, ${fromY}) was recalled home.`,
              ...(parsed.logs ?? []),
            ],
            nowMs,
            MAX_VILLAGE_LOGS,
          ),
        };
      });
    },
    onSendBackSupportToOrigin: ({ supportId, fromX, fromY, toX, toY, units, oneWayMs, nowMs = 0 }) => {
      patchTerritoryStorage(resolveKey(fromX, fromY), (parsed) => {
        const curClock = parsed.virtualTimeMs ?? 0;
        const seq = parsed.nextSeq ?? 1;
        const returnsAtMs = curClock + Math.max(0, oneWayMs ?? 0);
        const retReport = {
          id: `rep-sup-sb-${supportId}-${nowMs || curClock}`,
          kind: 'support',
          direction: 'sent_back',
          createdAtMs: curClock,
          fromX,
          fromY,
          toX,
          toY,
          senderUsername: parsed.ownerUsername ?? 'Player',
          receiverUsername: 'Target',
          units: { ...(units ?? {}) },
        };
        return {
          ...parsed,
          nextSeq: seq + 1,
          deployedSupport: (parsed.deployedSupport ?? []).filter((s) => s.id !== supportId),
          battleReports: [retReport, ...(parsed.battleReports ?? [])].slice(0, 60),
          tasks: [
            ...(parsed.tasks ?? []),
            {
              id: `supret-${seq}`,
              kind: 'support_return',
              supportId,
              units: { ...(units ?? {}) },
              toX,
              toY,
              startedAtMs: curClock,
              arrivesAtMs: returnsAtMs,
              completedAtMs: returnsAtMs,
              returnsAtMs,
              resolvedReturn: false,
            },
          ],
          logs: normalizeVillageLogs(
            [
              `Support at (${toX}, ${toY}) was sent back and is returning home.`,
              ...(parsed.logs ?? []),
            ],
            curClock,
            MAX_VILLAGE_LOGS,
          ),
        };
      });
    },
  };
}
