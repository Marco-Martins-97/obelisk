import {
  MAX_VILLAGE_LOGS,
  RESOURCES,
  SAVE_STORAGE_VERSION,
  addItemsToSplitStorage,
  normalizeVillageLogs,
} from '@obelisk/shared';
import { resolveVillageStorageKey } from './continentVillages.js';

/**
 * Returns the shared `localStorage` key storing all in-transit cross-village interactions
 * (attacks, spy missions, resource convoys, support garrisons) for a `mode` + `seed`.
 *
 * @param {'online' | 'sandbox'} mode
 * @param {string} seed
 * @returns {string}
 */
export function getTransitStorageKey(mode, seed) {
  const ns = mode === 'sandbox' ? 'sandbox' : 'online';
  return `obelisk_${ns}_transit_${SAVE_STORAGE_VERSION}_${seed}`;
}

export function loadContinentTransit(
  mode,
  seed,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
) {
  if (!storage || !seed) return [];
  try {
    const raw = storage.getItem(getTransitStorageKey(mode, seed));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveContinentTransit(
  mode,
  seed,
  entries,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
) {
  if (!storage || !seed) return;
  try {
    storage.setItem(getTransitStorageKey(mode, seed), JSON.stringify(entries ?? []));
  } catch {
    // Ignore disabled/quota storage errors cleanly.
  }
}

export function clearContinentTransit(
  mode,
  seed,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
) {
  if (!storage || !seed) return;
  try {
    storage.removeItem(getTransitStorageKey(mode, seed));
  } catch {
    // Ignore storage errors cleanly.
  }
}

/**
 * Appends a cross-village transit record visible to BOTH sender and receiver villages.
 */
export function enqueueContinentTransit({
  mode,
  seed,
  entry,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
}) {
  if (!storage || !seed || !entry?.id) return;
  const list = loadContinentTransit(mode, seed, storage);
  if (list.some((e) => e.fromKey === entry.fromKey && e.taskId === entry.taskId && e.startedAtMs === entry.startedAtMs)) {
    return;
  }
  list.push({
    arrived: false,
    returned: false,
    pendingLoot: null,
    pendingReturnedCargo: null,
    ...entry,
  });
  saveContinentTransit(mode, seed, list, storage);
}

/**
 * Removes an in-transit interaction when the sender cancels before arrival.
 */
export function cancelContinentTransit({
  mode,
  seed,
  fromX,
  fromY,
  taskId,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
}) {
  if (!storage || !seed || !taskId) return;
  const list = loadContinentTransit(mode, seed, storage);
  const next = list.filter(
    (e) => !(e.taskId === taskId && e.fromX === fromX && e.fromY === fromY && !e.arrived),
  );
  if (next.length !== list.length) {
    saveContinentTransit(mode, seed, next, storage);
  }
}

/**
 * Shifts real wall-clock ETAs earlier for every pending transit entry involving `villageStorageKey`
 * so Sandbox `+1 Day` jumps resolve cross-village interactions from EITHER sender or receiver.
 */
export function advanceTransitForVillageJump({
  mode,
  seed,
  villageStorageKey,
  jumpRealMs,
  storage = typeof window !== 'undefined' ? window.localStorage : null,
}) {
  if (!storage || !seed || !villageStorageKey || jumpRealMs <= 0) return;
  const list = loadContinentTransit(mode, seed, storage);
  let changed = false;
  const next = list.map((e) => {
    if (e.fromKey !== villageStorageKey && e.toKey !== villageStorageKey) return e;
    changed = true;
    return {
      ...e,
      arrivesAtRealMs: (e.arrivesAtRealMs ?? 0) - jumpRealMs,
      returnsAtRealMs: (e.returnsAtRealMs ?? 0) - jumpRealMs,
    };
  });
  if (changed) saveContinentTransit(mode, seed, next, storage);
}

/**
 * Rescales remaining real wall-clock ETAs on pending transit entries when Sandbox speed changes
 * so arrival/return stay aligned with the village virtual clock.
 *
 * @param {object} params
 * @param {'online' | 'sandbox'} params.mode
 * @param {string} params.seed
 * @param {string} params.villageStorageKey
 * @param {number} params.prevSpeed
 * @param {number} params.nextSpeed
 * @param {number} [params.nowRealMs=Date.now()]
 * @param {Storage | null} [params.storage]
 */
export function rescaleTransitForSpeedChange({
  mode,
  seed,
  villageStorageKey,
  prevSpeed,
  nextSpeed,
  nowRealMs = Date.now(),
  storage = typeof window !== 'undefined' ? window.localStorage : null,
}) {
  if (
    !storage ||
    !seed ||
    !villageStorageKey ||
    !(prevSpeed > 0) ||
    !(nextSpeed > 0) ||
    prevSpeed === nextSpeed
  ) {
    return;
  }
  const scale = prevSpeed / nextSpeed;
  const list = loadContinentTransit(mode, seed, storage);
  let changed = false;
  const next = list.map((e) => {
    if (e.fromKey !== villageStorageKey && e.toKey !== villageStorageKey) return e;
    changed = true;
    const remArrive = Math.max(0, (e.arrivesAtRealMs ?? nowRealMs) - nowRealMs);
    const remReturn = Math.max(0, (e.returnsAtRealMs ?? nowRealMs) - nowRealMs);
    return {
      ...e,
      arrivesAtRealMs: !e.arrived ? nowRealMs + Math.round(remArrive * scale) : e.arrivesAtRealMs,
      returnsAtRealMs: !e.returned ? nowRealMs + Math.round(remReturn * scale) : e.returnsAtRealMs,
    };
  });
  if (changed) saveContinentTransit(mode, seed, next, storage);
}

function patchKey(storage, key, updater) {
  try {
    const raw = storage.getItem(key);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    const next = updater(parsed);
    if (!next) return false;
    storage.setItem(key, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves all due async cross-village arrivals & returns across the shared transit queue,
 * updating BOTH sender and receiver `localStorage` snapshots atomically and returning
 * live incoming non-spy alerts for `activeStorageKey`.
 *
 * @param {object} params
 * @returns {{ changed: boolean, activeStorageTouched: boolean, incomingForActive: Array<object> }}
 */
export function syncContinentTransit({
  mode,
  seed,
  nowRealMs = Date.now(),
  activeStorageKey = null,
  activeVirtualTimeMs = null,
  callbacks = {},
  storage = typeof window !== 'undefined' ? window.localStorage : null,
}) {
  if (!storage || !seed) {
    return { changed: false, activeStorageTouched: false, incomingForActive: [] };
  }
  const list = loadContinentTransit(mode, seed, storage);
  if (list.length === 0) {
    return { changed: false, activeStorageTouched: false, incomingForActive: [] };
  }

  let changed = false;
  let activeStorageTouched = false;
  const nextList = [];

  for (const rawEntry of list) {
    const entry = { ...rawEntry };
    const fromKey =
      entry.fromKey || resolveVillageStorageKey(mode, seed, entry.fromX, entry.fromY, storage);
    const toKey =
      entry.toKey || resolveVillageStorageKey(mode, seed, entry.toX, entry.toY, storage);

    const arriveDue =
      nowRealMs >= (entry.arrivesAtRealMs ?? Infinity) ||
      (fromKey === activeStorageKey &&
        Number.isFinite(activeVirtualTimeMs) &&
        Number.isFinite(entry.arrivesAtVirtualMs) &&
        activeVirtualTimeMs >= entry.arrivesAtVirtualMs);

    // 1. Resolve Arrival Phase (affects BOTH target & sender snapshots immediately).
    if (!entry.arrived && arriveDue) {
      entry.arrived = true;
      changed = true;
      const touchFrom = () => {
        if (fromKey === activeStorageKey) activeStorageTouched = true;
      };
      const touchTo = () => {
        if (toKey === activeStorageKey) activeStorageTouched = true;
      };

      if (entry.missionType === 'war_attack') {
        const res = callbacks.onWarAttackArrive?.({
          taskId: entry.taskId,
          startedAtMs: entry.startedAtMs ?? 0,
          fromX: entry.fromX,
          fromY: entry.fromY,
          toX: entry.toX,
          toY: entry.toY,
          attackerUsername: entry.senderUsername ?? 'User',
          attackerUnits: entry.units ?? {},
          attackerUnitTiers: entry.unitTiers ?? {},
          attackerUnitGear: entry.unitGear ?? {},
          attackerUnitMythicSteels: entry.unitMythicSteels ?? {},
          attackerUnlockedTechs: entry.unlockedTechs ?? [],
          targetBuildingInstanceId: entry.targetBuildingInstanceId ?? null,
          useKnightConquest: entry.useKnightConquest !== false,
          seed,
          nowMs: entry.arrivesAtVirtualMs ?? nowRealMs,
        });
        touchTo();

        if (res) {
          entry.pendingLoot = res.lootStolen ?? {};
          const wiped = Boolean(res.attackerWipedOut);
          if (wiped) entry.returned = true;

          patchKey(storage, fromKey, (sender) => {
            const nextUnits = { ...(sender.units ?? {}) };
            for (const [uId, lost] of Object.entries(res.attackerLost ?? {})) {
              if (lost > 0) nextUnits[uId] = Math.max(0, (nextUnits[uId] ?? 0) - lost);
            }
            const nextSpyIntel = { ...(sender.spyIntel ?? {}) };
            if (res.spyOutcome?.success && res.spyOutcome?.intel) {
              nextSpyIntel[`${entry.toX},${entry.toY}`] = res.spyOutcome.intel;
            }
            const nextTasks = wiped
              ? (sender.tasks ?? []).filter((t) => t.id !== entry.taskId)
              : (sender.tasks ?? []).map((t) =>
                  t.id === entry.taskId
                    ? {
                        ...t,
                        units: { ...(res.attackerSurvivors ?? {}) },
                        resolvedArrive: true,
                        pendingLoot: res.lootStolen ?? {},
                        pendingReturnCasualties: {}, // Already deducted on arrival.
                      }
                    : t,
                );
            const atkReport = res.attackerReport ?? {
              id: `rep-war-atk-${entry.taskId}-${nowRealMs}`,
              kind: 'battle',
              role: 'attacker',
              direction: 'sent',
              createdAtMs: entry.arrivesAtVirtualMs ?? nowRealMs,
              fromX: entry.fromX,
              fromY: entry.fromY,
              toX: entry.toX,
              toY: entry.toY,
              attackerUsername: entry.senderUsername ?? 'User',
              defenderUsername: res.defenderUsername ?? 'Unknown',
              ...res,
            };
            const logText = res.conquered
              ? `CONQUERED (${entry.toX}, ${entry.toY})! Victory with Knight loyalty capture.`
              : res.attackerWon
                ? `Victory raiding (${entry.toX}, ${entry.toY})${res.loyaltyDropped > 0 ? ` (Loyalty ${res.loyaltyBefore}→${res.loyaltyAfter})` : ''}.`
                : `Defeat attacking (${entry.toX}, ${entry.toY}) — all attacking units died.`;

            return {
              ...sender,
              units: nextUnits,
              spyIntel: nextSpyIntel,
              tasks: nextTasks,
              battleReports: [atkReport, ...(sender.battleReports ?? [])].slice(0, 60),
              logs: normalizeVillageLogs(
                [logText, ...(sender.logs ?? [])],
                sender.virtualTimeMs ?? nowRealMs,
                MAX_VILLAGE_LOGS,
              ),
            };
          });
          touchFrom();
        }
      } else if (entry.missionType === 'spy_mission') {
        const res = callbacks.onSpyMissionArrive?.({
          taskId: entry.taskId,
          startedAtMs: entry.startedAtMs ?? 0,
          fromX: entry.fromX,
          fromY: entry.fromY,
          toX: entry.toX,
          toY: entry.toY,
          attackerUsername: entry.senderUsername ?? 'User',
          attackingSpies: entry.units?.spy ?? 0,
          nowMs: entry.arrivesAtVirtualMs ?? nowRealMs,
        });
        touchTo();

        if (res) {
          const allLost = (res.survivingSpies ?? 0) <= 0;
          if (allLost) entry.returned = true;

          patchKey(storage, fromKey, (sender) => {
            const nextUnits = { ...(sender.units ?? {}) };
            if ((res.attackerLost ?? 0) > 0) {
              nextUnits.spy = Math.max(0, (nextUnits.spy ?? 0) - res.attackerLost);
            }
            const nextSpyIntel = { ...(sender.spyIntel ?? {}) };
            if (res.success && res.intel) {
              nextSpyIntel[`${entry.toX},${entry.toY}`] = res.intel;
            }
            const nextTasks = allLost
              ? (sender.tasks ?? []).filter((t) => t.id !== entry.taskId)
              : (sender.tasks ?? []).map((t) =>
                  t.id === entry.taskId
                    ? {
                        ...t,
                        units: { spy: res.survivingSpies ?? 0 },
                        resolvedArrive: true,
                        pendingReturnCasualties: {},
                      }
                    : t,
                );
            const spyReport = {
              id: `rep-spy-atk-${entry.taskId}-${nowRealMs}`,
              kind: 'spy',
              direction: 'sent',
              role: 'attacker',
              createdAtMs: entry.arrivesAtVirtualMs ?? nowRealMs,
              fromX: entry.fromX,
              fromY: entry.fromY,
              toX: entry.toX,
              toY: entry.toY,
              attackerUsername: entry.senderUsername ?? 'User',
              defenderUsername: res.defenderUsername ?? 'Unknown',
              success: res.success,
              intelTier: res.intelTier,
              survivalRatio: res.survivalRatio,
              attackingSpies: res.attackingSpies,
              survivingSpies: res.survivingSpies,
              attackerLost: res.attackerLost,
              defenderLost: res.defenderLost,
              intel: res.intel,
            };
            return {
              ...sender,
              units: nextUnits,
              spyIntel: nextSpyIntel,
              tasks: nextTasks,
              battleReports: [spyReport, ...(sender.battleReports ?? [])].slice(0, 60),
              logs: normalizeVillageLogs(
                [
                  res.success
                    ? `Spy mission on (${entry.toX}, ${entry.toY}) succeeded (Tier ${res.intelTier} intel, ${res.survivingSpies}/${res.attackingSpies} survived).`
                    : `Spy mission on (${entry.toX}, ${entry.toY}) failed — all Spies intercepted!`,
                  ...(sender.logs ?? []),
                ],
                sender.virtualTimeMs ?? nowRealMs,
                MAX_VILLAGE_LOGS,
              ),
            };
          });
          touchFrom();
        }
      } else if (entry.missionType === 'send_resources') {
        const res = callbacks.onResourcesArrive?.({
          taskId: entry.taskId,
          startedAtMs: entry.startedAtMs ?? 0,
          fromX: entry.fromX,
          fromY: entry.fromY,
          toX: entry.toX,
          toY: entry.toY,
          senderUsername: entry.senderUsername ?? 'User',
          cargoResources: entry.cargoResources ?? {},
          nowMs: entry.arrivesAtVirtualMs ?? nowRealMs,
        });
        touchTo();

        const delivered = res?.delivered ?? entry.cargoResources ?? {};
        const returnedExcess = res?.returnedExcess ?? {};
        entry.pendingReturnedCargo =
          Object.keys(returnedExcess).length > 0 ? returnedExcess : null;

        patchKey(storage, fromKey, (sender) => {
          const sentReport = {
            id: `rep-res-sent-${entry.taskId}-${nowRealMs}`,
            kind: 'trade',
            direction: 'sent',
            createdAtMs: entry.arrivesAtVirtualMs ?? nowRealMs,
            fromX: entry.fromX,
            fromY: entry.fromY,
            toX: entry.toX,
            toY: entry.toY,
            senderUsername: entry.senderUsername ?? 'User',
            receiverUsername: res?.receiverUsername ?? 'Unknown',
            delivered,
            returnedExcess,
          };
          const deliveredText = Object.entries(delivered)
            .map(([id, q]) => `${q} ${RESOURCES[id]?.name ?? id}`)
            .join(', ');
          const excessText = Object.entries(returnedExcess)
            .map(([id, q]) => `${q} ${RESOURCES[id]?.name ?? id}`)
            .join(', ');
          return {
            ...sender,
            tasks: (sender.tasks ?? []).map((t) =>
              t.id === entry.taskId
                ? { ...t, resolvedArrive: true, pendingReturnedCargo: returnedExcess }
                : t,
            ),
            battleReports: [sentReport, ...(sender.battleReports ?? [])].slice(0, 60),
            logs: normalizeVillageLogs(
              [
                `Supply convoy delivered ${deliveredText || 'none'} to (${entry.toX}, ${entry.toY})${excessText ? ` (${excessText} returning — target full)` : ''}.`,
                ...(sender.logs ?? []),
              ],
              sender.virtualTimeMs ?? nowRealMs,
              MAX_VILLAGE_LOGS,
            ),
          };
        });
        touchFrom();
      } else if (entry.missionType === 'support') {
        const res = callbacks.onSupportArrive?.({
          id: entry.supportId ?? entry.taskId,
          startedAtMs: entry.startedAtMs ?? 0,
          fromX: entry.fromX,
          fromY: entry.fromY,
          toX: entry.toX,
          toY: entry.toY,
          senderUsername: entry.senderUsername ?? 'User',
          units: entry.units ?? {},
          unitTiers: entry.unitTiers ?? {},
          unitGear: entry.unitGear ?? {},
          unitMythicSteels: entry.unitMythicSteels ?? {},
          nowMs: entry.arrivesAtVirtualMs ?? nowRealMs,
        });
        touchTo();
        entry.returned = true; // 1-way stationing.

        patchKey(storage, fromKey, (sender) => {
          const supId = entry.supportId ?? entry.taskId;
          const existing = Array.isArray(sender.deployedSupport) ? sender.deployedSupport : [];
          const nextDeployed = existing.some((s) => s.id === supId)
            ? existing
            : [
                ...existing,
                {
                  id: supId,
                  toX: entry.toX,
                  toY: entry.toY,
                  units: { ...(entry.units ?? {}) },
                  unitTiers: { ...(entry.unitTiers ?? {}) },
                  unitGear: { ...(entry.unitGear ?? {}) },
                  unitMythicSteels: { ...(entry.unitMythicSteels ?? {}) },
                },
              ];
          const sentReport = {
            id: `rep-sup-sent-${entry.taskId}-${nowRealMs}`,
            kind: 'support',
            direction: 'sent',
            createdAtMs: entry.arrivesAtVirtualMs ?? nowRealMs,
            fromX: entry.fromX,
            fromY: entry.fromY,
            toX: entry.toX,
            toY: entry.toY,
            senderUsername: entry.senderUsername ?? 'User',
            receiverUsername: res?.receiverUsername ?? 'Unknown',
            units: { ...(entry.units ?? {}) },
          };
          return {
            ...sender,
            deployedSupport: nextDeployed,
            tasks: (sender.tasks ?? []).filter((t) => t.id !== entry.taskId),
            battleReports: [sentReport, ...(sender.battleReports ?? [])].slice(0, 60),
            logs: normalizeVillageLogs(
              [
                `Support garrison arrived and stationed at (${entry.toX}, ${entry.toY}).`,
                ...(sender.logs ?? []),
              ],
              sender.virtualTimeMs ?? nowRealMs,
              MAX_VILLAGE_LOGS,
            ),
          };
        });
        touchFrom();
      }
    }

    // 2. Resolve Return Phase (frees surviving units & deposits loot / returned excess cargo).
    const returnDue =
      nowRealMs >= (entry.returnsAtRealMs ?? Infinity) ||
      (fromKey === activeStorageKey &&
        Number.isFinite(activeVirtualTimeMs) &&
        Number.isFinite(entry.returnsAtVirtualMs) &&
        activeVirtualTimeMs >= entry.returnsAtVirtualMs);

    if (entry.arrived && !entry.returned && returnDue) {
      entry.returned = true;
      changed = true;
      patchKey(storage, fromKey, (sender) => {
        let nextInv = { ...(sender.inventory ?? {}) };
        let logMsg = `${entry.missionType === 'spy_mission' ? 'Spies' : entry.missionType === 'send_resources' ? 'Supply transport' : 'Army'} returned from (${entry.toX}, ${entry.toY}).`;

        const payloadToDeposit =
          entry.missionType === 'war_attack'
            ? entry.pendingLoot
            : entry.missionType === 'send_resources'
              ? entry.pendingReturnedCargo
              : null;

        if (payloadToDeposit && Object.keys(payloadToDeposit).length > 0) {
          const added = addItemsToSplitStorage(nextInv, payloadToDeposit, sender.buildings ?? []);
          nextInv = added.inventory;
          const summary = Object.entries(added.added ?? {})
            .map(([id, q]) => `+${q} ${RESOURCES[id]?.name ?? id}`)
            .join(', ');
          if (summary) {
            logMsg =
              entry.missionType === 'war_attack'
                ? `Raiding force returned from (${entry.toX}, ${entry.toY}) with loot: ${summary}.`
                : `Supply transport returned excess cargo from (${entry.toX}, ${entry.toY}): ${summary}.`;
          }
        }

        return {
          ...sender,
          inventory: nextInv,
          tasks: (sender.tasks ?? []).filter((t) => t.id !== entry.taskId),
          logs: normalizeVillageLogs(
            [logMsg, ...(sender.logs ?? [])],
            sender.virtualTimeMs ?? nowRealMs,
            MAX_VILLAGE_LOGS,
          ),
        };
      });
      if (fromKey === activeStorageKey) activeStorageTouched = true;
    }

    if (!(entry.arrived && entry.returned)) {
      nextList.push(entry);
    }
  }

  if (changed) {
    saveContinentTransit(mode, seed, nextList, storage);
  }

  const incomingForActive = activeStorageKey
    ? nextList
        .filter(
          (e) =>
            !e.arrived &&
            e.missionType !== 'spy_mission' &&
            (e.toKey || resolveVillageStorageKey(mode, seed, e.toX, e.toY, storage)) ===
              activeStorageKey,
        )
        .map((e) => ({
          id: e.taskId,
          missionType: e.missionType,
          fromX: e.fromX,
          fromY: e.fromY,
          senderUsername: e.senderUsername ?? 'Unknown',
          arrivesAtRealMs: e.arrivesAtRealMs,
          cargoResources: e.cargoResources ?? null,
        }))
    : [];

  return { changed, activeStorageTouched, incomingForActive };
}
