import { describe, expect, it } from 'vitest';
import {
  ACADEMY_BALANCE,
  BUILDINGS,
  LOG_CATEGORIES,
  MAX_VILLAGE_LOGS,
  REAL_MS_PER_INGAME_HOUR,
  SIEGE_UNIT_IDS,
  TECHNOLOGIES,
  UNITS,
  WAR_BALANCE,
  advanceDailyBuildingDegradation,
  buildAttackerBattleReport,
  calculateColonizationPlan,
  calculateLoyaltyRegen,
  calculateObeliskExpeditionPlan,
  calculateRepairAllCost,
  calculateSelectedRepairCost,
  calculateSendResourcesPlan,
  calculateSpyMissionPlan,
  calculateSupportPlan,
  calculateWallRepairCost,
  calculateWarAttackPlan,
  classifyLogCategory,
  getTaskCancelInfo,
  getWallBonuses,
  getWatchtowerTileDefense,
  isSpyOnlySquad,
  normalizeVillageLogs,
  resolveSpyMission,
  resolveTeamActionYield,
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

describe('Stage 10 Phase 2 Fixes — Spy-Only Detection, Mixed Attacks & Village Log Categories', () => {
  it('detects pure-Spy squads via isSpyOnlySquad and allows attached Spies in War Attacks', () => {
    expect(isSpyOnlySquad({ spy: 4 })).toBe(true);
    expect(isSpyOnlySquad({ spy: 4, spearman: 0 })).toBe(true);
    expect(isSpyOnlySquad({ spy: 4, spearman: 1 })).toBe(false);
    expect(isSpyOnlySquad({ spearman: 10 })).toBe(false);
    expect(isSpyOnlySquad({})).toBe(false);

    const mixedPlan = calculateWarAttackPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      units: { spearman: 10, spy: 5 },
      storedFood: 500,
      water: 500,
    });
    expect(mixedPlan.allowed).toBe(true);
    expect(mixedPlan.plan.spyCount).toBe(5);
    expect(mixedPlan.plan.totalUnits).toBe(15);

    const spyOnlyPlan = calculateWarAttackPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      units: { spy: 5 },
      storedFood: 500,
      water: 500,
    });
    expect(spyOnlyPlan.allowed).toBe(false);
  });

  it('resolves attached Spy recon alongside combat damage and loot in resolveWarBattle', () => {
    const res = resolveWarBattle({
      attackerUnits: { swordsman: 60, catapult: 5, spy: 12 },
      targetBuildingInstanceId: 'wh-1',
      defenderState: {
        units: { spearman: 5, spy: 2 },
        wall: { tier: 2, level: 2, status: 'active', condition: 100 },
        loyalty: 100,
        buildings: [
          { instanceId: 'wh-1', buildingId: 'warehouse', tier: 2, level: 1, x: 12, y: 12, condition: 100, status: 'active' },
        ],
        inventory: { berries: 200, wood_logs: 200 },
      },
      nowMs: 5000,
    });
    expect(res.attackerWon).toBe(true);
    expect(res.buildingDamage.conditionAfter).toBeLessThan(100);
    expect(Object.values(res.lootStolen).reduce((s, q) => s + q, 0)).toBeGreaterThan(0);
    expect(res.spyOutcome).not.toBeNull();
    expect(res.spyOutcome.success).toBe(true);
    expect(res.spyOutcome.intelTier).toBe(3);
    expect(res.spyOutcome.intel.buildings).toHaveLength(1);
    expect(res.defenderHomeLost.spy).toBe(2);
  });

  it('classifies and normalizes structured Village Logs up to MAX_VILLAGE_LOGS (100)', () => {
    expect(LOG_CATEGORIES.map((c) => c.id)).toEqual(['all', 'war', 'economy', 'build', 'survival']);
    expect(classifyLogCategory('Victory raiding (12, 14)')).toBe('war');
    expect(classifyLogCategory('Built Timber Camp at (8, 9)')).toBe('build');
    expect(classifyLogCategory('Food shortage — Warning (-20% eff)')).toBe('survival');
    expect(classifyLogCategory('Crafted Bread.')).toBe('economy');

    const raw = Array.from({ length: 130 }, (_, i) => `Crafted Bread #${i}`);
    const normalized = normalizeVillageLogs(raw, 999);
    expect(normalized).toHaveLength(MAX_VILLAGE_LOGS);
    expect(normalized[0]).toMatchObject({ text: 'Crafted Bread #0', category: 'economy', ts: 999 });
  });

  it('enforces Tribal Wars fog rules on buildAttackerBattleReport', () => {
    const defenderState = {
      units: { spearman: 80 },
      wall: { tier: 2, level: 3, status: 'active', condition: 100 },
      buildings: [
        { instanceId: 'main-1', buildingId: 'main', tier: 2, level: 4, x: 12, y: 12, condition: 100, status: 'active' },
      ],
      inventory: { berries: 500 },
    };

    // 1. Wiped out with no surviving Spies -> hides ALL defender info.
    const wiped = resolveWarBattle({
      attackerUnits: { spearman: 2 },
      defenderState,
    });
    expect(wiped.attackerWipedOut).toBe(true);
    const scrubbedWiped = buildAttackerBattleReport(wiped);
    expect(scrubbedWiped.intelHidden).toBe(true);
    expect(scrubbedWiped.defenderSent).toBeNull();
    expect(scrubbedWiped.defenderBuildingsSnapshot).toBeNull();
    expect(scrubbedWiped.wallConditionAfter).toBeNull();
    expect(scrubbedWiped.lootStolen).toEqual({});

    // 2. Victory without Spies -> shows defender units, hides full building list.
    const wonNoSpy = resolveWarBattle({
      attackerUnits: { swordsman: 120, catapult: 4 },
      defenderState: { ...defenderState, units: { spearman: 5 } },
    });
    expect(wonNoSpy.attackerWon).toBe(true);
    const scrubbedWon = buildAttackerBattleReport(wonNoSpy);
    expect(scrubbedWon.intelHidden).toBe(false);
    expect(scrubbedWon.defenderSent.spearman).toBe(5);
    expect(scrubbedWon.defenderBuildingsSnapshot).toBeNull();

    // 3. Victory with Tier 3 Spies -> reveals defenderBuildingsSnapshot.
    const wonWithSpy = resolveWarBattle({
      attackerUnits: { swordsman: 120, spy: 10 },
      defenderState: { ...defenderState, units: { spearman: 5 } },
    });
    const scrubbedSpy = buildAttackerBattleReport(wonWithSpy);
    expect(scrubbedSpy.defenderBuildingsSnapshot).toHaveLength(1);
    expect(scrubbedSpy.defenderBuildingsSnapshot[0]).toMatchObject({ buildingId: 'main', tier: 2, level: 4 });
  });

  it('reserves march food rations in calculateSendResourcesPlan and applies travelSpeedMult across planners', () => {
    const blockedFood = calculateSendResourcesPlan({
      from: { x: 10, y: 10 },
      to: { x: 12, y: 10 },
      units: { caravan: 1 },
      cargoResources: { berries: 10 }, // foodValue 10 => leaves 0 < foodNeeded
      inventory: { berries: 10 },
      storedFood: 10,
      water: 50,
    });
    expect(blockedFood.allowed).toBe(false);
    expect(blockedFood.reason).toMatch(/march rations/i);

    const fastSup = calculateSupportPlan({
      from: { x: 10, y: 10 },
      to: { x: 15, y: 10 },
      units: { spearman: 2 },
      storedFood: 100,
      water: 100,
      travelSpeedMult: 1,
    });
    const slowSup = calculateSupportPlan({
      from: { x: 10, y: 10 },
      to: { x: 15, y: 10 },
      units: { spearman: 2 },
      storedFood: 100,
      water: 100,
      travelSpeedMult: 0.5,
    });
    expect(slowSup.plan.oneWayTravelMs).toBeGreaterThan(fastSup.plan.oneWayTravelMs);

    const slowObelisk = calculateObeliskExpeditionPlan({
      from: { x: 10, y: 10 },
      to: { x: 15, y: 10 },
      units: { swordsman: 10 },
      storedFood: 500,
      water: 500,
      travelSpeedMult: 0.5,
    });
    const fastObelisk = calculateObeliskExpeditionPlan({
      from: { x: 10, y: 10 },
      to: { x: 15, y: 10 },
      units: { swordsman: 10 },
      storedFood: 500,
      water: 500,
      travelSpeedMult: 1,
    });
    expect(slowObelisk.plan.oneWayTravelMs).toBeGreaterThan(fastObelisk.plan.oneWayTravelMs);

    const colCheck = calculateColonizationPlan({
      from: { x: 10, y: 10 },
      to: { x: 15, y: 10 },
      targetTile: { x: 15, y: 10, buildable: true },
      units: { builder: 1, caravan: 2 },
      inventory: { wood_logs: 100, stone_blocks: 100, small_stones: 100, sticks: 100, clay: 100, berries: 100 },
      storedFood: 500,
      water: 500,
      travelSpeedMult: 0.5,
    });
    expect(colCheck.plan.oneWayTravelMs).toBeGreaterThan(0);
  });

  it('treats drained forest tiles as fields and tracks depositDeductions in resolveTeamActionYield', () => {
    const forestTile = { x: 5, y: 5, isWater: false, buildable: true, forestDensity: 0.8, ores: {} };
    const drained = resolveTeamActionYield({
      units: { gatherer: 2 },
      action: 'gather',
      tile: forestTile,
      tileDetail: { forestLeft: 0, stoneLeft: 5 },
      climateYieldMult: 1.5,
      rng: () => 0.25,
    });
    expect(drained.terrain).toBe('fields');
    expect(drained.depositDeductions.forest).toBe(0);
    expect(drained.depositDeductions.stone).toBeLessThanOrEqual(5);
  });

  it('reports post-battle REMAINING village state (not arrival state) in embedded Spy intel', () => {
    const defenderState = {
      units: { spearman: 2, spy: 0 },
      stationedSupport: [{ id: 'sup-1', units: { spearman: 1 } }],
      wall: { tier: 2, level: 2, status: 'active', condition: 100 },
      buildings: [
        { instanceId: 'wh-1', buildingId: 'warehouse', tier: 2, level: 1, x: 12, y: 12, condition: 100, status: 'active' },
      ],
      inventory: { wood_logs: 100, berries: 100 },
      loyalty: 100,
    };
    const res = resolveWarBattle({
      attackerUnits: { swordsman: 50, ram: 10, catapult: 8, knight: 1, spy: 5 },
      attackerUnitTiers: { swordsman: 2, knight: 4 },
      attackerUnlockedTechs: ['copper_age'],
      targetBuildingInstanceId: 'wh-1',
      useKnightConquest: true,
      defenderState,
      rng: () => 0.5,
      nowMs: 5000,
    });

    expect(res.attackerWon).toBe(true);
    expect(res.spyOutcome?.success).toBe(true);
    expect(res.spyOutcome.intelTier).toBe(3);

    const intel = res.spyOutcome.intel;
    // All defending spearmen (home + support) died in Phase 2.
    expect(intel.troops.spearman ?? 0).toBe(0);
    // Remaining wall & loyalty match post-battle values.
    expect(intel.wall.condition).toBe(res.wallConditionAfter);
    expect(intel.loyalty).toBe(res.loyaltyAfter);
    // Remaining resources reflect lootStolen subtracted from arrival inventory.
    const expectedWoodLeft = Math.max(0, 100 - (res.lootStolen.wood_logs ?? 0));
    const expectedBerriesLeft = Math.max(0, 100 - (res.lootStolen.berries ?? 0));
    expect(intel.resources.wood_logs ?? 0).toBe(expectedWoodLeft);
    expect(intel.resources.berries ?? 0).toBe(expectedBerriesLeft);
    expect(expectedWoodLeft + expectedBerriesLeft).toBeLessThan(200);
    // Remaining building condition reflects post-catapult damage.
    const intelWh = intel.buildings.find((b) => b.instanceId === 'wh-1');
    expect(intelWh.condition).toBe(res.buildingDamage.conditionAfter);
    expect(intelWh.condition).toBeLessThan(100);
  });

  it('blocks task cancellation once resolvedArrive or resolvedWork is true', () => {
    const baseTask = { startedAtMs: 0, completedAtMs: 1000, returnsAtMs: 2000 };
    expect(getTaskCancelInfo(baseTask, 50).allowed).toBe(true);
    expect(getTaskCancelInfo({ ...baseTask, resolvedArrive: true }, 50).allowed).toBe(false);
    expect(getTaskCancelInfo({ ...baseTask, resolvedWork: true }, 50).allowed).toBe(false);
    expect(getTaskCancelInfo({ ...baseTask, resolvedBuild: true }, 50).allowed).toBe(false);
  });
});
