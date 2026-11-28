/**
 * Universal data-driven Unit templates (Stone Age specializations).
 *
 * Units consume `popCost` while active and execute actions asynchronously across a
 * round-trip lifecycle: outbound travel (MAIN -> tile) + work + return travel (tile -> MAIN).
 */

/**
 * Normalizes a unit definition with speed, work duration, and allowed actions.
 *
 * @param {object} config - Unit configuration fields.
 * @param {string} config.id - Unique unit identifier.
 * @param {string} config.name - Display name.
 * @param {number} config.speedKmPerHour - Travel speed in km/h (1 Territory tile = 0.5 km).
 * @param {number} [config.workDurationHours=1] - On-site work duration in in-game hours.
 * @param {number} [config.trainingTimeHours=0] - Training duration at Main in in-game hours.
 * @param {Record<string, number>} [config.trainingCost={}] - Resource costs consumed to train.
 * @param {number} [config.popCost=1] - Population slots occupied by each trained unit.
 * @param {string} [config.age='stone'] - Tech age unlocking this unit.
 * @param {number} [config.tier=1] - Unit tier.
 * @param {string} [config.trainedAt='main'] - Building ID that trains this unit.
 * @param {number} [config.carryCapacity=0] - Dedicated expedition carry capacity in bulk units (Caravan).
 * @param {Record<string, number>} [config.requiredAnimal={}] - Livestock species consumed from pen on training (1 Horse / 1 Donkey).
 * @param {string[]} [config.requiredTechs=[]] - Technology IDs required to unlock training this unit.
 * @param {string[]} [config.upgradeTechs=[]] - Technology IDs unlocking Tier 3 (Bronze) equipment refits.
 * @param {Record<string, number> | null} [config.tier3TrainingCost=null] - Training cost when trained directly at Tier 3.
 * @param {Record<string, number>} [config.refitDeltaCost={}] - Per-unit Bronze refit resource delta cost.
 * @param {string[]} [config.tier4UpgradeTechs=[]] - Technology IDs unlocking Tier 4 (Iron) equipment refits.
 * @param {Record<string, number> | null} [config.tier4TrainingCost=null] - Training cost when trained directly at Tier 4.
 * @param {Record<string, number>} [config.tier4RefitDeltaCost={}] - Per-unit Iron refit resource delta cost.
 * @param {string[]} [config.tier5UpgradeTechs=[]] - Technology IDs unlocking Tier 5 (Crossbow/Special) refits.
 * @param {Record<string, number>} [config.tier5RefitDeltaCost={}] - Per-unit Tier 5 refit delta cost.
 * @param {number} [config.attack=0] - Base combat attack rating.
 * @param {number} [config.defense=0] - Base combat defense rating.
 * @param {number} [config.tier3Attack=0] - Bronze-refitted combat attack rating.
 * @param {number} [config.tier3Defense=0] - Bronze-refitted combat defense rating.
 * @param {number} [config.tier4Attack=0] - Iron-refitted combat attack rating.
 * @param {number} [config.tier4Defense=0] - Iron-refitted combat defense rating.
 * @param {number} [config.tier5Attack=0] - Tier 5 combat attack rating.
 * @param {number} [config.tier5Defense=0] - Tier 5 combat defense rating.
 * @param {string[]} [config.allowedActions=[]] - Action types executable by this unit.
 * @param {string[]} [config.allowedBiomes=[]] - Territory tile categories targetable by this unit.
 * @param {string} [config.description=''] - Short role description.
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
    trainedAt: config.trainedAt ?? 'main',
    popCost,
    speedKmPerHour,
    workDurationHours,
    trainingTimeHours,
    carryCapacity,
    requiredAnimal: Object.freeze({ ...(config.requiredAnimal ?? {}) }),
    trainingCost: Object.freeze({ ...(config.trainingCost ?? {}) }),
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
    allowedActions: Object.freeze([...(config.allowedActions ?? [])]),
    allowedBiomes: Object.freeze([...(config.allowedBiomes ?? [])]),
    description: config.description ?? '',
  });
}

/** Stone Age unit roster trained at the Main building. */
export const UNITS = Object.freeze({
  gatherer: createUnit({
    id: 'gatherer',
    name: 'Gatherer',
    speedKmPerHour: 5,
    workDurationHours: 1,
    trainingTimeHours: 0.05,
    allowedActions: ['gather', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Collects sticks, berries, stones, wild roots, straw, clay, ore nuggets, and jars of water.',
  }),
  hunter: createUnit({
    id: 'hunter',
    name: 'Hunter',
    speedKmPerHour: 6,
    workDurationHours: 1,
    trainingTimeHours: 0.05,
    trainingCost: { sticks: 1 },
    allowedActions: ['hunt', 'collect_water'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Forages grain on fields, hunts meat & pelts in forests, catches fish and collects water on water tiles.',
  }),
  builder: createUnit({
    id: 'builder',
    name: 'Builder',
    speedKmPerHour: 4,
    workDurationHours: 0,
    trainingTimeHours: 0.05,
    allowedActions: ['build', 'upgrade'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Travels to construction sites and stays locked until returning to Main.',
  }),
  prospector: createUnit({
    id: 'prospector',
    name: 'Prospector',
    age: 'copper',
    tier: 2,
    trainedAt: 'main',
    popCost: 1,
    trainingCost: { sticks: 4, small_stones: 4, pelts: 2 },
    speedKmPerHour: 5,
    workDurationHours: 1.5,
    trainingTimeHours: 0.2,
    allowedActions: ['prospect', 'expedition'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Analyzes Territory rock layers & ore density samples and surveys distant Continent tiles.',
  }),
  scout: createUnit({
    id: 'scout',
    name: 'Scout',
    age: 'copper',
    tier: 2,
    trainedAt: 'expedition_outpost',
    popCost: 1,
    requiredAnimal: { horse: 1 },
    trainingCost: { pelts: 2 },
    speedKmPerHour: 10,
    workDurationHours: 1.0,
    trainingTimeHours: 0.25,
    allowedActions: ['expedition'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Fast mounted explorer (1 Horse + 1 Pop) that reveals 3x3 Continent tiles on expeditions.',
  }),
  caravan: createUnit({
    id: 'caravan',
    name: 'Caravan',
    age: 'copper',
    tier: 2,
    trainedAt: 'market',
    popCost: 1,
    requiredAnimal: { donkey: 1 },
    trainingCost: { wood_logs: 4, pelts: 2 },
    carryCapacity: 150,
    speedKmPerHour: 4,
    workDurationHours: 0,
    trainingTimeHours: 0.25,
    allowedActions: ['expedition', 'trade'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Donkey-drawn freight team (1 Donkey + 1 Pop, 150 bulk cap) needed to haul expedition loot home.',
  }),
  spearman: createUnit({
    id: 'spearman',
    name: 'Spearman',
    age: 'copper',
    tier: 2,
    trainedAt: 'barracks',
    popCost: 1,
    requiredTechs: ['stone_spear'],
    upgradeTechs: ['bronze_spear', 'bronze_armor'],
    tier4UpgradeTechs: ['iron_spear', 'iron_armor'],
    tier5UpgradeTechs: ['steel_spear', 'steel_armor'],
    trainingCost: { copper_ingot: 1, sticks: 3, leather: 1 },
    tier3TrainingCost: { bronze_ingot: 2, planks: 2, leather: 1 },
    tier4TrainingCost: { iron_ingot: 2, planks: 2, leather: 1 },
    tier5TrainingCost: { steel_ingot: 2, planks: 2, leather: 1 },
    refitDeltaCost: { bronze_ingot: 1 },
    tier4RefitDeltaCost: { iron_ingot: 1 },
    tier5RefitDeltaCost: { steel_ingot: 1 },
    attack: 8,
    defense: 14,
    baseAttack: 6,
    baseDefense: 10,
    equipmentByTier: {
      2: ['stone_spear'],
      3: ['bronze_spear', 'bronze_armor'],
      4: ['iron_spear', 'iron_armor'],
      5: ['steel_spear', 'steel_armor'],
    },
    tier3Attack: 14,
    tier3Defense: 26,
    tier4Attack: 22,
    tier4Defense: 38,
    tier5Attack: 34,
    tier5Defense: 58,
    speedKmPerHour: 5,
    workDurationHours: 1,
    trainingTimeHours: 0.2,
    allowedActions: ['expedition', 'escort'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Polearm garrison & escort specialist; refits from Copper -> Bronze -> Iron -> Steel/Mythic.',
  }),
  swordsman: createUnit({
    id: 'swordsman',
    name: 'Swordsman',
    age: 'copper',
    tier: 2,
    trainedAt: 'barracks',
    popCost: 1,
    requiredTechs: ['copper_sword', 'wood_shield'],
    upgradeTechs: ['bronze_sword', 'bronze_shield', 'bronze_armor'],
    tier4UpgradeTechs: ['iron_sword', 'iron_shield', 'iron_armor'],
    tier5UpgradeTechs: ['steel_sword', 'steel_shield', 'steel_armor'],
    trainingCost: { copper_ingot: 2, wood_logs: 2, leather: 1 },
    tier3TrainingCost: { bronze_ingot: 3, planks: 2, leather: 2 },
    tier4TrainingCost: { iron_ingot: 3, planks: 2, leather: 2 },
    tier5TrainingCost: { steel_ingot: 3, planks: 2, leather: 2 },
    refitDeltaCost: { bronze_ingot: 2, leather: 1 },
    tier4RefitDeltaCost: { iron_ingot: 2, leather: 1 },
    tier5RefitDeltaCost: { steel_ingot: 2, leather: 1 },
    attack: 12,
    defense: 10,
    baseAttack: 8,
    baseDefense: 5,
    equipmentByTier: {
      2: ['copper_sword', 'wood_shield'],
      3: ['bronze_sword', 'bronze_shield', 'bronze_armor'],
      4: ['iron_sword', 'iron_shield', 'iron_armor'],
      5: ['steel_sword', 'steel_shield', 'steel_armor'],
    },
    tier3Attack: 22,
    tier3Defense: 20,
    tier4Attack: 34,
    tier4Defense: 30,
    tier5Attack: 50,
    tier5Defense: 47,
    speedKmPerHour: 5,
    workDurationHours: 1,
    trainingTimeHours: 0.25,
    allowedActions: ['expedition', 'escort'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Shielded close-combat soldier trained with Copper -> Bronze -> Iron -> Steel/Mythic arms.',
  }),
  archer: createUnit({
    id: 'archer',
    name: 'Archer',
    age: 'copper',
    tier: 2,
    trainedAt: 'barracks',
    popCost: 1,
    requiredTechs: ['wood_bow'],
    upgradeTechs: ['composite_bow', 'leather_armor'],
    tier4UpgradeTechs: ['longbow', 'iron_armor'],
    tier5UpgradeTechs: ['crossbow'],
    trainingCost: { sticks: 4, straw: 2, leather: 1 },
    tier3TrainingCost: { planks: 3, rope: 2, bronze_ingot: 1, leather: 1 },
    tier4TrainingCost: { planks: 4, rope: 2, iron_ingot: 1, leather: 1 },
    tier5TrainingCost: { planks: 4, rope: 2, iron_ingot: 2, leather: 1 },
    refitDeltaCost: { bronze_ingot: 1, planks: 2 },
    tier4RefitDeltaCost: { iron_ingot: 1, planks: 2, rope: 1 },
    tier5RefitDeltaCost: { iron_ingot: 2, planks: 2, rope: 1 },
    attack: 10,
    defense: 6,
    baseAttack: 6,
    baseDefense: 6,
    equipmentByTier: {
      2: ['wood_bow'],
      3: ['composite_bow', 'leather_armor'],
      4: ['longbow', 'iron_armor'],
      5: ['crossbow', 'iron_armor'],
    },
    tier3Attack: 18,
    tier3Defense: 11,
    tier4Attack: 28,
    tier4Defense: 20,
    tier5Attack: 42,
    tier5Defense: 24,
    speedKmPerHour: 6,
    workDurationHours: 1,
    trainingTimeHours: 0.2,
    allowedActions: ['expedition', 'escort'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Mobile ranged marksman upgrading from Bow -> Composite -> Longbow -> Crossbow -> Mythic.',
  }),
  cavalry: createUnit({
    id: 'cavalry',
    name: 'Cavalry',
    age: 'copper',
    tier: 2,
    trainedAt: 'barracks',
    popCost: 2,
    requiredAnimal: { horse: 1 },
    requiredTechs: ['saddle', 'copper_sword'],
    upgradeTechs: ['bronze_sword', 'bronze_armor'],
    tier4UpgradeTechs: ['iron_sword', 'iron_armor'],
    tier5UpgradeTechs: ['steel_sword', 'steel_armor'],
    trainingCost: { copper_ingot: 2, leather: 2 },
    tier3TrainingCost: { bronze_ingot: 3, leather: 3 },
    tier4TrainingCost: { iron_ingot: 3, leather: 3 },
    tier5TrainingCost: { steel_ingot: 3, leather: 3 },
    refitDeltaCost: { bronze_ingot: 2, leather: 1 },
    tier4RefitDeltaCost: { iron_ingot: 2, leather: 1 },
    tier5RefitDeltaCost: { steel_ingot: 2, leather: 1 },
    attack: 16,
    defense: 12,
    baseAttack: 12,
    baseDefense: 11,
    equipmentByTier: {
      2: ['copper_sword'],
      3: ['bronze_sword', 'bronze_armor'],
      4: ['iron_sword', 'iron_armor'],
      5: ['steel_sword', 'steel_armor'],
    },
    tier3Attack: 26,
    tier3Defense: 19,
    tier4Attack: 38,
    tier4Defense: 25,
    tier5Attack: 54,
    tier5Defense: 37,
    speedKmPerHour: 10,
    workDurationHours: 1,
    trainingTimeHours: 0.35,
    allowedActions: ['expedition', 'escort'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Fast saddled shock rider (1 Horse + 2 Pop) scaling through Steel & Mythic Steel.',
  }),
  knight: createUnit({
    id: 'knight',
    name: 'Knight',
    age: 'iron',
    tier: 4,
    trainedAt: 'barracks',
    popCost: 2,
    requiredAnimal: { horse: 1 },
    requiredTechs: ['iron_sword', 'iron_armor', 'saddle'],
    tier5UpgradeTechs: ['steel_sword', 'steel_armor'],
    trainingCost: { iron_ingot: 4, leather: 3 },
    tier5TrainingCost: { steel_ingot: 4, leather: 3 },
    tier5RefitDeltaCost: { steel_ingot: 3, leather: 1 },
    attack: 45,
    defense: 35,
    baseAttack: 19,
    baseDefense: 10,
    equipmentByTier: {
      4: ['iron_sword', 'iron_shield', 'iron_armor'],
      5: ['steel_sword', 'steel_shield', 'steel_armor'],
    },
    tier5Attack: 61,
    tier5Defense: 52,
    speedKmPerHour: 10,
    workDurationHours: 1,
    trainingTimeHours: 0.45,
    allowedActions: ['expedition', 'escort', 'conquer'],
    allowedBiomes: ['fields', 'forest'],
    description: 'Armored lord (1 Horse + 2 Pop); refits to Steel & Mythic Steel and conquers Abandoned Villages.',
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
    trainingCost: { planks: 10, iron_ingot: 2, leather: 2 },
    carryCapacity: 400,
    speedKmPerHour: 6,
    workDurationHours: 0,
    trainingTimeHours: 0.35,
    allowedActions: ['expedition', 'trade'],
    allowedBiomes: ['fields', 'forest', 'water'],
    description: 'Iron-reinforced overland freight wagon (2 Donkeys + 2 Pop, 400 bulk cap) for colonization and expeditions.',
  }),
  fishing_boat: createUnit({
    id: 'fishing_boat',
    name: 'Fishing Boat',
    age: 'bronze',
    tier: 3,
    trainedAt: 'port',
    popCost: 1,
    requiredTechs: ['bronze_saw'],
    trainingCost: { planks: 6, rope: 2 },
    carryCapacity: 60,
    speedKmPerHour: 6,
    workDurationHours: 1,
    trainingTimeHours: 0.4,
    allowedActions: ['expedition', 'collect_water'],
    allowedBiomes: ['water'],
    description: 'Planked Port vessel hauling coastal fish and expedition rations.',
  }),
  transport_ship: createUnit({
    id: 'transport_ship',
    name: 'Transport Ship',
    age: 'bronze',
    tier: 3,
    trainedAt: 'port',
    popCost: 2,
    requiredTechs: ['bronze_saw'],
    trainingCost: { planks: 12, rope: 4, bronze_ingot: 2 },
    carryCapacity: 400,
    speedKmPerHour: 8,
    workDurationHours: 1,
    trainingTimeHours: 0.6,
    allowedActions: ['expedition', 'trade'],
    allowedBiomes: ['water'],
    description: 'Heavy sea/river freight ship (400 bulk cap) for large-scale Continent expeditions.',
  }),
  merchant_ship: createUnit({
    id: 'merchant_ship',
    name: 'Merchant Ship',
    age: 'iron',
    tier: 4,
    trainedAt: 'port',
    popCost: 3,
    requiredTechs: ['iron_saw'],
    trainingCost: { planks: 24, rope: 8, iron_ingot: 4 },
    carryCapacity: 1000,
    speedKmPerHour: 10,
    workDurationHours: 1,
    trainingTimeHours: 0.75,
    allowedActions: ['expedition', 'trade'],
    allowedBiomes: ['water'],
    description: 'Ocean-going Iron Age merchant galleon (1,000 bulk cap, 10 km/h) for massive expeditions & trade.',
  }),
});

/** Ordered array of all defined units. */
export const UNIT_LIST = Object.freeze(Object.values(UNITS));
