/**
 * Universal data-driven Unit templates (Stage 8 calibrated Stone -> Steel Ages).
 *
 * Units consume `popCost` while active and execute actions asynchronously across a
 * round-trip lifecycle: outbound travel -> work -> return travel.
 */

/**
 * Normalizes a unit definition with speed, work duration, equipment tiers, and allowed actions.
 *
 * @param {object} config - Unit configuration fields.
 * @returns {Readonly<object>} Immutable unit template.
 * @throws {Error} When required fields are missing or numeric rates are invalid.
 */
export function createUnit(config) {
  if (!config?.id || !config?.name) {
    throw new Error('Unit template requires non-empty id and name.');
  }

  const speedKmPerHour = config.speedKmPerHour ?? 5;
  const workDurationHours = config.workDurationHours ?? 1;
  const trainingTimeHours = config.trainingTimeHours ?? 0;
  const popCost = config.popCost ?? 1;
  const carryCapacity = config.carryCapacity ?? 0;

  if (!Number.isFinite(speedKmPerHour) || speedKmPerHour <= 0) {
    throw new RangeError(`Unit "${config.id}" speedKmPerHour must be > 0.`);
  }
  if (!Number.isFinite(workDurationHours) || workDurationHours < 0) {
    throw new RangeError(`Unit "${config.id}" workDurationHours must be >= 0.`);
  }
  if (!Number.isFinite(trainingTimeHours) || trainingTimeHours < 0) {
    throw new RangeError(`Unit "${config.id}" trainingTimeHours must be >= 0.`);
  }
  if (!Number.isInteger(popCost) || popCost < 1) {
    throw new RangeError(`Unit "${config.id}" popCost must be an integer >= 1.`);
  }
  if (!Number.isFinite(carryCapacity) || carryCapacity < 0) {
    throw new RangeError(`Unit "${config.id}" carryCapacity must be >= 0.`);
  }

  return Object.freeze({
    id: config.id,
    name: config.name,
    age: config.age ?? 'stone',
    tier: config.tier ?? 1,
    trainedAt: config.trainedAt ?? 'barracks',
    popCost,
    speedKmPerHour,
    workDurationHours,
    trainingTimeHours,
    carryCapacity,
    requiredAnimal: Object.freeze({ ...(config.requiredAnimal ?? {}) }),
    baseTrainingCost: Object.freeze({ ...(config.baseTrainingCost ?? {}) }),
    trainingCost: Object.freeze({ ...(config.trainingCost ?? {}) }),
    gearSlots: config.gearSlots
      ? Object.freeze(
          Object.fromEntries(
            ['weapon', 'shield', 'armor'].map((slot) => {
              const spec = config.gearSlots[slot];
              if (!spec) return [slot, null];
              return [
                slot,
                Object.freeze({
                  track: Object.freeze([...(spec.track ?? [])]),
                  fallback: spec.fallback
                    ? Object.freeze({
                        ...spec.fallback,
                        cost: Object.freeze({ ...(spec.fallback.cost ?? {}) }),
                      })
                    : null,
                }),
              ];
            }),
          ),
        )
      : null,
    requiredTechs: Object.freeze([...(config.requiredTechs ?? [])]),
    upgradeTechs: Object.freeze([...(config.upgradeTechs ?? [])]),
    tier3TrainingCost: config.tier3TrainingCost
      ? Object.freeze({ ...config.tier3TrainingCost })
      : null,
    refitDeltaCost: Object.freeze({ ...(config.refitDeltaCost ?? {}) }),
    tier4UpgradeTechs: Object.freeze([...(config.tier4UpgradeTechs ?? [])]),
    tier4TrainingCost: config.tier4TrainingCost
      ? Object.freeze({ ...config.tier4TrainingCost })
      : null,
    tier4RefitDeltaCost: Object.freeze({ ...(config.tier4RefitDeltaCost ?? {}) }),
    tier5UpgradeTechs: Object.freeze([...(config.tier5UpgradeTechs ?? [])]),
    tier5TrainingCost: config.tier5TrainingCost
      ? Object.freeze({ ...config.tier5TrainingCost })
      : null,
    tier5RefitDeltaCost: Object.freeze({ ...(config.tier5RefitDeltaCost ?? {}) }),
    baseAttack: config.baseAttack ?? config.attack ?? 0,
    baseDefense: config.baseDefense ?? config.defense ?? 0,
    equipmentByTier: config.equipmentByTier
      ? Object.freeze(
          Object.fromEntries(
            Object.entries(config.equipmentByTier).map(([t, ids]) => [
              t,
              Object.freeze([...(ids ?? [])]),
            ]),
          ),
        )
      : null,
    attack: config.attack ?? 0,
    defense: config.defense ?? 0,
    tier3Attack: config.tier3Attack ?? (config.attack ?? 0),
    tier3Defense: config.tier3Defense ?? (config.defense ?? 0),
    tier4Attack: config.tier4Attack ?? (config.tier3Attack ?? (config.attack ?? 0)),
    tier4Defense: config.tier4Defense ?? (config.tier3Defense ?? (config.defense ?? 0)),
    tier5Attack: config.tier5Attack ?? (config.tier4Attack ?? (config.tier3Attack ?? (config.attack ?? 0))),
    tier5Defense: config.tier5Defense ?? (config.tier4Defense ?? (config.tier3Defense ?? (config.defense ?? 0))),
    siegeWallPower: config.siegeWallPower ?? 0,
    siegeBuildingPower: config.siegeBuildingPower ?? 0,
    allowedActions: Object.freeze([...(config.allowedActions ?? [])]),
    allowedBiomes: Object.freeze([...(config.allowedBiomes ?? [])]),
    description: config.description ?? '',
  });
}

/** Complete Stage 8 unit roster (Civilian roles train at Barracks T1+). */
export const UNITS = Object.freeze({
  gatherer: createUnit({
    id: 'gatherer',
    name: 'Gatherer',
    trainedAt: 'barracks',
    speedKmPerHour: 5,
    workDurationHours: 1,
    trainingTimeHours: 0.15,
    carryCapacity: 16,
    attack: 1,
    defense: 1,
    allowedActions: ['gather', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Collects sticks, berries, stones, roots, straw, flax, reeds, clay, nuggets & water jars.',
  }),
  hunter: createUnit({
    id: 'hunter',
    name: 'Hunter',
    trainedAt: 'barracks',
    speedKmPerHour: 6,
    workDurationHours: 1,
    trainingTimeHours: 0.2,
    carryCapacity: 14,
    trainingCost: { sticks: 2 },
    attack: 3,
    defense: 2,
    allowedActions: ['hunt', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Hunts game, catches fish, forages grains, captures wild livestock & Queen Bees.',
  }),
  builder: createUnit({
    id: 'builder',
    name: 'Builder',
    trainedAt: 'barracks',
    speedKmPerHour: 4,
    workDurationHours: 0,
    trainingTimeHours: 0.15,
    carryCapacity: 0,
    attack: 1,
    defense: 1,
    allowedActions: ['build', 'upgrade'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Travels to construction sites and remains busy until returning to Main.',
  }),
  prospector: createUnit({
    id: 'prospector',
    name: 'Prospector',
    age: 'copper',
    tier: 2,
    trainedAt: 'barracks',
    popCost: 1,
    requiredTechs: ['copper_age'],
    trainingCost: { sticks: 4, small_stones: 4, pelts: 2 },
    speedKmPerHour: 5,
    workDurationHours: 1.5,
    trainingTimeHours: 0.5,
    carryCapacity: 0,
    attack: 2,
    defense: 2,
    allowedActions: ['prospect', 'expedition', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Surveys Territory ore veins & density samples and scouts distant Continent tiles.',
  }),
  scout: createUnit({
    id: 'scout',
    name: 'Scout',
    age: 'copper',
    tier: 2,
    trainedAt: 'expedition_outpost',
    popCost: 1,
    requiredAnimal: { horse: 1 },
    trainingCost: { leather: 2, pelts: 2 },
    speedKmPerHour: 10,
    workDurationHours: 1.0,
    trainingTimeHours: 0.75,
    carryCapacity: 0,
    attack: 2,
    defense: 2,
    allowedActions: ['expedition', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Fast mounted explorer (1 Horse + 1 Pop) revealing 3x3 Continent fog.',
  }),
  caravan: createUnit({
    id: 'caravan',
    name: 'Caravan',
    age: 'copper',
    tier: 2,
    trainedAt: 'market',
    popCost: 1,
    requiredTechs: ['baskets'],
    requiredAnimal: { donkey: 1 },
    trainingCost: { wood_logs: 6, pelts: 2, rope: 2 },
    carryCapacity: 150,
    speedKmPerHour: 4,
    workDurationHours: 0,
    trainingTimeHours: 0.75,
    attack: 1,
    defense: 2,
    allowedActions: ['expedition', 'trade'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Donkey-drawn freight team (150 bulk cap) subject to Market transport cap.',
  }),
  spearman: createUnit({
    id: 'spearman',
    name: 'Spearman',
    age: 'copper',
    tier: 2,
    trainedAt: 'barracks',
    popCost: 1,
    carryCapacity: 18,
    requiredTechs: ['copper_age'],
    upgradeTechs: ['bronze_spear', 'bronze_armor'],
    tier4UpgradeTechs: ['iron_spear', 'iron_armor'],
    tier5UpgradeTechs: ['steel_spear', 'steel_armor'],
    trainingCost: { small_stones: 2, sticks: 3, leather: 1 },
    tier3TrainingCost: { bronze_ingot: 2, sticks: 2, leather: 2, wool: 1 },
    tier4TrainingCost: { iron_ingot: 3, planks: 2, leather: 2, wool: 1 },
    tier5TrainingCost: { steel_ingot: 4, planks: 2, leather: 2, wool: 2 },
    refitDeltaCost: { bronze_ingot: 2, leather: 1, wool: 1 },
    tier4RefitDeltaCost: { iron_ingot: 3, planks: 2, wool: 1 },
    tier5RefitDeltaCost: { steel_ingot: 4, wool: 1 },
    baseAttack: 6,
    baseDefense: 10,
    baseTrainingCost: {},
    gearSlots: {
      weapon: {
        track: ['copper_spear', 'bronze_spear', 'iron_spear', 'steel_spear'],
        fallback: {
          name: 'Stone Spear',
          tier: 1,
          attackBonus: 2,
          cost: { small_stones: 1, sticks: 1 },
        },
      },
      shield: null,
      armor: {
        track: ['leather_armor', 'bronze_armor', 'iron_armor', 'steel_armor'],
        fallback: null,
      },
    },
    equipmentByTier: {
      2: ['copper_spear'],
      3: ['bronze_spear', 'bronze_armor'],
      4: ['iron_spear', 'iron_armor'],
      5: ['steel_spear', 'steel_armor'],
    },
    attack: 8,
    defense: 14,
    tier3Attack: 14,
    tier3Defense: 30,
    tier4Attack: 22,
    tier4Defense: 40,
    tier5Attack: 34,
    tier5Defense: 58,
    speedKmPerHour: 5,
    workDurationHours: 1,
    trainingTimeHours: 0.5,
    allowedActions: ['expedition', 'escort', 'gather', 'hunt', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Polearm garrison & escort specialist; can also gather, hunt & haul water.',
  }),
  swordsman: createUnit({
    id: 'swordsman',
    name: 'Swordsman',
    age: 'copper',
    tier: 2,
    trainedAt: 'barracks',
    popCost: 1,
    carryCapacity: 20,
    requiredTechs: ['copper_sword', 'wood_shield'],
    upgradeTechs: ['bronze_sword', 'bronze_shield', 'bronze_armor'],
    tier4UpgradeTechs: ['iron_sword', 'iron_shield', 'iron_armor'],
    tier5UpgradeTechs: ['steel_sword', 'steel_shield', 'steel_armor'],
    trainingCost: { copper_ingot: 2, wood_logs: 2, leather: 2 },
    tier3TrainingCost: { bronze_ingot: 3, planks: 2, leather: 2, wool: 1 },
    tier4TrainingCost: { iron_ingot: 4, planks: 2, leather: 2, wool: 1 },
    tier5TrainingCost: { steel_ingot: 5, planks: 2, leather: 2, wool: 2 },
    refitDeltaCost: { bronze_ingot: 3, planks: 2, wool: 1 },
    tier4RefitDeltaCost: { iron_ingot: 4, wool: 1 },
    tier5RefitDeltaCost: { steel_ingot: 5, wool: 1 },
    baseAttack: 8,
    baseDefense: 5,
    baseTrainingCost: {},
    gearSlots: {
      weapon: {
        track: ['copper_sword', 'bronze_sword', 'iron_sword', 'steel_sword'],
        fallback: null,
      },
      shield: {
        track: ['wood_shield', 'bronze_shield', 'iron_shield', 'steel_shield'],
        fallback: null,
      },
      armor: {
        track: ['leather_armor', 'bronze_armor', 'iron_armor', 'steel_armor'],
        fallback: null,
      },
    },
    equipmentByTier: {
      2: ['copper_sword', 'wood_shield'],
      3: ['bronze_sword', 'bronze_shield', 'bronze_armor'],
      4: ['iron_sword', 'iron_shield', 'iron_armor'],
      5: ['steel_sword', 'steel_shield', 'steel_armor'],
    },
    attack: 12,
    defense: 10,
    tier3Attack: 18,
    tier3Defense: 25,
    tier4Attack: 28,
    tier4Defense: 39,
    tier5Attack: 42,
    tier5Defense: 59,
    speedKmPerHour: 5,
    workDurationHours: 1,
    trainingTimeHours: 0.6,
    allowedActions: ['expedition', 'escort', 'gather', 'hunt', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Shielded frontline infantry; can also gather, hunt & haul water.',
  }),
  archer: createUnit({
    id: 'archer',
    name: 'Archer',
    age: 'copper',
    tier: 2,
    trainedAt: 'barracks',
    popCost: 1,
    carryCapacity: 14,
    requiredTechs: ['wood_bow'],
    upgradeTechs: ['composite_bow', 'leather_armor'],
    tier4UpgradeTechs: ['longbow', 'iron_armor'],
    tier5UpgradeTechs: ['crossbow'],
    trainingCost: { sticks: 4, flax: 2, leather: 1 },
    tier3TrainingCost: { planks: 3, rope: 2, bones: 2, leather: 2, wool: 1 },
    tier4TrainingCost: { planks: 4, rope: 3, iron_ingot: 2, leather: 2, wool: 1 },
    tier5TrainingCost: { planks: 4, rope: 2, iron_ingot: 3, leather: 2, wool: 1 },
    refitDeltaCost: { planks: 3, rope: 2, leather: 1, wool: 1 },
    tier4RefitDeltaCost: { planks: 2, rope: 1, iron_ingot: 2, wool: 1 },
    tier5RefitDeltaCost: { planks: 2, rope: 2, iron_ingot: 3 },
    baseAttack: 6,
    baseDefense: 6,
    baseTrainingCost: {},
    gearSlots: {
      weapon: {
        track: ['wood_bow', 'composite_bow', 'longbow', 'crossbow'],
        fallback: null,
      },
      shield: null,
      armor: {
        track: ['leather_armor', 'bronze_armor', 'iron_armor', 'steel_armor'],
        fallback: null,
      },
    },
    equipmentByTier: {
      2: ['wood_bow'],
      3: ['composite_bow', 'leather_armor'],
      4: ['longbow', 'iron_armor'],
      5: ['crossbow', 'steel_armor'],
    },
    attack: 10,
    defense: 6,
    tier3Attack: 18,
    tier3Defense: 11,
    tier4Attack: 28,
    tier4Defense: 22,
    tier5Attack: 42,
    tier5Defense: 24,
    speedKmPerHour: 6,
    workDurationHours: 1,
    trainingTimeHours: 0.5,
    allowedActions: ['expedition', 'escort', 'gather', 'hunt', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Mobile ranged marksman; can also gather, hunt & haul water.',
  }),
  cavalry: createUnit({
    id: 'cavalry',
    name: 'Cavalry',
    age: 'copper',
    tier: 2,
    trainedAt: 'barracks',
    popCost: 2,
    carryCapacity: 35,
    requiredAnimal: { horse: 1 },
    requiredTechs: ['saddle', 'copper_sword'],
    upgradeTechs: ['bronze_sword', 'bronze_armor'],
    tier4UpgradeTechs: ['iron_sword', 'iron_armor'],
    tier5UpgradeTechs: ['steel_sword', 'steel_armor'],
    trainingCost: { copper_ingot: 2, leather: 3, wool: 1 },
    tier3TrainingCost: { bronze_ingot: 3, leather: 3, wool: 2 },
    tier4TrainingCost: { iron_ingot: 4, leather: 3, wool: 2 },
    tier5TrainingCost: { steel_ingot: 5, leather: 4, wool: 2 },
    refitDeltaCost: { bronze_ingot: 3, wool: 1 },
    tier4RefitDeltaCost: { iron_ingot: 4, wool: 1 },
    tier5RefitDeltaCost: { steel_ingot: 5, leather: 1 },
    baseAttack: 12,
    baseDefense: 11,
    baseTrainingCost: { leather: 1, cloth: 1 },
    gearSlots: {
      weapon: {
        track: ['copper_sword', 'bronze_sword', 'iron_sword', 'steel_sword'],
        fallback: null,
      },
      shield: null,
      armor: {
        track: ['leather_armor', 'bronze_armor', 'iron_armor', 'steel_armor'],
        fallback: null,
      },
    },
    equipmentByTier: {
      2: ['copper_sword'],
      3: ['bronze_sword', 'bronze_armor'],
      4: ['iron_sword', 'iron_armor'],
      5: ['steel_sword', 'steel_armor'],
    },
    attack: 16,
    defense: 13,
    tier3Attack: 22,
    tier3Defense: 25,
    tier4Attack: 32,
    tier4Defense: 35,
    tier5Attack: 46,
    tier5Defense: 49,
    speedKmPerHour: 10,
    workDurationHours: 1,
    trainingTimeHours: 1.0,
    allowedActions: ['expedition', 'escort', 'gather', 'hunt', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Fast saddled shock rider (1 Horse + 2 Pop); can also gather, hunt & haul water.',
  }),
  knight: createUnit({
    id: 'knight',
    name: 'Knight',
    age: 'iron',
    tier: 4,
    trainedAt: 'barracks',
    popCost: 2,
    carryCapacity: 40,
    requiredAnimal: { horse: 1 },
    requiredTechs: ['iron_sword', 'iron_shield', 'iron_armor', 'saddle'],
    tier5UpgradeTechs: ['steel_sword', 'steel_shield', 'steel_armor'],
    trainingCost: { iron_ingot: 6, planks: 2, leather: 4, wool: 2 },
    tier5TrainingCost: { steel_ingot: 6, planks: 2, leather: 4, wool: 2 },
    tier5RefitDeltaCost: { steel_ingot: 5, leather: 1, wool: 1 },
    baseAttack: 19,
    baseDefense: 10,
    baseTrainingCost: { leather: 1, cloth: 1 },
    gearSlots: {
      weapon: {
        track: ['copper_sword', 'bronze_sword', 'iron_sword', 'steel_sword'],
        fallback: null,
      },
      shield: {
        track: ['wood_shield', 'bronze_shield', 'iron_shield', 'steel_shield'],
        fallback: null,
      },
      armor: {
        track: ['leather_armor', 'bronze_armor', 'iron_armor', 'steel_armor'],
        fallback: null,
      },
    },
    equipmentByTier: {
      4: ['iron_sword', 'iron_shield', 'iron_armor'],
      5: ['steel_sword', 'steel_shield', 'steel_armor'],
    },
    attack: 39,
    defense: 44,
    tier4Attack: 39,
    tier4Defense: 44,
    tier5Attack: 53,
    tier5Defense: 64,
    speedKmPerHour: 10,
    workDurationHours: 1,
    trainingTimeHours: 2.5,
    allowedActions: ['expedition', 'escort', 'conquer', 'gather', 'hunt', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Heavy armored lord (1 Horse + 2 Pop); conquers Abandoned Villages and can gather/hunt/haul water.',
  }),
  wagon: createUnit({
    id: 'wagon',
    name: 'Heavy Wagon',
    age: 'iron',
    tier: 4,
    trainedAt: 'market',
    popCost: 2,
    requiredAnimal: { donkey: 2 },
    requiredTechs: ['iron_hammer', 'iron_saw'],
    trainingCost: { planks: 16, iron_ingot: 3, leather: 4, rope: 4, cloth: 4 },
    carryCapacity: 400,
    speedKmPerHour: 6,
    workDurationHours: 0,
    trainingTimeHours: 1.5,
    attack: 2,
    defense: 4,
    allowedActions: ['expedition', 'trade'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Overland freight wagon (400 bulk cap) subject to Market transport cap.',
  }),
  fishing_boat: createUnit({
    id: 'fishing_boat',
    name: 'Fishing Boat',
    age: 'bronze',
    tier: 3,
    trainedAt: 'port',
    popCost: 1,
    requiredTechs: ['bronze_saw'],
    trainingCost: { planks: 8, rope: 2, cloth: 2, tar: 1 },
    carryCapacity: 60,
    speedKmPerHour: 6,
    workDurationHours: 1,
    trainingTimeHours: 1.0,
    attack: 1,
    defense: 2,
    allowedActions: ['expedition', 'collect_water'],
    allowedBiomes: ['water'],
    description: 'Coastal Port vessel hauling fish and expedition rations.',
  }),
  transport_ship: createUnit({
    id: 'transport_ship',
    name: 'Transport Ship',
    age: 'bronze',
    tier: 3,
    trainedAt: 'port',
    popCost: 2,
    requiredTechs: ['bronze_saw'],
    trainingCost: { planks: 18, rope: 6, cloth: 6, tar: 4, bronze_ingot: 2 },
    carryCapacity: 400,
    speedKmPerHour: 8,
    workDurationHours: 1,
    trainingTimeHours: 2.0,
    attack: 2,
    defense: 4,
    allowedActions: ['expedition', 'trade'],
    allowedBiomes: ['water'],
    description: 'Medium naval cargo ship (400 bulk cap) for overseas expeditions.',
  }),
  merchant_ship: createUnit({
    id: 'merchant_ship',
    name: 'Merchant Ship',
    age: 'iron',
    tier: 4,
    trainedAt: 'port',
    popCost: 3,
    requiredTechs: ['iron_saw'],
    trainingCost: { planks: 36, rope: 12, cloth: 12, tar: 8, iron_ingot: 6 },
    carryCapacity: 1000,
    speedKmPerHour: 9,
    workDurationHours: 1,
    trainingTimeHours: 4.0,
    attack: 4,
    defense: 8,
    allowedActions: ['expedition', 'trade'],
    allowedBiomes: ['water'],
    description: 'Heavy oceanic galleon (1,000 bulk cap) for large-scale expeditions & trade.',
  }),
  spy: createUnit({
    id: 'spy',
    name: 'Spy',
    age: 'copper',
    tier: 2,
    trainedAt: 'barracks',
    popCost: 1,
    requiredTechs: ['copper_age'],
    trainingCost: { leather: 1, cloth: 1 },
    carryCapacity: 0,
    speedKmPerHour: 8,
    workDurationHours: 0.5,
    trainingTimeHours: 0.35,
    attack: 1,
    defense: 2,
    allowedActions: ['expedition'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Fast foot infiltrator (no horse needed). Reveals troops/wall (>0%), resources (>=50%), and buildings (>=75% survival).',
  }),
  ram: createUnit({
    id: 'ram',
    name: 'Battering Ram',
    age: 'iron',
    tier: 4,
    trainedAt: 'siege_workshop',
    popCost: 5,
    requiredTechs: ['iron_saw'],
    trainingCost: { planks: 12, iron_ingot: 6, rope: 4 },
    carryCapacity: 0,
    speedKmPerHour: 2.5,
    workDurationHours: 0,
    trainingTimeHours: 1.5,
    attack: 4,
    defense: 10,
    siegeWallPower: 25,
    allowedActions: ['expedition'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Suppresses City Wall defense before combat and damages Wall condition afterward (no tier/level drop).',
  }),
  catapult: createUnit({
    id: 'catapult',
    name: 'Catapult',
    age: 'iron',
    tier: 4,
    trainedAt: 'siege_workshop',
    popCost: 8,
    requiredTechs: ['iron_saw', 'tech_catapult'],
    trainingCost: { planks: 16, iron_ingot: 8, rope: 8, stone_blocks: 6 },
    carryCapacity: 0,
    speedKmPerHour: 2.0,
    workDurationHours: 0,
    trainingTimeHours: 2.5,
    attack: 8,
    defense: 12,
    siegeBuildingPower: 30,
    allowedActions: ['expedition'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Ranged siege engine damaging target building condition down to 0% (needs >=75% Spy report to pick target).',
  }),
  trebuchet: createUnit({
    id: 'trebuchet',
    name: 'Trebuchet',
    age: 'steel',
    tier: 5,
    trainedAt: 'siege_workshop',
    popCost: 12,
    requiredTechs: ['steel_age', 'tech_trebuchet'],
    trainingCost: { planks: 28, steel_ingot: 10, rope: 12, stone_blocks: 12 },
    carryCapacity: 0,
    speedKmPerHour: 1.5,
    workDurationHours: 0,
    trainingTimeHours: 4.0,
    attack: 10,
    defense: 15,
    siegeBuildingPower: 75,
    allowedActions: ['expedition'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Heavy counterweight siege engine built to shatter fortified Tier 5 buildings down to 0% condition.',
  }),
});

/** Ordered array of all defined units. */
export const UNIT_LIST = Object.freeze(Object.values(UNITS));

/** Land action units eligible to join local Territory Teams (excludes non-action, transport & water units). */
export const TEAM_ELIGIBLE_UNIT_IDS = Object.freeze([
  'gatherer',
  'hunter',
  'spearman',
  'swordsman',
  'archer',
  'cavalry',
  'knight',
]);

/**
 * Returns the effective carry capacity (bulk units) for a unit given `unlockedTechs`.
 * Researching `baskets` doubles `gatherer` (`16 → 32`) and `hunter` (`14 → 28`).
 *
 * @param {string} unitId - Unit template ID inside `UNITS`.
 * @param {string[]} [unlockedTechs=[]] - Unlocked technology IDs.
 * @returns {number} Effective carry capacity in bulk units.
 */
export function getUnitCarryCapacity(unitId, unlockedTechs = []) {
  const base = UNITS[unitId]?.carryCapacity ?? 0;
  if (base <= 0) return 0;
  if (
    (unitId === 'gatherer' || unitId === 'hunter') &&
    Array.isArray(unlockedTechs) &&
    unlockedTechs.includes('baskets')
  ) {
    return base * 2;
  }
  return base;
}

/** Naval vessels counted toward the combined Port vessel cap. */
export const PORT_VESSEL_UNIT_IDS = Object.freeze([
  'fishing_boat',
  'transport_ship',
  'merchant_ship',
]);

/** Siege engines constructed at the Siege Yard. */
export const SIEGE_UNIT_IDS = Object.freeze([
  'ram',
  'catapult',
  'trebuchet',
]);
