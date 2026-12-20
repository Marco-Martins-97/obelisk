/**
 * Pure isomorphic Weapon / Shield / Armor gear-slot math for Obelisk combat units.
 *
 * Implements Option A + A2:
 * - Each combat unit declares independent `gearSlots` (`weapon`, `shield`, `armor`).
 * - Training cost = `baseTrainingCost` + active weapon cost + active shield cost + active armor cost.
 * - Combat stats = `Attack = baseAttack + weaponAttack`, `Defense = baseDefense + armorDefense + shieldDefense`.
 * - New recruits automatically equip the best unlocked gear; existing troops keep their equipped gear
 *   until upgraded via Barracks Refit (paying only the newly upgraded slot(s) × unit count).
 *
 * Environment-agnostic ES6+: zero Node/DOM APIs and zero Math.random().
 */

import { MYTHIC_STEEL_SPECS } from '../config/resources.js';
import { TECHNOLOGIES } from '../config/technologies.js';
import { UNITS } from '../config/units.js';

const GEAR_SLOT_KEYS = Object.freeze(['weapon', 'shield', 'armor']);

function addCostEntries(target, addition, multiplier = 1) {
  if (!addition || multiplier <= 0) return;
  for (const [resId, rawQty] of Object.entries(addition)) {
    const qty = Math.max(0, Number(rawQty) || 0) * multiplier;
    if (qty > 0) {
      target[resId] = (target[resId] ?? 0) + qty;
    }
  }
}

function normalizeEquippedGear(def, equippedGear) {
  if (!def?.gearSlots || !equippedGear || typeof equippedGear !== 'object') return null;
  const out = { weapon: null, shield: null, armor: null };
  for (const slot of GEAR_SLOT_KEYS) {
    const spec = def.gearSlots[slot];
    const id = equippedGear[slot];
    if (spec && id && spec.track.includes(id)) {
      out[slot] = id;
    }
  }
  return out;
}

/**
 * Resolves the highest unlocked technology ID for each independent gear slot of `unitId`.
 * Returns `null` for units without `gearSlots`.
 *
 * @param {string} unitId
 * @param {string[] | Set<string>} [unlockedTechs=[]]
 * @returns {{ weapon: string | null, shield: string | null, armor: string | null } | null}
 */
export function getBestUnlockedUnitGear(unitId, unlockedTechs = []) {
  const def = UNITS[unitId];
  if (!def?.gearSlots) return null;
  const unlocked = unlockedTechs instanceof Set ? unlockedTechs : new Set(unlockedTechs ?? []);
  const result = { weapon: null, shield: null, armor: null };

  for (const slot of GEAR_SLOT_KEYS) {
    const spec = def.gearSlots[slot];
    if (!spec) continue;
    for (let i = spec.track.length - 1; i >= 0; i -= 1) {
      const techId = spec.track[i];
      if (unlocked.has(techId)) {
        result[slot] = techId;
        break;
      }
    }
  }
  return result;
}

/**
 * Maps a legacy numeric unit tier (`2..5`) onto its equivalent `{ weapon, shield, armor }`
 * gear object using `def.equipmentByTier` for backwards compatibility with older saves and callers.
 *
 * @param {string} unitId
 * @param {number} [tier]
 * @returns {{ weapon: string | null, shield: string | null, armor: string | null } | null}
 */
export function deriveUnitGearFromTier(unitId, tier) {
  const def = UNITS[unitId];
  if (!def?.gearSlots) return null;
  const result = { weapon: null, shield: null, armor: null };
  if (!def.equipmentByTier) return result;

  const numTier = Number(tier ?? def.tier) || def.tier;
  const availTiers = Object.keys(def.equipmentByTier)
    .map(Number)
    .filter((t) => Number.isFinite(t) && t <= numTier)
    .sort((a, b) => b - a);
  const chosenTier =
    availTiers[0] ??
    Object.keys(def.equipmentByTier)
      .map(Number)
      .sort((a, b) => a - b)[0];
  const ids = def.equipmentByTier[chosenTier] ?? [];

  for (const slot of GEAR_SLOT_KEYS) {
    const spec = def.gearSlots[slot];
    if (!spec) continue;
    const match = ids.find((id) => spec.track.includes(id)) ?? null;
    result[slot] = match;
  }
  return result;
}

/**
 * Resolves the active gear load-out for a unit under Option A2:
 * - When `unitCount <= 0`, new recruits automatically use the best unlocked gear.
 * - When `unitCount > 0`, standing troops keep their `equippedGear` (or `legacyTier` equivalent)
 *   until upgraded through Barracks Refit.
 *
 * @param {object} params
 * @param {string} params.unitId
 * @param {string[] | Set<string>} [params.unlockedTechs=[]]
 * @param {{ weapon?: string | null, shield?: string | null, armor?: string | null } | null} [params.equippedGear=null]
 * @param {number} [params.unitCount=0]
 * @param {number | null} [params.legacyTier=null]
 * @returns {{ weapon: string | null, shield: string | null, armor: string | null } | null}
 */
export function resolveActiveUnitGear({
  unitId,
  unlockedTechs = [],
  equippedGear = null,
  unitCount = 0,
  legacyTier = null,
}) {
  const def = UNITS[unitId];
  if (!def?.gearSlots) return null;

  if ((Number(unitCount) || 0) <= 0) {
    return getBestUnlockedUnitGear(unitId, unlockedTechs);
  }
  const normalized = normalizeEquippedGear(def, equippedGear);
  if (normalized) return normalized;
  if (Number.isFinite(legacyTier)) {
    return deriveUnitGearFromTier(unitId, legacyTier);
  }
  return getBestUnlockedUnitGear(unitId, unlockedTechs);
}

/**
 * Computes the effective equipment tier (`1..5`) for a unit's `{ weapon, shield, armor }`
 * from track position (`[T2, T3, T4, T5]`) so legacy tech tier offsets (e.g. `bronze_spear`)
 * never falsely trigger Tier 4/5 badges or Mythic Steel unlocks.
 *
 * @param {string} unitId
 * @param {{ weapon?: string | null, shield?: string | null, armor?: string | null } | null} gear
 * @returns {number} Effective tier in `1..5`.
 */
export function getGearEffectiveTier(unitId, gear) {
  const def = UNITS[unitId];
  if (!def) return 1;
  if (!def.gearSlots || !gear) return def.tier ?? 1;

  let maxTier = 0;
  for (const slot of GEAR_SLOT_KEYS) {
    const spec = def.gearSlots[slot];
    const id = gear[slot];
    if (!spec || !id) continue;
    const idx = spec.track.indexOf(id);
    if (idx >= 0) {
      maxTier = Math.max(maxTier, Math.min(5, 2 + idx));
    }
  }
  if (maxTier > 0) return maxTier;
  return def.gearSlots.weapon?.fallback?.tier ?? def.tier ?? 1;
}

/**
 * Computes per-unit training material cost from `baseTrainingCost` + active weapon, shield, and armor.
 *
 * @param {string} unitId
 * @param {{ weapon?: string | null, shield?: string | null, armor?: string | null } | null} gear
 * @returns {Record<string, number>} Summed resource cost map.
 */
export function getUnitGearTrainingCost(unitId, gear) {
  const def = UNITS[unitId];
  if (!def) return {};
  if (!def.gearSlots) return { ...(def.trainingCost ?? {}) };

  const cost = {};
  addCostEntries(cost, def.baseTrainingCost, 1);

  for (const slot of GEAR_SLOT_KEYS) {
    const spec = def.gearSlots[slot];
    if (!spec) continue;
    const id = gear?.[slot] ?? null;
    if (id) {
      addCostEntries(cost, TECHNOLOGIES[id]?.unitCraftCost, 1);
    } else if (spec.fallback?.cost) {
      addCostEntries(cost, spec.fallback.cost, 1);
    }
  }
  return cost;
}

/**
 * Computes pure combat breakdown from independent gear slots:
 * `attack = baseAttack + weaponAttack`, `defense = baseDefense + armorDefense + shieldDefense`.
 * Applies Mythic Steel multipliers when `effectiveTier >= 5` and `mythicSteel` is specified.
 *
 * @param {string} unitId
 * @param {{ weapon?: string | null, shield?: string | null, armor?: string | null } | null} gear
 * @param {string | null} [mythicSteel=null]
 * @returns {{
 *   attack: number,
 *   defense: number,
 *   baseAttack: number,
 *   baseDefense: number,
 *   gearAttack: number,
 *   gearDefense: number,
 *   weaponAttack: number,
 *   armorDefense: number,
 *   shieldDefense: number,
 *   weaponId: string | null,
 *   shieldId: string | null,
 *   armorId: string | null,
 *   weaponName: string | null,
 *   shieldName: string | null,
 *   armorName: string | null,
 *   equipmentIds: string[],
 *   effectiveTier: number,
 * }}
 */
export function getUnitGearCombatBreakdown(unitId, gear, mythicSteel = null) {
  const def = UNITS[unitId];
  if (!def) {
    return {
      attack: 0,
      defense: 0,
      baseAttack: 0,
      baseDefense: 0,
      gearAttack: 0,
      gearDefense: 0,
      weaponAttack: 0,
      armorDefense: 0,
      shieldDefense: 0,
      weaponId: null,
      shieldId: null,
      armorId: null,
      weaponName: null,
      shieldName: null,
      armorName: null,
      equipmentIds: [],
      effectiveTier: 1,
    };
  }

  const baseAttack = def.baseAttack ?? def.attack ?? 0;
  const baseDefense = def.baseDefense ?? def.defense ?? 0;
  const normalized = normalizeEquippedGear(def, gear) ?? { weapon: null, shield: null, armor: null };

  const weaponSpec = def.gearSlots?.weapon ?? null;

  const weaponId = normalized.weapon;
  const shieldId = normalized.shield;
  const armorId = normalized.armor;

  const weaponAttack = weaponId
    ? (TECHNOLOGIES[weaponId]?.combatStats?.attackBonus ?? 0)
    : (weaponSpec?.fallback?.attackBonus ?? 0);
  const shieldDefense = shieldId ? (TECHNOLOGIES[shieldId]?.combatStats?.defenseBonus ?? 0) : 0;
  const armorDefense = armorId ? (TECHNOLOGIES[armorId]?.combatStats?.defenseBonus ?? 0) : 0;

  const weaponName = weaponId
    ? (TECHNOLOGIES[weaponId]?.name ?? weaponId)
    : (weaponSpec?.fallback?.name ?? null);
  const shieldName = shieldId ? (TECHNOLOGIES[shieldId]?.name ?? shieldId) : null;
  const armorName = armorId ? (TECHNOLOGIES[armorId]?.name ?? armorId) : null;

  const equipmentIds = [weaponId, shieldId, armorId].filter(Boolean);
  const effectiveTier = getGearEffectiveTier(unitId, normalized);

  const gearAttack = weaponAttack;
  const gearDefense = armorDefense + shieldDefense;

  let attack = baseAttack + gearAttack;
  let defense = baseDefense + gearDefense;

  const mythicSpec = effectiveTier >= 5 && mythicSteel ? MYTHIC_STEEL_SPECS[mythicSteel] : null;
  if (mythicSpec) {
    attack = Math.round(attack * mythicSpec.attackMult);
    defense = Math.round(defense * mythicSpec.defenseMult);
  }

  return {
    attack,
    defense,
    baseAttack,
    baseDefense,
    gearAttack,
    gearDefense,
    weaponAttack,
    armorDefense,
    shieldDefense,
    weaponId,
    shieldId,
    armorId,
    weaponName,
    shieldName,
    armorName,
    equipmentIds,
    effectiveTier,
  };
}

/**
 * Evaluates Barracks per-slot Refit for standing troops under Option A2.
 * Upgrades every slot whose best unlocked tech exceeds the currently equipped slot,
 * charging ONLY the material cost of those upgraded slot(s) × `currentCount`.
 *
 * @param {object} params
 * @returns {{
 *   allowed: boolean,
 *   hasUpgrade: boolean,
 *   upgradedSlots: Array<{ slot: string, fromId: string | null, toId: string, fromName: string, toName: string, unitCost: Record<string, number> }>,
 *   currentGear: { weapon: string | null, shield: string | null, armor: string | null } | null,
 *   targetGear: { weapon: string | null, shield: string | null, armor: string | null } | null,
 *   targetTier: number,
 *   targetLabel: string,
 *   unitCount: number,
 *   cost: Record<string, number>,
 *   missingTechs: string[],
 *   canAfford: boolean,
 *   reason: string | null,
 * }}
 */
export function getUnitGearRefitRule({
  unitId,
  currentCount = 0,
  equippedGear = null,
  currentUnitTier = null,
  unlockedTechs = [],
  inventory = {},
}) {
  const def = UNITS[unitId];
  const cleanCount = Math.max(0, Math.floor(currentCount));
  if (!def?.gearSlots) {
    return {
      allowed: false,
      hasUpgrade: false,
      upgradedSlots: [],
      currentGear: null,
      targetGear: null,
      targetTier: currentUnitTier ?? def?.tier ?? 1,
      targetLabel: 'Base',
      unitCount: 0,
      cost: {},
      missingTechs: [],
      canAfford: false,
      reason: 'Unit cannot be refitted.',
    };
  }

  const currentGear =
    normalizeEquippedGear(def, equippedGear) ??
    deriveUnitGearFromTier(unitId, currentUnitTier ?? def.tier);
  const bestGear = getBestUnlockedUnitGear(unitId, unlockedTechs);
  const targetGear = { ...currentGear };
  const upgradedSlots = [];
  const missingTechs = [];
  const cost = {};

  for (const slot of GEAR_SLOT_KEYS) {
    const spec = def.gearSlots[slot];
    if (!spec) continue;
    const curId = currentGear[slot];
    const bestId = bestGear[slot];
    const curIdx = curId ? spec.track.indexOf(curId) : -1;
    const bestIdx = bestId ? spec.track.indexOf(bestId) : -1;

    if (bestIdx > curIdx && bestId) {
      const fromName = curId
        ? (TECHNOLOGIES[curId]?.name ?? curId)
        : (spec.fallback?.name ?? 'None');
      const toName = TECHNOLOGIES[bestId]?.name ?? bestId;
      const unitCost = TECHNOLOGIES[bestId]?.unitCraftCost ?? {};
      upgradedSlots.push({
        slot,
        fromId: curId,
        toId: bestId,
        fromName,
        toName,
        unitCost,
      });
      targetGear[slot] = bestId;
      if (cleanCount > 0) {
        addCostEntries(cost, unitCost, cleanCount);
      }
    } else if (curIdx + 1 < spec.track.length) {
      missingTechs.push(spec.track[curIdx + 1]);
    }
  }

  const hasUpgrade = upgradedSlots.length > 0;
  const targetTier = getGearEffectiveTier(unitId, hasUpgrade ? targetGear : currentGear);
  const canAfford = Object.entries(cost).every(([id, q]) => (inventory[id] ?? 0) >= q);
  const targetLabel = hasUpgrade ? upgradedSlots.map((u) => u.toName).join(' + ') : 'Up to date';

  let reason = null;
  if (!hasUpgrade) {
    reason =
      missingTechs.length > 0
        ? `Requires: ${missingTechs.join(', ')}`
        : 'Already at max equipment Tier.';
  } else if (cleanCount === 0) {
    reason = 'No units to refit.';
  } else if (!canAfford) {
    reason = 'Insufficient resources for refit.';
  }

  return {
    allowed: hasUpgrade && cleanCount > 0 && canAfford,
    hasUpgrade,
    upgradedSlots,
    currentGear,
    targetGear,
    targetTier,
    targetLabel,
    unitCount: cleanCount,
    cost,
    missingTechs: hasUpgrade ? [] : missingTechs,
    canAfford,
    reason,
  };
}
