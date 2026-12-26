/**
 * Pure deterministic Stage 10 Phase 2 War, Siege, Spy Espionage & Loyalty Conquest math.
 *
 * Implements:
 * - Option C1 3-Phase Tribal-Wars-style resolution (Pre-battle Ram wall suppression ->
 *   Lanchester ratio^1.5 Army Clash -> Post-battle Ram/Catapult/Trebuchet condition damage,
 *   Option S1 split-storage looting, and Knight Loyalty conquest).
 * - Tiered Spy espionage (1.25x home counter-spy bonus; >0% troops/wall, >=50% resources,
 *   >=75% buildings unlocking Option T-B exact siege targeting).
 *
 * Isomorphic & environment-agnostic: never uses Node/DOM APIs or Math.random().
 */

import { BUILDINGS } from '../config/buildings.js';
import { WAR_BALANCE } from '../config/gameBalance.js';
import { RESOURCES } from '../config/resources.js';
import { UNITS, getUnitCarryCapacity } from '../config/units.js';
import {
  CONTINENT_TILE_DISTANCE_KM,
  REAL_MS_PER_INGAME_HOUR,
} from '../config/worldConstants.js';
import {
  getEffectiveTileProtection,
  getUnitCombatStats,
  getWallBonuses,
} from './copperAgeMath.js';
import { calculateBuildingStorageShare } from './stoneAgeMath.js';

/**
 * Returns `true` when the squad contains at least 1 Spy and zero other unit types.
 * Pure-Spy squads resolve covertly as Spy Missions (no war alert, Spy Report).
 *
 * @param {Record<string, number>} [units={}]
 * @returns {boolean}
 */
export function isSpyOnlySquad(units = {}) {
  let hasSpy = false;
  for (const [uId, rawQty] of Object.entries(units ?? {})) {
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    if (qty <= 0) continue;
    if (uId === 'spy') hasSpy = true;
    else return false;
  }
  return hasSpy;
}

/**
 * Lazily regenerates Territory Loyalty back toward `WAR_BALANCE.loyaltyMax` (100).
 *
 * @param {{ loyalty?: number, deltaVirtualMs?: number }} params
 * @returns {number} Updated loyalty (`0..100`).
 */
export function calculateLoyaltyRegen({ loyalty = WAR_BALANCE.loyaltyMax, deltaVirtualMs = 0 } = {}) {
  const cur = Math.max(0, Math.min(WAR_BALANCE.loyaltyMax, Number(loyalty) || 0));
  if (cur >= WAR_BALANCE.loyaltyMax || deltaVirtualMs <= 0) return cur;
  const hours = deltaVirtualMs / REAL_MS_PER_INGAME_HOUR;
  const next = cur + hours * WAR_BALANCE.loyaltyRegenPerHour;
  return Math.min(WAR_BALANCE.loyaltyMax, Math.round(next * 100) / 100);
}

/**
 * Computes a building's structural siege defense using its tier/level base boosted
 * by active City Wall (if inside City Zone) or covering Watchtower aura.
 *
 * @param {object} params
 * @param {object} params.building
 * @param {Array<object>} [params.buildings=[]]
 * @param {object | null} [params.wall=null]
 * @param {boolean} [params.isCapital=false]
 * @returns {{ structuralDefense: number, protectionPct: number }}
 */
export function getBuildingStructuralDefense({
  building,
  buildings = [],
  wall = null,
  isCapital = false,
} = {}) {
  if (!building) return { structuralDefense: 100, protectionPct: 0 };
  const def = BUILDINGS[building.buildingId];
  const tier = building.tier ?? def?.tier ?? 1;
  const level = Math.max(1, building.level ?? 1);
  const baseTierDef = WAR_BALANCE.buildingBaseDefenseByTier[tier] ?? 100;
  const baseDef = baseTierDef * (1 + (level - 1) * 0.25);
  const prot = getEffectiveTileProtection({
    buildings,
    wall,
    isCapital,
    x: building.x ?? 12,
    y: building.y ?? 12,
  });
  return {
    structuralDefense: Math.round(baseDef * (1 + prot.defensePercent / 100)),
    protectionPct: prot.defensePercent,
  };
}

/**
 * Plans a foot-Spy espionage march across the Continent Map (`8 km/h`, no horse needed).
 *
 * @param {object} params
 * @returns {{ allowed: boolean, reason: string | null, plan: object | null }}
 */
export function calculateSpyMissionPlan({
  from,
  to,
  spies = 0,
  storedFood = 0,
  water = 0,
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
} = {}) {
  const count = Math.max(0, Math.floor(Number(spies) || 0));
  if (count <= 0) {
    return { allowed: false, reason: 'Assign at least 1 Spy.', plan: null };
  }
  const distTiles = Math.hypot((to?.x ?? 0) - (from?.x ?? 0), (to?.y ?? 0) - (from?.y ?? 0));
  const distanceKm = Math.max(CONTINENT_TILE_DISTANCE_KM, distTiles * CONTINENT_TILE_DISTANCE_KM);
  const baseSpeed = UNITS.spy?.speedKmPerHour ?? 8;
  const effMult = Math.max(0.2, 1 - efficiencyPenalty) * Math.max(0.25, travelSpeedMult);
  const oneWayHours = distanceKm / (baseSpeed * effMult);
  const oneWayMs = Math.max(1000, Math.round(oneWayHours * REAL_MS_PER_INGAME_HOUR));
  const roundTripDays = (oneWayHours * 2) / 24;
  const foodNeeded = Math.max(1, Math.ceil(count * roundTripDays));
  const waterNeeded = Math.max(1, Math.ceil(count * roundTripDays));
  const arrivesAtMs = nowMs + oneWayMs;
  const returnsAtMs = arrivesAtMs + oneWayMs;
  const hasRations = storedFood >= foodNeeded && water >= waterNeeded;

  return {
    allowed: hasRations,
    reason: hasRations ? null : 'Insufficient Food or Water Jars for Spy rations.',
    plan: {
      distanceKm: Math.round(distanceKm * 10) / 10,
      slowestSpeedKmH: baseSpeed,
      oneWayMs,
      arrivesAtMs,
      returnsAtMs,
      foodNeeded,
      waterNeeded,
      carryCapacity: 0,
      spies: count,
    },
  };
}

/**
 * Resolves a Spy espionage mission against defender's stationed Spies (1.25x home bonus).
 * Tiered intel unlocks:
 * - Tier 0 (`0%` survive): Failed; no intel returned.
 * - Tier 1 (`>0%` survive): Garrison troops, Wall (tier/level/condition), Loyalty.
 * - Tier 2 (`>=50%` survive): + Warehouse & Granary resources.
 * - Tier 3 (`>=75%` survive): + All active buildings (unlocks Option T-B siege targeting).
 *
 * @param {object} params
 * @param {number} params.attackingSpies
 * @param {object} params.defenderState
 * @param {number} [params.nowMs=0]
 * @returns {object}
 */
export function resolveSpyMission({ attackingSpies = 0, defenderState = {}, nowMs = 0 } = {}) {
  const atk = Math.max(0, Math.floor(Number(attackingSpies) || 0));
  const homeDefSpies = Math.max(0, Math.floor(defenderState.units?.spy ?? 0));
  const supportEntries = Array.isArray(defenderState.stationedSupport)
    ? defenderState.stationedSupport
    : [];
  const supportDefSpies = supportEntries.reduce(
    (s, e) => s + Math.max(0, Math.floor(e.units?.spy ?? 0)),
    0,
  );
  const totalDefSpies = homeDefSpies + supportDefSpies;

  const atkPower = atk;
  const defPower = totalDefSpies * WAR_BALANCE.spyHomeDefenseMult;

  let attackerLost = 0;
  let defenderLost = 0;
  if (totalDefSpies > 0 && atk > 0) {
    if (atkPower > defPower) {
      const ratio = defPower / atkPower;
      attackerLost = Math.min(atk, Math.round(atk * Math.pow(ratio, 1.5)));
      defenderLost = totalDefSpies;
    } else if (defPower > atkPower) {
      const ratio = atkPower / defPower;
      attackerLost = atk;
      defenderLost = Math.min(totalDefSpies, Math.round(totalDefSpies * Math.pow(ratio, 1.5)));
    } else {
      attackerLost = atk;
      defenderLost = totalDefSpies;
    }
  }

  const survivingAtk = Math.max(0, atk - attackerLost);
  const survivalRatio = atk > 0 ? survivingAtk / atk : 0;

  let defRemToLose = defenderLost;
  const homeSpyLost = Math.min(homeDefSpies, defRemToLose);
  defRemToLose -= homeSpyLost;
  const supportLostById = {};
  for (const entry of supportEntries) {
    if (defRemToLose <= 0) break;
    const avail = Math.max(0, Math.floor(entry.units?.spy ?? 0));
    const take = Math.min(avail, defRemToLose);
    if (take > 0) {
      supportLostById[entry.id] = { spy: take };
      defRemToLose -= take;
    }
  }

  const intelTier =
    survivingAtk <= 0
      ? 0
      : survivalRatio >= WAR_BALANCE.spyIntelThresholds.buildings
        ? 3
        : survivalRatio >= WAR_BALANCE.spyIntelThresholds.resources
          ? 2
          : 1;

  const intel = {
    intelTier,
    survivalRatio: Math.round(survivalRatio * 1000) / 1000,
    scoutedAtMs: nowMs,
    troops: null,
    wall: null,
    loyalty: null,
    resources: null,
    buildings: null,
  };

  if (intelTier >= 1) {
    const troops = {};
    for (const [uId, q] of Object.entries(defenderState.units ?? {})) {
      const rem = uId === 'spy' ? Math.max(0, q - homeSpyLost) : Math.max(0, Math.floor(q));
      if (rem > 0) troops[uId] = rem;
    }
    for (const entry of supportEntries) {
      const spyLost = supportLostById[entry.id]?.spy ?? 0;
      for (const [uId, q] of Object.entries(entry.units ?? {})) {
        const rem = uId === 'spy' ? Math.max(0, q - spyLost) : Math.max(0, Math.floor(q));
        if (rem > 0) troops[uId] = (troops[uId] ?? 0) + rem;
      }
    }
    intel.troops = troops;
    intel.wall = defenderState.wall
      ? {
          tier: defenderState.wall.tier ?? 2,
          level: defenderState.wall.level ?? 0,
          condition: Math.round((defenderState.wall.condition ?? 100) * 10) / 10,
        }
      : { tier: 2, level: 0, condition: 100 };
    intel.loyalty = Math.round((defenderState.loyalty ?? WAR_BALANCE.loyaltyMax) * 10) / 10;
  }

  if (intelTier >= 2) {
    const resources = {};
    for (const [id, q] of Object.entries(defenderState.inventory ?? {})) {
      if (q > 0) resources[id] = Math.floor(q);
    }
    intel.resources = resources;
  }

  if (intelTier >= 3) {
    const blds = defenderState.buildings ?? [];
    intel.buildings = blds
      .filter((b) => !b.status || b.status === 'active')
      .map((b) => {
        const prot = getEffectiveTileProtection({
          buildings: blds,
          wall: defenderState.wall,
          isCapital: Boolean(defenderState.isCapital),
          x: b.x ?? 12,
          y: b.y ?? 12,
        });
        return {
          instanceId: b.instanceId,
          buildingId: b.buildingId,
          name: BUILDINGS[b.buildingId]?.name ?? b.buildingId,
          x: b.x ?? 12,
          y: b.y ?? 12,
          tier: b.tier ?? 1,
          level: b.level ?? 1,
          condition: Math.round((b.condition ?? 100) * 10) / 10,
          protectionPct: prot.defensePercent,
        };
      });
  }

  return {
    success: intelTier >= 1,
    survivalRatio: intel.survivalRatio,
    attackingSpies: atk,
    survivingSpies: survivingAtk,
    attackerLost,
    defenderLost,
    homeSpyLost,
    supportLostById,
    intelTier,
    intel,
  };
}

/**
 * Computes total live combat Attack/Defense, Siege powers, Carry Capacity, ETA, and rations
 * for a War Attack / Siege march.
 *
 * @param {object} params
 * @returns {{ allowed: boolean, reason: string | null, plan: object | null }}
 */
export function calculateWarAttackPlan({
  from,
  to,
  units = {},
  unitTiers = {},
  unitGear = {},
  unitMythicSteels = {},
  unlockedTechs = [],
  storedFood = 0,
  water = 0,
  nowMs = 0,
  efficiencyPenalty = 0,
  travelSpeedMult = 1,
} = {}) {
  let totalUnits = 0;
  let spyCount = 0;
  let combatAttack = 0;
  let ramSiegePower = 0;
  let buildingSiegePower = 0;
  let carryCapacity = 0;
  let slowestSpeed = Infinity;

  for (const [uId, rawQty] of Object.entries(units ?? {})) {
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    if (qty <= 0) continue;
    const def = UNITS[uId];
    if (!def) continue;
    totalUnits += qty;
    if (uId === 'spy') {
      spyCount += qty;
      slowestSpeed = Math.min(slowestSpeed, def.speedKmPerHour ?? 8);
      continue;
    }
    const stats = getUnitCombatStats(
      uId,
      unitTiers?.[uId] ?? def.tier ?? 1,
      unitMythicSteels?.[uId] ?? null,
      unitGear?.[uId] ?? null,
    );
    combatAttack += qty * stats.attack;
    ramSiegePower += qty * (def.siegeWallPower ?? 0);
    buildingSiegePower += qty * (def.siegeBuildingPower ?? 0);
    carryCapacity += qty * getUnitCarryCapacity(uId, unlockedTechs);
    slowestSpeed = Math.min(slowestSpeed, def.speedKmPerHour ?? 4);
  }

  if (totalUnits <= 0 || spyCount >= totalUnits) {
    return { allowed: false, reason: 'Assign at least 1 combat or siege unit.', plan: null };
  }

  const distTiles = Math.hypot((to?.x ?? 0) - (from?.x ?? 0), (to?.y ?? 0) - (from?.y ?? 0));
  const distanceKm = Math.max(CONTINENT_TILE_DISTANCE_KM, distTiles * CONTINENT_TILE_DISTANCE_KM);
  const effMult = Math.max(0.2, 1 - efficiencyPenalty) * Math.max(0.25, travelSpeedMult);
  const oneWayHours = distanceKm / (slowestSpeed * effMult);
  const oneWayMs = Math.max(1000, Math.round(oneWayHours * REAL_MS_PER_INGAME_HOUR));
  const roundTripDays = (oneWayHours * 2) / 24;
  const foodNeeded = Math.max(1, Math.ceil(totalUnits * roundTripDays));
  const waterNeeded = Math.max(1, Math.ceil(totalUnits * roundTripDays));
  const arrivesAtMs = nowMs + oneWayMs;
  const returnsAtMs = arrivesAtMs + oneWayMs;
  const hasRations = storedFood >= foodNeeded && water >= waterNeeded;

  return {
    allowed: hasRations,
    reason: hasRations ? null : 'Insufficient Food or Water Jars for march rations.',
    plan: {
      distanceKm: Math.round(distanceKm * 10) / 10,
      slowestSpeedKmH: slowestSpeed,
      oneWayMs,
      arrivesAtMs,
      returnsAtMs,
      foodNeeded,
      waterNeeded,
      combatAttack: Math.round(combatAttack),
      ramSiegePower: Math.round(ramSiegePower),
      buildingSiegePower: Math.round(buildingSiegePower),
      carryCapacity: Math.round(carryCapacity),
      totalUnits,
      spyCount,
    },
  };
}

/**
 * Resolves a full Option C1 3-Phase War Battle:
 * 1) Pre-battle Ram Wall Suppression
 * 2) Lanchester `ratio^1.5` Army Clash (Attacker vs Garrison + Support + Effective Wall %)
 * 3) Post-battle Wall/Building `condition` damage (0% floor, no tier/level drop),
 *    Option S1 split-storage looting, and Knight Loyalty reduction / conquest.
 *
 * @param {object} params
 * @returns {object} Complete combat outcome, patches, and structured battle report.
 */
export function resolveWarBattle({
  attackerUnits = {},
  attackerUnitTiers = {},
  attackerUnitGear = {},
  attackerUnitMythicSteels = {},
  attackerUnlockedTechs = [],
  targetBuildingInstanceId = null,
  useKnightConquest = true,
  defenderState = {},
  rng = () => 0.5,
  nowMs = 0,
} = {}) {
  const cleanAtk = {};
  const attackingSpies = Math.max(0, Math.floor(Number(attackerUnits?.spy) || 0));
  let atkPower = 0;
  let totalRamPower = 0;

  for (const [uId, rawQty] of Object.entries(attackerUnits ?? {})) {
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    if (qty <= 0 || !UNITS[uId]) continue;
    cleanAtk[uId] = qty;
    if (uId === 'spy') continue; // Spies resolve separately via recon duel, not melee clash.
    const stats = getUnitCombatStats(
      uId,
      attackerUnitTiers?.[uId] ?? UNITS[uId].tier ?? 1,
      attackerUnitMythicSteels?.[uId] ?? null,
      attackerUnitGear?.[uId] ?? null,
    );
    atkPower += qty * stats.attack;
    totalRamPower += qty * (UNITS[uId].siegeWallPower ?? 0);
  }

  // Defender base garrison + stationed Support armies (excluding Spies from melee clash).
  let rawDefPower = WAR_BALANCE.baseVillageDefense;
  const defHomeUnits = {};
  for (const [uId, rawQty] of Object.entries(defenderState.units ?? {})) {
    const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
    if (qty <= 0 || !UNITS[uId]) continue;
    defHomeUnits[uId] = qty;
    if (uId === 'spy') continue;
    const stats = getUnitCombatStats(
      uId,
      defenderState.unitTiers?.[uId] ?? UNITS[uId].tier ?? 1,
      defenderState.unitMythicSteels?.[uId] ?? null,
      defenderState.unitGear?.[uId] ?? null,
    );
    rawDefPower += qty * stats.defense;
  }

  const supportEntries = Array.isArray(defenderState.stationedSupport)
    ? defenderState.stationedSupport
    : [];
  const supportSent = {};
  for (const entry of supportEntries) {
    for (const [uId, rawQty] of Object.entries(entry.units ?? {})) {
      const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
      if (qty <= 0 || !UNITS[uId]) continue;
      supportSent[uId] = (supportSent[uId] ?? 0) + qty;
      if (uId === 'spy') continue;
      const stats = getUnitCombatStats(
        uId,
        entry.unitTiers?.[uId] ?? UNITS[uId].tier ?? 1,
        entry.unitMythicSteels?.[uId] ?? null,
        entry.unitGear?.[uId] ?? null,
      );
      rawDefPower += qty * stats.defense;
    }
  }

  // Phase 1: Pre-battle Ram Wall Suppression (up to 50% of active Wall defense bonus).
  const wall = defenderState.wall ?? null;
  const wallActive = Boolean(wall && (wall.level ?? 0) > 0 && (wall.condition ?? 100) > 0);
  const wallTier = wall?.tier ?? 2;
  const wallHp = WAR_BALANCE.wallBaseHpByTier[wallTier] ?? 500;
  const initialWallBonus = wallActive ? getWallBonuses(wall).defensePercent : 0;
  const suppressionRatio = wallActive
    ? Math.min(WAR_BALANCE.ramMaxWallSuppressionRatio, (totalRamPower * 10) / Math.max(1, wallHp))
    : 0;
  const effectiveWallBonus = Math.round(initialWallBonus * (1 - suppressionRatio) * 100) / 100;

  // Phase 2: Option C1 Army Clash (Lanchester ratio^1.5).
  const finalDefPower = rawDefPower * (1 + effectiveWallBonus / 100);
  const attackerWon = atkPower > finalDefPower;
  const ratio =
    Math.max(atkPower, finalDefPower) > 0
      ? Math.min(atkPower, finalDefPower) / Math.max(atkPower, finalDefPower)
      : 1;
  const winnerLossFrac = Math.pow(ratio, 1.5);

  const attackerLost = {};
  const attackerSurvivors = {};
  const defenderHomeLost = {};
  const defenderHomeSurvivors = { ...defHomeUnits };
  const supportLostById = {};

  for (const [uId, qty] of Object.entries(cleanAtk)) {
    if (uId === 'spy') continue;
    const lost = attackerWon ? Math.min(qty, Math.round(qty * winnerLossFrac)) : qty;
    if (lost > 0) attackerLost[uId] = lost;
    const rem = qty - lost;
    if (rem > 0) attackerSurvivors[uId] = rem;
  }

  for (const [uId, qty] of Object.entries(defHomeUnits)) {
    if (uId === 'spy') continue;
    const lost = attackerWon ? qty : Math.min(qty, Math.round(qty * winnerLossFrac));
    if (lost > 0) defenderHomeLost[uId] = lost;
    const rem = qty - lost;
    if (rem > 0) defenderHomeSurvivors[uId] = rem;
    else delete defenderHomeSurvivors[uId];
  }

  for (const entry of supportEntries) {
    const lostMap = {};
    for (const [uId, rawQty] of Object.entries(entry.units ?? {})) {
      const qty = Math.max(0, Math.floor(Number(rawQty) || 0));
      if (qty <= 0 || uId === 'spy') continue;
      const lost = attackerWon ? qty : Math.min(qty, Math.round(qty * winnerLossFrac));
      if (lost > 0) lostMap[uId] = lost;
    }
    if (Object.keys(lostMap).length > 0) supportLostById[entry.id] = lostMap;
  }

  // Surviving siege power for Phase 3.
  const survivingRamPower = (attackerSurvivors.ram ?? 0) * (UNITS.ram?.siegeWallPower ?? 25);
  const survivingCatPower =
    (attackerSurvivors.catapult ?? 0) * (UNITS.catapult?.siegeBuildingPower ?? 30) +
    (attackerSurvivors.trebuchet ?? 0) * (UNITS.trebuchet?.siegeBuildingPower ?? 75);

  // Phase 3A: Wall Condition Damage (never drops tier/level).
  const wallConditionBefore = wall ? Math.round((wall.condition ?? 100) * 10) / 10 : 100;
  let wallConditionAfter = wallConditionBefore;
  if (wallActive && survivingRamPower > 0) {
    const wallDmgPct = ((survivingRamPower * 12) / Math.max(1, wallHp)) * 100;
    wallConditionAfter = Math.max(
      0,
      Math.round((wallConditionBefore - wallDmgPct) * 10) / 10,
    );
  }

  // Phase 3B: Target Building Condition Damage (0% floor, never drops tier/level).
  const activeBuildings = (defenderState.buildings ?? []).filter(
    (b) => !b.status || b.status === 'active',
  );
  let targetBuilding = null;
  if (survivingCatPower > 0 && activeBuildings.length > 0) {
    if (targetBuildingInstanceId) {
      targetBuilding =
        activeBuildings.find((b) => b.instanceId === targetBuildingInstanceId) ?? null;
    }
    if (!targetBuilding) {
      const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * activeBuildings.length);
      targetBuilding = activeBuildings[idx];
    }
  }

  let buildingDamage = null;
  if (targetBuilding && survivingCatPower > 0) {
    const { structuralDefense, protectionPct } = getBuildingStructuralDefense({
      building: targetBuilding,
      buildings: defenderState.buildings ?? [],
      wall: wallActive ? { ...wall, condition: wallConditionAfter } : wall,
      isCapital: Boolean(defenderState.isCapital),
    });
    const dmgPct = ((survivingCatPower * 18) / Math.max(1, structuralDefense)) * 100;
    const before = Math.round((targetBuilding.condition ?? 100) * 10) / 10;
    const after = Math.max(0, Math.round((before - dmgPct) * 10) / 10);
    buildingDamage = {
      instanceId: targetBuilding.instanceId,
      buildingId: targetBuilding.buildingId,
      name: BUILDINGS[targetBuilding.buildingId]?.name ?? targetBuilding.buildingId,
      tier: targetBuilding.tier ?? 1,
      level: targetBuilding.level ?? 1,
      conditionBefore: before,
      conditionAfter: after,
      protectionPct,
    };
  }

  // Phase 3C: Option S1 Split-Storage Looting (surviving attackers haul up to carryCapacity).
  const lootStolen = {};
  const postLootInventory = { ...(defenderState.inventory ?? {}) };
  if (attackerWon) {
    let remainingCarry = 0;
    for (const [uId, qty] of Object.entries(attackerSurvivors)) {
      remainingCarry += qty * getUnitCarryCapacity(uId, attackerUnlockedTechs);
    }

    const takeFromPool = (pool) => {
      const entries = Object.entries(pool ?? {})
        .filter(([id, q]) => q > 0 && RESOURCES[id])
        .sort(([a], [b]) => a.localeCompare(b));
      for (const [resId, poolQty] of entries) {
        if (remainingCarry <= 0) break;
        const unitBulk = Math.max(1, RESOURCES[resId]?.sizeClass ?? 1);
        const avail = Math.min(poolQty, postLootInventory[resId] ?? 0);
        const fit = Math.min(avail, Math.floor(remainingCarry / unitBulk));
        if (fit > 0) {
          lootStolen[resId] = (lootStolen[resId] ?? 0) + fit;
          postLootInventory[resId] = Math.max(0, (postLootInventory[resId] ?? 0) - fit);
          if (postLootInventory[resId] <= 0) delete postLootInventory[resId];
          remainingCarry -= fit * unitBulk;
        }
      }
    };

    // Prioritize targeted Warehouse or Granary bucket first, then spill into remaining inventory.
    if (
      targetBuilding &&
      (targetBuilding.buildingId === 'warehouse' ||
        targetBuilding.buildingId === 'granary' ||
        targetBuilding.buildingId === 'main')
    ) {
      const share = calculateBuildingStorageShare({
        buildingInstanceId: targetBuilding.instanceId,
        inventory: postLootInventory,
        buildings: defenderState.buildings ?? [],
      });
      takeFromPool(share.items);
    }
    if (remainingCarry > 0) {
      takeFromPool(postLootInventory);
    }
  }

  // Phase 3D: Knight Loyalty Reduction & Conquest.
  const loyaltyBefore = Math.round((defenderState.loyalty ?? WAR_BALANCE.loyaltyMax) * 10) / 10;
  let loyaltyAfter = loyaltyBefore;
  let loyaltyDropped = 0;
  let conquered = false;
  let knightConsumed = false;

  if (attackerWon && useKnightConquest && (attackerSurvivors.knight ?? 0) >= 1) {
    const span = WAR_BALANCE.loyaltyDropMax - WAR_BALANCE.loyaltyDropMin + 1;
    loyaltyDropped =
      WAR_BALANCE.loyaltyDropMin +
      Math.floor(Math.max(0, Math.min(0.999999, rng())) * span);
    loyaltyAfter = Math.max(0, Math.round((loyaltyBefore - loyaltyDropped) * 10) / 10);
    if (loyaltyAfter <= 0) {
      conquered = true;
      knightConsumed = true;
      loyaltyAfter = WAR_BALANCE.capturedLoyaltyReset;
      attackerSurvivors.knight -= 1;
      if (attackerSurvivors.knight <= 0) delete attackerSurvivors.knight;
      attackerLost.knight = (attackerLost.knight ?? 0) + 1;
    }
  }

  // Phase 3E: Embedded Spy Recon (when Spies accompany a combat/siege attack).
  // Spies report exact post-battle REMAINING village state (survivors, looted resources, damaged wall/buildings, loyalty).
  let spyOutcome = null;
  if (attackingSpies > 0) {
    const postBattleBuildings = (defenderState.buildings ?? []).map((b) =>
      buildingDamage && b.instanceId === buildingDamage.instanceId
        ? { ...b, condition: buildingDamage.conditionAfter }
        : b,
    );
    const postBattleSupport = supportEntries
      .map((entry) => {
        const lostMap = supportLostById[entry.id];
        if (!lostMap) return entry;
        const nextSupUnits = { ...(entry.units ?? {}) };
        for (const [uId, lost] of Object.entries(lostMap)) {
          if (lost > 0) nextSupUnits[uId] = Math.max(0, (nextSupUnits[uId] ?? 0) - lost);
          if (nextSupUnits[uId] <= 0) delete nextSupUnits[uId];
        }
        return { ...entry, units: nextSupUnits };
      })
      .filter((entry) => Object.values(entry.units ?? {}).some((q) => q > 0));

    const spyRes = resolveSpyMission({
      attackingSpies,
      defenderState: {
        ...defenderState,
        units: defenderHomeSurvivors,
        stationedSupport: postBattleSupport,
        inventory: postLootInventory,
        buildings: postBattleBuildings,
        wall: wall ? { ...wall, condition: wallConditionAfter } : wall,
        loyalty: loyaltyAfter,
      },
      nowMs,
    });
    if (spyRes.attackerLost > 0) attackerLost.spy = spyRes.attackerLost;
    if (spyRes.survivingSpies > 0) attackerSurvivors.spy = spyRes.survivingSpies;
    else delete attackerSurvivors.spy;

    if (spyRes.homeSpyLost > 0) {
      defenderHomeLost.spy = spyRes.homeSpyLost;
      const remDefSpy = Math.max(0, (defenderHomeSurvivors.spy ?? 0) - spyRes.homeSpyLost);
      if (remDefSpy > 0) defenderHomeSurvivors.spy = remDefSpy;
      else delete defenderHomeSurvivors.spy;
    }
    for (const [entryId, lostMap] of Object.entries(spyRes.supportLostById ?? {})) {
      if ((lostMap.spy ?? 0) > 0) {
        supportLostById[entryId] = {
          ...(supportLostById[entryId] ?? {}),
          spy: (supportLostById[entryId]?.spy ?? 0) + lostMap.spy,
        };
      }
    }
    spyOutcome = {
      success: spyRes.success,
      intelTier: spyRes.intelTier,
      survivalRatio: spyRes.survivalRatio,
      attackingSpies: spyRes.attackingSpies,
      survivingSpies: spyRes.survivingSpies,
      attackerLost: spyRes.attackerLost,
      defenderLost: spyRes.defenderLost,
      intel: spyRes.intel,
    };
  }

  // Aggregate Tribal Wars unit totals (home garrison + stationed support) & post-battle building snapshot.
  const defenderHomeSent = { ...defHomeUnits };
  const supportLostTotal = {};
  for (const lostMap of Object.values(supportLostById)) {
    for (const [uId, q] of Object.entries(lostMap ?? {})) {
      if (q > 0) supportLostTotal[uId] = (supportLostTotal[uId] ?? 0) + q;
    }
  }
  const defenderSent = { ...defenderHomeSent };
  for (const [uId, q] of Object.entries(supportSent)) {
    if (q > 0) defenderSent[uId] = (defenderSent[uId] ?? 0) + q;
  }
  const defenderLost = { ...defenderHomeLost };
  for (const [uId, q] of Object.entries(supportLostTotal)) {
    if (q > 0) defenderLost[uId] = (defenderLost[uId] ?? 0) + q;
  }
  const defenderSurvivors = { ...defenderHomeSurvivors };
  for (const [uId, sentQty] of Object.entries(supportSent)) {
    const rem = Math.max(0, sentQty - (supportLostTotal[uId] ?? 0));
    if (rem > 0) defenderSurvivors[uId] = (defenderSurvivors[uId] ?? 0) + rem;
  }
  const attackerWipedOut = !attackerWon && Object.keys(attackerSurvivors).length === 0;
  const defenderBuildingsSnapshot = activeBuildings.map((b) => ({
    instanceId: b.instanceId,
    buildingId: b.buildingId,
    name: BUILDINGS[b.buildingId]?.name ?? b.buildingId,
    tier: b.tier ?? 1,
    level: b.level ?? 1,
    condition:
      buildingDamage && b.instanceId === buildingDamage.instanceId
        ? buildingDamage.conditionAfter
        : Math.round((b.condition ?? 100) * 10) / 10,
  }));

  return {
    attackerWon,
    attackerWipedOut,
    attackerPower: Math.round(atkPower),
    defenderPower: Math.round(finalDefPower),
    defenderBasePower: Math.round(rawDefPower),
    initialWallBonus,
    effectiveWallBonus,
    attackerSent: cleanAtk,
    attackerLost,
    attackerSurvivors,
    defenderHomeSent,
    defenderHomeLost,
    defenderHomeSurvivors,
    supportSent,
    supportLostTotal,
    supportLostById,
    defenderSent,
    defenderLost,
    defenderSurvivors,
    defenderBuildingsSnapshot,
    wallConditionBefore,
    wallConditionAfter,
    buildingDamage,
    lootStolen,
    loyaltyBefore,
    loyaltyAfter,
    loyaltyDropped,
    conquered,
    knightConsumed,
    spyOutcome,
  };
}

/**
 * Applies Tribal Wars fog-of-war visibility rules to an attacker's Battle Report:
 * - Total wipeout with no surviving Spies hides all defender units, wall, buildings, power, and loot.
 * - Victory without Spies shows defender units (and siege/loot results) but hides full building levels.
 * - Only a Tier 3 (`>=75%` survival) Spy outcome includes `defenderBuildingsSnapshot`.
 *
 * @param {object} report - Full battle report object from `resolveWarBattle`.
 * @returns {object} Fog-filtered attacker Battle Report.
 */
export function buildAttackerBattleReport(report) {
  if (!report) return report;
  const spySuccess = Boolean(report.spyOutcome?.success);
  const spyTier = report.spyOutcome?.intelTier ?? 0;

  if (report.attackerWipedOut && !spySuccess) {
    return {
      ...report,
      intelHidden: true,
      defenderPower: null,
      initialWallBonus: null,
      effectiveWallBonus: null,
      wallConditionBefore: null,
      wallConditionAfter: null,
      defenderHomeSent: null,
      defenderHomeLost: null,
      defenderHomeSurvivors: null,
      supportSent: null,
      supportLostTotal: null,
      defenderSent: null,
      defenderLost: null,
      defenderSurvivors: null,
      defenderBuildingsSnapshot: null,
      buildingDamage: null,
      lootStolen: {},
      loyaltyBefore: null,
      loyaltyAfter: null,
      loyaltyDropped: 0,
    };
  }

  return {
    ...report,
    intelHidden: false,
    defenderBuildingsSnapshot: spyTier >= 3 ? (report.defenderBuildingsSnapshot ?? null) : null,
  };
}
