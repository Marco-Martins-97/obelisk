/**
 * Flexible slot-based crafting input resolution (Option R1).
 *
 * Allows a single canonical recipe (e.g., `smelt_copper_ingot`, `smelt_bronze_ingot`, `mill_flour`)
 * to accept any ordered combination of equivalent resources — including partial-stack mixing
 * within a slot (e.g., `2 copper_ore + 6 copper_nugget = 10 copper units`).
 *
 * Pure and strictly deterministic (zero `Math.random()`).
 */

/**
 * Standard low-heat fuel options for Tier <= 3 (Bronze and below) Kiln & Foundry recipes.
 * Global preference order: Coal -> Charcoal -> Wood Logs -> Sticks.
 */
export const LOW_HEAT_FUEL_OPTIONS = Object.freeze([
  Object.freeze({ id: 'coal', units: 8, producesWoodAsh: false }),
  Object.freeze({ id: 'charcoal', units: 4, producesWoodAsh: true }),
  Object.freeze({ id: 'wood_logs', units: 2, producesWoodAsh: true }),
  Object.freeze({ id: 'sticks', units: 1, producesWoodAsh: true }),
]);

/**
 * Cooking fuel options for Firepit recipes (low-heat; preserves Coal/Charcoal for metallurgy).
 * Preference order: Sticks -> Wood Logs -> Charcoal -> Coal.
 */
export const COOKING_FUEL_OPTIONS = Object.freeze([
  Object.freeze({ id: 'sticks', units: 1, producesWoodAsh: false }),
  Object.freeze({ id: 'wood_logs', units: 2, producesWoodAsh: false }),
  Object.freeze({ id: 'charcoal', units: 4, producesWoodAsh: false }),
  Object.freeze({ id: 'coal', units: 8, producesWoodAsh: false }),
]);

/**
 * High-heat fuel options strictly for Tier >= 4 (Iron, Glass, Steel, Mythic Steel).
 * Raw wood/sticks cannot reach crucible temperatures.
 */
export const HIGH_HEAT_FUEL_OPTIONS = Object.freeze([
  Object.freeze({ id: 'coal', units: 8, producesWoodAsh: false }),
  Object.freeze({ id: 'charcoal', units: 4, producesWoodAsh: true }),
]);

/** Charcoal burning fuel options (wood logs preferred over sticks). */
export const CHARCOAL_WOOD_OPTIONS = Object.freeze([
  Object.freeze({ id: 'wood_logs', units: 2, producesWoodAsh: false }),
  Object.freeze({ id: 'sticks', units: 1, producesWoodAsh: false }),
]);

/** Standard 4-grain flour/cooking slot options. */
export const GRAIN_OPTIONS = Object.freeze([
  Object.freeze({ id: 'grain', units: 1 }),
  Object.freeze({ id: 'rye', units: 1 }),
  Object.freeze({ id: 'rice', units: 1 }),
  Object.freeze({ id: 'millet', units: 1 }),
]);

/** Standard orchard fruit options for preserves & banquets. */
export const FRUIT_OPTIONS = Object.freeze([
  Object.freeze({ id: 'apples', units: 1 }),
  Object.freeze({ id: 'pears', units: 1 }),
  Object.freeze({ id: 'oranges', units: 1 }),
]);

/** Standard stew vegetable/root options. */
export const STEW_VEG_OPTIONS = Object.freeze([
  Object.freeze({ id: 'roots', units: 1 }),
  Object.freeze({ id: 'vegetables', units: 1 }),
]);

/** Standard oil preserve base options. */
export const OIL_PRESERVE_BASE_OPTIONS = Object.freeze([
  Object.freeze({ id: 'vegetables', units: 1 }),
  Object.freeze({ id: 'fish', units: 1 }),
]);

/** Tannin agent options for tanning leather (`tree_bark` preferred over `salt` and `wood_ash`). */
export const LEATHER_TANNIN_OPTIONS = Object.freeze([
  Object.freeze({ id: 'tree_bark', units: 1 }),
  Object.freeze({ id: 'salt', units: 2 }),
  Object.freeze({ id: 'wood_ash', units: 1 }),
]);

/** Fiber options for braiding rope (`flax` gives 1:1 rope, `straw` gives 4:1 rope). */
export const ROPE_FIBER_OPTIONS = Object.freeze([
  Object.freeze({ id: 'flax', units: 4 }),
  Object.freeze({ id: 'straw', units: 1 }),
]);

/** Textile options for weaving cloth (`1 wool = 10 cotton = 1 cloth`). */
export const TEXTILE_OPTIONS = Object.freeze([
  Object.freeze({ id: 'wool', units: 10 }),
  Object.freeze({ id: 'cotton', units: 1 }),
]);

/**
 * Helper to freeze a slot definition for `createRecipe`.
 *
 * @param {{ id: string, label: string, requiredUnits: number, allowMix?: boolean, options: ReadonlyArray<{ id: string, units: number, producesWoodAsh?: boolean }> }} slot
 * @returns {Readonly<object>}
 */
export function createInputSlot(slot) {
  return Object.freeze({
    id: slot.id,
    label: slot.label,
    requiredUnits: slot.requiredUnits,
    allowMix: slot.allowMix !== false,
    options: Object.freeze(slot.options.map((opt) => Object.freeze({ ...opt }))),
  });
}

/**
 * Returns the ordered options list for a slot after applying an optional player pin preference.
 *
 * @param {object} slot - Recipe input slot definition.
 * @param {string | null | undefined} preferredId - Optional pinned resourceId (or null/'auto').
 * @returns {Array<{ id: string, units: number, producesWoodAsh?: boolean }>}
 */
function getOrderedSlotOptions(slot, preferredId) {
  const opts = slot?.options ?? [];
  if (!preferredId || preferredId === 'auto') return [...opts];
  const pinned = opts.find((o) => o.id === preferredId);
  return pinned ? [pinned] : [...opts];
}

/**
 * Allocates `requiredUnits` from `remainingInv` for a single slot using greedy priority order.
 * Avoids over-spending a large-unit item when a smaller available option finishes the remainder cleanly.
 *
 * @param {object} params
 * @param {object} params.slot
 * @param {number} params.requiredUnits
 * @param {Record<string, number>} params.remainingInv - Mutable scratch copy of inventory.
 * @param {string | null | undefined} params.preferredId
 * @returns {{ ok: boolean, consumed: Record<string, number>, woodAshUnits: number }}
 */
function allocateSingleSlot({ slot, requiredUnits, remainingInv, preferredId }) {
  const options = getOrderedSlotOptions(slot, preferredId);
  const consumed = {};
  let needed = requiredUnits;
  let woodAshUnits = 0;

  if (options.length === 0 || needed <= 0) {
    return { ok: needed <= 0, consumed, woodAshUnits };
  }

  // Non-mixing slot: must satisfy full requirement from a single option.
  if (slot.allowMix === false) {
    for (const opt of options) {
      const countNeeded = Math.ceil(needed / opt.units);
      const avail = Math.floor(remainingInv[opt.id] ?? 0);
      if (avail >= countNeeded) {
        remainingInv[opt.id] = avail - countNeeded;
        consumed[opt.id] = countNeeded;
        if (opt.producesWoodAsh) woodAshUnits = 1;
        return { ok: true, consumed, woodAshUnits };
      }
    }
    return { ok: false, consumed: {}, woodAshUnits: 0 };
  }

  // Mixable slot: first take exact-or-less units in priority order.
  for (const opt of options) {
    if (needed <= 0) break;
    const avail = Math.floor(remainingInv[opt.id] ?? 0);
    if (avail <= 0) continue;
    const maxUseful = Math.floor(needed / opt.units);
    if (maxUseful <= 0) continue;
    const take = Math.min(avail, maxUseful);
    remainingInv[opt.id] = avail - take;
    consumed[opt.id] = (consumed[opt.id] ?? 0) + take;
    needed -= take * opt.units;
    if (opt.producesWoodAsh) woodAshUnits += take * opt.units;
  }

  // If a tiny remainder is still left (e.g., need 2 more heat units and only 1 coal [8] remains),
  // satisfy it with 1 unit of the smallest-waste available option (tie-break by priority order).
  if (needed > 0) {
    const fallbackCandidates = options
      .filter((opt) => Math.floor(remainingInv[opt.id] ?? 0) >= 1)
      .map((opt, idx) => ({ opt, idx, waste: opt.units - needed }))
      .filter((c) => c.waste >= 0)
      .sort((a, b) => a.waste - b.waste || a.idx - b.idx);

    if (fallbackCandidates.length > 0) {
      const chosen = fallbackCandidates[0].opt;
      remainingInv[chosen.id] = Math.floor(remainingInv[chosen.id] ?? 0) - 1;
      consumed[chosen.id] = (consumed[chosen.id] ?? 0) + 1;
      if (chosen.producesWoodAsh) woodAshUnits += needed;
      needed = 0;
    } else {
      // Otherwise greedily draw smaller items even if multiple are needed.
      for (const opt of [...options].reverse()) {
        if (needed <= 0) break;
        const avail = Math.floor(remainingInv[opt.id] ?? 0);
        if (avail <= 0) continue;
        const take = Math.min(avail, Math.ceil(needed / opt.units));
        remainingInv[opt.id] = avail - take;
        consumed[opt.id] = (consumed[opt.id] ?? 0) + take;
        const covered = Math.min(needed, take * opt.units);
        if (opt.producesWoodAsh) woodAshUnits += covered;
        needed -= covered;
      }
    }
  }

  return { ok: needed <= 0, consumed, woodAshUnits };
}

/**
 * Attempts to allocate `batchQty` batches of `recipe` from a copy of `inventory` and `water`.
 *
 * @param {object} params
 * @param {object} params.recipe
 * @param {Record<string, number>} params.inventory
 * @param {number} params.water
 * @param {number} params.batchQty
 * @param {Record<string, string | null | undefined>} params.slotPreferences
 * @returns {{
 *   ok: boolean,
 *   inputs: Record<string, number>,
 *   outputs: Record<string, number>,
 *   waterCost: number,
 *   slotAllocations: Record<string, Record<string, number>>,
 *   usedWoodFuel: boolean,
 * }}
 */
function tryAllocateBatches({ recipe, inventory, water, batchQty, slotPreferences }) {
  const qty = Math.max(0, Math.floor(Number(batchQty) || 0));
  const unitWater = recipe?.waterCostBowls ?? 0;
  const waterCost = unitWater * qty;
  if (qty <= 0) {
    return {
      ok: true,
      inputs: {},
      outputs: {},
      waterCost: 0,
      slotAllocations: {},
      usedWoodFuel: false,
    };
  }
  if (water < waterCost) {
    return {
      ok: false,
      inputs: {},
      outputs: {},
      waterCost,
      slotAllocations: {},
      usedWoodFuel: false,
    };
  }

  const remainingInv = {};
  for (const [id, amount] of Object.entries(inventory ?? {})) {
    if (amount > 0) remainingInv[id] = Math.floor(amount);
  }

  const totalInputs = {};
  const slotAllocations = {};

  // 1. Deduct fixed inputs first so slots never steal items reserved by fixed requirements.
  for (const [id, perBatch] of Object.entries(recipe.inputs ?? {})) {
    const needed = perBatch * qty;
    if (needed <= 0) continue;
    const avail = remainingInv[id] ?? 0;
    if (avail < needed) {
      return {
        ok: false,
        inputs: {},
        outputs: {},
        waterCost,
        slotAllocations: {},
        usedWoodFuel: false,
      };
    }
    remainingInv[id] = avail - needed;
    totalInputs[id] = (totalInputs[id] ?? 0) + needed;
  }

  const slots = Array.isArray(recipe.inputSlots) ? recipe.inputSlots : [];
  let woodAshBonus = 0;
  let usedWoodFuel = false;

  // 2. Allocate flexible slots.
  //    For exact per-batch wood-ash tracking on fuel slots with woodAshOnWoodFuel, allocate per batch
  //    for moderate quantities (<= 200); otherwise aggregate linearly (exact & O(1)).
  const aggregateDirectly = qty > 200 || !recipe.woodAshOnWoodFuel;

  if (aggregateDirectly) {
    for (const slot of slots) {
      const alloc = allocateSingleSlot({
        slot,
        requiredUnits: slot.requiredUnits * qty,
        remainingInv,
        preferredId: slotPreferences?.[slot.id],
      });
      if (!alloc.ok) {
        return {
          ok: false,
          inputs: {},
          outputs: {},
          waterCost,
          slotAllocations: {},
          usedWoodFuel: false,
        };
      }
      slotAllocations[slot.id] = alloc.consumed;
      for (const [id, count] of Object.entries(alloc.consumed)) {
        totalInputs[id] = (totalInputs[id] ?? 0) + count;
      }
      if (recipe.woodAshOnWoodFuel && slot.id === 'fuel' && alloc.woodAshUnits > 0) {
        usedWoodFuel = true;
        woodAshBonus += Math.floor(alloc.woodAshUnits / slot.requiredUnits);
      }
    }
  } else {
    for (const slot of slots) {
      slotAllocations[slot.id] = {};
    }
    for (let b = 0; b < qty; b += 1) {
      for (const slot of slots) {
        const alloc = allocateSingleSlot({
          slot,
          requiredUnits: slot.requiredUnits,
          remainingInv,
          preferredId: slotPreferences?.[slot.id],
        });
        if (!alloc.ok) {
          return {
            ok: false,
            inputs: {},
            outputs: {},
            waterCost,
            slotAllocations: {},
            usedWoodFuel: false,
          };
        }
        for (const [id, count] of Object.entries(alloc.consumed)) {
          slotAllocations[slot.id][id] = (slotAllocations[slot.id][id] ?? 0) + count;
          totalInputs[id] = (totalInputs[id] ?? 0) + count;
        }
        if (recipe.woodAshOnWoodFuel && slot.id === 'fuel' && alloc.woodAshUnits > 0) {
          usedWoodFuel = true;
          woodAshBonus += 1;
        }
      }
    }
  }

  const outputs = {};
  for (const [id, perBatch] of Object.entries(recipe.outputs ?? {})) {
    if (perBatch > 0) outputs[id] = perBatch * qty;
  }
  if (woodAshBonus > 0) {
    outputs.wood_ash = (outputs.wood_ash ?? 0) + woodAshBonus;
  }

  return {
    ok: true,
    inputs: totalInputs,
    outputs,
    waterCost,
    slotAllocations,
    usedWoodFuel,
  };
}

/**
 * Returns default display inputs & outputs for a recipe when the player cannot currently afford it,
 * using the highest-priority (or pinned) option for each flexible slot.
 *
 * @param {object} recipe
 * @param {number} [quantity=1]
 * @param {Record<string, string | null | undefined>} [slotPreferences={}]
 * @returns {{ inputs: Record<string, number>, outputs: Record<string, number>, waterCost: number, usedWoodFuel: boolean }}
 */
export function getDefaultSlotDisplayInputs(recipe, quantity = 1, slotPreferences = {}) {
  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  const inputs = {};
  for (const [id, q] of Object.entries(recipe?.inputs ?? {})) {
    if (q > 0) inputs[id] = q * qty;
  }
  let usedWoodFuel = false;
  for (const slot of recipe?.inputSlots ?? []) {
    const options = getOrderedSlotOptions(slot, slotPreferences?.[slot.id]);
    const preferred = options[0];
    if (!preferred) continue;
    const count = Math.ceil((slot.requiredUnits * qty) / preferred.units);
    inputs[preferred.id] = (inputs[preferred.id] ?? 0) + count;
    if (recipe.woodAshOnWoodFuel && slot.id === 'fuel' && preferred.producesWoodAsh) {
      usedWoodFuel = true;
    }
  }
  const outputs = {};
  for (const [id, q] of Object.entries(recipe?.outputs ?? {})) {
    if (q > 0) outputs[id] = q * qty;
  }
  if (usedWoodFuel) {
    outputs.wood_ash = (outputs.wood_ash ?? 0) + qty;
  }
  return {
    inputs,
    outputs,
    waterCost: (recipe?.waterCostBowls ?? 0) * qty,
    usedWoodFuel,
  };
}

/**
 * Computes a tight upper bound on craftable batches in O(slots + inputs) time.
 *
 * @param {object} recipe
 * @param {Record<string, number>} inventory
 * @param {number} water
 * @param {Record<string, string | null | undefined>} slotPreferences
 * @returns {number}
 */
function computeMaxUpperBound(recipe, inventory, water, slotPreferences) {
  let upper = 999999;
  const unitWater = recipe?.waterCostBowls ?? 0;
  if (unitWater > 0) {
    upper = Math.min(upper, Math.floor(Math.max(0, water) / unitWater));
  }
  for (const [id, perBatch] of Object.entries(recipe?.inputs ?? {})) {
    if (perBatch > 0) {
      upper = Math.min(upper, Math.floor(Math.max(0, inventory[id] ?? 0) / perBatch));
    }
  }
  for (const slot of recipe?.inputSlots ?? []) {
    const options = getOrderedSlotOptions(slot, slotPreferences?.[slot.id]);
    let totalUnits = 0;
    for (const opt of options) {
      totalUnits += Math.max(0, Math.floor(inventory[opt.id] ?? 0)) * opt.units;
    }
    upper = Math.min(upper, Math.floor(totalUnits / slot.requiredUnits));
  }
  return Math.max(0, upper);
}

/**
 * Resolves flexible slot-based crafting inputs, outputs, and exact `maxCraftable` count
 * for any recipe (backward-compatible with legacy static `inputs`-only recipes).
 *
 * @param {object} params
 * @param {object} params.recipe - Recipe template from `RECIPES`.
 * @param {Record<string, number>} [params.inventory={}] - Available village inventory.
 * @param {number} [params.water=0] - Available water jars.
 * @param {number} [params.quantity=1] - Requested batch count.
 * @param {Record<string, string | null | undefined>} [params.slotPreferences={}] - Optional per-slot pinned resourceId.
 * @returns {{
 *   canCraft: boolean,
 *   maxCraftable: number,
 *   inputs: Record<string, number>,
 *   outputs: Record<string, number>,
 *   waterCost: number,
 *   slotAllocations: Record<string, Record<string, number>>,
 *   usedWoodFuel: boolean,
 * }}
 */
export function resolveRecipeInputs({
  recipe,
  inventory = {},
  water = 0,
  quantity = 1,
  slotPreferences = {},
} = {}) {
  if (!recipe) {
    return {
      canCraft: false,
      maxCraftable: 0,
      inputs: {},
      outputs: {},
      waterCost: 0,
      slotAllocations: {},
      usedWoodFuel: false,
    };
  }

  const reqQty = Math.max(1, Math.floor(Number(quantity) || 1));

  // Binary search exact maxCraftable within tight upper bound (cap at 9999 for UI responsiveness).
  const upper = Math.min(9999, computeMaxUpperBound(recipe, inventory, water, slotPreferences));
  let lo = 0;
  let hi = upper;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const probe = tryAllocateBatches({
      recipe,
      inventory,
      water,
      batchQty: mid,
      slotPreferences,
    });
    if (probe.ok) lo = mid;
    else hi = mid - 1;
  }
  const maxCraftable = lo;

  const alloc = tryAllocateBatches({
    recipe,
    inventory,
    water,
    batchQty: reqQty,
    slotPreferences,
  });

  if (alloc.ok) {
    return {
      canCraft: true,
      maxCraftable,
      inputs: alloc.inputs,
      outputs: alloc.outputs,
      waterCost: alloc.waterCost,
      slotAllocations: alloc.slotAllocations,
      usedWoodFuel: alloc.usedWoodFuel,
    };
  }

  const fallback = getDefaultSlotDisplayInputs(recipe, reqQty, slotPreferences);
  return {
    canCraft: false,
    maxCraftable,
    inputs: fallback.inputs,
    outputs: fallback.outputs,
    waterCost: fallback.waterCost,
    slotAllocations: {},
    usedWoodFuel: fallback.usedWoodFuel,
  };
}
