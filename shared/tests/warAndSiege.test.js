import { describe, expect, it } from 'vitest';
import {
  ACADEMY_BALANCE,
  BUILDINGS,
  REAL_MS_PER_INGAME_HOUR,
  SIEGE_UNIT_IDS,
  TECHNOLOGIES,
  UNITS,
  WAR_BALANCE,
  advanceDailyBuildingDegradation,
  calculateLoyaltyRegen,
  calculateRepairAllCost,
  calculateSelectedRepairCost,
  calculateSpyMissionPlan,
  calculateWallRepairCost,
  calculateWarAttackPlan,
  getWallBonuses,
  getWatchtowerTileDefense,
  resolveSpyMission,
  resolveWarBattle,
} from '../index.js';

describe('Stage 10 Phase 2 — Configs: Siege Yard, Spy, Siege Units & Ruins Pool', () => {
  it('defines Siege Yard at T4-T5 unlocked by iron_saw and trains Ram/Catapult/Trebuchet', () => {
    const yard = BUILDINGS.siege_workshop;
    expect(yard).toBeDefined();
    expect(yard.tier).toBe(4);
    expect(yard.maxTier).toBe(5);
    expect(yard.requiredTechs).toContain('iron_saw');
    expect(yard.trainsUnits).toEqual(expect.arrayContaining(['ram', 'catapult', 'trebuchet']));
  });

  it('defines foot Spy at Barracks T2 with no horse requirement and siege unit blueprints in Ruins pool', () => {
    expect(UNITS.spy.trainedAt).toBe('barracks');
    expect(UNITS.spy.tier).toBe(2);
    expect(UNITS.spy.requiredAnimal ?? {}).toEqual({});
    expect(UNITS.spy.trainingCost).toEqual({ leather: 1, cloth: 1 });
    expect(BUILDINGS.barracks.trainsUnits).toContain('spy');

    expect(SIEGE_UNIT_IDS).toEqual(expect.arrayContaining(['ram', 'catapult', 'trebuchet']));
    expect(UNITS.ram.siegeWallPower).toBe(25);
    expect(UNITS.catapult.siegeBuildingPower).toBe(30);
    expect(UNITS.trebuchet.siegeBuildingPower).toBe(75);
    expect(UNITS.catapult.requiredTechs).toContain('tech_catapult');
    expect(UNITS.trebuchet.requiredTechs).toContain('tech_trebuchet');
    expect(TECHNOLOGIES.tech_catapult.unlocksUnits).toContain('catapult');
    expect(TECHNOLOGIES.tech_trebuchet.unlocksUnits).toContain('trebuchet');

    expect(ACADEMY_BALANCE.ruin.pool).toHaveLength(5);
    expect(ACADEMY_BALANCE.ruin.pool).toEqual(
      expect.arrayContaining(['tech_catapult', 'tech_trebuchet']),
    );
  });
});

describe('Stage 10 Phase 2 — Option C1 3-Phase War Combat, Siege & Loyalty', () => {
  it('caps pre-battle Ram wall suppression at 50% and never drops wall tier/level on damage', () => {
    const res = resolveWarBattle({
      attackerUnits: { swordsman: 100, ram: 80 },
      defenderState: {
        units: { spearman: 2 },
        wall: { tier: 2, level: 3, status: 'active', condition: 100 },
        buildings: [{ instanceId: 'main-1', buildingId: 'main', tier: 2, level: 1, x: 12, y: 12, condition: 100 }],
        inventory: {},
      },
      rng: () => 0,
    });

    expect(res.attackerWon).toBe(true);
    expect(res.initialWallBonus).toBeGreaterThan(0);
    expect(res.effectiveWallBonus).toBeCloseTo(res.initialWallBonus * 0.5, 1);
    expect(res.wallConditionAfter).toBe(0);
  });

  it('includes stationedSupport in defense and applies Lanchester ratio^1.5 losses', () => {
    const defenderNoSupport = {
      units: { spearman: 20 },
      wall: { tier: 2, level: 0, status: 'none', condition: 100 },
      buildings: [],
      inventory: {},
    };
    const defenderWithSupport = {
      ...defenderNoSupport,
      stationedSupport: [{ id: 'sup-1', units: { spearman: 40 } }],
    };

    const resA = resolveWarBattle({
      attackerUnits: { swordsman: 35 },
      defenderState: defenderNoSupport,
    });
    const resB = resolveWarBattle({
      attackerUnits: { swordsman: 35 },
      defenderState: defenderWithSupport,
    });

    expect(resB.defenderPower).toBeGreaterThan(resA.defenderPower);
    expect(resB.attackerWon).toBe(false);
    expect(resB.attackerLost.swordsman).toBe(35);
    expect(Object.values(resB.supportLostById['sup-1'] ?? {}).reduce((s, q) => s + q, 0)).toBeGreaterThan(0);
  });

  it('applies catapult building damage with 0% floor, spatial wall protection, and Option S1 loot haul', () => {
    const inner = {
      instanceId: 'wh-1',
      buildingId: 'warehouse',
      tier: 2,
      level: 1,
      x: 12,
      y: 12,
      condition: 80,
      status: 'active',
    };
    const outer = {
      instanceId: 'wh-2',
      buildingId: 'warehouse',
      tier: 2,
      level: 1,
      x: 1,
      y: 1,
      condition: 80,
      status: 'active',
    };
    const wall = { tier: 2, level: 4, status: 'active', condition: 100 };

    const resInner = resolveWarBattle({
      attackerUnits: { swordsman: 80, catapult: 5 },
      targetBuildingInstanceId: 'wh-1',
      defenderState: {
        units: {},
        wall,
        buildings: [inner, outer],
        inventory: { berries: 300, stone_blocks: 300, salt: 50 },
      },
      rng: () => 0.5,
    });
    const resOuter = resolveWarBattle({
      attackerUnits: { swordsman: 80, catapult: 5 },
      targetBuildingInstanceId: 'wh-2',
      defenderState: {
        units: {},
        wall,
        buildings: [inner, outer],
        inventory: { berries: 300, stone_blocks: 300, salt: 50 },
      },
      rng: () => 0.5,
    });

    expect(resInner.buildingDamage.instanceId).toBe('wh-1');
    expect(resInner.buildingDamage.protectionPct).toBeGreaterThan(resOuter.buildingDamage.protectionPct);
    const innerDmg = resInner.buildingDamage.conditionBefore - resInner.buildingDamage.conditionAfter;
    const outerDmg = resOuter.buildingDamage.conditionBefore - resOuter.buildingDamage.conditionAfter;
    expect(innerDmg).toBeLessThanOrEqual(outerDmg);
    expect(resOuter.buildingDamage.conditionAfter).toBeGreaterThanOrEqual(0);
    expect(Object.values(resInner.lootStolen).reduce((s, q) => s + q, 0)).toBeGreaterThan(0);

    // Massive trebuchet barrage still floors condition at 0% (no negative, no level drop).
    const resZero = resolveWarBattle({
      attackerUnits: { swordsman: 80, trebuchet: 30 },
      targetBuildingInstanceId: 'wh-2',
      defenderState: { units: {}, wall: null, buildings: [outer], inventory: {} },
    });
    expect(resZero.buildingDamage.conditionAfter).toBe(0);
  });

  it('drops Loyalty once per wave (20-35), conquers at <=0 consuming 1 Knight, and regens +1/hour', () => {
    const wave1 = resolveWarBattle({
      attackerUnits: { swordsman: 80, knight: 3 },
      useKnightConquest: true,
      defenderState: { units: {}, loyalty: 100, buildings: [], inventory: {} },
      rng: () => 0.5, // mid of 20..35 => 28
    });
    expect(wave1.loyaltyDropped).toBeGreaterThanOrEqual(WAR_BALANCE.loyaltyDropMin);
    expect(wave1.loyaltyDropped).toBeLessThanOrEqual(WAR_BALANCE.loyaltyDropMax);
    expect(wave1.conquered).toBe(false);
    expect(wave1.knightConsumed).toBe(false);

    const captureWave = resolveWarBattle({
      attackerUnits: { swordsman: 80, knight: 2 },
      useKnightConquest: true,
      defenderState: { units: {}, loyalty: 20, buildings: [], inventory: {} },
      rng: () => 0, // drop = 20 => hits 0
    });
    expect(captureWave.conquered).toBe(true);
    expect(captureWave.knightConsumed).toBe(true);
    expect(captureWave.loyaltyAfter).toBe(WAR_BALANCE.capturedLoyaltyReset);
    expect(captureWave.attackerSurvivors.knight).toBe(1);
    expect(captureWave.attackerLost.knight).toBe(1);

    expect(calculateLoyaltyRegen({ loyalty: 50, deltaVirtualMs: 12 * REAL_MS_PER_INGAME_HOUR })).toBe(62);
    expect(calculateLoyaltyRegen({ loyalty: 95, deltaVirtualMs: 24 * REAL_MS_PER_INGAME_HOUR })).toBe(100);
  });

  it('validates march plans for War Attack and Spy missions', () => {
    const spyEmpty = calculateSpyMissionPlan({ from: { x: 10, y: 10 }, to: { x: 12, y: 10 }, spies: 0 });
    expect(spyEmpty.allowed).toBe(false);

    const spyOk = calculateSpyMissionPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      spies: 4,
      storedFood: 50,
      water: 50,
    });
    expect(spyOk.allowed).toBe(true);
    expect(spyOk.plan.slowestSpeedKmH).toBe(8);

    const warOk = calculateWarAttackPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      units: { spearman: 10, ram: 2 },
      storedFood: 500,
      water: 500,
    });
    expect(warOk.allowed).toBe(true);
    expect(warOk.plan.ramSiegePower).toBe(50);
  });
});

describe('Stage 10 Phase 2 — Tiered Spy Espionage (1.25x Home Bonus)', () => {
  const defenderBase = {
    units: { spearman: 15, spy: 4 },
    wall: { tier: 2, level: 2, status: 'active', condition: 80 },
    loyalty: 75,
    inventory: { wood_logs: 120, berries: 60 },
    buildings: [{ instanceId: 'main-1', buildingId: 'main', tier: 2, level: 1, x: 12, y: 12, condition: 90 }],
  };

  it('applies 1.25x home defense bonus so equal spy counts fail (Tier 0)', () => {
    const res = resolveSpyMission({ attackingSpies: 4, defenderState: defenderBase });
    expect(res.success).toBe(false);
    expect(res.intelTier).toBe(0);
    expect(res.survivingSpies).toBe(0);
    expect(res.intel.troops).toBeNull();
    expect(res.intel.resources).toBeNull();
    expect(res.intel.buildings).toBeNull();
  });

  it('unlocks Tier 1 (>0%), Tier 2 (>=50%), and Tier 3 (>=75%) intel progressively', () => {
    const t1 = resolveSpyMission({ attackingSpies: 6, defenderState: defenderBase }); // 5/6? wait def=5, atk=6 => loss round(6*(5/6)^1.5)=5 => 1 survive (16.7%)
    expect(t1.intelTier).toBe(1);
    expect(t1.intel.troops.spearman).toBe(15);
    expect(t1.intel.resources).toBeNull();
    expect(t1.intel.buildings).toBeNull();

    const t2 = resolveSpyMission({ attackingSpies: 8, defenderState: defenderBase }); // def=5, atk=8 => loss round(8*(5/8)^1.5)=4 => 4 survive (50%)
    expect(t2.intelTier).toBe(2);
    expect(t2.intel.resources.wood_logs).toBe(120);
    expect(t2.intel.buildings).toBeNull();

    const t3 = resolveSpyMission({ attackingSpies: 20, defenderState: defenderBase }); // >=75% survival
    expect(t3.intelTier).toBe(3);
    expect(t3.intel.buildings).toHaveLength(1);
  });
});

describe('Stage 10 Phase 2 — Wall Decay, Option A1 Abandonment & Repair Helpers', () => {
  it('scales Wall and Watchtower defense linearly by condition/100', () => {
    const full = getWallBonuses({ tier: 2, level: 4, status: 'active', condition: 100 });
    const half = getWallBonuses({ tier: 2, level: 4, status: 'active', condition: 50 });
    const zero = getWallBonuses({ tier: 2, level: 4, status: 'active', condition: 0 });
    expect(half.defensePercent).toBeCloseTo(full.defensePercent * 0.5, 1);
    expect(zero.defensePercent).toBe(0);

    const wtFull = getWatchtowerTileDefense(
      [{ instanceId: 'wt-1', buildingId: 'watchtower', tier: 2, level: 2, x: 10, y: 10, status: 'active', condition: 100 }],
      10,
      10,
    );
    const wtHalf = getWatchtowerTileDefense(
      [{ instanceId: 'wt-1', buildingId: 'watchtower', tier: 2, level: 2, x: 10, y: 10, status: 'active', condition: 50 }],
      10,
      10,
    );
    expect(wtHalf).toBeCloseTo(wtFull * 0.5, 1);
  });

  it('decays Wall daily and enforces Option A1 6 consecutive days <20% before abandonment', () => {
    let stateBlds = [
      { instanceId: 'main-1', buildingId: 'main', tier: 2, level: 1, status: 'active', condition: 15, graceDaysRemaining: 0 },
    ];
    let wall = { tier: 2, level: 2, status: 'active', condition: 100, graceDaysRemaining: 0 };
    let lowDays = 0;

    for (let day = 1; day <= 5; day += 1) {
      const step = advanceDailyBuildingDegradation({
        buildings: stateBlds,
        wall,
        season: 'winter',
        elapsedDays: 1,
        lowConditionDays: lowDays,
      });
      stateBlds = step.buildings;
      wall = step.wall;
      lowDays = step.lowConditionDays;
      expect(step.abandonedByDegradation).toBe(false);
      expect(lowDays).toBe(day);
    }
    expect(wall.condition).toBeLessThan(100);

    const day6 = advanceDailyBuildingDegradation({
      buildings: stateBlds,
      wall,
      season: 'winter',
      elapsedDays: 1,
      lowConditionDays: lowDays,
    });
    expect(day6.abandonedByDegradation).toBe(true);
    expect(day6.lowConditionDays).toBe(6);

    const recovered = advanceDailyBuildingDegradation({
      buildings: [{ instanceId: 'main-1', buildingId: 'main', tier: 2, level: 1, status: 'active', condition: 80, graceDaysRemaining: 0 }],
      wall: { tier: 2, level: 2, status: 'active', condition: 80, graceDaysRemaining: 0 },
      season: 'spring',
      elapsedDays: 1,
      lowConditionDays: 4,
    });
    expect(recovered.lowConditionDays).toBe(0);
    expect(recovered.abandonedByDegradation).toBe(false);
  });

  it('includes City Wall in Repair All and Selected Repair cost calculations', () => {
    const blds = [
      { instanceId: 'b1', buildingId: 'house', tier: 2, level: 1, status: 'active', condition: 50 },
      { instanceId: 'b2', buildingId: 'warehouse', tier: 2, level: 1, status: 'active', condition: 60 },
    ];
    const wall = { tier: 2, level: 2, status: 'active', condition: 40 };

    const wallCost = calculateWallRepairCost(wall);
    expect(Object.values(wallCost).some((v) => v > 0)).toBe(true);

    const allWithWall = calculateRepairAllCost(blds, wall);
    const allWithoutWall = calculateRepairAllCost(blds, null);
    const sumWithWall = Object.values(allWithWall).reduce((s, q) => s + q, 0);
    const sumWithoutWall = Object.values(allWithoutWall).reduce((s, q) => s + q, 0);
    expect(sumWithWall).toBeGreaterThan(sumWithoutWall);

    const selWallOnly = calculateSelectedRepairCost(blds, ['__wall__'], wall);
    expect(selWallOnly).toEqual(wallCost);
  });
});
