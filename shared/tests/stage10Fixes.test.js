import { describe, expect, it } from 'vitest';
import {
  BUILDINGS,
  RECIPES,
  addItemsToSplitStorage,
  advanceDailyRats,
  advanceMillAutoCrafting,
  allocateFoodAcrossStorage,
  applyDailySpoilage,
  calculateBuildingStorageShare,
  calculateSplitStorageUsage,
  calculateStorageCapacity,
  consumeStoredFoodFEFO,
  isFoodResource,
  resolveRecipeInputs,
} from '../index.js';

describe('Stage 10 Fix 1: Option R1 slot-based flexible crafting recipes', () => {
  it('auto-selects global fuel priority (Coal -> Charcoal -> Wood Logs -> Sticks) and tracks wood_ash byproduct', () => {
    const withCoal = resolveRecipeInputs({
      recipe: RECIPES.smelt_copper_ingot,
      inventory: { copper_ore: 5, coal: 2, charcoal: 5, wood_logs: 10, sticks: 20 },
      quantity: 1,
    });
    expect(withCoal.canCraft).toBe(true);
    expect(withCoal.inputs).toEqual({ copper_ore: 5, coal: 1 });
    expect(withCoal.outputs).toEqual({ copper_ingot: 1 });
    expect(withCoal.usedWoodFuel).toBe(false);

    const withCharcoal = resolveRecipeInputs({
      recipe: RECIPES.smelt_copper_ingot,
      inventory: { copper_ore: 5, charcoal: 5, wood_logs: 10 },
      quantity: 1,
    });
    expect(withCharcoal.canCraft).toBe(true);
    expect(withCharcoal.inputs).toEqual({ copper_ore: 5, charcoal: 2 });
    expect(withCharcoal.outputs).toEqual({ copper_ingot: 1, wood_ash: 1 });
    expect(withCharcoal.usedWoodFuel).toBe(true);

    const withWood = resolveRecipeInputs({
      recipe: RECIPES.smelt_copper_ingot,
      inventory: { copper_ore: 5, wood_logs: 4 },
      quantity: 1,
    });
    expect(withWood.canCraft).toBe(true);
    expect(withWood.inputs).toEqual({ copper_ore: 5, wood_logs: 4 });
    expect(withWood.outputs).toEqual({ copper_ingot: 1, wood_ash: 1 });
  });

  it('mixes partial stacks seamlessly within metal & fuel slots (e.g. 2 copper_ore + 6 copper_nugget)', () => {
    const copper = resolveRecipeInputs({
      recipe: RECIPES.smelt_copper_ingot,
      inventory: { copper_ore: 2, copper_nugget: 6, charcoal: 1, wood_logs: 2 },
      quantity: 1,
    });
    expect(copper.canCraft).toBe(true);
    expect(copper.inputs).toEqual({
      copper_ore: 2,
      copper_nugget: 6,
      charcoal: 1,
      wood_logs: 2,
    });
    expect(copper.outputs).toEqual({ copper_ingot: 1, wood_ash: 1 });

    // Bronze alloys mixed copper_ore + copper_nugget + tin_ore + tin_nugget + flux + fuel.
    const bronze = resolveRecipeInputs({
      recipe: RECIPES.smelt_bronze_ingot,
      inventory: {
        copper_ore: 2,
        copper_nugget: 4,
        tin_ore: 1,
        tin_nugget: 2,
        flux: 2,
        sticks: 8,
      },
      quantity: 1,
    });
    expect(bronze.canCraft).toBe(true);
    expect(bronze.inputs).toEqual({
      flux: 2,
      copper_ore: 2,
      copper_nugget: 4,
      tin_ore: 1,
      tin_nugget: 2,
      sticks: 8,
    });
    expect(bronze.outputs).toEqual({ bronze_ingot: 1, wood_ash: 1 });
  });

  it('restricts raw wood/sticks fuel strictly to Tier <= Bronze (high-heat recipes reject wood)', () => {
    const ironWithWoodOnly = resolveRecipeInputs({
      recipe: RECIPES.smelt_iron_ore,
      inventory: { iron_ore: 10, flux: 4, wood_logs: 50, sticks: 100 },
      quantity: 1,
    });
    expect(ironWithWoodOnly.canCraft).toBe(false);
    expect(ironWithWoodOnly.maxCraftable).toBe(0);

    const glassWithWoodOnly = resolveRecipeInputs({
      recipe: RECIPES.smelt_glass_coal,
      inventory: { sand: 6, wood_ash: 4, flux: 4, wood_logs: 50, sticks: 100 },
      quantity: 1,
    });
    expect(glassWithWoodOnly.canCraft).toBe(false);

    const steelWithCoal = resolveRecipeInputs({
      recipe: RECIPES.smelt_steel_ingot_coal,
      inventory: { iron_ingot: 2, flux: 3, coal: 2 },
      quantity: 1,
    });
    expect(steelWithCoal.canCraft).toBe(true);
    expect(steelWithCoal.inputs).toEqual({ iron_ingot: 2, flux: 3, coal: 2 });
    expect(steelWithCoal.outputs).toEqual({ steel_ingot: 1 });
  });

  it('supports player slotPreferences pin override and computes exact mixed maxCraftable', () => {
    const pinned = resolveRecipeInputs({
      recipe: RECIPES.mill_flour,
      inventory: { grain: 4, rye: 6 },
      quantity: 1,
      slotPreferences: { grain: 'rye' },
    });
    expect(pinned.canCraft).toBe(true);
    expect(pinned.inputs).toEqual({ rye: 2 });
    expect(pinned.maxCraftable).toBe(3);

    // Without pin, all 4 grains combine seamlessly (4 + 6 = 10 -> 5 batches).
    const auto = resolveRecipeInputs({
      recipe: RECIPES.mill_flour,
      inventory: { grain: 4, rye: 6 },
      quantity: 5,
    });
    expect(auto.canCraft).toBe(true);
    expect(auto.maxCraftable).toBe(5);
    expect(auto.inputs).toEqual({ grain: 4, rye: 6 });

    // Fixed input sharing a resource with a flexible slot never double-counts.
    const glassSharedAsh = resolveRecipeInputs({
      recipe: RECIPES.smelt_glass_coal,
      inventory: { sand: 6, wood_ash: 4, flux: 4, coal: 2 },
      quantity: 2,
    });
    expect(glassSharedAsh.canCraft).toBe(true);
    expect(glassSharedAsh.maxCraftable).toBe(2);
  });

  it('Windmill auto-crafting seamlessly switches grains using flexible mill_flour slot', () => {
    const res = advanceMillAutoCrafting({
      buildings: [
        { instanceId: 'main-1', buildingId: 'main', tier: 4, level: 1, x: 12, y: 12, status: 'active' },
        { instanceId: 'wh-1', buildingId: 'warehouse', tier: 4, level: 1, x: 11, y: 12, status: 'active' },
        {
          instanceId: 'wm-1',
          buildingId: 'windmill',
          tier: 4,
          level: 1,
          x: 13,
          y: 12,
          status: 'active',
          condition: 100,
          autoRecipes: ['mill_flour'],
        },
      ],
      territory: { size: 25, tiles: new Array(625).fill({ elevation: 0.7 }) },
      inventory: { rye: 2, rice: 2, millet: 2 },
      deltaVirtualMs: 2 * 3600 * 1000,
      unlockedTechs: ['copper_age', 'iron_age'],
    });
    expect(res.inventory.flour).toBeGreaterThanOrEqual(6);
    expect(res.inventory.rye).toBeUndefined();
    expect(res.inventory.rice).toBeUndefined();
  });
});

describe('Stage 10 Fix 3: Option S1 split storage, multi-tier Granary spoilage & Warehouse-first FEFO', () => {
  it('classifies food strictly by category === food (excluding salt and water barrels)', () => {
    expect(isFoodResource('berries')).toBe(true);
    expect(isFoodResource('meat')).toBe(true);
    expect(isFoodResource('flour')).toBe(true);
    expect(isFoodResource('royal_banquet')).toBe(true);
    expect(isFoodResource('salt')).toBe(false);
    expect(isFoodResource('water_barrel')).toBe(false);
    expect(isFoodResource('wood_logs')).toBe(false);
    expect(isFoodResource('copper_ore')).toBe(false);
  });

  it('blocks non-food from entering Granary capacity while allowing food to overflow into Warehouse', () => {
    const buildings = [
      { instanceId: 'main-1', buildingId: 'main', tier: 2, level: 1, status: 'active' },
      { instanceId: 'wh-1', buildingId: 'warehouse', tier: 2, level: 1, status: 'active' },
      { instanceId: 'gr-1', buildingId: 'granary', tier: 2, level: 1, status: 'active' },
    ];
    const cap = calculateStorageCapacity(buildings);
    expect(cap.generalCapacity).toBeGreaterThan(0);
    expect(cap.preservedFoodCapacity).toBe(600);

    // Fill Warehouse exactly to generalCapacity with salt (sizeClass = 1, non-food).
    const fullWh = { salt: cap.generalCapacity };
    const nonFoodAttempt = addItemsToSplitStorage(fullWh, { small_stones: 5 }, buildings);
    expect(nonFoodAttempt.dropped).toBe(true);
    expect(nonFoodAttempt.added.small_stones).toBeUndefined();

    // Food still fits inside empty Granary! (berries sizeClass = 2 -> 100 berries = 200 bulk)
    const foodAttempt = addItemsToSplitStorage(fullWh, { berries: 100 }, buildings);
    expect(foodAttempt.dropped).toBe(false);
    expect(foodAttempt.added.berries).toBe(100);
    expect(foodAttempt.storageUsage.granaryUsed).toBe(200);
    expect(foodAttempt.storageUsage.warehouseUsed).toBe(cap.generalCapacity);
    expect(foodAttempt.storageUsage.foodOverflowInWarehouse).toBe(0);

    // Extra food overflows into Warehouse when Warehouse has space (350 berries = 700 bulk -> 600 gr + 100 wh).
    const partialWh = { salt: 10 };
    const overflowAttempt = addItemsToSplitStorage(partialWh, { berries: 350 }, buildings);
    expect(overflowAttempt.dropped).toBe(false);
    expect(overflowAttempt.storageUsage.granaryUsed).toBe(600);
    expect(overflowAttempt.storageUsage.foodOverflowInWarehouse).toBe(100);
    expect(overflowAttempt.storageUsage.warehouseUsed).toBe(110);
  });

  it('applies exact per-tier spoilageMultiplier independently across 2 different-tier Granaries and 1.0x overflow', () => {
    // T5 Granary (cap 80000, mult 0.25) & T2 Granary (cap 600, mult 0.55)
    expect(BUILDINGS.granary.tiers[2].spoilageMultiplier).toBe(0.55);
    expect(BUILDINGS.granary.tiers[5].spoilageMultiplier).toBe(0.25);

    const buildings = [
      { instanceId: 'main-1', buildingId: 'main', tier: 5, level: 1, status: 'active' },
      { instanceId: 'wh-1', buildingId: 'warehouse', tier: 5, level: 1, status: 'active' },
      { instanceId: 'gr-t2', buildingId: 'granary', tier: 2, level: 1, status: 'active' },
      { instanceId: 'gr-t5', buildingId: 'granary', tier: 5, level: 1, status: 'active' },
    ];
    // Total Granary capacity = 80,600 bulk. berries sizeClass = 2 -> 40,000 fit in T5, 300 in T2, 200 in WH!
    // - 40,000 in T5 (0.25x) -> 40000 * 0.22 * 0.25 = 2200
    // -    300 in T2 (0.55x) ->   300 * 0.22 * 0.55 =   36.3
    // -    200 in WH (1.00x) ->   200 * 0.22 * 1.00 =   44
    // Total expected loss = 2280.3 -> 2280 spoiled + 0.3 carry.
    const alloc = allocateFoodAcrossStorage({ berries: 40500 }, buildings);
    expect(alloc.granaryAllocations.berries).toHaveLength(2);
    expect(alloc.granaryAllocations.berries[0]).toMatchObject({
      instanceId: 'gr-t5',
      count: 40000,
      spoilageMultiplier: 0.25,
    });
    expect(alloc.granaryAllocations.berries[1]).toMatchObject({
      instanceId: 'gr-t2',
      count: 300,
      spoilageMultiplier: 0.55,
    });
    expect(alloc.warehouseFood.berries).toBe(200);

    const spoil = applyDailySpoilage({
      inventory: { berries: 40500 },
      elapsedDays: 1,
      buildings,
    });
    expect(spoil.spoiled.berries).toBe(2280);
    expect(spoil.spoilageCarry.berries).toBeCloseTo(0.3, 3);
  });

  it('consumes Warehouse overflow food FIRST in FEFO before touching lower-tier and higher-tier Granaries', () => {
    const buildings = [
      { instanceId: 'main-1', buildingId: 'main', tier: 5, level: 1, status: 'active' },
      { instanceId: 'wh-1', buildingId: 'warehouse', tier: 5, level: 1, status: 'active' },
      { instanceId: 'gr-t2', buildingId: 'granary', tier: 2, level: 1, status: 'active' },
      { instanceId: 'gr-t5', buildingId: 'granary', tier: 5, level: 1, status: 'active' },
    ];
    // Total Granary = 80,600 bulk. All 3 foods have sizeClass = 2:
    // Put 40,000 berries (80,000 bulk -> fills T5) + 300 apples (600 bulk -> fills T2)
    // + 50 bread (0.03 spoil, foodValue=4 -> overflows into Warehouse!).
    // Warehouse-first FEFO MUST eat bread from Warehouse FIRST even though berries spoil faster!
    const feed = consumeStoredFoodFEFO({
      inventory: { berries: 40000, apples: 300, bread: 50 },
      foodNeeded: 20,
      buildings,
    });
    expect(feed.consumed).toEqual({ bread: 5 });
    expect(feed.inventory.berries).toBe(40000);
    expect(feed.inventory.apples).toBe(300);
    expect(feed.inventory.bread).toBe(45);

    // Rats also eat Warehouse overflow food first!
    const ratCheck = advanceDailyRats({
      rats: 100,
      buildings: buildings.map((b) => ({ ...b, condition: 60 })),
      inventory: { berries: 40000, apples: 300, bread: 50 },
    });
    expect(ratCheck.inventory.bread).toBeLessThan(50);
    expect(ratCheck.inventory.berries).toBe(40000);
  });

  it('computes Option S1 capacity-weighted lootable shares per Warehouse and Granary', () => {
    const buildings = [
      { instanceId: 'main-1', buildingId: 'main', tier: 2, level: 1, status: 'active' },
      { instanceId: 'wh-1', buildingId: 'warehouse', tier: 2, level: 1, status: 'active' },
      { instanceId: 'gr-1', buildingId: 'granary', tier: 2, level: 1, status: 'active' },
    ];
    // berries sizeClass = 2 -> 350 berries = 700 bulk -> 300 fit in Granary (600 bulk), 50 overflow into Warehouse (100 bulk).
    const inv = { wood_logs: 100, berries: 350 };
    const usage = calculateSplitStorageUsage(inv, buildings);
    expect(usage.foodOverflowInWarehouse).toBe(100);

    const grShare = calculateBuildingStorageShare({
      buildingInstanceId: 'gr-1',
      inventory: inv,
      buildings,
    });
    expect(grShare.buildingType).toBe('granary');
    expect(grShare.shareRatio).toBe(1);
    expect(grShare.items).toEqual({ berries: 300 });

    const whShare = calculateBuildingStorageShare({
      buildingInstanceId: 'wh-1',
      inventory: inv,
      buildings,
    });
    expect(whShare.buildingType).toBe('warehouse');
    expect(whShare.shareRatio).toBe(1);
    expect(whShare.items.wood_logs).toBe(100);
    expect(whShare.items.berries).toBe(50);
  });
});
